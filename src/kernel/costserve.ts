// Cost to serve (#123, TDABC #721): what a client, lane, mode, carrier, product or order profile really earns
// once the costs outside the freight invoice are counted. Internal only (rule 11).
//
// Time-driven activity-based costing (#721) sits below the measured figures, never inside them: each activity
// (handling, storage, picking, exceptions, claims, admin time) has a time equation — base minutes plus minutes
// per driver unit — and a cost per hour. Times, rates and their sources are admin-set master data
// (`TDABC_RATES_SET`); until an admin sets them the defaults below are stated assumptions. Driver quantities
// (pieces, order lines, warehouse dwell days, exceptions, claims) are counted from the shipment's own facts,
// but minutes × rate is an estimate, so estimated activity cost is only ever summed with other estimates and
// is never added to measured revenue, freight or contribution (rule 10). Freight itself stays measured.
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
import type { ExceptionState, KernelEvent, Mode, ShipmentState } from './types';
import type { FamilyId } from './eventfamily';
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
  // TDABC drivers, counted from the shipment's facts (#721)
  pieces: number;
  lines: number; // order lines where known; 0 where the plan carries none
  weightKg: number;
  dwellDays: number; // days on warehouse legs, from actual milestones; 0 where none
  claims: number;
  /** agreed late-penalty terms are set for this client: the service level the business sold */
  serviceTerms: boolean;
  /** order profile: mode, size band and service level, e.g. "ocean · 11–100 pieces · penalty terms" */
  profile: string;
}
export interface ServeInput {
  rows: BillRow[]; // delivered shipments in the period
  dndByShipment: Map<string, number>;
  exceptions: ExceptionState[];
  lateCost: (s: ShipmentState) => LateCost;
  assume: ServeAssumptions;
  /** claims opened per shipment (#721 driver); absent counts as none known */
  claimsByShipment?: Map<string, number>;
}

/** Size band of an order, by pieces: the profile dimension a minimum-order rule acts on. */
export const sizeBand = (pieces: number) => (pieces <= 1 ? '1 piece' : pieces <= 10 ? '2–10 pieces' : pieces <= 100 ? '11–100 pieces' : 'over 100 pieces');
export const profileOf = (mode: Mode, pieces: number, serviceTerms: boolean) => `${mode} · ${sizeBand(pieces)} · ${serviceTerms ? 'penalty terms' : 'standard service'}`;
/** Days a shipment spent on warehouse legs, from actual milestones (WH_IN to WH_OUT, or the leg's first to last actual). */
export function dwellDaysOf(s: ShipmentState): number {
  let days = 0;
  for (const l of s.legs) {
    if (l.mode !== 'warehouse') continue;
    const acts = l.milestones.map((m) => m.act).filter((t): t is number => t != null);
    if (acts.length >= 2) days += Math.max(0, (Math.max(...acts) - Math.min(...acts)) / (24 * H));
  }
  return days;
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
    const terms = inp.lateCost(s);
    const lc = lateDays > 0 ? terms : null;
    const serviceTerms = !terms.assumed;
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
      pieces: s.plan.pieces ?? 0,
      lines: s.plan.lines?.length ?? 0,
      weightKg: s.plan.weightKg ?? 0,
      dwellDays: dwellDaysOf(s),
      claims: inp.claimsByShipment?.get(s.id) ?? 0,
      serviceTerms,
      profile: profileOf(mode, s.plan.pieces ?? 0, serviceTerms),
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

export type ServeQueue = 'attention' | 'losing' | 'below' | 'atTarget' | 'all';

/** The cost-to-serve by-group queue filter (#2026, part of #564): losing is every group with shipments at a
 *  loss, below is every group that must reprice to reach the target margin, atTarget is every group already
 *  there, attention is losing or below, all is every group. Below and atTarget partition the list, so filter
 *  and rows never disagree. */
export function filterServeGroups<T extends Pick<ServeGroup, 'losing' | 'repriceBy'>>(list: readonly T[], queue: ServeQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'losing') return list.filter((g) => g.losing > 0);
  if (queue === 'below') return list.filter((g) => g.repriceBy != null);
  if (queue === 'atTarget') return list.filter((g) => g.repriceBy == null);
  return list.filter((g) => g.losing > 0 || g.repriceBy != null);
}

// ---- Time-driven activity-based costing (#721) ----
// Every figure in this section is an estimate (minutes × a rate), kept apart from the measured figures above:
// estimated activity cost is summed only with other estimates, never with revenue, freight or contribution.

export const TDABC_ACTIVITIES = ['handling', 'storage', 'picking', 'exceptions', 'claims', 'admin'] as const;
export type TdabcActivity = (typeof TDABC_ACTIVITIES)[number];
export const TDABC_LABEL: Record<TdabcActivity, string> = {
  handling: 'Handling',
  storage: 'Storage',
  picking: 'Picking',
  exceptions: 'Exceptions',
  claims: 'Claims',
  admin: 'Admin time',
};
/** What one driver unit is, per activity: the quantity counted from the shipment's facts. */
export const TDABC_UNIT: Record<TdabcActivity, string> = {
  handling: 'piece',
  storage: 'warehouse day',
  picking: 'order line',
  exceptions: 'exception',
  claims: 'claim',
  admin: 'order',
};

export interface ActivityRate {
  activity: TdabcActivity;
  /** minutes every order takes, whatever its size */
  baseMinutes: number;
  /** extra minutes per driver unit */
  minutesPerUnit: number;
  costPerHourInr: number;
  /** where the time and rate come from, in words: a time study, a wage sheet, an assumption */
  source: string;
}

export type CostServeEvent = { type: 'TDABC_RATES_SET'; rates: ActivityRate[] };
export const COST_SERVE_EVENT_FAMILY: Record<CostServeEvent['type'], FamilyId> = { TDABC_RATES_SET: 'billing' };

const ASSUMED = 'Assumption — not yet set by an admin';
/** Stated assumptions until an admin sets real times and rates; the exceptions line matches the older
 *  handling assumption (20 minutes at ₹600 an hour) so the two estimates never tell different stories. */
export const DEFAULT_RATES: ActivityRate[] = [
  { activity: 'handling', baseMinutes: 15, minutesPerUnit: 0.5, costPerHourInr: 450, source: ASSUMED },
  { activity: 'storage', baseMinutes: 0, minutesPerUnit: 6, costPerHourInr: 450, source: ASSUMED },
  { activity: 'picking', baseMinutes: 5, minutesPerUnit: 3, costPerHourInr: 450, source: ASSUMED },
  { activity: 'exceptions', baseMinutes: 0, minutesPerUnit: DEFAULT_ASSUMPTIONS.minutesPerException, costPerHourInr: DEFAULT_ASSUMPTIONS.costPerHourInr, source: ASSUMED },
  { activity: 'claims', baseMinutes: 0, minutesPerUnit: 90, costPerHourInr: 600, source: ASSUMED },
  { activity: 'admin', baseMinutes: 25, minutesPerUnit: 0, costPerHourInr: 600, source: ASSUMED },
];

const num = (v: unknown, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= hi;
export function rateErrors(rates: Partial<ActivityRate>[]): string[] {
  const e: string[] = [];
  if (!Array.isArray(rates) || rates.length !== TDABC_ACTIVITIES.length) return ['Set a time and rate for every activity.'];
  for (const a of TDABC_ACTIVITIES) {
    const r = rates.find((x) => x.activity === a);
    if (!r) { e.push(`No time or rate for ${TDABC_LABEL[a].toLowerCase()}.`); continue; }
    if (!num(r.baseMinutes, 100000) || !num(r.minutesPerUnit, 100000)) e.push(`${TDABC_LABEL[a]}: minutes cannot be negative.`);
    if (!num(r.costPerHourInr, 1000000) || !(r.costPerHourInr! > 0)) e.push(`${TDABC_LABEL[a]}: the cost per hour must be above zero.`);
    if (typeof r.source !== 'string' || !r.source.trim() || r.source.length > 200) e.push(`${TDABC_LABEL[a]}: say where the time and rate come from.`);
  }
  return e;
}

export interface TdabcState {
  rates: ActivityRate[];
  /** true once an admin has set the rates; false while the stated assumptions apply */
  setByAdmin: boolean;
  setAt?: number;
  setBy?: string;
}
/** The latest valid admin-set rates in the log, or the stated assumptions. */
export function projectTdabc(events: KernelEvent[]): TdabcState {
  let out: TdabcState = { rates: DEFAULT_RATES, setByAdmin: false };
  for (const e of events) {
    if (e.type !== 'TDABC_RATES_SET') continue;
    const rates = (e as Extract<KernelEvent, { type: 'TDABC_RATES_SET' }>).rates;
    if (!rateErrors(rates).length) out = { rates: TDABC_ACTIVITIES.map((a) => rates.find((r) => r.activity === a)!), setByAdmin: true, setAt: e.recordedAt, setBy: e.actor };
  }
  return out;
}

const driverOf = (r: ServeRow, a: TdabcActivity): number =>
  a === 'handling' ? r.pieces : a === 'storage' ? r.dwellDays : a === 'picking' ? r.lines : a === 'exceptions' ? r.exceptions : a === 'claims' ? r.claims : 1;

export interface ActivityCost {
  activity: TdabcActivity;
  driverQty: number;
  minutes: number; // estimate: base + per-unit × driver quantity
  costInr: number; // estimate: minutes × rate
}
export interface TdabcRow {
  id: string;
  profile: string;
  clientId: string;
  activities: ActivityCost[];
  /** sum of the estimated activity costs only — never added to measured contribution (rule 10) */
  estimatedActivityInr: number;
  estimatedMinutes: number;
}
/** Estimated activity cost per order. Base minutes apply only where the activity touches the order at all
 *  (picking with no order lines known, storage with no warehouse days, and so on cost nothing, not a base). */
export function tdabcRows(rows: ServeRow[], rates: ActivityRate[]): TdabcRow[] {
  const by = new Map(rates.map((r) => [r.activity, r]));
  return rows.map((r) => {
    const activities = TDABC_ACTIVITIES.map((a) => {
      const rate = by.get(a) ?? DEFAULT_RATES.find((x) => x.activity === a)!;
      const driverQty = driverOf(r, a);
      const minutes = driverQty > 0 || a === 'admin' || a === 'handling' ? rate.baseMinutes + rate.minutesPerUnit * driverQty : 0;
      return { activity: a, driverQty, minutes, costInr: (minutes * rate.costPerHourInr) / 60 };
    });
    return {
      id: r.id, profile: r.profile, clientId: r.clientId, activities,
      estimatedActivityInr: activities.reduce((s, x) => s + x.costInr, 0),
      estimatedMinutes: activities.reduce((s, x) => s + x.minutes, 0),
    };
  });
}

export interface ProfileGroup {
  profile: string;
  orders: number;
  // measured, per order
  revenuePerOrderInr: number;
  freightPerOrderInr: number;
  contributionPerOrderInr: number;
  margin: number | null;
  losing: number;
  // drivers, per order (counted facts)
  piecesPerOrder: number;
  linesPerOrder: number;
  exceptionsPerOrder: number;
  dwellDaysPerOrder: number;
  // estimated, per order — apart from the measured figures, never added to them
  estimatedActivityPerOrderInr: number;
  estimatedByActivity: Record<TdabcActivity, number>;
}
/** Cost per order by order profile, with its drivers. Measured and estimated stay in separate fields. */
export function profileGroups(rows: ServeRow[], tdabc: TdabcRow[]): ProfileGroup[] {
  const est = new Map(tdabc.map((t) => [t.id, t]));
  const m = new Map<string, ServeRow[]>();
  for (const r of rows) m.set(r.profile, [...(m.get(r.profile) ?? []), r]);
  const out: ProfileGroup[] = [];
  for (const [profile, rs] of m) {
    const sum = (f: (r: ServeRow) => number) => rs.reduce((a, r) => a + f(r), 0);
    const revenue = sum((r) => r.revenueInr);
    const contribution = sum((r) => r.contributionInr);
    const byAct = Object.fromEntries(TDABC_ACTIVITIES.map((a) => [a, rs.reduce((s, r) => s + (est.get(r.id)?.activities.find((x) => x.activity === a)?.costInr ?? 0), 0) / rs.length])) as Record<TdabcActivity, number>;
    out.push({
      profile, orders: rs.length,
      revenuePerOrderInr: revenue / rs.length,
      freightPerOrderInr: sum((r) => r.freightInr) / rs.length,
      contributionPerOrderInr: contribution / rs.length,
      margin: revenue > 0 ? contribution / revenue : null,
      losing: rs.filter((r) => r.contributionInr < 0).length,
      piecesPerOrder: sum((r) => r.pieces) / rs.length,
      linesPerOrder: sum((r) => r.lines) / rs.length,
      exceptionsPerOrder: sum((r) => r.exceptions) / rs.length,
      dwellDaysPerOrder: sum((r) => r.dwellDays) / rs.length,
      estimatedActivityPerOrderInr: rs.reduce((s, r) => s + (est.get(r.id)?.estimatedActivityInr ?? 0), 0) / rs.length,
      estimatedByActivity: byAct,
    });
  }
  return out.sort((a, b) => a.contributionPerOrderInr - b.contributionPerOrderInr);
}

export interface WhalePoint {
  clientId: string;
  contributionInr: number; // measured
  revenueInr: number; // measured
  cumulativeContributionInr: number; // measured, clients best-first
  cumulativeRevenueShare: number; // 0..1
  clientShare: number; // 0..1 of clients included so far
}
/** The whale curve: clients best measured contribution first, cumulative contribution against share of
 *  clients. It rises to a peak, then unprofitable clients pull it down — the tail below the peak is the
 *  money given back. Measured figures only. */
export function whaleCurve(rows: ServeRow[]): { points: WhalePoint[]; peakInr: number; peakClients: number; tailInr: number } {
  const byClient = serveGroups(rows, 'client', 0).sort((a, b) => b.contributionInr - a.contributionInr);
  const totalRevenue = byClient.reduce((s, g) => s + g.revenueInr, 0);
  let cum = 0, cumRev = 0, peakInr = 0, peakClients = 0;
  const points = byClient.map((g, i) => {
    cum += g.contributionInr; cumRev += g.revenueInr;
    if (cum > peakInr) { peakInr = cum; peakClients = i + 1; }
    return {
      clientId: g.key, contributionInr: g.contributionInr, revenueInr: g.revenueInr,
      cumulativeContributionInr: cum,
      cumulativeRevenueShare: totalRevenue > 0 ? cumRev / totalRevenue : 0,
      clientShare: byClient.length ? (i + 1) / byClient.length : 0,
    };
  });
  return { points, peakInr, peakClients, tailInr: peakInr - cum };
}

export interface WhatIf {
  /** orders with revenue below this are turned away or consolidated up to it */
  minOrderInr?: number;
  /** share of orders merged into others by delivering less often, 0..0.9: base activity time is saved */
  consolidationShare?: number;
  /** service level: minutes multiplier on exceptions and admin time (premium handling takes longer) */
  serviceMinutesFactor?: number;
}
export interface WhatIfResult {
  ordersBelowMin: number;
  /** measured contribution of the below-minimum orders, as it stands */
  belowMinContributionInr: number;
  /** estimated activity cost of the below-minimum orders, apart from the measured figure */
  belowMinEstimatedInr: number;
  /** estimated activity cost now, and under the what-if — estimates compared with estimates only */
  estimatedNowInr: number;
  estimatedWhatIfInr: number;
}
/** What-ifs, honestly bounded: a minimum order reports the below-minimum orders' measured contribution and
 *  their estimated activity cost apart (dropping them is a commercial call, not arithmetic); delivering less
 *  often saves base activity minutes on the merged orders; a higher service level spends more exception and
 *  admin minutes. Measured figures never move in a what-if. */
export function tdabcWhatIf(rows: ServeRow[], rates: ActivityRate[], w: WhatIf): WhatIfResult {
  const now = tdabcRows(rows, rates);
  const estById = new Map(now.map((t) => [t.id, t.estimatedActivityInr]));
  const below = rows.filter((r) => w.minOrderInr != null && r.revenueInr < w.minOrderInr);
  const share = Math.min(0.9, Math.max(0, w.consolidationShare ?? 0));
  const factor = Math.min(3, Math.max(0.25, w.serviceMinutesFactor ?? 1));
  const adjusted: ActivityRate[] = rates.map((r) => ({
    ...r,
    baseMinutes: r.baseMinutes * (1 - share),
    minutesPerUnit: r.minutesPerUnit * (r.activity === 'exceptions' || r.activity === 'admin' ? factor : 1),
  }));
  // admin base minutes are the service-level time too
  const adj2 = adjusted.map((r) => (r.activity === 'admin' ? { ...r, baseMinutes: r.baseMinutes * factor } : r));
  return {
    ordersBelowMin: below.length,
    belowMinContributionInr: below.reduce((s, r) => s + r.contributionInr, 0),
    belowMinEstimatedInr: below.reduce((s, r) => s + (estById.get(r.id) ?? 0), 0),
    estimatedNowInr: now.reduce((s, t) => s + t.estimatedActivityInr, 0),
    estimatedWhatIfInr: tdabcRows(rows, adj2).reduce((s, t) => s + t.estimatedActivityInr, 0),
  };
}
