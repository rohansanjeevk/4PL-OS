// The Tower lead's everyday work (#1182): a look at every open exception, and one proposal for each.
//
//   false alarm   a recorded fact contradicts the exception. Proved, not judged: the recorded step is added to the
//                 shipment's own history and the same rule is run again, and only if it no longer fires is it a false
//                 alarm. The fix is to record the missing step, so the rule clears the exception by itself and can
//                 raise it again later. Resolving by hand would silence it for good, and is used only where there is
//                 no step to record and nothing further can go wrong on that leg (a silent truck that is at the gate)
//   routine       a step from the playbook: chase the carrier (outreach.ts, which keeps its own approval), record a
//                 time that a message or document in the intake queue states, or link the exception to an incident
//   waiting       a step is already under way (a chase not yet answered); nothing to propose
//   person        everything else, with a short brief: likely cause, facts, what was tried, what to decide
//
// Rules only (no AI), pure, no clock of its own: the browser and the scheduled worker call the same function. Money is
// always zero here, and no proposal contacts a client. Every fact names where it was recorded (rule 7).
import type { ExceptionState, KernelEvent, MilestoneCode, ShipmentState } from './types';
import type { StagingItem } from './intake';
import type { Gate } from './surcharges';
import type { Incident } from './radar';
import { type Case, precedents } from './precedent';
import { chaseOf, type Chase, type ChaseState } from './outreach';
import { noticesDue, type NoticeRecord } from './client';
import { candidatesFor } from './mitigate';
import { filingsFor, type FilingState } from './customsfiling';
import { coveredPlaces, dueThrough, windowText, WEATHER_KIND_LABEL, type WarningEntry } from './weather';
import type { PlaceNews } from './worldnews';
import { foldShipment } from './projector';
import { active } from './config';
import { excId, RULES } from './rules';
import { judgementFirst, type Verdict } from './leadqueue';
import { LOC, MILESTONE_LABEL, PARTY } from './ref';
import { dateFormat } from './intl';

const H = 3600_000;
/** A chase with no news this long after it went out is handed to a person. */
export const REPLY_H = 24;
/** What the carrier is asked for each rule whose exception its answer can settle. */
const CHASED: Record<string, 'status' | 'pod' | 'step' | 'eway'> = { ETA_DRIFT: 'status', MILESTONE_OVERDUE: 'status', SILENT_LEG: 'status', POD_MISSING: 'pod', MISSING_MILESTONE: 'step', EWAY_EXPIRY: 'eway' };
const ASK = { status: 'the status', pod: 'the proof of delivery', step: 'the step it skipped', eway: 'a valid e-way bill' };

export type FactSource = 'milestones' | 'dock gate' | 'customs filing' | 'intake queue' | 'radar' | 'weather warning' | 'news' | 'carrier chase' | 'past cases' | 'the rule';
export interface LeadFact {
  text: string;
  source: FactSource;
}
/** A step that something other than a carrier message has recorded. */
export interface StepRecord {
  legSeq: number;
  code: MilestoneCode;
  at: number;
  locationId: string;
}
export type LeadAction =
  | { kind: 'record-step'; step: StepRecord } // false alarm: record it, and the rule clears the exception
  | { kind: 'resolve'; reason: 'NO_ACTION_NEEDED' } // false alarm with no step to record
  | { kind: 'chase'; chase: Chase }
  | { kind: 'post-intake'; stagingId: string; row: number; step: StepRecord; classifier: 'ACT' | 'EST' }
  | { kind: 'link'; incidentId: string; title: string }
  | { kind: 'wait' }
  | { kind: 'hand-over' };
export interface LeadCall {
  exceptionId: string;
  shipmentId: string;
  verdict: Verdict;
  action: LeadAction;
  /** what it would do, in a few words */
  title: string;
  /** why, in one sentence */
  reason: string;
  /** the likely cause, or null when the record does not show one */
  cause: string | null;
  facts: LeadFact[];
  /** for a person: what to decide */
  decide?: string;
  /** where a late delivery first lost time, for briefs that share it */
  lostAt?: Lost;
}
/** The first step that ran late (reported) or is expected late (the carrier's own estimate). */
export interface Lost {
  place: string;
  party: string;
  code: MilestoneCode;
  /** when it happened or is now expected */
  at: number;
  reported: boolean;
}
export interface LeadContext {
  now: number;
  gates: ReadonlyMap<string, Gate>;
  filings: Map<string, FilingState>;
  staging: readonly StagingItem[];
  chases: ReadonlyMap<string, ChaseState>;
  incidents: readonly Incident[];
  warnings: readonly WarningEntry[];
  news: readonly PlaceNews[];
  cases: Case[];
  /** client notices approved or skipped */
  notices: readonly NoticeRecord[];
}

const place = (id: string) => LOC[id]?.name ?? id;
const step = (c: MilestoneCode) => MILESTONE_LABEL[c] ?? c;
const hrs = (h: number) => (Math.abs(h) >= 48 ? `${(h / 24).toFixed(1)} days` : `${Math.round(h)} hours`);
const when = (t: number, loc: string) =>
  `${dateFormat('en-GB', { timeZone: LOC[loc]?.tz ?? 'UTC', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t)} ${LOC[loc]?.tz ? 'local time' : 'UTC'}`;
const FINAL = 'DELIVERED';

// ---------- running the rule again ----------
/** Whether this exception's rule still fires on a shipment. */
const fires = (x: ExceptionState, s: ShipmentState, t: number) => !!RULES.find((r) => r.id === x.rule)?.evaluate(s, t).some((h) => excId(s.id, x.rule, h.legSeq) === x.id);
const milestone = (s: ShipmentState, r: StepRecord, classifier: 'ACT' | 'EST', now: number): KernelEvent =>
  ({ id: `lead-check:${s.id}:${r.legSeq}:${r.code}`, aggregateId: s.id, shipmentId: s.id, type: 'MILESTONE', classifier, code: r.code, legSeq: r.legSeq, at: r.at, locationId: r.locationId, occurredAt: r.at, recordedAt: now, source: 'system', actor: 'lead' }) as KernelEvent;
/**
 * Whether adding this step to the shipment's history stops the rule firing. Null when it cannot be told: the rule
 * does not fire on the plain history either (its figure comes from a learned model or another input).
 */
export function clears(x: ExceptionState, s: ShipmentState, r: StepRecord, classifier: 'ACT' | 'EST', now: number): boolean | null {
  const plain = foldShipment(s.id, s.events, now, active());
  if (!plain || !fires(x, plain, now)) return null;
  // the drift shown comes from a model, so clearing it on the plain estimate would prove nothing about it
  if (x.rule === 'ETA_DRIFT' && s.etaBy) return null;
  const then = foldShipment(s.id, [...s.events, milestone(s, r, classifier, now)], now, active());
  return !!then && !fires(x, then, now);
}
/** A late delivery that only the passing of time suggests: nothing reported says late, a step is just not reported. */
function onlySilence(x: ExceptionState, s: ShipmentState): boolean {
  if (x.rule !== 'ETA_DRIFT' || s.etaBy) return false;
  const then = foldShipment(s.id, s.events, s.lastEventAt, active());
  return !!then && !fires(x, then, s.lastEventAt);
}

// ---------- the facts ----------
interface Proof extends StepRecord {
  fact: LeadFact;
}
const missing = (s: ShipmentState, legSeq: number, code: MilestoneCode) => {
  const m = s.legs.find((l) => l.seq === legSeq)?.milestones.find((v) => v.code === code);
  return m && m.act == null ? m : undefined;
};
/** Where the dock gate saw the truck: the leg that ends at that site, and only after that leg had started. */
function atGate(s: ShipmentState, g: Gate | undefined, now: number) {
  if (g?.arrivedAt == null || g.arrivedAt > now) return null;
  const leg = [...s.legs].reverse().find((l) => l.mode === 'road' && l.to === g.site);
  const left = leg?.milestones.filter((m) => m.act != null && m.locationId !== leg.to).pop()?.act;
  return leg && left != null && g.arrivedAt >= left ? { leg, at: g.arrivedAt } : null;
}
/** Steps the OS has on record somewhere other than the shipment's milestones. */
export function recordedSteps(s: ShipmentState, c: Pick<LeadContext, 'gates' | 'filings' | 'now'>): Proof[] {
  const out: Proof[] = [];
  const g = c.gates.get(s.id);
  const gate = atGate(s, g, c.now);
  if (gate) {
    if (missing(s, gate.leg.seq, 'ARRIVED')) out.push({ legSeq: gate.leg.seq, code: 'ARRIVED', at: gate.at, locationId: g!.site, fact: { source: 'dock gate', text: `The truck is on the gate record at ${place(g!.site)} at ${when(gate.at, g!.site)}` } });
    // at the gate is not delivered: the site must have let the truck go
    if (g!.releasedAt != null && g!.releasedAt >= gate.at && g!.releasedAt <= c.now && missing(s, gate.leg.seq, FINAL))
      out.push({ legSeq: gate.leg.seq, code: FINAL, at: g!.releasedAt, locationId: g!.site, fact: { source: 'dock gate', text: `${place(g!.site)} took the truck in at ${when(gate.at, g!.site)} and released it at ${when(g!.releasedAt, g!.site)}` } });
  }
  const f = filingsFor(c.filings, s.id)[0];
  const cleared = f?.status === 'cleared' ? f.statuses.filter((v) => v.status === 'cleared' && v.at <= c.now).pop() : undefined;
  const leg = cleared && s.legs.find((l) => missing(s, l.seq, 'CUSTOMS_CLEARED'));
  if (cleared && leg)
    out.push({ legSeq: leg.seq, code: 'CUSTOMS_CLEARED', at: cleared.at, locationId: missing(s, leg.seq, 'CUSTOMS_CLEARED')!.locationId, fact: { source: 'customs filing', text: `The broker reported ${f.declaration.system} clearance at ${when(cleared.at, leg.to)}${cleared.simulated ? ' (simulated broker)' : ''}` } });
  return out;
}
/** Steps stated by a message or document that is still waiting in the intake queue. */
function stagedSteps(s: ShipmentState, staging: readonly StagingItem[], now: number) {
  return staging
    .filter((i) => i.status === 'pending')
    .flatMap((i) => i.candidates.map((c) => ({ i, c })))
    .filter(({ c }) => c.shipmentId === s.id && !c.errors.length && c.code && c.legSeq != null && Number.isFinite(c.at) && (c.classifier === 'EST' || c.at! <= now) && missing(s, c.legSeq, c.code))
    .map(({ i, c }) => {
      const r: StepRecord = { legSeq: c.legSeq!, code: c.code!, at: c.at!, locationId: c.location ?? missing(s, c.legSeq!, c.code!)!.locationId };
      return { ...r, stagingId: i.id, row: c.row, classifier: c.classifier, warned: c.warnings[0], fact: { source: 'intake queue' as const, text: `“${i.label}” gives ${step(r.code).toLowerCase()} at ${place(r.locationId)} ${c.classifier === 'EST' ? 'as expected' : 'as done'} at ${when(r.at, r.locationId)}` } };
    });
}
function whereItStands(s: ShipmentState, now: number): { facts: LeadFact[]; late: string | null; lost?: Lost } {
  const facts: LeadFact[] = [];
  const all = s.legs.flatMap((l) => l.milestones.map((m) => ({ l, m })));
  const done = all.filter((v) => v.m.act != null);
  const last = done[done.length - 1];
  let late: string | null = null;
  let lost: Lost | undefined;
  if (last) {
    const by = (last.m.act! - last.m.plannedAt) / H;
    facts.push({ source: 'milestones', text: `Last reported: ${step(last.m.code).toLowerCase()} at ${place(last.m.locationId)}, ${when(last.m.act!, last.m.locationId)}${by >= 1 ? `, ${hrs(by)} after plan` : ''}` });
    // the first reported step that ran late, so the brief points at where the time was lost
    const first = done.find((v) => (v.m.act! - v.m.plannedAt) / H >= 0.5 * by);
    if (by >= 1 && first) (lost = { place: first.m.locationId, party: first.l.partyId, code: first.m.code, at: first.m.act!, reported: true }), (late = `The delay was reported: ${step(first.m.code).toLowerCase()} at ${place(first.m.locationId)} (${PARTY[first.l.partyId]?.name ?? 'carrier not on record'}) came ${hrs((first.m.act! - first.m.plannedAt) / H)} after plan.`);
  }
  const next = all.slice(last ? all.indexOf(last) + 1 : 0).find((v) => v.m.act == null);
  if (next) {
    const est = all.filter((v) => v.m.act == null && v.m.est != null).pop();
    if (est) {
      const by = (est.m.est! - est.m.plannedAt) / H;
      facts.push({ source: 'milestones', text: `${PARTY[est.l.partyId]?.name ?? 'The carrier'} expects ${step(est.m.code).toLowerCase()} at ${place(est.m.locationId)} at ${when(est.m.est!, est.m.locationId)}${Math.abs(by) >= 1 ? `, ${hrs(Math.abs(by))} ${by > 0 ? 'after' : 'before'} plan` : ''}` });
      if (by >= 1) lost ??= { place: est.m.locationId, party: est.l.partyId, code: est.m.code, at: est.m.est!, reported: false };
      if (by >= 1) late ??= `The carrier's own estimate for ${step(est.m.code).toLowerCase()} at ${place(est.m.locationId)} is ${hrs(by)} after plan.`;
    }
    const due = next.m.est ?? next.m.plannedAt;
    if (due < now) facts.push({ source: 'milestones', text: `${step(next.m.code)} at ${place(next.m.locationId)} was due ${hrs((now - due) / H)} ago and is not reported` });
  }
  return { facts, late, lost };
}
/** Weather and news on the way still to go. News is never called the cause: it is only near the place. */
function around(s: ShipmentState, c: LeadContext): { facts: LeadFact[]; weather: string | null } {
  const facts: LeadFact[] = [];
  let weather: string | null = null;
  for (const w of c.warnings) {
    const due = dueThrough(s, w, coveredPlaces(w));
    if (!due) continue;
    facts.push({ source: 'weather warning', text: `${WEATHER_KIND_LABEL[w.kind]} warning (${w.level}) for ${w.region}, ${windowText(w.from, w.to)}, on ${due.where} (${w.source})` });
    if (c.now >= w.from && w.level !== 'yellow') weather ??= `Possibly the weather: a ${w.level} ${WEATHER_KIND_LABEL[w.kind].toLowerCase()} warning covers ${due.where}.`;
  }
  const ahead = new Set(s.legs.filter((l) => l.status !== 'done').flatMap((l) => [l.from, l.to]));
  for (const n of c.news.filter((v) => ahead.has(v.placeId) && v.stories.length).slice(0, 1)) facts.push({ source: 'news', text: `In the news near ${place(n.placeId)}, not confirmed as the cause: ${n.stories[0].title}` });
  return { facts, weather };
}

/** An incident's name without the count that some carry, which changes while it is the same incident. */
const nameOf = (i: Incident) => i.title.replace(/ \(\d+ corridors\)$/, '');
/** The mark an exception carries once linked, in its comments. */
export const linkText = (incidentName: string) => `Linked to the incident “${incidentName}”.`;

// ---------- the call ----------
export function callFor(x: ExceptionState, s: ShipmentState, c: LeadContext): LeadCall {
  const base = { exceptionId: x.id, shipmentId: s.id };
  const stands = whereItStands(s, c.now);

  // 1. a recorded fact that contradicts it
  const recorded = recordedSteps(s, c);
  for (const { fact, ...r } of recorded)
    if (clears(x, s, r, 'ACT', c.now))
      return { ...base, verdict: 'false alarm', action: { kind: 'record-step', step: r }, title: `False alarm: “${step(r.code).toLowerCase()}” at ${place(r.locationId)} is on record`, reason: `The step is on record elsewhere. With it added, the rule that raised this no longer applies.${r.code === FINAL ? ' The time the site released the truck is used as the delivery time.' : ''}`, cause: 'The carrier did not send a step that did happen.', facts: [fact, ...stands.facts] };
  const gate = atGate(s, c.gates.get(s.id), c.now);
  if (x.rule === 'SILENT_LEG' && gate?.leg.seq === x.legSeq)
    return { ...base, verdict: 'false alarm', action: { kind: 'resolve', reason: 'NO_ACTION_NEEDED' }, title: 'False alarm: the truck has arrived', reason: 'The truck is at the site gate, so it is not missing on the road.', cause: 'The carrier did not report the arrival.', facts: [{ source: 'dock gate', text: `The truck is on the gate record at ${place(gate.leg.to)} at ${when(gate.at, gate.leg.to)}` }, ...stands.facts] };

  // 2. a time that a message or document already states
  const staged = stagedSteps(s, c.staging, c.now);
  const settles = staged.find((r) => !r.warned && clears(x, s, r, r.classifier, c.now));
  if (settles) {
    const { stagingId, row, classifier, fact, warned: _w, ...r } = settles;
    return { ...base, verdict: 'routine', action: { kind: 'post-intake', stagingId, row, step: r, classifier }, title: `Post the ${classifier === 'EST' ? 'new estimate' : 'time'} waiting in intake`, reason: 'A message in the intake queue answers this. Posting it clears the exception.', cause: 'The update arrived but has not been posted.', facts: [fact, ...stands.facts] };
  }

  const env = around(s, c);
  const inc = c.incidents.find((i) => i.id === x.incidentId) ?? c.incidents.find((i) => i.affected.some((a) => a.sid === s.id));
  const incFact: LeadFact[] = inc ? [{ source: 'radar', text: `${inc.title}: ${inc.n} shipments seen running ${hrs(inc.excessH)} over normal` }] : [];
  const silent = x.rule === 'MILESTONE_OVERDUE' || x.rule === 'SILENT_LEG' || onlySilence(x, s);
  const facts = [...recorded.map((r) => r.fact), ...staged.map((r) => r.fact), ...stands.facts, ...incFact, ...env.facts];
  const tried: LeadFact[] = [];

  // 3. the carrier can answer it
  const kind = CHASED[x.rule];
  if (kind && (kind !== 'status' || (silent && !gate)) && x.severity !== 'critical') {
    const chase = chaseOf(kind, s, c.now);
    const known = chase && c.chases.get(chase.id);
    // a message that is under way: not yet sent, or sent and still within the time given to answer
    const open = (v: ChaseState) => v.status !== 'dismissed' && c.now - (v.sent?.at ?? v.draftedAt) < REPLY_H * H;
    const other = [...c.chases.values()].find((v) => v.shipmentId === s.id && v.id !== chase?.id && open(v));
    if (chase && !known) {
      // the carrier gets one message at a time about a shipment, whoever here is asking
      if (other) return { ...base, verdict: 'waiting', action: { kind: 'wait' }, title: 'Asked once for this shipment', reason: 'Another message about this shipment is already with the carrier or waiting to be sent. This one is asked after it.', cause: null, facts };
      return { ...base, verdict: 'routine', action: { kind: 'chase', chase }, title: `Ask ${PARTY[chase.partyId].name} for ${ASK[kind]}`, reason: `${chase.why} ${recorded.length || staged.length ? 'What is on record does not settle it' : kind === 'eway' ? 'Only the transporter can say whether it is being renewed' : 'Nothing on record says what happened'}, so the carrier is asked first.`, cause: null, facts };
    }
    if (known) {
      const h = (c.now - (known.sent?.at ?? known.draftedAt)) / H;
      const text = known.status === 'dismissed' ? 'A chase to the carrier was drafted and a person dismissed it' : known.sent ? `The carrier was asked ${hrs(h)} ago and nothing new has come in` : h < REPLY_H ? 'A chase to the carrier is drafted and not sent yet' : `A chase to the carrier was drafted ${hrs(h)} ago and never sent`;
      const fact: LeadFact = { source: 'carrier chase', text };
      if (open(known)) return { ...base, verdict: 'waiting', action: { kind: 'wait' }, title: known.sent ? 'Waiting for the carrier' : 'Chase waiting to be sent', reason: `${text}.`, cause: null, facts: [fact, ...facts] };
      tried.push(fact);
    }
  }

  // 4. part of a wider incident, and small enough to be worked with it
  if (inc && RULES.some((r) => r.id === x.rule) && (x.severity === 'medium' || x.severity === 'low') && inc.affected.some((a) => a.sid === s.id) && x.rule !== 'POD_MISSING' && x.rule !== 'EWAY_EXPIRY' && x.rule !== 'MISSING_MILESTONE' && !tried.length) {
    const linked = x.comments.some((m) => m.text === linkText(nameOf(inc)));
    return linked
      ? { ...base, verdict: 'waiting', action: { kind: 'wait' }, title: 'Worked with the incident', reason: `Linked to “${nameOf(inc)}”.`, cause: nameOf(inc), facts }
      : { ...base, verdict: 'routine', action: { kind: 'link', incidentId: inc.id, title: nameOf(inc) }, title: 'Link it to the incident', reason: 'The shipment is one of those the incident affects, so it is worked with the others.', cause: nameOf(inc), facts };
  }

  // 5. a person
  const cause = stands.late && !silent && x.rule === 'ETA_DRIFT' ? stands.late : inc ? `Likely part of a wider problem: ${nameOf(inc)}.` : (env.weather ?? null);
  const pr = precedents(x, s, c.cases);
  const top = pr.enough ? pr.suggestions[0] : undefined;
  const past: LeadFact[] = top ? [{ source: 'past cases', text: `Most often handled before by: ${top.action.toLowerCase()} (${top.n} similar cases${top.delivered ? `, ${top.saved} of ${top.delivered} delivered on time` : ''})${top.cases.some((v) => v.by === 'sim') ? ', practice history' : ''}` }] : [];
  // nothing left to do: the client has had this delay in a notice, and every faster option the OS knows has been used
  const told = x.rule === 'ETA_DRIFT' && !!stands.late && !silent && !candidatesFor(s).length && c.notices.find((n) => n.shipmentId === s.id && n.kind !== 'weekly')?.kind === 'delay' && !noticesDue([s], s.plan.clientId, [...c.notices]).length;
  if (told) return { ...base, verdict: 'told', action: { kind: 'hand-over' }, title: 'Nothing left to do for now', reason: 'The client has been told about this delay, and no faster option is left. It comes back if the delay grows.', cause: stands.late, facts, decide: 'Nothing now. Check it if the date moves again.', lostAt: stands.lost };
  return {
    ...base,
    ...(x.rule === 'ETA_DRIFT' && stands.late && !silent ? { lostAt: stands.lost } : {}),
    verdict: 'person',
    action: { kind: 'hand-over' },
    title: 'Needs your judgement',
    reason: tried.length ? `${tried[0].text}.` : silent ? 'A step is not reported, and asking the carrier is not enough here or not due yet.' : 'Nothing on record contradicts it, and no routine step would settle it.',
    cause,
    facts: [...tried, ...(facts.length ? facts : [{ source: 'the rule' as const, text: x.detail }]), ...past],
    decide: DECIDE[x.rule] ?? 'Decide what to do next and who owns it.',
  };
}
const DECIDE: Record<string, string> = {
  ETA_DRIFT: 'Accept the new date and prepare a client notice, or pay for a faster option.',
  MILESTONE_OVERDUE: 'Call the carrier, or wait for the next update.',
  SILENT_LEG: 'Call the driver or the carrier’s control room, or escalate.',
  CUSTOMS_DWELL: 'Ask the broker what is holding it, or arrange what is missing.',
  EWAY_EXPIRY: 'Call the transporter: the goods need a valid e-way bill for the rest of the journey.',
  MISSING_MILESTONE: 'Ask the carrier to resend the step, or confirm it from a document.',
  POD_MISSING: 'Ask the site for the signed proof, or hold the carrier’s invoice.',
  RADAR: 'Act now, or watch until the carrier revises its estimate.',
};

/** One call for each open exception. A shipment not on hand is skipped rather than guessed at. One shipment gets one
 *  chase, on its worst exception, and none while a step already on record is still to be added: that may settle the rest. */
export function leadCalls(exceptions: readonly ExceptionState[], ships: ReadonlyMap<string, ShipmentState>, c: LeadContext): Map<string, LeadCall> {
  const out = new Map<string, LeadCall>();
  const adding = new Map<string, LeadCall>();
  for (const x of exceptions) {
    const s = ships.get(x.shipmentId);
    if (!s || (x.state !== 'open' && x.state !== 'acknowledged')) continue;
    const call = callFor(x, s, c);
    out.set(x.id, call);
    if (call.action.kind === 'record-step' || call.action.kind === 'post-intake') adding.set(s.id, call);
  }
  const asked = new Set<string>();
  const wait = (call: LeadCall, title: string, reason: string) => out.set(call.exceptionId, { ...call, verdict: 'waiting', action: { kind: 'wait' }, title, reason });
  for (const x of judgementFirst(exceptions.filter((v) => out.get(v.id)?.action.kind === 'chase'), out)) {
    const call = out.get(x.id)!;
    const first = adding.get(x.shipmentId);
    if (first) wait(call, 'Waiting for a step to be added', `${first.title}. That comes first, on this shipment’s other exception.`);
    else if (asked.has(x.shipmentId)) wait(call, 'Asked once for this shipment', 'The same message to the carrier is proposed on this shipment’s other exception.');
    else asked.add(x.shipmentId);
  }
  return out;
}

// ---------- briefs ----------
/** Late deliveries that lost time at the same step are read together when it happened within this many days. */
export const SAME_DAYS = 7;
/** The most shipments in one brief: more than this and nobody reads the list. */
export const BRIEF_MAX = 25;
/** What one person reads and decides at one time: one exception, all of one shipment's, or late deliveries that share a cause. */
export interface Brief {
  id: string;
  told: boolean;
  /** worst first */
  members: ExceptionState[];
  /** what they share; null for one exception alone */
  shares: { kind: 'shipment' | 'step' | 'incident'; text: string } | null;
}
/**
 * Every exception that needs a person, in as few briefs as is honest. One shipment is one brief. Shipments are read
 * together only when lateness is all that is wrong with each and they share an incident, or the same step at the same
 * place with the same carrier within a week. Nothing is left out: each exception is in exactly one brief.
 */
export function briefsOf(exceptions: readonly ExceptionState[], calls: ReadonlyMap<string, LeadCall>, c: Pick<LeadContext, 'incidents'>): Brief[] {
  const people = judgementFirst(exceptions.filter((x) => calls.get(x.id)?.action.kind === 'hand-over'), calls);
  const bySid = new Map<string, ExceptionState[]>();
  for (const x of people) bySid.set(x.shipmentId, [...(bySid.get(x.shipmentId) ?? []), x]);
  const out: Brief[] = [];
  const steps = new Map<string, { x: ExceptionState; lost: Lost; told: boolean }[]>();
  const incidents = new Map<string, { inc: Incident; told: boolean; members: ExceptionState[] }>();
  for (const [sid, xs] of bySid) {
    const call = calls.get(xs[0].id)!;
    const told = xs.every((x) => calls.get(x.id)!.verdict === 'told');
    if (xs.length > 1) {
      out.push({ id: `brief:shipment:${sid}`, told, members: xs, shares: { kind: 'shipment', text: 'All on one shipment' } });
      continue;
    }
    const inc = xs[0].rule === 'ETA_DRIFT' ? c.incidents.find((i) => i.affected.some((a) => a.sid === sid)) : undefined;
    if (inc) {
      const g = incidents.get(`${inc.id}|${told}`) ?? { inc, told, members: [] };
      incidents.set(`${inc.id}|${told}`, { ...g, members: [...g.members, xs[0]] });
    } else if (call.lostAt) {
      const l = call.lostAt;
      const key = [l.place, l.party, l.code, l.reported, told].join('|');
      steps.set(key, [...(steps.get(key) ?? []), { x: xs[0], lost: l, told }]);
    } else out.push({ id: xs[0].id, told, members: xs, shares: null });
  }
  const add = (id: string, told: boolean, xs: ExceptionState[], shares: NonNullable<Brief['shares']>) => {
    const sorted = judgementFirst(xs, calls);
    for (let i = 0; i < sorted.length; i += BRIEF_MAX) {
      const part = sorted.slice(i, i + BRIEF_MAX);
      out.push(part.length > 1 ? { id: `${id}${i ? `:${i / BRIEF_MAX + 1}` : ''}`, told, members: part, shares } : { id: part[0].id, told, members: part, shares: null });
    }
  };
  for (const g of incidents.values()) add(`brief:incident:${g.inc.id}${g.told ? ':told' : ''}`, g.told, g.members, { kind: 'incident', text: `All in the incident “${nameOf(g.inc)}”` });
  for (const [key, rows] of steps) {
    rows.sort((a, b) => a.lost.at - b.lost.at || (a.x.id < b.x.id ? -1 : 1));
    for (let i = 0; i < rows.length; ) {
      const from = rows[i].lost.at;
      const near = rows.slice(i).filter((r) => r.lost.at < from + SAME_DAYS * 24 * H);
      const l = rows[i].lost;
      const what = `“${step(l.code).toLowerCase()}” at ${place(l.place)} with ${PARTY[l.party]?.name ?? 'a carrier not on record'}`;
      add(`brief:step:${key}:${from}`, rows[i].told, near.map((r) => r.x), { kind: 'step', text: l.reported ? `All first lost time at the same step within ${SAME_DAYS} days: ${what}` : `The carrier expects all of them late at the same step within ${SAME_DAYS} days: ${what}` });
      i += near.length;
    }
  }
  return out;
}
