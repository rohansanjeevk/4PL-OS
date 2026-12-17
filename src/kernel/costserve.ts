// Cost to serve (#123): what a client, lane, mode or carrier really earns once the costs outside the freight
// invoice are counted. Internal only (rule 11).
//
// Per delivered shipment, measured from the event log:
//   revenue          what the client is charged, from the client rates in force (kernel/billing.ts)
//   freight          the contract cost of its legs (rate cards and tenders, as freight audit prices them)
//   demurrage and detention   charges accrued on its containers (kernel/dnd.ts)
//   recovered        settled claims against carriers, which come back
//   contribution     revenue − freight − demurrage and detention + recovered
// and, apart from those, two estimates that are never added to them (rule 10):
//   handling         its exceptions × an assumed handling time × an assumed cost per hour
//   lateness         for a shipment delivered late, the client's penalty terms where set (kernel/lateness.ts);
//                    where only the flat fallback is known, nothing is counted, because no penalty was agreed
// Credit notes are measured per client invoice, not per shipment, so they appear on the client's row only.
// A group's margin is its contribution over its revenue, with the middle half of its shipments' margins as the
// range. For a group below the target margin, the price rise that would reach it is revenue-neutral arithmetic:
// freight and other measured costs ÷ (1 − target), against today's revenue.
import type { ExceptionState, Mode, ShipmentState } from './types';
import type { BillRow } from './billing';
import type { LateCost } from './lateness';
import { chargeFor } from './lateness';
import { shipSla } from './sla';

const H = 3600_000;
export interface ServeAssumptions {
  minutesPerException: number;
  costPerHourInr: number;
  targetMargin: number; // 0..1
}
export const DEFAULT_ASSUMPTIONS: ServeAssumptions = { minutesPerException: 20, costPerHourInr: 600, targetMargin: 0.1 };

export interface ServeRow {
  id: string;
  ref: string;
  clientId: string;
  mode: Mode;
  lane: string; // origin|destination
  carrier: string; // carrier of the main leg
  revenueInr: number;
  freightInr: number;
  dndInr: number;
  recoveredInr: number;
  contributionInr: number; // measured
  exceptions: number;
  handlingInr: number; // estimate
  latePenaltyInr: number; // estimate from agreed terms; 0 where none are set
}
export interface ServeInput {
  rows: BillRow[]; // delivered shipments in the period
  dndByShipment: Map<string, number>;
  exceptions: ExceptionState[];
  lateCost: (s: ShipmentState) => LateCost;
  assume: ServeAssumptions;
}
const mainMode = (s: ShipmentState): Mode => (s.legs.some((l) => l.mode === 'ocean') ? 'ocean' : s.legs.some((l) => l.mode === 'air') ? 'air' : (s.legs[0]?.mode ?? 'road'));

/** One row per delivered shipment whose revenue and freight are both known; the rest are counted as unpriced. */
export function serveRows(inp: ServeInput): { rows: ServeRow[]; unpriced: number } {
  const exc = new Map<string, number>();
  for (const x of inp.exceptions) exc.set(x.shipmentId, (exc.get(x.shipmentId) ?? 0) + 1);
  const rows: ServeRow[] = [];
  let unpriced = 0;
  for (const r of inp.rows) {
    const s = r.s;
    if (!s.actualDelivery) continue;
    if (r.revenueInr == null || r.costInr == null) {
      unpriced++;
      continue;
    }
    const mode = mainMode(s);
    const dndInr = inp.dndByShipment.get(s.id) ?? 0;
    const recoveredInr = r.recoveredInr ?? 0;
    const n = exc.get(s.id) ?? 0;
    const lateDays = (s.actualDelivery - s.plannedEta) / H > shipSla(s).etaDriftH ? (s.actualDelivery - s.plannedEta) / (24 * H) : 0;
    const lc = lateDays > 0 ? inp.lateCost(s) : null;
    rows.push({
      id: s.id,
      ref: s.plan.ref,
      clientId: s.plan.clientId,
      mode,
      lane: `${s.plan.origin}|${s.plan.destination}`,
      carrier: s.legs.find((l) => l.mode === mode)?.partyId ?? '',
      revenueInr: r.revenueInr,
      freightInr: r.costInr,
      dndInr,
      recoveredInr,
      contributionInr: r.revenueInr - r.costInr - dndInr + recoveredInr,
      exceptions: n,
      handlingInr: (n * inp.assume.minutesPerException * inp.assume.costPerHourInr) / 60,
      latePenaltyInr: lc && !lc.assumed ? chargeFor(lc, lateDays) : 0,
    });
  }
  return { rows, unpriced };
}

export interface ServeGroup {
  key: string;
  shipments: number;
  revenueInr: number;
  freightInr: number;
  dndInr: number;
  recoveredInr: number;
  contributionInr: number;
  margin: number | null; // contribution ÷ revenue
  marginLo: number | null; // 25th and 75th percentile of the shipments' own margins
  marginHi: number | null;
  handlingInr: number; // estimate
  latePenaltyInr: number; // estimate
  losing: number; // shipments with a negative contribution
  /** price rise that would bring the group to the target margin; null when it is there already */
  repriceBy: number | null;
}
const q = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
export type GroupBy = 'client' | 'lane' | 'mode' | 'carrier';
const keyOf = (r: ServeRow, by: GroupBy) => (by === 'client' ? r.clientId : by === 'lane' ? `${r.mode}|${r.lane}` : by === 'mode' ? r.mode : r.carrier);

/** Roll shipments up, worst margin first. */
export function serveGroups(rows: ServeRow[], by: GroupBy, targetMargin: number): ServeGroup[] {
  const m = new Map<string, ServeRow[]>();
  for (const r of rows) {
    const k = keyOf(r, by);
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  const out: ServeGroup[] = [];
  for (const [key, rs] of m) {
    const sum = (f: (r: ServeRow) => number) => rs.reduce((a, r) => a + f(r), 0);
    const revenueInr = sum((r) => r.revenueInr);
    const contributionInr = sum((r) => r.contributionInr);
    const margins = rs.filter((r) => r.revenueInr > 0).map((r) => r.contributionInr / r.revenueInr);
    const margin = revenueInr > 0 ? contributionInr / revenueInr : null;
    const costs = revenueInr - contributionInr; // freight + demurrage and detention − recovered
    const needed = costs / (1 - targetMargin);
    out.push({
      key,
      shipments: rs.length,
      revenueInr,
      freightInr: sum((r) => r.freightInr),
      dndInr: sum((r) => r.dndInr),
      recoveredInr: sum((r) => r.recoveredInr),
      contributionInr,
      margin,
      marginLo: q(margins, 0.25),
      marginHi: q(margins, 0.75),
      handlingInr: sum((r) => r.handlingInr),
      latePenaltyInr: sum((r) => r.latePenaltyInr),
      losing: rs.filter((r) => r.contributionInr < 0).length,
      repriceBy: revenueInr > 0 && margin != null && margin < targetMargin - 1e-9 ? needed / revenueInr - 1 : null,
    });
  }
  return out.sort((a, b) => (a.margin ?? 0) - (b.margin ?? 0));
}
