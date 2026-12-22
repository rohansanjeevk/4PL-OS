// Live network flows (#833): a shipment's track in time agrees with the globe's whereIs, trails end where the
// shipment is and reach back no further than asked, waiting between legs draws no trail, road legs follow a routed
// path where given, delivery ends the track, the window keeps only tracks that move in it, the counts split moving
// from waiting and say when a time is after the clock (expected), and a planned trip runs stop to stop.
import { ok, done } from './_ok';
import { flowCount, headAt, shipmentTrack, trailAt, tripTrack, windowTracks, evenTimes, km } from '../../src/kernel/flows';
import { whereIs } from '../../src/kernel/geo';
import { laneKey, toLonLat } from '../../src/kernel/netmap';
import type { Mode, ShipmentState } from '../../src/kernel/types';

const H = 36e5;
const T0 = Date.UTC(2026, 11, 1);
// legs: [from, to, mode, depart hour, arrive hour]
const ship = (id: string, legs: [string, string, Mode, number, number][], opts: { delivered?: number } = {}) =>
  ({
    id,
    plan: { ref: `REF-${id}`, clientId: 'C1' },
    legs: legs.map(([from, to, mode, a, b], i) => ({
      seq: i + 1,
      from,
      to,
      mode,
      milestones: [
        { code: 'DEPARTED', locationId: from, plannedAt: T0 + a * H, act: T0 + a * H },
        { code: 'ARRIVED', locationId: to, plannedAt: T0 + b * H },
      ],
    })),
    plannedEta: 0,
    predictedEta: 0,
    actualDelivery: opts.delivered,
    driftH: 0,
    modes: legs.map((l) => l[2]),
  }) as unknown as ShipmentState;

const s = ship('A', [
  ['PNQ', 'INNSA', 'road', 0, 6],
  ['INNSA', 'NLRTM', 'ocean', 24, 24 + 20 * 24],
]);
const tr = shipmentTrack(s)!;
ok('a shipment with legs between known places has a track', !!tr && tr.segs.length === 2, String(tr?.segs.length));
ok('the track starts when it leaves and ends when the last leg arrives', tr.start === T0 && tr.end === T0 + (24 + 480) * H);

// agrees with the globe at many moments on the sea leg
let worst = 0;
for (let h = 30; h < 500; h += 37) {
  const t = T0 + h * H;
  const a = headAt(tr, t)!;
  const w = whereIs(s, t)!;
  const [lon, lat] = toLonLat(w.pos);
  worst = Math.max(worst, km([a.lon, a.lat], [lon, lat]));
}
ok('on a sea leg the track puts the shipment where the globe does (within 25 km)', worst < 25, `${Math.round(worst)} km`);

const wait = headAt(tr, T0 + 12 * H)!;
ok('between legs it waits at the handover port', !wait.moving && wait.from === 'INNSA' && wait.mode === 'ocean');
ok('waiting draws no trail', trailAt(tr, T0 + 12 * H, 6 * H) === null);
ok('before it leaves there is no position', headAt(tr, T0 - H) === null && trailAt(tr, T0 - H, H) === null);

const t = T0 + 200 * H;
const trail = trailAt(tr, t, 24 * H)!;
const head = headAt(tr, t)!;
const endPt = trail.path[trail.path.length - 1];
ok('a trail ends where the shipment is', km(endPt, [head.lon, head.lat]) < 0.01);
ok('a trail reaches back no further than asked', trail.times[0] >= t - 24 * H - 1 && trail.times[trail.times.length - 1] === t);
ok('trail times rise', trail.times.every((x, i) => i === 0 || x >= trail.times[i - 1]));
ok('a trail just after leaving starts at the port', (() => {
  const tt = trailAt(tr, T0 + 25 * H, 48 * H)!;
  return tt.times[0] === T0 + 24 * H;
})());

// road legs on the road network
const road: [number, number][] = [[73.86, 18.52], [73.5, 18.8], [73.2, 18.9], [72.95, 18.95]];
const tr2 = shipmentTrack(s, 'onTime', { [laneKey('PNQ', 'INNSA', 'road')]: road })!;
ok('a road leg follows the routed path when one is given', tr2.segs[0].onRoads === true && tr2.segs[0].path.length === 4);
ok('along a routed path the pace is even by distance', (() => {
  const ts = evenTimes(road, 0, 100);
  const d1 = km(road[0], road[1]),
    all = d1 + km(road[1], road[2]) + km(road[2], road[3]);
  return Math.abs(ts[1] - (100 * d1) / all) < 1e-6 && ts[3] === 100;
})());

// delivery ends the track
const del = shipmentTrack(ship('B', [['PNQ', 'INNSA', 'road', 0, 6]], { delivered: T0 + 5 * H }))!;
ok('a delivered shipment stops at its delivery', del.end === T0 + 5 * H && headAt(del, T0 + 5.5 * H) === null);

// warehouse and unknown places
ok('a shipment only in a warehouse or to an unknown place has no track', shipmentTrack(ship('C', [['INNSA', 'INNSA', 'warehouse', 0, 6], ['PNQ', 'NOWHERE', 'road', 6, 9]])) === null);

// the window
const early = ship('D', [['PNQ', 'INNSA', 'road', -400, -390]]);
const air = ship('E', [['DEL', 'JFK', 'air', 100, 116]]);
const w = windowTracks([s, early, air], T0, T0 + 600 * H);
ok('the window keeps only tracks that move in it', w.qualified === 2 && w.tracks.every((x) => x.id !== 'D'));
ok('the most recently started come first', w.tracks[0].id === 'E');
const touched = windowTracks([s], T0, T0 + 600 * H, new Set(['A'])).tracks[0];
ok('a shipment a radar incident touches is drawn as heading into one', touched.status === 'disrupted');
const late = windowTracks([{ ...s, driftH: 9999 } as ShipmentState], T0, T0 + 600 * H, new Set(['A'])).tracks[0];
ok('late by its SLA comes before touched by an incident', late.status === 'late');

// counts
const c = flowCount(w.tracks, T0 + 108 * H, T0 + 50 * H);
ok('the count splits moving by mode', c.moving.ocean === 1 && c.moving.air === 1 && c.moving.road === 0 && c.waiting === 0);
ok('a time after the clock is marked expected', c.expected && !flowCount(w.tracks, T0 + 10 * H, T0 + 50 * H).expected);
ok('status counts add up to the tracks placed', c.status.onTime === 2);

// a planned trip
const trip = tripTrack('trip', [
  { path: [[73.86, 18.52], [73.0, 18.9]], from: 'PNQ', to: 'X', onRoads: true },
  { path: [[73.0, 18.9], [72.95, 18.95]], from: 'X', to: 'Y', onRoads: false },
], T0, [T0 + 2 * H, T0 + 4 * H], 30)!;
ok('a trip leaves at its time and reaches each stop at its planned time', trip.start === T0 && trip.segs[0].times[1] === T0 + 2 * H && trip.end === T0 + 4 * H);
ok('a trip stays at a stop for the service time before driving on', trip.segs[1].times[0] === T0 + 2.5 * H);
const stopped = headAt(trip, T0 + 2.2 * H)!;
ok('during the stop the truck waits at it', !stopped.moving && stopped.to === 'Y' && stopped.u === 0);

done();
