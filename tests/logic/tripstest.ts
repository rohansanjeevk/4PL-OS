// Trip planning for multi-drop road deliveries (#388): trips respect truck capacity and delivery windows, use fewer
// trucks than one per order, the small-day plan is the exact best, an approved trip is kept on its load, and the 3D
// plan loads the trip's last stop first.
import { ok, done } from './_ok';
import { planTrips, roadKm, TRIP_TRUCKS, type TripOrder, type TripPoint } from '../../src/kernel/trips';
import { stopsOf } from '../../src/kernel/pack3d';
import { projectOrders, sampleOrders } from '../../src/kernel/orders';
import { LOC } from '../../src/kernel/ref';
import { TASKS } from '../../src/kernel/work/tasks';

const H = 36e5;
const depart = Date.UTC(2026, 11, 21, 0, 30); // 06:00 in India
// a DC near Bhiwandi and customer sites around Mumbai and Pune
const pts: TripPoint[] = [
  { id: 'DC', lat: 19.3, lon: 73.06 },
  { id: 'THN', lat: 19.2, lon: 72.97 }, // Thane, ~15 km
  { id: 'VSH', lat: 19.08, lon: 73.0 }, // Vashi
  { id: 'PNV', lat: 18.99, lon: 73.12 }, // Panvel
  { id: 'PUN', lat: 18.52, lon: 73.86 }, // Pune, ~150 km
  { id: 'NSK', lat: 20.0, lon: 73.79 }, // Nashik
  { id: 'SRT', lat: 21.17, lon: 72.83 }, // Surat, ~250 km
];
let n = 0;
const o = (destination: string, kg: number, cbm: number, dueH = 24, readyH = 0): TripOrder => ({ id: `o${++n}`, ref: `PO-${n}`, destination, weightKg: kg, volumeCbm: cbm, readyAt: depart + readyH * H, requiredAt: depart + dueH * H });
const set = { departAt: depart, speedKmh: 40, serviceMin: 45 };

ok('road km is great-circle times 1.3', Math.abs(roadKm(pts[0], pts[4]) - 1.3 * 129) < 15, String(roadKm(pts[0], pts[4])));

// ---------- a small day: six orders, three nearby drops plus Pune ----------
const day = [o('THN', 800, 4), o('THN', 400, 2), o('VSH', 900, 4), o('PNV', 600, 3), o('PUN', 1200, 6), o('NSK', 1500, 7)];
const p = planTrips('DC', day, pts, set);
const capOk = p.trips.every((t) => t.kg <= t.truck.kg && t.cbm <= t.truck.cbm + 1e-9);
ok('every trip fits its truck by weight and volume', capOk);
ok('every order is on exactly one trip', p.trips.flatMap((t) => t.stops.flatMap((s) => s.orderIds)).sort().join() === day.map((x) => x.id).sort().join());
ok('fewer trucks than one per order', p.trips.length < p.baseline.trucks && p.baseline.trucks === 6, `${p.trips.length} vs ${p.baseline.trucks}`);
ok('cheaper than one per order', p.costInr < p.baseline.costInr, `${p.costInr} vs ${p.baseline.costInr}`);
ok('no stop is late on a relaxed day', p.lateStops === 0);
ok('a small day is solved exactly', p.method === 'exact');
ok('two orders for one destination are one stop', p.trips.some((t) => t.stops.some((s) => s.destination === 'THN' && s.orderIds.length === 2)));
const thanePlus = p.trips.find((t) => t.stops.some((s) => s.destination === 'THN'))!;
ok('nearby drops share a truck', thanePlus.stops.length >= 2, JSON.stringify(thanePlus.stops.map((s) => s.destination)));
ok('stops are timed: arrival after leaving, by distance and speed', p.trips.every((t) => t.stops.every((s, i) => s.arriveAt >= t.leaveAt && (i === 0 || s.arriveAt > t.stops[i - 1].arriveAt))));
ok('a trip is priced at the truck rate per km, at least its minimum', p.trips.every((t) => t.costInr === Math.round(Math.max(t.truck.min, t.truck.perKm * t.km)) || Math.abs(t.costInr - Math.max(t.truck.min, t.truck.perKm * t.km)) <= t.truck.perKm));

// ---------- windows: a tight window keeps a far drop off a shared trip ----------
const tight = [o('THN', 500, 2, 2), o('SRT', 500, 2, 24), o('VSH', 500, 2, 2)];
const pt = planTrips('DC', tight, pts, set);
const surat = pt.trips.find((t) => t.stops.some((s) => s.destination === 'SRT'))!;
ok('a join that would make a stop late is not made', pt.lateStops === 0 && !surat.stops.some((s) => s.destination === 'THN' && surat.stops.indexOf(s) > surat.stops.findIndex((x) => x.destination === 'SRT')));
const impossible = planTrips('DC', [o('SRT', 500, 2, 1)], pts, set);
ok('a stop no truck can reach in time is shown late, not dropped', impossible.lateStops === 1 && impossible.trips.length === 1 && impossible.trips[0].stops[0].late);

// ---------- capacity: a destination that outgrows the biggest truck is split; an order too big is left out ----------
const big = planTrips('DC', [o('PUN', 9000, 40), o('PUN', 9000, 40)], pts, set);
ok('two loads too big for one truck go on two trucks', big.trips.length === 2 && big.trips.every((t) => t.kg <= 15000));
const huge = planTrips('DC', [o('PUN', 20000, 70), o('THN', 300, 1)], pts, set);
ok('an order bigger than the biggest truck is left out with the reason', huge.unplaced.length === 1 && /plan it as a load of its own/.test(huge.unplaced[0].why) && huge.trips.length === 1);
ok('an order with no known destination is left out', planTrips('DC', [o('NOWHERE', 100, 1)], pts, set).unplaced[0].why.includes('no position'));
ok('the smallest truck that carries a trip is chosen', planTrips('DC', [o('THN', 300, 1)], pts, set).trips[0].truck.type === TRIP_TRUCKS[0].type);

// ---------- a bigger day: the heuristic still respects every rule ----------
const many: TripOrder[] = [];
const dests = ['THN', 'VSH', 'PNV', 'PUN', 'NSK', 'SRT'];
for (let i = 0; i < 30; i++) many.push(o(dests[i % dests.length], 300 + ((i * 397) % 2500), 1 + ((i * 7) % 9), 20 + (i % 3) * 8));
const pm = planTrips('DC', many, pts, set);
ok('a 30-order day uses the heuristic and fits every truck', pm.method === 'savings and local search' && pm.trips.every((t) => t.kg <= t.truck.kg && t.cbm <= t.truck.cbm + 1e-9));
ok('a 30-order day carries every order once', pm.trips.flatMap((t) => t.stops.flatMap((s) => s.orderIds)).length === 30);
ok('a 30-order day needs far fewer trucks than one per order', pm.trips.length < 30 && pm.costInr < pm.baseline.costInr);
ok('no more late stops than one truck per order', pm.lateStops <= pm.baseline.lateStops);

// ---------- a sandbox day: the sample orders on the domestic road lane ----------
const sample = sampleOrders(400, depart, 7).filter((x) => x.origin === 'BHW' && x.destination === 'GGN');
const sp = planTrips('BHW', sample.map((x) => ({ id: x.id, ref: x.ref, destination: x.destination, weightKg: x.weightKg, volumeCbm: x.volumeCbm, readyAt: x.readyAt, requiredAt: x.requiredAt })), [LOC.BHW, LOC.GGN].map((l) => ({ id: l.id, lat: l.lat, lon: l.lon })), { ...set, departAt: depart + 5 * 24 * H });
ok('on a sandbox day the plan uses fewer trucks than one per order', sample.length >= 3 && sp.trips.length < sp.baseline.trucks, `${sample.length} orders, ${sp.trips.length} trucks`);

// ---------- the worker task, the approved trip, and the 3D stop order ----------
ok('trip planning is a background worker task', typeof TASKS.planTrips === 'function');
// with no road network in reach (Node has no fetch of the bundled file), the task gives the same plan as planTrips
const viaTask = await TASKS.planTrips('BHW', sample.map((x) => ({ id: x.id, ref: x.ref, destination: x.destination, weightKg: x.weightKg, volumeCbm: x.volumeCbm, readyAt: x.readyAt, requiredAt: x.requiredAt })), [LOC.BHW, LOC.GGN].map((l) => ({ id: l.id, lat: l.lat, lon: l.lon })), { ...set, departAt: depart + 5 * 24 * H });
ok('the task falls back to straight line × 1.3 and says so', viaTask.km === sp.km && /straight line/.test(viaTask.distances.note), viaTask.distances.note);
const order = (id: string, destination: string, requiredAt: number) => ({ id, ref: id, destination, requiredAt, lines: [] });
const orders = [order('a', 'PUN', 5), order('b', 'THN', 9)];
ok('without a trip, stops go by the earliest required date', stopsOf(orders).map((s) => s.destination).join() === 'PUN,THN');
ok('with a trip, stops go in the trip\'s order, so the last stop loads first', stopsOf(orders, ['THN', 'PUN']).map((s) => s.destination).join() === 'THN,PUN');

const t0 = Date.UTC(2026, 11, 20);
let k = 1;
const E = (x: any) => ({ id: `e${k}`, aggregateId: 'L1', shipmentId: 'L1', occurredAt: t0 + k, recordedAt: t0 + k++, source: 'manual', actor: 'u', ...x }) as any;
const ord1 = E({ type: 'ORDER_CREATED', order: { id: 'A', ref: 'PO-A', clientId: 'KES', origin: 'BHW', destination: 'GGN', readyAt: t0, requiredAt: t0 + 5 * 24 * H, incoterm: 'DAP', lines: [], weightKg: 500, volumeCbm: 2 } });
const ord2 = E({ type: 'ORDER_CREATED', order: { id: 'B', ref: 'PO-B', clientId: 'KES', origin: 'BHW', destination: 'GGN', readyAt: t0, requiredAt: t0 + 5 * 24 * H, incoterm: 'DAP', lines: [], weightKg: 700, volumeCbm: 3 } });
const load = E({ type: 'LOAD_PLANNED', load: { id: 'L1', ref: 'LD-1', clientId: 'KES', orderIds: ['A', 'B'], laneId: 'DOM_FTL_N', equipment: { mode: 'road', type: 'Tata 407 (2.5 t)', count: 1, utilVol: 0.4, utilWt: 0.5, label: '1 × Tata 407 (2.5 t)' }, startAt: t0, simulated: true, autopilot: false } });
const trip = E({ type: 'TRIP_APPROVED', loadId: 'L1', origin: 'BHW', stops: [{ destination: 'GGN', orderIds: ['A', 'B'] }], truck: 'Tata 407 (2.5 t)', km: 1700 });
const st = projectOrders([ord1, ord2, load, trip], new Map(), t0 + 10);
ok('an approved trip is kept on its load', st.loads.get('L1')!.trip?.stops[0].orderIds.join() === 'A,B' && st.loads.get('L1')!.trip?.km === 1700);
const stray = projectOrders([ord1, ord2, load, E({ type: 'TRIP_APPROVED', loadId: 'L1', origin: 'BHW', stops: [{ destination: 'GGN', orderIds: ['Z'] }], truck: 'x', km: 1 })], new Map(), t0 + 10);
ok('a trip naming an order not on the load is ignored', !stray.loads.get('L1')!.trip);
ok('the approved load holds the trip\'s orders', st.orders.get('A')!.status === 'Planned' && st.orders.get('B')!.status === 'Planned');

done();
