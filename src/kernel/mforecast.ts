// Forecasts for every measure (#204): the next 8 weeks of on time, median delivery against plan, exceptions per
// shipment, cost per kg, emission intensity and shipments, for the book and each client, lane and carrier.
//
//   weeks       each week's value from the measure's own definition in the metrics catalogue, over the
//               shipments delivered that week (Monday to Sunday, UTC). A week with fewer than 8 shipments has
//               no value, except for the shipment count
//   level       the forecast for every week ahead is the average of the last 6 weeks with a value. The method is
//               simple on purpose: it is what the past errors below are measured against
//   range       from how wrong the same method was before: at each horizon h (1 to 8 weeks), the method run as
//               of every past week, compared with what came; the 10th to 90th percentile of those errors added
//               to the level. With fewer than 5 past errors at a horizon, the 1-week errors widened by √h.
//               The range always reaches the forecast itself: when a measure has moved one way for weeks, every past
//               error has the same sign and the percentiles alone would leave the forecast outside its range (#1424)
//   lean        said wherever the range was widened that way: the past forecasts missed in one direction, so this one is
//               likely to as well. `leanText` puts it in words
//   coverage    how often past actuals fell inside their 10% to 90% range, which should be about 80%. Shown
//               beside each forecast so a person can see whether to believe the range
//   none        under 8 weeks with a value: no forecast, which the screen says
import type { Row } from './metrics';
import { MEASURE, MIN_N, DIMENSION } from './metrics';

const D = 864e5;
const W = 7 * D;
export const HISTORY_W = 26;
export const AHEAD_W = 8;
export const LEVEL_W = 6;
export const MIN_WEEKS = 8;
export const FC_MEASURES = ['onTime', 'delay', 'exceptions', 'costPerKg', 'intensity', 'shipments'] as const;
export const FC_DIMS = ['client', 'lane', 'carrier'] as const;

/** Monday 00:00 UTC of the week holding `t`. */
export const weekOf = (t: number) => {
  const d = Math.floor(t / D) * D;
  return d - ((new Date(d).getUTCDay() + 6) % 7) * D;
};
export interface Point {
  week: number;
  value: number | null;
  n: number;
}
/** Each week's value of a measure over the last HISTORY_W complete weeks before `now`. */
export function series(rows: Row[], measureId: string, now: number): Point[] {
  const m = MEASURE[measureId];
  const end = weekOf(now); // the current, incomplete week is left out
  const by = new Map<number, Row[]>();
  for (const r of rows) {
    const w = weekOf(r.deliveredAt);
    if (w >= end || w < end - HISTORY_W * W) continue;
    (by.get(w) ?? by.set(w, []).get(w)!).push(r);
  }
  const out: Point[] = [];
  for (let w = end - HISTORY_W * W; w < end; w += W) {
    const rs = by.get(w) ?? [];
    const c = m.calc(rs);
    out.push({ week: w, value: m.kind === 'count' ? rs.length : rs.length >= MIN_N && c.value != null ? c.value : null, n: rs.length });
  }
  return out;
}
const levelAt = (vals: (number | null)[], upto: number) => {
  const got: number[] = [];
  for (let i = upto - 1; i >= 0 && got.length < LEVEL_W; i--) if (vals[i] != null) got.push(vals[i]!);
  return got.length >= Math.min(LEVEL_W, 3) ? got.reduce((a, b) => a + b, 0) / got.length : null;
};
const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
export interface Ahead {
  week: number;
  mid: number;
  lo: number;
  hi: number;
}
export interface Forecast {
  measure: string;
  history: Point[];
  ahead: Ahead[];
  /** share of past actuals inside their 10% to 90% range at 1 week ahead, and how many were checked */
  coverage: { share: number; n: number } | null;
  weeksWithValue: number;
  /** set when the range had to be widened to reach the forecast: which way what came differed from the past forecasts
   *  (`more` when they were too low), whether every one of them did, and the first week ahead it holds for */
  lean?: { way: 'more' | 'less'; all: boolean; fromWeek: number };
}
/** The one line to show beside a forecast that is likely to be off in a known direction; empty otherwise. */
export const leanText = (fc: Pick<Forecast, 'lean'>): string =>
  fc.lean ? `Past forecasts of this measure were ${fc.lean.all ? 'all' : 'nearly all'} too ${fc.lean.way === 'more' ? 'low' : 'high'}, so expect ${fc.lean.way} than this${fc.lean.fromWeek > 1 ? ` from week ${fc.lean.fromWeek}` : ''}.` : '';
/** The level with the 10th and 90th percentile errors added, reaching the level itself when both are on one side of it. */
const around = (lvl: number, [lo, hi]: readonly [number, number]) => ({ lo: lvl + Math.min(0, lo), hi: lvl + Math.max(0, hi) });
/** Keep a forecast inside what the measure can be: a share between 0 and 1, never below 0 for the rest except delay. */
const clamp = (measureId: string, v: number) => (MEASURE[measureId].kind === 'rate' ? Math.min(1, Math.max(0, v)) : measureId === 'delay' ? v : Math.max(0, v));
export function forecast(rows: Row[], measureId: string, now: number): Forecast | null {
  const history = series(rows, measureId, now);
  const vals = history.map((p) => p.value);
  const have = vals.filter((v) => v != null).length;
  if (have < MIN_WEEKS) return { measure: measureId, history, ahead: [], coverage: null, weeksWithValue: have };
  // past errors at each horizon: the method as of week i, against the value at week i + h - 1
  const errs: number[][] = Array.from({ length: AHEAD_W }, () => []);
  const ranges: { lo: number; hi: number; v: number }[] = [];
  for (let i = 3; i < vals.length; i++) {
    const lvl = levelAt(vals, i);
    if (lvl == null) continue;
    for (let h = 1; h <= AHEAD_W && i + h - 1 < vals.length; h++) {
      const v = vals[i + h - 1];
      if (v != null) errs[h - 1].push(v - lvl);
    }
  }
  const band = (h: number): [number, number] | null => {
    const e = errs[h - 1];
    if (e.length >= 5) return [q(e, 0.1), q(e, 0.9)];
    if (errs[0].length >= 5) {
      const s = Math.sqrt(h);
      return [q(errs[0], 0.1) * s, q(errs[0], 0.9) * s];
    }
    return null;
  };
  // coverage: each past 1-week forecast against the range built only from errors before it
  for (let i = 8; i < vals.length; i++) {
    const lvl = levelAt(vals, i);
    if (lvl == null || vals[i] == null) continue;
    const prior: number[] = [];
    for (let j = 3; j < i; j++) {
      const l2 = levelAt(vals, j);
      if (l2 != null && vals[j] != null) prior.push(vals[j]! - l2);
    }
    if (prior.length < 5) continue;
    ranges.push({ ...around(lvl, [q(prior, 0.1), q(prior, 0.9)]), v: vals[i]! });
  }
  const lvl = levelAt(vals, vals.length)!;
  const start = weekOf(now);
  const ahead: Ahead[] = [];
  let lean: Forecast['lean'];
  for (let h = 1; h <= AHEAD_W; h++) {
    const b = band(h) ?? [0, 0];
    const way = b[0] > 0 ? 'more' : b[1] < 0 ? 'less' : null;
    if (way && (!lean || lean.way === way)) {
      const past = errs[h - 1].length >= 5 ? errs[h - 1] : errs[0];
      lean = { way, all: (lean?.all ?? true) && past.every((e) => (way === 'more' ? e > 0 : e < 0)), fromWeek: lean?.fromWeek ?? h };
    }
    const r = around(lvl, b);
    ahead.push({ week: start + (h - 1) * W, mid: clamp(measureId, lvl), lo: clamp(measureId, r.lo), hi: clamp(measureId, r.hi) });
  }
  const inside = ranges.filter((r) => r.v >= r.lo && r.v <= r.hi).length;
  return { measure: measureId, history, ahead, coverage: ranges.length ? { share: inside / ranges.length, n: ranges.length } : null, weeksWithValue: have, ...(lean ? { lean } : {}) };
}

/** Forecasts for every slice of a dimension with enough weeks, busiest first. */
export function bySlice(rows: Row[], measureId: string, dim: (typeof FC_DIMS)[number], now: number): { key: string; label: string; fc: Forecast; shipments: number }[] {
  const d = DIMENSION[dim];
  const by = new Map<string, Row[]>();
  for (const r of rows) (by.get(d.key(r)) ?? by.set(d.key(r), []).get(d.key(r))!).push(r);
  return [...by.entries()]
    .map(([key, rs]) => ({ key, label: d.label(key), fc: forecast(rs, measureId, now)!, shipments: rs.length }))
    .filter((x) => x.fc.ahead.length)
    .sort((a, b) => b.shipments - a.shipments);
}

/** The range is off when, of at least 5 checked past weeks, under 65% or over 95% fell inside it — the same
 *  bounds the slice row marks amber. Exactly 65% or 95% inside is not off. */
export const rangeOff = (fc: Pick<Forecast, 'coverage'>): boolean => !!fc.coverage && fc.coverage.n >= 5 && (fc.coverage.share < 0.65 || fc.coverage.share > 0.95);

export type ForecastSliceQueue = 'attention' | 'off' | 'leaning' | 'unchecked' | 'steady' | 'all';

/** The Forecasts by slice queues (#2094), from the same coverage and lean facts each slice row states:
 *  needs attention is a range off, past forecasts leaning one way, or too few past weeks to check the range;
 *  checked and steady is the rest, so the two partition the slices. A slice can be both off and leaning. */
export function filterForecastSlices<T extends { fc: Pick<Forecast, 'coverage' | 'lean'> }>(slices: readonly T[], queue: ForecastSliceQueue): T[] {
  const off = (s: T) => rangeOff(s.fc);
  const leaning = (s: T) => !!s.fc.lean;
  const unchecked = (s: T) => !s.fc.coverage || s.fc.coverage.n < 5;
  const attention = (s: T) => off(s) || leaning(s) || unchecked(s);
  switch (queue) {
    case 'attention':
      return slices.filter(attention);
    case 'off':
      return slices.filter(off);
    case 'leaning':
      return slices.filter(leaning);
    case 'unchecked':
      return slices.filter(unchecked);
    case 'steady':
      return slices.filter((s) => !attention(s));
    case 'all':
      return [...slices];
  }
}
