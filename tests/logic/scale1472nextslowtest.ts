// #1472 next-slowest audit: after rounds to #1719 the main tabs' kernel work
// was profiled offline at 10,000 simulated shipments (seed 1472, 180 days,
// 105,332 events). The two largest costs outside the lanes already taken
// (projector, audit/payables, prospect) were the Process map's own folding
// of 9,786 traces into nodes, edges and variants, and the decarbonisation
// programme both that tab and Emissions run, where each client's pathway and
// modal shift rescanned every leg to rebuild the same lane index. The fold
// now aggregates by interned step number with id lists joined by a last-seen
// stamp, and the programme builds one lane index for every client, each
// pathway walking only its own delivered shipments. Hashes below were
// captured from the old code on this seeded log (2,000 shipments) and checked
// identical at 10,000 offline; the planted rows check a shipment listed
// twice, which the stamp alone would list twice.
import { ok, done } from './_ok';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import { papersFor } from '../../src/kernel/practicepapers';
import { project } from '../../src/kernel/projector';
import { buildRows } from '../../src/kernel/metrics';
import { processMap, layout } from '../../src/kernel/process';
import { decarbonProgramme, exampleTarget, TEAM_SCOPE } from '../../src/kernel/decarbon';
import { pathway, DEFAULT_PATH_SETTINGS } from '../../src/kernel/carbonpath';
import { laneIndex, modalShift } from '../../src/kernel/carbonreport';
import { CLIENTS } from '../../src/kernel/ref';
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
const list = [...ships.values()];
const empty = new Map();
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

// a shipment listed twice, with another between: its id is listed once on
// every node, edge and carrier, while its visits and variant count twice
const dupMap = processMap([rows[0], rows[1], rows[0]]);
const dupId = rows[0].s.id;
ok(
  'a twice-listed shipment is listed once',
  dupMap.nodes.every((n) => n.ids.filter((x) => x === dupId).length <= 1) &&
    dupMap.edges.every((e) => e.ids.filter((x) => x === dupId).length <= 1) &&
    dupMap.carriers.every((c) => c.ids.filter((x) => x === dupId).length <= 1),
);
const single = processMap([rows[0]]);
ok(
  'but its visits and variant count twice',
  dupMap.nodes.reduce((a, n) => a + n.visits, 0) ===
    2 * single.nodes.reduce((a, n) => a + n.visits, 0) + processMap([rows[1]]).nodes.reduce((a, n) => a + n.visits, 0) &&
    dupMap.variants.some((v) => v.ids.filter((x) => x === dupId).length === 2),
);
ok('an empty view folds to nothing', processMap([]).nodes.length === 0 && processMap([]).variants.length === 0);

const target = exampleTarget(list, TEAM_SCOPE, now);
ok('programme unchanged', hash(JSON.stringify(decarbonProgramme({ ships: list, scope: TEAM_SCOPE, clientIds: CLIENTS.map((c) => c.id), now, cards: empty, loads: empty, target, example: true, chosen: new Set(['modeShift', 'altFuels'] as const) }))) === '7a9ed9fd');
ok('pathways unchanged', hash(JSON.stringify(CLIENTS.map((c) => pathway(list, c.id, now, null, DEFAULT_PATH_SETTINGS, empty, empty)))) === 'bbcfcec0');
ok('modal shifts unchanged', hash(JSON.stringify(CLIENTS.map((c) => modalShift(list, c.id, now - 90 * D, now, 0.5, now - 180 * D, empty, empty)))) === 'aa91e91a');

// the shared lane index gives exactly what building it per client gave
const index = laneIndex(list);
ok(
  'shared index pathways match per-client ones',
  JSON.stringify(CLIENTS.map((c) => pathway(list, c.id, now, null, DEFAULT_PATH_SETTINGS, empty, empty, undefined, new Map(), index))) ===
    JSON.stringify(CLIENTS.map((c) => pathway(list, c.id, now, null, DEFAULT_PATH_SETTINGS, empty, empty))),
);
ok(
  'shared index modal shifts match per-client ones',
  JSON.stringify(CLIENTS.map((c) => modalShift(list, c.id, now - 90 * D, now, 0.5, now - 180 * D, empty, empty, new Map(), index))) ===
    JSON.stringify(CLIENTS.map((c) => modalShift(list, c.id, now - 90 * D, now, 0.5, now - 180 * D, empty, empty))),
);
done();
