// Road transit time for trucks (#459): driving by class of road, rest stops, the night rest, city no-entry windows
// (by weekday, past midnight, by truck size), the settings projected from events with defaults as assumptions and
// sample windows kept out of Live, the matrix by class of road, and trip planning showing the wait and the later
// delivery.
import { ok, done } from './_ok';
import { DEFAULT_ROAD_TIMING, drivingMin, legTime, localAt, noEntryErrors, noEntryWait, partsText, projectRoadTime, sampleNoEntry, timingErrors, truckSize, windowsAt, type NoEntry, type RoadTiming } from '../../src/kernel/roadtime';
import { planTrips, type TripPoint } from '../../src/kernel/trips';
import { roleFor } from '../../src/kernel/roles';
import { buildGraph } from '../../scripts/gen-roads.mjs';
import { encodeRoads } from '../../scripts/roads-format.mjs';
import { decodeRoads, roadMatrix, roadMatrixByClass, roadRoute } from '../../src/kernel/roads';

const E = (x: object[]) => x as { type: string; recordedAt?: number }[];
const ist = (y: number, m: number, d: number, h: number, mi = 0) => Date.UTC(y, m - 1, d, h, mi) - 5.5 * 36e5;
const T: RoadTiming = { ...DEFAULT_ROAD_TIMING, kmh: { motorway: 50, trunk: 40, primary: 30, secondary: 20, estimated: 20 }, driveH: 4, stopMin: 30 };
const MIN = 6e4;

// driving by class
ok('driving time is km over speed for each class of road', Math.abs(drivingMin({ motorway: 100, primary: 30, estimated: 10 }, T) - (120 + 60 + 30)) < 1e-9);
ok('the defaults are valid and labelled as assumptions', timingErrors(DEFAULT_ROAD_TIMING).length === 0 && projectRoadTime([], { live: true }).assumed);

// rest stops
const mon6 = ist(2026, 12, 21, 6); // a Monday
const long = legTime(mon6, { trunk: 400 }, T); // 10 h driving
ok('a stop after every 4 hours of driving: two stops on a 10-hour drive', long.driveMin === 600 && long.stopMin === 60, `${long.stopMin}`);
ok('arrival is driving plus stops', long.arriveAt === mon6 + 660 * MIN && long.waitMin === 0);
const exact4 = legTime(mon6, { trunk: 160 }, T);
ok('no stop at the end of a drive of exactly 4 hours', exact4.stopMin === 0 && exact4.drivenH === 4);
const carry = legTime(mon6, { trunk: 40 }, T, { drivenH: 3.5 });
ok('hours already driven carry into the next leg', carry.stopMin === 30);

// night rest
const night: RoadTiming = { ...T, nightRest: true, nightFrom: 23, nightTo: 5 };
const late = legTime(ist(2026, 12, 21, 21), { trunk: 160 }, night); // 4 h from 21:00: 2 h, rest 23-05, 2 h
ok('no driving in the night rest: the truck waits until it ends', late.restMin === 360 && late.arriveAt === ist(2026, 12, 22, 7), `${late.restMin} ${new Date(late.arriveAt).toISOString()}`);
ok('starting inside the night rest waits first', legTime(ist(2026, 12, 22, 2), { trunk: 40 }, night).restMin === 180);

// local time
ok('local time in India: minute of day and weekday', localAt(mon6).min === 360 && localAt(mon6).day === 1);

// no-entry windows
const base = { source: 'test', checkedAt: 0 };
const mumbai: NoEntry = { id: 'mum', city: 'Mumbai', lat: 19.04, lon: 72.86, km: 22, days: [1, 2, 3, 4, 5, 6, 7], from: '07:00', to: '23:00', vehicles: ['medium', 'heavy'], ...base };
const weekdays: NoEntry = { id: 'wd', city: 'Pune', places: ['PUN'], days: [1, 2, 3, 4, 5], from: '08:00', to: '11:00', vehicles: ['heavy'], ...base };
const overnight: NoEntry = { id: 'on', city: 'X', places: ['X'], days: [1], from: '22:00', to: '06:00', vehicles: ['heavy'], ...base };
ok('a window is valid with a centre and radius, or places', noEntryErrors(mumbai).length === 0 && noEntryErrors(weekdays).length === 0);
ok('a window needs places or a centre, days, hours, sizes and a source', noEntryErrors({ ...mumbai, lat: undefined, days: [], from: '7', vehicles: [], source: '' }).length === 5);
const w = noEntryWait(ist(2026, 12, 21, 10), [mumbai]);
ok('arriving at 10:00 inside 07:00-23:00 waits until 23:00', w?.until === ist(2026, 12, 21, 23));
ok('arriving at 23:30 does not wait', noEntryWait(ist(2026, 12, 21, 23, 30), [mumbai]) === null);
ok('a weekday-only window holds on Monday, not on Sunday', noEntryWait(ist(2026, 12, 21, 9), [weekdays]) != null && noEntryWait(ist(2026, 12, 27, 9), [weekdays]) === null);
ok('a window past midnight holds into the next morning', noEntryWait(ist(2026, 12, 22, 3), [overnight])?.until === ist(2026, 12, 22, 6) && noEntryWait(ist(2026, 12, 21, 23), [overnight])?.until === ist(2026, 12, 22, 6));
ok('it starts only on its own days', noEntryWait(ist(2026, 12, 22, 23), [overnight]) === null);
ok('truck sizes from payload', truckSize(2500) === 'light' && truckSize(7000) === 'medium' && truckSize(15000) === 'heavy');
const andheri = { id: 'AND', lat: 19.12, lon: 72.85 };
ok('a window covers places within its radius for the sizes it names', windowsAt([mumbai], andheri, 'heavy').length === 1 && windowsAt([mumbai], andheri, 'light').length === 0 && windowsAt([mumbai], { id: 'PUN', lat: 18.52, lon: 73.86 }, 'heavy').length === 0);
const leg = legTime(ist(2026, 12, 21, 6), { trunk: 120 }, T, { windows: [mumbai] });
ok('a leg reaching the city in its window shows the wait apart from the driving', leg.reachAt === ist(2026, 12, 21, 9) && leg.arriveAt === ist(2026, 12, 21, 23) && leg.waitMin === 840 && leg.waitFor?.city === 'Mumbai');
ok('the parts in words', partsText(leg) === '3 h driving, 14 h waiting for Mumbai no-entry hours', partsText(leg));

// projection
const t2: RoadTiming = { ...DEFAULT_ROAD_TIMING, driveH: 3 };
const evs = E([
  { type: 'ROAD_TIMING_SET', timing: t2, recordedAt: 1 },
  { type: 'ROAD_TIMING_SET', timing: { ...t2, driveH: 99 }, recordedAt: 2 }, // refused
  { type: 'NO_ENTRY_SET', window: mumbai, recordedAt: 3 },
  ...sampleNoEntry(0).map((x, i) => ({ type: 'NO_ENTRY_SET', window: x, recordedAt: 4 + i })),
  { type: 'NO_ENTRY_SET', window: weekdays, recordedAt: 20 },
  { type: 'NO_ENTRY_SET', window: weekdays, removed: true, recordedAt: 21 },
]);
const live = projectRoadTime(evs, { live: true });
const sand = projectRoadTime(evs, { live: false });
ok('the latest valid timing is used and is no longer an assumption', live.timing.driveH === 3 && !live.assumed);
ok('sample windows are kept out of Live and shown in the sandbox', live.windows.length === 1 && sand.windows.length === 1 + sampleNoEntry(0).length && sand.windows.some((x) => x.sample));
ok('a removed window is gone', !live.windows.some((x) => x.id === 'wd'));
ok('only an admin sets speeds and no-entry hours', roleFor('ROAD_TIMING_SET') === 'admin' && roleFor('NO_ENTRY_SET') === 'admin');

// the matrix by class of road agrees with routing
const line = (hw: string, ...pts: [number, number][]) => ({ geometry: { type: 'LineString', coordinates: pts.map(([la, lo]) => [lo, la] as [number, number]) }, properties: { highway: hw } });
const g0 = buildGraph([line('trunk', [19.0, 72.5], [19.0, 72.75], [19.0, 73.0]), line('trunk', [19.0, 73.0], [19.0, 73.25], [19.0, 73.5]), line('primary', [18.5, 73.0], [18.75, 73.0], [19.0, 73.0])], { minPiece: 1 });
const g = decodeRoads(encodeRoads(g0.nodes, g0.edges, {}));
const ps = [{ lat: 19.0, lon: 72.5 }, { lat: 18.5, lon: 73.0 }, { lat: 19.02, lon: 73.5 }];
const mc = roadMatrixByClass(g, ps);
const mk = roadMatrix(g, ps);
const r01 = roadRoute(g, ps[0], ps[1]);
ok('the matrix gives km by class, as the route does', Math.abs((mc[0][1]!.byClass.trunk ?? 0) - (r01.byClass.trunk ?? 0)) < 0.01 && Math.abs((mc[0][1]!.byClass.primary ?? 0) - (r01.byClass.primary ?? 0)) < 0.01);
ok('the km matrix is unchanged', Math.abs(mk[0][1]! - mc[0][1]!.km) < 1e-9 && Math.abs(mk[0][1]! - r01.km) < 0.01);
ok('snapped ends are estimated', (mc[0][2]!.byClass.estimated ?? 0) > 1);

// trip planning with road time: a heavy truck reaching Mumbai in its window waits, and the stop is late
const pts: TripPoint[] = [
  { id: 'DC', lat: 18.52, lon: 73.86 }, // Pune
  { id: 'AND', lat: 19.12, lon: 72.85 }, // inside the Mumbai window
];
const depart = ist(2026, 12, 21, 6);
const order = { id: 'o1', ref: 'PO-1', destination: 'AND', weightKg: 12000, volumeCbm: 40, readyAt: depart, requiredAt: ist(2026, 12, 21, 18) };
const set = { departAt: depart, speedKmh: 40, serviceMin: 45, timing: T, timingAssumed: false, noEntry: [mumbai] };
const p = planTrips('DC', [order], pts, set, undefined, { 'AND|DC': 160 }, 'routed', undefined, { 'AND|DC': { trunk: 150, estimated: 10 } });
const stop = p.trips[0].stops[0];
ok('the trip arriving during the no-entry window shows the wait and the later delivery', stop.parts?.waitMin! > 0 && stop.arriveAt === ist(2026, 12, 21, 23) && stop.parts?.reachAt! < stop.arriveAt && stop.late);
ok('driving comes from the km on each class of road', Math.abs(stop.parts!.driveMin - (150 / 40 + 10 / 20) * 60) < 1e-6);
ok('the plan states its assumptions as estimates', /Times are estimates/.test(p.timingNote ?? '') && /1 city no-entry window/.test(p.timingNote ?? ''));
const light = planTrips('DC', [{ ...order, weightKg: 2000, volumeCbm: 10 }], pts, set, undefined, { 'AND|DC': 160 }, 'routed', undefined, { 'AND|DC': { trunk: 150, estimated: 10 } });
ok('a light truck the window does not name delivers the same morning', light.trips[0].stops[0].parts?.waitMin === 0 && !light.trips[0].stops[0].late);
const old = planTrips('DC', [order], pts, { departAt: depart, speedKmh: 40, serviceMin: 45 }, undefined, { 'AND|DC': 160 });
ok('without road time the plan keeps one speed and no parts', !old.trips[0].stops[0].parts && old.trips[0].stops[0].arriveAt === depart + 4 * 36e5 && !old.timingNote);
done();
