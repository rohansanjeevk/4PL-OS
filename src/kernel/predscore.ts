// What the app said, against what happened (#1404): predictions and suggestions on the team's own shipments, read from
// the event log alone.
//
//   said       a claim is either recorded (an event holds what was said, at its `recordedAt`) or rebuilt: worked out again
//              from the events recorded up to that moment, by a rule that uses nothing else. A claim's own fields never
//              depend on a later event: tests/logic/predscoretest.ts cuts the log at many moments and gets the same claims
//   moment     a rebuilt arrival is taken a set time before the *planned* delivery, which was known then. Counting back from
//              the actual delivery would use a fact nobody had
//   outcome    known, open (too early to say) or unknown (nothing in the log will say). Only a known outcome is right or
//              wrong. A shipment counts from a week after its planned delivery (evoshadow.ts SETTLE_H): counted on
//              delivery, the early and on-time ones would come in first and flatter the rate
//   refused    a suggestion a person turned down is never right or wrong. It is shown with how things went without it
//   apart      what cannot be a fair case: replaced, cancelled, never decided, or said by a predictor whose words were not kept
//   workspace  the log is cut to one workspace first, so practice and live can never be counted together
//
// The rates and their definitions are in metrics.ts (`heldUp`, `SAID_DEFINITIONS`). What cannot be scored yet, and why, is
// in `NOT_SCORED`.
import type { KernelEvent, ShipmentState } from './types';
import { onTime, primaryMode } from './analytics';
import { weekStart } from './allocation';
import { projectAgents } from './agents/book';
import { money } from './audit';
import { projectBookings } from './bookingagent';
import { DEFAULT_CONFIG } from './config';
import { SETTLE_H } from './evoshadow';
import { projectEvolve, SEED } from './evolve';
import { projectLearned } from './learneta';
import { ETA_MISS, heldUp, volumeRows, type Cell, type HeldUp } from './metrics';
import { LEVER } from './mitigate';
import { projectJudged, projectKept } from './predkeep';
import { projectPlans } from './ops';
import { foldShipment } from './projector';
import { stats, WITHIN_H } from './quality';
import { projectRecoveries } from './recovery';
import { inWorkspace, type Workspace } from './work';

const H = 3600_000;
const D = 24 * H;
/** An agent's finished action with no outcome recorded this long after is unknown, not open. */
export const NO_WORD_D = 30;
/** How the exceptions desk words an outcome that rests on nothing having contradicted it (agents/lead.ts); predscoretest.ts
 *  checks that the two still say the same. */
export const MOVED_ON = 'The shipment moved on and nothing contradicted it.';
/** What the range on a booking claims: the 10th to the 90th percentile of the twin's futures. */
export const BOOKING_COVERAGE = 0.8;

export type KindId = 'arrival' | 'late' | 'invoice' | 'move' | 'booking';
export type RowId = 'arrival72' | 'arrival24' | 'radar' | 'planLate' | 'dispute' | 'finding' | 'move' | 'desk' | 'booking' | 'bookingRange' | 'keptRange' | 'flaggedLine';
export interface RowInfo {
  id: RowId;
  kind: KindId;
  label: string;
  basis: 'recorded' | 'rebuilt';
  /** what counts as right, in one sentence */
  right: string;
  /** how a refused one went, in words: things went well without it, or they did not */
  without?: [well: string, badly: string];
  /** the share of outcomes the stated range claims to hold */
  claims?: number;
}
export const KIND_LABEL: Record<KindId, string> = { arrival: 'Arrival times', late: 'Late risk', invoice: 'Invoice findings', move: 'Exception moves', booking: 'Bookings' };
export const ROWS: RowInfo[] = [
  { id: 'arrival72', kind: 'arrival', label: 'Predicted delivery, 3 days before plan', basis: 'rebuilt', right: `Delivered within ${WITHIN_H} hours of the predicted time, either way.` },
  { id: 'arrival24', kind: 'arrival', label: 'Predicted delivery, 1 day before plan', basis: 'rebuilt', right: `Delivered within ${WITHIN_H} hours of the predicted time, either way.` },
  { id: 'radar', kind: 'late', label: 'Radar warnings', basis: 'recorded', right: 'The shipment warned about was delivered late, past its allowance. Late shipments with no warning are not counted here, because the log does not say when the radar was looking.' },
  { id: 'planLate', kind: 'late', label: 'Chance of being late, in ops room plans', basis: 'recorded', right: 'A chance of 50% or more and it was late, or under 50% and it was not. The chance used is the one for what was actually done.' },
  { id: 'dispute', kind: 'invoice', label: 'Charges disputed', basis: 'recorded', right: 'The carrier gave a credit, or the money came back another way.', without: ['money came back anyway', ''] },
  { id: 'finding', kind: 'invoice', label: 'Findings opened as a case', basis: 'recorded', right: 'The money came back. A case rejected or written off counts as wrong.' },
  { id: 'move', kind: 'move', label: 'Ops room moves', basis: 'recorded', right: 'The shipment was on time after the move. That does not prove the move did it.', without: ['on time without it', 'late without it'] },
  { id: 'desk', kind: 'move', label: 'Exceptions desk', basis: 'recorded', right: 'What the log recorded afterwards bore the action out, as the desk’s own record has it. Some count only because the shipment moved on and nothing contradicted the action, which is weaker evidence than on the other lines.', without: ['', ''] },
  { id: 'booking', kind: 'booking', label: 'Carrier desk bookings', basis: 'recorded', right: 'Delivered by the date it was needed, with the carriers proposed.', without: ['on time, booked another way', 'late, booked another way'] },
  { id: 'bookingRange', kind: 'booking', label: 'Arrival range on a booking', basis: 'recorded', right: 'Delivered inside the range stated when the booking was proposed.', claims: BOOKING_COVERAGE },
  { id: 'keptRange', kind: 'arrival', label: 'Arrival range shown on a shipment, kept as said', basis: 'recorded', right: 'Delivered inside the range kept 3 days and 1 day before plan.', claims: 0.8 },
  { id: 'flaggedLine', kind: 'invoice', label: 'Invoice lines the audit flagged, kept as judged', basis: 'recorded', right: 'Money came back on the invoice. Settled with no credit, rejected or written off counts as wrong.' },
];
export const ROW = Object.fromEntries(ROWS.map((r) => [r.id, r])) as Record<RowId, RowInfo>;

/** What the log does not keep, so nothing here may claim a rate for it. */
export const NOT_SCORED: { what: string; why: string }[] = [
  { what: 'Invoices passed as correct', why: 'Nobody asking for money back is silence, not proof that the invoice was right.' },
  { what: 'ML bench answers', why: 'A kept watch holds its question and its past check, not an answer for each shipment.' },
];

/** What was said, with nothing in it that was learned later. */
export interface Claim {
  id: string;
  row: RowId;
  saidAt: number;
  ref: string;
  sid?: string;
  clientId?: string;
  mode?: string;
  /** the prediction in words */
  said: string;
  /** a predicted time */
  at?: number;
  /** a stated range of times */
  lo?: number;
  hi?: number;
  /** an amount asked back, in the currency of the invoice */
  asked?: number;
}
export type State = 'right' | 'wrong' | 'open' | 'unknown' | 'refused' | 'apart';
export interface Fate {
  state: State;
  /** what happened, in words */
  why: string;
  /** predicted minus actual, hours: negative means it came later than said */
  errH?: number;
  /** the share of the amount asked that came back */
  back?: number;
  /** right only because nothing contradicted it */
  weak?: true;
  /** for a chance of being late: the chance, and whether it was */
  chance?: number;
  late?: boolean;
  /** for a refused one: how it went without it */
  without?: 'well' | 'badly' | 'unknown';
}
export interface Scored extends Claim {
  fate: Fate;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const hours = (h: number) => (Math.abs(h) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)} days` : `${Math.round(Math.abs(h))} hours`);
// a day label per claim, but only one per UTC day (#1472): formatting each of ~20,000 claims at 10,000
// shipments was most of scoreClaims' cost; the label depends only on the UTC date
const dayLabels = new Map<number, string>();
const day = (t: number) => {
  const k = Math.floor(t / D);
  let s = dayLabels.get(k);
  if (s == null) {
    if (dayLabels.size > 4000) dayLabels.clear();
    dayLabels.set(k, (s = new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })));
  }
  return s;
};
type Ev<T extends KernelEvent['type']> = Extract<KernelEvent, { type: T }>;

/** The log of one workspace, with the events of archived shipments put back, each once and in the order they were recorded. */
export function oneLog(events: Iterable<KernelEvent>, archived: Iterable<ShipmentState>, ws: Workspace): KernelEvent[] {
  const arch = [...archived];
  // the page hands over the log as flatten() left it — one workspace, each event once, in
  // recorded order — and rebuilding that through a map and a comparator sort over ~105,000
  // events at 10,000 shipments was a named cost of opening Prediction quality (#1472). When
  // the log already is that, and nothing archived is to put back, a copy is the same log;
  // anything else takes the map below, last writing of an id winning as before
  if (!arch.length && Array.isArray(events)) {
    const seen = new Set<string>();
    let prev: KernelEvent | null = null;
    let ready = true;
    for (const e of events) {
      if (!inWorkspace(e, ws) || seen.has(e.id) || (prev && (prev.recordedAt > e.recordedAt || (prev.recordedAt === e.recordedAt && prev.id > e.id)))) {
        ready = false;
        break;
      }
      seen.add(e.id);
      prev = e;
    }
    if (ready) return events.slice();
  }
  const m = new Map<string, KernelEvent>();
  for (const e of events) if (inWorkspace(e, ws)) m.set(e.id, e);
  for (const s of arch) for (const e of s.events) if (inWorkspace(e, ws)) m.set(e.id, e);
  return [...m.values()].sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
}

/** Every claim in the log, each with what became of it as far as `now` knows. */
export function scoreClaims(log: readonly KernelEvent[], ws: Workspace, now: number): Scored[] {
  // what has not been recorded by `now` is not known, whatever the caller passed. The log the
  // page passes is already in recorded order (#1472), so the sort is paid only when it is not.
  // Everything the scoring below asks of the log by kind — a shipment's events and plan, the
  // first radar warning about it, predictor turns, invoices and what settled them, cases,
  // bookings — is gathered in this one pass over the ~105,000 events at 10,000 shipments,
  // where each used to be a scan of its own (#1472). The collections stand in recorded order,
  // first or last writing winning as each scan left it; a log that is not in recorded order
  // is sorted and gathered again, so nothing below can tell the difference
  let byShip = new Map<string, KernelEvent[]>();
  let plansOf = new Map<string, Ev<'SHIPMENT_CREATED'>['plan']>();
  let turns: KernelEvent[] = [];
  let radarEvents: Ev<'RADAR_RAISED'>[] = [];
  let warned = new Set<string>();
  let planAt = new Map<string, number>();
  let invoices = new Map<string, Ev<'INVOICE_RECEIVED'>['invoice']>();
  let credit = new Map<string, number>();
  let passed = new Map<string, number>();
  let raised = new Map<string, number>();
  let shipOf = new Map<string, string>();
  let disputeEvents: (Ev<'INVOICE_LINE_OVERRIDE'> | Ev<'INVOICE_DISPUTED'>)[] = [];
  // the six projections below (kept, plans, agents, recoveries, judged, bookings) each used to
  // scan the whole log, and at 10,000 shipments ~105,000 events are mostly a shipment's own
  // story — milestones, its creation, lines received, its POD — which none of them reads
  // (that story is gathered by shipment above). They are handed the rest, in recorded order,
  // gathered in this same pass, so each scan is over what it can act on (#1472)
  let rest: KernelEvent[] = [];
  const collect = (e: KernelEvent) => {
    const held = byShip.get(e.shipmentId);
    if (held) held.push(e);
    else byShip.set(e.shipmentId, [e]);
    if (e.type !== 'MILESTONE' && e.type !== 'SHIPMENT_CREATED' && e.type !== 'LINES_RECEIVED' && e.type !== 'POD_UPLOADED') rest.push(e);
    switch (e.type) {
      case 'MILESTONE':
      case 'LINES_RECEIVED':
      case 'POD_UPLOADED':
        break;
      case 'SHIPMENT_CREATED':
        if (!plansOf.has(e.shipmentId)) plansOf.set(e.shipmentId, e.plan);
        break;
      case 'RADAR_RAISED':
        if (!warned.has(e.shipmentId)) {
          warned.add(e.shipmentId); // the first warning about a shipment
          radarEvents.push(e);
        }
        break;
      case 'OPS_PLAN':
        planAt.set(e.plan.id, e.recordedAt);
        break;
      case 'INVOICE_RECEIVED':
        invoices.set(e.invoice.id, e.invoice);
        break;
      case 'DISPUTE_SETTLED':
        credit.set(e.invoiceId, e.credit);
        break;
      case 'INVOICE_APPROVED':
        passed.set(e.invoiceId, e.recordedAt);
        break;
      case 'RECOVERY_RAISED':
        raised.set(e.case.id, e.recordedAt);
        break;
      case 'LOAD_BOOKED':
        shipOf.set(e.loadId, e.bookedShipmentId);
        break;
      case 'INVOICE_LINE_OVERRIDE':
      case 'INVOICE_DISPUTED':
        disputeEvents.push(e);
        break;
      default:
        if (e.type.startsWith('LEARNED_ETA_') || e.type.startsWith('MODULE_') || e.type.startsWith('FINAL_')) turns.push(e);
    }
  };
  let cut: KernelEvent[] | null = null; // the log with what is cut out, once anything is
  let ordered = true;
  let prev: KernelEvent | null = null;
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (!inWorkspace(e, ws) || e.recordedAt > now) {
      if (!cut) cut = log.slice(0, i);
      continue;
    }
    if (prev && (prev.recordedAt > e.recordedAt || (prev.recordedAt === e.recordedAt && prev.id > e.id))) ordered = false;
    if (cut) cut.push(e);
    prev = e;
    collect(e);
  }
  if (!ordered) {
    const events = (cut ?? [...log]).sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
    byShip = new Map();
    plansOf = new Map();
    turns = [];
    radarEvents = [];
    warned = new Set();
    planAt = new Map();
    invoices = new Map();
    credit = new Map();
    passed = new Map();
    raised = new Map();
    shipOf = new Map();
    disputeEvents = [];
    rest = [];
    for (const e of events) collect(e);
  }
  const out: Scored[] = [];
  // every claim handed here was made for this one scoring, so its fate is set on it rather than
  // copying the claim to add it (#1472)
  const add = (c: Claim, fate: Fate) => out.push(Object.assign(c, { fate }));
  // the settings are passed in, never the ones in force today. A shipment's events stand in
  // recorded order, so the log as it stood at `t` is a prefix of them, found by halving (#1472)
  const at = (sid: string, t: number) => {
    const evs = byShip.get(sid) ?? [];
    let lo = 0,
      hi = evs.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (evs[m].recordedAt <= t) lo = m + 1;
      else hi = m;
    }
    return foldShipment(sid, lo === evs.length ? evs : evs.slice(0, lo), t, DEFAULT_CONFIG);
  };
  const memo = new Map<string, ShipmentState | null>();
  const today = (sid: string) => (memo.has(sid) ? memo.get(sid)! : (memo.set(sid, at(sid, now)), memo.get(sid)!));
  // a shipment is asked about once per claim it carries; its plan (gathered above), its client
  // and mode, and its moves do not change inside one scoring, so each is worked out once (#1472)
  const planOf = (sid: string) => plansOf.get(sid);
  const abouts = new Map<string, { sid: string; clientId?: string; mode?: string }>();
  const about = (sid: string) => {
    let r = abouts.get(sid);
    if (!r) {
      const p = planOf(sid);
      const modes = p ? [...new Set(p.legs.map((l) => l.mode))] : [];
      abouts.set(sid, (r = { sid, ...(p ? { clientId: p.clientId, mode: primaryMode({ modes } as ShipmentState) } : {}) }));
    }
    return r;
  };
  const movesOf = new Map<string, Ev<'MITIGATION'>[]>();
  const moves = (sid: string) => movesOf.get(sid) ?? movesOf.set(sid, (byShip.get(sid) ?? []).filter((e): e is Ev<'MITIGATION'> => e.type === 'MITIGATION')).get(sid)!;
  /** The delivered shipment, or why its outcome cannot be used yet. Asked once per shipment (#1472). */
  const landedOf = new Map<string, { s: ShipmentState } | { fate: Fate }>();
  const landed = (sid: string): { s: ShipmentState } | { fate: Fate } => {
    let r = landedOf.get(sid);
    if (!r) {
      const s = today(sid);
      landedOf.set(
        sid,
        (r = !s
          ? { fate: { state: 'unknown', why: 'The shipment was taken out of the log.' } }
          : now < s.plannedEta + SETTLE_H * H
            ? { fate: { state: 'open', why: 'Counted from a week after its planned delivery.' } }
            : s.actualDelivery == null
              ? { fate: { state: 'unknown', why: 'No delivery reported a week after its planned date.' } }
              : { s }),
      );
    }
    return r;
  };
  const lateOf = new Map<string, string>();
  const lateBy = (s: ShipmentState) => {
    let r = lateOf.get(s.id);
    if (r == null) lateOf.set(s.id, (r = `${onTime(s) ? 'On time' : 'Late'}: delivered ${Math.abs(s.actualDelivery! - s.plannedEta) < H / 2 ? 'at the planned time' : `${hours((s.actualDelivery! - s.plannedEta) / H)} ${s.actualDelivery! >= s.plannedEta ? 'after' : 'before'} plan`}.`));
    return r;
  };

  // ---------- arrival times: kept as said where the log holds them (#1447), else rebuilt ----------
  const kept = projectKept(rest);
  // the built-in rule is a pure fold of a shipment's own events; a learned or evolved predictor in use is not
  // (`turns`, gathered above, is every LEARNED_ETA_/MODULE_/FINAL_ event in recorded order)
  const inUse = new Map<number, { evolved: boolean; modes: string[] }>();
  const predictorAt = (t: number) => {
    // turns stand in recorded order; how many had happened by `t` is found by halving, not by
    // walking them again for every shipment (#1472)
    let lo = 0,
      hi = turns.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (turns[m].recordedAt <= t) lo = m + 1;
      else hi = m;
    }
    const n = lo;
    let r = inUse.get(n);
    if (!r) {
      const then = turns.slice(0, n);
      const eta = projectEvolve(then, ws).active.eta;
      inUse.set(n, (r = { evolved: !!eta && eta.id !== SEED.eta.id, modes: projectLearned(then).active?.model.modes ?? [] }));
    }
    return r;
  };
  for (const [sid, evs] of byShip) {
    const plan = planOf(sid);
    if (!plan) continue;
    const lastLeg = plan.legs[plan.legs.length - 1];
    const plannedAt = lastLeg?.milestones[lastLeg.milestones.length - 1]?.plannedAt;
    if (!Number.isFinite(plannedAt)) continue;
    for (const [row, leadH] of [['arrival72', 72], ['arrival24', 24]] as const) {
      const saidAt = plannedAt! - leadH * H;
      if (saidAt > now || evs[0].recordedAt > saidAt) continue;
      const held = kept.size ? kept.get(`pred|${sid}|${leadH}`) : undefined;
      const then = held ? null : at(sid, saidAt);
      if (!held && (!then || then.actualDelivery != null)) continue;
      const predicted = held ? held.predictedAt : then!.predictedEta;
      const c: Claim = { id: `${row}|${sid}`, row, saidAt: held ? held.saidAt : saidAt, ref: plan.ref, ...about(sid), at: predicted, said: `Delivery on ${day(predicted)}${held && held.predictor !== 'builtin' ? ` (${held.predictor})` : ''}` };
      if (!held) {
        const by = predictorAt(saidAt);
        if (by.evolved || (by.modes.length && by.modes.includes(primaryMode(then!)))) {
          add({ ...c, at: undefined, said: 'Not kept' }, { state: 'apart', why: 'Another predictor was in use then, and what it said was not kept.' });
          continue;
        }
      }
      const l = landed(sid);
      if ('fate' in l) add(c, l.fate);
      else {
        const errH = (predicted - l.s.actualDelivery!) / H;
        add(c, { state: Math.abs(errH) <= WITHIN_H ? 'right' : 'wrong', errH, why: `Delivered ${Math.abs(errH) < 0.5 ? 'at the predicted time' : `${hours(errH)} ${errH < 0 ? 'later' : 'earlier'} than predicted`}.` });
      }
      if (held?.lo != null && held.hi != null) {
        const r: Claim = { id: `keptRange|${sid}|${leadH}`, row: 'keptRange', saidAt: held.saidAt, ref: plan.ref, ...about(sid), lo: held.lo, hi: held.hi, said: `${day(held.lo)} to ${day(held.hi)}` };
        if ('fate' in l) add(r, l.fate);
        else {
          const got = l.s.actualDelivery!;
          add(r, { state: got >= held.lo && got <= held.hi ? 'right' : 'wrong', why: `Delivered ${day(got)}${got < held.lo ? ', before the range' : got > held.hi ? ', after the range' : ''}.` });
        }
      }
    }
  }

  // ---------- late risk ----------
  for (const e of radarEvents) {
    const c: Claim = { id: `radar|${e.shipmentId}`, row: 'radar', saidAt: e.recordedAt, ref: planOf(e.shipmentId)?.ref ?? e.shipmentId, ...about(e.shipmentId), said: 'Will be late' };
    const l = landed(e.shipmentId);
    if ('fate' in l) add(c, l.fate);
    else if (moves(e.shipmentId).some((m) => m.recordedAt >= e.recordedAt)) add(c, { state: 'unknown', why: 'A move was made after the warning, so what would have happened is not known.' });
    else add(c, { state: onTime(l.s) ? 'wrong' : 'right', why: lateBy(l.s) });
  }

  const plans = projectPlans(rest).map((p) => ({ p, at: 0 }));
  for (const x of plans) x.at = planAt.get(x.p.id) ?? x.p.createdAt;
  plans.sort((a, b) => a.at - b.at || (a.p.id < b.p.id ? -1 : 1));
  // several plans can name one shipment: the last one decided counts, else the last one made
  const counts = new Map<string, string>();
  for (const decided of [false, true]) for (const { p } of plans) if (!decided || (p.decided && !p.decided.rejected)) for (const x of p.perShip) counts.set(x.sid, p.id);
  for (const { p, at: saidAt } of plans) {
    for (const x of p.perShip) {
      const c: Claim = { id: `planLate|${p.id}|${x.sid}`, row: 'planLate', saidAt, ref: x.ref, ...about(x.sid), said: x.pPlan < x.pBase ? `${pct(x.pBase)} chance of being late, ${pct(x.pPlan)} with the plan` : `${pct(x.pBase)} chance of being late` };
      if (counts.get(x.sid) !== p.id) {
        add(c, { state: 'apart', why: 'Another plan for the same shipment is the one counted.' });
        continue;
      }
      const l = landed(x.sid);
      if ('fate' in l) {
        add(c, l.fate);
        continue;
      }
      const made = moves(x.sid);
      if (made.some((m) => m.planId !== p.id && m.recordedAt >= saidAt)) {
        add(c, { state: 'unknown', why: 'A move from another plan was made, which this chance did not allow for.' });
        continue;
      }
      const mine = new Set(made.filter((m) => m.planId === p.id).map((m) => m.kind));
      const chance = Math.min(...p.actions.filter((a) => a.sid === x.sid && mine.has(a.kind)).map((a) => a.pPlan), mine.size ? Infinity : x.pBase);
      if (!Number.isFinite(chance)) {
        add(c, { state: 'unknown', why: 'The move made is not one the plan gave a chance for.' });
        continue;
      }
      const late = !onTime(l.s);
      add(c, { state: chance >= 0.5 === late ? 'right' : 'wrong', chance, late, why: `${lateBy(l.s)} The plan gave ${pct(chance)}${mine.size ? ' with the move made' : ''}.` });
    }

    // ---------- moves the ops room suggested ----------
    for (const a of p.actions) {
      const c: Claim = { id: `move|${p.id}|${a.id}`, row: 'move', saidAt, ref: a.ref, ...about(a.sid), said: `${LEVER[a.kind]?.label ?? a.kind}: late ${pct(a.pBase)} without it, ${pct(a.pPlan)} with it` };
      const d = p.decided;
      const l = landed(a.sid);
      if (!d) add(c, { state: 'apart', why: 'Nobody decided on it.' });
      else if (!d.approved.includes(a.id)) {
        if (d.auto) add(c, { state: 'apart', why: 'Left for a person, and nobody decided on it.' });
        else if ('fate' in l) add(c, { state: 'refused', without: 'unknown', why: `Refused. ${l.fate.why}` });
        else if (moves(a.sid).some((m) => m.recordedAt >= saidAt)) add(c, { state: 'refused', without: 'unknown', why: 'Refused, and another move was made instead.' });
        else add(c, { state: 'refused', without: onTime(l.s) ? 'well' : 'badly', why: `Refused. ${lateBy(l.s)}` });
      } else if (!moves(a.sid).some((m) => m.planId === p.id && m.kind === a.kind && m.legSeq === a.legSeq)) add(c, { state: 'apart', why: 'Approved, but not carried out.' });
      else if ('fate' in l) add(c, l.fate);
      else add(c, { state: onTime(l.s) ? 'right' : 'wrong', why: lateBy(l.s) });
    }
  }
  // the exceptions desk: its own record of how each action turned out. What it did in shadow is left out: nobody may see
  // an answer before deciding, and agreeing with a person is not the same as being right
  for (const p of projectAgents(rest).proposals.values()) {
    if (p.duty !== 'lead.exceptions' || p.shadow) continue;
    const c: Claim = { id: `desk|${p.id}`, row: 'desk', saidAt: p.at, ref: p.target.ref, ...(p.target.shipmentId ? about(p.target.shipmentId) : {}), said: p.title };
    if (p.status === 'refused' || p.status === 'changed') add(c, { state: 'refused', without: 'unknown', why: p.status === 'changed' ? 'A person did something else.' : 'Refused. The log does not say how it would have gone.' });
    else if (p.outcome) add(c, { state: p.outcome.good ? 'right' : 'wrong', why: p.outcome.why, ...(p.outcome.good && p.outcome.why === MOVED_ON ? { weak: true } : {}) });
    else if (p.done) add(c, now - p.done.at > NO_WORD_D * D ? { state: 'unknown', why: `Done, and nothing recorded on how it turned out in ${NO_WORD_D} days.` } : { state: 'open', why: 'Done. How it turned out is not known yet.' });
    else if (p.status === 'waiting' || p.status === 'approved') add(c, { state: 'open', why: 'Waiting for a person.' });
    else add(c, { state: 'apart', why: p.status === 'replaced' ? 'Newer facts made a new proposal.' : 'No longer needed.' });
  }

  // ---------- invoice findings ----------
  const cases = projectRecoveries(rest, now).cases;
  // cases by the invoice they touch, once (#1472): every disputed invoice and every flagged
  // line used to rescan every case. A case stands once per invoice it touches, in case order,
  // as the scan returned it
  const casesByInvoice = new Map<string, typeof cases>();
  for (const c of cases) {
    const ids = c.source.kind === 'audit' ? [c.source.invoiceId] : c.source.kind === 'finding' ? [...new Set((c.source.lines ?? []).map((l) => l.invoiceId))] : [];
    for (const id of ids) (casesByInvoice.get(id) ?? casesByInvoice.set(id, []).get(id)!).push(c);
  }
  const casesOn = (id: string) => casesByInvoice.get(id) ?? [];
  const cameBack = (id: string) => (credit.get(id) ?? 0) > 0 || casesOn(id).some((c) => c.status === 'realised');
  const seen = new Set<string>();
  for (const e of disputeEvents) {
    if (e.type === 'INVOICE_LINE_OVERRIDE') {
      const id = `accepted|${e.invoiceId}|${e.line}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const inv = invoices.get(e.invoiceId);
      add({ id, row: 'dispute', saidAt: e.recordedAt, ref: inv?.number ?? e.invoiceId, said: `Line ${e.line} flagged` }, cameBack(e.invoiceId) ? { state: 'refused', without: 'well', why: 'A person accepted the line, and money came back on the invoice later.' } : { state: 'refused', without: 'unknown', why: 'A person accepted the line. Whether it was right is not known.' });
    } else if (e.type === 'INVOICE_DISPUTED') {
      const id = `dispute|${e.invoiceId}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const inv = invoices.get(e.invoiceId);
      const say = (v: number) => (inv ? money(v, inv.ccy) : String(Math.round(v)));
      const c: Claim = { id, row: 'dispute', saidAt: e.recordedAt, ref: inv?.number ?? e.invoiceId, asked: e.amount, said: `${say(e.amount)} should not have been billed` };
      const got = credit.get(e.invoiceId);
      const own = casesOn(e.invoiceId).filter((x) => x.source.kind === 'audit');
      const back = own.filter((x) => x.status === 'realised');
      if (got != null) add(c, got > 0 ? { state: 'right', why: `The carrier credited ${say(got)}.`, ...(e.amount > 0 ? { back: got / e.amount } : {}) } : { state: 'wrong', why: 'Settled with no credit.', back: 0 });
      else if (back.length) add(c, { state: 'right', why: 'The money came back.' });
      else if (own.length && own.every((x) => x.status === 'rejected' || x.status === 'written-off')) add(c, { state: 'wrong', why: 'Rejected or written off.', back: 0 });
      else if ((passed.get(e.invoiceId) ?? 0) > e.recordedAt) add(c, { state: 'unknown', why: 'The invoice was approved afterwards with no credit recorded.' });
      else add(c, { state: 'open', why: 'The carrier has not settled it.' });
    }
  }
  for (const x of cases) {
    if (x.source.kind !== 'finding') continue;
    const c: Claim = { id: `finding|${x.id}`, row: 'finding', saidAt: raised.get(x.id) ?? x.raisedAt, ref: x.ref ?? x.id, ...(x.shipmentId ? about(x.shipmentId) : {}), ...(x.clientId ? { clientId: x.clientId } : {}), asked: x.amountInr, said: `${money(x.amount, x.ccy)} owed back` };
    if (x.status === 'realised') add(c, { state: 'right', why: `${money(x.realisedInr, 'INR')} came back.`, ...(x.amountInr > 0 ? { back: x.realisedInr / x.amountInr } : {}) });
    else if (x.status === 'rejected' || x.status === 'written-off') add(c, { state: 'wrong', back: 0, why: x.status === 'rejected' ? 'The carrier rejected it.' : 'Written off.' });
    else add(c, { state: 'open', why: 'The case is still open.' });
  }

  // lines the audit flagged, as judged on the day (#1447): the kept judgement, not today's contract
  for (const j of projectJudged(rest).values()) {
    const inv = invoices.get(j.invoiceId);
    for (const ln of j.lines) {
      if (ln.status === 'ok' || ln.status === 'pass' || ln.status === 'under' || ln.status === 'accepted') continue;
      const say = (v: number) => (inv ? money(v, inv.ccy) : String(Math.round(v)));
      const c: Claim = { id: `flaggedLine|${j.invoiceId}|${ln.n}`, row: 'flaggedLine', saidAt: j.judgedAt, ref: inv?.number ?? j.invoiceId, ...(ln.shipmentId ? about(ln.shipmentId) : {}), asked: Math.max(0, ln.variance), said: `Line ${ln.n} ${ln.status}${ln.expected != null ? `, expected ${say(ln.expected)}` : ''}, difference ${say(ln.variance)}` };
      const got = credit.get(j.invoiceId);
      const own = casesOn(j.invoiceId);
      if (cameBack(j.invoiceId)) add(c, { state: 'right', why: 'Money came back on the invoice.' });
      else if (got != null) add(c, { state: 'wrong', back: 0, why: 'Settled with no credit.' });
      else if (own.length && own.every((x) => x.status === 'rejected' || x.status === 'written-off')) add(c, { state: 'wrong', back: 0, why: 'Rejected or written off.' });
      else if ((passed.get(j.invoiceId) ?? 0) > j.judgedAt) add(c, { state: 'unknown', why: 'The invoice was approved afterwards with no credit recorded.' });
      else add(c, { state: 'open', why: 'Nothing has come back yet.' });
    }
  }

  // ---------- bookings ----------
  for (const p of projectBookings(rest).proposals.values()) {
    const sid = shipOf.get(p.loadId);
    const need = Number.isFinite(p.requiredAt) ? p.requiredAt : undefined;
    const base = { saidAt: p.at, ref: p.loadRef };
    const c: Claim = { ...base, id: `booking|${p.id}`, row: 'booking', said: `These carriers arrive ${day(p.arrival?.p50 ?? p.plannedDelivery)}${need ? `, needed by ${day(need)}` : ''}`, at: p.arrival?.p50 ?? p.plannedDelivery };
    const r: Claim | null = p.arrival ? { ...base, id: `bookingRange|${p.id}`, row: 'bookingRange', lo: p.arrival.p10, hi: p.arrival.p90, said: `${day(p.arrival.p10)} to ${day(p.arrival.p90)}` } : null;
    const both = (f: Fate) => (add(c, f), r && add(r, f));
    const l = sid ? landed(sid) : { fate: (now > Math.max(p.requiredAt || 0, p.plannedDelivery) + SETTLE_H * H ? { state: 'unknown', why: 'The load never became a shipment in the log.' } : { state: 'open', why: 'Not a shipment yet.' }) as Fate };
    if (p.status === 'refused') {
      add(c, 'fate' in l ? { state: 'refused', without: 'unknown', why: `Refused. ${l.fate.why}` } : { state: 'refused', without: onTime(l.s, need) ? 'well' : 'badly', why: `Refused, and booked another way. Delivered ${day(l.s.actualDelivery!)}.` });
      if (r) add(r, { state: 'apart', why: 'The booking was refused.' });
    } else if (p.status === 'waiting') both({ state: 'open', why: 'Waiting for a person.' });
    else if (p.status !== 'booked') both({ state: 'apart', why: p.status === 'replaced' ? 'A newer proposal took its place.' : 'The booking was cancelled.' });
    else if ('fate' in l) both(l.fate);
    else if (p.made!.legs.some((m) => l.s.legs.find((g) => g.seq === m.legSeq)?.partyId !== m.partyId)) both({ state: 'unknown', why: 'Another carrier moved it in the end.' });
    else {
      const got = l.s.actualDelivery!;
      add(c, { state: onTime(l.s, need) ? 'right' : 'wrong', errH: (c.at! - got) / H, why: `Delivered ${day(got)}.` });
      if (r) add(r, { state: got >= r.lo! && got <= r.hi! ? 'right' : 'wrong', why: `Delivered ${day(got)}${got < r.lo! ? ', before the range' : got > r.hi! ? ', after the range' : ''}.` });
    }
  }
  return out.sort((a, b) => b.saidAt - a.saidAt || (a.id < b.id ? -1 : 1));
}

// ---------- the scorecard ----------
export interface Week {
  start: number;
  right: number;
  wrong: number;
  /** open or unknown */
  notKnown: number;
  refused: number;
  score: HeldUp;
}
export interface RowScore {
  row: RowInfo;
  score: HeldUp;
  /** typical miss of a predicted time, hours, with its range */
  miss: Cell | null;
  /** the middle error, hours: negative means things happen later than said; null while too few */
  leanH: number | null;
  /** middle share of the amount asked that came back; null while too few */
  back: number | null;
  /** late deliveries the chances add up to, and those seen */
  expected: { late: number; seen: number; n: number } | null;
  /** of the right ones, how many are right only because nothing contradicted them */
  weak: number;
  open: number;
  unknown: number;
  apart: number;
  refused: { n: number; well: number; badly: number; unknown: number };
  weeks: Week[];
  claims: Scored[];
}
export type ScoreQueue = 'attention' | 'rated' | 'unrated' | 'waiting' | 'refused' | 'all';
/**
 * The scorecard lines in one queue (#2098), by the same facts each line states: whether it has a
 * rate yet, whether a stated range’s held range sits below what it claims, whether any outcome is
 * not known, and whether a person refused any. With a rate and no rate yet partition the lines.
 */
export function filterScoreRows<T extends { row: Pick<RowInfo, 'claims'>; score: Pick<HeldUp, 'value' | 'hi'>; open: number; unknown: number; refused: { n: number } }>(rows: readonly T[], queue: ScoreQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((r) => {
    const belowClaim = r.row.claims != null && r.score.hi != null && r.score.hi < r.row.claims;
    switch (queue) {
      case 'attention':
        return r.score.value == null || belowClaim;
      case 'rated':
        return r.score.value != null;
      case 'unrated':
        return r.score.value == null;
      case 'waiting':
        return r.open + r.unknown > 0;
      case 'refused':
        return r.refused.n > 0;
    }
  });
}
export interface ScoreFilter {
  from: number;
  to: number;
  client?: string;
  mode?: string;
}
/** One row per thing the app says, never added up across rows: they are different kinds of claim, and some rest on the same shipments. */
export function scorecard(claims: readonly Scored[], f: ScoreFilter): RowScore[] {
  // claims grouped by row and counted in one pass each (#1472): every row used to rescan the
  // whole list, and every count rescanned its row. Order inside a row is the claims' order, as
  // the filters left it, so every figure — sums included — is the same
  const byRow = new Map<RowId, Scored[]>();
  for (const c of claims) {
    if (c.saidAt < f.from || c.saidAt >= f.to || (f.client && c.clientId !== f.client) || (f.mode && c.mode !== f.mode)) continue;
    const held = byRow.get(c.row);
    if (held) held.push(c);
    else byRow.set(c.row, [c]);
  }
  return ROWS.map((row) => {
    const xs = byRow.get(row.id) ?? [];
    const errs: number[] = [];
    const backs: number[] = [];
    let right = 0,
      wrong = 0,
      open = 0,
      unknown = 0,
      apart = 0,
      weak = 0,
      chanceN = 0,
      chanceLate = 0,
      chanceSeen = 0;
    const refused = { n: 0, well: 0, badly: 0, unknown: 0 };
    const by = new Map<number, { right: number; wrong: number; notKnown: number; refused: number }>();
    for (const x of xs) {
      const st = x.fate.state;
      if (st === 'right' || st === 'wrong') {
        if (st === 'right') right++;
        else wrong++;
        if (x.fate.errH != null) errs.push(x.fate.errH);
        if (x.fate.back != null) backs.push(x.fate.back);
        if (x.fate.chance != null) {
          chanceN++;
          chanceLate += x.fate.chance;
          if (x.fate.late) chanceSeen++;
        }
      } else if (st === 'open') open++;
      else if (st === 'unknown') unknown++;
      else if (st === 'apart') apart++;
      else {
        refused.n++;
        if (x.fate.without === 'well') refused.well++;
        else if (x.fate.without === 'badly') refused.badly++;
        else if (x.fate.without === 'unknown') refused.unknown++;
      }
      if (x.fate.weak) weak++;
      if (st === 'apart') continue;
      const start = weekStart(x.saidAt);
      let w = by.get(start);
      if (!w) by.set(start, (w = { right: 0, wrong: 0, notKnown: 0, refused: 0 }));
      if (st === 'right') w.right++;
      else if (st === 'wrong') w.wrong++;
      else if (st === 'refused') w.refused++;
      else w.notKnown++;
    }
    backs.sort((a, b) => a - b);
    const score = heldUp(right, wrong);
    return {
      row,
      score,
      miss: errs.length ? ETA_MISS.calc(volumeRows(errs.map(Math.abs))) : null,
      leanH: errs.length && !score.few ? stats(errs).biasH : null,
      back: backs.length && !score.few ? stats(backs).biasH : null,
      expected: chanceN ? { late: chanceLate, seen: chanceSeen, n: chanceN } : null,
      weak,
      open,
      unknown,
      apart,
      refused,
      weeks: [...by].sort((a, b) => a[0] - b[0]).map(([start, w]) => ({ start, right: w.right, wrong: w.wrong, notKnown: w.notKnown, refused: w.refused, score: heldUp(w.right, w.wrong) })),
      claims: xs,
    };
  });
}
