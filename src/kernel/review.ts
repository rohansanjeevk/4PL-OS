// Review after each incident (#98): what an ops room plan expected, against what happened.
//
// A plan promises, for each shipment, a chance of arriving late: with its move if one was approved and carried
// out, without one otherwise. Once the plan's shipments have delivered (or three weeks after the decision),
// the review compares those chances with the deliveries: how many were expected to be late, how many were,
// and how far the plan's predicted arrival was from the actual one. Each move gets a verdict.
//
// What cannot be measured is what would have happened without a move, so the review never claims a saving.
// It checks the plan's own forecasts: a plan that keeps expecting fewer late deliveries than happen is
// over-promising, and its "avoided cost" deserves the same discount. Across reviews, the ratio of late
// deliveries seen to late deliveries expected is shown with its range (`planAccuracy`).
import type { KernelEvent, ShipmentState } from './types';
import type { PlanState } from './ops';
import { LEVER, type LeverKind } from './mitigate';
import { evtId } from './ids';
import { wilson } from './metrics';
import type { FamilyId } from './eventfamily';

const H = 3600_000;
const D = 864e5;
/** After this long, a review closes even if some shipments have not delivered; they count as not known. */
export const REVIEW_AFTER_D = 21;

export type Verdict = 'on time' | 'late anyway' | 'not carried out' | 'not approved' | 'in flight' | 'not delivered';
export const VERDICT_LABEL: Record<Verdict, string> = {
  'on time': 'Delivered on time',
  'late anyway': 'Late anyway',
  'not carried out': 'Approved, not carried out',
  'not approved': 'Not approved',
  'in flight': 'Still in flight',
  'not delivered': 'Not delivered by the review',
};
export interface MoveReview {
  id: string;
  sid: string;
  ref: string;
  lever: string;
  approved: boolean;
  carriedOut: boolean;
  costInr: number;
  pLate: number; // the plan's chance of a late delivery with this move
  promisedInr: number; // the plan's avoided cost for this move
  verdict: Verdict;
}
export interface ShipReview {
  sid: string;
  ref: string;
  pLate: number; // expected, given what was actually done
  late: boolean | null; // null until delivered
  etaErrH: number | null; // actual delivery minus the plan's predicted arrival
}
export interface PlanReview {
  planId: string;
  ref: string;
  incidentTitle: string;
  decidedAt: number;
  final: boolean;
  moves: MoveReview[];
  ships: ShipReview[];
  delivered: number;
  total: number;
  expectedLate: number; // over delivered shipments
  actualLate: number;
  promisedInr: number; // approved and carried-out moves
  spentInr: number;
  etaErrMedianH: number | null;
}

export type ReviewEvent = { type: 'OPS_REVIEWED'; planId: string; review: Pick<PlanReview, 'ref' | 'incidentTitle' | 'decidedAt' | 'delivered' | 'total' | 'expectedLate' | 'actualLate' | 'promisedInr' | 'spentInr' | 'etaErrMedianH'> & { moves: { id: string; sid: string; ref: string; lever: string; verdict: Verdict }[] } };

/** Security-pack family of each ReviewEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const REVIEW_EVENT_FAMILY: Record<ReviewEvent['type'], FamilyId> = {
  OPS_REVIEWED: 'automation',
};

type Ev<T extends ReviewEvent['type']> = Extract<KernelEvent, { type: T }>;
export interface RecordedReview {
  planId: string;
  at: number;
  by: string;
  review: ReviewEvent['review'];
}
export function projectReviews(events: KernelEvent[]): Map<string, RecordedReview> {
  const out = new Map<string, RecordedReview>();
  for (const e of events)
    if (e.type === 'OPS_REVIEWED') {
      const x = e as Ev<'OPS_REVIEWED'>;
      if (!out.has(x.planId)) out.set(x.planId, { planId: x.planId, at: e.recordedAt, by: e.actor, review: x.review });
    }
  return out;
}
export const reviewEventId = (planId: string) => evtId('ops', planId, 'reviewed');

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** How a decided plan turned out. `lateThrH` is the mode's allowance for the shipment. */
export function reviewPlan(p: PlanState, ships: Map<string, ShipmentState>, lateThrH: (s: ShipmentState) => number, now: number): PlanReview | null {
  // a plan turned down as a whole (from an alert link, #104) ordered nothing, so there is nothing to review
  if (!p.decided || p.decided.rejected) return null;
  const approved = new Set(p.decided.approved);
  const isLate = (s: ShipmentState) => (s.actualDelivery! - s.plannedEta) / H > lateThrH(s);
  const moves: MoveReview[] = p.actions.map((a) => {
    const s = ships.get(a.sid);
    const carriedOut = !!s?.mitigations?.some((m) => m.id === evtId('ops', p.id, a.id));
    const ok = approved.has(a.id);
    const verdict: Verdict = !ok ? 'not approved' : !carriedOut ? 'not carried out' : !s?.actualDelivery ? (now - p.decided!.at > REVIEW_AFTER_D * D ? 'not delivered' : 'in flight') : isLate(s) ? 'late anyway' : 'on time';
    return { id: a.id, sid: a.sid, ref: a.ref, lever: LEVER[a.kind as LeverKind]?.label ?? a.kind, approved: ok, carriedOut, costInr: a.costInr, pLate: a.pPlan, promisedInr: a.avoidedInr, verdict };
  });
  const doneMoves = moves.filter((m) => m.carriedOut);
  const shipRows: ShipReview[] = p.perShip.map((x) => {
    const s = ships.get(x.sid);
    const mine = doneMoves.filter((m) => m.sid === x.sid);
    const pLate = mine.length ? Math.min(...mine.map((m) => m.pLate)) : x.pBase;
    if (!s?.actualDelivery) return { sid: x.sid, ref: x.ref, pLate, late: null, etaErrH: null };
    return { sid: x.sid, ref: x.ref, pLate, late: isLate(s), etaErrH: (s.actualDelivery - x.etaPlan) / H };
  });
  const delivered = shipRows.filter((x) => x.late != null);
  const final = delivered.length === shipRows.length || now - p.decided.at > REVIEW_AFTER_D * D;
  return {
    planId: p.id,
    ref: p.ref,
    incidentTitle: p.incidentTitle,
    decidedAt: p.decided.at,
    final,
    moves,
    ships: shipRows,
    delivered: delivered.length,
    total: shipRows.length,
    expectedLate: delivered.reduce((a, x) => a + x.pLate, 0),
    actualLate: delivered.filter((x) => x.late).length,
    promisedInr: doneMoves.reduce((a, m) => a + m.promisedInr, 0),
    spentInr: doneMoves.reduce((a, m) => a + m.costInr, 0),
    etaErrMedianH: median(delivered.map((x) => x.etaErrH!)),
  };
}

export const toRecord = (r: PlanReview): ReviewEvent['review'] => ({
  ref: r.ref,
  incidentTitle: r.incidentTitle,
  decidedAt: r.decidedAt,
  delivered: r.delivered,
  total: r.total,
  expectedLate: +r.expectedLate.toFixed(3),
  actualLate: r.actualLate,
  promisedInr: Math.round(r.promisedInr),
  spentInr: Math.round(r.spentInr),
  etaErrMedianH: r.etaErrMedianH == null ? null : +r.etaErrMedianH.toFixed(1),
  moves: r.moves.map((m) => ({ id: m.id, sid: m.sid, ref: m.ref, lever: m.lever, verdict: m.verdict })),
});

export interface Accuracy {
  plans: number;
  delivered: number;
  expectedLate: number;
  actualLate: number;
  /** late deliveries seen per late delivery expected: above 1 means the plans over-promise */
  ratio: number | null;
  lo: number | null;
  hi: number | null;
}
/** Across recorded reviews: late deliveries seen against late deliveries the plans expected, with a 95% range. */
export function planAccuracy(reviews: Iterable<RecordedReview>): Accuracy {
  let plans = 0,
    delivered = 0,
    expectedLate = 0,
    actualLate = 0;
  for (const r of reviews) {
    if (!r.review.delivered) continue;
    plans++;
    delivered += r.review.delivered;
    expectedLate += r.review.expectedLate;
    actualLate += r.review.actualLate;
  }
  if (!delivered || expectedLate <= 0) return { plans, delivered, expectedLate, actualLate, ratio: null, lo: null, hi: null };
  const [lo, hi] = wilson(actualLate, delivered);
  return { plans, delivered, expectedLate, actualLate, ratio: actualLate / expectedLate, lo: (lo * delivered) / expectedLate, hi: (hi * delivered) / expectedLate };
}

/** The verdict of the latest reviewed move on each shipment, for "what worked last time". */
export function verdictsByShipment(reviews: Iterable<RecordedReview>): Map<string, { ref: string; lever: string; verdict: Verdict }> {
  const out = new Map<string, { ref: string; lever: string; verdict: Verdict; at: number }>();
  for (const r of reviews)
    for (const m of r.review.moves) {
      if (m.verdict === 'not approved') continue;
      const prev = out.get(m.sid);
      if (!prev || prev.at < r.at) out.set(m.sid, { ref: r.review.ref, lever: m.lever, verdict: m.verdict, at: r.at });
    }
  return out;
}
