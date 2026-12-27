// Branch futures (#1493): the shipments still open in a branch and as things stand, each played forward many times by the
// digital twin on the same random draws, as the stress test does (stress.ts). A shipment that is in both gets the same
// futures in both, so what differs is what was decided in the branch, not luck. A forecast, simulated: never added to a
// measured figure (rule 10), and never called a real change (rule 9: that is change() on deliveries, in branchmerge.ts).
import type { ShipmentState } from './types';
import type { Incident } from './radar';
import { runTwin, DEFAULT_COST, type CostModel, type StepModel } from './twin';

export interface BranchFutures {
  runs: number;
  /** open shipments played in each */
  todayN: number;
  branchN: number;
  /** expected late deliveries across the futures */
  lateToday: number;
  lateBranch: number;
  /** the branch minus things as they stand, future by future: expected, and the 10th to 90th percentile */
  lateDiff: number;
  lateRange: [number, number];
  /** of the futures, the share in which the branch has fewer late deliveries, and the share with more */
  fewer: number;
  more: number;
  /** cost of lateness, INR, at the assumed cost of a day late: an estimate */
  costDiff: number;
  costRange: [number, number];
  verdict: 'better' | 'worse' | 'unclear' | 'none';
  first: string;
}

const q = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)))] ?? 0;

/**
 * Plays both books of open shipments `runs` times from the same moment `now`, on draws fixed by shipment id: each id
 * gets one place in a shared order, so the same shipment draws the same futures in both runs.
 */
export function branchFutures(model: StepModel, today: Iterable<ShipmentState>, branch: Iterable<ShipmentState>, now: number, incidents: Incident[] = [], runs = 200, cost: CostModel = DEFAULT_COST): BranchFutures {
  const a = [...today].filter((s) => !s.actualDelivery);
  const b = [...branch].filter((s) => !s.actualDelivery);
  const ids = [...new Set([...a, ...b].map((s) => s.id))].sort();
  const seedAt = Object.fromEntries(ids.map((id, i) => [id, i]));
  const ra = runTwin(model, a, now, null, incidents, runs, cost, undefined, undefined, seedAt);
  const rb = runTwin(model, b, now, null, incidents, runs, cost, undefined, undefined, seedAt);
  const n = Math.min(ra.lateBase.length, rb.lateBase.length);
  const late = Array.from({ length: n }, (_, i) => rb.lateBase[i] - ra.lateBase[i]);
  const costs = Array.from({ length: n }, (_, i) => rb.costBaseRuns[i] - ra.costBaseRuns[i]);
  const ls = [...late].sort((x, y) => x - y);
  const cs = [...costs].sort((x, y) => x - y);
  const fewer = n ? late.filter((d) => d < 0).length / n : 0;
  const more = n ? late.filter((d) => d > 0).length / n : 0;
  const lateRange: [number, number] = [q(ls, 0.1), q(ls, 0.9)];
  const verdict: BranchFutures['verdict'] = !a.length && !b.length ? 'none' : lateRange[1] < 0 ? 'better' : lateRange[0] > 0 ? 'worse' : 'unclear';
  const lateDiff = rb.expBase - ra.expBase;
  const fmt = (v: number) => Math.abs(v).toFixed(1);
  const first =
    verdict === 'none'
      ? 'Nothing is still open in either, so there are no futures to play.'
      : verdict === 'better'
        ? `In at least 9 of 10 simulated futures the branch has fewer late deliveries: about ${fmt(lateDiff)} fewer of the shipments still open.`
        : verdict === 'worse'
          ? `In at least 9 of 10 simulated futures the branch has more late deliveries: about ${fmt(lateDiff)} more of the shipments still open.`
          : `Across the simulated futures the branch and things as they stand cannot be told apart: fewer late deliveries in ${Math.round(fewer * 100)}% of them, more in ${Math.round(more * 100)}%.`;
  return {
    runs: n,
    todayN: a.length,
    branchN: b.length,
    lateToday: ra.expBase,
    lateBranch: rb.expBase,
    lateDiff,
    lateRange,
    fewer,
    more,
    costDiff: rb.costBase - ra.costBase,
    costRange: [q(cs, 0.1), q(cs, 0.9)],
    verdict,
    first,
  };
}

/** Futures are played only from one moment: a branch moved on stands at another time than things as they stand. */
export const futuresRefusal = (movedOnMs: number): string | null =>
  movedOnMs > 0 ? 'This branch has been moved on, so it stands at another time than things as they stand: compare it on what each delivered, above.' : null;
