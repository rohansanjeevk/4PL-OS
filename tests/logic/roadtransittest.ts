// Road transit times (#459): speed by class of road, rest stops, the night rest option, and waiting for a city
// no-entry window, each in parts with a range and its assumptions; the figures and windows are admin-set events;
// trip planning and the promise-date check use the same estimate.
import { ok, done } from './_ok';
import {
  DEFAULT_ROAD_TRANSIT,
  SAMPLE_NO_ENTRY_WINDOWS,
  entryAt,
  estimateRoadTransit,
  noEntryErrors,
  projectRoadTransit,
  readNoEntryCsv,
  roadTransitErrors,
  windowText,
  type NoEntryWindow,
  type RoadTransitSettings,
} from '../../src/kernel/roadtransit';
import { planTrips } from '../../src/kernel/trips';
import { roadEstimateForShipment } from '../../src/kernel/promise';
import { allows } from '../../src/kernel/roles';
import type { ShipmentState } from '../../src/kernel/types';

const H = 36e5;
/** a time in India on a December 2026 day (21 Dec 2026 is a Monday) */
const ist = (day: number, hour: number, min = 0) => Date.UTC(2026, 11, day, hour, min) - 5.5 * H;
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const noNight: RoadTransitSettings = { ...DEFAULT_ROAD_TRANSIT, nightRest: { ...DEFAULT_ROAD_TRANSIT.nightRest, enabled: false } };

// ---------- driving: speed by class of road ----------
const byClass = estimateRoadTransit({ departAt: ist(21, 6), byClass: { motorway: 110, secondary: 56 } });
ok('driving time is km at each class speed', near(byClass.drivingH, 110 / 55 + 56 / 28) && near(byClass.totalH, 4), `${byClass.drivingH} h`);
ok('no stop is taken at the exact moment of arrival', byClass.stops === 0 && byClass.stopH === 0);
ok('km with no class go at the estimated speed', near(estimateRoadTransit({ departAt: ist(21, 6), km: 70 }).drivingH, 2));
ok('a faster road class is faster for the same km', estimateRoadTransit({ departAt: ist(21, 6), byClass: { motorway: 110 } }).drivingH < estimateRoadTransit({ departAt: ist(21, 6), byClass: { secondary: 110 } }).drivingH);

// ---------- rest stops ----------
const stops = estimateRoadTransit({ departAt: ist(21, 6), km: 350, settings: noNight });
ok('a stop every few driving hours', stops.stops === 2 && near(stops.stopH, 1) && near(stops.drivingH, 10) && near(stops.totalH, 11), `${stops.stops} stops, ${stops.totalH} h`);
ok('the parts add up to the total', near(stops.parts.reduce((a, p) => a + p.h, 0), stops.totalH));
const carried = estimateRoadTransit({ departAt: ist(21, 6), km: 70, settings: noNight, sinceStopH: 3 });
ok('driving since the last stop carries into the next leg', carried.stops === 1 && near(carried.totalH, 2.5));

// ---------- night rest ----------
const night = estimateRoadTransit({ departAt: ist(21, 6), km: 420 });
ok('the night rest option rests after its driving hours', night.nightRests === 1 && near(night.nightRestH, 8) && night.stops === 2 && near(night.totalH, 12 + 1 + 8), `${night.totalH} h`);
const nightOff = estimateRoadTransit({ departAt: ist(21, 6), km: 420, settings: noNight });
ok('with the night rest off there is none', nightOff.nightRests === 0 && nightOff.nightRestH === 0 && nightOff.totalH < night.totalH);
ok('the night part says when it is switched off', /switched off/.test(nightOff.parts.find((p) => p.key === 'night')!.how));

// ---------- waiting for the entry window ----------
const bomWindow: NoEntryWindow = { id: 'w1', placeId: 'BOM', days: [1, 2, 3, 4, 5, 6], startMin: 8 * 60, endMin: 11 * 60, sizes: ['medium', 'large'] };
const wait = estimateRoadTransit({ departAt: ist(21, 6), km: 105, placeId: 'BOM', windows: [bomWindow], vehicleKg: 9000 });
ok('arriving inside a no-entry window waits for it to end', near(wait.waitH, 2) && wait.reachAt === ist(21, 9) && wait.arriveAt === ist(21, 11), `reach ${new Date(wait.reachAt).toISOString()}, arrive ${new Date(wait.arriveAt).toISOString()}`);
ok('the delivery is later by the wait, and the wait is a named part', wait.arriveAt - wait.reachAt === 2 * H && near(wait.parts.find((p) => p.key === 'waiting')!.h, 2) && wait.waitedFor.join() === 'w1');
ok('a vehicle size the window does not cover does not wait', estimateRoadTransit({ departAt: ist(21, 6), km: 105, placeId: 'BOM', windows: [bomWindow], vehicleKg: 1000 }).waitH === 0);
ok('a day the window does not cover does not wait', estimateRoadTransit({ departAt: ist(20, 6), km: 105, placeId: 'BOM', windows: [bomWindow], vehicleKg: 9000 }).waitH === 0);
ok('arriving after the window does not wait', estimateRoadTransit({ departAt: ist(21, 9), km: 105, placeId: 'BOM', windows: [bomWindow], vehicleKg: 9000 }).waitH === 0);
const wrap: NoEntryWindow = { id: 'w2', placeId: 'BOM', days: [1], startMin: 22 * 60, endMin: 2 * 60, sizes: [] };
ok('a window past midnight waits into the next day', entryAt(ist(21, 23), [wrap]) === ist(22, 2) && entryAt(ist(22, 1), [wrap]) === ist(22, 2) && entryAt(ist(22, 3), [wrap]) === ist(22, 3));
ok('windows that follow straight on are waited out together', entryAt(ist(21, 9), [bomWindow, { ...bomWindow, id: 'w3', startMin: 11 * 60, endMin: 13 * 60 }]) === ist(21, 13));

// ---------- it says it is an estimate, with its range and assumptions (rules 9 and 10) ----------
const ranged = estimateRoadTransit({ departAt: ist(21, 6), km: 350, settings: noNight });
ok('the estimate carries a range either side', ranged.rangeH[0] < ranged.totalH && ranged.totalH < ranged.rangeH[1] && ranged.rangeArriveAt[0] < ranged.arriveAt && ranged.arriveAt < ranged.rangeArriveAt[1]);
ok('a window can absorb the range: faster or slower, entry still opens at the same time', wait.rangeArriveAt[0] === wait.arriveAt && wait.rangeArriveAt[1] === wait.arriveAt);
ok('the assumptions name the defaults as assumptions', /Estimate, not a measured time/.test(wait.assumptions[0]) && /stated defaults, assumptions/.test(wait.assumptions[0]));
ok('the windows are never presented as current law', /not a statement of current law/.test(wait.assumptions[2]));
ok('no window on record is said, not read as unrestricted', /not a statement that entry is unrestricted/.test(estimateRoadTransit({ departAt: ist(21, 6), km: 70, placeId: 'BOM' }).assumptions[2]));
const sampleWait = estimateRoadTransit({ departAt: ist(21, 6), km: 105, placeId: 'BOM', windows: SAMPLE_NO_ENTRY_WINDOWS, vehicleKg: 9000 });
ok('a sample window is labelled sample where it makes a truck wait', sampleWait.waitH > 0 && /sample/.test(sampleWait.parts.find((p) => p.key === 'waiting')!.how) && /sample/.test(sampleWait.assumptions[2]));
ok('the sample set is labelled sample throughout', SAMPLE_NO_ENTRY_WINDOWS.every((w) => w.sample && /sample/.test(windowText(w)) && !noEntryErrors(w).length));

// ---------- admin-set figures and windows, recorded as events ----------
let k = 0;
const E = (x: object) => ({ type: '', actor: 'admin-1', recordedAt: ist(21, 6) + k++, ...x }) as never;
const mine: RoadTransitSettings = { ...DEFAULT_ROAD_TRANSIT, speedKmh: { ...DEFAULT_ROAD_TRANSIT.speedKmh, motorway: 60 }, stopEveryH: 3 };
const st = projectRoadTransit([
  E({ type: 'ROAD_TRANSIT_SET', settings: mine }),
  E({ type: 'ROAD_TRANSIT_SET', settings: { ...mine, stopEveryH: 99 } }),
  E({ type: 'CITY_NO_ENTRY_SET', windows: [bomWindow], via: 'Typed in' }),
  E({ type: 'CITY_NO_ENTRY_SET', windows: [{ ...bomWindow, id: 'bad', placeId: 'NOWHERE' }], via: 'Typed in' }),
]);
ok('the defaults stand until an admin sets figures', projectRoadTransit([]).settings === DEFAULT_ROAD_TRANSIT && !projectRoadTransit([]).setBy);
ok('the latest valid figures win, an invalid set is ignored', st.settings.speedKmh.motorway === 60 && st.settings.stopEveryH === 3 && st.setBy === 'admin-1');
ok('windows are kept with who entered them and how', st.windows.get('w1')?.by === 'admin-1' && st.windows.get('w1')?.via === 'Typed in' && !st.windows.has('bad'));
const removed = projectRoadTransit([E({ type: 'CITY_NO_ENTRY_SET', windows: [bomWindow], via: 'Typed in' }), E({ type: 'CITY_NO_ENTRY_SET', windows: [], removed: ['w1'], via: 'Removed' })]);
ok('a removed window is gone', removed.windows.size === 0);
ok('figures and windows are admin-only', allows('admin', 'ROAD_TRANSIT_SET') && !allows('contributor', 'ROAD_TRANSIT_SET') && allows('admin', 'CITY_NO_ENTRY_SET') && !allows('contributor', 'CITY_NO_ENTRY_SET'));
ok('bad figures and windows are refused in words', roadTransitErrors({ ...mine, stopMin: -1 }).length > 0 && noEntryErrors({ ...bomWindow, startMin: 480, endMin: 480 }).length > 0);

// ---------- importing windows ----------
const csv = readNoEntryCsv('place,days,from,to,sizes,note\nBOM,Mon-Sat,08:00,11:00,medium large,desk note\nMumbai airport,Sun,22:00,02:00,all,\nNOWHERE,Mon,08:00,11:00,large,\nDEL,Funday,08:00,11:00,large,');
ok('windows import from CSV, by id or place name, past midnight too', csv.windows.length === 2 && csv.windows[0].days.join() === '1,2,3,4,5,6' && csv.windows[1].endMin === 120 && csv.windows[1].sizes.length === 0);
ok('a row that cannot be read is an error with its line, never guessed', csv.errors.length === 2 && csv.errors[0].row === 4 && csv.errors[1].row === 5);

// ---------- trip planning uses the estimate, wait and all ----------
const points = [
  { id: 'BHW', lat: 19.3, lon: 73.06 },
  { id: 'BOM', lat: 19.09, lon: 72.87 },
];
const order = { id: 'o1', ref: 'PO-1', destination: 'BOM', weightKg: 9000, volumeCbm: 30, readyAt: ist(21, 6), requiredAt: ist(21, 10, 30) };
const routed = { 'BHW|BOM': { km: 105, byClass: { estimated: 105 } } };
const plan = planTrips('BHW', [order], points, { departAt: ist(21, 6), speedKmh: 40, serviceMin: 45, transit: DEFAULT_ROAD_TRANSIT, transitAreDefaults: true, noEntry: [bomWindow] }, undefined, routed);
const stop = plan.trips[0].stops[0];
ok('a trip reaching a city in its window shows the wait and the later delivery', near(stop.waitH, 2) && stop.reachAt === ist(21, 9) && stop.arriveAt === ist(21, 11) && stop.late, `wait ${stop.waitH} h`);
ok('the trip shows its parts and the plan states the assumptions', near(plan.trips[0].waitH, 2) && near(plan.trips[0].drivingH, 3) && /estimates \(not measured times\)/.test(plan.transitNote) && /not a statement of current law/.test(plan.transitNote));
const noWindow = planTrips('BHW', [order], points, { departAt: ist(21, 6), speedKmh: 40, serviceMin: 45, transit: DEFAULT_ROAD_TRANSIT, noEntry: [] }, undefined, routed);
ok('without the window the same trip arrives earlier and on time', noWindow.trips[0].stops[0].arriveAt === ist(21, 9) && !noWindow.trips[0].stops[0].late);
const motorway = planTrips('BHW', [order], points, { departAt: ist(21, 6), speedKmh: 40, serviceMin: 45, transit: DEFAULT_ROAD_TRANSIT, noEntry: [] }, undefined, { 'BHW|BOM': { km: 110, byClass: { motorway: 110 } } });
ok('routed km by class drive at that class speed in the plan', near(motorway.trips[0].stops[0].drivingH, 2));

// ---------- the promise-date check uses the same estimate, beside the twin ----------
const ship = {
  id: 's1',
  plan: { weightKg: 9000 },
  legs: [
    {
      seq: 1,
      mode: 'road',
      from: 'BHW',
      to: 'BOM',
      milestones: [
        { code: 'PICKED_UP', plannedAt: ist(21, 6), locationId: 'BHW' },
        { code: 'DELIVERED', plannedAt: ist(21, 12), locationId: 'BOM' },
      ],
    },
  ],
} as unknown as ShipmentState;
const allDay: NoEntryWindow = { id: 'w9', placeId: 'BOM', days: [1], startMin: 0, endMin: 23 * 60 + 59, sizes: ['large'] };
const check = roadEstimateForShipment(ship, projectRoadTransit([E({ type: 'CITY_NO_ENTRY_SET', windows: [allDay], via: 'Typed in' })]), ist(21, 5));
ok('the promise check estimates the road leg still to run, wait included', !!check && check.waitH > 0 && check.arriveAt === ist(21, 23, 59) && check.legs[0].estimate.parts.length === 4);
ok('a shipment with no road leg to run has no road estimate', roadEstimateForShipment({ ...ship, legs: [] } as ShipmentState, projectRoadTransit([]), ist(21, 5)) === null);

done();
