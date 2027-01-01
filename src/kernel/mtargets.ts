// Targets on any measure (#205): a target for any forecastable measure, for the book or a client, lane or
// carrier, and whether it will be met.
//
//   target      a value and a direction taken from the measure (better high: at least; better low: at most).
//               Set by an admin. A client's on-time target stays where it is set today (the SLA budget, or the
//               client's contract) and is read from there, so there is one target per thing
//   standing    from the forecast (mforecast.ts) over the next 4 weeks: likely when the whole 10% to 90% range
//               of the average of those weeks is on the right side of the target, unlikely when all of it is
//               on the wrong side, and uncertain when the target falls inside the range. The last 4 weeks'
//               actual value is shown beside it. With no forecast the standing is not known
//   at risk     when a target's standing turns unlikely, a TARGET_AT_RISK event is recorded, once per target per
//               week (its id carries both), for the alert channels to pick up. Nothing is sent from the page
import type { KernelEvent } from './types';
import type { Row } from './metrics';
import { DIMENSION, MEASURE } from './metrics';
import { forecast, weekOf, type Forecast } from './mforecast';
import type { FamilyId } from './eventfamily';

export const HORIZON_W = 4;
export type TargetDim = 'all' | 'client' | 'lane' | 'carrier';
export interface MTarget {
  measure: string;
  dim: TargetDim;
  key: string; // '' for the whole book
  value: number;
}
export type MTargetEvent =
  | { type: 'MEASURE_TARGET_SET'; target: MTarget }
  | { type: 'MEASURE_TARGET_REMOVED'; measure: string; dim: TargetDim; key: string }
  | { type: 'TARGET_AT_RISK'; measure: string; dim: TargetDim; key: string; week: number; target: number; mid: number; lo: number; hi: number };

/** Security-pack family of each MTargetEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const M_TARGET_EVENT_FAMILY: Record<MTargetEvent['type'], FamilyId> = {
  MEASURE_TARGET_SET: 'terms',
  MEASURE_TARGET_REMOVED: 'terms',
  TARGET_AT_RISK: 'exceptions',
};

export const tKey = (t: { measure: string; dim: TargetDim; key: string }) => `${t.measure}|${t.dim}|${t.key}`;

type Ev<T extends MTargetEvent['type']> = Extract<KernelEvent, { type: T }>;
export function projectMTargets(events: KernelEvent[]): { targets: Map<string, MTarget & { by: string; at: number }>; risks: Map<string, number[]> } {
  const targets = new Map<string, MTarget & { by: string; at: number }>();
  const risks = new Map<string, number[]>(); // target key -> weeks flagged
  for (const e of events) {
    if (e.type === 'MEASURE_TARGET_SET') {
      const t = (e as Ev<'MEASURE_TARGET_SET'>).target;
      const m = t && MEASURE[t.measure];
      if (!m || !m.better || !['all', 'client', 'lane', 'carrier'].includes(t.dim) || typeof t.key !== 'string' || (t.dim === 'all') !== (t.key === '') || !Number.isFinite(t.value)) continue;
      if (m.kind === 'rate' && (t.value <= 0 || t.value > 1)) continue;
      targets.set(tKey(t), { ...t, by: e.actor, at: e.recordedAt });
    } else if (e.type === 'MEASURE_TARGET_REMOVED') targets.delete(tKey(e as Ev<'MEASURE_TARGET_REMOVED'>));
    else if (e.type === 'TARGET_AT_RISK') {
      const x = e as Ev<'TARGET_AT_RISK'>;
      const k = tKey(x);
      risks.set(k, [...(risks.get(k) ?? []), x.week]);
    }
  }
  return { targets, risks };
}

/** Rows of a target's slice. */
export function sliceRows(rows: Row[], t: { dim: TargetDim; key: string }): Row[] {
  return t.dim === 'all' ? rows : rows.filter((r) => DIMENSION[t.dim].key(r) === t.key);
}
export type Standing = 'likely' | 'uncertain' | 'unlikely' | 'unknown';
export interface TargetView extends MTarget {
  source: 'set here' | 'SLA budget' | 'client default';
  label: string;
  standing: Standing;
  ahead?: { mid: number; lo: number; hi: number }; // the average of the next 4 weeks
  last4?: number | null; // the last 4 weeks' actual value
  fc: Forecast | null;
}
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
/** Where a target stands, from the forecast for its slice. */
export function standing(rows: Row[], t: MTarget, now: number): Omit<TargetView, 'source' | 'label'> {
  const m = MEASURE[t.measure];
  const fc = forecast(sliceRows(rows, t), t.measure, now);
  if (!fc || !fc.ahead.length) return { ...t, standing: 'unknown', fc };
  const next = fc.ahead.slice(0, HORIZON_W);
  const ahead = { mid: avg(next.map((a) => a.mid)), lo: avg(next.map((a) => a.lo)), hi: avg(next.map((a) => a.hi)) };
  const ok = (v: number) => (m.better === 'high' ? v >= t.value : v <= t.value);
  const s: Standing = ok(ahead.lo) && ok(ahead.hi) ? 'likely' : !ok(ahead.lo) && !ok(ahead.hi) ? 'unlikely' : 'uncertain';
  const recent = sliceRows(rows, t).filter((r) => r.deliveredAt >= weekOf(now) - HORIZON_W * 7 * 864e5 && r.deliveredAt < weekOf(now));
  return { ...t, standing: s, ahead, last4: recent.length ? m.calc(recent).value : null, fc };
}
/** Every target: those set here, and each client's on-time target from where it is kept today. */
export function views(rows: Row[], set: Map<string, MTarget & { by: string; at: number }>, clientOnTime: { clientId: string; value: number; source: 'set' | 'default' }[], now: number): TargetView[] {
  const label = (t: MTarget) => (t.dim === 'all' ? 'All shipments' : DIMENSION[t.dim].label(t.key));
  const out: TargetView[] = [...set.values()].map((t) => ({ ...standing(rows, t, now), source: 'set here' as const, label: label(t) }));
  for (const c of clientOnTime) {
    const t: MTarget = { measure: 'onTime', dim: 'client', key: c.clientId, value: c.value };
    if (set.has(tKey(t))) continue;
    if (!rows.some((r) => r.s.plan.clientId === c.clientId)) continue;
    out.push({ ...standing(rows, t, now), source: c.source === 'set' ? 'SLA budget' : 'client default', label: label(t) });
  }
  const rank: Record<Standing, number> = { unlikely: 0, uncertain: 1, unknown: 2, likely: 3 };
  return out.sort((a, b) => rank[a.standing] - rank[b.standing] || a.label.localeCompare(b.label));
}
/** The queues the Targets list can be filtered to (#1904): needs attention is unlikely or
 *  uncertain, in the same standing meanings the summary already counts; the rest are one
 *  standing each. Filtering changes only what is shown; it never sets a target or records
 *  one as at risk. */
export type TargetQueue = 'attention' | Standing | 'all';
export function filterTargets<T extends { standing: Standing }>(rows: readonly T[], queue: TargetQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'attention') return rows.filter((x) => x.standing === 'unlikely' || x.standing === 'uncertain');
  return rows.filter((x) => x.standing === queue);
}
/** The at-risk events still to record this week: unlikely targets not yet flagged for this week. */
export function newRisks(v: TargetView[], risks: Map<string, number[]>, now: number): MTargetEvent[] {
  const week = weekOf(now);
  return v
    .filter((t) => t.standing === 'unlikely' && t.ahead && !(risks.get(tKey(t)) ?? []).includes(week))
    .map((t) => ({ type: 'TARGET_AT_RISK', measure: t.measure, dim: t.dim, key: t.key, week, target: t.value, mid: t.ahead!.mid, lo: t.ahead!.lo, hi: t.ahead!.hi }));
}
