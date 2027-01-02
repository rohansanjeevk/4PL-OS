// Read-only review of reported milestone times on a simulated shipment.
import type { MilestoneCode, ShipmentState } from './types';
import type { Workspace } from './work';

export interface PracticeTimingStep { code: MilestoneCode; locationId: string; plannedAt: number; actualAt: number }
export interface PracticeTimingPair { legSeq: number; earlier: PracticeTimingStep; later: PracticeTimingStep }
export interface PracticeTimingReview { comparable: boolean; pairs: PracticeTimingPair[] }
const validTime = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t) && Number.isFinite(new Date(t).getTime());

/** At most one earlier/later inversion per reported step, within a single leg. Tied plans are not ordered. */
export function practiceMilestoneOrder(s: ShipmentState, ws: Workspace, currentView: boolean): PracticeTimingReview | null {
  if (ws !== 'sandbox' || !currentView || !s.plan.sim || s.events.some((e) => e.ws === 'live')) return null;
  const pairs: PracticeTimingPair[] = [];
  let comparable = false;
  for (const leg of s.legs) {
    const reported: PracticeTimingStep[] = leg.milestones.flatMap((m) => validTime(m.plannedAt) && validTime(m.act) ? [{ code: m.code, locationId: m.locationId, plannedAt: m.plannedAt, actualAt: m.act }] : []);
    reported.sort((a, b) => a.plannedAt - b.plannedAt);
    let max: PracticeTimingStep | undefined;
    for (let i = 0; i < reported.length;) {
      let end = i + 1;
      while (end < reported.length && reported[end].plannedAt === reported[i].plannedAt) end++;
      for (const later of reported.slice(i, end)) {
        if (max) {
          comparable = true;
          if (later.actualAt < max.actualAt) pairs.push({ legSeq: leg.seq, earlier: max, later });
        }
      }
      for (const candidate of reported.slice(i, end)) if (!max || candidate.actualAt > max.actualAt) max = candidate;
      i = end;
    }
  }
  return { comparable, pairs };
}
