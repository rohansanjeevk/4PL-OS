// Academy lessons, part B (#543): the money, clients and carriers, analytics and planning, and admin tracks are
// sound; every practice case is deterministic and sandbox-only and sets up what its lesson asks about; each checked
// step passes only after the learner's own real action; and published playbooks become the "From your team" track.
import { ok, done } from './_ok';
import { planLessonStart, stepPasses, SITUATIONS, txt, type Lesson, type LessonCtx, type Track } from '../../src/kernel/academy';
import { lessonErrors } from '../../src/kernel/academycheck';
import { TRACKS } from '../../src/kernel/lessons';
import { MONEY } from '../../src/kernel/lessons/money';
import { CLIENTS_CARRIERS } from '../../src/kernel/lessons/clients';
import { ANALYTICS_PLANNING } from '../../src/kernel/lessons/analytics';
import { ADMIN } from '../../src/kernel/lessons/admin';
import { BUSINESS_CASES } from '../../src/kernel/lessons/businesscases';
import { teamTrack, withTeamTrack } from '../../src/kernel/lessons/fromteam';
import { project } from '../../src/kernel/projector';
import { matchInvoices, projectAudit } from '../../src/kernel/audit';
import { projectPay } from '../../src/kernel/payables';
import { pendingClocks, projectClaims } from '../../src/kernel/claims';
import { projectRequests, requestErrors } from '../../src/kernel/portalquote';
import type { KernelEvent } from '../../src/kernel/types';

const NOW = Date.UTC(2026, 11, 19, 8, 0);
const H = 3600_000;
const PART_B: Track[] = [MONEY, CLIENTS_CARRIERS, ANALYTICS_PLANNING, ADMIN];

// ---------- the tracks ----------
ok('every track is sound', lessonErrors(TRACKS).length === 0, lessonErrors(TRACKS).join('; '));
ok('the four part B tracks are listed', PART_B.every((t) => TRACKS.some((x) => x.id === t.id))); // by id: withNewLessons (#699) adds lessons to copies
// Admin and analytics-planning grow by two lessons per module under the owner's rule (22 Dec), so their caps are higher than the other tracks'.
ok('each part B track has 4 to 8 lessons (admin and analytics-planning to 16 as modules add theirs)', PART_B.every((t) => t.lessons.length >= 4 && t.lessons.length <= (t.id === 'admin' || t.id === 'analytics-planning' ? 16 : 8)), PART_B.map((t) => `${t.id} ${t.lessons.length}`).join(', '));
const lessons = PART_B.flatMap((t) => t.lessons.map((l) => ({ t, l })));
ok('every lesson says why it matters before any step', lessons.every(({ l }) => l.why.length > 80));
ok('every question offers its right answer once, among distinct choices', lessons.every(({ l }) => l.steps.every((s) => !s.ask || (() => { const c = s.ask!.choices({}); return new Set(c).size === c.length && c.filter((x) => x === s.ask!.answer({})).length === 1 && c.length >= 3; })())));
ok('most steps are checked on real actions or screens, not questions', lessons.filter(({ l }) => l.steps.some((s) => s.check && !/^open-/.test(s.id))).length >= 10);
ok('every practice case named is one of ours or a shared one', lessons.every(({ l }) => !l.situation || !!SITUATIONS[l.situation]));
const text = JSON.stringify(PART_B, (k, v) => (k === 'check' || k === 'ask' ? undefined : typeof v === 'function' ? txt(v, new Proxy({}, { get: () => 'x' })) : v));
ok('lesson text names no outside company', !/rhenus/i.test(text) && text.length > 5000);

// ---------- practice cases: deterministic, dated before the start, sandbox only ----------
for (const [name, build] of Object.entries(BUSINESS_CASES)) {
  const s = { learner: 'u1', lessonId: `x-${name}`, attempt: 1, now: NOW };
  const a = build(s);
  const b = build(s);
  ok(`${name}: the same input gives the same case`, JSON.stringify(a) === JSON.stringify(b));
  ok(`${name}: every set-up event is older than the start`, a.events.every((e) => e.recordedAt < NOW && e.occurredAt < NOW + 1));
  ok(`${name}: nothing is stamped live`, a.events.every((e) => e.ws === undefined));
  ok(`${name}: shipments it makes are practice cases, not run by the simulator`, a.events.filter((e) => e.type === 'SHIPMENT_CREATED').every((e) => { const p = (e as Extract<KernelEvent, { type: 'SHIPMENT_CREATED' }>).plan; return !p.sim && p.ref.startsWith('LSN-') && p.refs['Practice case'] === 'Academy'; }));
  const other = build({ ...s, learner: 'u2' });
  if (a.facts.ref) ok(`${name}: another learner gets their own reference`, other.facts.ref !== a.facts.ref);
}
const lessonOf = (id: string) => lessons.find((x) => x.l.id === id)!;
const start = (id: string, learner = 'u1', attempt = 1, canSimulate = true) => {
  const { t, l } = lessonOf(id);
  return planLessonStart(l, t.id, { learner, lessonId: id, attempt, now: NOW, canSimulate });
};
ok('a lesson with a practice case is refused outside the sandbox', !start('money-audit', 'u1', 1, false).ok);
const facts = (id: string) => {
  const r = start(id);
  if (!r.ok) throw new Error(`refused ${id}`);
  return r;
};
const sorted = (evs: KernelEvent[]) => [...evs].sort((a, b) => a.recordedAt - b.recordedAt);

// the overbilled invoice: only the freight line is over, and the invoice waits for review
{
  const r = facts('money-audit');
  const evs = sorted(r.events.slice(1));
  const ships = project(evs, NOW);
  const inv = matchInvoices(projectAudit(evs, ships, new Map())).invoices[0];
  ok('overbilled invoice: in review, freight over, nothing else flagged', inv?.status === 'Review' && inv.matches.filter((x) => x.status === 'over').map((x) => x.code).join() === 'BASE', JSON.stringify(inv?.matches.map((x) => `${x.code}:${x.status}`)));
  ok('overbilled invoice: the shipment is delivered', [...ships.values()][0]?.status === 'Delivered');
}
// the payable from a carrier with no PAN is due and takes 20%
{
  const r = facts('money-tds');
  const evs = sorted(r.events.slice(1));
  const ships = project(evs, NOW);
  const st = projectPay(evs, matchInvoices(projectAudit(evs, ships, new Map())).invoices, [], NOW);
  const p = st.payables.find((x) => x.invoiceId === r.facts.invoiceId);
  ok('no-PAN payable: approved, due within a week and at the no-PAN rate', !!p && p.dueAt < NOW + 7 * 24 * H && p.tdsPct === 20 && p.tdsBasis === 'no PAN', JSON.stringify(p));
}
// the claim: simulated contract follow-up reminder due in about a day
{
  const r = facts('cc-claims');
  const evs = sorted(r.events.slice(1));
  const ships = project(evs, NOW);
  const c = [...projectClaims(evs, ships).values()].find((x) => x.id === r.facts.claimId);
  const clock = c ? pendingClocks(c, NOW)[0] : undefined;
  ok('claim: open, notice clock first, 12 to 36 hours left', c?.status === 'Open' && c.noticeDays === 7 && c.limits.indianRoad === true && clock?.which === 'notice' && clock.leftH > 12 && clock.leftH < 36, JSON.stringify(clock));
}
// the portal request: a valid request, new and waiting for a price
{
  const r = facts('cc-portal');
  const ask = r.events.find((e) => e.type === 'QUOTE_REQUESTED') as unknown as { request: Parameters<typeof requestErrors>[0] };
  ok('portal request: passes the portal’s own checks', requestErrors(ask.request, NOW).length === 0, requestErrors(ask.request, NOW).join('; '));
  ok('portal request: shows as new', projectRequests(r.events, new Map(), NOW).some((x) => x.request.id === r.facts.requestId && x.status === 'new'));
}

// ---------- step checks ----------
let n = 0;
const ev = (o: Record<string, unknown>, actor = 'u1', t = NOW + ++n * 1000) => ({ id: `e${n}`, aggregateId: 'x', shipmentId: 'x', occurredAt: t, recordedAt: t, source: 'manual', actor, ...o }) as unknown as KernelEvent;
const ctxFor = (f: Record<string, string | number>, since: KernelEvent[], route = 'tower'): LessonCtx => ({ me: 'u1', facts: f, startedAt: NOW, since, ui: { route, selected: null } });
const step = (lessonId: string, stepId: string) => lessonOf(lessonId).l.steps.find((s) => s.id === stepId)!;
/** passes on `good`, not on nothing, and not when someone else did the same */
function checks(lessonId: string, stepId: string, f: Record<string, string | number>, good: Record<string, unknown>[], bad: Record<string, unknown>[] = []) {
  const s = step(lessonId, stepId);
  const mine = good.map((g) => ev(g));
  ok(`${lessonId}/${stepId}: not before anything is done`, !stepPasses(s, ctxFor(f, [])));
  ok(`${lessonId}/${stepId}: not when a colleague does it`, !stepPasses(s, ctxFor(f, good.map((g) => ev(g, 'u2')))));
  for (const b of bad) ok(`${lessonId}/${stepId}: not on ${JSON.stringify(b).slice(0, 80)}`, !stepPasses(s, ctxFor(f, [ev(b)])));
  ok(`${lessonId}/${stepId}: passes on the real action`, stepPasses(s, ctxFor(f, mine)));
}
const fa = facts('money-audit').facts;
checks('money-audit', 'dispute', fa, [{ type: 'INVOICE_DISPUTED', invoiceId: fa.invoiceId, lines: [1], amount: 1, note: 'x' }], [{ type: 'INVOICE_DISPUTED', invoiceId: 'other' }, { type: 'INVOICE_APPROVED', invoiceId: fa.invoiceId }]);
const ft = facts('money-tds').facts;
checks('money-tds', 'pan', ft, [{ type: 'CARRIER_TAX_SET', partyId: ft.partyId, entity: 'other', panHeld: true }], [{ type: 'CARRIER_TAX_SET', partyId: ft.partyId, entity: 'other', panHeld: false }, { type: 'CARRIER_TAX_SET', partyId: 'XXX', panHeld: true }]);
const pan = { type: 'CARRIER_TAX_SET', partyId: ft.partyId, entity: 'other', panHeld: true };
const run = { type: 'PAYRUN_DRAFTED', run: { id: 'pr', items: [{ invoiceId: ft.invoiceId, amountInr: 1 }] } };
checks('money-tds', 'run', ft, [pan, run], [run]);
ok('money-tds/run: a run drafted before the PAN was recorded does not count', !stepPasses(step('money-tds', 'run'), ctxFor(ft, [ev(run), ev(pan)])));
const fb = facts('money-billing').facts;
const drafted = { type: 'CLIENT_INVOICE_DRAFTED', invoice: { id: 'CI1', clientId: 'KES' } };
checks('money-billing', 'draft', fb, [drafted], [{ type: 'CLIENT_INVOICE_DRAFTED', invoice: { id: 'CI2', clientId: 'NWA' } }]);
checks('money-billing', 'approve', fb, [drafted, { type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'CI1', decision: 'approved' }], [{ type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'CI9', decision: 'approved' }]);
ok('money-billing/approve: voiding does not count', !stepPasses(step('money-billing', 'approve'), ctxFor(fb, [ev(drafted), ev({ type: 'CLIENT_INVOICE_DECIDED', invoiceId: 'CI1', decision: 'void' })])));
checks('money-acct', 'export', facts('money-acct').facts, [{ type: 'ACCT_EXPORTED', file: {} }]);
const fp = facts('cc-portal').facts;
const qd = { type: 'QUOTE_DRAFTED', quote: { id: 'q1', requestId: fp.requestId } };
checks('cc-portal', 'price', fp, [qd], [{ type: 'QUOTE_DRAFTED', quote: { id: 'q2' } }]);
checks('cc-portal', 'approve', fp, [qd, { type: 'QUOTE_SENT', quoteId: 'q1', version: 1 }], [{ type: 'QUOTE_SENT', quoteId: 'q2', version: 1 }]);
const fc = facts('cc-claims').facts;
checks('cc-claims', 'notice', fc, [{ type: 'CLAIM_NOTICE_SENT', claimId: fc.claimId }], [{ type: 'CLAIM_NOTICE_SENT', claimId: 'CLOTHER' }]);
checks('cc-claims', 'file', fc, [{ type: 'CLAIM_FILED', claimId: fc.claimId }], [{ type: 'CLAIM_NOTICE_SENT', claimId: fc.claimId }]);
checks('an-warehouse', 'layout', {}, [{ type: 'WH_SETUP_SET', setup: {} }]);
checks('an-demand', 'history', {}, [{ type: 'DEMAND_HISTORY_IMPORTED', rows: [] }]);
checks('an-demand', 'change', {}, [{ type: 'DEMAND_OVERRIDE_SET', qty: 10 }], [{ type: 'DEMAND_OVERRIDE_SET', qty: null }]);
checks('an-demand', 'proposal', {}, [{ type: 'DEMAND_CLIENT_PROPOSAL_DECIDED', decision: 'accepted' }], [{ type: 'DEMAND_CLIENT_PROPOSAL_DECIDED', decision: 'declined' }]);
checks('an-demand', 'final', {}, [{ type: 'DEMAND_PLAN_FINALISED', lines: [] }]);
checks('an-supply', 'sources', {}, [{ type: 'SUPPLY_SOURCE_SET', supplySource: {} }], [{ type: 'SUPPLY_SOURCE_SET', supplySource: {}, removed: true }]);
checks('an-supply', 'option', {}, [{ type: 'SUPPLY_OPTION_CHOSEN', kind: 'spot' }], [{ type: 'SUPPLY_OPTION_CHOSEN', kind: null }]);
checks('an-supply', 'reply', {}, [{ type: 'SUPPLY_COMMITMENT_SET', reply: 'confirmed' }]);
const fpl = facts('ad-places').facts;
checks('ad-places', 'add', fpl, [{ type: 'REF_LOCATION_SET', location: { id: 'CHAKAN', name: 'Chakan warehouse', kind: 'dc' } }], [{ type: 'REF_LOCATION_SET', location: { id: 'CHAKAN', name: 'Chakan warehouse', kind: 'port' } }, { type: 'REF_LOCATION_SET', location: { id: 'PUNE', name: 'Pune', kind: 'dc' } }]);
const fi = facts('ad-products').facts;
checks('ad-products', 'add', fi, [{ type: 'PRODUCT_SET', product: { sku: fi.sku, grossKg: 68, l: 0.65, w: 0.6, h: 0.9 } }], [{ type: 'PRODUCT_SET', product: { sku: fi.sku } }, { type: 'PRODUCT_SET', product: { sku: 'OTHER', grossKg: 68, l: 1, w: 1, h: 1 } }]);
const up = { type: 'OPS_LIMITS_SET', level: 2, perActionInr: 5000, perIncidentInr: 50000 };
checks('ad-limits', 'raise', {}, [up], [{ type: 'OPS_LIMITS_SET', level: 2, perActionInr: 0, perIncidentInr: 0 }, { type: 'OPS_LIMITS_SET', level: 1, perActionInr: 5000 }]);
checks('ad-limits', 'back', {}, [up, { type: 'OPS_LIMITS_SET', level: 1, perActionInr: 5000, perIncidentInr: 50000 }], [up]);
const sla = { type: 'SLA_SET', scope: 'mode', key: 'road', values: { etaDriftH: 6 } };
checks('ad-settings', 'change', {}, [sla], [{ type: 'SLA_SET', scope: 'mode', key: 'air', values: { etaDriftH: 6 } }, { type: 'SLA_SET', scope: 'mode', key: 'road', values: null }]);
checks('ad-settings', 'reset', {}, [sla, { type: 'SLA_SET', scope: 'mode', key: 'road', values: null }], [sla]);
const shareOn = { type: 'DATA_SHARING_SET', uses: { benchmarks: false, marketplace: false, models: false, lessons: true }, termsVersion: '1.0' };
const shareOff = { type: 'DATA_SHARING_SET', uses: { benchmarks: false, marketplace: false, models: false, lessons: false }, termsVersion: '1.0' };
checks('ad-sharing', 'on', {}, [shareOn], [shareOff]);
checks('ad-sharing', 'off', {}, [shareOn, shareOff], [shareOff]);
const open = step('money-cards', 'open-audit');
ok('opening a screen passes only on that screen', !stepPasses(open, ctxFor({}, [], 'clients')) && stepPasses(open, ctxFor({}, [], 'audit')));
ok('a question passes only on its right answer', !stepPasses(step('money-tds', 'rate'), ctxFor(ft, []), '2%') && stepPasses(step('money-tds', 'rate'), ctxFor(ft, []), '20%'));
ok('step text fills in the case', txt(step('money-audit', 'which-line').do, fa).includes(String(fa.invoiceNo)));

// ---------- "From your team" ----------
const pub = (draftId: string, topic: string, steps: string[], at: number, asLesson = true) => ({ id: `p${draftId}`, aggregateId: '_knowhow', shipmentId: '_knowhow', occurredAt: at, recordedAt: at, source: 'manual', actor: 'admin1', type: 'PLAYBOOK_DRAFT_PUBLISHED', draftId, kind: 'exception', topic, title: `How we handle ${topic}`, steps, credit: { mode: 'named', people: ['u7', 'u8'] }, reviewer: 'admin1', wording: 'rules', evidence: { cases: 6, good: 5, experts: 2, medianH: 3, rangeH: [2, 5], simulated: true }, asLesson, scope: 'team' });
ok('no published playbook, no team track', teamTrack([]) === null && withTeamTrack(TRACKS, []).length === TRACKS.length);
const logs = [pub('d1', 'ETA_DRIFT', ['Call the carrier for a new time', 'Tell the client the new time', 'Resolve with the reason'], NOW), pub('d2', 'CLAIM', ['Photograph the damage'], NOW + 1), pub('d3', 'POD_MISSING', ['Ask the driver'], NOW + 2, false), { id: 'o', aggregateId: 'x', shipmentId: '_knowhow', occurredAt: NOW, recordedAt: NOW, source: 'manual', actor: 'u8', type: 'KNOWHOW_OPT_OUT', optOut: true }];
const team = teamTrack(logs, (id) => ({ u7: 'Asha', u8: 'Ravi' })[id] ?? id)!;
ok('published playbooks become lessons, not the ones kept off the Academy', team.lessons.length === 2 && !team.lessons.some((l) => l.id.includes('d3')));
ok('the team track is sound with the others', lessonErrors(withTeamTrack(TRACKS, logs)).length === 0, lessonErrors(withTeamTrack(TRACKS, logs)).join('; '));
const drift = team.lessons.find((l) => l.id === 'lesson:d1') as Lesson;
const q = drift.steps[0];
ok('its question asks for the first step, among the playbook’s own', q.ask!.answer({}) === 'Call the carrier for a new time' && q.ask!.choices({}).includes('Tell the client the new time') && stepPasses(q, ctxFor({}, []), 'Call the carrier for a new time') && !stepPasses(q, ctxFor({}, []), 'Tell the client the new time'));
ok('a one-step playbook still has three choices', (team.lessons.find((l) => l.id === 'lesson:d2')!.steps[0].ask!.choices({}).length ?? 0) >= 3);
ok('credit honours an opt-out', drift.why.includes('Asha') && !drift.why.includes('Ravi'));
ok('a practice history says it is simulated', /simulated/.test(txt(drift.wrap, {})));
done();
