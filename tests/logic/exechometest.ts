// The Executive home (#800): every headline figure is the catalogue's own (same value, range and change() verdict),
// internal measures only for internal roles, estimates kept apart, and the decisions waiting and process lines are
// the Processes hub's own counts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ok, done } from './_ok';
import { MEASURE, VERDICT_TEXT, change, demandAccuracy, recoveryRate, type Row } from '../../src/kernel/metrics';
import { EXEC_MEASURES, decisionsWaiting, demandFigure, headlineMeasures, processLines, recoveredFigure, seesInternal } from '../../src/kernel/exechome';
import { PROCESSES } from '../../src/kernel/processes';
import type { ProcessStatus } from '../../src/kernel/processstatus';

// seeded rows: the later window is clearly more on time than the one before
let seed = 800;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const mk = (n: number, pOn: number): Row[] =>
  Array.from({ length: n }, (_, i) => {
    const late = rnd() > pOn;
    return {
      id: `s${i}`,
      onTime: !late,
      delayH: late ? 10 + rnd() * 40 : -rnd() * 5,
      costInr: i % 7 === 0 ? null : 20000 + rnd() * 30000,
      revenueInr: i % 7 === 0 ? null : 30000 + rnd() * 30000,
      recoveredInr: 0,
      kg: 1000 + rnd() * 5000,
      co2Kg: 50 + rnd() * 200,
      tkm: 1000 + rnd() * 4000,
      exceptions: late ? 1 + Math.floor(rnd() * 3) : 0,
      mode: 'road',
      carrier: 'c1',
      deliveredAt: 0,
    } as unknown as Row;
  });
const now = mk(200, 0.95);
const before = mk(200, 0.7);

// 1. every figure is the catalogue's own
const admin = headlineMeasures(now, before, { role: 'admin', teamKind: '4pl' });
ok('the headline shows each catalogue measure for an admin', admin.map((h) => h.id).join() === EXEC_MEASURES.join(), admin.map((h) => h.id).join());
ok('every headline measure is defined in metrics.ts', EXEC_MEASURES.every((id) => !!MEASURE[id]));
for (const h of admin) {
  const m = MEASURE[h.id];
  const c = m.calc(now);
  ok(`${h.id}: the value is the measure's own`, h.value === (c.value == null ? '—' : m.format(c.value)), `${h.value}`);
  ok(`${h.id}: the change is change()'s verdict`, h.change?.verdict === change(m, now, before).verdict && h.change.text.includes(VERDICT_TEXT[h.change.verdict]), h.change?.text);
  if (c.lo != null && c.hi != null) ok(`${h.id}: the range is the measure's own`, h.range === `likely range ${m.format(c.lo)} to ${m.format(c.hi)}`, h.range);
  ok(`${h.id}: the definition is the catalogue's`, h.definition === m.definition);
}
const onTime = admin.find((h) => h.id === 'onTime')!;
ok('on time carries a range', onTime.range.startsWith('likely range'), onTime.range);
ok('a clear rise in on time is called a real improvement', onTime.change?.verdict === 'better', onTime.change?.text);
ok('cost per shipment is a new catalogue measure, internal', MEASURE.costPerShipment?.internal === true && MEASURE.costPerShipment.kind === 'ratio');
const cps = MEASURE.costPerShipment.calc(now);
const priced = now.filter((r) => r.costInr != null);
ok('cost per shipment is cost over priced shipments', cps.n === priced.length && Math.abs(cps.value! - priced.reduce((a, r) => a + r.costInr!, 0) / priced.length) < 1e-6);

// 2. measured and estimated are never added: the estimate is flagged on its own
const est = admin.filter((h) => h.estimate);
ok('emission intensity is the only estimate, flagged', est.length === 1 && est[0].id === 'intensity');
ok('no measured figure is flagged as an estimate', admin.filter((h) => !h.estimate).every((h) => !MEASURE[h.id].estimate));

// 3. margin and cost only for internal roles
ok('a viewer is not an internal role', !seesInternal('viewer') && seesInternal('contributor') && seesInternal('admin'));
const viewer = headlineMeasures(now, before, { role: 'viewer', teamKind: '4pl' });
ok('a viewer sees no internal measure', viewer.length > 0 && viewer.every((h) => !MEASURE[h.id].internal), viewer.map((h) => h.id).join());
ok('a viewer still sees on time and exceptions', ['onTime', 'exceptions'].every((id) => viewer.some((h) => h.id === id)));
ok('a viewer gets no money recovered figure', recoveredFigure([], [], 0, 'viewer') === null);
const shipper = headlineMeasures(now, before, { role: 'admin', teamKind: 'shipper' });
ok('a shipper team sees no margin', !shipper.some((h) => h.id === 'marginPct') && shipper.some((h) => h.id === 'costPerShipment'));

// 4. too little to say: no range is invented and change() says so
const few = headlineMeasures(now.slice(0, 3), before.slice(0, 3), { role: 'admin', teamKind: '4pl' });
ok('with three shipments the change is "too few"', few.find((h) => h.id === 'onTime')?.change?.verdict === 'few');
const empty = headlineMeasures([], [], { role: 'admin', teamKind: '4pl' });
ok('with no shipments every value is a dash', empty.every((h) => h.value === '—' && h.range === 'nothing to measure yet'));

// 5. money recovered and demand accuracy read their catalogue functions
const t = Date.UTC(2026, 11, 20);
const cases = [
  { status: 'realised', amountInr: 5000, realisedInr: 4000, raisedAt: t - 20 * 864e5, realisedAt: t - 10 * 864e5, closedAt: t - 10 * 864e5 },
  { status: 'realised', amountInr: 3000, realisedInr: 3000, raisedAt: t - 30 * 864e5, realisedAt: t - 5 * 864e5, closedAt: t - 5 * 864e5 },
];
const inv = [{ status: 'Approved', approvedAt: t - 15 * 864e5, approvedAmount: 100000, total: 100000, ccy: 'INR' }] as never[];
const rec = recoveredFigure(cases, inv, t, 'admin')!;
const rr = recoveryRate(cases, inv, t + 1 - 90 * 864e5, t + 1);
ok('money recovered is recoveryRate over 90 days', rr.value != null && rec.value === `${(rr.value * 100).toFixed(rr.value < 0.1 ? 2 : 1)}%`, `${rec.value} vs ${rr.value}`);
ok('money recovered is internal and measured', rec.internal && !rec.estimate);
const pairs = Array.from({ length: 12 }, (_, i) => ({ key: `k${i}`, sku: 'a', period: '2026-10', actual: 100 + i, stat: 90 + i * 2, final: 95 + i }));
const df = demandFigure(pairs);
const acc = demandAccuracy(pairs);
ok('demand accuracy is demandAccuracy’s weighted error', df.value === `${(acc.wmape.value! * 100).toFixed(acc.wmape.value! < 0.1 ? 2 : 1)}%` && df.range.startsWith('likely range'), `${df.value} ${df.range}`);
ok('no closed period: no demand figure invented', demandFigure([]).value === '—');

// 6. decisions waiting and process lines are the hub's own counts
const live = PROCESSES.filter((d) => d.status === 'live');
ok('there are live processes', live.length >= 2);
const status = new Map<string, ProcessStatus>(
  live.map((d, i) => {
    const stages = d.stages.map((s, j) => ({ id: s.id, label: s.label, overdue: i === 0 && j === 0 ? 2 : 0, waiting: i === 1 && j === 0 && !s.coming ? 3 : 0, ...(s.coming ? { coming: s.coming } : {}) }));
    const overdue = stages.reduce((a, s) => a + s.overdue, 0), waiting = stages.reduce((a, s) => a + s.waiting, 0);
    return [d.id, { id: d.id, stages, overdue, waiting, health: overdue + waiting ? 'attention' : 'not started', line: `line ${d.id}` } as ProcessStatus];
  }),
);
const dec = decisionsWaiting(PROCESSES, status);
const want = [...status.values()].flatMap((st) => st.stages.filter((s, j) => !PROCESSES.find((d) => d.id === st.id)!.stages[j].coming && (s.waiting > 0 || s.overdue > 0)));
ok('one decision row per stage the hub counts as waiting or overdue', dec.length === want.length && dec.length > 0, `${dec.length} vs ${want.length}`);
ok('overdue comes first', dec[0].overdue > 0);
ok('each decision links to the stage’s own screen', dec.every((x) => x.route === PROCESSES.find((d) => d.id === x.processId)!.stages.find((s) => s.id === x.stageId)!.route));
ok('the decision counts add up to the hub’s', dec.reduce((a, x) => a + x.waiting + x.overdue, 0) === [...status.values()].reduce((a, s) => a + s.waiting + s.overdue, 0));
const lines = processLines(PROCESSES, status);
ok('one line per live process, with the hub’s health and line', lines.length === live.length && lines.every((l) => l.health === status.get(l.id)!.health && l.line === status.get(l.id)!.line));
ok('no coming process gets a line', lines.every((l) => PROCESSES.find((d) => d.id === l.id)!.status === 'live'));

// 7. the page reads through the module and loads on demand
const ui = (f: string) => readFileSync(join(process.cwd(), 'src/ui', f), 'utf8');
const page = ui('ExecHome.tsx');
ok('the Executive home loads on demand from the path home', /lazy\(\(\) => import\('\.\/ExecHome'\)\)/.test(ui('PathHome.tsx')));
ok('the page computes no measure itself', !/\.calc\(|change\(|wilson\(/.test(page));
ok('the page labels the sandbox as simulated', /Sandbox: these figures are from simulated shipments/.test(page));
ok('the page shows estimates apart', /Estimated/.test(page) && /never added to a measured figure/.test(page));

done();
