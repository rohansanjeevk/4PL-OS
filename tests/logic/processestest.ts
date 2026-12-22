// The Processes hub (#728): the process list is sound (every live process has stages, a framework and a track of
// existing lessons; planned ones are coming with their issue and no status), live status is counted from the
// projections, and a certificate counts only after every lesson of the track was completed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { certify, orderProcesses, processById, processErrors, projectCertificates, trackProgress, PROCESSES, PROCESS_CERT_EVENT_FAMILY } from '../../src/kernel/processes';
import { processStatus, FIGURES, type ProcessFacts } from '../../src/kernel/processstatus';
import { findLesson, projectLessons } from '../../src/kernel/academy';
import { TRACKS } from '../../src/kernel/lessons';
import { termFor } from '../../src/kernel/glossary';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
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
const coming = new Map(PROCESSES.filter((p) => p.status === 'coming').map((p) => [p.issue, p.id]));
for (const n of [719, 720, 722, 723, 724, 725, 726, 727]) ok(`#${n} is on the hub as coming`, coming.has(n));
ok('IBP is live for its demand, supply and long-horizon stages and coming for parts 3 to 5', (() => {
  const ibp = processById('ibp')!;
  return ibp.issue === 711 && ibp.stages.filter((s) => s.coming).map((s) => s.coming).join() === '714,715,716' && ibp.stages.filter((s) => !s.coming).length === 6 && ibp.stages.some((s) => s.id === 'horizon' && !s.coming);
})());
ok('every live process has figures', live.every((id) => !!FIGURES[id]));
ok('processErrors catches an unknown lesson', processErrors([{ ...PROCESSES[0], track: { lessons: ['no-such'], certificate: 'x' } }], (id) => !!findLesson(TRACKS, id), () => true, routes).some((e) => e.includes('no-such')));
ok('processErrors catches a coming process without its issue', processErrors([{ ...PROCESSES.find((p) => p.status === 'coming')!, issue: undefined }], () => true, () => true, routes).length > 0);
ok('processErrors catches a stage on a screen that does not exist', processErrors([{ ...PROCESSES[0], stages: [{ ...PROCESSES[0].stages[0], route: 'nowhere' }] }], () => true, () => true, routes).some((e) => e.includes('nowhere')));
ok('finance sees its processes first, live before coming', (() => {
  const o = orderProcesses(PROCESSES, 'finance');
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
ok('IBP with a supplier reply this cycle stands at the long horizon', i4.stages.find((s) => s.id === 'supply')!.done === true && i4.current === 'horizon' && !i4.cycleDone, String(i4.current));
const lq = [{ quarter: '2027 Q1', net: { lo: 1, mid: 2, hi: 3 }, baseline: { lo: 1, mid: 2, hi: 3 }, added: { lo: 0, mid: 0, hi: 0 }, lost: { lo: 0, mid: 0, hi: 0 }, gaps: {}, investInr: { lo: 0, mid: 0, hi: 0 } }];
const ver = dev('LONG_PLAN_VERSION_SAVED', { version: { versionId: 'v1', label: 'Plan 2027', startMonth: '2027-01', months: 36, scenario: 'base', approver: 'u1', quarters: lq, assumptions: [], simulated: true } }, NOW - H / 3);
const i5 = processStatus(ibp, { ...empty, events: [history, run, fin, sup, ver] });
ok('IBP: a long-horizon version waits on its approver', i5.current === 'horizon' && i5.stages.find((s) => s.id === 'horizon')!.waiting === 1);
const i6 = processStatus(ibp, { ...empty, events: [history, run, fin, sup, ver, dev('LONG_PLAN_SIGNED_OFF', { versionId: 'v1' }, NOW - H / 4)] });
ok('IBP with the long horizon signed off: every live stage done', i6.cycleDone === true && /every live stage done/.test(i6.line), i6.line);
ok('IBP coming stages carry no figures', i3.stages.filter((s) => s.coming).every((s) => s.count == null && !s.done && s.overdue === 0));
ok('simulated sales history says so', /simulated/.test(i3.stages[0].unit ?? ''));
const soe = processStatus(processById('soe')!, facts);
ok('a coming process claims no status', soe.health === 'coming' && soe.stages.every((s) => s.count == null && s.coming === 719) && /#719/.test(soe.line));

// ---------- certificates ----------
ok('the certificate event is mapped in the security pack', PROCESS_CERT_EVENT_FAMILY.PROCESS_CERTIFIED === 'workspace' && EVENT_FAMILY.PROCESS_CERTIFIED === 'workspace');
const lev = (type: string, lessonId: string, t: number, actor = 'u1', extra: Record<string, unknown> = {}) =>
  ({ id: `${type}${lessonId}${t}${actor}`, aggregateId: `_lesson:${actor}`, shipmentId: '_lesson', occurredAt: t, recordedAt: t, source: 'manual', actor, type, lessonId, trackId: 'analytics-planning', attempt: 1, ...(type === 'LESSON_STARTED' ? { facts: {} } : { ms: 1000 }), ...extra }) as unknown as KernelEvent;
const IBP_LESSONS = ibp.track!.lessons;
const cert = (t: number, actor = 'u1', lessons = IBP_LESSONS, processId = 'ibp') => ({ id: `cert${t}${actor}`, aggregateId: `_lesson:${actor}`, shipmentId: '_lesson', occurredAt: t, recordedAt: t, source: 'manual', actor, type: 'PROCESS_CERTIFIED', processId, lessons }) as unknown as KernelEvent;
const half = [lev('LESSON_STARTED', 'an-ranges', NOW), lev('LESSON_COMPLETED', 'an-ranges', NOW + 60_000)];
const all = [...half, ...IBP_LESSONS.slice(1).flatMap((id, i) => [lev('LESSON_STARTED', id, NOW + (2 + 10 * i) * 60_000), lev('LESSON_COMPLETED', id, NOW + (9 + 10 * i) * 60_000)])];
ok('halfway through: progress says so and the certificate is refused', (() => {
  const p = projectLessons(half);
  const r = certify(ibp, p, 'u1');
  return trackProgress(ibp, p, 'u1').done.length === 1 && !trackProgress(ibp, p, 'u1').complete && !r.ok && new RegExp(`1 of ${IBP_LESSONS.length}`).test(r.reason);
})());
const p = projectLessons(all);
const r = certify(ibp, p, 'u1');
ok('every lesson done: the certificate is offered, naming the track', r.ok && r.e.type === 'PROCESS_CERTIFIED' && r.e.processId === 'ibp' && r.e.lessons.join() === IBP_LESSONS.join() && r.key === 'u1:cert:ibp');
ok('a coming process has no certificate', !certify(processById('soe'), p, 'u1').ok);
const at = NOW + 10 * IBP_LESSONS.length * 60_000;
const certs = projectCertificates([...all, cert(at)]);
ok('the certificate counts, dated when it was recorded', certs.get('u1')?.get('ibp')?.at === at);
ok('a certificate before the lessons were complete does not count', !projectCertificates([...all, cert(NOW + 5 * 60_000)]).get('u1')?.get('ibp'));
ok('a certificate by someone who did not do the lessons does not count', !projectCertificates([...all, cert(at, 'u2')]).get('u2'));
ok('a certificate naming a lesson outside the track does not count', !projectCertificates([...all, cert(at, 'u1', ['an-ranges', 'fd-find'])]).get('u1'));
ok('an unknown process does not count', !projectCertificates([...all, cert(at, 'u1', ['an-ranges'], 'nope')]).get('u1'));
ok('the first certificate stands; a repeat changes nothing', projectCertificates([...all, cert(at), cert(at + H)]).get('u1')?.get('ibp')?.at === at);
ok('another learner’s certificate is theirs', (() => {
  const other = all.map((e) => ({ ...e, id: `${e.id}x`, actor: 'u2', aggregateId: '_lesson:u2' }) as KernelEvent);
  const c = projectCertificates([...all, ...other, cert(at), cert(at + H, 'u2')]);
  return c.get('u1')?.get('ibp')?.at === at && c.get('u2')?.get('ibp')?.at === at + H;
})());

done();
