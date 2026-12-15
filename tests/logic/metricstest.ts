// The metrics catalogue: grouping reconciles, ranges behave, and noise is told apart from real change.
import { MEASURE, MEASURES, DIMENSION, DIMENSIONS, pivot, change, wilson, buildRows, previous, type Row } from '../../src/kernel/metrics';
import { compute } from '../../src/kernel/analytics';
import { project } from '../../src/kernel/projector';
import { deriveExceptions } from '../../src/kernel/rules';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

let fails = 0;
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` | ${extra}` : ''}`);
};
const D = 864e5, now = Date.UTC(2026, 11, 15, 10);

// a simulated book with 90 days of history
const events: KernelEvent[] = [];
for (let i = 0; i < 400; i++) {
  const { id, plan, createdAt } = makePlan(i, 777, now, 90);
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
const f = { from: now - 60 * D, to: now };
const rows = buildRows(f, ships.values(), exc, none, new Map(), new Map());
ok('there is something to analyse', rows.length > 50, `${rows.length} delivered in 60 days of ${ships.size}`);

// 1. the catalogue agrees with the dashboard it replaces
const a = compute(f, ships, exc, [], none, new Map(), new Map());
const tot = pivot(rows, DIMENSION.client, MEASURES).total.cells;
ok('delivered count matches the dashboard', tot.shipments.value === a.delivered.length);
ok('on-time rate matches the dashboard', Math.abs(tot.onTime.value! - a.otif) < 1e-9, `${(a.otif * 100).toFixed(1)}%`);
ok('median delay matches the dashboard', Math.abs(tot.delay.value! - a.medianDelayH) < 1e-9, `${a.medianDelayH.toFixed(1)} h`);

// 2. every way of grouping accounts for every shipment exactly once
for (const d of DIMENSIONS) {
  const p = pivot(rows, d, MEASURES);
  const n = p.groups.reduce((s, g) => s + g.rows.length, 0);
  const kg = p.groups.reduce((s, g) => s + (g.cells.weight.value ?? 0), 0);
  const ids = new Set(p.groups.flatMap((g) => g.rows.map((r) => r.id)));
  ok(`grouping by ${d.name} reconciles`, n === rows.length && ids.size === rows.length && Math.abs(kg - tot.weight.value!) < 1e-6 && p.groups.every((g) => g.label.length > 0), `${p.groups.length} groups`);
}
const lane = pivot(rows, DIMENSION.lane, MEASURES);
ok('the number shown for a group is the number of shipments it opens', lane.groups.every((g) => g.cells.shipments.value === g.rows.length && g.cells.onTime.n === g.rows.length));

// 3. ranges
const [lo0, hi0] = wilson(0, 10), [lo1, hi1] = wilson(10, 10), [lo5, hi5] = wilson(50, 100), [lo6, hi6] = wilson(500, 1000);
ok('a share of 0 of 10 still has an upper range', lo0 === 0 && hi0 > 0.2 && hi0 < 0.35, `0% to ${(hi0 * 100).toFixed(0)}%`);
ok('a share of 10 of 10 has a lower range', hi1 === 1 && lo1 < 0.8 && lo1 > 0.65);
ok('more shipments give a narrower range', hi6 - lo6 < (hi5 - lo5) / 2.5, `±${(((hi5 - lo5) / 2) * 100).toFixed(1)} at 100, ±${(((hi6 - lo6) / 2) * 100).toFixed(1)} at 1,000`);
ok('every rate and median carries a range when there are enough shipments', lane.groups.filter((g) => g.rows.length >= 6).every((g) => g.cells.onTime.lo! <= g.cells.onTime.value! && g.cells.onTime.hi! >= g.cells.onTime.value! && g.cells.delay.lo! <= g.cells.delay.value! && g.cells.delay.hi! >= g.cells.delay.value!));

// 4. real change or noise, on constructed samples
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const fake = (n: number, pOn: number, shift: number): Row[] => Array.from({ length: n }, (_, i) => ({ s: {} as ShipmentState, id: `x${i}`, onTime: rnd() < pOn, delayH: shift + (rnd() + rnd() + rnd() - 1.5) * 20, costInr: 1000, kg: 100, co2Kg: 10, tkm: 100, exceptions: 0, mode: 'road', carrier: 'c', deliveredAt: now }));
const big = change(MEASURE.onTime, fake(400, 0.7, 0), fake(400, 0.85, 0));
ok('a 15-point fall on 400 shipments is a real decline', big.verdict === 'worse', `p ${big.p?.toExponential(1)}`);
const up = change(MEASURE.onTime, fake(400, 0.9, 0), fake(400, 0.75, 0));
ok('a 15-point rise is a real improvement', up.verdict === 'better');
let falseAlarms = 0;
for (let i = 0; i < 200; i++) if (change(MEASURE.onTime, fake(60, 0.8, 0), fake(60, 0.8, 0)).verdict !== 'unclear') falseAlarms++;
ok('identical performance is called a real change about 1 time in 20 or less', falseAlarms <= 20, `${falseAlarms} of 200`);
let falseMed = 0;
for (let i = 0; i < 200; i++) if (change(MEASURE.delay, fake(60, 0.8, 0), fake(60, 0.8, 0)).verdict !== 'unclear') falseMed++;
ok('the same holds for the median delay', falseMed <= 20, `${falseMed} of 200`);
const slow = change(MEASURE.delay, fake(200, 0.8, 8), fake(200, 0.8, 0));
ok('eight hours slower on 200 shipments is a real decline', slow.verdict === 'worse' && slow.delta! > 4, `+${slow.delta!.toFixed(1)} h, p ${slow.p?.toExponential(1)}`);
ok('too few shipments is said plainly', change(MEASURE.onTime, fake(5, 0.2, 0), fake(400, 0.9, 0)).verdict === 'few');
ok('totals are not tested', change(MEASURE.cost, fake(50, 0.8, 0), fake(80, 0.8, 0)).verdict === 'untested' && change(MEASURE.shipments, fake(50, 0.8, 0), fake(80, 0.8, 0)).delta === -30);

// 5. the previous period is the same length, immediately before
const pv = previous(f);
ok('previous period', pv.to === f.from && pv.to - pv.from === f.to - f.from);
const before = buildRows(pv, ships.values(), exc, none, new Map(), new Map());
const real = change(MEASURE.onTime, rows, before);
console.log(`     this book: on time ${(tot.onTime.value! * 100).toFixed(1)}% on ${rows.length} now, against ${before.length} before: ${real.verdict}`);
ok('every measure has a definition of at least a sentence', MEASURES.every((m) => m.definition.length > 40 && m.name && m.unit));

console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
