// The ops room. A team of agents works one incident: the twin prices every move that is still open,
// the desks choose among those moves (they cannot invent new ones), finance checks them against the
// money at stake, comms drafts the client notices, and the tower lead assembles a plan. Nothing happens
// until a person approves it, or until it falls inside the limits they set for acting alone.
// The numbers in a plan come from the twin, never from the language model.
import * as clock from './clock';
import { dateFormat } from './intl';
import { PAYBACK, stillPropose } from './overrides';
import { exact, fits, greedy, marginal } from './select';
import { paysAlone, priceSets, SET_MOVES, setItems, whyLeft, withBase, type LeftWhy, type OnTop, type SetPrice } from './jointmoves';
import type { LateCost } from './lateness';
import type { ExceptionState, KernelEvent, ShipmentState } from './types';
import { CLIENT, LOC } from './ref';
import { H, evtId, hash } from './ids';
import type { Incident } from './radar';
import { runTwin, type CostModel, type Effect, type Mods, type StepModel } from './twin';
import { candidatesFor, defaultCapacity, LEVER, resourceLabel, type Candidate, type LeverKind } from './mitigate';
import type { FamilyId } from './eventfamily';
import { checkMoves } from './checker';
import { isDesk } from './agents/contract';

/** The team: the six who sit in this room, and the desks that only do everyday work (#1180, agents/registry.ts). A job
 *  belongs to one of them; never add a second agent for a job one already has. */
export type AgentId = 'twin' | 'lead' | 'carrier' | 'customs' | 'finance' | 'comms' | 'intake' | 'planning' | 'checker';
export const ROOM: AgentId[] = ['twin', 'lead', 'carrier', 'customs', 'finance', 'comms'];
export const AGENT: Record<AgentId, { name: string; role: string; mark: string }> = {
  twin: { name: 'Twin analyst', role: 'Prices every option by simulating it', mark: 'TW' },
  lead: { name: 'Tower lead', role: 'Sets priorities and owns the plan', mark: 'TL' },
  carrier: { name: 'Carrier desk', role: 'Terminals, hauliers and carrier recovery', mark: 'CD' },
  customs: { name: 'Customs desk', role: 'Brokers and clearance', mark: 'CU' },
  finance: { name: 'Finance', role: 'Checks cost against exposure', mark: 'FI' },
  comms: { name: 'Client comms', role: 'Tells clients early, with dates', mark: 'CC' },
  intake: { name: 'Intake desk', role: 'Reads mail and documents', mark: 'IN' },
  planning: { name: 'Planning desk', role: 'Watches demand, stock and trips', mark: 'PL' },
  checker: { name: 'Checker', role: 'Looks for faults in what the others propose', mark: 'CH' },
};
export interface Msg {
  agent: AgentId;
  at: number;
  text: string;
  picks?: string[]; // action ids chosen
  cuts?: { id: string; why: string }[];
  byRule?: boolean; // written by the fallback rules, not by Claude
}
export interface PlanAction extends Candidate {
  pBase: number; // chance of a late delivery if we do nothing
  pPlan: number; // with this move alone
  savedH: number;
  /** on the table, what it avoids alone; in a plan, what it adds to the moves before it on the same shipment (jointmoves.ts) */
  avoidedInr: number;
  onTop?: OnTop;
  /** it costs more than it avoids, and is proposed to protect a premium client */
  protects?: true;
  by: AgentId;
  reason: string;
  /** what lateness costs on this shipment, as used to price the move (kernel/lateness.ts) */
  lateCost?: LateCost;
}
export interface Notice {
  clientId: string;
  subject: string;
  body: string;
}
export interface Forecast {
  ships: number;
  lateBase: number;
  latePlan: number;
  exposureBase: number;
  exposurePlan: number;
  costInr: number;
  /** how lateness was costed: each shipment's own figures, the flat assumption, or a mix */
  costBasis?: 'own' | 'flat' | 'mixed';
}
export interface Plan {
  id: string;
  ref: string;
  incidentId: string;
  incidentTitle: string;
  createdAt: number;
  by: string;
  mode: 'agents' | 'rules';
  transcript: Msg[];
  options: number; // moves the twin priced
  actions: PlanAction[];
  notices: Notice[];
  carrierAsk: string;
  summary: string;
  watch: string[];
  forecast: Forecast;
  perShip: { sid: string; ref: string; clientId: string; plannedEta: number; pBase: number; pPlan: number; etaPlan: number }[];
  exceptions: { id: string; sid: string }[];
  budgetInr: number;
  /** scarce capacity the moves draw on: what was available, where it came from, and how much the plan uses */
  resources?: { id: string; label: string; cap: number; used: number; source: 'default' | 'set' }[];
  /** how the set of moves was chosen within the limits */
  selection?: Selection;
  /** moves worth making that were left out because a resource ran out */
  cutForCapacity?: { id: string; ref: string; resource: string }[];
  /** every move the twin priced, chosen or not, for the trade-off frontier (#244) */
  candidates?: PlanAction[];
  /** sets of moves on one shipment, priced together (#1592) */
  sets?: SetPrice[];
  /** the plan this one revises, when a person picked another point on the frontier */
  revises?: string;
  /** a weather warning the plan was priced around (#456): its delay is an assumption, in both futures */
  weather?: { id: string; name: string; assumes: string[]; effects: Effect[] };
  /** a branch that came with the plan (#1493): where it was tried, for the person approving to open and look around.
   *  Branches are kept in one browser, so it opens only where it was made. */
  branch?: { id: string; name: string; colour: string };
}
export interface Selection {
  method: 'exact' | 'best found' | 'greedy';
  value: number; // net value of the chosen set, INR, as if moves add up
  greedyValue: number; // the same, taking the best moves one by one
  bound: number; // the most any set could be worth (equals value when exact)
  ms: number;
  nodes: number;
  extra: { resource: string; label: string; value: number }[]; // what one more unit of each fully used resource is worth
  budgetStep: number;
  budgetValue: number; // what that much more budget is worth
}
export type OpsEvent =
  | { type: 'MITIGATION'; kind: LeverKind; legSeq: number; costInr: number; planId: string }
  | { type: 'OPS_PLAN'; plan: Plan }
  | { type: 'OPS_PLAN_DECIDED'; planId: string; approved: string[]; auto: boolean; rejected?: boolean }
  /** an admin setting the room's level and money limits (#247); admin only, see roles.ts */
  | { type: 'OPS_LIMITS_SET'; level: 0 | 1 | 2; perActionInr: number; perIncidentInr: number; perDayInr?: number }
  /** moves the room ordered with no person approving them, and the limit that let it (#247) */
  | { type: 'OPS_ACTED_ALONE'; planId: string; approved: string[]; costInr: number; limits: Limits; limitsSetBy?: string; limitsSetAt?: number };

/** Security-pack family of each OpsEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const OPS_EVENT_FAMILY: Record<OpsEvent['type'], FamilyId> = {
  MITIGATION: 'automation',
  OPS_PLAN: 'automation',
  OPS_PLAN_DECIDED: 'automation',
  OPS_LIMITS_SET: 'automation',
  OPS_ACTED_ALONE: 'automation',
};

export interface PlanState extends Plan {
  /** rejected: a person turned the whole plan down (from an alert link, #104); a later approval clears it */
  decided?: { at: number; by: string; approved: string[]; auto: boolean; rejected?: boolean };
}
export function projectPlans(events: KernelEvent[]): PlanState[] {
  const m = new Map<string, PlanState>();
  for (const e of events) {
    if (e.type === 'OPS_PLAN') m.set(e.plan.id, { ...e.plan });
    else if (e.type === 'OPS_PLAN_DECIDED') {
      const p = m.get(e.planId);
      if (p) {
        const approved = [...new Set([...(p.decided?.approved ?? []), ...e.approved])];
        p.decided = { at: e.recordedAt, by: e.actor, approved, auto: e.auto && (p.decided?.auto ?? true), ...(e.rejected && !approved.length ? { rejected: true } : {}) };
      }
    }
  }
  return [...m.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export interface Limits {
  level: 0 | 1 | 2; // 0 brief only, 1 propose and wait, 2 act alone inside the limits
  perActionInr: number; // the most one move may cost to be ordered alone; zero means nothing is ordered alone
  perIncidentInr: number; // one plan's budget, and the most its moves ordered alone may cost together
  perDayInr: number; // the most ordered alone in any 24 hours, over every plan (#1395); zero means nothing is ordered alone
}
/** Acting alone is off until an admin turns it on: the per-move limit starts at zero (#247, rule 4). */
export const DEFAULT_LIMITS: Limits = { level: 1, perActionInr: 0, perIncidentInr: 60000, perDayInr: 0 };
export interface LimitsState extends Limits {
  by?: string;
  at?: number;
}
export interface LimitChange {
  at: number;
  by: string;
  from: Limits;
  to: Limits;
  /** turned on, changed or turned off: whether moves may be ordered alone before and after */
  what: 'on' | 'changed' | 'off' | 'set';
}
/** whether the room may order anything at all without a person */
export const actsAlone = (l: Limits) => l.level === 2 && l.perActionInr > 0 && l.perIncidentInr > 0 && l.perDayInr > 0;
const validLimits = (e: { level?: unknown; perActionInr?: unknown; perIncidentInr?: unknown; perDayInr?: unknown }) =>
  (e.level === 0 || e.level === 1 || e.level === 2) && typeof e.perActionInr === 'number' && Number.isFinite(e.perActionInr) && e.perActionInr >= 0 && typeof e.perIncidentInr === 'number' && Number.isFinite(e.perIncidentInr) && e.perIncidentInr >= 0 &&
  (e.perDayInr === undefined || (typeof e.perDayInr === 'number' && Number.isFinite(e.perDayInr) && e.perDayInr >= 0));
/** Every change to the limits, oldest first. Only a person's setting counts: one written as the system is ignored,
 *  since the limits are an admin's decision (the kernel refuses OPS_LIMITS_SET from anyone but an admin). */
export function limitChanges(events: KernelEvent[]): LimitChange[] {
  const out: LimitChange[] = [];
  let cur: Limits = DEFAULT_LIMITS;
  for (const e of events) {
    if (e.type !== 'OPS_LIMITS_SET' || e.actor === 'system' || !validLimits(e)) continue;
    // a setting from before the day had a ceiling has none, so it lets nothing go alone until an admin sets one (#1395)
    const to: Limits = { level: e.level, perActionInr: e.perActionInr, perIncidentInr: e.perIncidentInr, perDayInr: e.perDayInr ?? 0 };
    const a = actsAlone(cur),
      b = actsAlone(to);
    out.push({ at: e.recordedAt, by: e.actor, from: cur, to, what: !a && b ? 'on' : a && !b ? 'off' : a && b ? 'changed' : 'set' });
    cur = to;
  }
  return out;
}
/** The limits in force: the last admin setting, or the defaults (nothing ordered alone). */
export function projectLimits(events: KernelEvent[]): LimitsState {
  const ch = limitChanges(events);
  const last = ch[ch.length - 1];
  return last ? { ...last.to, by: last.by, at: last.at } : { ...DEFAULT_LIMITS };
}
export interface ActedAlone {
  at: number;
  planId: string;
  approved: string[];
  /** null for a decision made before the room recorded what it spent alone */
  costInr: number | null;
  /** absent for a decision made before the room recorded the limits it applied */
  limits?: Limits;
  limitsSetBy?: string;
  limitsSetAt?: number;
}
/** Every time the room ordered moves with no person approving, newest first, for review afterwards (#247). */
export function actedAlone(events: KernelEvent[]): ActedAlone[] {
  const out: ActedAlone[] = [];
  for (const e of events)
    if (e.type === 'OPS_ACTED_ALONE') out.push({ at: e.recordedAt, planId: e.planId, approved: e.approved, costInr: e.costInr, limits: e.limits, ...(e.limitsSetBy ? { limitsSetBy: e.limitsSetBy } : {}), ...(e.limitsSetAt ? { limitsSetAt: e.limitsSetAt } : {}) });
  // a plan decided alone before OPS_ACTED_ALONE existed still ordered moves with no person: list it too (#364)
  const recorded = new Set(out.map((x) => x.planId));
  for (const e of events)
    if (e.type === 'OPS_PLAN_DECIDED' && e.auto && !e.rejected && e.approved.length && !recorded.has(e.planId)) {
      recorded.add(e.planId);
      out.push({ at: e.recordedAt, planId: e.planId, approved: e.approved, costInr: null });
    }
  return out.sort((a, b) => b.at - a.at);
}
const DAY = 24 * H;
const moveKey = (sid: string, kind: string, legSeq: number) => `${sid}|${kind}|${legSeq}`;
/**
 * What the room ordered with no person approving in the 24 hours before `t`, over every plan, in rupees (#1395). Read from the
 * moves themselves and from the record of each decision, because a delivered shipment's moves leave the log with it. A move is
 * made once on a shipment, so one seen twice counts once. A decision with neither a price nor its plan on record leaves no room.
 */
export function spentAlone(events: readonly KernelEvent[], t: number): number {
  const lately = events.filter((e) => e.recordedAt > t - DAY);
  const plans = new Map<string, Plan>();
  const cost = new Map<string, number>();
  const add = (key: string, inr: number) => void cost.set(key, Math.max(cost.get(key) ?? 0, inr));
  const priced = new Set(lately.flatMap((e) => (e.type === 'OPS_ACTED_ALONE' ? [e.planId] : [])));
  for (const e of events) if (e.type === 'OPS_PLAN') plans.set(e.plan.id, e.plan);
  for (const e of lately) {
    if (e.type === 'MITIGATION' && e.actor === 'system') add(moveKey(e.shipmentId, e.kind, e.legSeq), e.costInr);
    const alone = e.type === 'OPS_ACTED_ALONE' || (e.type === 'OPS_PLAN_DECIDED' && e.auto && !e.rejected && !priced.has(e.planId));
    if (!alone || !e.approved.length) continue;
    const moves = e.approved.map((id) => plans.get(e.planId)?.actions.find((a) => a.id === id));
    if (moves.every((m) => !!m)) for (const m of moves) add(moveKey(m!.sid, m!.kind, m!.legSeq), m!.costInr);
    else add(`plan|${e.planId}`, e.type === 'OPS_ACTED_ALONE' ? e.costInr : Infinity);
  }
  return [...cost.values()].reduce((a, c) => a + c, 0);
}
/**
 * The last check before the ops room's records are written, whoever wrote them (#1395): acting alone is not turned on without a
 * ceiling for the day, and nothing ordered alone takes the day over it. `log` holds what was written here and is not back yet.
 */
export function guardRoom(written: readonly KernelEvent[], log: () => readonly KernelEvent[], t: number, workspace: 'live' | 'sandbox' = 'sandbox', me: () => string = () => ''): void {
  for (const e of written)
    if (e.type === 'OPS_LIMITS_SET' && (!validLimits(e) || (e.level === 2 && !((e.perDayInr ?? 0) > 0))))
      throw new Error('Set the most the ops room may order alone in any 24 hours before it may act alone.');
  const person = (actor: string) => { const signedIn = me(); return !!signedIn && actor === signedIn && signedIn !== 'system' && signedIn !== 'sim' && !isDesk(signedIn); };
  if (workspace === 'live' && written.some((e) => (e.type === 'MITIGATION' && !person(e.actor)) || (e.type === 'OPS_ACTED_ALONE' && e.approved.length > 0) || (e.type === 'OPS_PLAN_DECIDED' && e.approved.length > 0 && (e.auto || !person(e.actor)))))
    throw new Error('The move price is assumed. In Live a person must approve it, whatever the limit.');
  if (!written.some((e) => (e.type === 'MITIGATION' && e.actor === 'system') || e.type === 'OPS_ACTED_ALONE' || (e.type === 'OPS_PLAN_DECIDED' && e.auto && e.approved.length > 0))) return;
  const before = log();
  const was = spentAlone(before, t);
  const now = spentAlone([...before, ...written], t);
  if (now === was && Number.isFinite(was)) return; // the record of moves already counted
  const lim = projectLimits(before as KernelEvent[]);
  if (!actsAlone(lim)) throw new Error('The ops room may not order a move alone, so a person must approve.');
  if (now > lim.perDayInr) throw new Error(overDay(lim, was));
}
const overDay = (lim: Limits, spent: number) => `Over the most the ops room may order alone in 24 hours (${Math.round(lim.perDayInr)} INR, ${Number.isFinite(spent) ? `${Math.round(spent)} INR used` : 'use unknown'}), so a person must approve.`;

/** what the room may do without asking: small, clearly worthwhile moves of kinds that have earned it (#247), up to
 *  the limits. Moves only: nothing here contacts a client, which always needs a person (rule 4). `spentInr` is what
 *  it has ordered alone in the last 24 hours (`spentAlone`) and `sharedLeftInr` what every agent together may still spend
 *  (`sharedLeft`, #1459): a plan gets only what is left of both. */
export function withinLimits(plan: Plan, lim: Limits, earned: Set<LeverKind>, spentInr: number, sharedLeftInr: number): string[] {
  if (!actsAlone(lim) || !(sharedLeftInr > 0)) return [];
  // a plan that its joint forecast shows losing money is for a person, whatever it protects (#1592)
  if (plan.forecast && plan.forecast.exposureBase - plan.forecast.exposurePlan < plan.forecast.costInr) return [];
  // only kinds of move that have earned autonomy from their record are ordered alone, and only moves that pay for
  // themselves by what they add to the others on the same shipment
  const before = new Set((plan as Partial<PlanState>).decided?.approved ?? []);
  const actions = paysAlone(plan.actions, before).filter((a) => earned.has(a.kind));
  // only moves that pay for themselves and are within the per-move limit; the best set of them within the
  // plan's budget, what is left of the day and the plan's capacities
  const caps = new Map((plan.resources ?? []).map((r) => [r.id, r.cap]));
  const items = actions.filter((a) => a.costInr >= 0 && a.costInr <= lim.perActionInr && a.avoidedInr >= a.costInr).map((a) => ({ id: a.id, value: Math.max(1, a.avoidedInr - a.costInr), cost: a.costInr, uses: a.uses ?? [] }));
  const ids = exact(items, { budget: Math.max(0, Math.min(lim.perIncidentInr, lim.perDayInr - spentInr, sharedLeftInr)), capacity: (r) => caps.get(r) ?? defaultCapacity(r) }).ids;
  // a move on top of another goes only with it
  return withBase(plan.actions, ids, before);
}

/** The events that record a person's decision on a plan: the moves ordered, the plan's open exceptions taken
 *  over, and the decision itself. One definition for the ops room (kernel.tsx) and for an approval by link
 *  (server/notify). An approved move is ordered only if its shipment is still open and has not had that move. */
export function decisionEvents(
  plan: PlanState,
  approved: string[],
  ships: Map<string, ShipmentState>,
  exceptions: ExceptionState[],
  who: string,
  auto: boolean,
  t: number,
  alone?: { limits: LimitsState; earned: Set<LeverKind>; spentInr: number; sharedLeftInr: number },
): { events: KernelEvent[]; moves: number; exceptions: number } {
  // ids and budget are checked in code, whoever approves (rule 4)
  const known = new Set(plan.actions.map((a) => a.id));
  const bad = approved.filter((id) => !known.has(id));
  if (bad.length) throw new Error(`Not moves of plan ${plan.ref}: ${bad.join(', ')}`);
  const previous = new Set(plan.decided?.approved ?? []);
  const combined = new Set([...previous, ...approved]);
  let total = plan.actions.filter((a) => combined.has(a.id)).reduce((s, a) => s + a.costInr, 0);
  if (total > plan.budgetInr) throw new Error(`The moves cost ${Math.round(total)} INR, over the plan's budget of ${Math.round(plan.budgetInr)} INR`);
  // with no person approving, every move must be one the limits in force allow: an earned kind, under the per-move
  // limit, the set within the plan's budget (#247), what is left of the day (#1395) and of the limit all agents share (#1459). With no limits given, nothing is ordered alone.
  if (auto) {
    if (!alone) throw new Error('No person approved these moves, and no limit for acting alone was given.');
    const may = (spent: number, left: number) => withinLimits(plan, alone.limits, alone.earned, spent, left);
    const ok = new Set(may(alone.spentInr, alone.sharedLeftInr));
    const over = approved.filter((id) => !ok.has(id));
    if (over.length && may(alone.spentInr, Infinity).length > ok.size) throw new Error('Over what all agents together may still spend alone in these 24 hours, so a person must approve.');
    if (over.length && may(0, Infinity).length > ok.size) throw new Error(overDay(alone.limits, alone.spentInr));
    if (over.length) throw new Error(`Not within the limit for acting alone, so a person must approve: ${over.join(', ')}`);
    // the Checker reads each move again (#1189): one with a fault is left in the plan for a person
    const faults = checkMoves(plan, approved, ships);
    // and with it whatever stood on it: its saving was worked out on top of the move that is not going
    approved = withBase(plan.actions, approved.filter((id) => !faults.has(id)), previous);
    if (!approved.length) return { events: [], moves: 0, exceptions: 0 };
    total = plan.actions.filter((a) => previous.has(a.id) || approved.includes(a.id)).reduce((s, a) => s + a.costInr, 0);
  }
  const events: KernelEvent[] = [];
  let moves = 0;
  for (const a of plan.actions) {
    if (previous.has(a.id) || !approved.includes(a.id)) continue;
    const s = ships.get(a.sid);
    if (!s || s.actualDelivery || (s.mitigations ?? []).some((g) => g.kind === a.kind && g.legSeq === a.legSeq)) continue;
    events.push({ id: evtId('ops', plan.id, a.id), aggregateId: a.sid, shipmentId: a.sid, type: 'MITIGATION', kind: a.kind, legSeq: a.legSeq, costInr: a.costInr, planId: plan.id, occurredAt: t, recordedAt: t, source: 'manual', actor: auto ? 'system' : who } as KernelEvent);
    moves++;
  }
  let n = 0;
  const base = (sid: string, id: string) => ({ aggregateId: id, shipmentId: sid, occurredAt: t, recordedAt: t, source: 'manual' as const, actor: who });
  for (const x of plan.exceptions) {
    const cur = exceptions.find((e) => e.id === x.id);
    if (!cur || cur.state === 'resolved' || cur.state === 'cleared') continue;
    if (cur.state === 'open') events.push({ ...base(x.sid, x.id), id: evtId('manual', x.id, 'ACK', who), type: 'EXC_ACK', exceptionId: x.id } as KernelEvent);
    if (!cur.assignee) events.push({ ...base(x.sid, x.id), id: evtId('manual', x.id, 'ASSIGN', who, plan.id), type: 'EXC_ASSIGN', exceptionId: x.id, assignee: who } as KernelEvent);
    events.push({ ...base(x.sid, x.id), id: evtId('manual', x.id, 'C', plan.id), type: 'EXC_COMMENT', exceptionId: x.id, text: `Handled under ops plan ${plan.ref}: ${plan.incidentTitle}.` } as KernelEvent);
    n++;
  }
  events.push({ id: evtId('ops', plan.id, 'decided', t), aggregateId: plan.id, shipmentId: '_ops', type: 'OPS_PLAN_DECIDED', planId: plan.id, approved, auto, occurredAt: t, recordedAt: t, source: 'manual', actor: auto ? 'system' : who } as KernelEvent);
  if (auto && alone && approved.length) {
    const { by, at, ...limits } = alone.limits;
    events.push({ id: evtId('ops', plan.id, 'alone', t), aggregateId: plan.id, shipmentId: '_ops', type: 'OPS_ACTED_ALONE', planId: plan.id, approved, costInr: total, limits, ...(by ? { limitsSetBy: by } : {}), ...(at ? { limitsSetAt: at } : {}), occurredAt: t, recordedAt: t, source: 'manual', actor: 'system' } as KernelEvent);
  }
  return { events, moves, exceptions: n };
}

/** A person turning the whole plan down: no moves ordered, nothing taken over. */
export function rejectionEvent(plan: Plan, who: string, t: number): KernelEvent {
  return { id: evtId('ops', plan.id, 'rejected', t), aggregateId: plan.id, shipmentId: '_ops', type: 'OPS_PLAN_DECIDED', planId: plan.id, approved: [], auto: false, rejected: true, occurredAt: t, recordedAt: t, source: 'manual', actor: who } as KernelEvent;
}

/** how a decided plan is turning out, from deliveries since */
export function planOutcome(p: PlanState, ships: Map<string, ShipmentState>, lateThrH: (s: ShipmentState) => number) {
  let delivered = 0,
    late = 0;
  for (const x of p.perShip) {
    const s = ships.get(x.sid);
    if (!s?.actualDelivery) continue;
    delivered++;
    if ((s.actualDelivery - s.plannedEta) / H > lateThrH(s)) late++;
  }
  const done = p.perShip.filter((x) => ships.get(x.sid)?.actualDelivery);
  return { delivered, late, total: p.perShip.length, expectedLateBase: done.reduce((a, x) => a + x.pBase, 0), expectedLatePlan: done.reduce((a, x) => a + x.pPlan, 0) };
}

// ---------------- convening the room ----------------
export interface RoomCtx {
  incident: Incident;
  incidents: Incident[];
  own: Map<string, ShipmentState>;
  exceptions: ExceptionState[];
  model: StepModel;
  cost: CostModel;
  budgetInr: number;
  /** capacity per resource for this incident, as entered by a person; anything missing uses its default (an assumption) */
  capacity?: Record<string, number>;
  me: string;
  /** what people have approved of each kind of move (#246); a kind they keep turning down is held to a higher bar */
  acceptance?: import('./overrides').Acceptance[];
  /** a weather warning to plan around (#456): its effects are assumed in the baseline and in every move's future
   *  alike, so moves are priced against the same assumption; never added to the radar's measured delay */
  weather?: { id: string; name: string; effects: Effect[]; assumes: string[] };
  /** one call to Claude that returns JSON; null when Claude is not available */
  ask: ((prompt: string, signal?: AbortSignal) => Promise<any>) | null;
}
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct = (p: number) => `${Math.round(p * 100)}%`;
const dd = (t: number) => dateFormat('en-GB', { day: '2-digit', month: 'short' }).format(t);
const clip = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The ops room's rule for a move: its avoided exposure covers its cost, or it cuts a premium client's late chance by 20 points. Shared with the scenario room (#184). */
export function worthByRule(o: { avoidedInr: number; costInr: number; clientId: string; pBase: number; pPlan: number }): boolean {
  return o.avoidedInr >= o.costInr || (CLIENT[o.clientId]?.sla === 'premium' && o.pBase - o.pPlan >= 0.2);
}

/** Futures a plan and each of its moves are played on. */
const FUTURES = 400;

export async function convene(ctx: RoomCtx, onMsg: (m: Msg) => void, signal?: AbortSignal): Promise<Plan> {
  const t = clock.now();
  const inc = ctx.incident;
  const world = ctx.weather?.effects;
  const transcript: Msg[] = [];
  const say = (m: Omit<Msg, 'at'>) => {
    const msg = { ...m, at: clock.now() };
    transcript.push(msg);
    onMsg(msg);
  };
  // --- the twin prices what is on the table
  const affected = [...inc.affected].sort((a, b) => Number(b.willGoLate) - Number(a.willGoLate) || Number(b.premium) - Number(a.premium) || a.dueAt - b.dueAt).slice(0, 16);
  const ships = affected.map((a) => ctx.own.get(a.sid)).filter((s): s is ShipmentState => !!s && !s.actualDelivery);
  const options: PlanAction[] = [];
  // a shipment is played on the futures it has in the plan's own forecast below, so a move's saving and the plan's add up
  const place = Object.fromEntries(ships.map((s, i) => [s.id, i]));
  const play = (s: ShipmentState, ms: { kind: LeverKind; legSeq: number }[]) => runTwin(ctx.model, [s], t, null, ctx.incidents, FUTURES, ctx.cost, new Map([[s.id, ms.map((c) => ({ kind: c.kind, legSeq: c.legSeq }))]]), world, place);
  for (const s of ships) {
    for (const c of candidatesFor(s)) {
      const r = play(s, [c]);
      const x = r.ships[0];
      if (!x) continue;
      const savedH = x.base.p50 - x.scen.p50;
      if (savedH < 1 && x.base.pLate - x.scen.pLate < 0.03) continue;
      options.push({ ...c, pBase: x.base.pLate, pPlan: x.scen.pLate, savedH: +savedH.toFixed(1), avoidedInr: Math.round(r.costBase - r.costScen), by: 'twin', reason: '', lateCost: x.lateCost });
    }
  }
  options.sort((a, b) => b.avoidedInr - b.costInr - (a.avoidedInr - a.costInr));
  const sets = priceSets(options, (ms) => {
    const r = play(ctx.own.get(ms[0].sid)!, ms);
    const x = r.ships[0];
    return x ? { avoidedInr: Math.round(r.costBase - r.costScen), pPlan: x.scen.pLate, savedH: +(x.base.p50 - x.scen.p50).toFixed(1) } : null;
  });
  const short = new Map(options.map((o, i) => [`a${i + 1}`, o]));
  const resIds = [...new Set(options.flatMap((o) => o.uses.map((u) => u.resource)))];
  const capOf = (id: string) => ctx.capacity?.[id] ?? defaultCapacity(id);
  const sid2short = new Map([...short].map(([k, o]) => [o.id, k]));
  // the model talks about moves by their board ids (a1, a2…); people read shipment references instead
  const named = (text: string) => text.replace(/\b[aA](\d{1,3})\b/g, (m, n) => {
    const o = short.get(`a${n}`);
    return o ? `${o.ref} (${LEVER[o.kind].label.toLowerCase()})` : m;
  });
  const said = (x: unknown, n: number) => named(clip(x, n));
  const why = (o: PlanAction) => `${o.onTop ? 'adds' : 'avoids'} ${inr(o.avoidedInr)} of exposure ${o.onTop ? 'avoided ' : ''}for ${inr(o.costInr)}; late chance ${pct(o.pBase)} → ${pct(o.pPlan)}`;
  const nothing = runTwin(ctx.model, ships, t, null, ctx.incidents, 300, ctx.cost, undefined, world);
  // an estimate, said as one, with its assumption (rules 8 and 10)
  const wxNote = ctx.weather ? ` Every future here, with and without a move, also assumes ${ctx.weather.name}: an estimated delay, not measured.` : '';
  say({
    agent: 'twin',
    text: ships.length
      ? `${ships.length} of our shipments are in its path. If we do nothing, about ${nothing.expBase.toFixed(1)} of them deliver late, with ${inr(nothing.costBase)} of exposure. I simulated every move still open and found ${options.length} that would change a delivery. Nobody can end the disruption itself; these only buy time around it.${wxNote}`
      : `None of our shipments are in its path right now, so there is nothing to act on. I will keep watching.${wxNote}`,
  });

  const board = [
    `INCIDENT: ${inc.title}. Severity ${inc.severity}. ${inc.n} shipments across the network observed running ${inc.excessH} h over normal${inc.kind === 'carrier' ? ' against peer carriers on the same lanes' : ''}. First seen ${dd(inc.startedAt)}.`,
    ...(ctx.weather ? [`WEATHER ASSUMED IN EVERY FORECAST: ${ctx.weather.name}. ${ctx.weather.assumes.join(' ')}`] : []),
    `OUR SHIPMENTS IN ITS PATH (twin forecast if we do nothing):`,
    ...nothing.ships.map((x) => `- ${x.ref} | ${CLIENT[x.clientId]?.name ?? x.clientId}${x.premium ? ' (premium SLA)' : ''} | planned ${dd(x.plannedEta)} | late chance ${pct(x.base.pLate)} | likely ${dd(x.plannedEta + x.base.p50 * H)}`),
    `POSSIBLE MOVES (priced by the digital twin; you may ONLY choose ids from this list):`,
    ...[...short].map(([k, o]) => `- ${k} | ${o.ref} | ${CLIENT[o.clientId]?.short ?? o.clientId} | ${LEVER[o.kind].label} at ${o.where} | cost ${inr(o.costInr)} | late chance ${pct(o.pBase)} -> ${pct(o.pPlan)} | saves ${o.savedH} h | exposure avoided ${inr(o.avoidedInr)}${o.co2Kg ? ` | adds ${Math.round(o.co2Kg)} kg CO2e` : ''}`),
    `BUDGET for this incident: ${inr(ctx.budgetInr)}. Nobody can end the disruption itself.`,
    ...(resIds.length ? [`CAPACITY (hard limits; each move uses one): ${resIds.map((id) => `${resourceLabel(id)}: ${capOf(id)}`).join('; ')}.`] : []),
  ].join('\n');
  const frame = (who: AgentId, task: string, shape: string) =>
    `You are the ${AGENT[who].name} in a 4PL control tower's incident room (${AGENT[who].role}). Speak like a seasoned logistics operator: concrete, brief, no filler. Use only the facts on the board; do not invent numbers, carriers' statements or options. Ids like a1 are for the pick lists only: in your text, name a move by its full shipment reference (for example 4PL-2611-0093, never 0093).\n\n${board}\n\nYOUR TASK: ${task}\n\nReturn only JSON: ${shape}`;
  const valid = (ids: unknown, desk?: 'carrier' | 'customs') =>
    (Array.isArray(ids) ? ids : [])
      .map((x) => String(x))
      .filter((k) => short.has(k) && (!desk || LEVER[short.get(k)!.kind].desk === desk));
  const cutsOf = (x: unknown) => (Array.isArray(x) ? x : []).filter((c: any) => short.has(String(c?.id))).slice(0, 4).map((c: any) => ({ id: short.get(String(c.id))!.id, why: named(clip(c.why, 140)) }));
  const worth = worthByRule;

  let mode: Plan['mode'] = ctx.ask ? 'agents' : 'rules';
  const picked = new Map<string, { by: AgentId; reason: string }>();
  let carrierAsk = '';
  let summary = '';
  let watch: string[] = [];
  let notices: Notice[] = [];
  const ruleDesk = (desk: 'carrier' | 'customs') => {
    const mine = options.filter((o) => LEVER[o.kind].desk === desk && worth(o));
    for (const o of mine) picked.set(o.id, { by: desk, reason: `By rule: ${why(o)}` });
    say({ agent: desk, byRule: true, text: mine.length ? `By rule: take every move whose avoided exposure covers its cost, and any that cuts a premium client's late chance by 20 points.` : 'By rule: no move here pays for itself.', picks: mine.map((o) => o.id) });
  };

  if (options.length && ctx.ask) {
    try {
      const r = await ctx.ask(frame('lead', 'Open the incident. Say what matters most here and which shipments or clients to protect first, given the SLA tiers and late chances.', '{"assessment":"under 60 words","priorities":["up to 3 short priorities"]}'), signal);
      say({ agent: 'lead', text: [said(r?.assessment, 500), ...(Array.isArray(r?.priorities) ? r.priorities.slice(0, 3).map((p: unknown, i: number) => `${i + 1}. ${said(p, 160)}`) : [])].filter(Boolean).join('\n') });
    } catch {
      mode = 'rules';
    }
  }
  if (options.length && mode === 'agents' && ctx.ask) {
    const desk = async (who: 'carrier' | 'customs') => {
      const mine = [...short].filter(([, o]) => LEVER[o.kind].desk === who);
      if (!mine.length) return say({ agent: who, text: 'Nothing on my desk can move these shipments.' });
      try {
        const r = await ctx.ask!(
          frame(
            who,
            who === 'carrier'
              ? 'From the possible moves, choose the priority-discharge and express-final-leg moves worth making, and say why. Also write the one thing to ask the carriers or terminal for.'
              : 'From the possible moves, choose the priority-customs moves worth making, and say why.',
            `{"say":"under 70 words","pick":["ids"],"skip":[{"id":"","why":"under 15 words"}]${who === 'carrier' ? ',"carrierAsk":"under 45 words"' : ''}}`,
          ),
          signal,
        );
        const ids = valid(r?.pick, who);
        for (const k of ids) picked.set(short.get(k)!.id, { by: who, reason: `${AGENT[who].name}: ${why(short.get(k)!)}` });
        if (who === 'carrier') carrierAsk = clip(r?.carrierAsk, 400);
        say({ agent: who, text: said(r?.say, 600) || 'No comment.', picks: ids.map((k) => short.get(k)!.id), cuts: cutsOf(r?.skip) });
      } catch {
        ruleDesk(who);
      }
    };
    await Promise.all([desk('carrier'), desk('customs')]);
    // finance
    if (picked.size) {
      const list = [...picked.keys()].map((id) => `${sid2short.get(id)} (${inr(options.find((o) => o.id === id)!.costInr)} for ${inr(options.find((o) => o.id === id)!.avoidedInr)} avoided)`).join(', ');
      try {
        const r = await ctx.ask(frame('finance', `The desks propose: ${list}. Approve what is worth the money and fits the budget; cut what is not. Protecting a premium SLA can justify paying more than the exposure avoided, but say so.`, '{"say":"under 70 words","approve":["ids"],"cut":[{"id":"","why":"under 15 words"}]}'), signal);
        const ok = new Set(valid(r?.approve).map((k) => short.get(k)!.id));
        const cuts = cutsOf(r?.cut);
        if (ok.size || cuts.length) for (const id of [...picked.keys()]) if (!ok.has(id)) picked.delete(id);
        say({ agent: 'finance', text: said(r?.say, 600) || 'Approved as proposed.', picks: [...picked.keys()], cuts });
      } catch {
        say({ agent: 'finance', byRule: true, text: 'Finance did not answer. Keeping the desks’ picks, subject to the budget.' });
      }
    }
  } else if (options.length) {
    ruleDesk('carrier');
    ruleDesk('customs');
  }
  // what people keep turning down is held to a higher bar (#246), and the room says so
  const held = (ctx.acceptance ?? []).filter((x) => x.held);
  if (held.length) {
    const dropped = options.filter((o) => picked.has(o.id) && !stillPropose(ctx.acceptance, o));
    for (const o of dropped) picked.delete(o.id);
    for (const h of held) {
      const mine = dropped.filter((o) => o.kind === h.kind);
      say({ agent: 'lead', byRule: true, text: `People approved ${h.approved} of the last ${h.n} ${LEVER[h.kind].label.toLowerCase()} moves (${Math.round(h.rate * 100)}%, ${Math.round(h.lo * 100)}% to ${Math.round(h.hi * 100)}%), so I propose them only where they pay back at least ${PAYBACK} times their cost.${mine.length ? ` Left out: ${mine.map((o) => o.ref).join(', ')}.` : ''}` });
    }
  }
  // the budget and the capacity limits are enforced in code, whoever chose: the best set of the moves
  // chosen, found exactly (kernel/select.ts), with greedy as the baseline it must match or beat
  // moves on one shipment work on the same delay, so they are chosen as a set, and each must be worth what it adds to the
  // others (jointmoves.ts, #1592). This holds whoever picked them
  const addsUp = (o: PlanAction) => worthByRule(o) && stillPropose(ctx.acceptance, o);
  const chosenFrom = options.filter((o) => picked.has(o.id));
  const { items, movesOf } = setItems(chosenFrom, sets, addsUp);
  const lim = { budget: ctx.budgetInr, capacity: capOf };
  const sel = exact(items, lim);
  const base = greedy(items, lim);
  const planned = movesOf(sel.ids);
  const keep = new Set(planned.map((a) => a.id));
  const used = new Map<string, number>();
  for (const a of planned) for (const u of a.uses) used.set(u.resource, (used.get(u.resource) ?? 0) + u.qty);
  const spent = sel.cost;
  const trimmed: string[] = [];
  const cutForCapacity: { id: string; ref: string; resource: string }[] = [];
  const left: Record<Exclude<LeftWhy, 'room'>, string[]> = { cost: [], refused: [], better: [], unpriced: [] };
  for (const o of chosenFrom) {
    if (keep.has(o.id)) continue;
    picked.delete(o.id);
    const why = whyLeft(o, planned, chosenFrom, sets, addsUp, (ms) => fits(ms, lim));
    const label = `${LEVER[o.kind].label.toLowerCase()} for ${o.ref}`;
    if (why.because !== 'room') {
      const first = why.move?.onTop && chosenFrom.find((a) => a.id === why.move!.onTop!.after[0]);
      const says = why.move ? `${first ? `on top of ${LEVER[first.kind].label.toLowerCase()} it adds` : 'it avoids'} ${inr(why.move.avoidedInr)}, for ${inr(o.costInr)}` : '';
      left[why.because].push(says ? `${label} (${says})` : label);
      continue;
    }
    const full = o.uses.find((u) => (used.get(u.resource) ?? 0) + u.qty > capOf(u.resource));
    if (full) cutForCapacity.push({ id: o.id, ref: o.ref, resource: full.resource });
    else trimmed.push(o.ref);
  }
  const mg = items.length ? marginal(items, lim, sel) : { perResource: [], budgetStep: 100_000, budgetValue: 0 };
  const selection: Selection = { method: sel.method, value: Math.round(sel.value), greedyValue: Math.round(base.value), bound: Math.round(sel.bound), ms: sel.ms, nodes: sel.nodes, extra: mg.perResource.map((x) => ({ resource: x.resource, label: resourceLabel(x.resource), value: Math.round(x.value) })), budgetStep: mg.budgetStep, budgetValue: Math.round(mg.budgetValue) };
  if (left.cost.length) say({ agent: 'finance', byRule: true, text: `Left out, as ${left.cost.length === 1 ? 'it costs' : 'they cost'} more than ${left.cost.length === 1 ? 'it saves' : 'they save'}: ${left.cost.join('; ')}.` });
  if (left.refused.length) say({ agent: 'lead', byRule: true, text: `Left out, as people keep turning down this kind of move and here it pays back less than ${PAYBACK} times its cost: ${left.refused.join('; ')}.` });
  if (left.better.length) say({ agent: 'finance', byRule: true, text: `Left out, as other moves on the same shipment save more together: ${left.better.join('; ')}.` });
  if (left.unpriced.length) say({ agent: 'twin', byRule: true, text: `Left out, as I price at most ${SET_MOVES} moves on one shipment together: ${left.unpriced.join('; ')}.` });
  if (cutForCapacity.length) say({ agent: 'lead', byRule: true, text: `Left out for lack of capacity: ${cutForCapacity.map((c) => `${c.ref} (${resourceLabel(c.resource).toLowerCase()} all taken)`).join(', ')}.` });
  if (trimmed.length) say({ agent: 'finance', byRule: true, text: `Trimmed to the ${inr(ctx.budgetInr)} budget: left out ${[...new Set(trimmed)].join(', ')}, keeping the set of moves worth the most.` });
  if (items.length && sel.value > base.value + 1) say({ agent: 'finance', byRule: true, text: `The best set within the limits is worth ${inr(sel.value)} net, against ${inr(base.value)} taking the best moves one by one.` });

  // in the order of the table, a move on top of another right after it, each with what it adds
  const actions = planned.map((a) => {
    const p = picked.get(a.id)!;
    return { ...a, ...p, ...(a.onTop ? { reason: `${AGENT[p.by].name}: ${why(a)}` } : {}), ...(a.avoidedInr < a.costInr ? { protects: true as const } : {}) };
  });
  const mods: Mods = new Map();
  for (const a of actions) mods.set(a.sid, [...(mods.get(a.sid) ?? []), { kind: a.kind, legSeq: a.legSeq }]);
  const fc = runTwin(ctx.model, ships, t, null, ctx.incidents, FUTURES, ctx.cost, mods, world);
  const forecast: Forecast = { ships: ships.length, lateBase: +fc.expBase.toFixed(1), latePlan: +fc.expScen.toFixed(1), exposureBase: Math.round(fc.costBase), exposurePlan: Math.round(fc.costScen), costInr: spent, costBasis: fc.ships.every((x) => x.lateCost.assumed) ? 'flat' : fc.ships.some((x) => x.lateCost.assumed) ? 'mixed' : 'own' };
  const perShip = fc.ships.map((x) => ({ sid: x.sid, ref: x.ref, clientId: x.clientId, plannedEta: x.plannedEta, pBase: +x.base.pLate.toFixed(3), pPlan: +x.scen.pLate.toFixed(3), etaPlan: Math.round(x.plannedEta + x.scen.p50 * H) }));
  if (ships.length)
    say({
      agent: 'twin',
      text: actions.length
        ? `With ${actions.length === 1 ? 'this move' : `these ${actions.length} moves`}: late deliveries ${forecast.lateBase} → ${forecast.latePlan}, exposure ${inr(forecast.exposureBase)} → ${inr(forecast.exposurePlan)}, for ${inr(spent)}. Net ${inr(forecast.exposureBase - forecast.exposurePlan - spent)}.`
        : `No move was chosen. The forecast stands at ${forecast.lateBase} late and ${inr(forecast.exposureBase)} of exposure.`,
    });

  // --- client notices and the wrap-up
  const clients = [...new Set(perShip.map((x) => x.clientId))];
  const ruleNotices = () =>
    clients.map((c) => {
      const mine = perShip.filter((x) => x.clientId === c);
      return {
        clientId: c,
        subject: `Advance notice: ${inc.title}`,
        body: `We are seeing ${inc.title.toLowerCase()} and want you to hear it from us first.\n\n${mine.map((x) => `${x.ref}: planned ${dd(x.plannedEta)}, now most likely ${dd(x.etaPlan)}`).join('\n')}\n\nWe are ${actions.some((a) => a.clientId === c) ? 'looking at ways to speed some of them up and ' : ''}tracking each shipment and will update you as soon as the picture changes.`,
      };
    });
  if (ships.length && mode === 'agents' && ctx.ask) {
    const dates = perShip.map((x) => `${x.ref} (${CLIENT[x.clientId]?.name}): planned ${dd(x.plannedEta)}, now most likely ${dd(x.etaPlan)}, late chance ${pct(x.pPlan)}${actions.some((a) => a.sid === x.sid) ? ', a move to speed it up is proposed but not yet approved' : ''}`).join('\n');
    const [c, w] = await Promise.all([
      ctx
        .ask(
          frame(
            'comms',
            `Write one advance notice per client below. Honest, calm, specific: what is happening, their shipments with the dates given, what we are doing. Do not promise dates beyond those given. Nothing has been approved yet: never say a shipment is being expedited; you may say we are looking at ways to speed it up. Do not say when the problem started unless a date is given here. Write each shipment reference in full. No greeting line and no signature.\n${dates}\nClients: ${clients.map((x) => `${x} = ${CLIENT[x]?.name}`).join('; ')}`,
            '{"say":"under 40 words on the tone you chose","notices":[{"client":"client code","subject":"under 12 words","body":"under 110 words"}]}',
          ),
          signal,
        )
        .catch(() => null),
      ctx.ask(frame('lead', `The plan is: ${actions.length ? actions.map((a) => `${LEVER[a.kind].label} for ${a.ref}`).join('; ') : 'no paid moves; monitor and inform clients'}. Close the incident meeting.`, '{"summary":"under 55 words: the plan and what it buys","watch":["up to 3 things to watch, each under 14 words"]}'), signal).catch(() => null),
    ]);
    const ns = (Array.isArray(c?.notices) ? c.notices : []).filter((n: any) => clients.includes(String(n?.client))).map((n: any) => ({ clientId: String(n.client), subject: clip(n.subject, 140), body: String(n.body ?? '').trim().slice(0, 1200) }));
    notices = ns.length ? ns : ruleNotices();
    say({ agent: 'comms', byRule: !ns.length, text: ns.length ? `${said(c?.say, 300)} Drafted ${ns.length} client ${ns.length === 1 ? 'notice' : 'notices'}.` : `Drafted ${notices.length} plain client notices from the forecast dates.` });
    summary = said(w?.summary, 500);
    watch = Array.isArray(w?.watch) ? w.watch.slice(0, 3).map((x: unknown) => clip(x, 140)) : [];
    if (summary) say({ agent: 'lead', text: summary });
  } else if (ships.length) {
    notices = ruleNotices();
    say({ agent: 'comms', byRule: true, text: `Drafted ${notices.length} plain client notices from the forecast dates.` });
  }
  if (!summary) summary = actions.length ? `${actions.length === 1 ? '1 move' : `${actions.length} moves`} for ${inr(spent)} ${actions.length === 1 ? 'brings' : 'bring'} expected late deliveries from ${forecast.lateBase} to ${forecast.latePlan}. Clients are told now, with dates.` : ships.length ? 'No paid move is worth making. Tell clients early and keep watching.' : 'No exposure. Keep watching.';

  // said by the code whoever wrote the summary: only a move that protects a premium client may cost more than it avoids
  const loss = spent - (forecast.exposureBase - forecast.exposurePlan);
  if (actions.length && loss > 0.5) summary += ` It costs ${inr(loss)} more than it avoids, to protect ${[...new Set(actions.filter((a) => a.protects).map((a) => CLIENT[a.clientId]?.name ?? a.clientId))].join(' and ') || 'a premium client'}.`;

  const open = ctx.exceptions.filter((x) => (x.state === 'open' || x.state === 'acknowledged') && ships.some((s) => s.id === x.shipmentId)).map((x) => ({ id: x.id, sid: x.shipmentId }));
  const id = `plan_${hash(`${inc.id}|${t}`).slice(0, 9)}`;
  return {
    id,
    ref: `OPS-${new Date(t).toISOString().slice(5, 10).replace('-', '')}-${hash(id).slice(0, 3).toUpperCase()}`,
    incidentId: inc.id,
    incidentTitle: inc.title,
    createdAt: t,
    by: ctx.me,
    mode,
    transcript,
    options: options.length,
    actions,
    notices,
    carrierAsk: carrierAsk || (inc.loc ? `Confirm the recovery plan and revised schedule for our units at ${LOC[inc.loc]?.name ?? inc.loc}, and which of them can be prioritised.` : `Share your recovery plan for the lanes where you are running behind, and the revised schedule for our units.`),
    summary,
    watch,
    forecast,
    ...(ctx.weather ? { weather: { id: ctx.weather.id, name: ctx.weather.name, assumes: ctx.weather.assumes, effects: ctx.weather.effects } } : {}),
    perShip,
    exceptions: open,
    budgetInr: ctx.budgetInr,
    selection,
    resources: resIds.map((id) => ({ id, label: resourceLabel(id), cap: capOf(id), used: used.get(id) ?? 0, source: ctx.capacity?.[id] != null ? 'set' : 'default' })),
    cutForCapacity,
    candidates: options.map((o) => ({ ...o, by: 'twin' as const, reason: '' })),
    ...(sets.length ? { sets } : {}),
  };
}
