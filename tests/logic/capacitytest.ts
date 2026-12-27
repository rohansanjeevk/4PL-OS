// Capacity limits on recovery moves: each move takes up a named resource, the plan never uses more than is
// available, moves left out for capacity are listed, and capacity entered for an incident replaces the default.
import './_clock'; // the room needs a move worth making, which depends on the sample world's date
import { ok, done } from './_ok';
import { buildPanel, resetPanel } from '../../src/kernel/panel';
import { ObsIndex, computeRadar } from '../../src/kernel/radar';
import { fitSteps, DEFAULT_COST } from '../../src/kernel/twin';
import { convene } from '../../src/kernel/ops';
import { candidatesFor, defaultCapacity, resourceLabel } from '../../src/kernel/mitigate';
import { LIVE_WORLD as W } from '../../src/kernel/world';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import type { ShipmentState } from '../../src/kernel/types';

const D = 864e5,
  H = 36e5;
const now = Date.now();
W.overlays = [{ id: 't1', kind: 'Port strike', loc: 'INNSA', start: now - 2 * H, end: now + 5 * D, magnitudeH: 110, createdAt: now - 2 * H }];
resetPanel();
const p = await buildPanel(now);
const own = new Map<string, ShipmentState>();
for (let i = 0; i < 140; i++) {
  const { id, plan, createdAt } = makePlan(i, 777, now);
  plan.ref = `4PL-CAP-${i}`;
  const s = project([creationEvent(id, plan, createdAt), ...script(id, plan, [], W, [])].filter((e) => e.recordedAt <= now), now).get(id);
  if (s) own.set(id, s);
}
const anyCand = [...own.values()].flatMap(candidatesFor)[0];
ok('every move names the resource it takes up', !!anyCand && anyCand.uses.length === 1 && anyCand.uses[0].resource.includes(':'));
ok('resources have plain names and assumed defaults', /Broker fast-track filings at Nhava Sheva/.test(resourceLabel('broker:INNSA')) && defaultCapacity('broker:INNSA') === 4);
const radar = computeRadar(new ObsIndex([...p.ships, ...own.values()]), [...own.values()], now);
const inc = radar.incidents.find((i) => i.loc === 'INNSA') ?? radar.incidents[0];
const M = fitSteps([...p.ships, ...own.values()], now);
const ctx = { incident: inc, incidents: radar.incidents, own, exceptions: [], model: M, cost: DEFAULT_COST, budgetInr: 1_000_000, me: 'u', ask: null };
const wide = await convene({ ...ctx, capacity: Object.fromEntries([...own.values()].flatMap(candidatesFor).flatMap((c) => c.uses.map((u) => [u.resource, 99]))) }, () => {});
ok('with ample capacity and budget the room takes several moves', wide.actions.length >= 3, String(wide.actions.length));
const busiest = [...wide.actions.reduce((m, a) => m.set(a.uses[0].resource, (m.get(a.uses[0].resource) ?? 0) + 1), new Map<string, number>())].sort((x, y) => y[1] - x[1])[0];
ok('some resource is wanted by more than one move', busiest[1] > 1, JSON.stringify(busiest));
const tight = await convene({ ...ctx, capacity: { [busiest[0]]: 1 } }, () => {});
const usedThere = tight.actions.filter((a) => a.uses.some((u) => u.resource === busiest[0])).length;
ok('capacity, not budget, is now the binding limit and is never exceeded', usedThere <= 1 && tight.resources!.find((r) => r.id === busiest[0])!.used === usedThere, `${usedThere}`);
ok('the moves left out for capacity are listed', tight.cutForCapacity!.length >= busiest[1] - 1, JSON.stringify(tight.cutForCapacity));
ok('capacity entered for the incident is marked as entered; the rest as assumed', tight.resources!.find((r) => r.id === busiest[0])!.source === 'set' && tight.resources!.filter((r) => r.id !== busiest[0]).every((r) => r.source === 'default'));
ok('no resource is used beyond its capacity anywhere', [wide, tight].every((pl) => pl.resources!.every((r) => r.used <= r.cap)));
ok('the plan says how the set was chosen and that it matches or beats greedy', !!tight.selection && tight.selection.value >= tight.selection.greedyValue && ['exact', 'best found'].includes(tight.selection.method));
ok('with a resource fully used, the plan says what one more unit is worth', tight.selection!.extra.some((x) => x.resource === busiest[0]) || tight.cutForCapacity!.length === 0);
done();
