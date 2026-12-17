// Inventory and transport together (#182): safety stock against the standard formula on worked cases, holding cost,
// lane history from delivered shipments, every option costed at the same demand, unknowns left unknown, measured and
// assumed figures kept apart, and assumptions entered per client or item.
import { ok, done } from './_ok';
import {
  zFor, safetyStock, holdingPerYear, sampleSd, mainMode, laneHistory, costLane, projectAssumptions, assumptionsFor,
  assumptionErrors, DEFAULT_ASSUMPTIONS, MIN_SHIPMENTS, unitsOf, doorToDoorD,
} from '../../src/kernel/lanecost';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';

const near = (a: number | null, b: number, tol = 1e-6) => a != null && Math.abs(a - b) <= tol;

// ---- the service-level factor ----
ok('z at 95% is 1.6449', near(zFor(0.95), 1.6448536, 1e-6), String(zFor(0.95)));
ok('z at 97.5% is 1.9600', near(zFor(0.975), 1.959964, 1e-6));
ok('z at 99% is 2.3263', near(zFor(0.99), 2.3263479, 1e-6));
ok('z at 99.9% is 3.0902 (the tail branch)', near(zFor(0.999), 3.0902323, 1e-6));
ok('z at 50% is zero', near(zFor(0.5), 0, 1e-9));
ok('z at 84.13% is about one standard deviation', near(zFor(0.841345), 1, 1e-4));
ok('z is symmetric', near(zFor(0.1), -zFor(0.9), 1e-9));
let threw = false;
try { zFor(1); } catch { threw = true; }
ok('a service level of 100% is refused, not infinite', threw);

// ---- safety stock: worked cases of SS = z × sqrt(L σd² + d² σL²) ----
ok('transit spread alone: 100 a day, 2 days spread, z 1.645 → 329 units', near(safetyStock(1.645, 100, 30, 2), 329, 1e-9));
ok('with no spread and no demand variability, no safety stock', safetyStock(1.645, 100, 30, 0, 0) === 0);
ok('both uncertain: d 50, σd 10, L 9, σL 2, z 1.65 → 1.65 × √10,900 = 172.27', near(safetyStock(1.65, 50, 9, 2, 10), 1.65 * Math.sqrt(9 * 100 + 2500 * 4), 1e-9) && near(safetyStock(1.65, 50, 9, 2, 10), 172.27, 0.01));
ok('demand uncertain only: σd 5, L 16, z 2.33 → z σd √L = 46.6', near(safetyStock(2.33, 20, 16, 0, 5), 46.6, 1e-9));
ok('doubling the transit spread doubles safety stock when demand is steady', near(safetyStock(1.645, 80, 20, 4), 2 * safetyStock(1.645, 80, 20, 2), 1e-9));
ok('a higher service level holds more stock', safetyStock(zFor(0.99), 100, 30, 2) > safetyStock(zFor(0.95), 100, 30, 2));
ok('holding 329 units worth ₹10,000 at 20% a year costs ₹6.58 lakh', holdingPerYear(329, 10000, 0.2) === 658000);
ok('sample standard deviation uses n − 1', near(sampleSd([2, 4, 4, 4, 5, 5, 7, 9]), Math.sqrt(32 / 7), 1e-12) && sampleSd([3]) === null);

// ---- lane history from delivered shipments ----
const D = 864e5, now = Date.UTC(2026, 11, 15), since = now - 180 * D;
const ms = (start: number, days: number) => [{ code: 'A', plannedAt: start, act: start }, { code: 'B', plannedAt: start + days * D, act: start + days * D }];
const mk = (i: number, o: { client?: string; origin: string; dest: string; modes: string[]; transitD: number; units?: Record<string, number> }) => {
  const start = now - 100 * D + i * D;
  const legs = o.modes.map((m, j) => ({ seq: j + 1, partyId: 'P', mode: m, from: 'x', to: 'y', details: {}, milestones: j === o.modes.length - 1 ? [{ code: 'A', plannedAt: start, act: start + D * 0.5 }, { code: 'B', plannedAt: start + o.transitD * D, act: start + o.transitD * D }] : ms(start, 0.5) }));
  return {
    id: `S${i}${o.origin}`, legs, modes: o.modes, actualDelivery: start + o.transitD * D,
    plan: { clientId: o.client ?? 'KES', origin: o.origin, destination: o.dest, weightKg: 1000, lines: o.units ? Object.entries(o.units).map(([sku, qty]) => ({ sku, qty, description: sku, needBy: 0 })) : undefined },
  } as any;
};
const ocean = Array.from({ length: 10 }, (_, i) => mk(i, { origin: 'PNQ', dest: 'DUS', modes: ['road', 'ocean'], transitD: 28 + i, units: { WM: 300, AC: 100 } }));
const air = Array.from({ length: 10 }, (_, i) => mk(i + 20, { origin: 'CHN', dest: 'DUS', modes: ['road', 'air'], transitD: 4 + (i % 3), units: { WM: 40 } }));
const other = Array.from({ length: 3 }, (_, i) => mk(i + 40, { client: 'OTH', origin: 'PNQ', dest: 'DUS', modes: ['road', 'ocean'], transitD: 30, units: { WM: 999 } }));
const ships = [...ocean, ...air, ...other];
const cost = (s: any, seq: number) => (s.modes[seq - 1] === 'ocean' ? 200000 : s.modes[seq - 1] === 'air' ? 160000 : 20000);

ok('the main mode is air or ocean when a leg uses it, road otherwise', mainMode({ modes: ['road', 'ocean', 'road'] } as any) === 'ocean' && mainMode({ modes: ['road', 'air'] } as any) === 'air' && mainMode({ modes: ['road'] } as any) === 'road' && mainMode({ modes: ['warehouse'] } as any) === null);
ok('units carried are the sum of the order lines, or one item’s', unitsOf(ocean[0]) === 400 && unitsOf(ocean[0], 'AC') === 100 && unitsOf(air[0], 'AC') === null && unitsOf({ plan: {} } as any) === null);
ok('door-to-door transit runs from the first step of the first leg to the last delivery', near(doorToDoorD(ocean[3]), 31, 1e-9));

const lanes = laneHistory(ships, since, now, cost, { clientId: 'KES' });
const lane = lanes.find((l) => l.id === 'IN>DUS')!;
ok('India to Düsseldorf is one lane with an ocean and an air option', !!lane && lane.modes.length === 2 && lane.modes.map((m) => m.mode).sort().join() === 'air,ocean', JSON.stringify(lanes.map((l) => l.id)));
const oc = lane.modes.find((m) => m.mode === 'ocean')!, ai = lane.modes.find((m) => m.mode === 'air')!;
ok('only the chosen client’s shipments count', lane.shipments === 20 && oc.origins.join() === 'PNQ' && ai.origins.join() === 'CHN');
ok('transit mean and spread come from the deliveries', near(oc.transitMeanD, 32.5, 1e-9) && near(oc.transitSdD, sampleSd(Array.from({ length: 10 }, (_, i) => 28 + i))!, 1e-9));
ok('transit shows the median with its 10th to 90th percentile', near(oc.transitP50, 32.5, 1e-9) && oc.transitP10! < oc.transitP50! && oc.transitP90! > oc.transitP50!);
ok('a shipment is priced only when every leg is, and per unit carried', oc.costPerShipmentInr === 220000 && oc.priced === 10 && near(oc.costPerUnitInr, 550, 1e-9) && ai.costPerShipmentInr === 180000 && near(ai.costPerUnitInr, 4500, 1e-9));
ok('the cost per shipment carries its range', oc.costP10 === 220000 && oc.costP90 === 220000);
ok('demand is the units the lane carried a day, across all modes', near(lane.dailyDemand, (10 * 400 + 10 * 40) / 180, 1e-9) && lane.units === 4400);

const a = { ...DEFAULT_ASSUMPTIONS, unitValueInr: 30000 };
const lc = costLane(lane, a);
const o = lc.options.find((x) => x.history.mode === 'ocean')!, x = lc.options.find((y) => y.history.mode === 'air')!;
const d = lane.dailyDemand!;
ok('every option is costed at the same demand', lc.demand === d && lc.demandFrom === 'measured');
ok('safety stock per option is the standard formula on its own transit spread', near(o.safetyStockUnits, zFor(0.95) * d * oc.transitSdD!, 1e-9) && near(x.safetyStockUnits, zFor(0.95) * d * ai.transitSdD!, 1e-9));
ok('stock in transit is demand × mean transit', near(o.inTransitUnits, d * 32.5, 1e-9) && near(x.inTransitUnits, d * ai.transitMeanD!, 1e-9));
ok('holding costs units × value × rate a year', near(o.safetyHoldingPerYearInr, o.safetyStockUnits! * 30000 * 0.2, 1e-6) && near(o.inTransitHoldingPerYearInr, o.inTransitUnits! * 30000 * 0.2, 1e-6));
ok('transport a year is demand × 365 × cost per unit', near(o.transportPerYearInr, d * 365 * 550, 1e-6) && near(x.transportPerYearInr, d * 365 * 4500, 1e-6));
ok('the total adds transport and holding, all estimates', near(o.totalPerYearInr, o.transportPerYearInr! + o.safetyHoldingPerYearInr! + o.inTransitHoldingPerYearInr!, 1e-6) && near(o.totalPerUnitInr, o.totalPerYearInr! / (d * 365), 1e-9));
ok('shipments a year follow from the units a shipment carries', near(o.shipmentsPerYear, (d * 365) / 400, 1e-9) && near(x.shipmentsPerYear, (d * 365) / 40, 1e-9));
ok('air holds less stock but costs more to move', x.safetyStockUnits! + x.inTransitUnits! < o.safetyStockUnits! + o.inTransitUnits! && x.transportPerYearInr! > o.transportPerYearInr!);
ok('the cheapest option is the lowest total', lc.cheapest === ([o, x].sort((p, q) => p.totalPerYearInr! - q.totalPerYearInr!)[0].history.mode));
const dear = costLane(lane, { ...a, unitValueInr: 5_000_000 });
ok('valuable enough stock tips the choice to air', dear.cheapest === 'air' && costLane(lane, { ...a, unitValueInr: 100 }).cheapest === 'ocean');
ok('an entered demand replaces the measured one for every option', costLane(lane, a, 50).demand === 50 && costLane(lane, a, 50).demandFrom === 'entered' && near(costLane(lane, a, 50).options[0].inTransitUnits, 50 * lc.options[0].history.transitMeanD!, 1e-9));

const noValue = costLane(lane, DEFAULT_ASSUMPTIONS);
ok('without a unit value the stock is counted but not costed, and it says so', noValue.options.every((p) => p.safetyStockUnits! > 0 && p.safetyHoldingPerYearInr === null && p.totalPerYearInr === null && p.missing.some((m) => /value of a unit/.test(m))) && noValue.cheapest === null);
const unpriced = costLane(laneHistory(ships, since, now, () => null, { clientId: 'KES' }).find((l) => l.id === 'IN>DUS')!, a);
ok('without a rate card the transport cost is unknown, not zero', unpriced.options.every((p) => p.transportPerYearInr === null && p.totalPerYearInr === null && p.missing.some((m) => /rate card/.test(m))));
const few = laneHistory(ships, since, now, cost, { clientId: 'OTH' })[0];
ok(`fewer than ${MIN_SHIPMENTS} deliveries give no spread and no safety stock`, few.modes[0].shipments === 3 && few.modes[0].transitSdD === null && costLane(few, a).options[0].safetyStockUnits === null && costLane(few, a).options[0].missing.some((m) => /too few/.test(m)));
const ac = laneHistory(ships, since, now, cost, { clientId: 'KES', sku: 'AC' }).find((l) => l.id === 'IN>DUS')!;
ok('for one item, only shipments carrying it count, and only its units', ac.modes.length === 1 && ac.modes[0].mode === 'ocean' && ac.units === 1000 && near(ac.modes[0].costPerUnitInr, 2200, 1e-9));
const noUnits = laneHistory(ships.map((s) => ({ ...s, plan: { ...s.plan, lines: undefined } })), since, now, cost, { clientId: 'KES' }).find((l) => l.id === 'IN>DUS')!;
ok('with no order lines, demand is unknown until entered', noUnits.dailyDemand === null && costLane(noUnits, a).options.every((p) => p.missing.some((m) => /demand/.test(m)) && p.safetyStockUnits === null) && costLane(noUnits, a, 10).options[0].safetyStockUnits! > 0);
ok('shipments outside the window or not delivered are left out', laneHistory(ships, now + D, now + 2 * D, cost).length === 0 && laneHistory(ships.map((s) => ({ ...s, actualDelivery: undefined })), since, now, cost).length === 0);

// ---- assumptions per client or item ----
const ev = (e: { type: string } & Record<string, unknown>, t: number) => ({ id: String(t), recordedAt: t, actor: 'u1', ...e });
const stored = projectAssumptions([
  ev({ type: 'LANE_COST_ASSUMPTIONS_SET', clientId: 'KES', unitValueInr: 30000, holdingRatePct: 24 }, 1),
  ev({ type: 'LANE_COST_ASSUMPTIONS_SET', clientId: 'KES', sku: 'AC', unitValueInr: 42000 }, 2),
  ev({ type: 'LANE_COST_ASSUMPTIONS_SET', clientId: 'OTH', serviceLevelPct: 99 }, 3),
  ev({ type: 'LANE_COST_ASSUMPTIONS_SET', clientId: 'OTH', serviceLevelPct: 98 }, 4),
  ev({ type: 'LANE_COST_ASSUMPTIONS_SET', clientId: 'ZZZ', holdingRatePct: 30 }, 5),
  ev({ type: 'LANE_COST_ASSUMPTIONS_CLEARED', clientId: 'ZZZ' }, 6),
]);
const kesAc = assumptionsFor(stored, 'KES', 'AC');
ok('an item’s own value wins over the client’s, which wins over the default', kesAc.a.unitValueInr === 42000 && kesAc.from.unitValueInr === 'item' && kesAc.a.holdingRatePct === 24 && kesAc.from.holdingRatePct === 'client' && kesAc.a.serviceLevelPct === 95 && kesAc.from.serviceLevelPct === 'default');
ok('a later record replaces an earlier one', assumptionsFor(stored, 'OTH').a.serviceLevelPct === 98);
ok('a cleared record falls back to the defaults', !stored.has('ZZZ|') && assumptionsFor(stored, 'ZZZ').a.holdingRatePct === 20);
ok('each record says who entered it and when', stored.get('KES|')!.by === 'u1' && stored.get('KES|')!.at === 1);
ok('assumptions are checked', assumptionErrors({ serviceLevelPct: 100 }).length === 1 && assumptionErrors({ holdingRatePct: -1 }).length === 1 && assumptionErrors({ unitValueInr: 0 }).length === 1 && assumptionErrors({ demandSdPerDay: -2 }).length === 1 && assumptionErrors({}, 0).length === 1 && assumptionErrors(DEFAULT_ASSUMPTIONS, 10).length === 0);
const def = OTHER_DEFINITIONS.laneTotalCost?.definition ?? '';
ok('the figure is defined once, with the formula and its assumptions', /square root/.test(def) && /assumption/.test(def) && /estimate/.test(def) && /measured/.test(def));

// ---- on the simulated network ----
const simNow = Date.UTC(2026, 11, 15, 10);
const sim: KernelEvent[] = [];
for (let i = 0; i < 300; i++) {
  const { id, plan, createdAt } = makePlan(i, 2468, simNow, 120);
  const c = creationEvent(id, plan, createdAt);
  sim.push(c);
  let st = project([c], simNow).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, simNow);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    sim.push(...due);
    st = project(sim.filter((e) => e.shipmentId === id), simNow).get(id)!;
  }
}
const simShips = [...project(sim, simNow).values()];
const simLanes = laneHistory(simShips, simNow - 180 * D, simNow, cost);
const de = simLanes.find((l) => l.fromCountry === 'IN' && l.to === 'DUS');
console.log(`     ${simLanes.length} lanes: ${simLanes.map((l) => `${l.id} ${l.modes.map((m) => `${m.mode} ${m.shipments}`).join('/')}`).join('; ')}`);
ok('the simulated network has a lane with two modes to compare', !!de && de.modes.length >= 2);
const deCost = costLane(de!, { ...DEFAULT_ASSUMPTIONS, unitValueInr: 25000 });
ok('on it, every option gets a total with transport and holding', deCost.options.every((p) => p.totalPerYearInr! > 0 && p.safetyStockUnits! > 0) && deCost.cheapest != null);
done();
