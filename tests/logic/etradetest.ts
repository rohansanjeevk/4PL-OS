// Electronic trade documents (#1035): the bill built from the shipment and its papers, the checks before issue, who
// holds it, arrivals still waiting for a surrendered bill, and the eFTI-style data set.
import { ok, done } from './_ok';
import {
  arrivalBills, billKey, draftBill, eftiDataSet, eftiFile, eftiLegs, issueEvent, NOT_CERTIFIED, NOT_TITLE, projectBills, refuseStep, STANDARDS, stepEvent,
  type BillState, type ETradeEvent,
} from '../../src/kernel/etrade';
import { planLessonStart, stepPasses } from '../../src/kernel/academy';
import { E_TRADE_LESSON, billOfLadingCase } from '../../src/kernel/lessons/etrade';
import { mismatches, projectDocs, type Doc } from '../../src/kernel/docs';
import { boxes, DEFAULT_TERMS } from '../../src/kernel/dnd';
import { project } from '../../src/kernel/projector';
import { PARTY } from '../../src/kernel/ref';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { KernelEvent } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 22, 8);
const D = 864e5;
const made = billOfLadingCase({ learner: 'u1', lessonId: 'oa-bill', attempt: 1, now: NOW });
const sid = String(made.facts.shipmentId);
const s = project(made.events, NOW).get(sid)!;
const read = projectDocs(made.events as never);
const docs = read.docs.get(sid)!;
const none = new Map() as typeof read.decisions;
const refuse = (g: () => unknown) => {
  try {
    g();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};

// ---- the bill from the shipment and its papers ----
const d = draftBill(s, docs, none, 'electronic', true);
const val = (k: string, x = d) => x.fields.find((f) => f.key === k)!;
ok('the bill is built, each value with its source', val('number').value === s.plan.refs.MBL && val('shipper').source === docs[0].name && val('vessel').source === 'Booking' && d.fields.every((f) => (f.value == null) === (f.source == null)));
ok('ports carry their UN/LOCODE', /\(INNSA\)$/.test(val('pol').value ?? '') && /\(NLRTM\)$/.test(val('pod').value ?? ''), `${val('pol').value} ${val('pod').value}`);
ok('what nobody holds is listed as missing, never filled in (rule 7)', ['Notify party', 'Seal', 'Container type', 'Freight prepaid or collect', 'Carrier booking'].every((x) => d.missing.includes(x)));
ok('a container type that is not the ISO code is not passed off as one', val('boxType').value === null && /not the ISO code/.test(val('boxType').note ?? ''));
const bare = draftBill(s, [], none, 'paper', false);
ok('with no papers the shipper and consignee are missing and stop the issue', bare.blocked.includes('the shipper') && bare.blocked.includes('the consignee') && bare.notCompared.length === 3);
const unloaded = { ...s, legs: s.legs.map((l) => ({ ...l, milestones: l.milestones.map((m) => ({ ...m, act: undefined })) })) };
ok('a planned loading is not an on-board date', val('onBoard').value !== null && draftBill(unloaded, docs, none, 'paper', true).missing.includes('Shipped on board'));

// ---- checks before issue ----
const open = d.checks.filter((c) => !c.settled);
ok('the planted mismatch is caught, against the booking and against the bill', open.length === 2 && open.every((c) => c.field === 'pieces') && open.some((c) => c.second.source === 'Booking') && open.some((c) => [c.first.source, c.second.source].includes(docs[0].name)), JSON.stringify(open));
const base = { form: 'electronic' as const, toOrder: true, holder: String(val('shipper').value), reason: '', canSimulate: true };
ok('open differences stop the issue until settled or explained', /Settle the differences/.test(refuse(() => issueEvent(s, d, base))));
ok('and an explanation is kept with them', issueEvent(s, d, { ...base, reason: 'Packing list to follow' }).bill.accepted?.differences.length === 2);
const m = mismatches(s, docs, none).find((x) => x.field === 'pieces')!;
const settled: typeof none = new Map([[`${m.docId}|pieces`, { right: 'booking' as const, by: 'u1', at: NOW }]]);
const clean = draftBill(s, docs, settled, 'electronic', true);
ok('one decision settles the paper against the booking and the bill', clean.checks.length === 2 && clean.checks.every((c) => c.settled));
const wrongBill: Doc = { ...docs[0], fields: { ...docs[0].fields, pieces: { value: '999', evidence: 'No. of packages: 999' } } };
ok('a value on the bill found wrong gives way to the booking', val('packages', draftBill(s, [wrongBill], none, 'paper', true)).value === '999' && val('packages', draftBill(s, [wrongBill], new Map([[`${wrongBill.id}|pieces`, { right: 'booking' as const, by: 'u1', at: NOW }]]), 'paper', true)).value === String(s.plan.pieces));
ok('practice only: no bill outside the sandbox', /practice only/.test(refuse(() => issueEvent(s, clean, { ...base, canSimulate: false }))));

// ---- who holds it ----
let t = NOW;
const log: KernelEvent[] = [];
const at = (e: ETradeEvent, id = `e${t}`) => ({ ...e, id, recordedAt: ++t, actor: 'u1' }) as unknown as KernelEvent;
const bill = () => projectBills(log).get(sid) as BillState;
log.push(at(issueEvent(s, clean, base)));
const shipper = base.holder;
const id = bill().id;
ok('issued to the shipper', bill().holder === shipper && bill().number === s.plan.refs.MBL && !bill().accepted);
ok('a second issue is refused', /already recorded/.test(refuse(() => issueEvent(s, clean, { ...base, existing: bill() }))));
ok('someone who does not hold it cannot transfer it', /does not hold this bill/.test(refuse(() => stepEvent(bill(), { type: 'BL_TRANSFERRED', billId: id, from: 'Practice Bank', to: 'Buyer' }))));
const toBank: ETradeEvent = { type: 'BL_TRANSFERRED', billId: id, from: shipper, to: 'Practice Bank' };
const toOther: ETradeEvent = { type: 'BL_TRANSFERRED', billId: id, from: shipper, to: 'Another Buyer' };
ok('two transfers at once have their own keys; a double click has one', billKey(bill(), toBank) !== billKey(bill(), toOther) && billKey(bill(), toBank) === billKey(bill(), { ...toBank }));
log.push(at(toBank), at(toOther));
ok('of two transfers written at once only the first counts; the other stays visible', bill().holder === 'Practice Bank' && bill().refused.length === 1 && /Another Buyer/.test(bill().refused[0].what));
ok('the log order does not matter, only when each was recorded', projectBills([...log].reverse()).get(sid)!.holder === 'Practice Bank');
ok('returning to paper needs a reason', /Say why/.test(refuseStep(bill(), { type: 'BL_TO_PAPER', billId: id, from: 'Practice Bank', reason: ' ' }) ?? ''));
log.push(at(stepEvent(bill(), { type: 'BL_TO_PAPER', billId: id, from: 'practice bank', reason: 'The buyer’s bank takes paper only' })));
ok('it goes back to paper with the same holder', bill().form === 'paper' && bill().holder === 'Practice Bank');
log.push(at(stepEvent(bill(), { type: 'BL_SURRENDERED', billId: id, from: 'Practice Bank', to: 'Carrier’s agent' })));
ok('surrendered: nobody holds it, and all four steps are in the history', bill().holder === null && !!bill().surrendered && bill().history.length === 4);
ok('nothing moves after the surrender', /already surrendered/.test(refuseStep(bill(), { type: 'BL_TRANSFERRED', billId: id, from: 'Practice Bank', to: 'X' }) ?? ''));
const other = (form: 'paper' | 'waybill') => projectBills([at(issueEvent(s, draftBill(s, docs, settled, form, false), { ...base, form, toOrder: false }))]).get(sid)!;
ok('a bill to a named consignee goes only to that consignee', /named consignee/.test(refuseStep(other('paper'), { type: 'BL_TRANSFERRED', billId: id, from: shipper, to: 'Practice Bank' }) ?? '') && refuseStep(other('paper'), { type: 'BL_TRANSFERRED', billId: id, from: shipper, to: String(made.facts.consignee) }) === null);
ok('a sea waybill has no holder and is never transferred', other('waybill').holder === null && /sea waybill/.test(refuseStep(other('waybill'), { type: 'BL_TRANSFERRED', billId: id, from: '', to: 'X' }) ?? ''));

// ---- arrivals ----
const clocks = boxes([s], () => DEFAULT_TERMS, () => 1, new Map(), NOW, false);
const rows = (l: KernelEvent[], now = NOW) => arrivalBills([s], projectBills(l), clocks, now);
ok('an arrival with no bill says so; it is not called surrendered', rows([])[0]?.state === 'none' && !rows([])[0].arrived);
ok('issued is not surrendered; surrendered is clear', rows(log.slice(0, 1))[0].state === 'held' && rows(log)[0].state === 'surrendered');
ok('more than 14 days out is not listed yet', rows([], NOW - 12 * D).length === 0);
const collected = { ...s, legs: s.legs.map((l, i) => (i === 2 ? { ...l, milestones: l.milestones.map((x, j) => (j === 0 ? { ...x, act: NOW } : x)) } : l)) };
ok('a collected container is not listed', arrivalBills([collected], new Map(), clocks, NOW).length === 0);
ok('the count is defined once', /not surrendered/.test(OTHER_DEFINITIONS.billSurrender.definition));

// ---- the eFTI-style data set ----
const legs = eftiLegs(s);
ok('only the road leg in the EU: not the sea leg, not the Indian road leg', legs.length === 1 && legs[0].seq === 3);
const e = eftiDataSet(s, legs[0], docs, none, (x) => PARTY[x]?.name);
const row = (x: string) => e.rows.find((r) => r.id === x)!;
ok('present elements have a value and a source; missing ones neither', e.present + e.missing.length === e.rows.length && e.rows.every((r) => (r.value == null) === (r.source == null)));
ok('a plan is not an actual time', row('eFTI39').value === null && /not an actual time/.test(row('eFTI39').note ?? '') && row('eFTI188').value === null);
ok('dangerous goods are asked about, not assumed absent', row('eFTI232').value === null && /check/.test(row('eFTI232').note ?? ''));
ok('weights and counts are numbers, with a unit', row('eFTI41').value === s.plan.weightKg && row('eFTI41').unit === 'KGM' && row('eFTI47').value === s.plan.pieces);
const file = JSON.parse(eftiFile(e, NOW, true));
ok('the file says first what it is not, that it is practice, and what is missing', file.notice === NOT_CERTIFIED && /simulated/.test(file.simulated) && file.missing.length === e.missing.length && file.missing.some((x: { id: string }) => x.id === 'eFTI620'));
ok('no money or margin in the file', !/margin|revenue|cost|USD|48,?200/i.test(JSON.stringify(file)));

// ---- labels and registration ----
ok('it is not called a title transfer or a certified platform', /not a legal transfer of title/.test(NOT_TITLE) && /Not a certified eFTI platform/.test(NOT_CERTIFIED));
ok('each standard names its version, sources, date read and what was not verified', Object.values(STANDARDS).every((x) => x.version && /^\d{4}-\d\d-\d\d$/.test(x.checked) && x.sources.every((y) => y.url.startsWith('https://')) && x.unverified.length > 40));
ok('the events are in the security pack', (['BL_ISSUED', 'BL_TRANSFERRED', 'BL_SURRENDERED', 'BL_TO_PAPER'] as const).every((x) => EVENT_FAMILY[x] === 'shipments'));

// ---- the lesson ----
const input = { learner: 'u1', lessonId: 'oa-bill', attempt: 1, now: NOW };
ok('the practice case is deterministic, older than the start and nobody’s action', JSON.stringify(billOfLadingCase(input)) === JSON.stringify(made) && made.events.every((x) => x.recordedAt < NOW && x.source !== 'manual'));
ok('the lesson is refused outside the sandbox', !planLessonStart(E_TRADE_LESSON, 'ocean-air', { ...input, canSimulate: false }).ok);
const passes = (step: string, x: object, actor = 'u1') =>
  stepPasses(E_TRADE_LESSON.steps.find((y) => y.id === step)!, { me: 'u1', facts: made.facts, startedAt: NOW, since: [{ ...x, actor } as unknown as KernelEvent], ui: { route: 'shipments', selected: sid } });
ok('its steps pass on the learner’s own action only', passes('issue', issueEvent(s, clean, base)) && !passes('issue', issueEvent(s, clean, base), 'u2') && passes('transfer', toBank) && !passes('transfer', { ...toBank, billId: 'bl-other' }) && passes('settle', { type: 'DOC_MISMATCH_DECIDED', docId: made.facts.packingId, field: 'pieces' }));
done();
