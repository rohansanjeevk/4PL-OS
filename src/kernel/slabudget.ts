// SLA budget per client: how many late deliveries the month can still absorb before the client's on-time
// target is missed, and which shipments in flight are most likely to use that budget up.
//
// Measured: deliveries made this month and how many were late (the catalogue's on-time test). Estimated:
// which open shipments deliver before the month ends and how likely each is to be late. By default that
// rests on each shipment's predicted ETA (late if it is past the mode's grace); checked against the twin,
// each shipment gets a chance of delivering this month and a chance of being late, from its forecast.
// The two kinds are kept apart on screen: "late so far" is measured, "expected late" is an estimate.
import type { ShipmentState } from './types';
import { CLIENT } from './ref';
import { shipSla } from './sla';
import { monthOf } from './forecastseam';
import type { FamilyId } from './eventfamily';

const H = 3600_000;

/** Default on-time targets by client tier, until a target is set for the client: an assumption, stated on screen. */
export const DEFAULT_TARGET: Record<string, number> = { standard: 0.9, premium: 0.95 };
export type TargetEvent = { type: 'CLIENT_TARGET_SET'; clientId: string; onTime: number | null };

/** Security-pack family of each TargetEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const TARGET_EVENT_FAMILY: Record<TargetEvent['type'], FamilyId> = {
  CLIENT_TARGET_SET: 'terms',
};

export interface Target {
  value: number;
  source: 'set' | 'default';
  by?: string;
  at?: number;
}
export function projectTargets(events: { type: string; recordedAt: number; actor: string }[]): Map<string, { onTime: number; by: string; at: number }> {
  const m = new Map<string, { onTime: number; by: string; at: number }>();
  for (const e0 of events) {
    const e = e0 as typeof e0 & Partial<TargetEvent>;
    if (e.type !== 'CLIENT_TARGET_SET' || !e.clientId) continue;
    if (e.onTime == null) m.delete(e.clientId);
    else if (e.onTime > 0.5 && e.onTime <= 1) m.set(e.clientId, { onTime: e.onTime, by: e.actor, at: e.recordedAt });
  }
  return m;
}
export function targetFor(clientId: string, set: Map<string, { onTime: number; by: string; at: number }>): Target {
  const t = set.get(clientId);
  if (t) return { value: t.onTime, source: 'set', by: t.by, at: t.at };
  return { value: DEFAULT_TARGET[CLIENT[clientId]?.sla ?? 'standard'] ?? 0.9, source: 'default' };
}

/** The chance a delay drawn from a 21-point quantile grid is beyond `limitH`. */
export function chanceAbove(grid: number[], limitH: number): number {
  if (limitH <= grid[0]) return 1;
  if (limitH >= grid[grid.length - 1]) return 0;
  for (let i = 0; i < grid.length - 1; i++)
    if (limitH >= grid[i] && limitH < grid[i + 1]) {
      const frac = grid[i + 1] === grid[i] ? 1 : (limitH - grid[i]) / (grid[i + 1] - grid[i]);
      return 1 - (i + frac) / (grid.length - 1);
    }
  return 0;
}

export interface AtRisk {
  s: ShipmentState;
  chanceLate?: number; // from the twin
  chanceThisMonth?: number; // from the twin
  predictedLateH: number; // predicted ETA against plan, hours
  predictedLate: boolean; // predicted ETA past the mode's grace
}
export interface Budget {
  clientId: string;
  target: Target;
  month: string;
  delivered: number;
  late: number; // measured
  onTimeSoFar: number;
  due: number; // open shipments expected to deliver this month (count, or expected count with the twin)
  expectedTotal: number;
  allowedLate: number; // late deliveries the target allows over the month
  left: number; // allowed minus late so far
  expectedLate: number; // estimated, among those still due
  verdict: 'missed' | 'at risk' | 'on track' | 'no deliveries';
  atRisk: AtRisk[];
  basis: 'predicted ETA' | 'twin';
}

/** The queues the SLA budget client list can be filtered to (#1934): needs attention
 *  is a client whose target is out of reach or at risk, using the verdict each row
 *  already states. Filtering changes only what is shown. */
export type BudgetQueue = 'attention' | 'missed' | 'at risk' | 'on track' | 'all';
export function filterBudgets<T extends { verdict: Budget['verdict'] }>(rows: readonly T[], queue: BudgetQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'attention') return rows.filter((x) => x.verdict === 'missed' || x.verdict === 'at risk');
  return rows.filter((x) => x.verdict === queue);
}

export function slaBudget(inp: { ships: Iterable<ShipmentState>; clientId: string; target: Target; now: number; onTimeOf: (s: ShipmentState) => boolean; grids?: Map<string, number[]> }): Budget {
  const { month, from, to } = monthOf(inp.now);
  const mine = [...inp.ships].filter((s) => s.plan.clientId === inp.clientId);
  const done = mine.filter((s) => s.actualDelivery != null && s.actualDelivery >= from && s.actualDelivery < to);
  const late = done.filter((s) => !inp.onTimeOf(s)).length;
  const open = mine.filter((s) => s.actualDelivery == null);
  const basis = inp.grids && inp.grids.size ? 'twin' : 'predicted ETA';
  const rows: AtRisk[] = [];
  let due = 0,
    expectedLate = 0;
  for (const s of open) {
    const grace = shipSla(s).etaDriftH;
    const g = basis === 'twin' ? inp.grids!.get(s.id) : undefined;
    const r: AtRisk = { s, predictedLateH: s.driftH, predictedLate: s.driftH > grace };
    if (g) {
      // chance of delivering before the month ends: the delay at which plan + delay = month end
      const limit = (to - s.plannedEta) / H;
      r.chanceThisMonth = 1 - chanceAbove(g, limit);
      r.chanceLate = chanceAbove(g, grace);
      // a shipment already past its plan by more than its grace cannot still be on time
      if (inp.now - s.plannedEta > grace * H) r.chanceLate = 1;
      due += r.chanceThisMonth;
      expectedLate += r.chanceThisMonth * r.chanceLate;
      if (r.chanceThisMonth > 0.05) rows.push(r);
    } else if (s.predictedEta < to) {
      due += 1;
      if (r.predictedLate) expectedLate += 1;
      rows.push(r);
    }
  }
  const expectedTotal = done.length + due;
  const allowedLate = Math.floor((1 - inp.target.value) * expectedTotal + 1e-9);
  const left = allowedLate - late;
  const verdict: Budget['verdict'] = expectedTotal < 0.5 ? 'no deliveries' : left < 0 ? 'missed' : left - expectedLate < 0 ? 'at risk' : 'on track';
  rows.sort((a, b) => (b.chanceLate ?? 0) * (b.chanceThisMonth ?? 1) - (a.chanceLate ?? 0) * (a.chanceThisMonth ?? 1) || Number(b.predictedLate) - Number(a.predictedLate) || b.predictedLateH - a.predictedLateH);
  return { clientId: inp.clientId, target: inp.target, month, delivered: done.length, late, onTimeSoFar: done.length ? 1 - late / done.length : NaN, due, expectedTotal, allowedLate, left, expectedLate, verdict, atRisk: rows, basis };
}
