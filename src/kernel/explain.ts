// Why a figure moved, and where the hours go.
//
// 1. Change explainer. A movement in a figure between two periods is split, exactly, into the part each
//    group contributed. For a rate or a ratio every group's part is further split into a performance
//    effect (the same kind of freight did better or worse) and a mix effect (the book shifted toward or
//    away from groups that run above or below the overall figure). The parts add up to the total change.
// 2. Lead time by stage. Each delivered shipment's journey is cut into stages from its reported
//    milestones, and each stage is compared with its plan. A stage with an unreported end is a gap,
//    never a zero.
import type { MilestoneCode, Mode, ShipmentState } from './types';
import { change, MIN_N, rowChainKg, type Change, type Dimension, type Measure, type Row } from './metrics';

const H = 36e5;

// ---------- 1. change explainer ----------
interface Parts {
  num: number;
  den: number;
}
/** A measure as a numerator over a denominator, so a change in it can be split. Null for plain totals. */
function partsFor(m: Measure, cap: [number, number]): ((rows: Row[]) => Parts) | null {
  switch (m.id) {
    case 'onTime':
      return (r) => ({ num: r.filter((x) => x.onTime).length, den: r.length });
    case 'delay':
      return (r) => ({ num: r.reduce((a, x) => a + Math.min(cap[1], Math.max(cap[0], x.delayH)), 0), den: r.length });
    case 'costPerKg':
      return (r) => {
        const p = r.filter((x) => x.costInr != null);
        return { num: p.reduce((a, x) => a + x.costInr!, 0), den: p.reduce((a, x) => a + x.kg, 0) };
      };
    case 'marginPct':
      return (r) => {
        const p = r.filter((x) => x.revenueInr != null && x.costInr != null);
        return { num: p.reduce((a, x) => a + x.revenueInr! - x.costInr! + (x.recoveredInr ?? 0), 0), den: p.reduce((a, x) => a + x.revenueInr!, 0) };
      };
    case 'intensity':
      return (r) => ({ num: r.reduce((a, x) => a + rowChainKg(x) * 1000, 0), den: r.reduce((a, x) => a + x.tkm, 0) });
    case 'exceptions':
      return (r) => ({ num: r.reduce((a, x) => a + x.exceptions, 0), den: r.length });
    default:
      return null;
  }
}
const quant = (s: number[], p: number) => {
  if (!s.length) return NaN;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
};
const group = (rows: Row[], dim: Dimension) => {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const k = dim.key(r);
    let a = m.get(k);
    if (!a) m.set(k, (a = []));
    a.push(r);
  }
  return m;
};

export interface Driver {
  key: string;
  label: string;
  nNow: number;
  nBefore: number;
  valueNow: number | null;
  valueBefore: number | null;
  performance: number; // the group itself did better or worse
  mix: number; // the group's share of the book changed
  total: number;
}
export type DriverQueue = 'raised' | 'lowered' | 'none' | 'new' | 'gone' | 'all';
/** Queue filter for the driver table, by the same total effect and before/now presence each row states;
 *  raised, lowered and no effect partition the groups, at the same threshold the row shows as no effect. */
export function filterDrivers<T extends Pick<Driver, 'total' | 'valueBefore' | 'valueNow'>>(drivers: readonly T[], queue: DriverQueue): T[] {
  switch (queue) {
    case 'raised':
      return drivers.filter((d) => d.total >= 1e-12);
    case 'lowered':
      return drivers.filter((d) => d.total <= -1e-12);
    case 'none':
      return drivers.filter((d) => Math.abs(d.total) < 1e-12);
    case 'new':
      return drivers.filter((d) => d.valueBefore == null);
    case 'gone':
      return drivers.filter((d) => d.valueNow == null);
    case 'all':
      return [...drivers];
  }
}
export interface Explanation {
  measure: Measure;
  dim: Dimension;
  before: number;
  now: number;
  delta: number;
  drivers: Driver[]; // largest effect first; they sum to delta
  performance: number; // all groups together
  mix: number;
  /** 'split' = performance and mix; 'additive' = a total, where each group simply adds its own change */
  basis: 'split' | 'additive';
  /** how much of the movement the two largest drivers account for, 0..1: a guide to how clear the story is */
  concentration: number;
  verdict: Change;
  /** set when the headline is a median: the split is of the capped average instead, and says so */
  proxy?: { before: number; now: number };
}

export function explain(m: Measure, now: Row[], before: Row[], dim: Dimension): Explanation | null {
  if (!now.length || !before.length) return null;
  const pooled = [...now, ...before].map((r) => r.delayH).sort((a, b) => a - b);
  const cap: [number, number] = [quant(pooled, 0.05), quant(pooled, 0.95)];
  const parts = partsFor(m, cap);
  const gNow = group(now, dim),
    gBefore = group(before, dim);
  const keys = [...new Set([...gNow.keys(), ...gBefore.keys()])];
  const drivers: Driver[] = [];
  let v0: number, v1: number;
  if (!parts) {
    // a total: each group adds its own change
    const a = m.calc(now).value,
      b = m.calc(before).value;
    if (a == null || b == null) return null;
    v0 = b;
    v1 = a;
    for (const k of keys) {
      const rn = gNow.get(k) ?? [],
        rb = gBefore.get(k) ?? [];
      const vn = rn.length ? m.calc(rn).value : null,
        vb = rb.length ? m.calc(rb).value : null;
      drivers.push({ key: k, label: dim.label(k), nNow: rn.length, nBefore: rb.length, valueNow: vn, valueBefore: vb, performance: 0, mix: 0, total: (vn ?? 0) - (vb ?? 0) });
    }
  } else {
    const T1 = parts(now),
      T0 = parts(before);
    if (!T1.den || !T0.den) return null;
    v1 = T1.num / T1.den;
    v0 = T0.num / T0.den;
    const ref = (v0 + v1) / 2;
    for (const k of keys) {
      const rn = gNow.get(k) ?? [],
        rb = gBefore.get(k) ?? [];
      const p1 = parts(rn),
        p0 = parts(rb);
      const s1 = p1.den / T1.den,
        s0 = p0.den / T0.den;
      // a group present in only one period has no rate of its own in the other: its whole effect is mix
      const r1 = p1.den ? p1.num / p1.den : p0.den ? p0.num / p0.den : 0;
      const r0 = p0.den ? p0.num / p0.den : r1;
      const performance = (r1 - r0) * ((s0 + s1) / 2);
      const mix = (s1 - s0) * ((r0 + r1) / 2 - ref);
      drivers.push({ key: k, label: dim.label(k), nNow: rn.length, nBefore: rb.length, valueNow: p1.den ? r1 : null, valueBefore: p0.den ? r0 : null, performance, mix, total: performance + mix });
    }
  }
  drivers.sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  const gross = drivers.reduce((a, d) => a + Math.abs(d.total), 0);
  const out: Explanation = {
    measure: m,
    dim,
    before: v0,
    now: v1,
    delta: v1 - v0,
    drivers,
    performance: drivers.reduce((a, d) => a + d.performance, 0),
    mix: drivers.reduce((a, d) => a + d.mix, 0),
    basis: parts ? 'split' : 'additive',
    concentration: gross ? drivers.slice(0, 2).reduce((a, d) => a + Math.abs(d.total), 0) / gross : 0,
    verdict: change(m, now, before),
  };
  if (m.id === 'delay') {
    const a = m.calc(now).value,
      b = m.calc(before).value;
    if (a != null && b != null) out.proxy = { before: b, now: a };
  }
  return out;
}

/** The grouping that tells the clearest story: the one whose two largest drivers carry the most of the movement. */
export function clearest(m: Measure, now: Row[], before: Row[], dims: Dimension[]): Explanation | null {
  let best: Explanation | null = null;
  for (const d of dims) {
    if (d.ordered) continue; // weeks and months describe when, not why
    const e = explain(m, now, before, d);
    if (!e || e.drivers.length < 2) continue;
    if (!best || e.concentration > best.concentration + 0.02) best = e;
  }
  return best;
}

const pts = (m: Measure, v: number) => {
  const a = Math.abs(v);
  if (m.kind === 'rate' || m.unit.startsWith('%')) return `${(a * 100).toFixed(1)} points`;
  if (m.id === 'delay') return a >= 48 ? `${(a / 24).toFixed(1)} days` : `${a.toFixed(1)} hours`;
  return m.format(a);
};
const moved = (m: Measure, v: number) => (m.id === 'delay' ? (v > 0 ? 'later' : 'earlier') : v > 0 ? 'up' : 'down');
/** One plain sentence or two, written from the numbers. */
export function sentence(e: Explanation): string {
  const m = e.measure;
  const fmt = (v: number) => (m.id === 'delay' ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} h` : m.format(v));
  if (Math.abs(e.delta) < 1e-9) return `${m.name} did not move between the two periods.`;
  const head =
    m.id === 'delay'
      ? `Deliveries ran ${pts(m, e.delta)} ${moved(m, e.delta)} against plan on average (${fmt(e.before)} to ${fmt(e.now)}, extremes capped).`
      : `${m.name} went ${moved(m, e.delta)} ${pts(m, e.delta)} (${fmt(e.before)} to ${fmt(e.now)}).`;
  const same = e.drivers.filter((d) => Math.sign(d.total) === Math.sign(e.delta) && Math.abs(d.total) > Math.abs(e.delta) * 0.08).slice(0, 3);
  const against = e.drivers.filter((d) => Math.sign(d.total) === -Math.sign(e.delta) && Math.abs(d.total) > Math.abs(e.delta) * 0.15).slice(0, 1);
  const why = (d: Driver) => (e.basis === 'additive' ? '' : Math.abs(d.mix) > Math.abs(d.performance) ? ' (its share of the book changed)' : ' (its own performance)');
  let s = head;
  if (same.length) s += ` Most of it by ${e.dim.name.toLowerCase()}: ${same.map((d) => `${d.label}, ${pts(m, d.total)}${why(d)}`).join('; ')}.`;
  if (against.length) s += ` Pulling the other way: ${against[0].label}, ${pts(m, against[0].total)}.`;
  if (e.basis === 'split' && Math.abs(e.mix) > Math.abs(e.delta) * 0.25) s += ` About ${pts(m, e.mix)} of the movement is a change in the mix of freight, not in how any of it performed.`;
  return s;
}

// ---------- 2. lead time by stage ----------
export type StageId = 'first' | 'origin' | 'main' | 'discharge' | 'customs' | 'release' | 'last' | 'road' | 'warehouse' | 'handover';
export const STAGES: { id: StageId; name: string; what: string }[] = [
  { id: 'first', name: 'First mile', what: 'Road pick-up to arrival at the port, airport or hub.' },
  { id: 'origin', name: 'Origin port or airport', what: 'Received at the terminal until the vessel sails or the flight departs.' },
  { id: 'main', name: 'Sea or air transit', what: 'Departure to arrival at the destination port or airport.' },
  { id: 'discharge', name: 'Discharge', what: 'Vessel arrival until the container is discharged.' },
  { id: 'customs', name: 'Customs', what: 'Discharge or arrival until customs clears the freight.' },
  { id: 'release', name: 'Release', what: 'Cleared (or discharged, where there is no clearance) until available to collect.' },
  { id: 'warehouse', name: 'Warehouse dwell', what: 'Time between receipt into a warehouse and dispatch from it.' },
  { id: 'handover', name: 'Waiting between legs', what: 'From the last step of one leg to the first step of the next.' },
  { id: 'last', name: 'Last mile', what: 'Road pick-up after the main leg until delivery.' },
  { id: 'road', name: 'Road transit', what: 'Pick-up to delivery on a road-only shipment.' },
];
const stageOf = (mode: Mode, a: MilestoneCode, b: MilestoneCode, pos: 'before' | 'after' | 'only'): StageId | null => {
  if (mode === 'warehouse') return 'warehouse';
  if (mode === 'road') return pos === 'only' ? 'road' : pos === 'before' ? 'first' : 'last';
  if (a === 'DEPARTED' && b === 'ARRIVED') return 'main';
  if (b === 'DEPARTED' || b === 'LOADED') return 'origin';
  if (b === 'DISCHARGED') return 'discharge';
  if (b === 'CUSTOMS_CLEARED') return 'customs';
  if (b === 'AVAILABLE') return 'release';
  return null;
};
export interface Span {
  stage: StageId;
  plannedH: number;
  actualH: number | null; // null = an end of it was never reported
}
/** A shipment's journey as stages, in order, each with its planned and (where both ends were reported) actual hours. */
export function spans(s: ShipmentState): Span[] {
  const out: Span[] = [];
  const add = (stage: StageId, plannedH: number, actualH: number | null) => {
    const last = out[out.length - 1];
    if (last && last.stage === stage) {
      last.plannedH += plannedH;
      last.actualH = last.actualH == null || actualH == null ? null : last.actualH + actualH;
    } else out.push({ stage, plannedH, actualH });
  };
  const mainIdx = s.legs.findIndex((l) => l.mode === 'ocean' || l.mode === 'air');
  s.legs.forEach((l, i) => {
    const pos = mainIdx < 0 ? 'only' : i < mainIdx ? 'before' : 'after';
    if (i > 0) {
      const p = s.legs[i - 1].milestones[s.legs[i - 1].milestones.length - 1],
        n = l.milestones[0];
      if (p && n) add('handover', (n.plannedAt - p.plannedAt) / H, p.act != null && n.act != null ? (n.act - p.act) / H : null);
    }
    for (let j = 1; j < l.milestones.length; j++) {
      const a = l.milestones[j - 1],
        b = l.milestones[j];
      const st = stageOf(l.mode, a.code, b.code, pos);
      if (!st) continue;
      add(st, (b.plannedAt - a.plannedAt) / H, a.act != null && b.act != null ? (b.act - a.act) / H : null);
    }
  });
  return out;
}
export interface StageStat {
  stage: StageId;
  name: string;
  what: string;
  n: number; // shipments that pass through this stage
  reported: number; // of those, both ends reported
  plannedH: number; // median planned
  actualH: number | null; // median actual, on the reported ones
  p25: number | null;
  p75: number | null;
  overH: number | null; // median of actual minus planned
  /** against the previous period: the change in hours over plan, and whether it is more than chance */
  trend?: { deltaH: number; verdict: 'longer' | 'shorter' | 'unclear' | 'few' };
}
const med = (a: number[]) => quant([...a].sort((x, y) => x - y), 0.5);
/** Two-sided p for two samples (rank test, normal approximation). */
function pRanks(a: number[], b: number[]) {
  const all = [...a.map((v) => ({ v, g: 0 })), ...b.map((v) => ({ v, g: 1 }))].sort((x, y) => x.v - y.v);
  const n = all.length;
  let ra = 0,
    tie = 0;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && all[j].v === all[i].v) j++;
    const t = j - i;
    tie += t * t * t - t;
    for (let k = i; k < j; k++) if (all[k].g === 0) ra += (i + j + 1) / 2;
    i = j;
  }
  const n1 = a.length,
    n2 = b.length;
  const sd = Math.sqrt(((n1 * n2) / 12) * (n + 1 - tie / (n * (n - 1))));
  if (!sd) return 1;
  const z = Math.abs(ra - (n1 * (n1 + 1)) / 2 - (n1 * n2) / 2) / sd;
  const t = 1 / (1 + 0.2316419 * z);
  return 2 * 0.3989423 * Math.exp((-z * z) / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
}
export function stageStats(now: Row[], before: Row[] = []): StageStat[] {
  const collect = (rows: Row[]) => {
    const m = new Map<StageId, { planned: number[]; actual: number[]; over: number[]; n: number }>();
    for (const r of rows)
      for (const sp of spans(r.s)) {
        let a = m.get(sp.stage);
        if (!a) m.set(sp.stage, (a = { planned: [], actual: [], over: [], n: 0 }));
        a.n++;
        a.planned.push(sp.plannedH);
        if (sp.actualH != null) {
          a.actual.push(sp.actualH);
          a.over.push(sp.actualH - sp.plannedH);
        }
      }
    return m;
  };
  const a = collect(now),
    b = collect(before);
  return STAGES.filter((st) => a.has(st.id)).map((st) => {
    const x = a.get(st.id)!;
    const s = [...x.actual].sort((p, q) => p - q);
    const out: StageStat = {
      stage: st.id,
      name: st.name,
      what: st.what,
      n: x.n,
      reported: x.actual.length,
      plannedH: med(x.planned),
      actualH: s.length ? quant(s, 0.5) : null,
      p25: s.length ? quant(s, 0.25) : null,
      p75: s.length ? quant(s, 0.75) : null,
      overH: x.over.length ? med(x.over) : null,
    };
    const y = b.get(st.id);
    if (y && before.length) {
      if (x.over.length < MIN_N || y.over.length < MIN_N) out.trend = { deltaH: x.over.length && y.over.length ? med(x.over) - med(y.over) : 0, verdict: 'few' };
      else {
        const d = med(x.over) - med(y.over);
        out.trend = { deltaH: d, verdict: pRanks(x.over, y.over) < 0.05 && d !== 0 ? (d > 0 ? 'longer' : 'shorter') : 'unclear' };
      }
    }
    return out;
  });
}
