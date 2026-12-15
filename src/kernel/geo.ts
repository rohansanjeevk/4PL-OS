// Geography for the globe: real sea lanes (ships follow straits and canals, not straight lines),
// great-circle air and road legs, and where a shipment is at a given moment.
import type { Mode, ShipmentState } from './types';
import { LOC } from './ref';

export type V3 = [number, number, number];
const R = Math.PI / 180;
export const toV = (lat: number, lon: number, r = 1): V3 => {
  const p = lat * R,
    l = lon * R;
  return [r * Math.cos(p) * Math.sin(l), r * Math.sin(p), r * Math.cos(p) * Math.cos(l)];
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3, r = 1): V3 => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [(a[0] / n) * r, (a[1] / n) * r, (a[2] / n) * r];
};
const slerp = (a: V3, b: V3, t: number): V3 => {
  const w = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  if (w < 1e-6) return a;
  const s = Math.sin(w);
  const x = Math.sin((1 - t) * w) / s,
    y = Math.sin(t * w) / s;
  return [a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y];
};
const angle = (a: V3, b: V3) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b)))));

// waypoints [lat, lon] between the two ports, in sailing order
const SEA: Record<string, [number, number][]> = {
  'CNSHA>INNSA': [[30.5, 122.8], [25, 120], [21, 116.5], [13, 112], [6, 107], [1.3, 104.3], [2.5, 101.3], [5.8, 97], [5.6, 88], [5.5, 80.5], [7.5, 76.5], [13, 73.5], [18.5, 72.3]],
  'INNSA>NLRTM': [[18.5, 72], [15, 62], [12.8, 51.5], [12.3, 45], [12.6, 43.4], [16, 41.2], [21, 38], [27, 34.3], [29.9, 32.55], [31.4, 32.3], [33.5, 28], [35.5, 20], [37.3, 11.2], [37.8, 5], [36.5, -1.5], [35.95, -5.6], [36.7, -9.6], [42.6, -10.2], [47.5, -7], [49.6, -3.5], [51, 1.5], [51.95, 3.4]],
  'AEJEA>INMUN': [[25.6, 55], [26.5, 56.5], [25, 58.5], [23.5, 63], [22.6, 68.6]],
  'SGSIN>INMAA': [[1.2, 103.6], [2.5, 101.3], [5.8, 97], [8, 92], [11.5, 84], [13, 80.7]],
};

export interface Route {
  key: string;
  mode: Mode;
  from: string;
  to: string;
  pts: V3[]; // dense polyline on (or above) the unit sphere
  cum: number[]; // cumulative arc length, normalised 0..1
  length: number; // radians along the surface
}
const cache = new Map<string, Route>();

function densify(anchors: V3[], alt: (u: number) => number, stepRad: number): V3[] {
  // great-circle interpolation between successive anchors, lightly smoothed at the joints
  const segs: V3[] = [];
  const total = anchors.slice(1).reduce((a, p, i) => a + angle(anchors[i], p), 0) || 1e-6;
  let done = 0;
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = norm(anchors[i]),
      b = norm(anchors[i + 1]);
    const w = angle(a, b);
    const n = Math.max(1, Math.ceil(w / stepRad));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const u = (done + (w * k) / n) / total;
      segs.push(norm(slerp(a, b, k / n), 1 + alt(u)));
    }
    done += w;
  }
  if (anchors.length <= 2) return segs;
  // Chaikin-style smoothing so straits read as curves, not corners
  let pts = segs;
  for (let pass = 0; pass < 2; pass++) {
    const o: V3[] = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i - 1],
        c = pts[i],
        q = pts[i + 1];
      const m: V3 = [(p[0] + 2 * c[0] + q[0]) / 4, (p[1] + 2 * c[1] + q[1]) / 4, (p[2] + 2 * c[2] + q[2]) / 4];
      o.push(norm(m, Math.hypot(c[0], c[1], c[2])));
    }
    o.push(pts[pts.length - 1]);
    pts = o;
  }
  return pts;
}

export function route(from: string, to: string, mode: Mode): Route {
  const key = `${from}>${to}|${mode}`;
  let r = cache.get(key);
  if (r) return r;
  const A = LOC[from],
    B = LOC[to];
  const a = toV(A.lat, A.lon),
    b = toV(B.lat, B.lon);
  let pts: V3[];
  if (mode === 'ocean') {
    const fwd = SEA[`${from}>${to}`];
    const rev = SEA[`${to}>${from}`];
    const way = fwd ?? (rev ? [...rev].reverse() : []);
    pts = densify([a, ...way.map(([la, lo]) => toV(la, lo)), b], () => 0.004, 0.012);
  } else if (mode === 'air') {
    const w = angle(a, b);
    const h = Math.min(0.22, 0.05 + w * 0.11);
    pts = densify([a, b], (u) => 0.004 + h * Math.sin(Math.PI * u), 0.02);
  } else {
    const w = angle(a, b);
    pts = densify([a, b], (u) => 0.004 + Math.min(0.012, w * 0.08) * Math.sin(Math.PI * u), 0.006);
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  const length = cum[cum.length - 1] || 1e-6;
  r = { key, mode, from, to, pts, cum: cum.map((c) => c / length), length };
  cache.set(key, r);
  return r;
}

export function pointAt(r: Route, u: number): V3 {
  const x = Math.max(0, Math.min(1, u));
  let lo = 0,
    hi = r.cum.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (r.cum[m] <= x) lo = m;
    else hi = m;
  }
  const span = r.cum[hi] - r.cum[lo] || 1;
  const f = (x - r.cum[lo]) / span;
  const p = r.pts[lo],
    q = r.pts[hi];
  return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
}

export interface Where {
  moving: boolean;
  route?: Route;
  u: number; // progress along the route, 0..1
  loc?: string; // when waiting at a place
  legSeq: number;
  mode: Mode;
  pos: V3;
}

/** Where a shipment is at time t, from its milestones (actual, else carrier estimate, else plan + carried delay). */
export function whereIs(s: ShipmentState, t: number): Where | null {
  const shift = s.predictedEta - s.plannedEta;
  const when = (m: { act?: number; est?: number; plannedAt: number }) => m.act ?? m.est ?? m.plannedAt + shift;
  const first = s.legs[0]?.milestones[0];
  if (!first || t < when(first)) return null; // not started
  if (s.actualDelivery && t > s.actualDelivery) return null;
  for (const l of s.legs) {
    const ms = l.milestones;
    const tFirst = when(ms[0]);
    const tLast = when(ms[ms.length - 1]);
    if (t > tLast) continue;
    if (t < tFirst) {
      // between legs: waiting at the handover point
      const A = LOC[l.from];
      return { moving: false, u: 0, loc: l.from, legSeq: l.seq, mode: l.mode, pos: toV(A.lat, A.lon, 1.006) };
    }
    if (l.from === l.to) {
      const A = LOC[l.from];
      return { moving: false, u: 0, loc: l.from, legSeq: l.seq, mode: l.mode, pos: toV(A.lat, A.lon, 1.006) };
    }
    // the moving part of a leg is between the last milestone at the origin and the first at the destination
    let dep = ms[0],
      arr = ms[ms.length - 1];
    for (const m of ms) {
      if (m.locationId === l.from) dep = m;
      else {
        arr = m;
        break;
      }
    }
    const td = when(dep),
      ta = Math.max(td + 1, when(arr));
    if (t <= td) {
      const A = LOC[l.from];
      return { moving: false, u: 0, loc: l.from, legSeq: l.seq, mode: l.mode, pos: toV(A.lat, A.lon, 1.006) };
    }
    if (t >= ta) {
      const B = LOC[l.to];
      return { moving: false, u: 1, loc: l.to, legSeq: l.seq, mode: l.mode, pos: toV(B.lat, B.lon, 1.006) };
    }
    const r = route(l.from, l.to, l.mode);
    const u = (t - td) / (ta - td);
    return { moving: true, route: r, u, legSeq: l.seq, mode: l.mode, pos: pointAt(r, u) };
  }
  return null;
}
