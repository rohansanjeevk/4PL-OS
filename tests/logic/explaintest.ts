// The change explainer adds up exactly; stages cover the whole journey and show gaps as gaps.
import { explain, clearest, sentence, spans, stageStats } from '../../src/kernel/explain';
import { MEASURE, MEASURES, DIMENSION, DIMENSIONS, buildRows, previous, type Row } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};
const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const events: KernelEvent[] = [];
for (let i = 0; i < 500; i++) {
  const { id, plan, createdAt } = makePlan(i, 4321, now, 120);
  const c = creationEvent(id, plan, createdAt);
  events.push(c);
  let st = project([c], now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    events.push(...due);
    st = project(events.filter((e) => e.shipmentId === id), now).get(id)!;
  }
}
events.sort((a, b) => a.recordedAt - b.recordedAt);
const ships = project(events, now);
const exc = deriveExceptions(ships, events, now);
const none = () => ({ source: 'none', expected: [] }) as never;
const f = { from: now - 45 * D, to: now };
const rows = buildRows(f, ships.values(), exc, none, new Map(), new Map());
const before = buildRows(previous(f), ships.values(), exc, none, new Map(), new Map());
console.log(`     ${rows.length} delivered now, ${before.length} in the 45 days before`);

// 1. the parts add up to the whole, for every measure and every way of grouping
let worst = 0, cases = 0;
for (const m of MEASURES)
  for (const d of DIMENSIONS) {
    const e = explain(m, rows, before, d);
    if (!e) continue;
    cases++;
    const sum = e.drivers.reduce((a, x) => a + x.total, 0);
    worst = Math.max(worst, Math.abs(sum - e.delta) / (Math.abs(e.delta) + 1e-9));
    if (e.basis === 'split') worst = Math.max(worst, Math.abs(e.performance + e.mix - e.delta) / (Math.abs(e.delta) + 1e-9));
  }
ok('drivers add up to the change in every case', worst < 1e-6 && cases > 40, `${cases} measure-by-grouping cases, worst relative error ${worst.toExponential(1)}`);
const ot = explain(MEASURE.onTime, rows, before, DIMENSION.lane)!;
ok('the on-time figures being explained are the catalogue\'s own', Math.abs(ot.now - MEASURE.onTime.calc(rows).value!) < 1e-12 && Math.abs(ot.before - MEASURE.onTime.calc(before).value!) < 1e-12);

// 2. constructed cases with a known answer
const mk = (g: string, n: number, on: number): Row[] => Array.from({ length: n }, (_, i) => ({ s: { plan: { clientId: g } } as ShipmentState, id: `${g}${i}`, onTime: i < on, delayH: i < on ? 0 : 30, costInr: 1000, kg: 100, co2Kg: 10, tkm: 100, exceptions: 0, mode: 'road', carrier: g, deliveredAt: now }));
const perf = explain(MEASURE.onTime, [...mk('A', 100, 60), ...mk('B', 100, 80)], [...mk('A', 100, 90), ...mk('B', 100, 80)], DIMENSION.client)!;
ok('one group performing worse is all performance, none mix', Math.abs(perf.delta + 0.15) < 1e-9 && perf.drivers[0].key === 'A' && Math.abs(perf.drivers[0].performance + 0.15) < 1e-9 && Math.abs(perf.mix) < 1e-9, sentence(perf));
const mix = explain(MEASURE.onTime, [...mk('A', 40, 36), ...mk('B', 160, 80)], [...mk('A', 100, 90), ...mk('B', 100, 50)], DIMENSION.client)!;
ok('a shift toward the weaker group is all mix, none performance', Math.abs(mix.delta + 0.12) < 1e-9 && Math.abs(mix.performance) < 1e-9 && Math.abs(mix.mix + 0.12) < 1e-9, sentence(mix));
const gone = explain(MEASURE.onTime, mk('A', 100, 90), [...mk('A', 100, 90), ...mk('B', 100, 50)], DIMENSION.client)!;
ok('a group that disappeared counts as mix', Math.abs(gone.delta - 0.2) < 1e-9 && Math.abs(gone.performance) < 1e-9 && Math.abs(gone.drivers.reduce((a, x) => a + x.total, 0) - 0.2) < 1e-9);
const add = explain(MEASURE.shipments, [...mk('A', 70, 60), ...mk('B', 100, 80)], [...mk('A', 100, 90), ...mk('B', 90, 80)], DIMENSION.client)!;
ok('a total is split by simple difference', add.basis === 'additive' && add.delta === -20 && add.drivers[0].key === 'A' && add.drivers[0].total === -30 && add.drivers[1].total === 10);
const noise = explain(MEASURE.onTime, mk('A', 60, 48), mk('A', 60, 47), DIMENSION.client)!;
ok('a small wobble is marked as no clear change', noise.verdict.verdict === 'unclear');
const best = clearest(MEASURE.onTime, rows, before, DIMENSIONS)!;
ok('the clearest grouping is found and described', !!best && !best.dim.ordered && sentence(best).length > 40, `by ${best.dim.name}: ${sentence(best)}`);

// 3. stages cover the journey
let gapsPlanned = 0, checked = 0, actualOk = 0, full = 0;
for (const r of rows) {
  const sp = spans(r.s);
  const ms = r.s.legs.flatMap((l) => l.milestones);
  const planned = (ms[ms.length - 1].plannedAt - ms[0].plannedAt) / H;
  checked++;
  if (Math.abs(sp.reduce((a, x) => a + x.plannedH, 0) - planned) > 1e-6) gapsPlanned++;
  if (sp.every((x) => x.actualH != null)) {
    full++;
    const actual = (ms[ms.length - 1].act! - ms[0].act!) / H;
    if (Math.abs(sp.reduce((a, x) => a + x.actualH!, 0) - actual) < 1e-6) actualOk++;
  }
}
ok('planned stage hours add up to the planned journey for every shipment', gapsPlanned === 0, `${checked} shipments`);
ok('actual stage hours add up to the actual journey where every step was reported', full > 20 && actualOk === full, `${full} fully reported`);
const st = stageStats(rows, before);
ok('stages come out in journey order with medians', st.length >= 5 && st.every((x) => x.n > 0 && x.plannedH >= 0), st.map((x) => `${x.name} ${x.actualH?.toFixed(0)}h vs ${x.plannedH.toFixed(0)}h plan (${x.reported}/${x.n})`).join('; '));
ok('every stage has a trend verdict against the period before', st.every((x) => !!x.trend));
// an unreported step is a gap, not a zero
const one = rows.find((r) => r.s.legs.some((l) => l.mode === 'ocean') && spans(r.s).every((x) => x.actualH != null))!;
const holed: ShipmentState = JSON.parse(JSON.stringify(one.s));
const ocean = holed.legs.find((l) => l.mode === 'ocean')!;
delete ocean.milestones.find((m) => m.code === 'DISCHARGED')!.act;
const sp2 = spans(holed);
ok('a missing report makes the stages around it gaps, and leaves the rest alone', sp2.find((x) => x.stage === 'discharge')!.actualH === null && sp2.find((x) => x.stage === 'customs')!.actualH === null && sp2.find((x) => x.stage === 'main')!.actualH !== null);
const withHole = stageStats([{ ...one, s: holed }]);
ok('and the stage reports it as not reported', withHole.find((x) => x.stage === 'discharge')!.reported === 0 && withHole.find((x) => x.stage === 'discharge')!.actualH === null && withHole.find((x) => x.stage === 'discharge')!.n === 1);

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
