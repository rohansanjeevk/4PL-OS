// The arithmetic behind the spread charts (#1077): which value a shipment's dot sits at, a measure by day, the
// scale that keeps a few extreme shipments from flattening the rest, and where each dot goes. No drawing here.
// Every figure comes from the measure's own definition in metrics.ts: a dot is the measure worked out on one shipment.
import { MEASURE, quantile, type Cell, type Dimension, type Group, type Measure, type Row } from '@/kernel/metrics';

/** Days and groups with fewer shipments than this are drawn smaller or listed last: too few to read much into. */
export const FEW = 6;

/** The measure the dots show. "On time" and "delivered" are the same for every shipment of a kind, so their dots show
 *  hours against plan instead. */
export const dotMeasure = (m: Measure): Measure => (m.kind === 'rate' || m.kind === 'count' ? MEASURE.delay : m);

export interface Dot {
  id: string;
  row: Row;
  v: number;
}
/** One dot per shipment that has a value; shipments without one (no rate, say) are left out. */
export function dots(rows: readonly Row[], m: Measure): Dot[] {
  const out: Dot[] = [];
  for (const row of rows) {
    const v = m.calc([row]).value;
    if (v != null && Number.isFinite(v)) out.push({ id: row.id, row, v });
  }
  return out;
}

/** Local midnight at the start of the day; the days of a calendar step by date, so a clock change moves none of them. */
export const dayStart = (t: number) => new Date(t).setHours(0, 0, 0, 0);
export const addDays = (t: number, n: number) => {
  const d = new Date(t);
  d.setDate(d.getDate() + n);
  return d.getTime();
};

export interface Day {
  t: number;
  week: number; // column
  dow: number; // row, Monday 0
  cell: Cell;
}
/** The measure for each day from `from` to `to`, days without a delivery included. */
export function byDay(rows: readonly Row[], m: Measure, from: number, to: number): Day[] {
  const by = new Map<number, Row[]>();
  for (const r of rows) {
    const t = dayStart(r.deliveredAt);
    const a = by.get(t);
    if (a) a.push(r);
    else by.set(t, [r]);
  }
  const out: Day[] = [];
  const first = dayStart(from);
  const lead = (new Date(first).getDay() + 6) % 7;
  for (let t = first, i = 0; t < to; t = addDays(t, 1), i++) {
    const rs = by.get(t) ?? [];
    out.push({ t, week: Math.floor((i + lead) / 7), dow: (i + lead) % 7, cell: rs.length ? m.calc(rs) : { value: null, n: 0 } });
  }
  return out;
}

/** The part of the scale worth drawing: all the values, unless a few lie far outside the rest (more than three times the
 *  middle half's width beyond it). Those are drawn at the edge and counted there. */
export function domain(vs: readonly number[]): [number, number] {
  if (!vs.length) return [0, 1];
  let min = Infinity,
    max = -Infinity;
  for (const v of vs) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const a = [...vs];
  const q1 = quantile(a, 0.25)!,
    q3 = quantile(a, 0.75)!;
  const w = 3 * (q3 - q1);
  let lo = w ? Math.max(min, q1 - w) : min,
    hi = w ? Math.min(max, q3 + w) : max;
  if (lo === hi) {
    lo -= Math.abs(lo) * 0.1 || 1;
    hi += Math.abs(hi) * 0.1 || 1;
  }
  const pad = (hi - lo) * 0.04;
  return [min >= 0 ? Math.max(0, lo - pad) : lo - pad, hi + pad];
}

/** Where a value sits along a shared axis, 0 to 1. */
export interface Scale {
  lo: number;
  hi: number;
  /** each equal step multiplies: for amounts whose large ones are many times the usual */
  log: boolean;
  /** how many values lie past each end, to be drawn apart */
  under: number;
  over: number;
  at: (v: number) => number;
  inv: (t: number) => number;
}
export function scaleFor(vs: readonly number[]): Scale {
  const mid = quantile([...vs], 0.5) ?? 0,
    q1 = quantile([...vs], 0.25) ?? 0,
    top = quantile([...vs], 0.95) ?? 0;
  const log = q1 > 0 && vs.every((v) => v > 0) && top > 8 * mid;
  // in tens there is room for every value, so only an even scale sets the far ones apart
  const [lo, b] = log ? [Math.log10(quantile([...vs], 0)!) - 0.04, Math.log10(quantile([...vs], 1)!) + 0.04] : domain(vs);
  const f = log ? Math.log10 : (v: number) => v;
  return {
    lo: log ? 10 ** lo : lo,
    hi: log ? 10 ** b : b,
    log,
    under: vs.filter((v) => f(v) < lo).length,
    over: vs.filter((v) => f(v) > b).length,
    at: (v) => Math.min(1, Math.max(0, (f(v) - lo) / (b - lo))),
    inv: (t) => (log ? 10 ** (lo + t * (b - lo)) : lo + t * (b - lo)),
  };
}
/** Round values on a scale in tens: 1, 10, 100, with 2 and 5 between where there is room. */
export function logTicks(lo: number, hi: number, n: number): number[] {
  const of = (steps: number[]) => {
    const out: number[] = [];
    for (let e = Math.floor(Math.log10(lo)); e <= Math.log10(hi); e++) for (const s of steps) if (s * 10 ** e >= lo && s * 10 ** e <= hi) out.push(Number((s * 10 ** e).toPrecision(1)));
    return out;
  };
  const fine = of([1, 2, 5]);
  return fine.length <= n + 1 ? fine : of([1]);
}

const HOURS = [1, 2, 3, 6, 12, 24, 48, 96, 168, 336];
/** Round tick values inside a scale, about `n` of them; hours step by parts of a day. */
export function ticks(lo: number, hi: number, n: number, hours = false): number[] {
  const raw = (hi - lo) / Math.max(1, n);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = (hours && HOURS.find((s) => s >= raw)) || [1, 2, 5, 10].map((s) => s * mag).find((s) => s >= raw * 0.999)!;
  const out: number[] = [];
  for (let i = Math.ceil(lo / step); i * step <= hi; i++) out.push(i * step || 0);
  return out;
}

/** Which of `k` steps a value falls in, from faint (0) to strong. Stronger is worse where a measure has a good direction. */
export function shade(v: number, [lo, hi]: [number, number], better: Measure['better'], k = 5): number {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo || 1)));
  const i = Math.min(k - 1, Math.floor(t * k));
  return better === 'high' ? k - 1 - i : i;
}

/** Puts dots of radius `r` beside each other around a centre line, none overlapping. Exact for a few hundred; with more,
 *  dots are stacked in columns one dot wide, which costs far less and looks the same. */
function pack(xs: readonly number[], r: number): number[] {
  const d = 2 * r + 1;
  const ys = new Array<number>(xs.length).fill(0);
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b] || a - b);
  if (xs.length > 800) {
    const cols = new Map<number, number>();
    for (const i of order) {
      const c = Math.round(xs[i] / d);
      const n = cols.get(c) ?? 0;
      cols.set(c, n + 1);
      ys[i] = (n % 2 ? 1 : -1) * Math.ceil(n / 2) * d;
    }
    return ys;
  }
  let start = 0;
  order.forEach((i, at) => {
    while (xs[i] - xs[order[start]] >= d) start++;
    const near = order.slice(start, at);
    const tries = [0];
    for (const j of near) {
      const dy = Math.sqrt(Math.max(0, d * d - (xs[i] - xs[j]) ** 2));
      tries.push(ys[j] + dy, ys[j] - dy);
    }
    tries.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
    ys[i] = tries.find((y) => near.every((j) => (xs[i] - xs[j]) ** 2 + (y - ys[j]) ** 2 >= d * d - 1e-6)) ?? 0;
  });
  return ys;
}

/** Heights for a beeswarm that fits `half` above and below its centre line: the largest dots, up to `rMax`, that fit. If
 *  the smallest still do not, the pile is pressed together and dots overlap (`tight`). */
export function swarm(xs: readonly number[], half: number, rMax = 5, rMin = 1.5): { ys: number[]; r: number; tight: boolean } {
  for (let r = rMax; ; r -= 0.5) {
    const ys = pack(xs, r);
    const reach = ys.reduce((a, y) => Math.max(a, Math.abs(y)), 0);
    if (reach + r <= half) return { ys, r, tight: false };
    if (r <= rMin) return { ys: ys.map((y) => (y * (half - r)) / reach), r, tight: true };
  }
}

/** Groups in reading order: worst first where the measure has a good direction, otherwise most shipments first. Groups with few shipments come last. */
export function rank(groups: readonly Group[], m: Measure, ordered = false): Group[] {
  if (ordered) return [...groups].sort((a, b) => a.key.localeCompare(b.key));
  const v = (g: Group) => (g.cells[m.id]?.value ?? 0) * (m.better === 'high' ? 1 : -1);
  return [...groups].sort((a, b) => Number(a.cells[m.id].n < FEW) - Number(b.cells[m.id].n < FEW) || (m.better && a.cells[m.id].n >= FEW ? v(a) - v(b) : 0) || b.rows.length - a.rows.length || a.label.localeCompare(b.label));
}

// ---------- linked selection ----------
/** What is picked across the charts. The parts narrow each other: a lane and a day is that lane on that day. */
export interface Sel {
  day?: number;
  group?: string;
  range?: [number, number];
}
export const hasSel = (s: Sel) => s.day != null || s.group != null || s.range != null;
export function picked(ds: readonly Dot[], s: Sel, dim: Dimension): Dot[] {
  return ds.filter((d) => (s.day == null || dayStart(d.row.deliveredAt) === s.day) && (s.group == null || dim.key(d.row) === s.group) && (!s.range || (d.v >= s.range[0] && d.v <= s.range[1])));
}
