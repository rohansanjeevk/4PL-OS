// Trip planning for multi-drop road deliveries (#388): which road orders leaving one site on a day go on the same
// truck, in what stop order, on which truck type. Pure and plain-data in, plain-data out, so it runs in a
// background worker (runTask('planTrips')).
//
//   drops        the orders for one destination; a destination whose goods outgrow the biggest truck is split
//   trucks       the Indian road types the load builder uses (payload, volume, rate per km and minimum charge)
//   cost         a trip is priced like a one-way road leg: the truck's rate per km to its last stop, at least its
//                minimum charge. The empty run home is not priced, as in the rate cards
//   time         the truck leaves at the departure time (or when its last order is ready) and spends the service
//                time at each stop (45 minutes unless set). Driving time is the road transit estimate (#459,
//                kernel/roadtransit.ts) when the settings carry it: speed by class of road, rest stops, the
//                night rest option, and waiting for a city no-entry window on record at the destination, each
//                shown in parts on the stop. Without it, the older one fixed speed (40 km/h unless set) stands,
//                for callers that pass none. A stop is late when the truck may enter and deliver after the
//                earliest required time of its orders
//   the plan     savings first (join two trips where it saves money and makes no stop late), then local search
//                (moving a drop to the best place in another trip; the best stop order within each trip). Up to 9
//                drops the best plan with trips of up to 6 stops is also found exactly, by trying every way of
//                splitting the drops into trips, and the better of the two is kept
//   baseline     one truck per order, each the smallest that carries it, straight to its destination
// Distances are great-circle with a road factor of 1.3, as the simulator's road legs.

import { estimateRoadTransit, vehicleSizeForKg, type ByClassKm, type NoEntryWindow, type RoadTransitSettings } from './roadtransit';

export interface TripTruck {
  type: string;
  kg: number;
  cbm: number;
  perKm: number;
  min: number;
}
/** The Indian road trucks the load builder uses (kernel/orders.ts ROAD_IN): sample rates. */
export const TRIP_TRUCKS: TripTruck[] = [
  { type: 'Tata 407 (2.5 t)', cbm: 14, kg: 2500, perKm: 28, min: 4500 },
  { type: '20 ft SXL (7 t)', cbm: 32, kg: 7000, perKm: 44, min: 7500 },
  { type: '32 ft MXL (15 t)', cbm: 62, kg: 15000, perKm: 62, min: 11000 },
];
export interface TripPoint {
  id: string;
  lat: number;
  lon: number;
}
export interface TripOrder {
  id: string;
  ref: string;
  destination: string;
  weightKg: number;
  volumeCbm: number;
  readyAt: number;
  requiredAt: number;
}
export interface TripSettings {
  /** when the trucks may leave, ms */
  departAt: number;
  /** the older one fixed speed, used only when `transit` is not given */
  speedKmh: number;
  serviceMin: number;
  /** the road transit figures (#459): speed by class, stops, night rest. Given, they replace the fixed speed */
  transit?: RoadTransitSettings;
  /** whether those figures are the stated defaults (assumptions) rather than an admin's */
  transitAreDefaults?: boolean;
  /** city no-entry windows on record, as master data; never presented as current law */
  noEntry?: NoEntryWindow[];
}
export const DEFAULT_TRIP_SETTINGS = { speedKmh: 40, serviceMin: 45 };
export interface TripStop {
  destination: string;
  orderIds: string[];
  kmFromPrev: number;
  /** when the truck reaches the place, before any no-entry wait */
  reachAt: number;
  /** when it may enter and deliver: reachAt plus the wait */
  arriveAt: number;
  dueAt: number;
  late: boolean;
  /** the transit estimate for the drive to this stop, in parts, hours (#459) */
  drivingH: number;
  stopH: number;
  nightRestH: number;
  waitH: number;
  /** the drive's total hours at speeds rangePct faster and slower */
  transitRangeH: [number, number];
  /** no-entry windows that made it wait, by id */
  waitedFor: string[];
}
export interface Trip {
  truck: TripTruck;
  stops: TripStop[];
  leaveAt: number;
  km: number;
  kg: number;
  cbm: number;
  /** 0..1 */
  fillKg: number;
  fillCbm: number;
  costInr: number;
  lateStops: number;
  /** the trip's transit estimate in parts, hours: driving, rest stops, night rest, waiting to enter */
  drivingH: number;
  stopH: number;
  nightRestH: number;
  waitH: number;
}
export interface TripPlan {
  origin: string;
  trips: Trip[];
  km: number;
  costInr: number;
  lateStops: number;
  /** one truck per order */
  baseline: { trucks: number; km: number; costInr: number; lateStops: number };
  method: 'exact' | 'savings and local search';
  /** orders no truck carries on its own: they need a load of more than one truck */
  unplaced: { orderId: string; why: string }[];
  settings: TripSettings;
  /** how the distances were found: pairs routed on the road network, and pairs estimated as straight line × 1.3 */
  distances: { routed: number; estimated: number; note: string };
  /** how the driving times were estimated, with their assumptions (#459); an estimate, not a measured time */
  transitNote: string;
}

const ROAD = 1.3;
export function roadKm(a: TripPoint, b: TripPoint): number {
  const r = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x)) * ROAD;
}

interface Drop {
  key: number;
  destination: string;
  orderIds: string[];
  kg: number;
  cbm: number;
  readyAt: number;
  dueAt: number;
}

const smallestFor = (kg: number, cbm: number, trucks: TripTruck[]) => trucks.filter((t) => t.kg >= kg - 1e-9 && t.cbm >= cbm - 1e-9).sort((a, b) => a.kg - b.kg || a.cbm - b.cbm)[0];

/** Drops: the orders per destination, split where they outgrow the biggest truck. */
function dropsOf(orders: TripOrder[], big: TripTruck, unplaced: TripPlan['unplaced']): Drop[] {
  const by = new Map<string, TripOrder[]>();
  for (const o of orders) {
    if (o.weightKg > big.kg || o.volumeCbm > big.cbm) {
      unplaced.push({ orderId: o.id, why: `more than one ${big.type} carries (${Math.round(o.weightKg).toLocaleString('en-IN')} kg, ${o.volumeCbm.toFixed(1)} cbm): plan it as a load of its own` });
      continue;
    }
    by.set(o.destination, [...(by.get(o.destination) ?? []), o]);
  }
  const out: Drop[] = [];
  for (const [destination, list] of [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    let cur: Drop | null = null;
    for (const o of [...list].sort((a, b) => a.requiredAt - b.requiredAt || a.id.localeCompare(b.id))) {
      if (!cur || cur.kg + o.weightKg > big.kg || cur.cbm + o.volumeCbm > big.cbm) {
        cur = { key: out.length, destination, orderIds: [], kg: 0, cbm: 0, readyAt: 0, dueAt: Infinity };
        out.push(cur);
      }
      cur.orderIds.push(o.id);
      cur.kg += o.weightKg;
      cur.cbm += o.volumeCbm;
      cur.readyAt = Math.max(cur.readyAt, o.readyAt);
      cur.dueAt = Math.min(cur.dueAt, o.requiredAt);
    }
  }
  return out;
}

interface Ctx {
  origin: TripPoint;
  pts: Map<string, TripPoint>;
  set: TripSettings;
  trucks: TripTruck[];
  d: (a: string, b: string) => number;
  /** km and, where the road network routed it, km by class of road */
  leg: (a: string, b: string) => { km: number; byClass?: ByClassKm };
}

/** Price and time one trip with the drops in this order; null if no truck carries them. */
function evalRoute(route: Drop[], c: Ctx): Trip | null {
  const kg = route.reduce((a, x) => a + x.kg, 0);
  const cbm = route.reduce((a, x) => a + x.cbm, 0);
  const truck = smallestFor(kg, cbm, c.trucks);
  if (!truck) return null;
  const leaveAt = Math.max(c.set.departAt, ...route.map((x) => x.readyAt));
  let t = leaveAt;
  let at = c.origin.id;
  let km = 0;
  const stops: TripStop[] = [];
  // driving since the last rest stop and night rest, carried from leg to leg of the trip (#459)
  let sinceStopH = 0,
    sinceNightH = 0;
  for (const x of route) {
    const leg = c.leg(at, x.destination);
    km += leg.km;
    const samePlace = at === x.destination && stops.length > 0;
    let stop: TripStop;
    if (c.set.transit && !samePlace) {
      const e = estimateRoadTransit({
        departAt: t,
        km: leg.km,
        byClass: leg.byClass,
        settings: c.set.transit,
        settingsAreDefaults: c.set.transitAreDefaults,
        placeId: x.destination,
        windows: c.set.noEntry ?? [],
        vehicleSize: vehicleSizeForKg(truck.kg),
        sinceStopH,
        sinceNightH,
      });
      sinceStopH = e.endState.sinceStopH;
      sinceNightH = e.endState.sinceNightH;
      stop = {
        destination: x.destination,
        orderIds: x.orderIds,
        kmFromPrev: Math.round(leg.km),
        reachAt: e.reachAt,
        arriveAt: e.arriveAt,
        dueAt: x.dueAt,
        late: e.arriveAt > x.dueAt,
        drivingH: e.drivingH,
        stopH: e.stopH,
        nightRestH: e.nightRestH,
        waitH: e.waitH,
        transitRangeH: e.rangeH,
        waitedFor: e.waitedFor,
      };
      t = e.arriveAt;
    } else {
      const drivingH = samePlace ? 0 : leg.km / c.set.speedKmh;
      t += drivingH * 36e5;
      stop = { destination: x.destination, orderIds: x.orderIds, kmFromPrev: Math.round(leg.km), reachAt: t, arriveAt: t, dueAt: x.dueAt, late: t > x.dueAt, drivingH, stopH: 0, nightRestH: 0, waitH: 0, transitRangeH: [drivingH, drivingH], waitedFor: [] };
    }
    stops.push(stop);
    // two drops for one destination in a row are one stop for the driver: no second service time
    if (!samePlace) {
      t += c.set.serviceMin * 6e4;
      // a service stop at least as long as a rest stop counts as the rest stop
      if (c.set.transit && c.set.serviceMin >= c.set.transit.stopMin) sinceStopH = 0;
    }
    at = x.destination;
  }
  // two drops for one destination in a row are one stop for the driver: no second service time
  const merged: TripStop[] = [];
  for (const s of stops) {
    const prev = merged[merged.length - 1];
    if (prev && prev.destination === s.destination) {
      prev.orderIds = [...prev.orderIds, ...s.orderIds];
      prev.dueAt = Math.min(prev.dueAt, s.dueAt);
      prev.late = prev.arriveAt > prev.dueAt;
    } else merged.push({ ...s });
  }
  const costInr = Math.round(Math.max(truck.min, truck.perKm * km));
  const part = (k: 'drivingH' | 'stopH' | 'nightRestH' | 'waitH') => merged.reduce((a, s) => a + s[k], 0);
  return {
    truck,
    stops: merged,
    leaveAt,
    km: Math.round(km),
    kg: Math.round(kg),
    cbm: Math.round(cbm * 10) / 10,
    fillKg: kg / truck.kg,
    fillCbm: cbm / truck.cbm,
    costInr,
    lateStops: merged.filter((s) => s.late).length,
    drivingH: part('drivingH'),
    stopH: part('stopH'),
    nightRestH: part('nightRestH'),
    waitH: part('waitH'),
  };
}

/** The cheapest stop order for a trip: every order up to 7 drops, else nearest first improved by swapping pairs. Fewer late stops first. */
function bestOrder(route: Drop[], c: Ctx): { route: Drop[]; trip: Trip } | null {
  const better = (a: Trip, b: Trip | null) => !b || a.lateStops < b.lateStops || (a.lateStops === b.lateStops && a.costInr < b.costInr) || (a.lateStops === b.lateStops && a.costInr === b.costInr && a.km < b.km);
  let best: { route: Drop[]; trip: Trip } | null = null;
  if (route.length <= 7) {
    const perm = (rest: Drop[], acc: Drop[]) => {
      if (!rest.length) {
        const t = evalRoute(acc, c);
        if (t && better(t, best?.trip ?? null)) best = { route: acc, trip: t };
        return;
      }
      for (let i = 0; i < rest.length; i++) perm([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, rest[i]]);
    };
    perm(route, []);
    return best;
  }
  // nearest first, then 2-opt
  const left = [...route];
  const seq: Drop[] = [];
  let at = c.origin.id;
  while (left.length) {
    left.sort((a, b) => c.d(at, a.destination) - c.d(at, b.destination) || a.dueAt - b.dueAt);
    const n = left.shift()!;
    seq.push(n);
    at = n.destination;
  }
  let cur = seq;
  let curT = evalRoute(cur, c);
  if (!curT) return null;
  for (let improved = true, guard = 0; improved && guard < 50; guard++) {
    improved = false;
    for (let i = 0; i < cur.length - 1; i++)
      for (let j = i + 1; j < cur.length; j++) {
        const cand = [...cur.slice(0, i), ...cur.slice(i, j + 1).reverse(), ...cur.slice(j + 1)];
        const t = evalRoute(cand, c);
        if (t && better(t, curT)) {
          cur = cand;
          curT = t;
          improved = true;
        }
      }
  }
  return { route: cur, trip: curT };
}

const total = (trips: Trip[]) => ({ cost: trips.reduce((a, t) => a + t.costInr, 0), late: trips.reduce((a, t) => a + t.lateStops, 0), km: trips.reduce((a, t) => a + t.km, 0) });
const planBetter = (a: Trip[], b: Trip[]) => {
  const x = total(a),
    y = total(b);
  return x.late < y.late || (x.late === y.late && (x.cost < y.cost || (x.cost === y.cost && a.length < b.length)));
};

function savings(drops: Drop[], c: Ctx): { routes: Drop[][]; trips: Trip[] } {
  const better = (a: Trip, b: Trip) => a.lateStops < b.lateStops || (a.lateStops === b.lateStops && a.costInr < b.costInr);
  let routes = drops.map((x) => [x]);
  let trips = routes.map((r) => evalRoute(r, c)!);
  // join the pair of trips that saves the most without adding a late stop, one after the other in either order, until none does
  for (;;) {
    let best: { i: number; j: number; route: Drop[]; trip: Trip; gain: number } | null = null;
    for (let i = 0; i < routes.length; i++)
      for (let j = i + 1; j < routes.length; j++)
        for (const route of [[...routes[i], ...routes[j]], [...routes[j], ...routes[i]]]) {
          const trip = evalRoute(route, c);
          if (!trip || trip.lateStops > trips[i].lateStops + trips[j].lateStops) continue;
          const gain = trips[i].costInr + trips[j].costInr - trip.costInr;
          if (gain > 0 && (!best || gain > best.gain)) best = { i, j, route, trip, gain };
        }
    if (!best) break;
    const { i, j } = best;
    routes = routes.filter((_, k) => k !== i && k !== j).concat([best.route]);
    trips = trips.filter((_, k) => k !== i && k !== j).concat([best.trip]);
  }
  // local search: move one drop to the best place in another trip where the plan gets cheaper with no more late stops
  const insertBest = (route: Drop[], x: Drop) => {
    let out: { route: Drop[]; trip: Trip } | null = null;
    for (let p = 0; p <= route.length; p++) {
      const r = [...route.slice(0, p), x, ...route.slice(p)];
      const t = evalRoute(r, c);
      if (t && (!out || better(t, out.trip))) out = { route: r, trip: t };
    }
    return out;
  };
  for (let improved = true, guard = 0; improved && guard < 200; guard++) {
    improved = false;
    outer: for (let a = 0; a < routes.length; a++)
      for (let k = 0; k < routes[a].length; k++)
        for (let b = 0; b < routes.length; b++) {
          if (a === b) continue;
          const from = routes[a].filter((_, x) => x !== k);
          const to = insertBest(routes[b], routes[a][k]);
          const rest = from.length ? evalRoute(from, c) : null;
          if (!to || (from.length && !rest)) continue;
          const before = trips[a].costInr + trips[b].costInr;
          const after = to.trip.costInr + (rest?.costInr ?? 0);
          if (to.trip.lateStops + (rest?.lateStops ?? 0) > trips[a].lateStops + trips[b].lateStops || after >= before) continue;
          const nr: Drop[][] = [],
            nt: Trip[] = [];
          routes.forEach((r, x) => {
            if (x === a) {
              if (rest) {
                nr.push(from);
                nt.push(rest);
              }
            } else if (x === b) {
              nr.push(to.route);
              nt.push(to.trip);
            } else {
              nr.push(r);
              nt.push(trips[x]);
            }
          });
          routes = nr;
          trips = nt;
          improved = true;
          break outer;
        }
  }
  // last, the best stop order within each trip
  const ordered = routes.map((r, i) => bestOrder(r, c) ?? { route: r, trip: trips[i] });
  return { routes: ordered.map((x) => x.route), trips: ordered.map((x) => x.trip) };
}

/** The best split of up to 9 drops into trips of up to 6 stops: every subset's best trip, then the cheapest way to cover them all. */
function exact(drops: Drop[], c: Ctx): Trip[] | null {
  const n = drops.length;
  if (n > 9) return null;
  const full = (1 << n) - 1;
  const tripOf = new Map<number, Trip | null>();
  const score = (t: Trip) => t.lateStops * 1e9 + t.costInr;
  for (let m = 1; m <= full; m++) {
    const set = drops.filter((_, i) => m & (1 << i));
    const kg = set.reduce((a, x) => a + x.kg, 0),
      cbm = set.reduce((a, x) => a + x.cbm, 0);
    tripOf.set(m, set.length > 6 || !smallestFor(kg, cbm, c.trucks) ? null : (bestOrder(set, c)?.trip ?? null));
  }
  const best = new Float64Array(full + 1).fill(Infinity);
  const pick = new Int32Array(full + 1);
  best[0] = 0;
  for (let m = 1; m <= full; m++) {
    const low = m & -m; // the subset holding the lowest drop left, so each split is counted once
    for (let s = m; s; s = (s - 1) & m) {
      if (!(s & low)) continue;
      const t = tripOf.get(s);
      if (!t || best[m ^ s] === Infinity) continue;
      const v = best[m ^ s] + score(t);
      if (v < best[m]) {
        best[m] = v;
        pick[m] = s;
      }
    }
  }
  if (best[full] === Infinity) return null;
  const out: Trip[] = [];
  for (let m = full; m; m ^= pick[m]) out.push(tripOf.get(pick[m])!);
  return out;
}

/** Plan the trips for road orders leaving `origin`. Points hold the origin and every destination's position. */
/** Plan trips. `routedKm`, when given, holds road km for pairs of place ids ("a|b", either order) found on the road
 * network (kernel/roads.ts), with the km by class of road where the network has them (#459); any pair missing
 * from it is estimated as the straight line × 1.3, at the estimated-class speed. */
export function planTrips(
  origin: string,
  orders: TripOrder[],
  points: TripPoint[],
  settings: TripSettings,
  trucks: TripTruck[] = TRIP_TRUCKS,
  routedKm?: Record<string, number | { km: number; byClass?: ByClassKm }>,
  routedNote?: string,
  estimatedNote?: string,
): TripPlan {
  const pts = new Map(points.map((p) => [p.id, p]));
  const o = pts.get(origin);
  if (!o) throw new Error(`No position for ${origin}.`);
  const cache = new Map<string, { km: number; byClass?: ByClassKm }>();
  const used = { routed: new Set<string>(), estimated: new Set<string>() };
  const leg = (a: string, b: string) => {
    if (a === b) return { km: 0 };
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    let v = cache.get(k);
    if (v == null) {
      const A = pts.get(a),
        B = pts.get(b);
      const r = routedKm?.[k] ?? routedKm?.[`${b}|${a}`];
      v = r != null ? (typeof r === 'number' ? { km: r } : r) : { km: A && B ? roadKm(A, B) : Infinity };
      (r != null ? used.routed : used.estimated).add(k);
      cache.set(k, v);
    }
    return v;
  };
  const d = (a: string, b: string) => leg(a, b).km;
  const c: Ctx = { origin: o, pts, set: settings, trucks, d, leg };
  const big = [...trucks].sort((a, b) => b.kg - a.kg)[0];
  const unplaced: TripPlan['unplaced'] = [];
  const known = orders.filter((x) => {
    if (pts.has(x.destination)) return true;
    unplaced.push({ orderId: x.id, why: `no position for ${x.destination}` });
    return false;
  });
  const drops = dropsOf(known, big, unplaced);
  const heur = savings(drops, c).trips;
  const ex = exact(drops, c);
  const trips = ex && planBetter(ex, heur) ? ex : heur;
  // one truck per order, as a baseline
  const base = known
    .filter((x) => !unplaced.some((u) => u.orderId === x.id))
    .map((x) => evalRoute([{ key: 0, destination: x.destination, orderIds: [x.id], kg: x.weightKg, cbm: x.volumeCbm, readyAt: x.readyAt, dueAt: x.requiredAt }], c)!);
  const t = total(trips),
    b = total(base);
  return {
    origin,
    trips: trips.sort((x, y) => x.leaveAt - y.leaveAt || y.kg - x.kg),
    km: t.km,
    costInr: t.cost,
    lateStops: t.late,
    baseline: { trucks: base.length, km: b.km, costInr: b.cost, lateStops: b.late },
    method: ex && trips === ex ? 'exact' : 'savings and local search',
    unplaced,
    settings,
    distances: {
      routed: used.routed.size,
      estimated: used.estimated.size,
      note: used.routed.size
        ? `${routedNote ?? 'Road km routed on the road network'}${used.estimated.size ? `; ${used.estimated.size} pair${used.estimated.size === 1 ? '' : 's'} estimated as straight line × ${ROAD}` : ''}`
        : (estimatedNote ?? `Road km estimated as straight line × ${ROAD}: no road network available`),
    },
    transitNote: settings.transit
      ? `Driving times are estimates (not measured times): speed by class of road (motorway ${settings.transit.speedKmh.motorway}, trunk ${settings.transit.speedKmh.trunk}, primary ${settings.transit.speedKmh.primary}, secondary ${settings.transit.speedKmh.secondary}, class not known ${settings.transit.speedKmh.estimated} km/h), a ${settings.transit.stopMin}-minute stop every ${settings.transit.stopEveryH} driving hours${settings.transit.nightRest.enabled ? `, a ${settings.transit.nightRest.restH}-hour night rest after ${settings.transit.nightRest.maxDriveH} driving hours` : ', no night rest'} (${settings.transitAreDefaults === false ? 'figures an admin set' : 'stated defaults, assumptions an admin can replace'}), plus waiting for a city no-entry window on record at a stop${settings.noEntry?.some((w) => w.sample) ? ', including sample windows made up for the sandbox' : ''}. Windows are what the team has entered, not a statement of current law. Each stop shows its parts and the range at speeds ${settings.transit.rangePct}% faster and slower.`
      : `Driving times are estimates at one fixed speed, ${settings.speedKmh} km/h (an assumption), with no rest stops or no-entry waits allowed for.`,
  };
}
