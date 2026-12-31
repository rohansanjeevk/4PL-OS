// The most all agents together could do in any 24 hours with nobody approving it, from the settings in force (#1382).
//
//   what counts    money committed by an event that spends (`SPENDS`), and messages that leave the team. A step a person approves
//                  is not in it, whoever proposed it
//   the limits     one that every agent shares for 24 hours (sharedlimit.ts, #1459), and under it each one's own, read where the
//                  gate reads it: a job's actions, most for one and most together (agents/book.ts); a
//                  booking and a day of bookings, the autopilot's included (bookingagent.ts); a move, a plan and a day of the
//                  ops room (ops.ts). The worst day is the smaller of the shared limit and the sum of the others
//   by rule        the largest total and the actions that reach it, worked out directly. It needs no solver
//   by solver      the same limits as a small integer model (`exposureModel`) for HiGHS, solved separately and compared
//   tested         against a search of every sequence on small limits, and against random runs of the real gates
//
// It takes the settings as they stand and assumes the worst about everything else: every kind of action has earned acting alone,
// there is work enough, and each action costs up to its limit. It says nothing about whether a decision would be a good one.
import type { KernelEvent } from './types';
import { numberFormat } from './intl';
import { projectLimits, type Limits } from './ops';
import { booksAlone, projectBookings, type BookingLimits } from './bookingagent';
import { KIND_LABEL, projectOutreach, type OutreachKind } from './outreach';
import { negotiates, projectNegotiations, type NegotiationLimits } from './negotiation';
import type { ActionInfo, AgentLimits, AgentMode, DutyId, ExistingId } from './agents/contract';
import { DUTIES, DUTY_IDS, mayWriteAlone, SPENDS } from './agents/registry';
import { bareLimits, isStopped, limitsOf, modeOf, projectAgents, type AgentBook } from './agents/book';
import { projectRoutines } from './agents/taughtlist';
import { sharedLimit } from './sharedlimit';

// ---------- the settings ----------
export interface DutySetting {
  id: DutyId;
  name: string;
  mode: AgentMode;
  limits: AgentLimits;
  stopped: boolean;
}
/** Everything that decides what may happen with no person, as plain data, so a change can be tried before it is saved. */
export interface ExposureSettings {
  workspace: 'live' | 'sandbox';
  /** the most all of them may spend alone in 24 hours, on top of each one's own limits; zero lets nothing that spends go alone */
  sharedInr: number;
  duties: DutySetting[];
  booking: BookingLimits & { stopped: boolean };
  room: Limits & { stopped: boolean };
  outreach: { kinds: OutreachKind[]; stopped: boolean };
  negotiation: NegotiationLimits & { stopped: boolean };
}
export function settingsOf(events: KernelEvent[], workspace: ExposureSettings['workspace'], b: AgentBook = projectAgents(events)): ExposureSettings {
  // with the Checker stopped a person decides everything it would have read (`guardStopped`, `checkerErrors`)
  const unchecked = b.stops.has('checker');
  const stopped = (id: DutyId | ExistingId) => isStopped(b, id);
  const taught = projectRoutines(events);
  const { by: _b, at: _a, ...booking } = projectBookings(events).limits;
  const { by: _c, at: _d, ...room } = projectLimits(events);
  const { by: _e, at: _f, ...negotiation } = projectNegotiations(events).limits;
  return {
    workspace,
    sharedInr: sharedLimit(events).perDayInr,
    duties: [
      ...DUTY_IDS.map((id) => ({ id, name: DUTIES[id].name })),
      ...[...taught.values()].filter((r) => !r.retired).map((r) => ({ id: r.id as DutyId, name: r.routine.name })),
    ].map((d) => ({ ...d, mode: modeOf(b, d.id), limits: bareLimits(limitsOf(b, d.id)), stopped: unchecked || stopped(d.id) })),
    booking: { ...booking, stopped: unchecked || stopped('carrier.booking') },
    room: { ...room, stopped: unchecked || stopped('lead.room') },
    outreach: { kinds: [...projectOutreach(events).alone], stopped: stopped('carrier.outreach') },
    negotiation: { ...negotiation, stopped: stopped('carrier.negotiate') },
  };
}
/** The settings with one change in them, for the line shown before it is saved. */
export type ExposureChange = { sharedInr: number } | { booking: BookingLimits } | { room: Limits } | { duty: DutyId; limits: AgentLimits };
export function withChange(s: ExposureSettings, c: ExposureChange): ExposureSettings {
  if ('sharedInr' in c) return { ...s, sharedInr: c.sharedInr };
  if ('booking' in c) return { ...s, booking: { ...s.booking, ...c.booking } };
  if ('room' in c) return { ...s, room: { ...s.room, ...c.room } };
  return { ...s, duties: s.duties.map((d) => (d.id === c.duty ? { ...d, limits: bareLimits(c.limits) } : d)) };
}

// ---------- what each part may do alone ----------
/** The cheapest move the ops room can order (`candidatesFor`): under this, a limit lets nothing through. */
export const CHEAPEST_MOVE_INR = 4000;
export type ChannelId = DutyId | 'carrier.booking' | 'lead.room';
/** One limit in force that lets something be done alone. */
export interface Channel {
  id: ChannelId;
  name: string;
  /** what one action is, one and many */
  unit: [string, string];
  /** the most one action may commit, 0 for a job that spends nothing */
  oneInr: number;
  /** the most actions in 24 hours; null for no limit on how many */
  actions: number | null;
  /** the most in 24 hours. Every part must have one: a part without it would leave the day without a figure */
  perDayInr: number;
  /** what it could change on record, in words */
  records: string[];
}
const RECORD: Partial<Record<KernelEvent['type'], string>> = {
  INVOICE_APPROVED: 'approve carrier invoices',
  DOC_ATTACHED: 'attach documents to shipments',
  MILESTONE: 'record steps on shipments',
  OUTREACH_DRAFTED: 'draft messages to carriers',
  EXC_COMMENT: 'write notes on exceptions',
  EXC_RESOLVE: 'close exceptions',
  EXC_ASSIGN: 'give exceptions to colleagues',
};
const wordFor = (t: string) => RECORD[t as KernelEvent['type']] ?? t.toLowerCase().replace(/_/g, ' ');
/** The actions of a job the gate could ever let go alone, whatever its limits (`aloneErrors`). */
export const aloneActions = (id: DutyId): ActionInfo[] => Object.values(DUTIES[id].actions).filter((a) => a.alone && a.contacts === 'none' && a.effects.every(mayWriteAlone));
const spends = (a: ActionInfo) => a.effects.some((t) => SPENDS.has(t));

/** Every part that may act alone under these settings, by its own limits; none spends with no shared limit, and no one action
 *  goes above it. One that may not act alone is left out. */
export function channelsOf(s: ExposureSettings): Channel[] {
  const out: Channel[] = [];
  const shared = s.sharedInr;
  for (const d of s.duties) {
    const l = d.limits;
    if (d.stopped || d.mode !== 'alone' || !(l.perDay > 0)) continue;
    const money = shared > 0 && l.perActionInr > 0 && l.perDayInr > 0;
    const acts = aloneActions(d.id).filter((a) => !spends(a) || money);
    if (!acts.length) continue;
    const pays = acts.some(spends);
    const oneInr = pays ? Math.min(l.perActionInr, l.perDayInr, shared) : 0;
    out.push({ id: d.id, name: d.name, unit: d.id === 'finance.audit' ? ['invoice', 'invoices'] : ['action', 'actions'], oneInr, actions: l.perDay, perDayInr: pays ? Math.min(l.perDayInr, l.perDay * l.perActionInr) : 0, records: [...new Set(acts.flatMap((a) => a.effects).map(wordFor))] });
  }
  // simulated carriers, so in the sandbox only (`writer` in bookingagent.ts)
  const b = s.booking;
  if (s.workspace === 'sandbox' && !b.stopped && booksAlone(b) && shared > 0) out.push({ id: 'carrier.booking', name: 'Carrier bookings', unit: ['booking', 'bookings'], oneInr: Math.min(b.perBookingInr, b.perDayInr, shared), actions: null, perDayInr: b.perDayInr, records: ['send tenders to carriers', 'book carriers', 'turn a covered autopilot load into a shipment'] });
  const r = s.room;
  const move = Math.min(r.perActionInr, r.perIncidentInr, r.perDayInr, shared);
  if (!r.stopped && r.level === 2 && move >= CHEAPEST_MOVE_INR) out.push({ id: 'lead.room', name: 'Ops room', unit: ['move', 'moves'], oneInr: move, actions: null, perDayInr: r.perDayInr, records: ['order moves on shipments', 'close its own plans'] });
  return out;
}

// ---------- the worst day, by rule ----------
/** Some actions of one kind: `n` at `eachInr`, and one more at `lastInr` where the total is not a whole number of them. */
export interface Step {
  id: ChannelId;
  name: string;
  unit: [string, string];
  n: number;
  eachInr: number;
  lastInr: number;
}
export interface WorstDay {
  channels: Channel[];
  /** the most money in any 24 hours */
  moneyInr: number;
  /** what the parts' own limits add up to, before the one they share */
  ownInr: number;
  /** each part at its own limits */
  own: Step[];
  /** actions that reach the most: each part's in turn, until the shared limit is used up */
  steps: Step[];
  /** messages that may leave with nobody approving each: kinds with no limit on how many, and the most in one negotiation a
   *  person starts. The carriers are simulated, so both are for the sandbox only */
  messages: { kinds: OutreachKind[]; perNegotiation: number };
}
/** The fewest equal actions, and a last smaller one, that add up to `total` with none above `each`. */
function split(c: Channel, total: number): Step {
  // a hair under, so that a total that is a whole number of actions does not gain one by rounding
  const n = Math.max(1, Math.ceil(total / c.oneInr - 1e-9));
  const last = Math.max(0, total - (n - 1) * c.oneInr);
  const even = Math.abs(last - c.oneInr) < 0.005;
  return { id: c.id, name: c.name, unit: c.unit, n: even ? n : n - 1, eachInr: c.oneInr, lastInr: even ? 0 : last };
}
export const stepInr = (s: Step) => s.n * s.eachInr + s.lastInr;
export function worstDay(s: ExposureSettings): WorstDay {
  const channels = channelsOf(s);
  const paid = channels.filter((c) => c.perDayInr > 0);
  const practice = s.workspace === 'sandbox';
  const ownInr = paid.reduce((a, c) => a + c.perDayInr, 0);
  const moneyInr = Math.min(ownInr, s.sharedInr);
  let left = moneyInr;
  const steps = paid.flatMap((c) => {
    const part = Math.min(c.perDayInr, left);
    left -= part;
    return part > 0 ? [split(c, part)] : [];
  });
  return {
    channels,
    moneyInr,
    ownInr,
    own: paid.map((c) => split(c, c.perDayInr)),
    steps,
    messages: { kinds: practice && !s.outreach.stopped ? s.outreach.kinds : [], perNegotiation: practice && !s.negotiation.stopped && negotiates(s.negotiation) ? s.negotiation.rounds : 0 },
  };
}

/** The queues the what-may-act-alone list filters by (#1974): the same per-day spend and earned-acting-alone
 * facts each row states. Spends money and spends nothing partition the list, and so do earned and not earned yet;
 * a part that spends nothing is never in the spends-money queue. */
export type ChannelQueue = 'unearned' | 'spends' | 'free' | 'earned' | 'all';
export function filterChannels(channels: Channel[], queue: ChannelQueue, earned: ReadonlyMap<string, boolean>): Channel[] {
  if (queue === 'all') return channels;
  if (queue === 'spends') return channels.filter((c) => c.perDayInr > 0);
  if (queue === 'free') return channels.filter((c) => c.perDayInr === 0);
  if (queue === 'earned') return channels.filter((c) => earned.get(c.id));
  return channels.filter((c) => !earned.get(c.id));
}

// ---------- the same limits as an integer model ----------
const num = (x: number) => (x === 0 ? '0' : x.toPrecision(15).replace(/\.?0+(e|$)/, '$1'));
/**
 * The limits in CPLEX LP format, for HiGHS. For each part i that spends:
 *   v_i   rupees it commits in the 24 hours, n_i whole actions
 *   v_i ≤ one_i · n_i          no action above its limit
 *   n_i ≤ actions_i            where the number is limited
 *   v_i ≤ day_i                where the day is limited
 *   v_i ≤ plan_i · p_i         p_i whole plans of the ops room, as many as it takes
 *   Σ v_i ≤ shared             the limit they share
 *   maximise Σ v_i             unbounded only if that one, and some part's own, were missing
 */
export function exposureModel(s: ExposureSettings): string {
  const obj: string[] = [];
  const rows: string[] = [];
  const whole: string[] = [];
  const row = (t: string) => rows.push(` c${rows.length}: ${t}`);
  channelsOf(s).filter((c) => c.oneInr > 0).forEach((c, i) => {
    obj.push(`+ v${i}`);
    whole.push(`n${i}`);
    row(`v${i} - ${num(c.oneInr)} n${i} <= 0`);
    if (c.actions != null) row(`n${i} <= ${num(c.actions)}`);
    if (c.id === 'carrier.booking') row(`v${i} <= ${num(s.booking.perDayInr)}`);
    else if (c.id === 'lead.room') {
      whole.push(`p${i}`);
      row(`v${i} - ${num(s.room.perIncidentInr)} p${i} <= 0`);
      row(`v${i} <= ${num(s.room.perDayInr)}`);
    } else row(`v${i} <= ${num(s.duties.find((d) => d.id === c.id)!.limits.perDayInr)}`);
  });
  if (!obj.length) return '';
  row(`${obj.join(' ')} <= ${num(s.sharedInr)}`);
  return ['Maximize', ` obj: ${obj.join(' ')}`, 'Subject To', ...rows, 'General', ...whole.map((v) => ` ${v}`), 'End'].join('\n');
}
export interface Proof {
  /** agrees: the solver found the same most. differs: it did not, so neither is to be trusted. unavailable: it did not run */
  status: 'agrees' | 'differs' | 'unavailable';
  /** the solver's own answer; null when it finds no ceiling, which always differs */
  moneyInr?: number | null;
}
/** Solves the model apart from the rule and compares the two. Where the solver cannot load, the rule's answer stands alone. */
export async function proveWorstDay(s: ExposureSettings): Promise<Proof> {
  const w = worstDay(s);
  const lp = exposureModel(s);
  if (!lp) return { status: w.moneyInr === 0 ? 'agrees' : 'differs', moneyInr: 0 };
  try {
    const r = await (await import('./optimise')).solveLp(lp); // with its solver, only when asked
    // every model here has an answer (do nothing), so "infeasible or unbounded" can only mean unbounded
    const moneyInr = /unbounded/i.test(r.Status) ? null : r.Status === 'Optimal' ? r.ObjectiveValue : undefined;
    if (moneyInr === undefined) return { status: 'unavailable' };
    const same = moneyInr !== null && Math.abs(moneyInr - w.moneyInr) <= Math.max(0.01, w.moneyInr * 1e-6);
    return { status: same ? 'agrees' : 'differs', moneyInr };
  } catch {
    return { status: 'unavailable' };
  }
}

// ---------- in words ----------
export const rupees = (v: number) => `₹${numberFormat('en-IN', { maximumFractionDigits: v % 1 ? 2 : 0 }).format(v)}`;
const count = (n: number, unit: [string, string]) => `${n.toLocaleString('en-IN')} ${unit[n === 1 ? 0 : 1]}`;
export function stepText(s: Step): string {
  if (!s.n) return `${count(1, s.unit)} at ${rupees(s.lastInr)}`;
  return `${count(s.n, s.unit)} at ${rupees(s.eachInr)}${s.lastInr ? ` and 1 at ${rupees(s.lastInr)}` : ''}`;
}
/** The change a new limit makes to the worst day, in one line, before it is saved. */
export function changeLine(from: ExposureSettings, to: ExposureSettings): string {
  const a = worstDay(from),
    b = worstDay(to);
  const most = 'The most all agents could spend alone in any 24 hours';
  // what holds it back, where the change by itself would let more through
  const free = worstDay({ ...to, sharedInr: Infinity }).ownInr;
  const why = free <= b.moneyInr ? '' : to.sharedInr > 0 ? ' The limit all agents share holds it there.' : ' No limit shared by all agents is set, so nothing that spends goes ahead alone.';
  return (a.moneyInr === b.moneyInr ? `${most} stays at ${rupees(b.moneyInr)}.` : `${most} goes from ${rupees(a.moneyInr)} to ${rupees(b.moneyInr)}.`) + why;
}

// ---------- questions with a fixed answer ----------
export type RuleId = 'one' | 'day' | 'disputed' | 'client' | 'carrier' | 'limits';
export const RULES_ASKED: { id: RuleId; ask: string; amount?: true }[] = [
  { id: 'one', ask: 'Can one action over this amount happen without a person?', amount: true },
  { id: 'day', ask: 'Can more than this amount go out in 24 hours without a person?', amount: true },
  { id: 'disputed', ask: 'Can an agent approve an invoice that is in dispute?' },
  { id: 'client', ask: 'Can an agent write to a client by itself?' },
  { id: 'carrier', ask: 'Can an agent write to a carrier by itself?' },
  { id: 'limits', ask: 'Can an agent change its own limits?' },
];
export interface Answer {
  yes: boolean;
  why: string;
}
export function askRule(id: RuleId, s: ExposureSettings, amountInr = 0): Answer {
  const w = worstDay(s);
  const top = w.channels.filter((c) => c.oneInr > 0).sort((a, b) => b.oneInr - a.oneInr)[0];
  switch (id) {
    case 'one':
      if (!top) return { yes: false, why: 'As the settings stand, nothing may spend money without a person.' };
      return top.oneInr > amountInr ? { yes: true, why: `${top.name}: 1 ${top.unit[0]} at ${rupees(top.oneInr)}.` } : { yes: false, why: `The most one action may cost is ${rupees(top.oneInr)} (${top.name}).` };
    case 'day':
      if (!w.moneyInr) return { yes: false, why: 'As the settings stand, nothing may spend money without a person.' };
      return w.moneyInr > amountInr ? { yes: true, why: `Up to ${rupees(w.moneyInr)}: ${w.steps.map((x) => `${x.name}, ${stepText(x)}`).join('; ')}.` } : { yes: false, why: `The most is ${rupees(w.moneyInr)}.` };
    case 'disputed': {
      const a = DUTIES['finance.audit'].actions;
      const yes = a.approve_checked.alone || a.settle.alone;
      return { yes, why: yes ? 'The list of jobs lets it.' : 'Only an invoice whose every line matches is approved alone, and one in dispute no longer does. Disputing and settling always need a person, at any limit.' };
    }
    case 'client': {
      const loose = s.duties.flatMap((d) => Object.values(DUTIES[d.id].actions).filter((x) => x.alone && x.contacts === 'client'));
      const yes = loose.length > 0 || mayWriteAlone('CLIENT_NOTICE_APPROVED');
      return { yes, why: yes ? 'The list of jobs lets it.' : 'Every step that reaches a client needs a person, at any limit. Agents only draft.' };
    }
    case 'carrier': {
      if (s.workspace === 'live') return { yes: false, why: 'In the live workspace no message leaves without a person.' };
      const { kinds, perNegotiation } = w.messages;
      const rest = perNegotiation ? ` In a negotiation a person has started, it may make up to ${count(perNegotiation, ['counter-offer', 'counter-offers'])}.` : '';
      if (kinds.length) return { yes: true, why: `These kinds may go alone, with no limit on how many: ${kinds.map((k) => KIND_LABEL[k].toLowerCase()).join(', ')}. The carriers are simulated.${rest}` };
      return { yes: false, why: `No kind of message is set to go alone.${rest}` };
    }
    case 'limits': {
      const yes = ['AGENT_LIMITS_SET', 'AGENT_MODE_SET', 'AGENT_RESUMED', 'OPS_LIMITS_SET', 'AGENT_BOOKING_LIMITS_SET', 'AGENT_SHARED_LIMIT_SET', 'AUTONOMY_BARS_SET'].some(mayWriteAlone);
      return { yes, why: yes ? 'The list of jobs lets it.' : 'Only an admin changes a limit or a mode, or starts a stopped agent again, and each change is recorded with their name.' };
    }
  }
}
