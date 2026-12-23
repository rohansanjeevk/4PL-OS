// The Processes hub (#728): the process list is sound (every live process has stages, a framework and a track of
// existing lessons; planned ones are coming with their issue and no status), live status is counted from the
// projections, and a certificate counts only after every lesson of the track was completed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { certify, orderProcesses, processById, processErrors, projectCertificates, trackProgress, PROCESSES, PROCESS_CERT_EVENT_FAMILY } from '../../src/kernel/processes';
import { processStatus, FIGURES, type ProcessFacts } from '../../src/kernel/processstatus';
import { bridge, practiceWeek, projectSoe } from '../../src/kernel/soe';
import { practiceClientLife } from '../../src/kernel/clientlife';
import { practiceContract } from '../../src/kernel/contractlife';
import { practiceRisk, projectRisk, registerFlags } from '../../src/kernel/risk';
import { MACC_LEVER_IDS, TEAM_SCOPE } from '../../src/kernel/decarbon';
import { DEFAULT_SERVICE_LEVELS, policyFromTarget, practiceInputs, targets } from '../../src/kernel/stockpolicy';
import { findLesson, projectLessons } from '../../src/kernel/academy';
import { TRACKS } from '../../src/kernel/lessons';
import { termFor } from '../../src/kernel/glossary';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import { APP_TABS, PATHS, type AppId } from '../../src/kernel/paths';
import type { ExceptionState, KernelEvent } from '../../src/kernel/types';
import type { OrderState, LoadState } from '../../src/kernel/orders';
import type { InvoiceState } from '../../src/kernel/audit';
import type { PlanState } from '../../src/kernel/ops';

const NOW = Date.UTC(2026, 11, 22, 8, 0);
const H = 3600_000;
const shell = readFileSync(join(__dirname, '../../src/ui/Shell.tsx'), 'utf8');
const routes = [...(/const ROUTES: Route\[\] = \[([^\]]+)\]/.exec(shell)?.[1] ?? '').matchAll(/"(\w+)"/g)].map((m) => m[1]);

// ---------- the list ----------
const errs = processErrors(PROCESSES, (id) => !!findLesson(TRACKS, id), (t) => !!termFor(t), routes);
ok('the process list is sound', errs.length === 0, errs.join('; '));
ok('the hub is a screen', routes.includes('processes'));
const live = PROCESSES.filter((p) => p.status === 'live').map((p) => p.id);
for (const id of ['control-tower', 'freight-audit', 'order-to-delivery', 'procure-to-pay', 'order-to-cash', 'ibp', 'replan', 'cost-to-serve']) ok(`${id} is live`, live.includes(id));
// #796: the modules merged since the hub are live, with real stages, a track and figures
const MERGED: [number, string][] = [[719, 'soe'], [720, 'client-lifecycle'], [722, 'contracts'], [723, 'risk'], [724, 'quality'], [725, 'spend'], [726, 'decarbonisation'], [727, 'master-data']];
for (const [n, id] of MERGED) {
  const p = processById(id)!;
  ok(`#${n} is live on the hub`, p?.status === 'live' && p.issue === n);
  ok(`#${n}: no stage says coming`, p.stages.every((s) => !s.coming));
  ok(`#${n}: every stage opens a tab of its screen`, p.stages.every((s) => !!s.tab && !!APP_TABS[s.route as AppId]?.includes(s.tab)), p.stages.map((s) => `${s.route}/${s.tab}`).join());
  ok(`#${n}: every stage says what happens in it`, p.stages.every((s) => s.what.trim().length > 10));
  ok(`#${n}: has a track of existing lessons`, !!p.track?.lessons.length && p.track.lessons.every((l) => !!findLesson(TRACKS, l)));
  ok(`#${n}: its tab is in front on some path`, p.stages.every((s) => PATHS.some((q) => q.apps.includes(s.route as AppId) && (!q.tabs[s.route as AppId] || q.tabs[s.route as AppId]!.includes(s.tab!)))));
}
ok('no process is still coming', PROCESSES.every((p) => p.status === 'live'));
ok('every stage with a tab names a real tab', PROCESSES.every((p) => p.stages.every((s) => !s.tab || !!APP_TABS[s.route as AppId]?.includes(s.tab))));
ok('IBP is live at every stage, sign-off and the plan in money included', (() => {
  const ibp = processById('ibp')!;
  const inv = ibp.stages.find((s) => s.id === 'inventory')!;
  return ibp.issue === 711 && ibp.stages.every((s) => !s.coming) && ibp.stages.length === 9 && ibp.stages.find((s) => s.id === 'horizon')?.tab === 'horizon' && !inv.coming && inv.tab === 'stockpolicy' && ibp.stages.find((s) => s.id === 'signoff')?.tab === 'ibp' && ibp.stages.find((s) => s.id === 'money')?.tab === 'money';
})());
ok('the IBP track teaches stock targets', ['an-stock-targets', 'an-stock-tiers'].every((l) => processById('ibp')!.track!.lessons.includes(l)));
ok('every live process has figures', live.every((id) => !!FIGURES[id]));
ok('processErrors catches an unknown lesson', processErrors([{ ...PROCESSES[0], track: { lessons: ['no-such'], certificate: 'x' } }], (id) => !!findLesson(TRACKS, id), () => true, routes).some((e) => e.includes('no-such')));
const planned = { ...PROCESSES.find((p) => p.id === 'soe')!, status: 'coming' as const, track: undefined, stages: PROCESSES.find((p) => p.id === 'soe')!.stages.map((s) => ({ ...s, coming: 719 })) };
ok('a planned process is sound', processErrors([planned], () => true, () => true, routes).length === 0, processErrors([planned], () => true, () => true, routes).join());
ok('processErrors catches a coming process without its issue', processErrors([{ ...planned, issue: undefined }], () => true, () => true, routes).length > 0);
ok('processErrors catches a stage on a screen that does not exist', processErrors([{ ...PROCESSES[0], stages: [{ ...PROCESSES[0].stages[0], route: 'nowhere' }] }], () => true, () => true, routes).some((e) => e.includes('nowhere')));
ok('finance sees its processes first, live before coming', (() => {
  const o = orderProcesses([...PROCESSES, planned], 'finance');
  const firstComing = o.findIndex((p) => p.status === 'coming');
  return o[0].roles.includes('finance') && o.slice(firstComing).every((p) => p.status === 'coming');
})());
ok('no role keeps the written order of the live processes', orderProcesses(PROCESSES, undefined).filter((p) => p.status === 'live').map((p) => p.id).join() === live.join());
ok('nothing names the old company', !/rhenus/i.test(JSON.stringify(PROCESSES)));

// ---------- live status ----------
const exc = (id: string, state: ExceptionState['state'], ackDueAt: number, resolveDueAt: number) => ({ id, shipmentId: 'S1', rule: 'ETA_DRIFT', title: '', detail: '', severity: 'high', legSeq: 0, openedAt: NOW - 5 * H, ackDueAt, resolveDueAt, state, comments: [] }) as unknown as ExceptionState;
const empty: ProcessFacts = { now: NOW, events: [], shipments: [], exceptions: [], orders: [], loads: [], invoices: [], clientInvoices: [], plans: [], claims: [], rateCards: 0 };
const tower = processById('control-tower')!;
const st0 = processStatus(tower, empty);
ok('an empty workspace: not started, nothing overdue', st0.health === 'not started' && st0.overdue === 0 && st0.waiting === 0);
const facts: ProcessFacts = {
  ...empty,
  exceptions: [exc('a', 'open', NOW - H, NOW + H), exc('b', 'open', NOW + H, NOW + 9 * H), exc('c', 'acknowledged', NOW - 3 * H, NOW - H), exc('d', 'resolved', 0, 0)],
  plans: [{ id: 'p1' } as unknown as PlanState, { id: 'p2', decided: { at: NOW, by: 'u', approved: [], auto: false } } as unknown as PlanState],
};
const st = processStatus(tower, facts);
const stage = (id: string) => st.stages.find((s) => s.id === id)!;
ok('detect counts the open exceptions, one past its acknowledge clock', stage('detect').count === 2 && stage('detect').overdue === 1);
ok('act counts acknowledged ones past their resolve clock', stage('act').count === 1 && stage('act').overdue === 1);
ok('an undecided ops plan waits on a person', stage('plan').waiting === 1);
ok('the card needs a person and points at the first overdue stage', st.health === 'attention' && st.current === 'detect' && st.overdue === 2, JSON.stringify({ h: st.health, c: st.current, o: st.overdue }));
ok('the line says what is overdue and waiting', /2 overdue/.test(st.line) && /decisions? waiting/.test(st.line), st.line);
const calm = processStatus(tower, { ...empty, exceptions: [exc('c', 'acknowledged', NOW + H, NOW + 5 * H)] });
ok('acknowledged work within its clock is in hand', calm.health === 'in hand' && calm.current === 'act');

const otd = processStatus(processById('order-to-delivery')!, {
  ...empty,
  orders: [{ id: 'o1', status: 'Open', readyAt: NOW - 3 * 24 * H } as unknown as OrderState, { id: 'o2', status: 'Open', readyAt: NOW + H } as unknown as OrderState],
  loads: [{ id: 'l1', status: 'Covered', legs: [] } as unknown as LoadState],
});
ok('order to delivery: an order ready days ago is overdue, a covered load waits to be booked', otd.stages.find((s) => s.id === 'order')!.overdue === 1 && otd.stages.find((s) => s.id === 'book')!.waiting === 1);
const audit = processStatus(processById('freight-audit')!, { ...empty, invoices: [{ id: 'i1', status: 'Review' } as unknown as InvoiceState, { id: 'i2', status: 'Disputed' } as unknown as InvoiceState] });
ok('freight audit: an invoice in review waits, a disputed one is counted', audit.stages[0].waiting === 1 && audit.stages[1].count === 1);

// IBP as a cycle, from the demand events
const dev = (type: string, body: Record<string, unknown>, t: number) => ({ id: `${type}${t}`, aggregateId: '_demand:x', shipmentId: '_demand', occurredAt: t, recordedAt: t, source: 'manual', actor: 'u1', type, ...body }) as unknown as KernelEvent;
const ibp = processById('ibp')!;
const history = dev('DEMAND_HISTORY_IMPORTED', { batchId: 'b', rows: [{ sku: 'A', customer: 'C', site: 'S', date: '2026-11-02', qty: 5 }], via: 'sheet', simulated: true }, NOW - 3 * H);
const run = dev('DEMAND_FORECAST_RUN', { runId: 'r1', cycle: '2026-12', grain: 'month', asOf: '2026-12', part: 0, parts: 1, series: [{ key: 'A|C|S', method: 'average', form: 'x', scores: {}, ahead: [['2027-01', 5, 3, 7]] }], tooShort: [], simulated: true }, NOW - 2 * H);
const i1 = processStatus(ibp, { ...empty, events: [history] });
ok('IBP with only history stands at the forecast', i1.current === 'forecast' && i1.stages[0].done === true, String(i1.current));
const i2 = processStatus(ibp, { ...empty, events: [history, run] });
ok('IBP with a forecast and no final stands at consensus, the final waiting', i2.current === 'consensus' && i2.waiting === 1, String(i2.current));
const fin = dev('DEMAND_PLAN_FINALISED', { cycle: '2026-12', grain: 'month', runId: 'r1', asOf: '2026-12', part: 0, parts: 1, lines: [{ key: 'A|C|S', period: '2027-01', stat: 5, lo: 3, hi: 7, final: 5 }] }, NOW - H);
const i3 = processStatus(ibp, { ...empty, events: [history, run, fin] });
ok('IBP with the demand plan final stands at supply', i3.current === 'supply' && i3.health === 'in hand' && /Supply plan/.test(i3.line), i3.line);
const sup = dev('SUPPLY_COMMITMENT_SET', { cycle: '2026-12', grain: 'month', sku: 'A', site: 'S', supplier: 'P', period: '2027-01', asked: 5, reply: 'confirmed', qty: 5, via: 'email', note: '' }, NOW - H / 2);
const i4 = processStatus(ibp, { ...empty, events: [history, run, fin, sup] });
ok('IBP with a supplier reply this cycle stands at stock targets', i4.current === 'inventory' && !i4.cycleDone, String(i4.current));
const [practice] = targets(practiceInputs(), DEFAULT_SERVICE_LEVELS);
const policy = { ...policyFromTarget(practice, 'pol1'), simulated: true };
const proposed = dev('STOCK_POLICY_PROPOSED', { policy }, NOW - H / 3);
const i5 = processStatus(ibp, { ...empty, events: [history, run, fin, sup, proposed] });
const inv5 = i5.stages.find((s) => s.id === 'inventory')!;
ok('a stock policy proposed and not decided waits on an admin', inv5.waiting === 1 && inv5.count === 0 && !inv5.done && /simulated/.test(inv5.unit ?? ''), JSON.stringify(inv5));
const adopted = dev('STOCK_POLICY_DECIDED', { policyId: 'pol1', decision: 'adopted', note: 'Agreed at the review' }, NOW - H / 4);
const i6 = processStatus(ibp, { ...empty, events: [history, run, fin, sup, proposed, adopted] });
ok('IBP with a target adopted stands at sign-off', i6.current === 'signoff' && !i6.cycleDone && i6.stages.find((s) => s.id === 'inventory')!.count === 1, i6.line);
const bud = dev('FREIGHT_BUDGET_SET', { lines: [{ month: '2027-01', scope: 'client', key: 'KES', inr: 1000, shipments: 2 }], label: 'x' }, NOW - H / 5);
const i7 = processStatus(ibp, { ...empty, events: [history, run, fin, sup, proposed, adopted, bud] });
ok('the plan in money counts plan months with a freight budget; sign-off counts signed cycles', i7.stages.find((s) => s.id === 'money')?.count === 1 && i7.stages.find((s) => s.id === 'money')?.done === true && i7.stages.find((s) => s.id === 'signoff')?.count === 0, JSON.stringify(i7.stages.slice(-2)));
const lq = [{ quarter: '2027 Q1', net: { lo: 1, mid: 2, hi: 3 }, baseline: { lo: 1, mid: 2, hi: 3 }, added: { lo: 0, mid: 0, hi: 0 }, lost: { lo: 0, mid: 0, hi: 0 }, gaps: {}, investInr: { lo: 0, mid: 0, hi: 0 } }];
const ver = dev('LONG_PLAN_VERSION_SAVED', { version: { versionId: 'v1', label: 'Plan 2027', startMonth: '2027-01', months: 36, scenario: 'base', approver: 'u1', quarters: lq, assumptions: [], simulated: true } }, NOW - H / 6);
const i8 = processStatus(ibp, { ...empty, events: [history, run, fin, sup, proposed, adopted, ver] });
const hz8 = i8.stages.find((s) => s.id === 'horizon')!;
ok('IBP: a long-horizon version waits on its approver, simulated said', hz8.waiting === 1 && !hz8.done && /simulated/.test(hz8.unit ?? ''), JSON.stringify(hz8));
const i9 = processStatus(ibp, { ...empty, events: [history, run, fin, sup, proposed, adopted, ver, dev('LONG_PLAN_SIGNED_OFF', { versionId: 'v1' }, NOW - H / 7)] });
ok('IBP: a signed long-horizon version marks the stage done', i9.stages.find((s) => s.id === 'horizon')!.done === true && i9.stages.find((s) => s.id === 'horizon')!.waiting === 0);
ok('IBP coming stages carry no figures', i3.stages.filter((s) => s.coming).every((s) => s.count == null && !s.done && s.overdue === 0));
ok('simulated sales history says so', /simulated/.test(i3.stages[0].unit ?? ''));
const soe = processStatus(planned, facts);
ok('a coming process claims no status', soe.health === 'coming' && soe.stages.every((s) => s.count == null && s.coming === 719) && /#719/.test(soe.line));

// ---------- #796: live counts for the modules merged since the hub, from their own projections ----------
const stageOf = (id: string, f: ProcessFacts) => {
  const st0 = processStatus(processById(id)!, f);
  return { st: st0, s: (sid: string) => st0.stages.find((x) => x.id === sid)! };
};
const evs = (list: readonly ({ type: string } & Record<string, unknown>)[] | readonly object[], t0 = NOW - 2 * H) => (list as ({ type: string } & Record<string, unknown>)[]).map((b, i) => dev(b.type, b, t0 + i));
for (const [, id] of MERGED) {
  const { st: e0 } = stageOf(id, empty);
  ok(`${id}: an empty workspace has figures and nothing waiting or overdue`, e0.overdue === 0 && e0.waiting === 0 && e0.health !== 'coming', JSON.stringify(e0));
}

// S&OE: the practice week
const pw = practiceWeek(NOW);
const soeEvents = evs([
  { type: 'SOE_WEEK_PLAN_SET', week: pw.week, cycle: pw.cycle, lines: pw.lines, thresholds: pw.thresholds, simulated: true },
  { type: 'SOE_ACTUALS_SET', week: pw.week, rows: pw.rows, via: 'practice', simulated: true },
  ...pw.actions.map((action) => ({ type: 'SOE_ACTION_SET', action })),
  ...pw.decisions.map((decision) => ({ type: 'SOE_DECISION_SET', decision })),
]);
const so = stageOf('soe', { ...empty, events: soeEvents });
const soeGaps = bridge(projectSoe(soeEvents), pw.week)!.gaps;
ok('S&OE counts the planned week, labelled simulated', so.s('compare').count === 1 && /simulated/.test(so.s('compare').unit ?? ''), JSON.stringify(so.s('compare')));
ok('S&OE gaps are the bridge’s own gaps, the unanswered ones waiting', so.s('gaps').count === soeGaps.length && soeGaps.length > 0 && so.s('gaps').waiting === soeGaps.filter((g) => !pw.actions.some((a) => a.gapKey === g.id)).length, JSON.stringify(so.s('gaps')));
ok('S&OE counts open actions and decisions logged', so.s('actions').count === pw.actions.length && so.s('carry').count === pw.decisions.length);
const late = stageOf('soe', { ...empty, now: NOW + 30 * 24 * H, events: soeEvents });
ok('S&OE actions past their due date are overdue', late.s('actions').overdue === pw.actions.length);

// client lifecycle: the practice client in run with a change waiting
const cl = stageOf('client-lifecycle', { ...empty, events: evs(practiceClientLife(NOW)) });
ok('client lifecycle: the practice client is in run, labelled simulated', (cl.s('run').count ?? 0) >= 1 && /simulated/.test(cl.s('run').unit ?? ''), JSON.stringify(cl.s('run')));
ok('client lifecycle: a change request waits on a person', cl.s('run').waiting >= 1 && cl.st.health === 'attention');

// contracts: the practice record with an overdue obligation and notice due
const pc = practiceContract(NOW);
const co = stageOf('contracts', { ...empty, events: evs([{ type: 'CONTRACT_RECORD_SET', record: pc.record }, { type: 'CONTRACT_OBLIGATION_SET', obligation: pc.obligation }]) });
ok('contracts: the register, the overdue obligation and the notice due', co.s('register').count === 1 && co.s('obligations').count === 1 && co.s('obligations').overdue === 1 && co.s('renew').count === 1, JSON.stringify(co.st.stages));
ok('contracts: missed value is counted on its screen, not a second way here', co.s('missed').count == null && !!co.s('missed').note);

// risk: the practice register
const rk = stageOf('risk', { ...empty, events: evs(practiceRisk(NOW)) });
const flags = registerFlags(projectRisk(evs(practiceRisk(NOW))), NOW);
ok('risk: open risks labelled simulated, playbooks counted', (rk.s('register').count ?? 0) >= 2 && /simulated/.test(rk.s('register').unit ?? '') && (rk.s('playbook').count ?? 0) >= 1, JSON.stringify(rk.st.stages));
ok('risk: overdue reviews and uncovered high risks are the register’s own flags', rk.s('review').overdue === flags.overdueReviews.length && flags.overdueReviews.length >= 1 && rk.s('playbook').waiting === flags.uncovered.length);
ok('risk: the stress test claims no figure', rk.s('stress').count == null);

// quality: one case, a cause, an action closed, then checked
const q1 = [
  { type: 'CAPA_OPENED', caseId: 'c1', title: 'Late updates', sourceKind: 'exception', sourceRef: 'E1', simulated: true },
  { type: 'CAPA_ACTION_ADDED', caseId: 'c1', action: { id: 'a1', text: 'Check the handover', owner: 'Ops lead', dueAt: NOW - H, kind: 'corrective' } },
];
const qa = stageOf('quality', { ...empty, events: evs(q1) });
ok('quality: a case without a cause waits, its late action is overdue, labelled simulated', qa.s('raise').count === 1 && /simulated/.test(qa.s('raise').unit ?? '') && qa.s('cause').waiting === 1 && qa.s('act').overdue === 1, JSON.stringify(qa.st.stages));
const q2 = [...q1, { type: 'CAPA_CAUSE_SET', caseId: 'c1', whys: ['No handover check'], fishbone: '' }, { type: 'CAPA_ACTION_CLOSED', caseId: 'c1', actionId: 'a1' }];
const qb = stageOf('quality', { ...empty, events: evs(q2) });
ok('quality: every action closed and no check yet: the check waits', qb.s('cause').waiting === 0 && qb.s('act').count === 0 && qb.s('check').waiting === 1, JSON.stringify(qb.st.stages));

// master data: two owners, one proposal waiting
const md = stageOf('master-data', { ...empty, events: evs([
  { type: 'MASTER_OWNER_SET', domain: 'places', owner: 'Asha' },
  { type: 'MASTER_OWNER_SET', domain: 'parties', owner: 'Ravi' },
  { type: 'MASTER_CHANGE_PROPOSED', proposal: { id: 'm1', domain: 'parties', kind: 'merge', recordKind: 'carrier', recordId: 'C2', canonicalId: 'C1', reason: 'Same carrier' } },
]) });
ok('master data: owners of five domains, a proposal waiting', md.s('own').count === 2 && /of 5/.test(md.s('own').unit ?? '') && md.s('approve').waiting === 1 && md.st.health === 'attention', JSON.stringify(md.st.stages));

// decarbonisation: a team target and a lever chosen
const dc = stageOf('decarbonisation', { ...empty, events: evs([
  { type: 'DECARBON_TARGET_SET', scope: TEAM_SCOPE, target: { baseYear: 2025, targetYear: 2035, cutPct: 42, baseMeasuredTonnes: 100, baseEstimatedTonnes: 50 } },
  { type: 'DECARBON_LEVER_SET', scope: TEAM_SCOPE, lever: MACC_LEVER_IDS[0], chosen: true },
]) });
ok('decarbonisation: the target and the lever chosen are counted, progress read on its screen', dc.s('target').count === 1 && dc.s('target').done === true && dc.s('levers').count === 1 && dc.s('progress').count == null, JSON.stringify(dc.st.stages));

// spend: no approved invoices, nothing to position
const sp = stageOf('spend', empty);
ok('spend: no approved spend, no categories', sp.s('spend').count === 0 && sp.st.health === 'not started');
ok('the hub figures add no money', !JSON.stringify([so, cl, co, rk, qa, md, dc, sp].map((x) => x.st)).match(/₹|inr/i));

// ---------- certificates ----------
ok('the certificate event is mapped in the security pack', PROCESS_CERT_EVENT_FAMILY.PROCESS_CERTIFIED === 'workspace' && EVENT_FAMILY.PROCESS_CERTIFIED === 'workspace');
const lev = (type: string, lessonId: string, t: number, actor = 'u1', extra: Record<string, unknown> = {}) =>
  ({ id: `${type}${lessonId}${t}${actor}`, aggregateId: `_lesson:${actor}`, shipmentId: '_lesson', occurredAt: t, recordedAt: t, source: 'manual', actor, type, lessonId, trackId: 'analytics-planning', attempt: 1, ...(type === 'LESSON_STARTED' ? { facts: {} } : { ms: 1000 }), ...extra }) as unknown as KernelEvent;
const cert = (t: number, actor = 'u1', lessons = ['an-soe-bridge', 'an-soe-actions'], processId = 'soe') => ({ id: `cert${t}${actor}`, aggregateId: `_lesson:${actor}`, shipmentId: '_lesson', occurredAt: t, recordedAt: t, source: 'manual', actor, type: 'PROCESS_CERTIFIED', processId, lessons }) as unknown as KernelEvent;
const soeDef = processById('soe')!;
const half = [lev('LESSON_STARTED', 'an-soe-bridge', NOW), lev('LESSON_COMPLETED', 'an-soe-bridge', NOW + 60_000)];
const all = [...half, lev('LESSON_STARTED', 'an-soe-actions', NOW + 2 * 60_000), lev('LESSON_COMPLETED', 'an-soe-actions', NOW + 9 * 60_000)];
ok('halfway through: progress says so and the certificate is refused', (() => {
  const p = projectLessons(half);
  const r = certify(soeDef, p, 'u1');
  return trackProgress(soeDef, p, 'u1').done.length === 1 && !trackProgress(soeDef, p, 'u1').complete && !r.ok && /1 of 2/.test(r.reason);
})());
const p = projectLessons(all);
const r = certify(soeDef, p, 'u1');
ok('every lesson done: the certificate is offered, naming the track', r.ok && r.e.type === 'PROCESS_CERTIFIED' && r.e.processId === 'soe' && r.e.lessons.join() === 'an-soe-bridge,an-soe-actions' && r.key === 'u1:cert:soe');
ok('IBP needs all of its lessons', (() => {
  const r2 = certify(ibp, p, 'u1');
  return !r2.ok && ibp.track!.lessons.length >= 8 && r2.reason.includes(`0 of ${ibp.track!.lessons.length}`);
})());
ok('every module merged since the hub can be certified once its lessons are done', MERGED.every(([, id]) => {
  const d = processById(id)!;
  const evs = d.track!.lessons.flatMap((l, i) => [lev('LESSON_STARTED', l, NOW + i * 1000, 'u9'), lev('LESSON_COMPLETED', l, NOW + i * 1000 + 500, 'u9')]);
  const c = certify(d, projectLessons(evs), 'u9');
  if (!c.ok) return false;
  const e = { id: `c${id}`, aggregateId: '_lesson:u9', shipmentId: '_lesson', occurredAt: NOW + H, recordedAt: NOW + H, source: 'manual', actor: 'u9', ...c.e } as unknown as KernelEvent;
  return projectCertificates([...evs, e]).get('u9')?.get(id)?.at === NOW + H;
}));
ok('a coming process has no certificate', !certify(planned, p, 'u1').ok);
const at = NOW + 10 * 60_000;
const certs = projectCertificates([...all, cert(at)]);
ok('the certificate counts, dated when it was recorded', certs.get('u1')?.get('soe')?.at === at);
ok('a certificate before the lessons were complete does not count', !projectCertificates([...all, cert(NOW + 5 * 60_000)]).get('u1')?.get('soe'));
ok('a certificate by someone who did not do the lessons does not count', !projectCertificates([...all, cert(at, 'u2')]).get('u2'));
ok('a certificate naming a lesson outside the track does not count', !projectCertificates([...all, cert(at, 'u1', ['an-soe-bridge', 'fd-find'])]).get('u1'));
ok('an unknown process does not count', !projectCertificates([...all, cert(at, 'u1', ['an-soe-bridge'], 'nope')]).get('u1'));
ok('the first certificate stands; a repeat changes nothing', projectCertificates([...all, cert(at), cert(at + H)]).get('u1')?.get('soe')?.at === at);
ok('another learner’s certificate is theirs', (() => {
  const other = all.map((e) => ({ ...e, id: `${e.id}x`, actor: 'u2', aggregateId: '_lesson:u2' }) as KernelEvent);
  const c = projectCertificates([...all, ...other, cert(at), cert(at + H, 'u2')]);
  return c.get('u1')?.get('soe')?.at === at && c.get('u2')?.get('soe')?.at === at + H;
})());

done();
