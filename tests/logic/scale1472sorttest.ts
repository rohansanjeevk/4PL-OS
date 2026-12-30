// #1472 sort sweep: numeric medians/quantiles sorted with a comparator, and
// every shipment's trace sorted its handful of steps twice. Numbers now sort
// in a typed array (kernel/stats sortedNums) and a trace already in time
// order is not sorted again. Hashes were captured from the old code on this
// seeded log (2,000 shipments, 180 days, seed 1472).
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { buildRows } from '../../src/kernel/metrics';
import { processMap, layout, trace } from '../../src/kernel/process';
import { compute } from '../../src/kernel/analytics';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { scan } from '../../src/kernel/changes';
import { sortedNums } from '../../src/kernel/stats';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 28, 12);
const events: KernelEvent[] = [];
for (let i = 0; i < 2000; i++) {
  const { id, plan, createdAt } = makePlan(i, 1472, now, 180);
  const created = creationEvent(id, plan, createdAt);
  const fake = project([created], now).get(id)!;
  const due = dueEvents(fake, new Set(), now);
  events.push(created, ...due, ...papersFor(id, plan, due, createdAt, now));
}
const ships = project(events, now);
const rows = buildRows({ from: now - 200 * D, to: now }, ships.values(), [], () => ({ source: 'none', expected: [] }) as never, new Map(), new Map());
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof Map ? [...x] : x instanceof Set ? [...x] : x));
const map = processMap(rows);
ok('process map figures unchanged', hash(ser(map)) === '65304c57', hash(ser(map)));
ok('process layout unchanged', hash(ser(layout(map))) === 'b87b798d', hash(ser(layout(map))));
ok('traces unchanged', hash(JSON.stringify(rows.map((r) => trace(r.s)))) === 'b8c1452f');
ok('analytics unchanged', hash(ser(compute({ from: now - 180 * D, to: now + D }, ships, [], [], () => ({ source: 'none', expected: [] }) as never, new Map(), new Map()))) === 'e428b54c');
ok('radar unchanged', hash(ser(computeRadar(new ObsIndex(ships.values()), [...ships.values()], now))) === 'b6d82d35');
ok('change scan unchanged', hash(ser(scan(rows, now, { internal: true }))) === '741638a5');
// sortedNums against the comparator sort it replaces, awkward values included
const cases: number[][] = [
  [], [1], [3, 1, 2, 2, -0, 0, -5.5, 1e300, -1e300],
  [NaN, 1, -1, NaN, 0], [Infinity, 1, -Infinity, 2], [5, 4, 3, 2, 1],
  Array.from({ length: 500 }, (_, i) => ((i * 2654435761) % 1000) - 500 + (i % 7) / 7),
];
for (const [i, c] of cases.entries()) {
  const want = [...c].sort((x, y) => x - y);
  const got = Array.from(sortedNums(c));
  ok(`sortedNums case ${i} matches comparator sort`, got.length === want.length && got.every((v, j) => Object.is(v, want[j]) || (v === 0 && want[j] === 0)), `${got.slice(0, 8)} vs ${want.slice(0, 8)}`);
}
done();
