// Live network flows (#833): each shipment's journey as a track in time, for the moving trails on the lanes map and
// the trip map. A track is the moving parts of its legs, each a path of [lon, lat] points with the time the shipment
// is at each point. The times are the globe's (geo.ts whereIs): a milestone's actual time where one is recorded, else
// the carrier's estimate, else the plan moved by the predicted delay; along a leg the shipment moves at an even pace.
// Road legs follow the road network where a route was found (kernel/roads.ts), else the straight line. A position
// after the workspace clock is expected, not measured, and the screens say so (rules 7 and 8). Pure: no screen code.
import { route, setSeaPaths } from './geo';
import { LOC } from './ref';
import { laneKey, toLonLat, unwrap } from './netmap';
import { SEA_PATHS } from '../assets/seapaths';
import { isLate } from './sla';
import type { Mode, ShipmentState } from './types';

setSeaPaths(SEA_PATHS);

export type FlowMode = Exclude<Mode, 'warehouse'>;
/** One moving stretch: a leg between leaving its origin and reaching its destination. */
export interface FlowSeg {
  legSeq: number;
  mode: FlowMode;
  from: string;
  to: string;
  /** [lon, lat] along the way, longitudes unwrapped */
  path: [number, number][];
  /** the time at each point of `path`, rising */
  times: number[];
  /** true where the leg follows the road network rather than a straight line */
  onRoads?: boolean;
}
export type FlowStatus = 'late' | 'disrupted' | 'onTime';
export const FLOW_STATUS_LABEL: Record<FlowStatus, string> = { late: 'Late', disrupted: 'Heading into a radar incident', onTime: 'On time' };
export interface FlowTrack {
  id: string;
  ref: string;
  clientId: string;
  /** late by its own SLA (sla.ts isLate), else touched by a radar incident, else on time */
  status: FlowStatus;
  segs: FlowSeg[];
  /** the first and last moment the track moves */
  start: number;
  end: number;
}

/** Where a track is at time t: on a moving stretch, or waiting at a place between stretches. */
export interface FlowHead {
  lon: number;
  lat: number;
  moving: boolean;
  mode: FlowMode;
  legSeq: number;
  from: string;
  to: string;
  /** 0..1 along the stretch (0 or 1 while waiting) */
  u: number;
}

const R = Math.PI / 180;
/** Ground distance in km between two [lon, lat] points. */
export function km(a: [number, number], b: [number, number]): number {
  const x = Math.sin(((b[1] - a[1]) * R) / 2) ** 2 + Math.cos(a[1] * R) * Math.cos(b[1] * R) * Math.sin(((b[0] - a[0]) * R) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
}

/** Times along a path at an even pace from t0 to t1, by ground distance. */
export function evenTimes(path: [number, number][], t0: number, t1: number): number[] {
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + km(path[i - 1], path[i]));
  const total = cum[cum.length - 1] || 1;
  return cum.map((c) => t0 + ((t1 - t0) * c) / total);
}

/**
 * A shipment's track. `roadPaths` gives road lanes routed on the road network, keyed as netmap laneKey(from, to,
 * 'road'). Legs at a warehouse, and legs to a place the catalogue does not know, have no moving stretch.
 */
export function shipmentTrack(s: ShipmentState, status: FlowStatus = 'onTime', roadPaths: Record<string, [number, number][]> = {}): FlowTrack | null {
  const shift = s.predictedEta - s.plannedEta;
  const when = (m: { act?: number; est?: number; plannedAt: number }) => m.act ?? m.est ?? m.plannedAt + shift;
  const segs: FlowSeg[] = [];
  for (const l of s.legs) {
    if (l.mode === 'warehouse' || l.from === l.to || !LOC[l.from] || !LOC[l.to] || !l.milestones.length) continue;
    const ms = l.milestones;
    // as whereIs: it moves between the last milestone at the origin and the first one away from it
    let dep = ms[0],
      arr = ms[ms.length - 1];
    for (const m of ms) {
      if (m.locationId === l.from) dep = m;
      else {
        arr = m;
        break;
      }
    }
    const td = when(dep);
    const ta = Math.max(td + 1, when(arr));
    const mode = l.mode as FlowMode;
    const road = mode === 'road' ? roadPaths[laneKey(l.from, l.to, 'road')] : undefined;
    if (road && road.length > 1) {
      const path = unwrap(road);
      segs.push({ legSeq: l.seq, mode, from: l.from, to: l.to, path, times: evenTimes(path, td, ta), onRoads: true });
      continue;
    }
    const r = route(l.from, l.to, mode);
    // a few hundred points at most, with the route's own progress at each, so a point is where whereIs puts it
    const step = Math.max(1, Math.floor(r.pts.length / 240));
    const idx = r.pts.map((_, i) => i).filter((i) => i % step === 0 || i === r.pts.length - 1);
    segs.push({ legSeq: l.seq, mode, from: l.from, to: l.to, path: unwrap(idx.map((i) => toLonLat(r.pts[i]))), times: idx.map((i) => td + (ta - td) * r.cum[i]) });
  }
  if (!segs.length) return null;
  // a delivered shipment stops at its delivery
  const stop = s.actualDelivery ?? Infinity;
  return { id: s.id, ref: s.plan.ref, clientId: s.plan.clientId, status, segs, start: segs[0].times[0], end: Math.min(stop, segs[segs.length - 1].times[segs[segs.length - 1].times.length - 1]) };
}

/** The first index i with times[i] > t (times rising). */
function after(times: number[], t: number): number {
  let lo = 0,
    hi = times.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (times[m] <= t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

function lerpAt(seg: FlowSeg, t: number): [number, number] {
  const { path, times } = seg;
  if (t <= times[0]) return path[0];
  if (t >= times[times.length - 1]) return path[path.length - 1];
  const i = after(times, t);
  const a = times[i - 1],
    b = times[i];
  const f = b > a ? (t - a) / (b - a) : 0;
  return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f];
}

/** Where the track is at time t, or null before it starts and after it ends. */
export function headAt(tr: FlowTrack, t: number): FlowHead | null {
  if (t < tr.start || t > tr.end) return null;
  for (let i = 0; i < tr.segs.length; i++) {
    const g = tr.segs[i];
    const t0 = g.times[0],
      t1 = g.times[g.times.length - 1];
    if (t < t0) {
      // waiting at the start of this stretch (after the one before it)
      const [lon, lat] = g.path[0];
      return { lon, lat, moving: false, mode: g.mode, legSeq: g.legSeq, from: g.from, to: g.to, u: 0 };
    }
    if (t <= t1) {
      const [lon, lat] = lerpAt(g, t);
      return { lon, lat, moving: true, mode: g.mode, legSeq: g.legSeq, from: g.from, to: g.to, u: t1 > t0 ? (t - t0) / (t1 - t0) : 1 };
    }
  }
  const g = tr.segs[tr.segs.length - 1];
  const [lon, lat] = g.path[g.path.length - 1];
  return { lon, lat, moving: false, mode: g.mode, legSeq: g.legSeq, from: g.from, to: g.to, u: 1 };
}

/** The trail behind the track at time t: the points it passed in the last `spanMs`, ending where it is. Empty while it waits. */
export function trailAt(tr: FlowTrack, t: number, spanMs: number): { path: [number, number][]; times: number[]; mode: FlowMode } | null {
  if (t < tr.start || t > tr.end) return null;
  const from = t - spanMs;
  for (const g of tr.segs) {
    const t0 = g.times[0],
      t1 = g.times[g.times.length - 1];
    if (t < t0 || t > t1) continue;
    const a = Math.max(from, t0);
    const i = after(g.times, a);
    const j = after(g.times, t);
    const path: [number, number][] = [lerpAt(g, a)];
    const times = [a];
    for (let k = i; k < j; k++) {
      path.push(g.path[k]);
      times.push(g.times[k]);
    }
    path.push(lerpAt(g, t));
    times.push(t);
    return path.length > 1 ? { path, times, mode: g.mode } : null;
  }
  return null;
}

/** The status a track is drawn with: late by its SLA first, then heading into a radar incident, else on time. */
export function flowStatus(s: ShipmentState, touched: ReadonlySet<string>): FlowStatus {
  if (isLate({ ...s, clientId: s.plan.clientId } as never)) return 'late';
  return touched.has(s.id) ? 'disrupted' : 'onTime';
}

/** The most tracks drawn at once; the summary says when more were left out. */
export const MAX_TRACKS = 3000;
export const REPLAY_DAYS = 7;
export const AHEAD_DAYS = 3;

/**
 * The tracks for a window: shipments whose moving time overlaps [from, to], the most recently started first, at
 * most MAX_TRACKS. Returns how many qualified, so the screen can say how many were left out.
 */
export function windowTracks(ships: Iterable<ShipmentState>, from: number, to: number, touched: ReadonlySet<string> = new Set(), roadPaths: Record<string, [number, number][]> = {}): { tracks: FlowTrack[]; qualified: number } {
  const out: FlowTrack[] = [];
  for (const s of ships) {
    if (s.actualDelivery != null && s.actualDelivery < from) continue;
    const tr = shipmentTrack(s, flowStatus(s, touched), roadPaths);
    if (!tr || tr.end < from || tr.start > to) continue;
    out.push(tr);
  }
  out.sort((a, b) => b.start - a.start || a.id.localeCompare(b.id));
  return { tracks: out.slice(0, MAX_TRACKS), qualified: out.length };
}

export interface FlowCount {
  /** tracks on a moving stretch at t, by mode */
  moving: Record<FlowMode, number>;
  /** between stretches: waiting at a port, airport or handover */
  waiting: number;
  /** by status, moving or waiting */
  status: Record<FlowStatus, number>;
  /** true when t is after the workspace clock: every position is expected, not measured */
  expected: boolean;
}

/** What the map shows at time t, for the summary and the table beside it. */
export function flowCount(tracks: readonly FlowTrack[], t: number, now: number): FlowCount {
  const c: FlowCount = { moving: { ocean: 0, air: 0, road: 0 }, waiting: 0, status: { late: 0, disrupted: 0, onTime: 0 }, expected: t > now };
  for (const tr of tracks) {
    const h = headAt(tr, t);
    if (!h) continue;
    if (h.moving) c.moving[h.mode]++;
    else c.waiting++;
    c.status[tr.status]++;
  }
  return c;
}

/**
 * A planned trip as a track (the trip map): leaving the site at `leaveAt`, reaching stop i at `arrive[i]`, staying
 * `serviceMin` at each stop. Every position is planned, an estimate. `legs[i]` is the path of leg i (site → stop 1,
 * stop 1 → stop 2 …), along the roads where routed.
 */
export function tripTrack(id: string, legs: { path: [number, number][]; from: string; to: string; onRoads: boolean }[], leaveAt: number, arrive: number[], serviceMin: number): FlowTrack | null {
  const segs: FlowSeg[] = [];
  let t = leaveAt;
  legs.forEach((l, i) => {
    const t1 = Math.max(t + 6e4, arrive[i] ?? t + 6e4);
    if (l.path.length > 1) {
      const path = unwrap(l.path);
      segs.push({ legSeq: i + 1, mode: 'road', from: l.from, to: l.to, path, times: evenTimes(path, t, t1), onRoads: l.onRoads });
    }
    t = Math.min(t1 + serviceMin * 6e4, arrive[i + 1] ?? Infinity);
  });
  if (!segs.length) return null;
  const last = segs[segs.length - 1];
  return { id, ref: id, clientId: '', status: 'onTime', segs, start: segs[0].times[0], end: last.times[last.times.length - 1] };
}
