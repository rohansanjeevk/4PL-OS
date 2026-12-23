// The Tower lead's exceptions duty (#1182) on the common contract: the judgement is kernel/leadexceptions.ts, and this
// file only gathers its facts and turns each call into a proposal and its events.
//
// Exceptions that a radar warning or a self-written rule raised get no proposal: one warning raises one on every shipment
// it touches, and it is decided once, on the Radar.
import type { ExceptionState, KernelEvent } from '../types';
import { effectId, factsKey, isDesk, type AgentFacts, type Comparison, type Doer, type Draft, type DutyModule, type Json, type Outcome, type Proposal } from './contract';
import { judgementFirst } from '../leadqueue';
import { callFor, leadCalls, linkText, type LeadAction, type LeadCall, type LeadContext } from '../leadexceptions';
import { projectDocks } from '../docks';
import { gatesFrom } from '../surcharges';
import { projectFilings } from '../customsfiling';
import { draftEvent, projectOutreach } from '../outreach';
import { projectWeather } from '../weather';
import { newsByPlace, projectNews } from '../worldnews';
import { casesFrom } from '../precedent';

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
    filings: f.once('lead.filings', () => projectFilings(events)),
    chases: f.once('lead.chases', () => projectOutreach(events).chases),
    warnings: f.once('lead.warnings', () => [...projectWeather(events).values()]),
    news: f.once('lead.news', () => newsByPlace(projectNews(events), now)),
    cases: f.once('lead.cases', () => casesFrom(f.exceptions as ExceptionState[], ships)),
    staging: f.staging,
    incidents: f.incidents,
  };
}

/** What the proposal carries. It is also what makes it the same proposal, so nothing here may move with the clock: the
 *  message of a chase, which says how long it has been quiet, is worked out when it is drafted. */
function paramsOf(x: ExceptionState, call: LeadCall): Record<string, Json> {
  const { chase, ...a } = call.action as LeadAction & { chase?: { id: string } };
  return JSON.parse(JSON.stringify({ do: { ...a, ...(chase ? { chaseId: chase.id } : {}) }, cause: call.cause, ...(call.decide ? { decide: call.decide, severity: x.severity } : {}) }));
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

function propose(f: AgentFacts, now: number): Draft[] {
  const open = f.exceptions.filter((x) => !SKIP.has(x.rule));
  const calls = leadCalls(open, f.shipments, leadContext(f, now));
  return judgementFirst(open.filter((x) => calls.has(x.id)), calls).flatMap((x) => draftOf(x, f.shipments.get(x.shipmentId)!.plan.ref, calls.get(x.id)!) ?? []);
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

/** What a person has since done about the exception. */
function compare(p: Proposal, f: AgentFacts): Comparison | null {
  const at = proposedAt(f).get(p.id);
  if (at == null) return null;
  const a = actionOf(p);
  const since = f.events.filter((e) => e.recordedAt > at && e.shipmentId === p.target.shipmentId && byPerson(e));
  const mine = since.filter((e) => (e as { exceptionId?: string }).exceptionId === p.target.id);
  const resolved = mine.find((e) => e.type === 'EXC_RESOLVE');
  const asNothing = resolved?.type === 'EXC_RESOLVE' && (resolved.reason === 'NO_ACTION_NEEDED' || resolved.reason === 'DATA_CORRECTED');
  const chased = mine.some((e) => e.type === 'AI_DRAFT') || f.events.some((e) => e.type === 'OUTREACH_DRAFTED' && e.recordedAt > at && byPerson(e) && e.chase.shipmentId === p.target.shipmentId);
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
  const later = f.events.filter((e) => e.recordedAt > doneAt && e.shipmentId === p.target.shipmentId && e.id !== own);
  if (a.kind === 'record-step') {
    const same = later.find((e) => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.code === a.step.code && e.legSeq === a.step.legSeq);
    if (same?.type === 'MILESTONE') {
      const off = Math.abs(same.at - a.step.at) / H;
      return off <= 2 ? { good: true, why: 'The carrier later reported the same step within 2 hours of the time used.' } : { good: false, why: `The carrier later reported the step ${Math.round(off)} hours away from the time used.` };
    }
  }
  if (a.kind === 'record-step' || a.kind === 'resolve') return later.some((e) => e.type === 'MILESTONE' && e.classifier === 'ACT') ? { good: true, why: 'The shipment moved on and nothing contradicted it.' } : null;
  if (a.kind === 'chase') {
    if (later.some((e) => e.type === 'MILESTONE' || e.type === 'POD_UPLOADED')) return { good: true, why: 'News came in after the chase.' };
  }
  return null;
}

export const LEAD_EXCEPTIONS: DutyModule = { id: 'lead.exceptions', propose: (f, now) => propose(f, now), effects, compare, outcome };
