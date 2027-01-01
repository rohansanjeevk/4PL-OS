// Academy lessons for the features merged since 20 December (#699): the new lessons sit in their tracks, every new
// practice case is deterministic, sandbox-only and sets up what its lesson asks about, and each checked step passes
// only after the learner's own real action.
import { ok, done } from './_ok';
import { planLessonStart, stepPasses, txt, type LessonCtx } from '../../src/kernel/academy';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { NEW_LESSONS, HANSE_INVOICE_ID } from '../../src/kernel/lessons/newfeatures';
import { NEW_CASES, TARIFF_CASE, SAMPLE_TARIFF_LINES } from '../../src/kernel/lessons/newcases';
import { NEW_TERMS } from '../../src/kernel/lessons/newterms';
import { GLOSSARY, uniqueTerms, glossaryErrors, termFor } from '../../src/kernel/glossary';
import { hash } from '../../src/kernel/ids';
import { buildCbamPack, projectCbam, yearPeriod } from '../../src/kernel/cbam';
import { lookupTariff, tariffBook, LEVEL_LABEL } from '../../src/kernel/tariff';
import { hasUnresolvedHs, hsReviewProblem } from '../../src/kernel/docEvidence';
import { project } from '../../src/kernel/projector';
import { projectOrders, rankLeg } from '../../src/kernel/orders';
import { tenderHistory } from '../../src/kernel/metrics';
import { rateSeries } from '../../src/kernel/mlrate';
import { collectPrices } from '../../src/kernel/ownindex';
import { projectRfqs } from '../../src/kernel/rfq';
import type { Doc } from '../../src/kernel/docs';
import type { KernelEvent } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 22, 8, 0);

// ---------- the tracks ----------
ok('every track is sound', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
const all = Object.entries(NEW_LESSONS).flatMap(([trackId, ls]) => ls.map((l) => ({ trackId, l })));
ok('every new lesson has its own id', all.length > 0 && new Set(all.map(({ l }) => l.id)).size === all.length);
for (const [trackId, ls] of Object.entries(NEW_LESSONS)) ok(`${trackId}: the new lessons come after the track's own`, JSON.stringify(TRACKS.find((t) => t.id === trackId)?.lessons.slice(-ls.length).map((l) => l.id)) === JSON.stringify(ls.map((l) => l.id)));
ok('every new lesson says why it matters', all.every(({ l }) => l.why.length > 80));
ok('every question offers its right answer once, among distinct choices', all.every(({ l }) => l.steps.every((s) => !s.ask || (() => { const c = s.ask!.choices({}); return new Set(c).size === c.length && c.filter((x) => x === s.ask!.answer({})).length === 1 && c.length >= 3; })())));
ok('most new lessons check a real action', all.filter(({ l }) => l.steps.some((s) => s.check && !/^open-/.test(s.id))).length >= 11);
const text = JSON.stringify(all, (k, v) => (k === 'check' || k === 'ask' ? undefined : typeof v === 'function' ? txt(v, new Proxy({}, { get: () => 'x' })) : v));
ok('lesson text names no outside company', !/rhenus/i.test(text) && text.length > 5000);
ok('new glossary terms are found by name', NEW_TERMS.every((t) => termFor(t.term)?.term.toLowerCase() === t.term.toLowerCase()));
ok('a term listed twice appears once, as first written (#879)', (() => {
  const twice = uniqueTerms([{ term: 'Shadow mode', plain: 'first' }, { term: 'Lane', plain: 'a route' }, { term: 'shadow mode', aka: ['trial mode'], plain: 'second' }]);
  return twice.length === 2 && twice[0].plain === 'first' && twice[0].aka?.join() === 'trial mode' && termFor('SBTi')?.term === 'Science-based target' && new Set(GLOSSARY.map((t) => t.term.toLowerCase())).size === GLOSSARY.length;
})());
ok('new glossary terms are plain and short', NEW_TERMS.every((t) => t.plain.length < 300 && glossaryErrors(t.plain).length === 0));
ok('the Hanse invoice id is the one TaxMarkets drafts', HANSE_INVOICE_ID === `CI${hash('taxpractice:PRX-DE').slice(0, 9).toUpperCase()}`);

// ---------- practice cases ----------
for (const [name, build] of Object.entries(NEW_CASES)) {
  const s = { learner: 'u1', lessonId: `x-${name}`, attempt: 1, now: NOW };
  const a = build(s);
  ok(`${name}: the same input gives the same case`, JSON.stringify(a) === JSON.stringify(build(s)));
  ok(`${name}: every set-up event is older than the start`, a.events.length > 0 && a.events.every((e) => e.recordedAt < NOW && e.occurredAt < NOW + 1));
  ok(`${name}: nothing is stamped live or written as a person's action`, a.events.every((e) => e.ws === undefined && e.source !== 'manual'));
  ok(`${name}: event ids are unique`, new Set(a.events.map((e) => e.id)).size === a.events.length);
  ok(`${name}: shipments are practice cases`, a.events.filter((e) => e.type === 'SHIPMENT_CREATED').every((e) => { const p = (e as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>).plan; return !p.sim && p.ref.startsWith('LSN-') && p.refs['Practice case'] === 'Academy'; }));
  const other = build({ ...s, learner: 'u2' });
  if (name !== 'sample-tariff') ok(`${name}: another learner gets their own case`, JSON.stringify(other.facts) !== JSON.stringify(a.facts));
}
const lessonOf = (id: string) => all.find((x) => x.l.id === id)!;
const start = (id: string, canSimulate = true) => planLessonStart(lessonOf(id).l, lessonOf(id).trackId, { learner: 'u1', lessonId: id, attempt: 1, now: NOW, canSimulate });
for (const { l } of all.filter((x) => x.l.situation)) ok(`${l.id}: refused outside the sandbox`, !start(l.id, false).ok);
const facts = (id: string) => {
  const r = start(id);
  if (!r.ok) throw new Error(`refused ${id}`);
  return r;
};

// CBAM: the line is in the pack for its importer and year, not complete, and the plant has no answer
{
  const r = facts('money-cbam');
  const st = projectCbam(r.events);
  const pack = buildCbamPack(st, String(r.facts.importer), yearPeriod(Number(r.facts.year)), NOW);
  ok('cbam: one line for the importer, with no answer, so not complete', pack.rows.length === 1 && !pack.complete && pack.rows[0].answer == null && pack.rows[0].line.installationId === r.facts.installationId);
}
// tariff: the case's code falls back to its six-digit heading
{
  const r = facts('money-tariff');
  const t = tariffBook(r.events as never, false).current;
  const hit = t && lookupTariff(t, TARIFF_CASE.code);
  ok('tariff: the sample is in use, marked sample', !!t && t.sample && t.lines.size === SAMPLE_TARIFF_LINES.length);
  ok('tariff: the case code is found at six digits, at 7.5%', hit?.level === 6 && LEVEL_LABEL[6] === TARIFF_CASE.level && hit.line.bcd === 0.075);
}
// exporter: the first invoice's HS list is unread and blocks duty; the second is a valid replacement
{
  const r = facts('oa-exporter');
  const docs = r.events.filter((e) => e.type === 'DOC_ATTACHED').map((e) => (e as unknown as { doc: Doc }).doc);
  ok('exporter: two invoices on the shipment', docs.length === 2 && docs.every((d) => d.kind === 'INVOICE'));
  ok('exporter: the first HS list is unread and blocks estimates', r.facts.unreadOk === 1 && hasUnresolvedHs(docs));
  ok('exporter: the corrected invoice is an acceptable replacement', hsReviewProblem(docs, String(r.facts.docId), String(r.facts.replacementId), 'corrected-document') === null);
  ok('exporter: once reviewed, nothing blocks', !hasUnresolvedHs(docs.map((d) => (d.id === r.facts.docId ? { ...d, hsReview: { replacementId: String(r.facts.replacementId), reason: 'corrected-document' as const } } : d))));
}
// spot: a load in planning, its leg uncovered, with at least two carriers to ask
{
  const r = facts('rd-spot');
  const evs = [...r.events].sort((a, b) => a.recordedAt - b.recordedAt);
  const load = projectOrders(evs, project(evs, NOW), NOW).loads.get(String(r.facts.loadId));
  ok('spot: the load is planned with all four orders', load?.status === 'Planning' && load.orderIds.length === 4 && load.ref === r.facts.loadRef);
  ok('spot: its road leg is not covered', !!load && load.legs.length === 1 && load.legs[0].mode === 'road' && !load.legs[0].tenders.length);
  ok('spot: at least two carriers can be asked', !!load && rankLeg(load, 1, load.weightKg, load.volumeCbm, new Map()).length >= 2);
}
// lane prices: the lane in the case can be forecast, and is the one the lesson asks for
{
  const r = facts('an-ml-bench');
  const s = rateSeries(collectPrices({ rfqs: projectRfqs(r.events).values(), loads: [], invoices: [], shipments: new Map() }), NOW);
  ok('ML bench: the practice lane has enough prices', s.length === 1 && s[0].key === r.facts.rateKey && !s[0].short && s[0].priced === r.facts.weeks);
}
// tender history: the delivered truck's lane is in the last twelve full months
{
  const r = facts('money-tender-history');
  const hist = tenderHistory(project(r.events, NOW).values(), NOW);
  ok('tender history: the lane is found from the completed leg', hist.some((h) => h.key === r.facts.laneKey && h.months.some((m) => m.legs === 1)), JSON.stringify(hist.map((h) => h.key)));
}

// ---------- step checks ----------
let n = 0;
const ev = (o: Record<string, unknown>, actor = 'u1', t = NOW + ++n * 1000) => ({ id: `e${n}`, aggregateId: 'x', shipmentId: 'x', occurredAt: t, recordedAt: t, source: 'manual', actor, ...o }) as unknown as KernelEvent;
const ctxFor = (f: Record<string, string | number>, since: KernelEvent[]): LessonCtx => ({ me: 'u1', facts: f, startedAt: NOW, since, ui: { route: 'tower', selected: null } });
const step = (lessonId: string, stepId: string) => lessonOf(lessonId).l.steps.find((s) => s.id === stepId)!;
function checks(lessonId: string, stepId: string, f: Record<string, string | number>, good: Record<string, unknown>[], bad: Record<string, unknown>[] = []) {
  const s = step(lessonId, stepId);
  ok(`${lessonId}/${stepId}: not before anything is done`, !stepPasses(s, ctxFor(f, [])));
  ok(`${lessonId}/${stepId}: not when a colleague does it`, !stepPasses(s, ctxFor(f, good.map((g) => ev(g, 'u2')))));
  for (const b of bad) ok(`${lessonId}/${stepId}: not on ${JSON.stringify(b).slice(0, 80)}`, !stepPasses(s, ctxFor(f, [ev(b)])));
  ok(`${lessonId}/${stepId}: passes on the real action`, stepPasses(s, ctxFor(f, good.map((g) => ev(g)))));
}
checks('money-findings', 'raise-case', facts('money-findings').facts, [{ type: 'RECOVERY_RAISED', case: { id: 'c', source: { kind: 'finding' } } }], [{ type: 'RECOVERY_RAISED', case: { id: 'c', source: { kind: 'audit' } } }]);
const ffd = facts('money-finance-desk').facts;
checks('money-finance-desk', 'dispute', ffd, [{ type: 'INVOICE_DISPUTED', invoiceId: ffd.invoiceId, lines: [1], amount: 1, note: 'x' }], [{ type: 'INVOICE_DISPUTED', invoiceId: 'other' }]);
checks('money-finance-desk', 'reply', ffd, [{ type: 'INVOICE_REPLY_RECORDED', invoiceId: ffd.invoiceId, replyId: 'r', text: 'x' }], [{ type: 'INVOICE_REPLY_RECORDED', invoiceId: 'other', replyId: 'r', text: 'x' }]);
checks('money-eu-carbon', 'raise-carbon', {}, [{ type: 'RECOVERY_RAISED', case: { id: 'c', type: 'eu-carbon' } }], [{ type: 'RECOVERY_RAISED', case: { id: 'c', type: 'overcharge' } }]);
checks('money-tax-markets', 'approve', {}, [{ type: 'CLIENT_INVOICE_DECIDED', invoiceId: HANSE_INVOICE_ID, decision: 'approved' }], [{ type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'CIOTHER', decision: 'approved' }, { type: 'CLIENT_INVOICE_DECIDED', invoiceId: HANSE_INVOICE_ID, decision: 'void' }]);
const fc = facts('money-cbam').facts;
checks('money-cbam', 'answer', fc, [{ type: 'CBAM_ANSWER_SET', answerId: 'a', answer: { installationId: fc.installationId } }], [{ type: 'CBAM_ANSWER_SET', answerId: 'a', answer: { installationId: 'plant-other' } }, { type: 'CBAM_LINE_SET', lineId: 'l' }]);
const fr = facts('money-carrier-review').facts;
checks('money-carrier-review', 'agree', fr, [{ type: 'CARRIER_ACTION_SET', actionId: 'a', partyId: fr.partyId, text: 'x' }], [{ type: 'CARRIER_ACTION_SET', actionId: 'a', partyId: 'OTHER', text: 'x' }]);
const fh = facts('money-tender-history').facts;
checks('money-tender-history', 'tender', fh, [{ type: 'RFQ_OPENED', rfq: { id: 'r', lanes: [{ key: fh.laneKey }] } }], [{ type: 'RFQ_OPENED', rfq: { id: 'r', lanes: [{ key: 'air|X|Y' }] } }]);
checks('rd-transit', 'window', facts('rd-transit').facts, [{ type: 'NO_ENTRY_SET', window: { id: 'w' } }], [{ type: 'ROAD_TIMING_SET', timing: {} }]);
const fs = facts('rd-spot').facts;
const offered = { type: 'SPOT_OFFERED', offer: { id: 'o1', loadId: fs.loadId } };
checks('rd-spot', 'offer', fs, [offered], [{ type: 'SPOT_OFFERED', offer: { id: 'o2', loadId: 'LOTHER' } }]);
checks('rd-spot', 'bids', fs, [offered, { type: 'SPOT_BID', bid: { id: 'b', offerId: 'o1' } }], [{ type: 'SPOT_BID', bid: { id: 'b', offerId: 'o2' } }]);
const bookProposed = { type: 'AGENT_BOOKING_PROPOSED', proposal: { id: 'abk1', loadId: facts('rd-carrier-desk').facts.loadId } };
checks('rd-carrier-desk', 'look', facts('rd-carrier-desk').facts, [bookProposed], [{ type: 'AGENT_BOOKING_PROPOSED', proposal: { id: 'abk2', loadId: 'LOTHER' } }]);
checks('rd-rehearsal', 'try', facts('rd-rehearsal').facts, [{ type: 'AGENT_BOOKING_PROPOSED', proposal: { id: 'abk1', loadId: facts('rd-rehearsal').facts.loadId } }], [{ type: 'AGENT_BOOKING_PROPOSED', proposal: { id: 'abk2', loadId: 'LOTHER' } }]);
checks('rd-carrier-desk', 'decide', facts('rd-carrier-desk').facts, [bookProposed, { type: 'AGENT_BOOKING_DECIDED', proposalId: 'abk1', decision: 'refused' }], [bookProposed, { type: 'AGENT_BOOKING_DECIDED', proposalId: 'abk2', decision: 'refused' }]);
const fn = facts('rd-counter-offers').facts;
const negOpened = { type: 'AGENT_NEGOTIATION_OPENED', terms: { id: 'n1', loadId: fn.loadId } };
checks('rd-counter-offers', 'limits', fn, [{ type: 'AGENT_NEGOTIATION_LIMITS_SET', floorPct: 10, ceilingPct: 10, rounds: 3 }], [{ type: 'AGENT_NEGOTIATION_LIMITS_SET', floorPct: 10, ceilingPct: 0, rounds: 3 }]);
checks('rd-counter-offers', 'start', fn, [negOpened], [{ type: 'AGENT_NEGOTIATION_OPENED', terms: { id: 'n2', loadId: 'LOTHER' } }]);
checks('rd-counter-offers', 'finish', fn, [negOpened, { type: 'AGENT_NEGOTIATION_REPLIED', negotiationId: 'n1', move: { kind: 'settled' } }], [negOpened, { type: 'AGENT_NEGOTIATION_REPLIED', negotiationId: 'n1', move: { kind: 'counter' } }]);
checks('ct-agents', 'stop', {}, [{ type: 'AGENT_STOPPED', scope: 'finance' }], [{ type: 'AGENT_RESUMED', scope: 'finance' }]);
checks('ct-agents', 'resume', {}, [{ type: 'AGENT_STOPPED', scope: 'finance' }, { type: 'AGENT_RESUMED', scope: 'finance' }], [{ type: 'AGENT_STOPPED', scope: 'finance' }, { type: 'AGENT_RESUMED', scope: 'lead' }]);
const fe = facts('oa-exporter').facts;
checks('oa-exporter', 'review', fe, [{ type: 'DOC_HS_REVIEWED', docId: fe.docId, replacementId: fe.replacementId, reason: 'corrected-document' }], [{ type: 'DOC_HS_REVIEWED', docId: 'Dother', replacementId: fe.replacementId }]);
checks('an-pace', 'scan', {}, [{ type: 'WH_SCAN', site: 'BHW', step: 'pick', at: NOW }], [{ type: 'WH_SETUP_SET' }]);
const fm = facts('an-ml-bench').facts;
const watch = (recipe: object) => ({ type: 'ML_WATCH_KEPT', key: 'k', recipe });
checks('an-ml-bench', 'keep', fm, [watch({ q: 'rate', of: fm.rateKey })], [watch({ q: 'rate', of: 'bid§air|X|Y§kg' }), watch({ q: 'invoice' })]);
checks('ad-connectors', 'sync', {}, [{ type: 'CONNECTOR_SYNCED' }], [{ type: 'CONNECTION_SET' }]);
checks('ad-feed-health', 'match', {}, [{ type: 'DATA_SOURCE_SET', confirmed: true }], [{ type: 'DATA_SOURCE_SET' }, { type: 'FEED_ISSUE_SET' }]);
const off = { type: 'CLIENT_AI_SET', clientId: 'KES', ai: false };
checks('ad-security', 'off', {}, [off], [{ type: 'CLIENT_AI_SET', clientId: 'NWA', ai: false }, { type: 'CLIENT_AI_SET', clientId: 'KES', ai: true }]);
checks('ad-security', 'on', {}, [off, { type: 'CLIENT_AI_SET', clientId: 'KES', ai: true }], [{ type: 'CLIENT_AI_SET', clientId: 'KES', ai: true }]);
ok('ad-security/on: switching on before off does not count', !stepPasses(step('ad-security', 'on'), ctxFor({}, [ev({ type: 'CLIENT_AI_SET', clientId: 'KES', ai: true }), ev(off)])));

done();
