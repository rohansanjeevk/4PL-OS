// #1472 process map, round two: step names are a small closed set, but the
// fold built the name string for every milestone of every shipment and
// hashed it into the intern map twice over (trace and planned path), and
// checkLegs built two count maps per shipment. Names now come from a capped
// cache keyed by the group and code already in hand, the planned sequence is
// interned straight off the legs, and the leg counts sit in parallel lists.
// The seeded hash below was captured from the old code (2,000 shipments, the
// same log as scale1472nextslowtest) and checked identical at 10,000
// offline; the planted cases pin a NaN leg seq (which keyed a map before and
// indexOf never finds), a repeated leg seq, the step names themselves, and
// names past the cache cap.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { buildRows } from '../../src/kernel/metrics';
import { processMap, layout, trace, plannedPath, checkLegs, type Step } from '../../src/kernel/process';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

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
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
};
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof Map ? [...x] : x instanceof Set ? [...x] : x));
const rows = buildRows({ from: now - 200 * D, to: now }, ships.values(), [], () => ({ source: 'none', expected: [] }) as never, new Map(), new Map());
const map = processMap(rows);
ok('process map figures unchanged', hash(ser(map)) === '65304c57', hash(ser(map)));
ok('process layout unchanged', hash(ser(layout(map))) === 'b87b798d', hash(ser(layout(map))));

// a planted shipment: two road legs (the second group is numbered), a
// disruption, a rework action, a mitigation and a POD
const t = now - 10 * D;
const leg = (seq: number, mode: string, codes: [string, number, number | null][]) =>
  ({ seq, mode, partyId: 'P1', from: 'A', to: 'B', details: {}, milestones: codes.map(([code, plannedAt, act]) => ({ code, plannedAt, act, locationId: 'A' })) }) as never;
const planted = {
  id: 'plant1',
  legs: [
    leg(1, 'road', [['RECEIVED', t, t], ['DEPARTED', t + D, t + D]]),
    leg(2, 'ocean', [['LOADED', t + 2 * D, t + 2 * D], ['ARRIVED', t + 5 * D, null]]),
    leg(3, 'road', [['DELIVERED', t + 6 * D, t + 6 * D]]),
  ],
  events: [
    { type: 'DISRUPTION', kind: 'WEATHER', occurredAt: t + 3 * D, legSeq: 2 },
    { type: 'EXC_RESOLVE', reason: 'REROUTED', occurredAt: t + 3.5 * D, legSeq: 2 },
    { type: 'POD_UPLOADED', occurredAt: t + 6.5 * D, legSeq: 3 },
  ],
  mitigations: [{ kind: 'expedite', at: t + 4 * D, legSeq: 2 }],
} as unknown as ShipmentState;
ok(
  'planned path names unchanged',
  plannedPath(planted).join(' ') === 'm|first|RECEIVED m|first|DEPARTED m|ocean|LOADED m|ocean|ARRIVED m|last|DELIVERED',
  plannedPath(planted).join(' '),
);
ok(
  'trace names unchanged',
  trace(planted).map((x) => x.node).join(' ') ===
    'm|first|RECEIVED m|first|DEPARTED m|ocean|LOADED x|WEATHER a|REROUTED a|expedite m|last|DELIVERED p|POD',
  trace(planted).map((x) => x.node).join(' '),
);
// the same names again, off the cache, are the same strings
ok('cached names are the same strings', plannedPath(planted)[0] === 'm|first|RECEIVED' && trace(planted)[3].node === 'x|WEATHER');

// checkLegs counts: a repeated leg seq shares its counts, a NaN leg seq
// counts apart and is read back by a NaN leg, as the maps keyed it before
const counted = {
  id: 'plant2',
  legs: [
    leg(1, 'road', [['RECEIVED', t, t]]),
    leg(1, 'road', [['DELIVERED', t + D, null]]),
    leg(NaN, 'road', [['DELIVERED', t + 2 * D, t + 2 * D]]),
    leg(9, 'road', [['DELIVERED', t + 3 * D, t + 3 * D]]),
  ],
  events: [],
  mitigations: [],
} as unknown as ShipmentState;
const steps: Step[] = [
  { node: 'd|road', at: t, kind: 'delay', legSeq: 1 },
  { node: 'd|road', at: t, kind: 'delay', legSeq: 1 },
  { node: 'x|WEATHER', at: t, kind: 'disruption', legSeq: 1 },
  { node: 'd|road', at: t, kind: 'delay', legSeq: NaN },
  { node: 'a|REROUTED', at: t, kind: 'action', legSeq: NaN },
  { node: 'a|REROUTED', at: t, kind: 'action', legSeq: 0 },
  { node: 'm|road|RECEIVED', at: t, kind: 'milestone', legSeq: 1 },
];
const checks = checkLegs(counted, steps);
ok(
  'leg counts unchanged, NaN and repeated seq included',
  checks.map((c) => `${c.delays}/${c.events}/${c.missing.join('+')}/${c.off}`).join(' ') === '2/1//true 2/1/DELIVERED/true 1/1//true 0/0//false',
  checks.map((c) => `${c.delays}/${c.events}/${c.missing.join('+')}/${c.off}`).join(' '),
);

// past the name-cache cap the names are still the names, cached or not
let capOk = true;
for (let i = 0; i < 9000; i++) {
  const s = { id: `cap${i}`, legs: [leg(1, 'road', [[`CODE_${i}`, t, t]])], events: [], mitigations: [] } as unknown as ShipmentState;
  if (plannedPath(s)[0] !== `m|road|CODE_${i}`) capOk = false;
}
ok('names past the cache cap unchanged', capOk && plannedPath(planted)[0] === 'm|first|RECEIVED');

done();
