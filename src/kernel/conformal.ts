// Arrival ranges with a stated coverage (#245): split conformal prediction on the OS's own predicted delivery.
//
//   errors      for each delivered shipment, its predicted delivery is replayed from the log as it stood at
//               points through its planned journey (20%, 40%, 60% and 80% of the way from creation to the
//               planned delivery — moments knowable then, not fractions of the actual journey, #1735), and
//               set against the actual delivery: error = actual minus predicted, in hours. Each error is kept
//               with the shipment's main mode and how far ahead the prediction was (hours to the predicted
//               delivery at that moment), in buckets
//   range       for a shipment in transit, the errors of its mode and bucket give the range: the lower and
//               upper conformal quantiles for the coverage asked (80% by default), with the finite-sample
//               correction ceil((n+1)(1-a/2))/n, added to its predicted delivery. Too few errors in its bucket
//               (fewer than MIN_CAL) and the mode's errors are used; too few there and no range is given
//   assumption  conformal coverage holds when future errors look like past ones (exchangeability). Whether it
//               does is checked, not assumed: the most recent third of deliveries is held out, ranges are
//               built from the rest, and the share of held-out arrivals inside their range is reported with
//               its own range
import type { KernelEvent, ShipmentState } from './types';
import { primaryMode } from './analytics';
import { wilson } from './metrics';

const H = 3600_000;
export const COVERAGE = 0.8;
export const MIN_CAL = 20;
export const FRACTIONS = [0.2, 0.4, 0.6, 0.8];
export const BUCKETS: { id: string; label: string; maxH: number }[] = [
  { id: 'd1', label: 'under a day ahead', maxH: 24 },
  { id: 'd3', label: '1 to 3 days ahead', maxH: 72 },
  { id: 'd7', label: '3 to 7 days ahead', maxH: 168 },
  { id: 'far', label: 'over a week ahead', maxH: Infinity },
];
export const bucketOf = (aheadH: number) => BUCKETS.find((b) => aheadH < b.maxH)!.id;
export interface CalErr {
  sid: string;
  mode: string;
  bucket: string;
  errH: number; // actual minus predicted
  deliveredAt: number;
}
/** Errors of the predicted delivery, replayed through each delivered shipment's journey. */
export function calibrationErrors(ships: Iterable<ShipmentState>, project: (events: KernelEvent[], asOf: number) => ShipmentState | undefined): CalErr[] {
  const out: CalErr[] = [];
  for (const s of ships) {
    if (s.actualDelivery == null || !Number.isFinite(s.plannedEta) || s.plannedEta <= s.createdAt) continue;
    const mode = primaryMode(s);
    for (const f of FRACTIONS) {
      const asOf = s.createdAt + f * (s.plannedEta - s.createdAt);
      const then = project(s.events, asOf);
      if (!then || then.actualDelivery != null || !Number.isFinite(then.predictedEta)) continue;
      const aheadH = Math.max(0, (then.predictedEta - asOf) / H);
      out.push({ sid: s.id, mode, bucket: bucketOf(aheadH), errH: (s.actualDelivery - then.predictedEta) / H, deliveredAt: s.actualDelivery });
    }
  }
  return out;
}
/** The conformal quantile of sorted values at level q, with the finite-sample correction. */
export function cq(sorted: number[], q: number): number {
  const n = sorted.length;
  const k = Math.min(n, Math.max(1, Math.ceil((n + 1) * q)));
  return sorted[k - 1];
}
export interface Band {
  loH: number; // added to the predicted delivery
  hiH: number;
  n: number;
  from: 'bucket' | 'mode';
}
export interface Calibration {
  bands: Map<string, Band>; // `${mode}|${bucket}` and `${mode}|*`
  coverage: number;
}
export function calibrate(errs: CalErr[], coverage = COVERAGE): Calibration {
  const a = 1 - coverage;
  const groups = new Map<string, number[]>();
  for (const e of errs) {
    for (const k of [`${e.mode}|${e.bucket}`, `${e.mode}|*`]) (groups.get(k) ?? groups.set(k, []).get(k)!).push(e.errH);
  }
  const bands = new Map<string, Band>();
  for (const [k, v] of groups) {
    if (v.length < MIN_CAL) continue;
    const s = [...v].sort((x, y) => x - y);
    // the lower bound: the a/2 quantile, taken conservatively from the other end. On the sorted
    // errors that is the mirror of the upper pick, s[n-k] for the k cq picks from the top (#1472:
    // no second sort of the negated errors)
    const pick = Math.min(s.length, Math.max(1, Math.ceil((s.length + 1) * (1 - a / 2))));
    bands.set(k, { loH: s[s.length - pick], hiH: s[pick - 1], n: v.length, from: k.endsWith('|*') ? 'mode' : 'bucket' });
  }
  return { bands, coverage };
}
export function bandFor(c: Calibration, mode: string, aheadH: number): Band | null {
  return c.bands.get(`${mode}|${bucketOf(aheadH)}`) ?? c.bands.get(`${mode}|*`) ?? null;
}
export interface ArrivalRange {
  sid: string;
  predicted: number;
  lo: number;
  hi: number;
  band: Band;
}
export function rangeFor(s: ShipmentState, c: Calibration, now: number): ArrivalRange | null {
  if (s.actualDelivery != null || !Number.isFinite(s.predictedEta)) return null;
  const b = bandFor(c, primaryMode(s), Math.max(0, (s.predictedEta - now) / H));
  if (!b) return null;
  return { sid: s.id, predicted: s.predictedEta, lo: s.predictedEta + b.loH * H, hi: s.predictedEta + b.hiH * H, band: b };
}
export interface CoverageCheck {
  mode: string;
  n: number;
  inside: number;
  rate: number;
  lo: number;
  hi: number;
}
/** Hold out the most recent third of deliveries, calibrate on the rest, and count held-out arrivals inside their range. */
export function checkCoverage(errs: CalErr[], coverage = COVERAGE): { overall: CoverageCheck | null; byMode: CoverageCheck[] } {
  const ships = [...new Map(errs.map((e) => [e.sid, e.deliveredAt])).entries()].sort((a, b) => a[1] - b[1]);
  const cut = Math.floor((ships.length * 2) / 3);
  const test = new Set(ships.slice(cut).map(([sid]) => sid));
  const cal = calibrate(errs.filter((e) => !test.has(e.sid)), coverage);
  const per = new Map<string, { n: number; inside: number }>();
  const add = (k: string, ok: boolean) => {
    const g = per.get(k) ?? { n: 0, inside: 0 };
    g.n++;
    if (ok) g.inside++;
    per.set(k, g);
  };
  for (const e of errs) {
    if (!test.has(e.sid)) continue;
    const b = cal.bands.get(`${e.mode}|${e.bucket}`) ?? cal.bands.get(`${e.mode}|*`);
    if (!b) continue;
    const ok = e.errH >= b.loH && e.errH <= b.hiH;
    add(e.mode, ok);
    add('*', ok);
  }
  const mk = (mode: string, g: { n: number; inside: number }): CoverageCheck => {
    const [lo, hi] = wilson(g.inside, g.n);
    return { mode, n: g.n, inside: g.inside, rate: g.inside / g.n, lo, hi };
  };
  const all = per.get('*');
  return { overall: all ? mk('*', all) : null, byMode: [...per.entries()].filter(([k]) => k !== '*').map(([k, g]) => mk(k, g)).sort((a, b) => b.n - a.n) };
}

// ---------- adaptive conformal inference: coverage that holds under drift ----------
// Split conformal assumes the errors to come look like the past ones. When the network drifts that fails, and the
// check above shows it. Adaptive conformal inference (Gibbs and Candès, 2021) walks the deliveries in time order:
// each prediction's range comes only from errors seen before it (the last WINDOW of its mode), at a level that is
// nudged after every outcome, wider after a miss and narrower after a hit, so that the share of misses tends to
// the one asked for. The ranges shown for shipments in transit use the last window at the level reached.
export const WINDOW = 400;
export const GAMMA = 0.02;
export interface Adaptive {
  cal: Calibration; // the ranges to use now
  level: Map<string, number>; // per mode, the coverage level the walk arrived at
  overall: CoverageCheck | null; // the walk's own record: each prediction judged against a range built before it
  byMode: CoverageCheck[];
}
export function adaptive(errs: CalErr[], coverage = COVERAGE, gamma = GAMMA, window = WINDOW): Adaptive {
  // the walk below keeps each mode's window sorted as it slides; errors that are not finite
  // numbers (never written by calibrationErrors) keep the sorting walk, figure for figure
  if (!Number.isFinite(coverage) || !Number.isFinite(gamma) || !(window >= 1) || errs.some((e) => !Number.isFinite(e.errH))) return adaptiveBySorting(errs, coverage, gamma, window);
  const target = 1 - coverage;
  const seq = [...errs].sort((a, b) => a.deliveredAt - b.deliveredAt);
  // per mode: the last `window` errors in time order (queue from `head`), the same errors sorted
  // whole and by bucket. At 10,000 shipments the walk judges ~40,000 replayed errors and used to
  // filter and sort a 400-error pool for every one — most of Prediction quality's long task
  // (#1472). A band is now two picks from a sorted window, and sliding it is one insert and at
  // most one removal; the picks are the ones the sorting walk made, so every figure is unchanged
  interface Win {
    queue: CalErr[];
    head: number;
    all: number[];
    byBucket: Map<string, number[]>;
  }
  const wins = new Map<string, Win>();
  const alpha = new Map<string, number>();
  const tally = new Map<string, { n: number; inside: number }>();
  const bump = (k: string, ok: boolean) => {
    const g = tally.get(k) ?? { n: 0, inside: 0 };
    g.n++;
    if (ok) g.inside++;
    tally.set(k, g);
  };
  const insert = (s: number[], v: number) => {
    let lo = 0,
      hi = s.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (s[m] < v) lo = m + 1;
      else hi = m;
    }
    s.splice(lo, 0, v);
  };
  const remove = (s: number[], v: number) => {
    let lo = 0,
      hi = s.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (s[m] < v) lo = m + 1;
      else hi = m;
    }
    if (s[lo] === v) s.splice(lo, 1);
  };
  const bandOf = (s: number[] | undefined, a: number, from: Band['from']): Band | null => {
    if (!s || s.length < MIN_CAL) return null;
    const q = Math.min(0.999, Math.max(0.5, 1 - a / 2));
    const k = Math.min(s.length, Math.max(1, Math.ceil((s.length + 1) * q)));
    return { loH: s[s.length - k], hiH: s[k - 1], n: s.length, from };
  };
  let i = 0;
  while (i < seq.length) {
    // every error of the same delivery time is judged before any of them is seen
    let j = i;
    while (j < seq.length && seq[j].deliveredAt === seq[i].deliveredAt) j++;
    for (let x = i; x < j; x++) {
      const e = seq[x];
      const w = wins.get(e.mode);
      const a = alpha.get(e.mode) ?? target;
      const b = w ? (bandOf(w.byBucket.get(e.bucket), a, 'bucket') ?? bandOf(w.all, a, 'mode')) : null;
      if (!b) continue;
      const ok = e.errH >= b.loH && e.errH <= b.hiH;
      bump(e.mode, ok);
      bump('*', ok);
      alpha.set(e.mode, Math.min(0.9, Math.max(0.001, a + gamma * (target - (ok ? 0 : 1)))));
    }
    for (let x = i; x < j; x++) {
      const e = seq[x];
      let w = wins.get(e.mode);
      if (!w) wins.set(e.mode, (w = { queue: [], head: 0, all: [], byBucket: new Map() }));
      w.queue.push(e);
      insert(w.all, e.errH);
      const bucket = w.byBucket.get(e.bucket) ?? w.byBucket.set(e.bucket, []).get(e.bucket)!;
      insert(bucket, e.errH);
      if (w.queue.length - w.head > window) {
        const old = w.queue[w.head++];
        remove(w.all, old.errH);
        remove(w.byBucket.get(old.bucket)!, old.errH);
        if (w.head > 1024 && w.head * 2 > w.queue.length) {
          w.queue = w.queue.slice(w.head);
          w.head = 0;
        }
      }
    }
    i = j;
  }
  const bands = new Map<string, Band>();
  const level = new Map<string, number>();
  for (const [mode, w] of wins) {
    const a = alpha.get(mode) ?? target;
    level.set(mode, 1 - a);
    for (const bk of BUCKETS.map((b) => b.id)) {
      const b = bandOf(w.byBucket.get(bk), a, 'bucket');
      if (b) bands.set(`${mode}|${bk}`, b);
    }
    const b = bandOf(w.all, a, 'mode');
    if (b) bands.set(`${mode}|*`, b);
  }
  const mk = (mode: string, g: { n: number; inside: number }): CoverageCheck => {
    const [lo, hi] = wilson(g.inside, g.n);
    return { mode, n: g.n, inside: g.inside, rate: g.inside / g.n, lo, hi };
  };
  const all = tally.get('*');
  return { cal: { bands, coverage }, level, overall: all ? mk('*', all) : null, byMode: [...tally.entries()].filter(([k]) => k !== '*').map(([k, g]) => mk(k, g)).sort((a, b) => b.n - a.n) };
}

/** The same walk, sorting the pool at every step: kept for inputs the sorted window cannot hold. */
function adaptiveBySorting(errs: CalErr[], coverage: number, gamma: number, window: number): Adaptive {
  const target = 1 - coverage;
  const seq = [...errs].sort((a, b) => a.deliveredAt - b.deliveredAt);
  const seen = new Map<string, CalErr[]>(); // by mode, in time order
  const alpha = new Map<string, number>();
  const tally = new Map<string, { n: number; inside: number }>();
  const bump = (k: string, ok: boolean) => {
    const g = tally.get(k) ?? { n: 0, inside: 0 };
    g.n++;
    if (ok) g.inside++;
    tally.set(k, g);
  };
  const bandAt = (pool: CalErr[], bucket: string, a: number): Band | null => {
    const same = pool.filter((e) => e.bucket === bucket);
    const use = same.length >= MIN_CAL ? same : pool.length >= MIN_CAL ? pool : null;
    if (!use) return null;
    const q = Math.min(0.999, Math.max(0.5, 1 - a / 2));
    const s = use.map((e) => e.errH).sort((x, y) => x - y);
    return { loH: -cq(s.map((x) => -x).sort((x, y) => x - y), q), hiH: cq(s, q), n: use.length, from: use === same ? 'bucket' : 'mode' };
  };
  let i = 0;
  while (i < seq.length) {
    let j = i;
    while (j < seq.length && seq[j].deliveredAt === seq[i].deliveredAt) j++;
    const batch = seq.slice(i, j);
    for (const e of batch) {
      const pool = (seen.get(e.mode) ?? []).slice(-window);
      const a = alpha.get(e.mode) ?? target;
      const b = bandAt(pool, e.bucket, a);
      if (!b) continue;
      const ok = e.errH >= b.loH && e.errH <= b.hiH;
      bump(e.mode, ok);
      bump('*', ok);
      alpha.set(e.mode, Math.min(0.9, Math.max(0.001, a + gamma * (target - (ok ? 0 : 1)))));
    }
    for (const e of batch) (seen.get(e.mode) ?? seen.set(e.mode, []).get(e.mode)!).push(e);
    i = j;
  }
  const bands = new Map<string, Band>();
  const level = new Map<string, number>();
  for (const [mode, all] of seen) {
    const pool = all.slice(-window);
    const a = alpha.get(mode) ?? target;
    level.set(mode, 1 - a);
    for (const bk of [...BUCKETS.map((b) => b.id), '*']) {
      const b = bk === '*' ? bandAt(pool, '__none__', a) : bandAt(pool, bk, a);
      if (b && (bk === '*' || b.from === 'bucket')) bands.set(`${mode}|${bk}`, bk === '*' ? { ...b, from: 'mode' } : b);
    }
  }
  const mk = (mode: string, g: { n: number; inside: number }): CoverageCheck => {
    const [lo, hi] = wilson(g.inside, g.n);
    return { mode, n: g.n, inside: g.inside, rate: g.inside / g.n, lo, hi };
  };
  const all = tally.get('*');
  return { cal: { bands, coverage }, level, overall: all ? mk('*', all) : null, byMode: [...tally.entries()].filter(([k]) => k !== '*').map(([k, g]) => mk(k, g)).sort((a, b) => b.n - a.n) };
}
