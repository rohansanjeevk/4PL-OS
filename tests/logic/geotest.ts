// Geography for the globe (src/kernel/geo.ts): points on the sphere, sea lanes that follow straits,
// great-circle air and road legs, positions along a route, and where a shipment is at a given moment.
import { ok, done } from './_ok';
import { toV, route, pointAt, whereIs, type V3 } from '../../src/kernel/geo';
import { LOC } from '../../src/kernel/ref';

const len = (v: V3) => Math.hypot(v[0], v[1], v[2]);
const near = (a: V3, b: V3, eps: number) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < eps;
const arc = (a: V3, b: V3) => {
  const d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b));
  return Math.acos(Math.max(-1, Math.min(1, d)));
};
const at = (id: string, r = 1) => toV(LOC[id].lat, LOC[id].lon, r);

// toV
ok('toV: the equator at 0° longitude faces +z', near(toV(0, 0), [0, 0, 1], 1e-12));
ok('toV: the north pole is +y', near(toV(90, 0), [0, 1, 0], 1e-12));
ok('toV: 90° east is +x', near(toV(0, 90), [1, 0, 0], 1e-12));
ok('toV: the radius scales the point', Math.abs(len(toV(18.95, 72.95, 1.006)) - 1.006) < 1e-12);

// routes
const sea = route('CNSHA', 'INNSA', 'ocean');
ok('route: the same leg is cached', route('CNSHA', 'INNSA', 'ocean') === sea);
ok('route: starts at the origin and ends at the destination', arc(sea.pts[0], at('CNSHA')) < 0.01 && arc(sea.pts[sea.pts.length - 1], at('INNSA')) < 0.01);
ok('route: progress runs from 0 to 1 without going back', sea.cum[0] === 0 && Math.abs(sea.cum[sea.cum.length - 1] - 1) < 1e-12 && sea.cum.every((c, i) => i === 0 || c >= sea.cum[i - 1]));
ok('route: a sea lane sails round Singapore, so it is longer than the straight arc', sea.length > arc(at('CNSHA'), at('INNSA')) * 1.15, `${sea.length.toFixed(3)} vs ${arc(at('CNSHA'), at('INNSA')).toFixed(3)}`);
const passesStrait = sea.pts.some((p) => arc(p, toV(1.3, 104.3)) < 0.03);
ok('route: Shanghai to Nhava Sheva passes the Singapore Strait', passesStrait);
const back = route('INNSA', 'CNSHA', 'ocean');
ok('route: the reverse leg uses the same lane backwards', Math.abs(back.length - sea.length) / sea.length < 0.01 && back.pts.some((p) => arc(p, toV(1.3, 104.3)) < 0.03));
ok('route: ocean stays just above the surface', sea.pts.every((p) => Math.abs(len(p) - 1.004) < 1e-6));
const air = route('BOM', 'FRA', 'air');
const mid = air.pts[Math.floor(air.pts.length / 2)];
ok('route: an air leg arcs above the surface in the middle', len(mid) > 1.05 && len(air.pts[0]) < 1.01, len(mid).toFixed(3));
ok('route: an air leg follows the great circle, close to the straight arc', air.length < arc(at('BOM'), at('FRA')) * 1.2);
const road = route('INNSA', 'BHW', 'road');
ok('route: a road leg barely leaves the ground', road.pts.every((p) => len(p) < 1.02));

// pointAt
ok('pointAt: 0 and 1 are the ends', near(pointAt(sea, 0), sea.pts[0], 1e-12) && near(pointAt(sea, 1), sea.pts[sea.pts.length - 1], 1e-12));
ok('pointAt: progress outside 0..1 is clamped', near(pointAt(sea, -2), sea.pts[0], 1e-12) && near(pointAt(sea, 5), sea.pts[sea.pts.length - 1], 1e-12));
const half = pointAt(sea, 0.5);
const a0 = arc(sea.pts[0], half),
  a1 = arc(half, sea.pts[sea.pts.length - 1]);
ok('pointAt: halfway is between the ends on the route', a0 > 0 && a1 > 0 && sea.pts.some((p) => near(p, half, 0.02)));

// whereIs
const h = 3600_000;
const t0 = Date.UTC(2026, 11, 1);
const ms = (locationId: string, plannedAt: number, extra: Record<string, number> = {}) => ({ code: 'X', locationId, plannedAt, ...extra });
const ship = (o: { predictedShiftH?: number; actualDelivery?: number } = {}) =>
  ({
    id: 'S1',
    plannedEta: t0 + 300 * h,
    predictedEta: t0 + (300 + (o.predictedShiftH ?? 0)) * h,
    actualDelivery: o.actualDelivery,
    legs: [
      { seq: 1, from: 'CNSHA', to: 'INNSA', mode: 'ocean', status: 'active', milestones: [ms('CNSHA', t0), ms('CNSHA', t0 + 24 * h), ms('INNSA', t0 + 264 * h)] },
      { seq: 2, from: 'INNSA', to: 'BHW', mode: 'road', status: 'planned', milestones: [ms('INNSA', t0 + 280 * h), ms('BHW', t0 + 300 * h)] },
    ],
  }) as any;
ok('whereIs: before the first milestone, nowhere', whereIs(ship(), t0 - h) === null);
const waiting = whereIs(ship(), t0 + 10 * h);
ok('whereIs: before departure, waiting at the origin', !!waiting && !waiting.moving && waiting.loc === 'CNSHA' && waiting.legSeq === 1);
const sailing = whereIs(ship(), t0 + 144 * h);
ok('whereIs: mid-voyage, moving on the sea lane halfway', !!sailing && sailing.moving && sailing.mode === 'ocean' && Math.abs(sailing.u - 0.5) < 1e-9 && sailing.route === sea, JSON.stringify(sailing && { u: sailing.u }));
const handover = whereIs(ship(), t0 + 270 * h);
ok('whereIs: between legs, waiting at the handover port', !!handover && !handover.moving && handover.loc === 'INNSA' && handover.legSeq === 2);
const trucking = whereIs(ship(), t0 + 290 * h);
ok('whereIs: on the road leg', !!trucking && trucking.moving && trucking.mode === 'road' && trucking.legSeq === 2);
ok('whereIs: after delivery, nowhere', whereIs(ship({ actualDelivery: t0 + 299 * h }), t0 + 299.5 * h) === null);
const late = whereIs(ship({ predictedShiftH: 24 }), t0 + 10 * h + 24 * h);
ok('whereIs: planned times carry the predicted delay', !!late && !late.moving && late.loc === 'CNSHA');
const actual = ship();
actual.legs[0].milestones[1].act = t0 + 48 * h;
const stillThere = whereIs(actual, t0 + 30 * h);
ok('whereIs: an actual time beats the plan', !!stillThere && !stillThere.moving && stillThere.loc === 'CNSHA');

done();
