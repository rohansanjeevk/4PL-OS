// The Tower lead's exceptions duty (#1182) on the common contract: the judgement is kernel/leadexceptions.ts, and this
// file only gathers its facts and turns each call into a proposal and its events.
//
// Exceptions that a radar warning or a self-written rule raised get no proposal: one warning raises one on every shipment
// it touches, and it is decided once, on the Radar.
import type { ExceptionState, KernelEvent } from '../types';
import { effectId, factsKey, isDesk, type AgentFacts, type ChangedTargets, type Comparison, type Doer, type Draft, type DutyModule, type Json, type Outcome, type Proposal } from './contract';
import { judgementFirst } from '../leadqueue';
import { briefsOf, callFor, leadCalls, linkText, REPLY_H, type Brief, type LeadAction, type LeadCall, type LeadContext } from '../leadexceptions';
import { projectDocks } from '../docks';
import { gatesFrom } from '../surcharges';
import { projectFilings } from '../customsfiling';
import { draftEvent, projectOutreach, type Chase } from '../outreach';
import { projectWeather } from '../weather';
import { newsByPlace, projectNews } from '../worldnews';
import { casesFrom } from '../precedent';
import { projectNotices } from '../client';
import { CLIENT, LOC } from '../ref';
import { bookOf } from './gate';
import { foldedProjection, shipmentEvents } from './book';

const H = 3600_000;
const SKIP = new Set(['RADAR', 'EVOLVED']);
/** The registry's action for each kind of call. A time waiting in Intake is posted there by a person, so it writes nothing here. */
export const LEAD_ACTIONS = { 'record-step': 'clear', resolve: 'clear', chase: 'chase', 'post-intake': 'correct', link: 'link', 'hand-over': 'brief' } as const;

export function leadContext(f: AgentFacts, now: number): LeadContext {
  const events = f.events as KernelEvent[];
  const ships = f.shipments as Map<string, never>;
  return {
    now,
    gates: f.once('lead.gates', () => gatesFrom(projectDocks(events, ships, now))),
    filings: foldedProjection(events, f.workspace, 'lead.filings', ['CUSTOMS_FILING_PREPARED', 'CUSTOMS_FILING_APPROVED', 'CUSTOMS_FILING_SENT', 'CUSTOMS_STATUS'], (evs) => projectFilings(evs)),
    chases: foldedProjection(events, f.workspace, 'lead.chases', ['OUTREACH_DRAFTED', 'OUTREACH_DECIDED', 'OUTREACH_SENT', 'OUTREACH_ALONE_SET'], (evs) => projectOutreach(evs).chases),
    warnings: foldedProjection(events, f.workspace, 'lead.warnings', ['WEATHER_WARNING_SET'], (evs) => [...projectWeather(evs).values()]),
    news: newsByPlace(foldedProjection(events, f.workspace, 'lead.news', ['NEWS_SCAN', 'NEWS_SIGNAL', 'NEWS_ATTENTION', 'NEWS_TRIAGED'], (evs) => projectNews(evs)), now),
    cases: f.once('lead.cases', () => casesFrom(f.exceptions as ExceptionState[], ships)),
    notices: foldedProjection(events, f.workspace, 'lead.notices', ['CLIENT_NOTICE_APPROVED', 'CLIENT_NOTICE_SKIPPED'], (evs) => projectNotices(evs)),
    staging: f.staging,
    incidents: f.incidents,
  };
}

/** What the proposal carries. It is also what makes it the same proposal, so nothing here may move with the clock: the
 *  message of a chase, which says how long it has been quiet, is worked out when it is drafted. */
function paramsOf(x: ExceptionState, call: LeadCall): Record<string, Json> {
  const { chase, ...a } = call.action as LeadAction & { chase?: Chase };
  return JSON.parse(JSON.stringify({ do: { ...a, ...(chase ? { chaseId: chase.id } : {}) }, cause: call.cause, ...(call.decide ? { decide: call.decide, severity: x.severity } : {}), ...(call.verdict === 'told' ? { told: true } : {}) }));
}
function draftOf(x: ExceptionState, ref: string, call: LeadCall): Draft | null {
  if (call.action.kind === 'wait') return null;
  const params = paramsOf(x, call);
  return {
    action: LEAD_ACTIONS[call.action.kind],
    target: { kind: 'exception', id: x.id, ref, shipmentId: x.shipmentId },
    key: factsKey(JSON.stringify(params), call.verdict === 'person' && call.facts[0]?.source === 'carrier chase'),
    title: call.title.slice(0, 200),
    reason: call.reason.slice(0, 600),
    evidence: call.facts.slice(0, 12).map((v) => ({ text: v.text.slice(0, 400), source: v.source })),
    moneyInr: 0,
    contacts: 'none',
    params,
  };
}
export const actionOf = (p: Draft) => p.params?.do as unknown as Exclude<LeadAction, { kind: 'chase' }> | { kind: 'chase'; chaseId: string };

const proposedAt = (f: AgentFacts) =>
  f.once('lead.proposedAt', () => {
    const m = new Map<string, number>();
    for (const e of f.events) if (e.type === 'AGENT_PROPOSED') for (const p of e.proposals) if (!m.has(p.id)) m.set(p.id, e.recordedAt);
    return m;
  });
const byPerson = (e: KernelEvent) => !isDesk(e.actor) && e.actor !== 'sim' && e.actor !== 'system';

/** One exception listed in a brief that covers several; `sev` so that one that gets worse is read again. */
export interface BriefMember {
  x: string;
  sid: string;
  sev: ExceptionState['severity'];
}
export const membersOf = (p: Draft): BriefMember[] => (Array.isArray(p.params?.members) ? (p.params.members as unknown as BriefMember[]) : []);
const seenKey = (x: string, sev: unknown, told: boolean) => `${x}|${String(sev)}|${told}`;
/** Exceptions a person has already decided a brief on, at the severity they saw: not put in a new brief because of a neighbour. */
const briefedCache = new WeakMap<object, { version: number; set: Set<string> }>();
const briefed = (f: AgentFacts) => {
  const b = bookOf(f);
  const held = briefedCache.get(b);
  if (held && held.version === b.recordVersion) return held.set;
  const m = new Set<string>();
  for (const p of b.proposals.values()) if (p.duty === 'lead.exceptions' && p.action === 'brief' && (p.status === 'done' || p.status === 'refused' || p.status === 'changed')) {
    const told = p.params?.told === true;
    if (!membersOf(p).length) m.add(seenKey(p.target.id, p.params?.severity, told));
    for (const v of membersOf(p)) m.add(seenKey(v.x, v.sev, told));
  }
  briefedCache.set(b, { version: b.recordVersion, set: m });
  return m;
};
function briefDraft(b: Brief, f: AgentFacts, calls: ReadonlyMap<string, LeadCall>): Draft {
  const ship = (x: ExceptionState) => f.shipments.get(x.shipmentId)!;
  const one = b.shares!.kind === 'shipment';
  const first = calls.get(b.members[0].id)!;
  const decide = [...new Set(b.members.map((x) => calls.get(x.id)!.decide!))];
  const params = JSON.parse(JSON.stringify({
    do: { kind: 'hand-over' },
    cause: one ? (b.members.map((x) => calls.get(x.id)!.cause).find(Boolean) ?? null) : null,
    decide: decide.join(' '),
    shares: b.shares!.text,
    ...(b.told ? { told: true } : {}),
    members: b.members.map((x): BriefMember => ({ x: x.id, sid: x.shipmentId, sev: x.severity })),
  })) as Record<string, Json>;
  const line = (x: ExceptionState) => {
    const p = ship(x).plan;
    return { text: one ? `${x.title} (${x.severity})` : `${p.ref}, ${CLIENT[p.clientId]?.short ?? p.clientId}, ${LOC[p.origin]?.name ?? p.origin} to ${LOC[p.destination]?.name ?? p.destination}: ${x.title.toLowerCase()} (${x.severity})`, source: 'the rule' };
  };
  const shown = b.members.slice(0, one ? 4 : 10).map(line);
  const facts = one ? [...new Map(b.members.flatMap((x) => calls.get(x.id)!.facts).map((v) => [v.text, v])).values()].slice(0, 12 - shown.length) : [];
  const n = b.members.length;
  return {
    action: 'brief',
    target: { kind: 'exception', id: b.id, ref: one ? ship(b.members[0]).plan.ref : `${n} shipments`, ...(one ? { shipmentId: b.members[0].shipmentId } : {}) },
    key: factsKey(JSON.stringify(params)),
    title: b.told ? `Nothing left to do for now: ${n} late deliveries` : one ? `Needs your judgement: ${n} exceptions on one shipment` : `Needs your judgement: ${n} late deliveries to read together`,
    reason: `${one ? 'They are one shipment’s, so they are read once.' : `${b.shares!.text}. Read them once; each shipment can still be decided on its own.`}${one ? ` ${first.reason}` : ''}`.slice(0, 600),
    evidence: [...shown, ...(n > shown.length ? [{ text: `${n - shown.length} more, all listed on the Exceptions screen`, source: 'the rule' }] : []), ...facts.slice(0, 11 - shown.length)].map((v) => ({ text: v.text.slice(0, 400), source: v.source })),
    moneyInr: 0,
    contacts: 'none',
    params,
  };
}

// The calls from the last look, by exception: at the same moment, a call
// stands while nothing appended touches its shipment or the shared context
// (weather, news, filings, chases, notices, dock gates), so a re-propose
// after a decision works out only the changed shipments' exceptions and
// regroups the briefs over the rest (#1543).
const LEAD_GLOBAL = /WEATHER|NEWS|CUSTOMS_FILING|OUTREACH|CLIENT_NOTICE|DOCK|RADAR|INCIDENT/;
let lastCalls: { key: string; calls: Map<string, LeadCall>; sev: Map<string, string> } | null = null;
const sevOf = (open: ExceptionState[]) => new Map(open.map((x) => [x.id, `${x.severity}|${x.state}`]));
const callsKey = (f: AgentFacts) => `${f.workspace}|${f.events[0]?.id ?? ''}`;
function draftsFrom(f: AgentFacts, open: ExceptionState[], c: LeadContext, calls: Map<string, LeadCall>): Draft[] {
  const done = briefed(f);
  const briefs = briefsOf(open.filter((x) => !done.has(seenKey(x.id, x.severity, calls.get(x.id)?.verdict === 'told'))), calls, c);
  const of = new Map(briefs.flatMap((b) => b.members.map((x) => [x.id, b] as const)));
  const order = new Map([...calls].map(([id, v]) => [id, { verdict: v.verdict, brief: of.get(id)?.id }]));
  const out: Draft[] = [];
  const drafted = new Set<Brief>();
  for (const x of judgementFirst(open.filter((v) => calls.has(v.id)), order)) {
    const b = of.get(x.id);
    if (calls.get(x.id)!.action.kind === 'hand-over') {
      if (!b || drafted.has(b)) continue;
      drafted.add(b);
      if (b.shares) {
        out.push(briefDraft(b, f, calls));
        continue;
      }
    }
    const d = draftOf(x, f.shipments.get(x.shipmentId)!.plan.ref, calls.get(x.id)!);
    if (d) out.push(d);
  }
  return out;
}
function propose(f: AgentFacts, now: number): Draft[] {
  const open = f.exceptions.filter((x) => !SKIP.has(x.rule));
  const c = leadContext(f, now);
  const calls = leadCalls(open, f.shipments, c);
  lastCalls = { key: callsKey(f), calls: new Map(calls), sev: sevOf(open) };
  return draftsFrom(f, open, c, calls);
}
function proposeChanged(f: AgentFacts, now: number, changed: ChangedTargets): Draft[] | null {
  if (!lastCalls || lastCalls.key !== callsKey(f)) return null;
  if ([...changed.types].some((t) => LEAD_GLOBAL.test(t))) return null;
  // its reasons and evidence say how long ago ("no news for 16 hours"), so every call reads the moment: kept calls are
  // right only at the moment they were made (#2128)
  if (changed.timeChanged) return null;
  const open = f.exceptions.filter((x) => !SKIP.has(x.rule));
  const ships = new Set(changed.shipmentIds);
  for (const x of open) if (changed.ids.has(x.id)) ships.add(x.shipmentId);
  if (changed.timeChanged) {
    // time alone raises an exception, lifts its severity, or lets the
    // carrier's reply window run out: those shipments are called again
    for (const x of open) if (lastCalls.sev.get(x.id) !== `${x.severity}|${x.state}`) ships.add(x.shipmentId);
    const c0 = leadContext(f, now);
    for (const v of c0.chases.values()) {
      const until = (v.sent?.at ?? v.draftedAt) + REPLY_H * 3600_000;
      if (until > changed.lastNow && until <= now) ships.add(v.shipmentId);
    }
  }
  // a brief decided since the last look changes which exceptions are briefed
  // already; regrouping below reads that afresh, so it needs no refusal here
  const c = leadContext(f, now);
  const calls = new Map(lastCalls.calls);
  for (const [id, call] of calls) if (ships.has(call.shipmentId)) calls.delete(id);
  const fresh = leadCalls(open.filter((x) => ships.has(x.shipmentId)), f.shipments, c);
  for (const [id, call] of fresh) calls.set(id, call);
  // exceptions no longer open anywhere drop out; the rest stand
  const openIds = new Set(open.map((x) => x.id));
  for (const id of calls.keys()) if (!openIds.has(id)) calls.delete(id);
  lastCalls = { key: callsKey(f), calls: new Map(calls), sev: sevOf(open) };
  return draftsFrom(f, open, c, calls);
}
function leadStands(p: Proposal, appended: readonly KernelEvent[]): boolean {
  if (membersOf(p).length) return false; // a brief regroups with its neighbours
  const mine = new Set([p.target.id, p.target.shipmentId ?? '']);
  return appended.every((e) => !LEAD_GLOBAL.test(e.type) && e.type !== 'AGENT_DECIDED' && e.type !== 'AGENT_DONE' && !mine.has(e.shipmentId) && !mine.has(e.aggregateId) && !Object.values(e).some((v) => typeof v === 'string' && mine.has(v)));
}

/** The events that carry it out; none when the exception has moved on and the same call no longer holds. */
function effects(p: Proposal, f: AgentFacts, by: Doer): KernelEvent[] {
  const x = f.exceptions.find((v) => v.id === p.target.id);
  const s = x && f.shipments.get(x.shipmentId);
  if (!x || !s || (x.state !== 'open' && x.state !== 'acknowledged')) return [];
  const call = callFor(x, s, leadContext(f, by.at));
  const a = call.action;
  if (draftOf(x, s.plan.ref, call)?.key !== p.key) return [];
  const ev = (n: number, aggregateId: string, body: object, occurredAt = by.at) => ({ id: effectId(p, n), aggregateId, shipmentId: s.id, occurredAt, recordedAt: by.at, source: 'system', actor: by.actor, ...body }) as KernelEvent;
  // the exception keeps why it was cleared, since a cleared one shows nothing else
  const why = ev(1, x.id, { type: 'EXC_COMMENT', exceptionId: x.id, text: `False alarm. ${call.facts[0]?.text ?? call.reason}.` });
  if (a.kind === 'record-step') return [ev(0, s.id, { type: 'MILESTONE', classifier: 'ACT', code: a.step.code, legSeq: a.step.legSeq, at: a.step.at, locationId: a.step.locationId, note: `From the ${call.facts[0].source}` }, a.step.at), why];
  if (a.kind === 'resolve') return [ev(0, x.id, { type: 'EXC_RESOLVE', exceptionId: x.id, reason: a.reason, text: `False alarm. ${call.facts[0].text}.` })];
  // a draft only: the address, the approval and the sending stay with outreach.ts
  if (a.kind === 'chase') return [ev(0, 'outreach', draftEvent(a.chase))];
  if (a.kind === 'link') return [ev(0, x.id, { type: 'EXC_COMMENT', exceptionId: x.id, text: linkText(a.title) })];
  return [];
}

/** A brief for several is judged once none of them is still open and undecided: right if a person worked every one they decided. */
function compareBrief(members: BriefMember[], f: AgentFacts, at: number): Comparison | null {
  const now = new Map(f.exceptions.map((x) => [x.id, x]));
  let worked = 0,
    waved = 0;
  for (const m of members) {
    const e = f.events.find((v) => v.type === 'EXC_RESOLVE' && v.exceptionId === m.x && v.recordedAt > at && byPerson(v));
    if (e?.type === 'EXC_RESOLVE') e.reason === 'NO_ACTION_NEEDED' || e.reason === 'DATA_CORRECTED' ? waved++ : worked++;
    else if (['open', 'acknowledged'].includes(now.get(m.x)?.state ?? '')) return null;
  }
  return worked + waved ? { agreed: !waved, did: `worked ${worked} of them and closed ${waved} as no action needed or data corrected` } : null;
}

/** What a person has since done about the exception. */
function compare(p: Proposal, f: AgentFacts): Comparison | null {
  const at = proposedAt(f).get(p.id);
  if (at == null) return null;
  const members = membersOf(p);
  if (members.length) return compareBrief(members, f, at);
  const a = actionOf(p);
  const since = shipmentEvents(f.events as KernelEvent[], p.target.shipmentId, f.workspace).filter((e) => e.recordedAt > at && byPerson(e));
  const mine = since.filter((e) => (e as { exceptionId?: string }).exceptionId === p.target.id);
  const resolved = mine.find((e) => e.type === 'EXC_RESOLVE');
  const asNothing = resolved?.type === 'EXC_RESOLVE' && (resolved.reason === 'NO_ACTION_NEEDED' || resolved.reason === 'DATA_CORRECTED');
  const chased = mine.some((e) => e.type === 'AI_DRAFT') || f.events.some((e) => e.type === 'OUTREACH_DRAFTED' && e.recordedAt > at && byPerson(e) && e.chase.shipmentId === p.target.shipmentId && (a.kind !== 'chase' || a.chaseId.startsWith(`${e.chase.kind}-`)));
  const stepIn = (code: string, legSeq: number) => since.some((e) => e.type === 'MILESTONE' && e.code === code && e.legSeq === legSeq);
  if ((a.kind === 'record-step' || a.kind === 'post-intake') && stepIn(a.step.code, a.step.legSeq)) return { agreed: true, did: 'recorded the step' };
  if (chased) return { agreed: a.kind === 'chase', did: 'asked the carrier' };
  if (resolved) return { agreed: asNothing ? a.kind === 'record-step' || a.kind === 'resolve' : a.kind === 'hand-over', did: asNothing ? 'closed it as no action needed or data corrected' : 'worked it and resolved it' };
  if (a.kind === 'link' && mine.some((e) => e.type === 'EXC_COMMENT' && e.text === linkText(a.title))) return { agreed: true, did: 'linked it to the incident' };
  return null; // acknowledged or assigned says who has it, not what they decided
}

/** Whether what was recorded afterwards bore the choice out. */
function outcome(p: Proposal, f: AgentFacts, doneAt: number): Outcome | null {
  const a = actionOf(p);
  const own = effectId(p, 0);
  const later = shipmentEvents(f.events as KernelEvent[], p.target.shipmentId, f.workspace).filter((e) => e.recordedAt > doneAt && e.id !== own);
  if (a.kind === 'record-step') {
    const same = later.find((e) => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.code === a.step.code && e.legSeq === a.step.legSeq);
    if (same?.type === 'MILESTONE') {
      const off = Math.abs(same.at - a.step.at) / H;
      return off <= 2 ? { good: true, why: 'The carrier later reported the same step within 2 hours of the time used.' } : { good: false, why: `The carrier later reported the step ${Math.round(off)} hours away from the time used.` };
    }
  }
  if (a.kind === 'record-step' || a.kind === 'resolve') return later.some((e) => e.type === 'MILESTONE' && e.classifier === 'ACT') ? { good: true, why: 'The shipment moved on and nothing contradicted it.' } : null;
  if (a.kind === 'chase') {
    if (a.chaseId.startsWith('eway-')) return null; // nothing records a renewed e-way bill
    if (a.chaseId.startsWith('step-') && f.exceptions.some((x) => x.id === p.target.id && x.state !== 'resolved' && x.state !== 'cleared')) return null; // other news, not the step
    if (later.some((e) => e.type === 'MILESTONE' || e.type === 'POD_UPLOADED')) return { good: true, why: 'News came in after the chase.' };
  }
  return null;
}

export const LEAD_EXCEPTIONS: DutyModule = { id: 'lead.exceptions', propose: (f, now) => propose(f, now), proposeChanged: (f, now, _policy, changed) => proposeChanged(f, now, changed), draftStands: leadStands, effects, compare, outcome };
