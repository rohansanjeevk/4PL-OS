// What changed this week (#201): every testable measure, for the whole book and its slices, over the last
// 7 days against the 28 days before.
//
//   real        only what `change()` calls a real change (metrics.ts). Because hundreds of slices are tested at
//               once, some would pass by chance alone, so the findings must also pass a false discovery
//               control (Benjamini-Hochberg at 10%): of the findings kept, about one in ten or fewer would be
//               chance
//   impact      shipments in the slice this week times the size of the change against before (capped at
//               double), so a big change on a busy lane ranks above the same change on a quiet one. Each
//               finding also states what the change means in its own unit: shipments late, hours, exceptions,
//               rupees (internal) or kilograms of CO2e (an estimate)
//   folded      a wider finding whose change disappears once a narrower finding’s shipments are taken out is
//               shown under the narrower one as explained by it, and ranked after every finding of its own
//   slices      the whole book, each client, lane, carrier, mode, origin and destination, and each carrier on
//               each lane, where a slip usually starts; a slice needs 8 shipments on each side
import type { Row } from './metrics';
import { DIMENSION, MEASURE, MIN_N, change, type Measure, type Verdict } from './metrics';

const D = 864e5;
export const WEEK_D = 7;
export const BASE_D = 28;
export const FDR = 0.1;
export const SCAN_MEASURES = ['onTime', 'delay', 'exceptions', 'costPerKg', 'intensity'] as const;
export const SCAN_DIMS = ['client', 'lane', 'carrier', 'mode', 'origin', 'destination'] as const;

export interface Finding {
  measure: string;
  dim: string | null; // null = the whole book
  key: string;
  label: string; // "Maersk" or "Shanghai → Nhava Sheva", or "All shipments"
  now: { value: number; n: number; lo?: number; hi?: number };
  before: { value: number; n: number; lo?: number; hi?: number };
  delta: number;
  verdict: Verdict;
  p: number;
  impact: number;
  /** what the change means this week, in the measure's own terms */
  effect: string;
  /** a wider slice whose change disappears once a narrower finding’s shipments are taken out: the narrower one's label */
  explainedBy?: string;
  internal: boolean;
  estimate: boolean;
  sids: string[]; // the worst eight of the slice's shipments this week
  all: string[]; // every shipment in the slice this week
}

/** Benjamini-Hochberg: which of these p-values to keep at the given false discovery rate. */
export function bh(ps: number[], q = FDR): boolean[] {
  const idx = ps.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  let cut = -1;
  idx.forEach((x, r) => {
    if (x.p <= ((r + 1) / ps.length) * q) cut = r;
  });
  const keep = ps.map(() => false);
  for (let r = 0; r <= cut; r++) keep[idx[r].i] = true;
  return keep;
}

const fmtN = (v: number) => (Math.abs(v) >= 10 ? Math.round(v).toLocaleString('en-IN') : v.toFixed(1));
function effectOf(m: Measure, now: Row[], delta: number): string {
  const n = now.length;
  if (m.id === 'onTime') return `about ${fmtN(Math.abs(delta) * n)} ${delta < 0 ? 'more' : 'fewer'} late deliveries this week than the earlier rate would give`;
  if (m.id === 'delay') return `the typical delivery ${Math.abs(delta) < 1 ? `${Math.round(Math.abs(delta) * 60)} minutes` : `${fmtN(Math.abs(delta))} hours`} ${delta > 0 ? 'later' : 'earlier'} against plan`;
  if (m.id === 'exceptions') return `about ${fmtN(Math.abs(delta) * n)} ${delta > 0 ? 'more' : 'fewer'} exceptions this week`;
  if (m.id === 'costPerKg') {
    const kg = now.filter((r) => r.costInr != null).reduce((a, r) => a + r.kg, 0);
    return `about ₹${fmtN(Math.abs(delta) * kg)} ${delta > 0 ? 'more' : 'less'} freight cost on this week's weight (internal)`;
  }
  if (m.id === 'intensity') {
    const tkm = now.reduce((a, r) => a + r.tkm, 0);
    return `about ${fmtN((Math.abs(delta) * tkm) / 1000)} kg CO2e ${delta > 0 ? 'more' : 'less'} on this week's tonne-km (an estimate)`;
  }
  return '';
}
/** The worst shipments of a slice for a measure, for listing under the finding. */
function worst(m: Measure, rows: Row[]): string[] {
  const score = (r: Row) => (m.id === 'onTime' ? (r.onTime ? 0 : 1) * 1e6 + r.delayH : m.id === 'exceptions' ? r.exceptions : m.testOn ? (m.testOn(r) ?? -Infinity) : r.delayH);
  const sorted = [...rows].sort((a, b) => score(b) - score(a));
  return sorted.slice(0, 8).map((r) => r.id);
}

/**
 * Scan the rows delivered in [now - 35 days, now): the last 7 days against the 28 before. `rows` must already
 * respect the person's role (internal measures are scanned only when `internal` is allowed).
 */
export function scan(rows: Row[], now: number, opts: { internal?: boolean; measures?: readonly string[] } = {}): Finding[] {
  const cut = now - WEEK_D * D;
  const from = cut - BASE_D * D;
  const cur = rows.filter((r) => r.deliveredAt >= cut && r.deliveredAt < now);
  const base = rows.filter((r) => r.deliveredAt >= from && r.deliveredAt < cut);
  const ms = (opts.measures ?? SCAN_MEASURES).map((id) => MEASURE[id]).filter((m) => m && (opts.internal || !m.internal));
  const cand: Omit<Finding, 'impact' | 'effect' | 'sids' | 'all'>[] = [];
  const rowsOf = new Map<string, [Row[], Row[]]>();
  const slices: { dim: string | null; key: string; label: string; a: Row[]; b: Row[] }[] = [{ dim: null, key: '', label: 'All shipments', a: cur, b: base }];
  for (const d of SCAN_DIMS) {
    const dim = DIMENSION[d];
    const by = new Map<string, [Row[], Row[]]>();
    for (const r of cur) {
      const k = dim.key(r);
      (by.get(k) ?? by.set(k, [[], []]).get(k)!)[0].push(r);
    }
    for (const r of base) {
      const k = dim.key(r);
      if (by.has(k)) by.get(k)![1].push(r);
    }
    for (const [k, [a, b]] of by) if (a.length >= MIN_N && b.length >= MIN_N) slices.push({ dim: d, key: k, label: dim.label(k), a, b });
  }
  // a carrier on one lane: where a slip usually starts, and too narrow to show in either alone
  {
    const by = new Map<string, [Row[], Row[]]>();
    const key = (r: Row) => `${DIMENSION.carrier.key(r)}@${DIMENSION.lane.key(r)}`;
    for (const r of cur) (by.get(key(r)) ?? by.set(key(r), [[], []]).get(key(r))!)[0].push(r);
    for (const r of base) by.get(key(r))?.[1].push(r);
    for (const [k, [a, b]] of by) {
      if (a.length < MIN_N || b.length < MIN_N) continue;
      const [c, l] = k.split('@');
      slices.push({ dim: 'carrierLane', key: k, label: `${DIMENSION.carrier.label(c)} on ${DIMENSION.lane.label(l)}`, a, b });
    }
  }
  for (const sl of slices) {
    rowsOf.set(`${sl.dim}|${sl.key}`, [sl.a, sl.b]);
    for (const m of ms) {
      const c = change(m, sl.a, sl.b);
      if (c.p == null || c.delta == null) continue;
      const x = m.calc(sl.a),
        y = m.calc(sl.b);
      if (x.value == null || y.value == null) continue;
      cand.push({ measure: m.id, dim: sl.dim, key: sl.key, label: sl.label, now: { value: x.value, n: x.n, lo: x.lo, hi: x.hi }, before: { value: y.value, n: y.n, lo: y.lo, hi: y.hi }, delta: c.delta, verdict: c.verdict, p: c.p, internal: !!m.internal, estimate: !!m.estimate });
    }
  }
  const keep = bh(cand.map((c) => c.p));
  const found: Finding[] = cand
    .filter((c, i) => keep[i] && (c.verdict === 'better' || c.verdict === 'worse' || c.verdict === 'changed'))
    .map((c) => {
      const m = MEASURE[c.measure];
      const [a] = rowsOf.get(`${c.dim}|${c.key}`)!;
      const rel = Math.min(2, Math.abs(c.delta) / Math.max(Math.abs(c.before.value), m.kind === 'rate' ? 0.05 : 1e-9));
      return { ...c, impact: a.length * rel, effect: effectOf(m, a, c.delta), sids: worst(m, a), all: a.map((r) => r.id) };
    });
  // a wider finding is explained by a narrower one of the same measure and direction when taking the narrower
  // slice's shipments out leaves no real change: it is folded under the narrower one
  for (const w of found) {
    const [wa, wb] = rowsOf.get(`${w.dim}|${w.key}`)!;
    const ids = new Set(wa.map((r) => r.id));
    const narrower = found.filter((n) => n !== w && n.measure === w.measure && n.verdict === w.verdict && rowsOf.get(`${n.dim}|${n.key}`)![0].length < wa.length && rowsOf.get(`${n.dim}|${n.key}`)![0].every((r) => ids.has(r.id))).sort((x, y) => rowsOf.get(`${x.dim}|${x.key}`)![0].length - rowsOf.get(`${y.dim}|${y.key}`)![0].length || y.impact - x.impact); // the narrowest explanation first
    for (const n of narrower) {
      const [na, nb] = rowsOf.get(`${n.dim}|${n.key}`)!;
      const out = new Set([...na, ...nb].map((r) => r.id));
      const c = change(MEASURE[w.measure], wa.filter((r) => !out.has(r.id)), wb.filter((r) => !out.has(r.id)));
      if (c.verdict !== w.verdict) {
        w.explainedBy = n.label;
        break;
      }
    }
  }
  return found.sort((x, y) => Number(!!x.explainedBy) - Number(!!y.explainedBy) || y.impact - x.impact || x.p - y.p);
}

/** Findings a person sees first: declines, then the rest; each measure and slice once. */
export function headline(f: Finding[]): { worse: Finding[]; better: Finding[]; other: Finding[]; explained: Finding[] } {
  const own = f.filter((x) => !x.explainedBy);
  return { worse: own.filter((x) => x.verdict === 'worse'), better: own.filter((x) => x.verdict === 'better'), other: own.filter((x) => x.verdict === 'changed'), explained: f.filter((x) => x.explainedBy) };
}

/** The queues the What changed screen filters its findings by (#1998, part of #564): declines and
 *  improvements are a finding’s own verdict, a wider finding explained by a narrower one sits in the
 *  explained queue whatever its verdict, and other changes are clear but neither good nor bad. The four
 *  queues partition the findings, by the same meanings `headline()` groups and the summary counts. */
export type FindingQueue = 'declines' | 'improvements' | 'other' | 'explained' | 'all';
export function filterFindings(f: Finding[], queue: FindingQueue): Finding[] {
  if (queue === 'all') return [...f];
  const h = headline(f);
  if (queue === 'declines') return h.worse;
  if (queue === 'improvements') return h.better;
  if (queue === 'other') return h.other;
  return h.explained;
}
