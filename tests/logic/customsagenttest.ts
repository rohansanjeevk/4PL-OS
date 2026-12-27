// The Customs desk's everyday work on the agents' contract (#1186): what it proposes, what shadow mode compares, how it
// turns out, and that it can neither file, classify, act alone nor write to a client.
import { ok, done } from './_ok';
import type { KernelEvent } from '../../src/kernel/types';
import { CUSTOMS_READINESS as desk } from '../../src/kernel/agents/customsready';
import { makeFacts, toProposal, type AgentFacts, type Draft, type DutyModule } from '../../src/kernel/agents/contract';
import { decideEvents, draftErrors, modeEvent, recordRun, trialsNow, type GateCtx } from '../../src/kernel/agents/gate';
import { projectAgents, waitingFor } from '../../src/kernel/agents/book';
import { DUTIES } from '../../src/kernel/agents/registry';
import { askedEvent, customsReadiness } from '../../src/kernel/customsready';
import { customsPapersCase } from '../../src/kernel/lessons/customsready';
import { practiceShip } from '../../src/kernel/lessons/opscases';
import { project } from '../../src/kernel/projector';
import { sampleDutyTable } from '../../src/kernel/landed';
import { projectDocs, readDocByRules } from '../../src/kernel/docs';
import { D, H } from '../../src/kernel/ids';

const NOW = Date.UTC(2026, 11, 23, 6);
const policy = { mode: 'shadow' as const, limits: { perDay: 0, perActionInr: 0, perDayInr: 0 } };
const made = customsPapersCase({ learner: 'u1', lessonId: 'x', attempt: 1, now: NOW });
const sid = String(made.facts.shipmentId);
const factsOf = (events: KernelEvent[], now = NOW, workspace: 'sandbox' | 'live' = 'sandbox'): AgentFacts => makeFacts({ events, shipments: project(events, now), exceptions: [], staging: [], incidents: [], workspace });
const facts = factsOf(made.events);
const drafts = desk.propose(facts, NOW, policy);
const d = drafts[0];
const by = (type: string, at: number, body: object, actor = 'u1') => ({ id: `t-${type}-${at}`, aggregateId: sid, shipmentId: sid, occurredAt: at, recordedAt: at, source: 'manual', actor, type, ...body }) as unknown as KernelEvent;

ok('one proposal for the supplier, with both gaps as evidence', drafts.length === 1 && d.action === 'chase' && d.evidence.length === 2 && d.contacts === 'carrier' && d.moneyInr === 0, d.title);
ok('the gate accepts every draft', drafts.every((x) => !draftErrors('customs.readiness', x).length));
ok('the same facts give the same key an hour later', desk.propose(facts, NOW + H, policy)[0].key === d.key);
ok('it has no action that files, classifies, writes to the log or may be done alone', Object.values(DUTIES['customs.readiness'].actions).every((a) => !a.alone && !a.effects.length && a.contacts !== 'authority' && a.contacts !== 'client'));

const bare = practiceShip({ learner: 'u1', lessonId: 'bare', attempt: 1, now: NOW }, { profile: 'IMP_OCEAN_AE', clientId: 'KES', anchor: { leg: 0, code: 'ARRIVED', at: NOW + 3 * D }, doneUpTo: NOW - 2 * H });
const packing = { id: 'pl', name: 'Packing list', sha256: 'x', ...readDocByRules('PACKING LIST\nShipper: Practice Supplier FZE', 'PACKING_LIST'), kind: 'PACKING_LIST' };
const two = desk.propose(factsOf([...bare.events, { ...by('DOC_ATTACHED', NOW - H, { doc: packing }), shipmentId: bare.id, aggregateId: bare.id } as KernelEvent]), NOW, policy);
const all = desk.propose(factsOf(bare.events), NOW, policy)[0];
const allP = toProposal('customs.readiness', all, true, 'sandbox');
ok('one paper does not settle a request for all of them', desk.compare(allP, factsOf([...bare.events, { ...by('DOC_ATTACHED', NOW + H, { doc: packing }), shipmentId: bare.id, aggregateId: bare.id } as KernelEvent])) === null);
ok('the supplier and the carrier are two items, so neither replaces the other', two.length === 2 && new Set(two.map((x) => x.target.id)).size === 2);
const ours = practiceShip({ learner: 'u1', lessonId: 'ours', attempt: 1, now: NOW }, { profile: 'EXP_OCEAN_EU', clientId: 'KES', anchor: { leg: 1, code: 'ARRIVED', at: NOW + 3 * D }, doneUpTo: NOW - 2 * H });
ok('papers our own client holds are handed to a person, contacting nobody', desk.propose(factsOf(ours.events), NOW, policy).some((x) => x.action === 'brief' && x.contacts === 'none'));
ok('live: no sample duty rate reaches a proposal', !JSON.stringify(desk.propose(factsOf(made.events, NOW, 'live'), NOW, policy)).includes('CEPA'));

// ---- shadow mode, and how it turned out ----
const p = toProposal('customs.readiness', d as Draft, true, 'sandbox');
const message = customsReadiness({ ships: facts.shipments.values(), ...projectDocs(made.events), now: NOW, live: false, duty: sampleDutyTable })[0].drafts[0];
const sent = by('CUSTOMS_ASKED', NOW + H, askedEvent(message));
const settle = by('DOC_MISMATCH_DECIDED', NOW + 2 * H, { docId: made.facts.packingId, field: 'pieces', right: 'booking' });
const arrived = by('MILESTONE', NOW + 4 * D, { classifier: 'ACT', code: 'ARRIVED', legSeq: 0, at: NOW + 4 * D, locationId: 'INMUN' });
const seq = facts.shipments.get(sid)!.legs[0].seq;
(arrived as unknown as { legSeq: number }).legSeq = seq;
ok('nothing to compare while nobody has done anything', desk.compare(p, facts) === null && desk.outcome(p, facts, NOW) === null);
ok('a person asking is agreement', desk.compare(p, factsOf([...made.events, sent]))?.agreed === true);
ok('settled without asking is not', desk.compare(p, factsOf([...made.events, settle]))?.agreed === false);
ok('arriving with nobody asking is not', desk.compare(p, factsOf([...made.events, arrived], NOW + 4 * D))?.agreed === false);
ok('settled in time turns out well', desk.outcome(p, factsOf([...made.events, settle]), NOW)?.good === true && desk.outcome(p, factsOf([...made.events, settle, arrived], NOW + 4 * D), NOW)?.good === true);
const lateSettle = by('DOC_MISMATCH_DECIDED', NOW + 5 * D, { docId: made.facts.packingId, field: 'pieces', right: 'booking' });
ok('settled only after the papers were due turns out badly', desk.outcome(p, factsOf([...made.events, arrived, lateSettle], NOW + 5 * D), NOW)?.good === false);

// ---- through the gate ----
const ctx = (events: KernelEvent[], now = NOW): GateCtx => ({ facts: factsOf(events, now), role: 'admin', me: 'u1', now, runner: 'page' });
const mods = { 'customs.readiness': desk };
const shadow = recordRun(mods, ctx(made.events));
ok('it starts in shadow: recorded, and nothing waits for a person', shadow.length === 1 && !waitingFor(projectAgents([...made.events, ...shadow])).length);
const on = [...made.events, modeEvent('customs.readiness', 'propose', ctx(made.events))];
const log = [...on, ...recordRun(mods, ctx(on, NOW + 1000))];
const wait = waitingFor(projectAgents(log), 'customs.readiness');
ok('proposing, the screen can match it to its message', wait.length === 1 && wait[0].params?.message === message.id);
const yes = decideEvents(wait[0].id, 'approved', undefined, mods, ctx(log, NOW + 2000));
ok('approving records the decision and writes nothing else', yes.map((e) => e.type).join() === 'AGENT_DECIDED,AGENT_DONE');
ok('once a person has asked, it is not proposed again', !desk.propose(factsOf([...made.events, by('CUSTOMS_ASKED', NOW + H, { asked: { id: 'z', forShipment: sid, holder: message.holder, gaps: (d.params!.gaps as string[]), subject: '', body: '' } })]), NOW + H, policy).length);
// An imported shipment may have no customer reference. Its malformed customs draft must not stop other duties.
const emptyRefFacts = factsOf(made.events);
emptyRefFacts.shipments.get(sid)!.plan.ref = '';
const malformed = desk.propose(emptyRefFacts, NOW, policy);
const finance: DutyModule = { ...desk, id: 'finance.audit', propose: () => [{ action: 'approve', target: { kind: 'invoice', id: 'made-up-invoice', ref: 'made-up-invoice' }, key: 'test', title: 'Review invoice', reason: 'Practice invoice.', evidence: [{ text: 'Practice.', source: 'Sample.' }], moneyInr: 0, contacts: 'none' }] };
const both = { 'customs.readiness': desk, 'finance.audit': finance };
const bothCtx: GateCtx = { facts: emptyRefFacts, role: 'admin', me: 'u1', now: NOW, runner: 'page' };
ok('empty shipment reference produces the invalid draft that was reported', malformed.length > 0 && malformed.some(x => draftErrors('customs.readiness', x).length > 0));
let continued = false;
try { trialsNow(both, bothCtx); const events = recordRun(both, bothCtx); continued = events.some(e => e.type === 'AGENT_PROPOSED' && e.duty === 'finance.audit') && !events.some(e => e.type === 'AGENT_PROPOSED' && e.duty === 'customs.readiness'); } catch { /* assertion reports a gate that still aborts */ }
ok('an invalid customs draft is dropped and another duty still runs through the gate', continued);
const mixed: DutyModule = { ...desk, propose: () => [malformed[0], d] };
const sameDuty = recordRun({ 'customs.readiness': mixed }, { ...bothCtx, facts: factsOf(made.events) });
ok('one invalid draft does not hide a valid draft from the same duty', sameDuty.some(e => e.type === 'AGENT_PROPOSED' && e.proposals.length === 1 && e.proposals[0].target.ref === d.target.ref));
done();
