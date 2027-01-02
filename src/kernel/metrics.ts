// One definition per measure, used everywhere a figure is shown.
//
// A measure says, in words, what it counts and how; computes itself from a set of delivered shipments;
// and carries the range its value could plausibly lie in, so a small or lucky sample is not read as a
// result. The explorer, the dashboard tiles and the client report all read from this catalogue.
import type { ExceptionState, Mode, ShipmentState } from './types';
import { dateFormat, numberFormat } from './intl';
import { conv, type InvoiceState, type LegContract } from './audit';
import type { LoadState, OrderState, TenderState } from './orders';
import type { RecoveryState } from './recovery';
import { dutyOffer, type DutyAssessment, type DutyFinState } from './dutyfin';
import type { WmsAsn, WmsPallet } from './wms';
import { CLIENT, LOC, MODE_LABEL, PARTY, canonicalRef } from './ref';
import { CHECK_DEFINITION } from './decisioncheck';
import { WEATHER_KINDS, WEATHER_KIND_LABEL, WEATHER_LEVELS, WEATHER_PORT_H, WEATHER_ROAD_SHARE } from './weather';
import { MODE_SLA } from './sla';
import { chainKg, shipmentCo2 } from './carbon';
import { onTime, primaryMode, type Filter } from './analytics';
import { medianRange, sortedNums, wilson } from './stats';
import { practiceSpotSampleRates } from './spotpractice';
import type { SpotOfferState } from './spot';
import type { TeamKind } from './teamkind';

// the ranges themselves are in stats.ts, a small file the kernel can load without this catalogue (#1392)
export { medianRange, wilson };

const H = 36e5,
  D = 864e5;

/** One delivered shipment with everything the measures need, worked out once. */
/** Recorded practice notices past their expected time with no recorded receipt, for one customer. */
export function warehouseExpectedWithoutReceipt(notices: Iterable<WmsAsn>, customerId: string, now: number): WmsAsn[] {
  if (!Number.isFinite(now)) return [];
  return [...notices].filter((n) => n.customerId === customerId && n.simulated && n.status === 'expected' && !n.received && Number.isFinite(n.expectedAt) && n.expectedAt > 0 && n.expectedAt < now).sort((a, b) => a.expectedAt - b.expectedAt || a.asnId.localeCompare(b.asnId));
}

export interface Row {
  s: ShipmentState;
  id: string;
  onTime: boolean;
  delayH: number; // delivered minus planned, hours; positive = late
  costInr: number | null; // contract cost of its legs; null when no rate applies
  revenueInr: number | null; // what the client is charged; null when a leg has no client rate
  recoveredInr?: number; // recovered from carriers on settled claims (0 when none)
  kg: number;
  /** estimated CO2e: an indicative factor, and all hub handling (carbon.ts Co2Parts) */
  co2Kg: number;
  /** measured CO2e: on a carrier figure or a team-entered GLEC default; never added to the estimated */
  co2MeasuredKg?: number;
  tkm: number;
  exceptions: number;
  mode: Mode;
  carrier: string;
  deliveredAt: number;
  /** how far an arrival prediction missed this delivery, hours; set only on rows for scoring a predictor (predictionRows) */
  etaMissH?: number;
  /** delay one completed leg added, hours; set only on rows for a disruption kind (legDelayRows, #464) */
  legAddedH?: number;
}

/** Contract cost of a shipment's legs in INR; null when no leg has a rate. The one definition of freight cost. */
export function contractCostInr(s: ShipmentState, contractFor: (sid: string, seq: number) => LegContract): number | null {
  let cost = 0,
    priced = false;
  for (const l of s.legs) {
    const c = contractFor(s.id, l.seq);
    if (c.source === 'none') continue;
    priced = true;
    cost += c.expected.reduce((a, x) => a + conv(x.amount, x.ccy, 'INR'), 0);
  }
  return priced ? cost : null;
}

/** Transit time of a delivered shipment in hours: its first recorded step (the earliest actual time on its first leg) to delivery. Null when no step on the first leg has an actual time. The one definition of transit (#202). */
export function transitH(s: ShipmentState): number | null {
  if (!s.actualDelivery) return null;
  const acts = (s.legs[0]?.milestones ?? []).map((m) => m.act).filter((t): t is number => t != null);
  if (!acts.length) return null;
  return (s.actualDelivery - Math.min(...acts)) / H;
}

/** Transit of one delivered leg in days: its first step (actual, or planned when not recorded) to its last actual step.
 *  Null while the last step has no actual time. The one definition of a leg's transit (#498; network change uses it). */
export function legTransitDays(l: ShipmentState['legs'][number]): number | null {
  const first = l.milestones[0];
  const end = l.milestones[l.milestones.length - 1];
  if (!first || end?.act == null) return null;
  return (end.act - (first.act ?? first.plannedAt)) / (24 * H);
}
/** The p-th quantile of `xs` by linear interpolation; null when empty. */
export function quantile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = sortedNums(xs);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
}

export function buildRows(
  f: Filter,
  shipments: Iterable<ShipmentState>,
  exceptions: ExceptionState[],
  contractFor: (sid: string, seq: number) => LegContract,
  orders: Map<string, OrderState>,
  loads: Map<string, LoadState>,
  revenueOf?: (s: ShipmentState) => number | null,
  recoveredOf?: (s: ShipmentState) => number,
): Row[] {
  const required = new Map<string, number>();
  for (const l of loads.values()) if (l.shipmentId) required.set(l.shipmentId, Math.min(...l.orderIds.map((id) => orders.get(id)?.requiredAt ?? Infinity)));
  const exc = new Map<string, number>();
  for (const x of exceptions) exc.set(x.shipmentId, (exc.get(x.shipmentId) ?? 0) + 1);
  const out: Row[] = [];
  for (const s of shipments) {
    if (!s.actualDelivery || s.actualDelivery < f.from || s.actualDelivery >= f.to) continue;
    if (f.client && s.plan.clientId !== f.client) continue;
    if (f.mode && !s.modes.includes(f.mode)) continue;
    const cost = contractCostInr(s, contractFor) ?? 0;
    const priced = cost > 0;
    const mode = primaryMode(s);
    const main = s.legs.find((l) => l.mode === mode) ?? s.legs[0];
    const co2 = shipmentCo2(s);
    const req = required.get(s.id);
    out.push({
      s,
      id: s.id,
      onTime: onTime(s, Number.isFinite(req) ? req : undefined),
      delayH: (s.actualDelivery - s.plannedEta) / H,
      costInr: priced && cost > 0 ? cost : null,
      revenueInr: revenueOf ? revenueOf(s) : null,
      recoveredInr: recoveredOf ? recoveredOf(s) : 0,
      kg: s.plan.weightKg,
      co2Kg: co2.estimatedKg,
      co2MeasuredKg: co2.measuredKg,
      tkm: co2.tkm,
      exceptions: exc.get(s.id) ?? 0,
      mode,
      carrier: main ? canonicalRef('party', main.partyId) : '', // merged duplicates group under the canonical carrier (#727)
      deliveredAt: s.actualDelivery,
    });
  }
  return out;
}

/** Everything a shipment emitted, for an intensity only (carbon.ts chainKg); never shown as tonnes. */
export const rowChainKg = (r: Pick<Row, 'co2Kg' | 'co2MeasuredKg'>) => chainKg({ estimatedKg: r.co2Kg, measuredKg: r.co2MeasuredKg ?? 0 });

// These are complete recorded counts and sums, not sampled estimates: no confidence range applies.
/** Open recovery cases only, at their remaining asked amounts in INR. Not money recovered. */
export function openRecoveryAmount(cases: readonly RecoveryState[]) {
  const open = cases.filter((c) => ['raised', 'acknowledged', 'agreed'].includes(c.status));
  return { cases: open.length, askedInr: open.reduce((n, c) => n + c.amountInr, 0) };
}
/** Claims-desk operator summary (#1833): recorded claims only, complete counts, no range. */
export interface ClaimsSummary {
  open: number;
  /** open claims with a deadline within 3 days or missed, counted by urgentClaims */
  urgent: number;
  /** total claimed on every recorded claim, INR at the recorded rate */
  claimedInr: number;
  /** total recovered on settled claims, INR at the recorded rate */
  recoveredInr: number;
  finished: number;
  settled: number;
  /** settled / finished; null when nothing has finished */
  settledShare: number | null;
  /** recovered / claimed on settled claims; null when no settled claim carries an amount */
  recoveredShare: number | null;
  /** median days from opening to settlement; null when nothing settled with both times */
  medianDaysToSettle: number | null;
}
export function claimsSummary(
  claims: Iterable<{ status: 'Open' | 'Notice given' | 'Filed' | 'Settled' | 'Rejected' | 'Withdrawn'; openedAt: number; settledAt?: number; amountInr: number; recoveredInr: number }>,
  /** from urgentClaims, so the summary and the urgent list never disagree */
  urgent: number,
): ClaimsSummary {
  const all = [...claims];
  const open = all.filter((c) => ['Open', 'Notice given', 'Filed'].includes(c.status));
  const finished = all.filter((c) => ['Settled', 'Rejected', 'Withdrawn'].includes(c.status));
  const settled = finished.filter((c) => c.status === 'Settled');
  const sum = (xs: typeof all, f: (c: (typeof all)[number]) => number) => xs.reduce((n, c) => n + (Number.isFinite(f(c)) && f(c) > 0 ? f(c) : 0), 0);
  const settledClaimed = sum(settled, (c) => c.amountInr);
  const recoveredInr = sum(settled, (c) => c.recoveredInr);
  const days = settled.filter((c) => c.settledAt != null && Number.isFinite(c.settledAt) && Number.isFinite(c.openedAt) && c.settledAt >= c.openedAt).map((c) => (c.settledAt! - c.openedAt) / D).sort((a, b) => a - b);
  return {
    open: open.length,
    urgent: Number.isFinite(urgent) && urgent > 0 ? Math.floor(urgent) : 0,
    claimedInr: sum(all, (c) => c.amountInr),
    recoveredInr,
    finished: finished.length,
    settled: settled.length,
    settledShare: finished.length ? settled.length / finished.length : null,
    recoveredShare: settledClaimed > 0 ? recoveredInr / settledClaimed : null,
    medianDaysToSettle: days.length ? (days.length % 2 ? days[(days.length - 1) / 2] : (days[days.length / 2 - 1] + days[days.length / 2]) / 2) : null,
  };
}
/** Recorded tender refusals in [from, to); no response is not a refusal. */
export function declinedTenders(tenders: readonly TenderState[], from: number, to: number) {
  const by = new Map<string, number>();
  for (const t of tenders) if (t.status === 'rejected' && t.respondedAt != null && t.respondedAt >= from && t.respondedAt < to) by.set(t.partyId, (by.get(t.partyId) ?? 0) + 1);
  return [...by].map(([partyId, count]) => ({ partyId, count })).sort((a, b) => b.count - a.count || a.partyId.localeCompare(b.partyId));
}
/** Spot-pool operator summary (#1817): recorded offers only, complete counts, no range. */
/** Internal, simulated sample bids currently projected on one practice offer; not a market-rate estimate. */
export const PRACTICE_SPOT_RANGE_DEFINITION = { name: 'Simulated sample bid range', definition: 'For an open offer on the selected simulated load, the lowest and highest current sample bid in INR recorded by the view time, displayed to the nearest rupee. At least two sample bids are needed. This is not a live market rate, award eligibility or a recommendation.', internal: true } as const;
export function practiceSpotBidRange(offer: SpotOfferState, load: Pick<LoadState, 'id' | 'simulated'>, now: number, canSimulate: boolean, teamKind: TeamKind, canViewCosts: boolean) {
  const rates = practiceSpotSampleRates(offer, load, now, canSimulate, teamKind, canViewCosts);
  if (!rates) return null;
  let low = Infinity, high = -Infinity;
  for (const rate of rates) { low = Math.min(low, rate); high = Math.max(high, rate); }
  return { count: rates.length, range: rates.length >= 2 ? { low, high } : null };
}

export interface SpotPoolSummary {
  open: number;
  /** open, closing within 4 hours, and no bid recorded yet */
  closingNoBid: number;
  finished: number;
  awarded: number;
  /** awarded / finished; null when nothing has finished */
  awardedShare: number | null;
  /** median latest bids per finished offer; null when nothing has finished */
  medianBids: number | null;
  /** median hours from opening to award; null when nothing was awarded */
  medianHoursToAward: number | null;
}
export function spotPoolSummary(
  offers: Iterable<{ status: 'open' | 'awarded' | 'cancelled'; openedAt: number; closesAt: number; bids: readonly unknown[]; award?: { at: number } }>,
  now: number,
): SpotPoolSummary {
  const all = [...offers];
  const open = all.filter((o) => o.status === 'open');
  const finished = all.filter((o) => o.status !== 'open');
  const awarded = finished.filter((o) => o.status === 'awarded');
  const median = (xs: number[]) => {
    if (!xs.length) return null;
    const v = [...xs].sort((a, b) => a - b);
    return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  };
  return {
    open: open.length,
    closingNoBid: Number.isFinite(now) ? open.filter((o) => o.bids.length === 0 && o.closesAt >= now && o.closesAt - now <= 4 * H).length : 0,
    finished: finished.length,
    awarded: awarded.length,
    awardedShare: finished.length ? awarded.length / finished.length : null,
    medianBids: median(finished.map((o) => o.bids.length)),
    medianHoursToAward: median(awarded.filter((o) => o.award && Number.isFinite(o.award.at) && o.award.at >= o.openedAt).map((o) => (o.award!.at - o.openedAt) / H)),
  };
}
/** Duty-financing operator summary (#1824): simulated assessments and recorded practice requests only. */
export interface DutyFinSummary {
  assessed: number;
  /** assessments the simulated lender makes a practice offer on (dutyOffer, counted one way only) */
  withOffer: number;
  /** practice offers a person has requested */
  requested: number;
  /** practice offers still waiting for a person to request them */
  waiting: number;
  /** assessments with no practice offer, with the reason beside each on the panel */
  noOffer: number;
  /** simulated duty total on requested offers, INR; nothing was borrowed */
  requestedAmountInr: number;
  /** illustrative fee total on requested offers, INR; nothing was paid */
  requestedFeeInr: number;
}
export function dutyFinSummary(assessments: Iterable<DutyAssessment>, requests: ReadonlyMap<string, DutyFinState>): DutyFinSummary {
  const seen = new Set<string>();
  let assessed = 0, withOffer = 0, requested = 0, requestedAmountInr = 0, requestedFeeInr = 0;
  for (const a of assessments) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    assessed++;
    if ('refused' in dutyOffer(a)) continue;
    withOffer++;
    const r = requests.get(a.id);
    if (!r) continue;
    requested++;
    requestedAmountInr += r.offer.amountInr;
    requestedFeeInr += r.offer.feeInr;
  }
  return { assessed, withOffer, requested, waiting: withOffer - requested, noOffer: assessed - withOffer, requestedAmountInr, requestedFeeInr };
}

export { practiceDutyTotal } from './dutyfinpracticecost';
export const PRACTICE_DUTY_TOTAL_DEFINITION = 'The illustrative practice amount plus its entire quoted fee, using the recorded terms for an existing request. No loan or payment exists.';

/** Early-payment operator summary (#1821): recorded simulated requests only, complete counts, no range. */
export interface EarlyPaySummary {
  /** offers made and still waiting for a decision */
  waiting: number;
  /** waiting offers expiring within 24 hours, counted by the #1785 practice view (unpaid, outside a run) */
  expiringSoon: number;
  /** accepted, payment run has not repaid the lender yet */
  accepted: number;
  /** simulated advance total on accepted requests, INR */
  acceptedAdvanceInr: number;
  finished: number;
  settled: number;
  /** settled / finished; null when nothing has finished */
  settledShare: number | null;
  /** median lender fee as a share of invoice net, over requests that carried an offer and finished; null when none */
  medianFeeShare: number | null;
}
export function earlyPaySummary(
  requests: Iterable<{ status: 'requested' | 'offered' | 'refused' | 'expired' | 'declined' | 'accepted' | 'settled'; offer?: { netInr: number; advanceInr: number; feeInr: number; expiresAt: number } }>,
  /** from practiceExpiringOffers (#1785), so the summary and the expiry list above it never disagree */
  expiringSoon: number,
): EarlyPaySummary {
  const all = [...requests];
  const waiting = all.filter((r) => r.status === 'offered');
  const accepted = all.filter((r) => r.status === 'accepted');
  const finished = all.filter((r) => ['refused', 'expired', 'declined', 'settled'].includes(r.status));
  const settled = finished.filter((r) => r.status === 'settled');
  const fees = finished.filter((r) => r.offer && Number.isFinite(r.offer.netInr) && r.offer.netInr > 0 && Number.isFinite(r.offer.feeInr) && r.offer.feeInr >= 0).map((r) => r.offer!.feeInr / r.offer!.netInr).sort((a, b) => a - b);
  return {
    waiting: waiting.length,
    expiringSoon: Number.isFinite(expiringSoon) && expiringSoon > 0 ? Math.floor(expiringSoon) : 0,
    accepted: accepted.length,
    acceptedAdvanceInr: accepted.reduce((n, r) => n + (r.offer && Number.isFinite(r.offer.advanceInr) && r.offer.advanceInr > 0 ? r.offer.advanceInr : 0), 0),
    finished: finished.length,
    settled: settled.length,
    settledShare: finished.length ? settled.length / finished.length : null,
    medianFeeShare: fees.length ? (fees.length % 2 ? fees[(fees.length - 1) / 2] : (fees[fees.length / 2 - 1] + fees[fees.length / 2]) / 2) : null,
  };
}
/** Cargo-insurance operator summary (#1829): recorded simulated quotes, policies and claims only, complete counts, no range. */
export interface CargoInsuranceSummary {
  /** shipments with a quote still valid and no policy bound yet */
  liveQuotes: number;
  policies: number;
  /** policy period covers now */
  inForce: number;
  ended: number;
  /** cover and premium totals over policies in force, INR */
  coverInr: number;
  premiumInr: number;
  claimsSent: number;
  /** total amount on claims sent to the partner, INR; sent is not settled */
  claimsSentInr: number;
}
export function cargoInsuranceSummary(
  states: Iterable<{ quotes: readonly { validTo: number }[]; policy?: { coverInr: number; premiumInr: number; from: number; to: number }; claims: readonly { amountInr: number }[] }>,
  now: number,
): CargoInsuranceSummary {
  const all = [...states];
  const policies = all.filter((x) => x.policy);
  const inForce = Number.isFinite(now) ? policies.filter((x) => x.policy!.from <= now && now <= x.policy!.to) : [];
  const pos = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  return {
    liveQuotes: Number.isFinite(now) ? all.filter((x) => !x.policy && x.quotes.some((q) => Number.isFinite(q.validTo) && q.validTo >= now)).length : 0,
    policies: policies.length,
    inForce: inForce.length,
    ended: Number.isFinite(now) ? policies.filter((x) => x.policy!.to < now).length : 0,
    coverInr: inForce.reduce((n, x) => n + pos(x.policy!.coverInr), 0),
    premiumInr: inForce.reduce((n, x) => n + pos(x.policy!.premiumInr), 0),
    claimsSent: all.reduce((n, x) => n + x.claims.length, 0),
    claimsSentInr: all.reduce((n, x) => n + x.claims.reduce((m, c) => m + pos(c.amountInr), 0), 0),
  };
}
/** New, removed and newly delivered shipments between two recorded snapshots. */
export function shipmentSnapshotChanges(before: ReadonlyMap<string, ShipmentState>, after: ReadonlyMap<string, ShipmentState>) {
  let added = 0, removed = 0, delivered = 0;
  for (const [id, s] of after) {
    if (!before.has(id)) added++;
    if (s.actualDelivery != null && before.get(id)?.actualDelivery == null) delivered++;
  }
  for (const id of before.keys()) if (!after.has(id)) removed++;
  return { added, removed, delivered };
}

/** Practice warehouse stock in locations, grouped by item and whole days since putaway. */
export interface WarehouseAgeRow {
  sku: string;
  /** 0–30, 31–60, 61–90 and 91 or more completed days. */
  bands: [number, number, number, number];
  unknown: number;
}
export function warehouseStoredAge(pallets: Iterable<Pick<WmsPallet, 'customerId' | 'sku' | 'at'>>, customerId: string, now: number): WarehouseAgeRow[] {
  const rows = new Map<string, WarehouseAgeRow>();
  for (const pallet of pallets) {
    if (pallet.customerId !== customerId) continue;
    const row = rows.get(pallet.sku) ?? { sku: pallet.sku, bands: [0, 0, 0, 0] as [number, number, number, number], unknown: 0 };
    rows.set(pallet.sku, row);
    if (!Number.isFinite(now) || !Number.isFinite(pallet.at) || pallet.at < 0 || pallet.at > now) { row.unknown++; continue; }
    const days = Math.floor((now - pallet.at) / D);
    row.bands[days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3]++;
  }
  return [...rows.values()].sort((a, b) => a.sku.localeCompare(b.sku));
}

/** Brand-returns operator summary (#1836): recorded returns only, complete counts, no range. */
export interface BrandReturnsSummary {
  waitingPickup: number;
  pickupBooked: number;
  checkedIn: number;
  /** grade A / checked in; null when none checked in */
  gradeAShare: number | null;
  medianDaysToCheckIn: number | null;
  lostOrDamaged: number;
  lostOrDamagedInr: number;
  claimsOpened: number;
}
export function brandReturnsSummary(
  returns: Iterable<{ status: 'requested' | 'pickup booked' | 'checked in' | 'lost' | 'damaged'; requestedAt: number; checkedInAt?: number; grade?: string; valueInr: number; claimed: boolean }>,
): BrandReturnsSummary {
  const all = [...returns];
  const checked = all.filter((r) => r.status === 'checked in');
  const bad = all.filter((r) => r.status === 'lost' || r.status === 'damaged');
  const days = checked.filter((r) => r.checkedInAt != null && Number.isFinite(r.checkedInAt) && r.checkedInAt >= r.requestedAt).map((r) => (r.checkedInAt! - r.requestedAt) / D).sort((a, b) => a - b);
  return {
    waitingPickup: all.filter((r) => r.status === 'requested').length,
    pickupBooked: all.filter((r) => r.status === 'pickup booked').length,
    checkedIn: checked.length,
    gradeAShare: checked.length ? checked.filter((r) => r.grade === 'A').length / checked.length : null,
    medianDaysToCheckIn: days.length ? (days.length % 2 ? days[(days.length - 1) / 2] : (days[days.length / 2 - 1] + days[days.length / 2]) / 2) : null,
    lostOrDamaged: bad.length,
    lostOrDamagedInr: bad.reduce((n, r) => n + (Number.isFinite(r.valueInr) && r.valueInr > 0 ? r.valueInr : 0), 0),
    claimsOpened: bad.filter((r) => r.claimed).length,
  };
}
/** Lane-tender operator summary (#1819): recorded tenders only, complete counts, no range. */
export interface TenderSummary {
  open: number;
  /** lanes on open tenders with no bid recorded for that lane yet */
  uncoveredLanes: number;
  /** open tenders due within 7 days (not already past due) with at least one uncovered lane */
  dueSoonUncovered: number;
  finished: number;
  awarded: number;
  /** awarded / finished; null when nothing has finished */
  awardedShare: number | null;
  /** median distinct carriers with a latest bid, per finished tender; null when nothing has finished */
  medianCarriers: number | null;
  /** median days from opening to award; null when nothing was awarded */
  medianDaysToAward: number | null;
}
export function tenderSummary(
  tenders: Iterable<{ status: 'open' | 'awarded' | 'cancelled'; openedAt: number; dueAt: number; lanes: readonly { key: string }[]; bids: readonly { partyId: string; laneKey: string }[]; award?: { at: number } }>,
  now: number,
): TenderSummary {
  const all = [...tenders];
  const open = all.filter((t) => t.status === 'open');
  const finished = all.filter((t) => t.status !== 'open');
  const awarded = finished.filter((t) => t.status === 'awarded');
  const uncovered = (t: (typeof all)[number]) => t.lanes.filter((l) => !t.bids.some((b) => b.laneKey === l.key)).length;
  const median = (xs: number[]) => {
    if (!xs.length) return null;
    const v = [...xs].sort((a, b) => a - b);
    return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  };
  return {
    open: open.length,
    uncoveredLanes: open.reduce((n, t) => n + uncovered(t), 0),
    dueSoonUncovered: Number.isFinite(now) ? open.filter((t) => uncovered(t) > 0 && t.dueAt >= now && t.dueAt - now <= 7 * D).length : 0,
    finished: finished.length,
    awarded: awarded.length,
    awardedShare: finished.length ? awarded.length / finished.length : null,
    medianCarriers: median(finished.map((t) => new Set(t.bids.map((b) => b.partyId)).size)),
    medianDaysToAward: median(awarded.filter((t) => t.award && Number.isFinite(t.award.at) && t.award.at >= t.openedAt).map((t) => (t.award!.at - t.openedAt) / D)),
  };
}

/** Quality/CAPA operator summary (#1838): recorded cases only, complete counts, no range. */
export interface CapaSummary {
  /** cases with no effectiveness check recorded yet */
  awaitingCheck: number;
  /** open actions past their due time */
  overdueActions: number;
  /** open actions due within 7 days, not already overdue */
  dueSoonActions: number;
  reviewed: number;
  improved: number;
  noClearChange: number;
  worse: number;
  /** median days from opening to the last closed action, over reviewed cases; null when none */
  medianDaysToClose: number | null;
}
export function capaSummary(
  cases: Iterable<{ openedAt: number; actions: readonly { dueAt: number; closedAt?: number }[]; review?: { before: { total: number; affected: number }; after: { total: number; affected: number } } }>,
  now: number,
): CapaSummary {
  const all = [...cases];
  const openActions = all.flatMap((c) => c.actions.filter((a) => a.closedAt == null));
  const reviewed = all.filter((c) => c.review);
  const verdicts = reviewed.map((c) => capaEffectiveness(c.review!.before, c.review!.after)?.change.verdict);
  const spans = reviewed.flatMap((c) => {
    const closed = c.actions.map((a) => a.closedAt).filter((t): t is number => t != null && Number.isFinite(t) && t >= c.openedAt);
    return closed.length ? [(Math.max(...closed) - c.openedAt) / D] : [];
  }).sort((a, b) => a - b);
  return {
    awaitingCheck: all.length - reviewed.length,
    overdueActions: Number.isFinite(now) ? openActions.filter((a) => a.dueAt < now).length : 0,
    dueSoonActions: Number.isFinite(now) ? openActions.filter((a) => a.dueAt >= now && a.dueAt - now <= 7 * D).length : 0,
    reviewed: reviewed.length,
    improved: verdicts.filter((v) => v === 'better').length,
    noClearChange: verdicts.filter((v) => v === 'unclear' || v === 'few').length,
    worse: verdicts.filter((v) => v === 'worse').length,
    medianDaysToClose: spans.length ? (spans.length % 2 ? spans[(spans.length - 1) / 2] : (spans[spans.length / 2 - 1] + spans[spans.length / 2]) / 2) : null,
  };
}

/** Carrier-outreach operator summary (#2290): recorded chases only; the median carries its range and count (rule 9). */
export interface OutreachSummary {
  /** drafted and waiting for a person to approve or dismiss */
  waiting: number;
  /** hours the longest-waiting chase has waited; null when none wait or times are unusable */
  oldestWaitingH: number | null;
  /** approved by a person, not sent yet */
  approvedNotSent: number;
  sent: number;
  /** sent alone under an admin allowance, of those sent */
  sentAlone: number;
  dismissed: number;
  /** median hours from draft to send with its range and the count it is over; null when too few are sent for a range */
  medianDraftToSent: { hours: number; lo: number; hi: number; n: number } | null;
}
export function outreachSummary(
  chases: Iterable<{ status: 'drafted' | 'approved' | 'dismissed' | 'sent'; draftedAt: number; sent?: { at: number; alone: boolean } }>,
  now: number,
): OutreachSummary {
  const all = [...chases];
  const waiting = all.filter((c) => c.status === 'drafted');
  const sent = all.filter((c) => c.status === 'sent');
  const waits = Number.isFinite(now) ? waiting.filter((c) => Number.isFinite(c.draftedAt) && c.draftedAt <= now).map((c) => (now - c.draftedAt) / H) : [];
  const spans = sent.filter((c) => c.sent && Number.isFinite(c.sent.at) && Number.isFinite(c.draftedAt) && c.sent.at >= c.draftedAt).map((c) => (c.sent!.at - c.draftedAt) / H).sort((a, b) => a - b);
  const range = medianRange(spans);
  return {
    waiting: waiting.length,
    oldestWaitingH: waits.length ? Math.max(...waits) : null,
    approvedNotSent: all.filter((c) => c.status === 'approved').length,
    sent: sent.length,
    sentAlone: sent.filter((c) => c.sent?.alone).length,
    dismissed: all.filter((c) => c.status === 'dismissed').length,
    medianDraftToSent: range ? { hours: spans.length % 2 ? spans[(spans.length - 1) / 2] : (spans[spans.length / 2 - 1] + spans[spans.length / 2]) / 2, lo: range[0], hi: range[1], n: spans.length } : null,
  };
}

/** Cargo sensor operator summary (#2285): recorded readings only, complete counts, no range. A shipment
 *  with readings but no limits is not judged — a limit is never guessed — and no outage or device
 *  health is inferred from gaps between readings. */
export interface SensorSummary {
  /** shipments with at least one recorded reading */
  shipments: number;
  /** distinct tracker ids across those shipments */
  trackers: number;
  readings: number;
  /** shipments with readings that limits apply to */
  judged: number;
  /** shipments with readings and no limits: nothing on them is judged */
  unjudged: number;
  excursions: number;
  /** shipments with at least one excursion */
  shipmentsWithExcursions: number;
  /** judged / shipments with readings; null when none has readings */
  judgedShare: number | null;
}
export function sensorSummary(
  rows: Iterable<{ readings: number; devices: readonly string[]; judged: boolean; excursions: number }>,
): SensorSummary {
  const all = [...rows].filter((r) => Number.isFinite(r.readings) && r.readings > 0);
  const judged = all.filter((r) => r.judged).length;
  return {
    shipments: all.length,
    trackers: new Set(all.flatMap((r) => r.devices.filter((d) => d))).size,
    readings: all.reduce((n, r) => n + Math.floor(r.readings), 0),
    judged,
    unjudged: all.length - judged,
    excursions: all.reduce((n, r) => n + (Number.isFinite(r.excursions) && r.excursions > 0 ? Math.floor(r.excursions) : 0), 0),
    shipmentsWithExcursions: all.filter((r) => Number.isFinite(r.excursions) && r.excursions > 0).length,
    judgedShare: all.length ? judged / all.length : null,
  };
}

/** Feed-health operator summary (#2293): recorded feeds only, complete counts. A feed whose
 *  arrivals are not logged stays not known — nothing is inferred about it — and a problem a
 *  person set aside is counted apart from one still waiting for a person. */
export interface FeedHealthSummary {
  total: number;
  /** arriving as usual, with no problem raised */
  usual: number;
  /** a problem is raised and nobody has set it aside */
  toCheck: number;
  /** a problem is raised and a person set it aside */
  setAside: number;
  /** of those to check, by the problem raised */
  quiet: number;
  format: number;
  refused: number;
  failing: number;
  /** arrivals not logged, so nothing can be said */
  notKnown: number;
  /** too little history, waiting, paused or stopped for good, with no problem raised */
  other: number;
  /** hours the longest-standing problem to check has been open; null when none or times are unusable */
  oldestProblemH: number | null;
}
export function feedHealthSummary(
  feeds: Iterable<{ state: string; issue?: { state: string; since: number }; aside?: unknown }>,
  now: number,
): FeedHealthSummary {
  const all = [...feeds];
  const toCheck = all.filter((f) => f.issue && !f.aside);
  const ages = Number.isFinite(now) ? toCheck.filter((f) => Number.isFinite(f.issue!.since) && f.issue!.since <= now).map((f) => (now - f.issue!.since) / H) : [];
  const byIssue = (state: string) => toCheck.filter((f) => f.issue!.state === state).length;
  return {
    total: all.length,
    usual: all.filter((f) => !f.issue && f.state === 'fine').length,
    toCheck: toCheck.length,
    setAside: all.filter((f) => f.issue && f.aside).length,
    quiet: byIssue('quiet'),
    format: byIssue('format'),
    refused: byIssue('refused'),
    failing: byIssue('failing'),
    notKnown: all.filter((f) => !f.issue && f.state === 'unknown').length,
    other: all.filter((f) => !f.issue && f.state !== 'fine' && f.state !== 'unknown').length,
    oldestProblemH: ages.length ? Math.max(...ages) : null,
  };
}

/** Weather-warning operator summary (#2296): recorded warnings still in force or to come, matched
 *  exactly as each row is. Complete counts only — the summary forecasts nothing and adds no delay. */
export interface WeatherSummary {
  total: number;
  red: number;
  orange: number;
  yellow: number;
  /** already started */
  started: number;
  toCome: number;
  /** touches a lane or a shipment due through it */
  onLanes: number;
  /** touches none of ours */
  idle: number;
  /** distinct shipments due through at least one warning */
  dueShipments: number;
}
export function weatherSummary(
  views: Iterable<{ w: { level: 'yellow' | 'orange' | 'red' }; started: boolean; idle: boolean; due: readonly { sid: string }[] }>,
): WeatherSummary {
  const all = [...views];
  const byLevel = (level: 'yellow' | 'orange' | 'red') => all.filter((v) => v.w.level === level).length;
  return {
    total: all.length,
    red: byLevel('red'),
    orange: byLevel('orange'),
    yellow: byLevel('yellow'),
    started: all.filter((v) => v.started).length,
    toCome: all.filter((v) => !v.started).length,
    onLanes: all.filter((v) => !v.idle).length,
    idle: all.filter((v) => v.idle).length,
    dueShipments: new Set(all.flatMap((v) => v.due.map((d) => d.sid))).size,
  };
}

// ---------- measures ----------
export interface Cell {
  value: number | null;
  n: number; // shipments the value rests on
  lo?: number; // 95% range, where one can be stated
  hi?: number;
}
export type MeasureKind = 'count' | 'rate' | 'median' | 'sum' | 'ratio';
export interface Measure {
  id: string;
  name: string;
  short: string;
  unit: string;
  kind: MeasureKind;
  /** which direction is good, for wording a change; undefined when neither is */
  better?: 'high' | 'low';
  definition: string;
  /** money a client must never see (rule 11): only an admin reads it outside the app */
  internal?: true;
  /** worked out from assumed factors, not measured; never added to a measured figure (rule 10) */
  estimate?: true;
  /**
   * For a ratio: the value each shipment contributes, when comparing those values is a fair test of the ratio
   * moving (per shipment, per kg, per tonne-km). Without it a ratio moves with mix and is not tested.
   */
  testOn?: (r: Row) => number | null;
  calc: (rows: Row[]) => Cell;
  format: (v: number) => string;
}

const sorted = sortedNums;
const quant = (s: ArrayLike<number>, p: number) => {
  if (!s.length) return NaN;
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(s.length - 1, lo + 1)] - s[lo]) * (i - lo);
};
/** A share as text with its count and 95% Wilson range, e.g. "92% (46 of 50; likely range 81 to 97%)". */
export function rateText(k: number, n: number): string {
  if (!n) return '— (none counted)';
  const [lo, hi] = wilson(k, n);
  const p = (v: number) => Math.round(v * 100);
  return `${p(k / n)}% (${k} of ${n}; likely range ${p(lo)} to ${p(hi)}%)`;
}
/** Invoices whose every line matched contract and events when it arrived, and whose lines come to its total, with no override or tolerance: a tax line passed through counts as matched, an accepted line does not. */
export function invoicesMatched(invoices: readonly InvoiceState[]): { k: number; n: number; value: number | null; lo: number; hi: number } {
  const n = invoices.length;
  const k = invoices.filter((i) => i.matches.length > 0 && (i.totalOff == null || i.total < 0) && i.matches.every((m) => m.status === 'ok' || m.status === 'pass' || m.status === 'under')).length;
  const [lo, hi] = wilson(k, n);
  return { k, n, value: n ? k / n : null, lo, hi };
}
const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(2)} lakh` : `₹${Math.round(v).toLocaleString('en-IN')}`);
const hrs = (v: number) => {
  const a = Math.abs(v);
  const t = a >= 48 ? `${(a / 24).toFixed(1)} d` : `${a.toFixed(a < 10 ? 1 : 0)} h`;
  return Math.abs(v) < 0.05 ? 'on plan' : v > 0 ? `${t} late` : `${t} early`;
};
const grace = (['ocean', 'air', 'road'] as Mode[]).map((m) => `${MODE_LABEL[m].toLowerCase()} ${MODE_SLA[m].etaDriftH} h`).join(', ');

export const MEASURES: Measure[] = [
  {
    id: 'shipments',
    name: 'Shipments delivered',
    short: 'Delivered',
    unit: 'shipments',
    kind: 'count',
    definition: 'Shipments whose final delivery was recorded inside the period. Shipments still in transit are not counted.',
    calc: (r) => ({ value: r.length, n: r.length }),
    format: (v) => v.toLocaleString('en-IN'),
  },
  {
    id: 'onTime',
    name: 'On-time rate',
    short: 'On time',
    unit: '%',
    kind: 'rate',
    better: 'high',
    definition: `Share of delivered shipments that arrived on time. On time means within the mode's grace of the planned delivery (${grace}), or by the order's required date where the shipment came from an order. The range is a 95% Wilson interval: with few shipments it is wide.`,
    calc: (r) => {
      const k = r.filter((x) => x.onTime).length;
      const [lo, hi] = wilson(k, r.length);
      return { value: r.length ? k / r.length : null, n: r.length, lo, hi };
    },
    format: (v) => `${(v * 100).toFixed(v > 0.995 || v < 0.005 ? 0 : 1)}%`,
  },
  {
    id: 'delay',
    name: 'Median delivery against plan',
    short: 'Median vs plan',
    unit: 'hours',
    kind: 'median',
    better: 'low',
    definition: 'The middle shipment’s actual delivery minus its planned delivery. Half the shipments did better than this and half worse. A median is used because a few very late shipments would distort an average. The range comes from the shipments ranked around the middle.',
    calc: (r) => {
      const s = sorted(r.map((x) => x.delayH));
      const m = medianRange(s);
      return { value: s.length ? quant(s, 0.5) : null, n: s.length, lo: m?.[0], hi: m?.[1] };
    },
    format: hrs,
  },
  {
    id: 'cost',
    internal: true,
    name: 'Freight cost',
    short: 'Cost',
    unit: 'INR',
    kind: 'sum',
    definition: 'Contract cost of the delivered shipments’ legs: the tendered rate where the load was tendered, otherwise the published rate card, plus charges that follow from events (demurrage, storage). Converted to INR at the rates finance has set. Shipments with no applicable rate are left out, and the count shows how many were priced.',
    calc: (r) => {
      const p = r.filter((x) => x.costInr != null);
      return { value: p.length ? p.reduce((a, x) => a + x.costInr!, 0) : null, n: p.length };
    },
    format: inr,
  },
  {
    id: 'costPerKg',
    internal: true,
    name: 'Cost per kg shipped',
    short: 'Cost / kg',
    unit: 'INR per kg',
    kind: 'ratio',
    better: 'low',
    definition: 'Freight cost divided by the gross weight of the same shipments. Only shipments with an applicable rate are included, in both the cost and the weight.',
    calc: (r) => {
      const p = r.filter((x) => x.costInr != null);
      const kg = p.reduce((a, x) => a + x.kg, 0);
      return { value: kg ? p.reduce((a, x) => a + x.costInr!, 0) / kg : null, n: p.length };
    },
    testOn: (r) => (r.costInr != null && r.kg > 0 ? r.costInr / r.kg : null),
    format: (v) => `₹${v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0)}`,
  },
  {
    id: 'costPerShipment',
    internal: true,
    name: 'Cost per shipment',
    short: 'Cost / shipment',
    unit: 'INR per shipment',
    kind: 'ratio',
    better: 'low',
    definition: 'Freight cost divided by the number of delivered shipments with an applicable rate (#800). Shipments with no rate are left out of both, and the count shows how many were priced. It moves with the mix of modes and distances, so a change is tested shipment by shipment.',
    calc: (r) => {
      const p = r.filter((x) => x.costInr != null);
      return { value: p.length ? p.reduce((a, x) => a + x.costInr!, 0) / p.length : null, n: p.length };
    },
    testOn: (r) => r.costInr,
    format: inr,
  },
  {
    id: 'revenue',
    internal: true,
    name: 'Revenue',
    short: 'Revenue',
    unit: 'INR',
    kind: 'sum',
    definition: 'What clients are charged for the delivered shipments, before GST, worked out from the client rates in force at delivery: carrier cost plus a percentage, or agreed amounts per kg, TEU, km or shipment. A shipment with a leg that no client rate covers is left out, and the count shows how many were priced.',
    calc: (r) => {
      const p = r.filter((x) => x.revenueInr != null);
      return { value: p.length ? p.reduce((a, x) => a + x.revenueInr!, 0) : null, n: p.length };
    },
    format: inr,
  },
  {
    id: 'margin',
    internal: true,
    name: 'Gross margin',
    short: 'Margin',
    unit: 'INR',
    kind: 'sum',
    better: 'high',
    definition: 'Revenue minus the contract cost of the same shipments, plus anything recovered from carriers on settled claims. Only shipments with both a revenue and a cost are included. It is a gross figure: it takes no account of staff, systems or overheads.',
    calc: (r) => {
      const p = r.filter((x) => x.revenueInr != null && x.costInr != null);
      return { value: p.length ? p.reduce((a, x) => a + x.revenueInr! - x.costInr! + (x.recoveredInr ?? 0), 0) : null, n: p.length };
    },
    format: inr,
  },
  {
    id: 'marginPct',
    internal: true,
    name: 'Gross margin rate',
    short: 'Margin %',
    unit: '% of revenue',
    kind: 'ratio',
    better: 'high',
    definition: 'Gross margin (with recovered claims) divided by revenue, for shipments that have both a revenue and a cost.',
    calc: (r) => {
      const p = r.filter((x) => x.revenueInr != null && x.costInr != null);
      const rev = p.reduce((a, x) => a + x.revenueInr!, 0);
      return { value: rev ? p.reduce((a, x) => a + x.revenueInr! - x.costInr! + (x.recoveredInr ?? 0), 0) / rev : null, n: p.length };
    },
    format: (v) => `${(v * 100).toFixed(1)}%`,
  },
  {
    id: 'co2',
    estimate: true,
    name: 'Estimated emissions',
    short: 'CO2e',
    unit: 'kg CO2e',
    kind: 'sum',
    better: 'low',
    definition: 'Well-to-wheel CO2e of the delivered shipments that rests on an estimate: tonne-km of each leg multiplied by a placeholder intensity for its mode with a simulated carrier index, plus all handling at hubs, on the structure of ISO 14083 and the GLEC Framework. Legs on a carrier figure or a team-entered GLEC default are counted under Measured emissions instead; the two are never added.',
    calc: (r) => ({ value: r.length ? r.reduce((a, x) => a + x.co2Kg, 0) : null, n: r.length }),
    format: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} t` : `${Math.round(v)} kg`),
  },
  {
    id: 'co2Measured',
    name: 'Measured emissions',
    short: 'CO2e, measured',
    unit: 'kg CO2e',
    kind: 'sum',
    better: 'low',
    definition: 'Well-to-wheel CO2e of moving the delivered shipments on legs with a carrier figure or a team-entered GLEC default: tonne-km multiplied by that figure. No value where no leg has one. Never added to Estimated emissions, which holds every other leg and all hub handling.',
    calc: (r) => {
      const kg = r.reduce((a, x) => a + (x.co2MeasuredKg ?? 0), 0);
      return { value: kg > 0 ? kg : null, n: r.filter((x) => (x.co2MeasuredKg ?? 0) > 0).length };
    },
    format: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} t` : `${Math.round(v)} kg`),
  },
  {
    id: 'intensity',
    estimate: true,
    name: 'Emission intensity',
    short: 'g CO2e / t-km',
    unit: 'g CO2e per tonne-km',
    kind: 'ratio',
    better: 'low',
    definition: 'Everything the shipments emitted, whichever factor each leg used, divided by the tonne-km they moved: a rate for the whole chain, not a tonnage. It allows freight of different sizes and distances to be compared; air freight raises it sharply.',
    calc: (r) => {
      const t = r.reduce((a, x) => a + x.tkm, 0);
      return { value: t ? (r.reduce((a, x) => a + rowChainKg(x), 0) * 1000) / t : null, n: r.length };
    },
    testOn: (r) => (r.tkm > 0 ? (rowChainKg(r) * 1000) / r.tkm : null),
    format: (v) => `${v.toFixed(v < 100 ? 1 : 0)} g`,
  },
  {
    id: 'exceptions',
    name: 'Exceptions per shipment',
    short: 'Exceptions / shipment',
    unit: 'per shipment',
    kind: 'ratio',
    better: 'low',
    definition: 'Exceptions raised on the delivered shipments at any point in their journey, divided by the number of shipments. It counts every rule that fired, whether or not it was later resolved.',
    calc: (r) => ({ value: r.length ? r.reduce((a, x) => a + x.exceptions, 0) / r.length : null, n: r.length }),
    testOn: (r) => r.exceptions,
    format: (v) => v.toFixed(2),
  },
  {
    id: 'weight',
    name: 'Weight shipped',
    short: 'Weight',
    unit: 'tonnes',
    kind: 'sum',
    definition: 'Gross weight of the delivered shipments, in tonnes.',
    calc: (r) => ({ value: r.length ? r.reduce((a, x) => a + x.kg, 0) / 1000 : null, n: r.length }),
    format: (v) => `${v.toFixed(v < 100 ? 1 : 0)} t`,
  },
];
export const MEASURE: Record<string, Measure> = Object.fromEntries(MEASURES.map((m) => [m.id, m]));

// ---------- how far off an arrival prediction was (#315) ----------
// Not in the catalogue above: it is not a property of a set of deliveries but of a predictor scored on them, so the
// explorer has nothing to group it by. The prediction quality board compares predictors with it, through change().
/** Rows for scoring a predictor: each delivered shipment with how far the prediction being scored missed its delivery. Cost, revenue and emissions are left empty: only ETA_MISS reads these rows. */
export function predictionRows(items: { s: ShipmentState; missH: number }[]): Row[] {
  return items.map(({ s, missH }) => ({
    s,
    id: s.id,
    onTime: onTime(s),
    delayH: s.actualDelivery != null ? (s.actualDelivery - s.plannedEta) / H : 0,
    costInr: null,
    revenueInr: null,
    kg: s.plan.weightKg,
    co2Kg: 0,
    tkm: 0,
    exceptions: 0,
    mode: primaryMode(s),
    carrier: s.legs[0] ? canonicalRef('party', s.legs[0].partyId) : '',
    deliveredAt: s.actualDelivery ?? 0,
    etaMissH: missH,
  }));
}
export const ETA_MISS: Measure = {
  id: 'etaMiss',
  name: 'Typical arrival-time miss',
  short: 'Typical miss',
  unit: 'hours',
  kind: 'median',
  better: 'low',
  definition: 'How far the predicted delivery, as it stood a set time before delivery, was from the actual delivery, in hours either way; the middle shipment’s miss. The range comes from the shipments ranked around the middle. Two predictors are compared on the same deliveries, and a difference is called real only when a rank test says chance alone would rarely produce it.',
  testOn: (r) => r.etaMissH ?? null,
  calc: (r) => {
    const s = sorted(r.map((x) => x.etaMissH).filter((v): v is number => v != null));
    const m = medianRange(s);
    return { value: s.length ? quant(s, 0.5) : null, n: s.length, lo: m?.[0], hi: m?.[1] };
  },
  format: (v) => `${v >= 48 ? `${(v / 24).toFixed(1)} d` : `${v.toFixed(v < 10 ? 1 : 0)} h`}`,
};

// ---------- the ML bench: how good a risk ranking was (#936) ----------
/** Rows for scoring a way of ranking risk: the shipments it put at the top, each late or not by the on-time rule. Only RISK_FOUND reads them. */
export const riskRows = (items: { s: ShipmentState; late: boolean }[]): Row[] => predictionRows(items.map(({ s }) => ({ s, missH: 0 }))).map((r, i) => ({ ...r, onTime: !items[i].late }));
export const RISK_FOUND: Measure = {
  id: 'riskFound',
  name: 'Late among those ranked riskiest',
  short: 'Late among riskiest',
  unit: '%',
  kind: 'rate',
  better: 'high',
  definition: 'Of the fifth of shipments a method ranked most likely to be late, the share that were late, on shipments it had not learned from. Late follows the on-time rule; a shipment past its limit and still not delivered counts as late. The range is a 95% Wilson interval. Two methods are compared on the same shipments, and one is called better only when chance alone would rarely produce the difference.',
  calc: (r) => {
    const k = r.filter((x) => !x.onTime).length;
    const [lo, hi] = wilson(k, r.length);
    return { value: r.length ? k / r.length : null, n: r.length, lo, hi };
  },
  format: (v) => `${Math.round(v * 100)}%`,
};
/** Rows for scoring a way of finding unusual invoices (#939): the ones it put at the top, each with whether something was found. Only INVOICE_FOUND reads them. */
export const invoiceRows = (found: boolean[]): Row[] => found.map((f, i) => ({ id: `inv${i}`, onTime: !f }) as Row);
/** Shipments of a company's own list (#1405), each with whether it arrived after the promised day. Only PAST_PROMISED reads them. */
export const lateRows = (late: boolean[]): Row[] => late.map((l, i) => ({ id: `list${i}`, onTime: !l }) as Row);
/** Not the on-time rate: that allows each mode some hours, which a visitor with a list of their own would not know of. */
export const PAST_PROMISED: Measure = {
  id: 'pastPromised',
  name: 'Arrived after the promised day',
  short: 'After the promised day',
  unit: '%',
  kind: 'rate',
  better: 'low',
  definition: 'Of the shipments in a company\u2019s own list with a promised and an actual delivery date, the share delivered on a later day than promised. Judged by the day, in the file\u2019s own dates, with nothing allowed for. Shipments with no delivery date are not in it. With its 95% range (Wilson).',
  calc: (r) => {
    const k = r.filter((x) => !x.onTime).length;
    const [lo, hi] = wilson(k, r.length);
    return { value: r.length ? k / r.length : null, n: r.length, lo, hi };
  },
  format: (v) => `${Math.round(v * 100)}%`,
};
export const INVOICE_FOUND: Measure = {
  ...RISK_FOUND,
  id: 'invoiceFound',
  name: 'Invoices with something found, among the most unusual',
  short: 'Found among most unusual',
  definition: 'Of the fifth of carrier invoices a method ranked most unusual, the share where the freight audit found an overbilled, unexpected or duplicate line that nobody has accepted, or a person disputed the invoice. The method never sees what the audit found. The range is a 95% Wilson interval. Two methods are compared on the same invoices, and one is called better only when chance alone would rarely produce the difference.',
};
/** Rows for scoring a volume forecast (#938): one per past date it was made from, with its average miss in shipments a week. Only VOLUME_MISS reads them. */
export const volumeRows = (misses: number[]): Row[] => misses.map((m, i) => ({ id: `made${i}`, etaMissH: m }) as Row);
export const VOLUME_MISS: Measure = {
  id: 'volumeMiss',
  name: 'Average miss of a volume forecast',
  short: 'Average miss',
  unit: 'shipments a week',
  kind: 'ratio',
  better: 'low',
  definition: 'The forecast is made again from each of up to 12 past dates, seeing only the weeks before it, for the same 4 weeks ahead as today’s. The miss is how far each week was from its forecast, either way, averaged over the 4 weeks and then over the dates. The range is a 95% interval over the dates. Two ways of forecasting are compared on the same dates by a rank test; the dates overlap, so a small difference should not be read into.',
  testOn: (r) => r.etaMissH ?? null,
  calc: (r) => {
    const xs = r.map((x) => x.etaMissH).filter((v): v is number => v != null);
    if (!xs.length) return { value: null, n: 0 };
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    const half = xs.length > 1 ? 1.96 * Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) / xs.length) : 0;
    return { value: m, n: xs.length, lo: Math.max(0, m - half), hi: m + half };
  },
  format: (v) => v.toFixed(1),
};
/** Rows for scoring a rate or on-time forecast (#941), one per forecast made in the past. Only RATE_MISS and SHARE_MISS read them. */
export const forecastRows = volumeRows;
export const RATE_MISS: Measure = {
  ...VOLUME_MISS,
  id: 'rateMiss',
  name: 'Average miss of a rate forecast',
  unit: '% of the price',
  definition: 'The forecast is made again from each of up to 12 past dates, seeing only the weeks before it, for the same 4 weeks ahead as today’s. The miss is how far the week’s middle price was from its forecast, either way, as a share of that price, averaged over the weeks that have enough prices and then over the dates. The range is a 95% interval over the dates. Two ways of forecasting are compared on the same dates by a rank test; the dates overlap, so a small difference should not be read into.',
  format: (v) => `${(v * 100).toFixed(1)}%`,
};
export const SHARE_MISS: Measure = {
  ...VOLUME_MISS,
  id: 'shareMiss',
  name: 'Average miss of a carrier outlook',
  unit: 'percentage points',
  definition: 'The outlook is made again for each carrier from past dates 4 weeks apart, seeing only the weeks before each, for the same 4 weeks ahead as today’s. The miss is how far the share of legs on time in those 4 weeks was from the outlook, either way, in percentage points, averaged over carriers and dates; a period with fewer than 5 finished legs is not scored. The range is a 95% interval. Two ways are compared on the same carriers and dates by a rank test.',
  format: (v) => `${(v * 100).toFixed(1)} points`,
};

// ---------- delay one leg added, for learning a disruption kind's delay (#464) ----------
// Not in the catalogue above either: it is a property of one completed leg, not of a delivered shipment. The
// learned disruption delay (kernel/learndisruption.ts) compares legs a disruption was recorded on with similar
// legs none was, through change(), so a difference is called real only the same way as everywhere else.
/** Rows for one set of completed legs: each leg's shipment with the delay that leg added. Only LEG_ADDED_DELAY reads these rows. */
export function legDelayRows(items: { s: ShipmentState; addedH: number }[]): Row[] {
  return items.map(({ s, addedH }) => ({
    s,
    id: s.id,
    onTime: onTime(s),
    delayH: s.actualDelivery != null ? (s.actualDelivery - s.plannedEta) / H : 0,
    costInr: null,
    revenueInr: null,
    kg: s.plan.weightKg,
    co2Kg: 0,
    tkm: 0,
    exceptions: 0,
    mode: primaryMode(s),
    carrier: s.legs[0] ? canonicalRef('party', s.legs[0].partyId) : '',
    deliveredAt: s.actualDelivery ?? 0,
    legAddedH: addedH,
  }));
}
export const LEG_ADDED_DELAY: Measure = {
  id: 'legAddedDelay',
  name: 'Typical delay a leg added',
  short: 'Delay added',
  unit: 'hours',
  kind: 'median',
  better: 'low',
  definition: 'For one completed leg: how late its last step was against plan, less how late its first step already was, in hours, so delay carried in from an earlier leg is not counted again. The middle leg of the set; the range comes from the legs ranked around the middle. Legs a disruption was recorded on are compared with similar legs none was recorded on, and a difference is called real only when a rank test says chance alone would rarely produce it.',
  testOn: (r) => r.legAddedH ?? null,
  calc: (r) => {
    const s = sorted(r.map((x) => x.legAddedH).filter((v): v is number => v != null));
    const m = medianRange(s);
    return { value: s.length ? quant(s, 0.5) : null, n: s.length, lo: m?.[0], hi: m?.[1] };
  },
  format: (v) => `${Math.abs(v) >= 48 ? `${(v / 24).toFixed(1)} d` : `${v.toFixed(Math.abs(v) < 10 ? 1 : 0)} h`}`,
};

/** Figures shown on the dashboard that are not computed per group of shipments. Same rule: one definition. */
export const OTHER_DEFINITIONS: Record<string, { name: string; definition: string }> = {
  warehouseExpectedWithoutReceipt: { name: 'Practice notices needing a receipt check', definition: 'For one practice warehouse customer, count simulated notices whose valid recorded expected time is before the workspace time and which have no recorded receipt and remain expected. Received and stored notices and missing or invalid times are excluded. This is a count of records, not proof goods or a vehicle are late; no sampling range applies.' },
  warehouseStoredAge: { name: 'Stock age in locations (simulated)', definition: 'For one practice warehouse customer: count each pallet currently in a location by item and completed days since its recorded putaway: 0 to 30, 31 to 60, 61 to 90, or 91 or more days. Pallets at the dock, picked or dispatched are not in these counts. Missing or future putaway times are counted separately, never guessed. Counts cover the recorded practice stock, so there is no sampling range. Putaway age is not expiry or shelf life.' },
  spotPoolSummary: { name: 'Spot pool summary', definition: 'Over every recorded spot offer: how many are open; how many open offers close within 4 hours with no bid recorded yet; and, over finished offers (awarded or cancelled), the share awarded, the median number of latest bids per offer, and the median hours from opening to award. Complete recorded counts, so no sampling range; practice bids in the sandbox are simulated and counted as recorded.' },
  earlyPaySummary: { name: 'Early payment summary (simulated)', definition: 'Over every recorded early-payment request to the simulated lender in the sandbox: how many offers are waiting for a decision and, from the practice expiry view, how many expire within 24 hours on unpaid invoices outside a payment run; how many accepted requests the payment run has not repaid yet and their simulated advance total in INR; and, over finished requests (refused, expired, declined or settled), the share settled and the median lender fee as a share of the invoice net among finished requests that carried an offer. Complete recorded counts, so no sampling range; made-up terms, no money moves, and our own fee from a lender statement is never in it.' },
  cargoInsuranceSummary: { name: 'Cargo insurance summary (simulated)', definition: 'Over every recorded cargo-insurance quote, policy and claim with the simulated partner in the sandbox: how many shipments hold a quote still valid with no policy bound yet; how many policies there are, how many are in force now and how many have ended, with the cover and premium totals in INR over the policies in force; and how many claims have been sent to the partner and their total amount in INR. Complete recorded counts, so no sampling range; the partner, its prices and policies are simulated, the OS never underwrites, holds premium or settles a claim, a claim sent is not a claim settled, and commission recorded from the partner\u2019s statement is never in it.' },
  pageRecoveryOpen: { name: 'Open recovery requests', definition: 'The remaining amount asked on open recovery cases, in INR at the recorded rate. This is not money recovered or guaranteed. A complete recorded sum, so no sampling range applies.' },
  claimsSummary: { name: 'Claims desk summary', definition: 'Over every recorded claim against a carrier: how many are open and, from the urgent list, how many have a notice or filing deadline within 3 days or missed; the total claimed and the total recovered on settled claims, in INR at the recorded rate; and, over finished claims (settled, rejected or withdrawn), the share settled, the recovered share of what settled claims asked, and the median days from opening to settlement. Complete recorded counts, so no sampling range; a deadline here is the recorded reminder, not legal advice.' },
  dutyFinSummary: { name: 'Duty financing summary (simulated)', definition: 'Over the simulated duty assessments shown in the sandbox: how many the simulated lender makes a practice offer on (the same dutyOffer check as each row, so the summary and the rows never disagree), how many of those a person has requested, how many still wait, and how many get no practice offer; with the simulated duty total and illustrative fee total on the requested offers. Complete recorded counts, so no sampling range; requesting sends, borrows and pays nothing, and no margin, cost or revenue is in it.' },
  brandReturnsSummary: { name: 'Brand returns summary', definition: 'Over every recorded brand return: how many wait for pickup and how many have a pickup booked but no check-in; over checked-in returns, the share graded A and the median days from request to check-in; and how many are recorded lost or damaged, their item value in INR, and how many of those have a carrier claim opened. Complete recorded counts, so no sampling range; a held refund or replacement message is not sent, and a claim opened is not a claim settled.' },
  capaSummary: { name: 'Quality and CAPA summary', definition: 'Over every recorded quality case: how many still await an effectiveness check; how many open actions are overdue and how many fall due within 7 days; and, over cases a person has reviewed with before-and-after counts, how many improved, showed no clear change (including too few shipments to say) or got worse by the same effectiveness verdict each case shows, with the median days from opening to the last closed action. Complete recorded counts, so no sampling range; simulated practice cases are counted as recorded and their counts are not measured.' },
  outreachSummary: { name: 'Carrier outreach summary', definition: 'Over every recorded carrier chase: how many are drafted and waiting for a person and how long the longest has waited; how many are approved but not sent; how many were sent, how many of those went alone under an admin allowance, and the median hours from draft to send shown with its range and the count it is over, only when enough are sent for a range; and how many were dismissed. The counts are complete recorded counts; practice chases in the sandbox are simulated and counted as recorded. The summary sends and approves nothing, and clients are never contacted from Chase carriers.' },
  sensorSummary: { name: 'Cargo sensor summary', definition: 'Over every shipment with recorded tracker readings: how many shipments and distinct trackers they cover and how many readings there are; how many of those shipments limits apply to, and how many have readings but no limits, so nothing on them is judged and a limit is never guessed; and how many excursions the limits raise, on how many shipments. Complete recorded counts, so no sampling range; practice readings in the sandbox are simulated and counted as recorded, and no outage, expected reporting frequency or device health is inferred from gaps between readings.' },
  feedHealthSummary: { name: 'Feed health summary', definition: 'Over every recorded feed: how many are arriving as usual; how many have a problem raised and still wait for a person, split by gone quiet, format changed, refusing more than usual and failing, and how long the longest-standing of those problems has been open; how many have a problem a person set aside; how many are not known because their arrivals are not logged, so nothing is inferred about them; and how many are in another state with no problem raised. Complete recorded counts, so no sampling range; practice feeds in the sandbox are simulated and counted as recorded. The summary changes no feed, confirms no mapping and sets nothing aside.' },
  weatherSummary: { name: 'Weather warning summary', definition: 'Over every recorded weather warning still in force or to come, matched to lanes and shipments exactly as each row is: how many there are by level (red, orange, yellow); how many are under way and how many are to come; how many touch our lanes or a shipment due through them and how many touch none of ours; and how many distinct shipments are due through at least one warning. Complete recorded counts, so no sampling range; practice warnings in the sandbox are simulated and counted as recorded. The summary forecasts nothing, adds no delay, contacts nobody and changes no warning.' },
  tenderSummary: { name: 'Lane tender summary', definition: 'Over every recorded lane tender: how many are open; how many lanes on open tenders have no bid recorded for that lane yet; how many open tenders are due within 7 days and still have such a lane; and, over finished tenders (awarded or cancelled), the share awarded, the median number of distinct carriers with a latest bid, and the median days from opening to award. Complete recorded counts, so no sampling range; practice bids in the sandbox are simulated and counted as recorded.' },
  pageDeclinedTenders: { name: 'Tender refusals', definition: 'Recorded rejected tender responses by carrier in the last 90 days. Unanswered and expired tenders are not refusals. Complete recorded counts, so no sampling range applies.' },
  pageShipmentChanges: { name: 'Shipment changes since yesterday', definition: 'Compare the shipment projection now with the event log as recorded 24 hours earlier: shipments added, removed and newly recorded as delivered. This is not every kind of change. Complete recorded counts, so no sampling range applies.' },
  agentAgreement: { name: 'Agreed with people in shadow', definition: 'In shadow mode an agent records what it would have done and shows nobody. Of the cases a person has since decided, the share they decided the same way, with its 95% range. Cases nobody has decided yet are left out. Agreement is not proof that either was right.' },
  agentTimeSaved: { name: 'Time saved by agents (estimate)', definition: 'For the last 30 days: each action an agent proposed that was carried out, times the minutes that kind of action is assumed to take a person. The assumption is stated on each job. The time a person spent deciding is not taken off, so it is the most it could be. An estimate, never added to a measured figure.' },
  checkerCaught: { name: 'Planted faults the Checker caught', definition: 'In the sandbox: faults of known kinds are planted in copies of the proposals the agents make from simulated work, and this is the share the Checker flags, with its 95% range. Copies of one proposal are alike, so the true range is wider. Simulated. It says how the rules do on these kinds of fault, not how often real proposals are wrong.' },
  checkerFalseAlarms: { name: 'False alarms by the Checker', definition: 'In the same test: the share of untouched proposals the Checker flags, with its 95% range. Every flag on an untouched proposal counts as a false alarm, even where a person might agree with it. Simulated.' },
  checkerHeldOut: { name: 'New kinds of fault the Checker caught', definition: 'Simulated, measured on 27 December 2026: 18 kinds of fault were written after the Checker’s rules were settled, and planted in copies of proposals from practice workspaces it had not seen. This is the share of planted faults it flagged, with its 95% range. It caught 2 of the kinds every time, 2 some of the time and the other 14 never: the rules know the kinds they were written for, and little beyond them. The figure depends on which kinds were chosen. On 1,275 untouched proposals it raised no false alarm. Rules only: Claude’s look is not measured.' },
  checkerOverruled: { name: 'Flagged, and approved as proposed anyway', definition: 'Of the proposals the Checker had flagged before a person decided, the share the person approved unchanged, with its 95% range. A high share suggests false alarms, but a person can also be wrong. Proposals it did not flag are left out.' },
  agentWorstDay: { name: 'Most agents could spend alone in 24 hours', definition: 'The largest amount all agents together could commit in any 24 hours with nobody approving it, worked out from the limits and modes in force (kernel/exposure.ts): the smaller of the limit all agents share and what their own limits add up to. It is nothing until an admin sets the shared limit. It assumes that every kind of action has earned acting alone, that there is work enough, and that each action costs up to its limit. Steps a person approves are not in it. It is a limit, not a forecast, and it does not say whether a decision would be a good one.' },
  agentTurnedOut: { name: 'Agent choices that turned out well', definition: 'Of the actions agents proposed that were carried out and whose outcome is known, the share that turned out well, with its 95% range. Each job says what counts as well, from what the log recorded afterwards. Outcomes not known yet are left out. In the sandbox every case is simulated. What would have happened without the agent is not measured.' },
  dayMore: { name: 'Cost of one more day (estimate)', definition: 'What lateness would cost on a shipment if it landed one day later than it is now predicted to: its own cost of lateness (client penalty, stock-out and line stoppage as entered, up to the cap) at the days it is already past its allowance plus one. Where nothing is agreed or entered, the flat figure per client tier stands in, an assumption. A delivered shipment has none. For several exceptions, each shipment counts once. Not a forecast that the day will be lost. Internal.' },
  planPaths: { name: 'Total cost of a recovery path (estimate)', definition: "For one set of moves within an ops room plan's candidates: the assumed price of the moves plus the cost of lateness in each of 200 simulated futures of the shipments in the incident's path. Shown as the mean with the 10th to 90th percentile of the futures. On time is the mean share of those shipments that arrive within their allowance, with the 10th to 90th percentile of late deliveries. Moving an assumption rescales the same futures: lateness terms and move prices by a multiple, and the chance the moves come off by mixing in the futures of doing nothing, with the moves still paid for. Which moves are in each path does not change. Internal." },
  longBaseline: { name: 'Long-horizon baseline volume (estimate)', definition: 'Shipments a month per client and lane family (main mode, and domestic, import, export or cross-trade against India) carried 24 to 36 months forward (kernel/longplan.ts). The level is the mean of the last complete months with shipments, up to six, with an 80% range from their spread (this month to date scaled to a month when none is complete). The yearly trend comes from the demand plan against the same months a year before in its sales history (per day, the median over series-months of the client, or of all series), else a log-linear fit to at least six months of shipments, else 0% with the admin-set spread. Low, middle and high grow at the low, middle and high trend. An estimate: measured history is shown beside it and never added to it.' },
  longNewBusiness: { name: 'New business, weighted (estimate)', definition: 'For each client in the lifecycle pipeline before run (design, proposal, contract, implementation), the shipments a month the team recorded for it, from its first month and ramping up evenly over its ramp-up months, times the admin-set chance of its stage. A pipeline client with no recorded volume adds nothing and is listed. The range is the recorded low and high times the same chance.' },
  longLost: { name: 'Lost business at renewal (estimate)', definition: 'For each contracted client whose renewal falls inside the horizon and that is in renewal or whose lifecycle health is below the admin-set threshold: its baseline volume from the renewal month on, times the admin-set chance of losing it.' },
  longCapacityGap: { name: 'Capacity gap (estimate)', definition: 'For sites, fleet and docks: the net plan (baseline plus weighted new business less lost business) times the share of shipments that use the resource, less the capacity held (docks: doors × slots a day × working days from each dock setup; sites and fleet: recorded shipments a month) plus planned investments from the month they come into service. Short when the middle need is above the middle held, at risk when the high need is above the low held. With nothing held on record the gap is not judged. Quarters show the busiest month.' },
  longInvestment: { name: 'Capacity investment cost (estimate, internal)', definition: 'The recorded cost to put a site, fleet or automation investment into service, as low, middle and high in INR with its assumption, counted in the quarter it comes into service. A network design candidate carries the sample yearly fixed cost of the facility it opens. Internal: never shown to a client, never added to measured spend.' },
  recoveryRate: { name: 'Recovered against freight spend', definition: 'Recoveries realised in the period (a credit note received, a deduction from a later payment run, or a refund, with its reference; kernel/recovery.ts) in INR at the rate on the day each came back, as a share of approved carrier spend in the same period (invoices approved or exported, by approval date, at their approved amount). Asked, acknowledged and agreed amounts do not count. The range is a 95% bootstrap interval over the realised recoveries (2,000 resamples, spend held fixed). Prevention is never added.' },
  moneyFlow: { name: 'Where the money goes', definition: 'Every carrier invoice received, at its billed total in INR at the app’s exchange rates (kernel/moneyflow.ts). Each line is split into what the contract supports and what was questioned: the part over contract, already included, with no contract basis or billed twice (these four add up to Overbilling caught), and lines with no evidence or no shipment, in full. Where it stands: in dispute (the disputed amount), credit recovered (adds up to Credits recovered), cut before approval (approved for less with no credit), approved as billed, or still open. A credit, a cut or a dispute is taken from the disputed lines first, then the other questioned ones; more than that is shown as beyond the questioned lines. For recoveries: the amount asked on every case by type, split by the case’s step; a case that came back for less than was asked is split into what came back and the rest. One invoice’s steps: the contract price with passed-through tax, plus the difference on each charge, is the billed total. Sums of recorded amounts, not rates, so no range. Internal.' },
  recoveryRealised: { name: 'Cases realised', definition: 'Of the recovery cases closed in the period (realised, rejected or written off), the share realised. The range is a 95% Wilson interval. Asked against realised compares the amounts asked on the realised cases with what came back; its range is a 95% bootstrap interval over those cases.' },
  recoveryTime: { name: 'Time to realise', definition: 'Days from raising a recovery case to the money coming back, for cases realised in the period: the median with its distribution-free range (none under 6 cases).' },
  recoveryPrevention: { name: 'Prevention (overbilling stopped before payment)', definition: 'For carrier invoices approved in the period for less than they billed, the difference in INR, split across clients by the flagged lines\u2019 shipments. An invoice any recovery case covers is left out, so nothing is counted both as prevented and recovered. Measured, but never added to recoveries: shown on its own line.' },
  gainshareFee: { name: 'Gainshare fee', definition: 'Per client per month: each recovery realised that month times the share in the client\u2019s gainshare terms for its type (the general share when the type has none), plus, only where the terms charge it, prevention times its share, on its own line. The cap and the minimum are for the terms\u2019 period (month, quarter or year): the fee is cut so the period\u2019s fees stay within the cap, and in the period\u2019s last month topped up to the minimum. Before GST; the share invoice goes through client billing, which adds GST. The client sees its recoveries and the fee.' },
  euCarbonBilled: { name: 'EU carbon surcharges billed', definition: 'The EU ETS and FuelEU Maritime lines on carrier invoices, in INR at the rate on the day, for ocean legs that departed in the period, by client, lane or carrier. What the carriers billed, whether or not the contract allows it. Never added to the estimate beside it.' },
  euCarbonEstimate: { name: 'EU carbon surcharges estimated', definition: 'For ocean legs that departed in the period and load or discharge in the EU or EEA (kernel/eucarbon.ts): the lowest and highest cost of allowances (EU ETS) and of the FuelEU penalty for the cargo, from the leg\u2019s well-to-wheel emissions, the share the rules put in scope for the voyage and year, and the allowance prices on record in the 120 days before departure. The low and high ends are summed on their own, in INR. A leg with no price on record has no ETS estimate and is counted as missing. An estimate, not a figure to pay.' },
  recoveryFindings: { name: 'Recovery findings (not yet in a case)', definition: 'What the rule-based detectors (kernel/findings.ts) find owed back that no recovery case holds yet, in INR at the rate on the day: service failure credits (the guarantee on the rate card times the leg\u2019s contract base freight, when the carrier\u2019s own delay passes its hours), demurrage disputes (days the container was released late, inside the chargeable days, at the card\u2019s daily rate, at most the line), weight corrections (billed kg above our chargeable weight times the billed rate a kg, past 2% or 5 kg), volume tiers (the month\u2019s billed base freight, at most the contract price, above the tier price), index errors (fuel above the clause, or rupees above finance\u2019s rate on the invoice date, past 0.5% and \u20b950), overpayments (a paid invoice paid again, or paid above its approved amount), GST input credit (tax on carrier invoices missing from or short on the imported supplier statement) and the monthly post-payment audit (the prospect audit\u2019s recoverable amount on invoices paid in full). Counts and sums of amounts that could be asked, per type; each invoice line counts in one case at most. Not recovered money: only a realised case counts as recovered. GST input credit is a matching report, not tax advice.' },
  dataSharingRows: { name: 'Rows that would be shared (data-sharing preview)', definition: 'The rows each switched-on use would hand to the pooled data store (kernel/datasharing.ts), from the last 365 days. Records are grouped by lane as regions (a zone of India, or the country elsewhere), mode and ISO week, plus: for benchmarks the source (accepted load tender, or the base freight of an approved carrier invoice, per unit as in the own index) and unit, shown as the middle price rounded to two significant figures; for the marketplace shipments by planned start, with the total weight as a band; for models delivered shipments by delivery week, with the median planned transit (first planned milestone to planned delivery) and median delay (actual less planned delivery), each rounded to half a day; for lessons resolved exceptions by rule, mode and closing reason, with the median hours from opening to resolving. A group is kept only with at least 3 records from at least 2 clients and no client above 75% of them; the rest are counted as held back. Counts and rounded medians, not measures to compare: no range is shown.' },
  dataIndices: { name: 'Lane rate and reliability indices (simulated)', definition: 'Sandbox-only practice indices (kernel/dataindices.ts) from simulated opted-in contributions, by region lane, mode, unit and ISO week. A rate, transit or on-time figure is shown only with at least 5 teams and 20 observations and no team supplying more than 40% of them. Rate is the median rupees for the unit rounded to two significant figures, transit the median actual days rounded to half a day, and on time the share delivered by the planned time rounded to a whole percent; each carries its quarter-point range and team and observation counts. Team, client and carrier names, references, revenue, cost to serve and margin never enter a row. Simulated figures are not market data; a live licensed API is not built in this slice.' },
  knowHowGood: { name: 'Good outcomes (handled cases)', definition: 'Of the cases a person resolved (kernel/knowhow.ts): an exception resolved and not reopened, where reopened means it was resolved again, or acknowledged, handed on or worked on its playbook, after the first resolution; an invoice dispute settled with a credit and disputed once; a claim settled with something recovered. A case counts against whoever wrote its first resolution (in the sandbox the simulator\u2019s steps are credited to practice names by shift). The range is a 95% Wilson interval. Time to resolve is opening to the last resolution, shown as the median with its distribution-free range (none under 6 cases). Recovery cost is the sum of the recovery moves ordered on the shipment while the exception was open, in INR.' },
  knowHowExperienced: { name: 'Experienced colleague', definition: 'Someone with at least 10 resolved cases whose share of good outcomes has a 95% Wilson range starting at 70% or more, and who has not opted out of being used as an example. Comparisons by kind of case set experienced colleagues against everyone else, with case counts; under 5 cases a group is called too small to compare.' },
  knowHowDraft: { name: 'Playbook draft from experience', definition: 'For each kind of case, the steps taken before the first resolution (playbook ticks, notes, hand-offs, escalations, recovery moves, client notices; acknowledging is left out), in the order first taken, are grouped. The commonest group among experienced colleagues\u2019 good cases becomes a draft once at least 5 such cases share it, with each step\u2019s median time from opening and a closing step with their commonest resolution. The share of good outcomes among every case with the same steps is shown with its range. A draft is a suggestion: only a reviewer\u2019s PLAYBOOK_DRAFT_PUBLISHED puts it in the team\u2019s playbook. Built on simulated practice history in the sandbox.' },
  prospectRecoverable: { name: 'Recoverable on the contract (prospect audit)', definition: 'In the free invoice audit of a prospect\u2019s own files (kernel/prospect.ts), the sum over invoice lines of what was billed above what the contract supports: the amount over the rate card on a line billed above it (outside the freight audit\u2019s tolerance), the whole line where it was billed twice (an invoice number already received, the same line twice on one invoice, or a line already billed on an earlier invoice) or has no basis in the rate card, the GST billed above 5, 12 or 18% of the freight or by a carrier under reverse charge, and an invoice total above its lines. In INR at the app\u2019s exchange rates. The part that holds only if the rate sheet lists every charge the contract allows is shown on its own. Invoices that look like another under a new number are listed as worth asking about and never added. Lines the audit could not check are listed with the reason and not counted either way.' },
  parcelChargeable: { name: 'Parcel chargeable weight', definition: 'For a parcel on a parcel service (kernel/parcel.ts): per piece the larger of its actual weight and its volumetric weight (length × width × height in cm ÷ the service\u2019s divisor in cm³ per kg), summed over the pieces and rounded up to the service\u2019s weight step. Sizes come from what was typed, the product master\u2019s package, or the order line\u2019s weight and volume, and each piece says which.' },
  parcelPrice: { name: 'Parcel price', definition: 'The price on the published rate sheet version: the zone from the destination and origin pincode prefixes (the longest matching prefix), the first weight slab that holds the chargeable weight (beyond the last slab, its extra steps), fuel as a percentage of that freight, and COD as a percentage of the cash collected with a minimum. Excludes GST. A sample sheet is made up and says so.' },
  parcelOnTime: { name: 'Parcel service on time', definition: 'Of a service\u2019s parcels with a delivery recorded (typed or imported), the share delivered by the end of the day, India time, the zone\u2019s promised days after booking. Calendar days; holidays are not taken out. The range is a 95% Wilson interval; none is shown with no delivered parcels.' },
  parcelOverbilled: { name: 'Parcel invoice above the sheet', definition: 'For each parcel invoice line matched to a parcel of ours: billed freight, fuel and COD less what the sheet version the parcel was booked on gives for our zone and our chargeable weight, when above ₹1. Called a zone error when the billed zone differs from ours, else a weight error when the billed weight is above our chargeable weight, else a price above the slab.' },
  prospectLineFindings: { name: 'Lines with a finding (prospect audit)', definition: 'Invoice lines with at least one finding, as a share of the lines checked against the contract; lines that could not be checked are left out. The range is a 95% Wilson interval.' },
  sharedLoadSaving: { name: 'Shared load saving', definition: 'For open orders of two or more clients on one route, ready within 7 days of each other, on a lane that serves every one of them: the cost of moving them as one load (the load planner\u2019s best-ranked quote for each leg, internal) is split between the clients by the rule an admin chose, by weight, by volume or by pallet space (one pallet per 1.6 cbm, rounded up per order). A client\u2019s saving is the cost of its own orders as one load of their own, less its share. A pool is offered only when every client saves and nobody misses a required date. CO2e saved is an estimate: a truck or container emits about the same full or not, so a client saves its own units\u2019 trips less its share of the shared units\u2019 trips. A client is shown only its own share and its saving as a percentage and in CO2e, never a cost or another client. No range: these are quotes, not measurements.' },
  backhaulMatch: { name: 'Backhaul match (estimate)', definition: 'A waiting open order paired with a road truck arriving at its origin on a shipment’s last leg, not yet done, arriving within 96 hours, the goods ready within 48 hours of arrival and time still in hand at departure (kernel/backhaul.ts). Wait is departure less arrival; slack is the required date less departure, time in hand and not a delivery promise. Loaded km and empty km avoided are estimates from place distance: the empty drive back to where the arriving leg started, less the empty drive still needed from the order’s destination to there. One match per order and per arriving leg, an order back to the leg’s origin first. A candidate for a person only: whether the carrier’s truck is free, the right size and willing is not in the log, and nothing is recorded, tendered or contacted. Practice figures in the sandbox are simulated.' },
  departureAdvice: { name: 'When to leave (estimate)', definition: 'For a waiting open road order, departure times every 30 minutes from the later of now and the goods being ready, up to the required date and at most 72 hours ahead, each timed with the road-time estimate (kernel/departure.ts, kernel/roadtime.ts): driving the place-distance km at the timing’s off-network speed, rest stops, an optional night rest, and waiting at the destination’s city edge for its no-entry hours for the truck size the order’s weight implies. Earliest is leaving at once; latest on time is the last departure arriving by the required date, or none; leave later, same arrival is the last departure arriving no later than leaving at once, where the truck would only have waited. A suggestion for a person only: whether a carrier has a truck free is not in the log, and nothing is recorded, booked, tendered or contacted. The trip planner’s routed times may differ. Practice figures in the sandbox are simulated.' },
  streetTurnMatch: { name: 'Street-turn match (counted)', definition: 'A waiting open export order paired with an import container arriving at its origin on a shipment’s last ocean leg, not yet delivered, arriving within 7 days (or arrived within 48 hours), the box type on the leg, the order fitting in one box of that type, its goods ready within 72 hours of the arrival and time still in hand against its required date (kernel/streetturn.ts). Wait is the goods’ ready time less the arrival, never negative; slack is the required date less the later of the two, time in hand and not a promise. Empty moves avoided are counted, not measured: the depot return and the empty release a reuse would skip. One match per shipment and per order, shortest wait first. A candidate for a person only: the shipping line has to approve reusing its container and whether the box is empty, clean and fit is not in the log, and nothing is recorded, booked, tendered or contacted. Practice figures in the sandbox are simulated.' },
  oversizeFlag: { name: 'Oversize flag (known size only)', definition: 'A waiting open road order whose largest known single package will not fit the standard truck the load builder would book — the 32 ft MXL inside size and payload for a domestic Indian order, the 13.6 m trailer otherwise (kernel/oversize.ts, kernel/loading.ts). Only a known package size can flag: the product master’s own size, or the sandbox’s sample sizes. A size guessed from the type of goods, or the standard pallet taken when nothing is on file, is never guessed into a flag; those SKUs are listed as not checked, so no flag beside an unchecked SKU does not show the order fits. Piece weight is checked only where the master carries a gross weight per package, never by sharing a line’s weight across an inferred package count. Where several known pieces break the envelope, the one furthest past it is named. A suggestion for a person only: it grants no permit and approves no route, the carrier and the relevant authorities have to confirm vehicle, route, permits and escort, and nothing is recorded, booked, tendered or contacted. Practice figures in the sandbox are simulated.' },
  creditExposure: { name: 'Client credit exposure (limit on record only)', definition: 'For each client (kernel/creditexposure.ts): what is owed on approved invoices (total less approved credit notes and receipts recorded, as in payables), the overdue part of it named apart, draft client invoices, and delivered priced work not yet billed, each part shown apart and added into the total only as its own named part. The total is checked only against a credit limit a person set in the client’s contract terms: the limit is never read from a contract by the reader, never derived from payment days or past invoices, and a client with no limit on record is listed as not checked, so no flag beside them does not show they are within any limit. Over is a total above the limit; near is four fifths or more of it used; headroom is the limit less the total. Advice only: nothing is held, blocked, booked, billed or contacted, and whether to take more work from a client over their limit is a person’s decision. Internal only: exposure, limits and headroom never reach a client view or the portal. Recorded amounts in rupees; practice figures in the sandbox are simulated.' },
  recallTrace: { name: 'Recall trace (recorded lot only)', definition: 'For one SKU and lot (kernel/recalltrace.ts): order and shipment lines recorded with exactly that SKU and lot, split by waiting, in transit, delivered and cancelled, with quantities, clients and destinations. A line for the same SKU whose lot was not recorded, or cannot be read as a lot id, is listed as cannot rule out — unknown, not cleared — and a lot is never inferred from the SKU, dates, supplier or neighbouring lines. Lines recorded with another lot are counted apart. A shipment whose lines come from its orders is counted through those orders, never twice. Read-only advice for a person: it records no recall, holds nothing, contacts no client or carrier and moves no money; what to hold, return or tell a client is a person’s decision. Practice figures in the sandbox are simulated.' },
  connectionWatch: { name: 'Connection watch (leg hand-overs)', definition: 'Every hand-over between two legs of a shipment still to come whose outbound leg leaves within 14 days (kernel/connectionwatch.ts): the hours between the inbound leg’s last milestone and the outbound leg’s first, tightest first. Each time is the actual where it has happened, else the latest estimate, else the plan, and the basis is named — an estimate is never shown as a fact. Slack is a subtraction of those recorded times, not a promise, and the planned slack stands beside it so delay eaten into the hand-over is plain. Negative slack is missed as planned; under 12 hours is called tight, a stated assumption and not a carrier’s minimum connect time, which is not in the log. A leg that has already left is not watched. Hand-overs where the legs meet at different places are counted apart and never judged, because the transfer between them is not recorded; unreadable times are counted apart the same way. Advice only for a person: nothing is rebooked, tendered, booked or contacted. Practice figures in the sandbox are simulated.' },
  packagingBalance: { name: 'Returnable packaging balance (recorded movements only)', definition: 'Pallets, crates, totes and drums recorded as sent out with goods and recorded as returned, by holder and kind (kernel/packaging.ts): what went out, what came back, and the balance still out, oldest outstanding first. A return is matched against the oldest packaging still out with that holder of that kind, so the age stated is the age of the oldest lot not yet returned. More returned than went out is counted apart as unmatched and never netted into a negative balance. A balance rests on recorded movements alone: it is never inferred from pieces counted, package sizes or shipment weights, and a holder with no movement recorded is not checked, not zero held. Unreadable movements are counted apart. Advice only for a person: nothing is charged, invoiced or contacted, and whether to chase a holder or charge for lost packaging is a person’s decision. Practice figures in the sandbox are simulated.' },
  cutOffWatch: { name: 'Cut-off watch (recorded cut-offs only)', definition: 'Ocean and air legs leaving within 14 days, against the document, VGM and gate cut-offs a person recorded for them (kernel/cutoffwatch.ts), soonest cut-off first. A cut-off exists only where a person recorded it: it is never assumed from the departure time, the mode, the place or a past leg, and a leg with no cut-off recorded is not checked, not safe. The latest record for a leg and kind stands. The departure time is the actual where it has happened, else the latest estimate, else the plan, labelled on every row; a leg that has already left is not watched. A cut-off behind us on a leg that has not left is passed as the records stand; whether the carrier will still accept the filing or the box is not in the log. Under 24 hours is called due soon, a stated assumption and not a carrier rule. Unreadable records are counted apart. Advice only for a person: nothing is filed, submitted, booked, rebooked or contacted. The same recorded cut-offs feed the cut-off starter app through the app feed, which shows recorded cut-offs only and never the planned time goods are received as one. Practice figures in the sandbox are simulated.' },
  onePlanSaving: { name: 'One plan against step by step (estimate)', definition: 'For the open orders ready in the next 14 days, two plans priced the same way (kernel/oneplan.ts). Step by step: orders grouped by the consolidation finder, or by the trip planner where that is cheaper, then the cheapest route that is on time by plan, the cheapest container or truck, and the best-ranked carrier with space, one leg after another. One plan: all of these chosen together by a solver. Each plan’s cost is its freight at the rates its loads would be offered at (a rate the team has agreed with a carrier where there is one, else a sample rate for a sample client; an order of a client the team added that nobody has a rate for is left out and named), the expected extra if a carrier turns a tender down (one less its acceptance rate, times what the cheapest other carrier would cost more), the cost of arriving late averaged over the futures drawn from the network twin (client terms and stock running out as entered, else the flat figure per client tier, an assumption), and penalties for minimum commitments not met. The saving is the first less the second. Unless allowed, the one plan may not expect more late orders than the step-by-step plan. A comparison of two plans, not a measurement; on 24 practice books of 48 orders it was 4.2% in the simulator (95% range 3.2% to 5.3%), and over a practice year of six companies, with orders arriving day by day, 1.3% (0.6% to 2.0%). How long finding another carrier took on past tenders is added to how late a load leaving soon may be; with too few on record, two days, an assumption. Internal.' },
  onePlanGap: { name: 'How far from the best possible', definition: 'The solver proves a cost that no plan can go below under the same prices, futures and rules, with at most one load for each route, start, set of carriers and kind of goods. The gap is the plan’s cost less that, as a share of the plan’s cost: 0% means proven the best. It is a limit, not an estimate: the plan may be closer to the best than the gap says. It says nothing about prices or futures that turn out otherwise.' },
  onePlanMoves: { name: 'Planned around a change', definition: 'When orders arrive, change or go after a plan was made, only the lanes they are on are planned again (kernel/planchange.ts). A load counts as changed when an order on it now has another route, start or set of carriers. An order already in the plan is moved only where that saves at least ₹3,000 for each order moved, by the plan’s own prices and futures: an assumption about what a change is worth explaining. A load whose start has passed leaves as soon as it can, and counts as changed. The orders on those lanes may be late more often than step by step only as far as the change itself makes them. Loads already approved are not open orders any more, so none is moved. How far the result is from the best possible is known again once everything is planned from nothing.' },
  onePlanWish: { name: 'Price of a change to the one plan', definition: 'What a change a person asks for would cost (kernel/planwhy.ts): the change goes into the plan’s model as a rule, the solver plans again, and the price is the new plan’s cost less the plan’s, by the same prices and futures. Orders nobody named may be no later together than before; how late the named ones become is shown and priced. Where the solver runs out of time the least it could cost is given beside it. When no plan can keep the change, the rules named are a smallest set that can’t all hold, found by solving again with the others switched off. Estimates from one plan against another, not measurements. Internal.' },
  hexHeat: { name: 'Hexagon heatmap (Lanes map)', definition: 'Things counted per H3 hexagon at resolution 3 (about 140 km across). Shipments now: tracked shipments not yet delivered, each placed where it is at the workspace clock, from its milestone times as on the globe (actual, else the carrier’s estimate, else the plan shifted by the carried delay), or where it starts when it has not. Open exceptions: open and acknowledged exceptions, each placed where its shipment is. Colours are five even steps from the emptiest cell shown to the fullest. A count, not a rate: a busy port is bright because more passes through it. Road legs are drawn as straight lines between their ends, so a shipment on a road leg is placed on that line, not on the road.' },
  roadTransitTime: { name: 'Road transit time (estimate)', definition: 'For a truck leg (kernel/roadtime.ts): driving is the km on each class of road on the routed route (motorway, trunk, primary, secondary, and km off the main roads, including the stretch from each place to the nearest junction) divided by a truck speed for that class, set by an admin or, until then, the stated defaults (50, 42, 32 and 25 km/h, and 25 km/h off the main roads: assumptions). A rest stop (30 minutes unless set) follows every 4 hours of driving unless set; a delivery stop counts as a break. With the night rest on, no driving between its hours (India time). A truck reaching a city during a no-entry window for its size (from its payload: light up to 3.5 t, medium up to 10 t, heavy above) waits at the edge until the window ends; the windows are entered by the team with a source and the day checked, not presented as current law. Driving, stops and rest, and waiting are shown apart. An estimate, not a measured time.' },
  rehearsal: { name: 'Tried in the twin (simulation)', definition: 'Before an agent proposes something that changes a move, a booking or a plan, the network twin runs that plan and doing nothing on the same draws (kernel/agents/rehearse.ts): 40 batches of 100 runs, each batch on a history redrawn from the log. In time is the share of runs that arrive by the load’s required date, or within the client’s allowance for a shipment already booked. The range holds 9 in 10 of the batches: it covers luck and thin history. It cannot cover a change in conditions the log has not seen, and the price is not weighed. It is better only when the whole range of the change in hours late is below zero and the average is at least 1 hour a shipment. For a load with no carrier, doing nothing means it does not move, so the whole range of arriving in time must be above 50%. Anything else is no clear gain, and the agent may not do it alone. A simulation, never a measurement.' },
  agentBookingOnTime: { name: 'On time, booked by the Carrier desk', definition: 'Of the legs the Carrier desk booked (kernel/bookingagent.ts) that have finished, the share whose last step came within the mode’s allowance of plan, by the same rule as every carrier’s legs (legOnTime), with its 95% range. Bookings made alone and those a person approved are counted apart. Cancelled bookings are left out. It books in the sandbox only, so every booking counted is simulated.' },
  agentNegotiationGain: { name: 'Price fall, negotiated by the Carrier desk', definition: 'Of the negotiations the Carrier desk settled (kernel/negotiation.ts), the median of how much lower the last price was than the carrier’s first bid, as a share of that bid, with the lowest and highest. A negotiation settles when the carrier’s best price is between the floor and the ceiling. Those that went to a person or were stopped are counted, not measured. A lower bid is not yet money saved: the bid still has to be awarded. Carriers are simulated, so every figure is.' },
  replanGain: { name: 'Re-planning gain (estimate)', definition: 'For an approved truck trip still being planned (no tender out, departure to come), the trips as approved are timed and priced again on the facts as they stand (orders cancelled left out; orders for the same site, client and day added since the approval each on a truck of their own), and the trip planner plans the same orders afresh, both on the same road km, road speeds, rests, no-entry hours, minutes a stop and sample truck rates as Orders → Trips. The gain is the approved plan less the new one: late stops (a stop is late when the truck reaches it after the earliest time its orders are needed), trucks, road km and cost (the truck rate per km to the last stop, at least its minimum; the empty run home not priced). A weather warning on a place makes driving to or from it slower by the share assumed for its kind and level (the delay assumed from a weather warning). A change is proposed only when the late stops fall by at least the admin-set number, or, with no more late stops and no higher cost, trucks, km or cost fall by at least theirs (1 late stop, 1 truck, 25 km and ₹2,000 until an admin sets them: assumptions). Estimates from one plan against another, not measurements, so no range; internal.' },
  shouldCost: { name: 'Should-cost a trip (estimate)', definition: 'What one loaded truck trip on a lane ought to cost, from its inputs (kernel/shouldcost.ts): fuel (road km ÷ the truck’s km per litre × the diesel price, the same weekly price the fuel clauses use, or a place’s own price), tolls entered for the lane and truck, the driver’s wage and allowance for the days on the road, maintenance and tyres a km, a share of that running cost for the empty return, and the transporter’s margin. Road km is straight-line distance × a road factor. Every input is a stated default an admin can change. With any input missing there is no total. The gap is the contracted rate or bid less the estimate, as a share of the estimate, with the largest part of the estimate named. An estimate: shown beside contracted rates, never added to them, and internal.' },
  kpiTree: { name: 'KPI tree', definition: 'The on-time rate, exceptions per shipment, cost per kg (internal) and emission intensity (an estimate) for the period, each broken down by mode and then by carrier or lane; the on-time rate also by journey stage (median hours over plan), and cost per kg also by approved spend per charge type. Every value is the catalogue’s own and every verdict comes from the same test against the period before. The client-safe version leaves out cost and charges.' },
  containerFreeTime: { name: 'Demurrage and detention', definition: 'Started 24-hour periods from discharge to gate-out and gate-out to empty return on import, or receipt to loading and empty release to receipt on export. Skip excluded port dates, then deduct free days and price each band per box. The clocks, forecasts and invoice checks use the same card version and calculation in freetime.ts.' },
  yardBacktest: { name: 'Yard twin against recorded days', definition: "For each of the last 30 days at a site with at least 3 trucks whose gate arrival, start on the door and release are all recorded: the yard twin runs that day's own appointment starts with the site's arrival spread, handling and yard, 30 runs. Measured waiting is the mean over those trucks of gate arrival to start on the door; measured detention is their time on site beyond the free time, summed in hours. The gap is the simulated middle less the measured figure, shown as the middle daily gap with the 10% to 90% range across days. A day agrees when the measured figure falls inside the simulated 10% to 90% range; the share of days that agree carries its 95% range. Under 5 such days there is not enough to judge. In sample once the site has 30 gate times, since the spread and handling come from the same records. Simulated and measured figures sit side by side and are never added together." },
  yardTwin: { name: 'Yard and gate twin', definition: "A simulation of one day of trucks at a site's gate, yard and doors, minute by minute. Doors, slot length, receiving hours and free time are the site's dock setup; yard spots, gate lanes, check-in minutes, yard movers and minutes per move are the site's own where entered, typical figures otherwise (two spots a door, one lane at 5 minutes, one mover at 6 minutes). A peak day books the busiest of the last 30 days plus a quarter (9 in 10 slots where nothing is recorded), spread evenly over the slots, one truck per door and slot; trucks beyond the slots are counted as not booked. Each truck arrives at its slot plus an offset, and stays on the door for a time, drawn from the site's gate times of the last 90 days where there are at least 30, typical figures otherwise. A truck checks in only when a door or a yard spot is free, so a full yard queues trucks at the gate. Waiting is gate arrival to start on the door; detention is time on site beyond the free time, summed in hours; door use is the share of door time in receiving hours spent handling. Each figure is the middle of 30 runs with the 10% to 90% range across them. Simulated, never measured, and never added to the measured waiting and detention." },
  peerRank: { name: 'Percentile among peers', definition: 'Where a lane, carrier or client stands among like-for-like peers on a measure: the share of the others it does better than (ties count half), from 0, the worst, to 100, the best. Lanes are compared with lanes of the same mode and trade (with the lanes of the same mode when fewer than 3 share the trade), carriers with carriers in the same mode, a carrier on a lane with the other carriers on that lane, clients with all clients. A group needs 3 or more. The range is the 10th to 90th of the percentiles found over 200 sets of values each peer could plausibly have had: for a rate drawn from its successes and failures, so 2 of 2 on time is not a certain 100%; for a median or ratio by drawing its shipments again with replacement.' },
  freightSpend: { name: 'Freight spend', definition: 'What was approved on carrier invoices (approved or exported), in INR at the app’s exchange rates. Each invoice’s approved amount is split over its lines in proportion to what they billed, so the parts add up to the approved amounts. Lines go by carrier, charge type, month of the invoice date, and lane and mode from the shipment the line matched. Internal.' },
  freightActual: { name: 'Freight actual', definition: 'Approved carrier invoices (approved or exported), as matched to the legs they bill, counted in the month the leg was delivered, in INR at the app\u2019s exchange rates. Measured. Never added to the accrued or forecast figures. Internal for a 4PL team.' },
  freightAccrued: { name: 'Freight accrued', definition: 'The contract cost (the rate card in force) of legs that have started, were delivered or are expected to be delivered in the month, and are not yet on an approved invoice. An estimate: the rate card\u2019s price, not a bill. Shown beside the actual, never added to it.' },
  freightForecast: { name: 'Freight forecast to year end', definition: 'The months left in the financial year (April to March) at the run rate of the last three complete months\u2019 contract cost of delivered legs, with a range from the 10th to the 90th percentile of the last six months\u2019 cost times the months left. An estimate, assuming the coming months move like the last six; no forecast with fewer than three months of history.' },
  budgetVariance: { name: 'Variance against budget', definition: 'For one month and scope: approved invoices on fully invoiced shipments less the budget. With budgeted shipments it splits into volume (actual less budget shipments, at the budget\u2019s average cost per shipment), mix (each lane\u2019s actual shipments at its budget cost per shipment, less the same shipments at the budget average) and rate (each lane\u2019s actual cost less its shipments at the budget cost per shipment), which add up to the total exactly. A lane with no budget is costed at the budget average. A month not yet invoiced has no variance; its accruals are shown beside it.' },
  planRevenue: { name: 'Revenue in the plan', definition: 'For a period, client and lane family of the plan in money (#716): the plan\u2019s units (outbound: the consensus demand less what the supply plan cannot meet after the chosen options; inbound: the site\u2019s required inbound shared by outbound share) \u00f7 units per shipment \u00d7 the client\u2019s average revenue per shipment over its priced delivered shipments in the last 180 days. An estimate, with the plan\u2019s range. Internal only.' },
  planCost: { name: 'Cost in the plan', definition: 'Freight (the same shipments \u00d7 the client\u2019s average contract cost per shipment), activity (\u00d7 its average cost-to-serve activity estimate per shipment), the estimated cost of each chosen supply gap option, and holding the adopted target stock (units \u00d7 unit value \u00d7 holding rate a year, for the period\u2019s share of the year). All estimates, so they are added together; never added to measured spend. Internal only.' },
  planMargin: { name: 'Margin in the plan', definition: 'Revenue in the plan less cost in the plan, every part an estimate. Its range follows the plan\u2019s units at the margin per shipment, less the chosen options\u2019 range. Revenue, cost and margin never appear in anything a client sees.' },
  planBudgetVariance: { name: 'Plan against freight budget', definition: 'For one month: freight in the plan less the freight budget (#496) \u2014 the book\u2019s line for the month, or failing that the sum of its client lines. With budget shipments it splits into volume (plan less budget shipments at the budget\u2019s average cost per shipment), mix (each client\u2019s plan shipments at its budget cost per shipment less the same at the budget average) and rate (each client\u2019s plan freight less its shipments at its budget cost per shipment), the arithmetic of the freight budget\u2019s variance, so the three add up to the total exactly. A client with no budget line is costed at the budget average. The plan is an estimate; last year\u2019s measured actual is shown beside it, never added.' },
  ownIndex: { name: 'Own market index', definition: 'Prices on our own lanes from three series kept apart and never added together: tender bids (each carrier\u2019s current bid on a lane tender, per unit), load tenders a carrier accepted (divided by the load\u2019s containers or trucks, or for air its chargeable weight) and invoices paid (the base freight line of approved carrier invoices, scaled as approved, divided by the leg\u2019s units or, for air, the shipment\u2019s weight; fuel and extras left out). Grouped by series, lane, unit (20ft container, 40ft container, kg, or a trip by truck type) and ISO week, in INR at the app\u2019s exchange rates. Each cell shows the median with its range (the median\u2019s range from 6 prices; below that the lowest to highest) and the count of prices and carriers. A cell with fewer than 3 prices or from fewer than 2 carriers is too few prices and is never used for a comparison. Compared with rate cards through the market benchmark, the newest usable week per lane and unit. Live prices only in the live workspace. Internal.' },
  spendLeakage: { name: 'Leakage', definition: 'The part of freight spend with no contract basis: approved lines for charges not on the rate card, and the amount above the contract on lines billed over it that a person accepted. It is part of spend, not added to it.' },
  categorySpend: { name: 'Spend by category', definition: 'Approved carrier spend (the freight spend definition) grouped into sourcing categories: base freight and fuel by mode, port and terminal charges, demurrage and detention, road extras, warehousing, tax passed through, and other or not matched. The categories add up to approved spend exactly. Internal.' },
  kraljicRisk: { name: 'Supply risk (Kraljic)', definition: 'A category’s supply risk from 0 to 1. Derived from the facts: half the weight on the largest carrier’s share of the category, three tenths on how few carriers serve it (five or more counts as plenty), two tenths on leakage (a third of the category leaking is the worst case). A person may override it with a reason; the override, author and reason stay on the record and the derived figure stays beside it. High spend is at or above the median category; high risk is 0.5 or more. The quadrant sets the strategy: strategic, leverage, bottleneck or routine.' },
  negotiatedSaving: { name: 'Negotiated saving', definition: 'For an awarded tender lane: the baseline rate less the awarded rate, times units per shipment, the awarded share of the monthly volume and twelve months, in INR. The baseline is the winning carrier’s previous rate card on the lane where one exists; where none does, it is the average of the bids received and the row says so. A rate agreement, not money yet saved.' },
  realisedSaving: { name: 'Realised saving', definition: 'From approved invoices: base-freight spend per shipment on an awarded lane before the award, less base-freight spend per shipment after it, times the shipments invoiced after the award. Shipment mix can move it, so it is read beside the negotiated saving, never instead of it. Recoveries (money asked back after overbilling) are a different figure and are never added to savings.' },
  marketIndex: { name: 'Market rate', definition: "A market figure with its source and the date it is for: road truckload per trip by truck type or per tonne, air per kg, ocean per 20ft or 40ft container, typed in or imported from a spreadsheet. Every dated figure is kept, per source and lane; the latest is current. A figure older than the admin's limit (30 days unless changed) is out of date: shown, marked, and not used for the flag. Nothing is fetched until a licensed feed exists. Internal: never shown to a client." },
  marketGap: { name: 'Gap to market', definition: "(contract rate − market figure) ÷ market figure, both in the figure's currency at finance's rates, like for like: the same lane, mode and basis, and the same box or truck type. A road card with one rate for any truck is compared with a figure for one truck type and says so. A figure per tonne set against a trip rate uses the trip rate over a full load of the truck, an estimate that states the load. In a tender the bid's rate is used; in freight audit the billed base freight against the figure on the invoice date times the units, noted only as context and never a dispute reason." },
  marketTrend: { name: 'Rate at today’s market (estimate)', definition: "A trend index (a number against a base period) applied to a contract rate: the rate × the index's latest figure ÷ its figure on or before the day the card started. An estimate that assumes the rate moves with the index; it is shown beside the contract, never added to it, and never used for the flag. No estimate when the index has no figure on or before the card started." },
  aboveMarket: { name: 'Above market', definition: "A carrier whose current contract rate (a card valid today) sits above the latest up-to-date market figure for the same lane and unit by more than the admin's margin (10% unless changed). Each source is checked on its own. A road card with one rate for any truck is set against a figure for one truck type, and the flag says so. Out-of-date figures, rates worked out per tonne and trend estimates are not used." },
  measureTarget: { name: 'Target on a measure', definition: "A value an admin sets for a measure, for the book or a client, lane or carrier: at least it where higher is better, at most it where lower is better. A client's on-time target is the one kept on the SLA budget or in the client's contract. Standing comes from the forecast over the next 4 weeks: likely when the whole 10% to 90% range of their average is on the right side, unlikely when all of it is on the wrong side, uncertain otherwise. When a target turns unlikely it is recorded as at risk once that week, for the alert channels." },
  measureForecast: { name: 'Forecast of a measure', definition: "The next 8 weeks of a measure, for the book or a client, lane or carrier. Each past week's value comes from the measure's own definition over the shipments delivered that week (a week with under 8 shipments has none, except for the shipment count). The forecast is the average of the last 6 weeks with a value. Its range comes from how wrong that same method was before at each horizon: the 10th to 90th percentile of past errors, or the 1-week errors widened by the square root of the horizon where there are too few. The range always reaches the forecast itself, even when every past error went the same way. Coverage is how often past actuals fell inside their range, which should be about 80%. Under 8 weeks with a value there is no forecast." },
  pyjobForecast: { name: 'Python volume forecast (simulated)', definition: 'Weekly shipments per lane and client for the next 8 weeks from the nightly Python jobs (#448), on simulated sandbox data only and marked simulated. Each model (the built-in fallbacks, or StatsForecast AutoETS/AutoARIMA where they ran) shows its point forecast with an 80% range and its backtest score: the mean absolute error, in shipments a week, over the last held-out weeks it was fitted without (lower is better). It is shown beside the built-in forecast and never replaces it until a gain is shown to be real (rule 9). An estimate; no run in the log means no figure is shown.' },
  pyjobProcessMining: { name: 'Process-mining report (simulated)', definition: 'From the same nightly Python run, on simulated sandbox data only: how closely each shipment followed its planned milestone order (mean fitness, 0 to 1, and how many followed it exactly), the commonest deviations (missing, out of order or unplanned milestones, by shipments affected), and where the waiting between milestones is longest (median and 90th percentile hours). The engine is named; where PM4Py ran, its discovered-model fitness and precision are shown too.' },
  dataQuality: { name: 'Data quality score', definition: "How far figures can be trusted, per carrier, message source and client, over the last 28 days. Five checks, each counted against the chances it had to go wrong: a step never reported though a later step was; an actual time recorded more than 6 hours after it happened; a step's actual time earlier than the step before it; an open shipment's step more than 48 hours past plan with no actual time and no estimate in the last 24 hours; and two different actual times for one step. Score = 100 × (1 − problems ÷ chances); under 80 is poor. Each check is a share with a 95% Wilson range. A set of shipments warns when more than 30% of them have a main carrier scoring under 80." },
  whatChanged: { name: 'What changed this week', definition: "Each measure that can be tested (on time, median delivery against plan, exceptions per shipment, cost per kg, emission intensity) for the whole book, each client, lane, carrier, mode, origin, destination and each carrier on each lane, comparing shipments delivered in the last 7 days with the 28 days before. A finding needs 8 shipments on each side, a real change by the same test as everywhere else, and must also pass a false discovery control (Benjamini-Hochberg at 10%), since hundreds of slices are tested at once. Ranked by shipments in the slice times the size of the change. A wider finding whose change disappears once a narrower finding's shipments are taken out is shown as explained by it." },
  labourNeed: { name: 'People needed per shift', definition: "For each shift of the next 14 days at a site: the day's work at each step (receive, put away, pick, pack, load), as the warehouse twin counts it, scaled each week by the volume forecast for lanes ending at the site (with the forecast's 10% to 90% range) and each day by that weekday's share of recent arrivals at the site (even with under 50 arrivals), split over the site's shifts by their hours, divided by the shift's minutes at 85% of the time on task and rounded up. Planned is the site's roster or the people entered for that day and shift. Short means planned is below the middle; sure to be short means below the low end. With no forecast for the site's lanes there is no range. An estimate." },
  demandForecast: { name: 'Statistical demand forecast', definition: 'Per SKU, customer and site, by week (Monday to Sunday, UTC) or calendar month, from imported sales rows (a row counts in the period of its date; order lines in the OS count only for a SKU, customer and site with no imported history, as the order\u2019s client, origin and required date). Four methods: the recent average (last 13 weeks or 3 months), seasonal naive (the same period a season before), exponential smoothing (level, trend damped or not and, given a season plus a quarter of one, an additive season; weights with the smallest one-step squared error over a fixed grid) and Croston with the Syntetos-Boylan correction for series with a quarter or more of periods without demand. The last 13 weeks or 6 months are held out, every method that can be fitted forecasts them, and the smallest mean absolute error wins, refitted on the whole series (the simpler method on a tie; under the holdout plus 8 periods the recent average, said so). The range is the 10th to 90th percentile of the chosen method\u2019s own errors at each horizon from every earlier point of the series (one-period errors widened by the square root of the horizon where under 5), so an 80% range, never below zero; the weights are fitted on the whole series, so it is a little narrow. Under 8 periods: no forecast. An estimate.' },
  demandConsensus: { name: 'Consensus demand plan', definition: 'For a planning cycle (the calendar month of the forecast\u2019s first period) and grain: the statistical forecast of the latest recorded run, with any override a person recorded (a new figure, a reason, the team it came from, and who) in its place; an override moves the range with it. Draft until someone finalises it; the final plan is recorded as it stood and is not changed afterwards. Feeds the labour plan (next week at a site against its average week over the last 8, ranges added series by series) and is shown beside the lane volume forecast. An estimate.' },
  evoGroupCustoms: { name: 'Clearance error by group', definition: 'Mean difference in hours, either way, between predicted and actual time from arrival to customs clearance, for the same held-out clearances with the live version and with the proposed one, by mode, lane and client tier. Ranges and verdicts work as for arrival error by group. Nothing is said about a group with fewer than 30 clearances.' },
  evoGroupArrival: { name: 'Arrival error by group', definition: 'Mean difference in hours, either way, between predicted and actual delivery, for the same held-out deliveries with the live version and with the proposed one, by mode, lane and client tier. A group gains or loses only when the 99% bootstrap range of the paired difference (1,000 resamples) does not include zero; 99% because many groups are looked at together. Nothing is said about a group with fewer than 30 deliveries.' },
  evoShadow: { name: 'Shadow run', definition: 'A version that passed the held-out test, and has not failed the final one, is asked once about each shipment under way, before its planned arrival, and so is the live version, at the same moment and with the same facts. Neither answer is used. The mean difference in hours, either way, is compared on the same deliveries. A shipment counts from a week after its planned arrival, not on delivery, so the early ones do not decide; a difference is called only from 30 deliveries, with 95% of those due delivered, when the 99% bootstrap range of the paired difference does not include zero. A new live version starts a new record, and a version is asked about 300 shipments at most. For a person to weigh: it does not replace the tests.' },
  evoLiveCheck: { name: 'Live check', definition: 'The live version against the one it replaced, replayed on deliveries since it went live. The first look is at 6 deliveries; it is rolled back if more than 2% worse. After that it is looked at again from 30 deliveries and every 20 more, on the latest 200 at most, and rolled back when it is more than 2% worse and that is 99.9% sure. In the sandbox a decline is shown and nothing is rolled back at these later looks.' },
  evoProgress: { name: 'Better or not', definition: 'Mean difference in hours, either way, between predicted and actual delivery, for the live arrival predictor and for the one the OS came with, on the same held-out deliveries. Real deliveries are used when 30 or more are held out, otherwise the simulated world. The gain is called only when the 99% bootstrap range of the paired difference does not include zero. Versions are ranked on these same deliveries, so the gain can be a little flattering; what a version delivered once live is in the line of descent.' },
  evoWarned: { name: 'Late shipments warned about', definition: 'Of the held-out deliveries that came later than their late threshold, the share the live warning rule warned about at least once before planned delivery, with its 95% range (Wilson). Beside it, how many of all its warnings were for shipments that did come late.' },
  evoWeakSpots: { name: 'Where it goes wrong', definition: 'For the live version on the learning share of past deliveries: arrival error in hours added up by mode, lane, carrier and stage of the journey, or, for warnings, late shipments missed plus false alarms. For customs it is the error in hours from arrival to clearance, by place of clearance, mode and lane, over past clearances. A group is listed only when the 99% range of its mean per delivery (normal approximation; 99% because many groups are looked at together) lies above the mean of all deliveries, and it has 30 deliveries or more; the biggest total comes first. Groups overlap (a lane has a mode and carriers), so shares do not add up to 100%.' },
  evoGroupWarning: { name: 'Warnings judged right by group', definition: 'Of held-out deliveries, the share the warning rule judged right: late and warned before planned delivery, or on time and not warned. The live version and the proposed one are compared on the same deliveries, by mode, lane and client tier, with the same 99% range and minimum of 30 deliveries as arrival error by group.' },
  demandWmape: { name: 'Forecast error (weighted MAPE)', definition: 'For each SKU, customer and site in each closed period, the plan finalised last before or at the start of that period against what sold: the sum of absolute differences over the sum sold. Lower is better; 0% is perfect. Shown for the final plan and for the statistical forecast alone. The range is a 95% bootstrap interval over the series-periods (2,000 resamples). None when nothing sold.' },
  demandBias: { name: 'Forecast bias', definition: 'Over the same series-periods as the weighted MAPE: the sum of (final plan − sold) over the sum sold. Above zero the plan was too high, below zero too low. The range is a 95% bootstrap interval over the series-periods.' },
  demandFva: { name: 'Forecast value added', definition: 'The statistical forecast\u2019s weighted MAPE less the final plan\u2019s, over the same series-periods: above zero, the overrides made the plan more accurate; below zero, they made it worse. By planner, only the periods that person overrode count. The range is a 95% bootstrap interval over the series-periods, paired so each period is compared with itself; a range that spans zero means the effect is not clear.' },
  supplyConstrained: { name: 'Constrained supply plan', definition: 'For each site and period of the consensus demand plan (SKUs added over customers): what must arrive (demand less stock carried over, less stock counted at the start, plus any target stock, rounded up to the smallest minimum order) and what can ship, first without limits (unconstrained), then within supplier capacity a week (less the days a disruption on the supplier map touches the supplier, to 14 days after it ends, and no more than a supplier proposed), inbound dock capacity estimated from the dock setup and outbound carrier space held on lanes from the site (both at an assumed number of units a truck). A period that starts before today plus the shortest lead time and its spread is assumed already on order and not limited by suppliers. Demand not met in its period is not carried as a backlog. Run at the middle, low and high end of the demand range. An estimate.' },
  planningDesk: { name: 'Planning desk options (estimate)', definition: 'What each choice would cost over the next 56 days for one item at one site whose demand, supply or stock has left its range (kernel/planningdesk.ts). Day by day: stock on hand from the last count (none counted: no buffer is assumed), what the agreed plan has ordered, within what the suppliers can supply, and demand at the new rate. A sale that finds no stock is lost, not carried over. Changing the plan lands after the quickest supplier’s lead time and its spread; moved or expedited stock lands within its stated days and covers what would otherwise be short. Estimated cost in all is extra spend, the margin lost on units short and the cost of holding stock, from the stock cost and supply plan assumptions. Ranges run over the low, middle and high rate of demand and the early, middle and late arrival. The rate is the total of the last closed weeks (at most four) over the plan for them, with an 80% range from the item’s own week-to-week scatter. Demand has left its range only when the last two weeks are both at least 15% off the plan the same way, the total is outside the plan’s 80% range, and the change is larger than the item’s scatter and the plan’s own past errors explain, at a bar set for about one false alarm in twenty months across everything watched. The cost of waiting is the cheapest choice started at the next monthly meeting less the cheapest started now. All estimates, internal.' },
  supplyGap: { name: 'Supply gap', definition: 'Units a site cannot receive or ship in a period because of one constraint (a supplier for one SKU, the inbound docks, or the outbound carrier space), from the constrained supply plan at the middle of the demand range, with the range from the plan at the low and high end. A gap only at the high end is listed with zero in the middle. Options to close it carry an estimated cost from stated assumptions, never added to measured figures.' },
  slotting: { name: 'Slotting', definition: "Where each item sits in a site's racks: every bay at two levels, the floor and an upper level for items up to 20 kg a unit (an item whose weight is not known stays on the floor), one item per location. Picks a day are the item's recent dispatch rate at 12 units a line. The proposal puts the busiest items nearest, and an item's most frequent partner (when the two share at least a fifth of its orders) in the next location. Walking per order is out to its furthest item and back, over the site's own orders of the last 90 days: an estimate. Where no slotting is recorded, items are assumed in item-code order from the nearest location." },
  warehouseTwin: { name: 'Warehouse twin', definition: "A simulation of one day at a site, minute by minute: trucks unloaded at docks into staging, pallets put away, order lines picked, orders packed and loaded onto outbound trucks by their cut-off. People work a step only while rostered on it; a truck being unloaded or loaded holds a dock; staging holds received pallets until put away and packed orders until loaded, and when full it stops unloading and packing. Handling times are the site's own where entered or adopted by an admin from its measured scan pace, typical figures otherwise, and vary by up to a fifth either way. The day's volume comes from the site's stock records (12 units an order line, 48 units an inbound pallet), or typical volumes where the records give under 200 lines a day. Each figure is the middle of 30 runs with the 10% to 90% range across them. The bottleneck is the step where work piles up most, in hours of that step's work. Simulated, never measured." },
  sitePace: { name: 'Site pace from scans', definition: "Minutes per unit at each warehouse step (receive and put away and load per pallet, pick per line, pack per order), measured from the site's WH_SCAN events: one scan stands for one unit done, and the figure is the median time between consecutive scans by the same person on the same step, with its 10% to 90% range and the number of gaps it rests on. Gaps over 30 minutes are breaks and are ignored; sample scans never count. Under 20 gaps at a step there is no measured pace to adopt and the pace in use (typical, unless the site's own was entered) stays. Measured and typical are shown beside each other, never added; the twin uses the measured median only after an admin adopts it into the site setup." },
  excOpened: { name: 'Exceptions opened', definition: 'Exceptions whose clock started inside the period, on any shipment in scope, delivered or not. The time to resolve is the median from opening to a person marking it resolved.' },
  invoicesMatched: { name: 'Matched first time', definition: 'Share of carrier invoices received whose lines come to their total and whose every line matched the contract and the events on arrival: within tolerance, under the contracted amount, or tax passed through. A line accepted by a person, a duplicate, a charge without evidence or any overbilled line means the invoice was not matched first time. The range is a 95% Wilson interval.' },
  overbilled: { name: 'Overbilling caught', definition: 'The amount by which carrier invoices received in the period exceeded the contracted amount, as found by freight audit. Recovered is the part carriers have since credited or corrected.' },
  followedPlan: { name: 'Followed the plan', definition: 'Delivered shipments on which every planned step was reported, in the planned order, with no further delay announced, no disruption recorded and no intervention made. Proof of delivery arriving after delivery does not count against it. For a carrier, the same test is applied to each leg it carried.' },
  delayAnnounced: { name: 'Further delay announced', definition: 'A revised time for a step that is later than the shipment was already running by more than the standard delay limit for the mode: 24 hours at sea and in a warehouse, 6 hours by air, 4 hours by road. Repeating a delay already known does not count again.' },
  stockAtRisk: { name: 'Stock at risk', definition: 'Order lines on shipments not yet delivered, set against the date the receiving site needs each one. Short: the shipment is predicted to arrive after the need-by date. At risk: it is predicted to arrive within the delay limit for its mode of that date (24 hours at sea and in a warehouse, 6 by air, 4 by road). Checked against the twin instead, short means it is more likely than not to arrive after the date, and at risk means a chance of one in five or more. Shipments with no order lines recorded are not counted, nor are shipments more than three days past planned delivery with no word from the carrier for three days: their delivery is listed as not confirmed.' },
  lineOtif: { name: 'Order lines on time and in full', definition: 'Order lines on shipments delivered in the period. On time: the shipment was delivered on or before the line\'s need-by date. In full: the quantity counted at the site was at least the quantity ordered. In full, and so on time and in full, is worked out only on lines whose receipt was recorded; a line with no count is never assumed complete.' },
  costOfLateness: { name: 'Cost of lateness', definition: 'What a late delivery costs on one shipment: the client\'s agreed late-delivery penalty (per late shipment and per day, up to a cap), plus a stock-out cost for each order line needed within 7 days of the planned delivery, plus a line-stoppage cost where lines are needed within 2 days. Each part names who set it. A shipment is charged once it lands past its mode\'s allowance: the per-shipment amount once, plus the daily amount for each day beyond. Where nothing is set, a flat ₹18,000 a day (₹45,000 for a premium client) is used and labelled as an assumption.' },
  monthEnd: { name: 'Month-end forecast', definition: 'Where the month is landing. Deliveries already made are measured. Each shipment still in flight gets one delivery delay drawn from the twin\'s forecast in each of 1,000 runs; those that land before the month ends are added, and counted on time if the delay is within the mode\'s grace. The range is the 10th to 90th percentile of the runs. Draws are independent between shipments, so the range is too narrow when one disruption hits many at once, and the twin is known to be pessimistic in the middle of its range. Exceptions still to come assume the last 28 days\' daily rate carries on. Cost is shown as measured so far and estimated for what is still due, never added together.' },
  planAccuracy: { name: 'How ops room plans turned out', definition: 'For each decided plan, once its shipments have delivered (or 21 days after the decision), the chance of a late delivery the plan gave each shipment, with its move if one was approved and carried out and without one otherwise, is added up over the delivered shipments and set against how many were late (past the mode\'s allowance). Across reviewed plans: late deliveries seen divided by late deliveries expected, with the 95% range of the late share. Above 1 means the plans over-promise. What would have happened without a move is not measured, so no saving is claimed.' },
  laneTotalCost: { name: 'Stock and transport cost per lane', definition: "A lane is where the stock comes from (the origin's country) to the site that holds it; each option is a main mode on it (air or ocean where a leg uses it, road otherwise). From delivered shipments in the window, measured: door-to-door transit (first leg's first step to the last delivery) as a mean, a standard deviation (sample, from 5 deliveries up) and the 10th to 90th percentile; the median contract cost of a shipment with every leg priced, and per unit carried; and demand, the units the lane carried a day across all modes, from the shipments whose order lines are known. Every option is costed at the same demand, as if all the lane's flow went that way. Estimated: transport a year is demand × 365 × cost per unit; safety stock is z × the square root of (mean transit × demand variability² + demand² × transit standard deviation²), z from the service level; stock in transit is demand × mean transit; holding either for a year costs units × the value of a unit × the yearly holding rate. The value of a unit, the holding rate, the service level and demand variability are assumptions entered per client or item (20% a year, 95% and no demand variability when none is entered). The total adds the estimated transport a year to the estimated holding, so it is an estimate on those assumptions; the measured contract cost of a shipment is shown apart." },
  networkChange: { name: 'What-if network change', definition: 'Each option is a leg (mode, from, to, and optionally one carrier). From its delivered legs in the window: median transit with the 10th and 90th percentile, the share late past the leg\'s delay allowance with its 95% range, mean days late among late legs, median contract cost of a leg from the rate cards, and the estimated CO2e of a typical shipment on the lane. Moving a share of the monthly volume mixes the two options in proportion. Contract cost is measured, lateness cost (late days × the stated cost of a day) and emissions are estimates, and the three are never added together. Legs before and after are assumed unchanged; an option with no history gives no figures.' },
  landedCost: { name: 'Landed cost', definition: 'For a shipment: the declared value read from its commercial invoice or bill of entry; the contract cost of its legs, split at the border into freight to the port of import and freight inside the country; insurance assumed at 1.125% of the goods when none is declared; and, for imports into India, basic customs duty on the assessable value (goods + freight to the port + insurance), a social welfare surcharge on that duty (10% unless the tariff line says otherwise or it does not apply) and IGST on the assessable value plus both, at rates from the duty table: the customs tariff the team imported, looked up at eight digits and then six, four and the chapter, with the level used and the tariff’s own date shown, and an exemption notification applied only when the shipment claims it; without an imported tariff, sample rates by HS chapter that are not used for live shipments. Specific duties, the agriculture cess, anti-dumping and safeguard duties are not included. With several HS codes and no split of the value the highest rate is used. Declared and contract figures are never added to the assumed and estimated ones.' },
  landedCompare: { name: 'Landed cost comparison', definition: 'Before an order, for two to five options of one item (supplier, origin, incoterm, lane): the supplier’s price × the quantity in rupees; freight on the lane’s legs from one source the buyer picks (contract: the lowest rate card in force on each leg, base rate × kg, 40 ft containers or trips, before surcharges; market: the newest market figure on each leg; should-cost: a truck trip’s estimate, road lanes only; or a freight quote entered), paid by the buyer only under EXW, FCA and FOB; insurance at 1.125% of the goods where the buyer insures (EXW, FCA, FOB, CFR); duties for an import into India by the landed cost formula on goods plus the international freight and insurance the buyer pays, none under DDP, a trade agreement’s lower basic duty only when the buyer says the goods qualify; landed cost is their sum. Transit is the median door-to-door time with the 10th and 90th percentiles from delivered shipments on the origin country, site and mode, else the lane book’s planned time. Holding in transit is landed cost × the yearly holding rate × mean transit days ÷ 365; the safety stock for the transit spread (z × daily use × the spread’s standard deviation) is charged to one order by the orders a year, and counted only when every option has it. Every part is a quote, an assumption or an estimate for a future order; nothing measured is added in.' },
  quotePrice: { name: 'Quoted price per shipment', definition: 'For each lane on a quote: the contract freight cost of a shipment (the lowest valid rate card on the lane times the units in a shipment, or a cost a person entered) divided by one minus the target margin. The expected lateness cost of a shipment, the late share of the lane\'s carriers over 180 days times the mean days late times the cost of a day late on the quote, is an estimate shown with its 95% range on its own line and offered, if chosen, as a separate surcharge; it is never added into the cost.' },
  quoteWinRate: { name: 'Quote win rate', definition: 'Quotes won divided by quotes won or lost, with its 95% range. Withdrawn quotes and quotes still out are not counted.' },
  volumeForecast: { name: 'Weekly volume forecast and space', definition: 'A lane\'s weekly volume is the legs departing in a week (Monday to Sunday, UTC) by the first step\'s actual time, else its estimate, else its plan. A coming week\'s forecast is the mean of the last 8 complete weeks with the 10th to 90th percentile of those weeks as its range, an estimate; legs already booked are measured and shown beside it, never added. The forecast is checked by making it for each past week and counting how often the week fell inside the range. Space held and minimums come from recorded allocations. A finished week short of a minimum incurs (minimum − used) × the penalty, measured; for a coming week the volume not yet booked is shared out, minimums first and dearest penalty first, and what the forecast cannot cover is the minimum at risk, an estimate.' },
  loadFill: { name: 'Fill of a container or truck', definition: 'From the packing plan: each order line becomes packages of its SKU\'s size (sample sizes for the demo SKUs; a standard 1.2 × 0.8 × 1.2 m pallet, two high, where no size is on file), stacked no higher than the package allows and the unit\'s inside height takes. Volume used is the packages\' outside volume over the inside volume, weight used is their weight over the payload, and floor used is the length from the front to the end of the last row over the inside length. Each runs from 0 to 100%. Shown for the load as a whole, with the lowest and highest unit as the range. Volume used reads lower than the planner\'s figure, which counts usable capacity and not the inside of the box, and a package that cannot be stacked leaves the space above it empty. An estimate: the plan is a floor plan of rows, not a measured load.' },
  loadBalance: { name: 'Axle loads and balance', definition: 'A truck\'s cargo weight is shared between its front and rear axles by moments about each axle, from the weight and centre of each column of packages; a semi-trailer\'s between the kingpin and its axle group. Each is set against a cargo allowance (the axle limit less the vehicle\'s own weight on that axle), sample figures per vehicle type, not a vehicle\'s certificate. A container is checked instead for the share of cargo weight in each half of its length, which should stay under 60%, and for its centre of gravity across the width, within 5% of the middle. Estimates from the packing plan.' },
  loadCostPerPiece: { name: 'Cost per package and per cbm', definition: 'For a group of orders that could travel together: the cost of moving them separately and as one load at the best-ranked quotes, each divided by the packages in the packing plan and by the orders\' volume in cbm. The cost is the finder\'s; when the group packs into more units than the finder priced, the together figure is too low and is flagged. No range: it rests on one quote per leg at the time it is worked out, and moves when the quotes do.' },
  boxCost: { name: 'Container option cost', definition: 'For orders going by sea, the cost of each container option from the contract rate cards on the lane\'s sea leg that are valid today, in rupees at finance\'s exchange rates. 20 ft, 40 ft and 40 ft high cube: the card\'s rate for that box times the boxes the packing plan needs, plus its per-container charges times the boxes, plus its per-shipment charges. LCL (a share of a consolidator\'s container): the card\'s rate per revenue tonne (W/M, the larger of cubic metres and tonnes, at least one) times the W/M, plus its per-shipment charges; per-container charges do not apply. Each option uses the cheapest card that quotes it, and an option no card quotes is not priced. Per package and per cbm divide that cost by the packages in the packing plan and the orders\' volume. No range: these are contract rates, not measurements, but the box count rests on the packing plan, which is an estimate.' },
  boxLeftover: { name: 'Cost of the space left over', definition: 'The part of an option\'s cost paid for room the goods do not use: the cost times one less the share used. For 20 ft, 40 ft and high cube boxes the share used is the larger of volume used and weight used from the packing plan, so a box full by weight has no usable room left even when it looks empty. For LCL it is the goods\' own revenue tonnes over the revenue tonnes charged, so it is above zero only when the one W/M minimum applies. An estimate, from the packing plan.' },
  securingForce: { name: 'Securing force needed', definition: 'For each container or truck in the packing plan, the force in kilonewtons that the goods would put on their securing in each direction, by the CTU Code (the IMO/ILO/UNECE code of practice for packing cargo transport units): the cargo mass times 9.81 times the Code\'s acceleration for that direction, less friction (the friction factor times the paired vertical acceleration times the mass times 9.81) and less what the walls hold (a container\'s front and doors 0.4 of its payload, each side 0.6; a truck\'s unrated walls nothing). The worst leg of the route governs each direction: road 0.8 g forward and 0.5 g back and sideways, sea legs taken as the unrestricted area at 0.4 g lengthwise with 0.2 g down and 0.8 g sideways. Friction is 0.3 where the floor material is not on file. Whatever is left is what straps, timber or dunnage bags must take; each line names the rule it comes from. No range: it is a requirement worked out from the Code, not a measurement, but the masses and positions come from the packing plan, an estimate, and the straps, bags and battens are sample ratings.' },
  designCost: { name: 'Yearly cost of a network layout', definition: 'For a layout of gateways and DCs and the route each flow takes: the fixed cost of keeping each open facility for a year (sample figures, stated) plus, for each flow, its shipments a year times its route\'s cost a shipment. A route\'s cost is the sum of its legs, each priced at the cheapest carrier in the sample rate catalogue for a typical shipment of the flow (its mean weight, at 250 kg a cbm where no volume is on file). Shipments a year are the window\'s count scaled to a year; the range uses the 10th and 90th percentile of its weeks. Both parts are estimates, so they may be added. Internal: it never appears in anything a client can see.' },
  designOnTime: { name: 'On time in a network layout', definition: 'For each flow, the chance its route\'s transit is within the flow\'s target, which is today\'s route\'s 90th percentile transit, so today\'s route is on time 90% of the time by definition. A route\'s transit adds its legs\' 10th, 50th and 90th percentiles and half a day for each handover: a leg with delivered history uses its own, a leg with none is planned from distance at the pace its mode shows and given its mode\'s spread. The chance is read off a straight line through the three percentiles. Shown weighted by shipments a year. An estimate; adding percentiles widens the range.' },
  designCo2: { name: 'Yearly CO2e of a network layout', definition: 'Each flow\'s shipments a year times its route\'s CO2e a shipment, from kernel/carbon.ts for a typical shipment at the cheapest carrier on each leg. An estimate. The carbon limit is today\'s layout\'s figure plus the stated allowance.' },
  teamOpen: { name: 'Open and expected per person and shift', definition: 'Open: exceptions not yet resolved or cleared that a person owns, that is, they are assigned to them; past the clock are those past their acknowledge or resolve time. Exceptions nobody owns sit in the team queue. Shifts run in India Standard Time: morning 6 am to 2 pm, afternoon 2 pm to 10 pm, night 10 pm to 6 am. A person belongs to the shift in which they acknowledged or resolved most in the last 28 days. Expected new a day is an estimate: the mean number of exceptions that opened in that shift on each of the last 28 days, with the 10th to 90th percentile of those days as its range, times the volume forecast for the coming week over the legs a week in the last 4 complete weeks. That assumes exceptions keep the same ratio to shipments. A person\'s expected share is the shift\'s figure split evenly among its people. In the sandbox the simulator\'s steps are credited to practice names, which are not people.' },
  teamResponse: { name: 'Time to acknowledge and resolve, by person and shift', definition: 'For exceptions that opened in the last 28 days: the hours from opening to being acknowledged, and from opening to being marked resolved, as medians with the 95% range of the median from the order statistics (no range under 6). By person: the person who acknowledged or resolved it. By shift: the shift in which the exception opened. People are listed by shift and name, never ranked, and the figures are for team leads; they are never shown to a client.' },
  teamStaffing: { name: 'People needed on a shift', definition: 'Expected new exceptions a day in the shift divided by the pace: the median number one person resolved in a shift they worked, over the last 28 days, or 12 when fewer than 6 such shifts are on record (an assumption, labelled). An estimate with the same range as the expected volume. The pace is what people did, not what they could do, so a shift that kept up with little work reads as needing fewer people than one that was stretched.' },
  teamRebalance: { name: 'Suggested rebalance', definition: 'For the shift now on: each exception in the team queue, most urgent first, goes to whoever on the shift has the fewest open; then, while one person has 3 or more open than another, the least urgent of theirs moves to the one with fewest. Only a suggestion: nothing is assigned until a team lead presses Assign.' },
  emissionsDataQuality: { name: 'Emissions data quality', definition: 'For the shipments in an emissions report, the tonne-km of each leg grouped by the kind of factor its estimate used: a carrier-specific figure (primary data), a GLEC default entered by the team (secondary data), or the indicative placeholder with a simulated carrier index. Each kind is shown as its share of all tonne-km. Warehouse legs have no tonne-km and are left out. A count of records, not a rate: no range is shown.' },
  legTransit: { name: 'Leg transit time', definition: "For one carrier's legs delivered in the period: days from each leg's first step (the actual time, or the planned time when none was recorded) to its last actual step. Shown per lane as the median with the 10th to 90th percentile, the spread a carrier is asked about in a review. Legs still moving are left out." },
  emissionsReport: { name: 'Client emissions report', definition: 'For one client, the shipments delivered in the period, on the structure of ISO 14083: each leg is tonne-km times a well-to-wheel intensity for its mode, plus a handling amount at each port, airport or warehouse. Shown by mode, by lane and by carrier, estimated tonnes (an indicative factor, and all hub handling) apart from measured ones (a carrier figure or a team-entered GLEC default) and never added, with the intensity in g CO2e per tonne-km over the whole chain. Estimates use the current matching carrier figure, then a team-entered GLEC default, then a placeholder mode factor with a simulated carrier index. The sensitivity range scales transport by an assumed spread relative to the mode factor (ocean 8 to 20 over 13, air 500 to 800 over 640, road 62 to 120 over 92). Handling is fixed.' },
  emissionsTarget: { name: 'Emissions target and trend', definition: 'A target cuts a client\'s intensity (g CO2e per tonne-km) by a share of a baseline by a date. The baseline is the client\'s shipments delivered in the 90 days before the target was set (at least 5), worked out then and kept. The path runs in a straight line from the baseline at the end of that period to the goal on the target date. Each month\'s intensity is the month\'s delivered shipments, with its range; a month is on the path when its central estimate is at or under where the path stands at the month\'s end. The factor range moves the month and the baseline together, so it does not decide the comparison. Intensity also moves with the mix of modes and lanes, so one month above or below the path is not by itself a real change.' },
  modalShift: { name: 'What moving to another mode would save', definition: 'For each lane the client used in the period, the other modes running between the same two regions in the network (a country, except that Europe and North America each count as one). Legs before and after are assumed unchanged. A typical shipment is the client\'s median weight on the lane; its CO2e on each option uses the same factors as the report, for the carrier that ran most of the client\'s shipments (or the first carrier on the alternative). Moving a share of the client\'s monthly shipments (the period\'s count scaled to 30 days) saves that many times the difference, with the range from the low end of one option against the high end of the other. Transit time and contract cost are the network-change tool\'s figures from delivered legs in the last 180 days. Emissions are estimated and cost is measured; they are never added together, and cost is internal.' },
  decisionCheck: CHECK_DEFINITION,
  pastWarned: { name: 'Late shipments warned of in time (own past)', definition: 'A company\'s own tracking file, replayed one look a day at 08:00 India time on what it knew by then. Late means over the allowance the app comes with (ocean 24 h, air 6 h, road 4 h) after the first planned delivery, or not delivered when the file ends past that. In time means a late warning was standing at the last moment that gives the chosen notice before planned delivery; one taken back before then is a miss. With its 95% range (Wilson).' },
  pastFalse: { name: 'False alarms (own past)', definition: 'Of all shipments the app would have warned of in that replay, the share that came on time, however little notice the warning gave and even if it was taken back. With its 95% range (Wilson).' },
  pastRight: { name: 'Judged right against a plain rule (own past)', definition: 'The share of shipments judged right: late and warned of in time, or on time and never warned of. The plain rule warns when a step is past its planned time with nothing reported. Both are judged on the same shipments, and one is called better only when the 99% bootstrap range of the paired difference leaves out zero, on 30 shipments or more.' },
  weatherDue: { name: 'Shipments due through a weather warning', definition: 'A count, not a forecast of delay. A warning covers the places named in it and any place inside its area. A shipment counts once when a leg still to run is on the warned stretch inside the warning\'s window: a road leg either end of which is covered, or whose straight line crosses the area, from its first step to its last; a sea or air leg only at a covered port or airport, over its steps there; a warehouse stay at a covered site. Times are the ones known now: actual, else the carrier\'s estimate, else planned plus the delay already known. A delivered shipment, or a stretch already passed, does not count. The lanes listed are those in the lane book with a touched leg. The warning itself is what was entered or imported, with its source and issue time; the OS does not forecast weather.' },
  weatherDelay: { name: 'Delay assumed from a weather warning', definition: `An assumption, not a measurement, used only when a warning is run through the twin as a scenario; it is never added to the radar's measured delay. Road legs: the hours driven inside the window take longer by a share of 0.6 to 1.4 times ${WEATHER_KINDS.map((k) => `${WEATHER_KIND_LABEL[k].toLowerCase()} ${WEATHER_LEVELS.map((l) => `${Math.round(WEATHER_ROAD_SHARE[k][l] * 100)}%`).join(' / ')}`).join('; ')} (yellow / orange / red). Ports: vessels arriving in the window are later by 0.75 to 1.25 times ${WEATHER_KINDS.filter((k) => WEATHER_PORT_H[k].red > 0).map((k) => `${WEATHER_KIND_LABEL[k].toLowerCase()} ${WEATHER_LEVELS.map((l) => `${WEATHER_PORT_H[k][l]} h`).join(' / ')}`).join('; ')} at the peak, and about one sailing in seven rolls a week at the heaviest. Airports: dense fog or a cyclone at orange or red offloads a little under half of departures by a day. Orange heavy rain on the roads and red heavy rain at a port are the monsoon stress preset's figures; the rest are round figures on the same scale. The range is the 10th to 90th percentile across the twin's futures; the warning is taken as right about where and when, and nothing is rerouted.` },
  feedQuiet: { name: 'Data feed gone quiet', definition: 'For one source of data (kernel/feedhealth.ts): no run with records for longer than its limit. Runs less than an hour apart count as one arrival, and at least 6 arrivals are needed. The usual gap is the median of its last 30 gaps; the limit is the larger of 1.5 times that and 1.25 times their 95th percentile, and never under 2 hours. A feed that sends on four or more days of the week, or has under two weeks of history, is timed only on the days it has sent on, India time. Public holidays are not known.' },
  feedRefused: { name: 'Data feed refusing more than usual', definition: 'For one source of data: the latest run refused at least 5 records, at a rate at least 10 points above that of up to 20 runs before it and above every one of them, with the two 95% Wilson ranges not meeting. At least 6 runs are needed. A feed\u2019s own rate of refused records is shown with its count and range.' },
  disruptionDelay: { name: 'Delay learned from past disruptions', definition: 'For one disruption kind at one lane or place in one calendar month (India time, by the leg\u2019s planned start): the typical delay completed legs added (the delay a leg added, above) where that kind was recorded on the leg, less the same figure for similar legs \u2014 same lane or place, same mode where one is named, same month \u2014 with no disruption recorded on them. Each side is a median with its range; the learned delay\u2019s range runs from the exposed range\u2019s low end less the unexposed range\u2019s high end to the other way round, so it is wider than either. It is shown only with at least 8 legs on each side (the same minimum change() needs) and called real only when change() says the exposed legs really added more; below that, or when it is not real, the fixed assumption stays and the screen says so, with the counts. Above the minimum the learned figure sits beside the assumption and changes nothing until an admin adopts it (DISRUPTION_DELAY_ADOPTED, with its counts and range kept in the event); a scenario then uses the adopted figure for that kind, place and month and says so, and retiring it returns to the assumption. A learned figure is an estimate from past legs, never added to a measured delay; the assumption it sits beside states its own basis. Weather warnings learn from legs with weather recorded on them, whatever the warning\u2019s kind and level, because the log does not record those on a leg; a port strike learns from port congestion recorded at that port, because no strike is recorded on a leg either. Both are said on the screen.' },
  shipmentImpact: { name: 'Inbound delay impact', definition: 'Simulated first stockout over 90 days and peak unit shortfall through the delayed arrival, capped at 90 days. Compare the central arrival estimates with only the selected shipment shifted. Use counted stock less reservations and the current daily rate of use. Candidate sites retain reservations and 30 days of cover. No transfer feasibility or financial loss is assumed.' },
  electricTruck: { name: 'Electric truck estimates', definition: 'Per directed road leg, use the should-cost road distance and diesel mileage. Depart full, stop at the furthest reachable charger, then top up to full or just enough to finish. Extra minutes are energy added divided by effective power × 60. Cost per km is vehicle cost divided by lifetime km plus running cost and energy per km at entered prices. CO2e saved per trip is distance × (diesel kg per litre divided by km per litre less grid kg per kWh × kWh per km). Rank reachable legs first, then by CO2e saved per trip. All figures are estimates.' },
  carbonPathway: { name: 'Pathway to the carbon target', definition: 'Starts from the client\'s shipments delivered in the last 90 days, worked out with the same factors as the emissions report; a month is that period divided by three, and volume, the mix of lanes and tonne-km are held at that level for every month ahead. Four levers apply in order, each on what the levers before it leave, so no tonne is counted twice: moving a share of each lane to the mode that saves the most between the same regions (the modal shift figure); fuller trucks on road lanes, where the same goods need fewer trucks and a fuller truck burns more per km, so half to all of the trucks saved are counted (fill today is the client\'s planned road loads, or 65% when there are none); electric trucks on reachable road legs within payload, applying the proportional cut in kg CO2e per km with grid intensity varied by 10% each way (only reductions count); and the carrier with the lowest emissions index that has delivered on the same lane (the index is simulated, so lanes with sourced factors are excluded from this switch). Each saving has a range from the factor spread and the lever\'s own range. From the month after now each chosen lever ramps in to full effect over its stated months (mode shift 3, fuller trucks 2, electric trucks 6, carriers 1), and the projected intensity is the starting point less the savings so far, over the same tonne-km. The pathway meets the target when its central estimate in the last month is at or under the goal. Electric charging time is a trip-weighted mean. Other transit changes are medians from delivered legs in the last 180 days, or not measured where the lever has no history.' },
  decarbonProgramme: { name: 'Decarbonisation programme', definition: 'A science-based target in the SBTi style: an absolute cut in tonnes CO2e from a base year to a target year, per client or for the whole team, along a straight (linear absolute contraction) pathway; the pace is the cut divided by the years, set against the stated 4.2% of base-year emissions a year cross-sector rate for 1.5 \u00b0C, which is an assumption here and not an SBTi validation. Measured and estimated are kept apart and never added: a leg is measured only when its factor is a carrier figure or a team-entered GLEC default, while the indicative placeholder with a simulated carrier index and all hub handling are estimated, so the base year, the pathway and progress each carry two series and each series is judged against its own pathway. Progress is the trailing twelve months of delivered shipments, annualised, against where the pathway stands now; calendar years are shown too, the running year part-year. The levers are the carbon pathway\u2019s four (mode shift, fuller trucks, electric trucks, lower-carbon carriers, in that order, each on what the earlier ones leave) plus alternative fuels covering half of what remains at a 65% well-to-wheel cut and network changes cutting 5% of what then remains, both at stated assumed costs per tonne. Each lever shows estimated tonnes saved a year with its range and its internal cost per tonne; sorted cheapest first with cumulative tonnes, that is the marginal abatement cost curve. A lever with no rate on a lane is unpriced and sorts last. Chosen levers are a plan recorded by a person; their estimated saving is set only against the estimated series\u2019 gap to the target year, never against measured tonnes. The saving is worked out at the last 90 days\u2019 pace, so it is applied to the estimated series as a share of that pace: a book with less than a year of deliveries is compared like for like. Each lever builds up in a straight line over its months; volume and lanes are held as they are. Cost is internal and never appears in anything a client can see. In the sandbox, with no recorded target, an example target drawn from the last twelve months of simulated deliveries is shown and labelled simulated.' },
  scenarioImpact: { name: 'Scenario impact (simulated)', definition: 'For a scenario described in the scenario room and confirmed by a person, run through the digital twin against the shipments in flight: extra late deliveries, extra days late and the extra cost of lateness at the assumed rates, each against the same shipments as things stand on the same random draws, with the 10th to 90th percentile across the futures. The recovery moves are the ops room\'s levers priced under the scenario for the hardest-hit shipments (up to 16), kept by its rule (the cost of lateness avoided covers the move, or a premium client\'s late chance falls by 20 points) and chosen exactly within the incident budget and the capacity limits. The size and window of the scenario are what was entered, not a forecast; extra freight is an estimate shown apart and never added to the cost of lateness.' },
  instructionsMissed: { name: 'Handling instructions missed', definition: 'For steps that happened in the period (pickup, receipt at origin, loading, customs, warehouse in or out, delivery) where a client handling instruction was in force before the step: the share where no one ticked the instruction as followed by 2 hours after the step happened, with its 95% Wilson range. A site instruction counts only where the step happened at that site. An instruction set after the step does not count against it.' },
  instructionsAndSaved: { name: 'Saved with instructions followed or missed', definition: 'Among the past cases shown in What worked last time: the share delivered on time where every handling instruction on the shipment was followed, and where at least one was missed, each with its Wilson range. Cases on shipments with no instruction in force are left out. A difference between the two is a pattern to look at, not proof that the missed instruction caused the delay.' },
  returnRate: { name: 'Return rate', definition: 'For shipments delivered in the period: by client and by lane (origin to destination), the share of shipments with at least one return that was not refused; by item, the share of the units delivered that came back. Each with its 95% Wilson range. Units are counted as if each came back on its own, so the item range is narrower than the shipment range for the same goods.' },
  returnSla: { name: 'Returns on time', definition: 'For returns disposed of in the period: the share with no step later than its target, with its Wilson range, and the median days from the request to disposal, with its range. The targets run from the step before: 2 days to authorise, 3 to pick up, the trip back at 450 km a day plus a day, 2 to inspect and 3 to dispose of. A refused return is left out.' },
  returnCost: { name: 'Return cost, estimated', definition: 'Internal and estimated. The trip back as a part load on a light truck at ₹28 per km by road, at least ₹4,500, plus handling at ₹150 a unit inspected and ₹60 a unit restocked, ₹900 repaired or ₹120 scrapped. Assumptions from the sample road rates, not invoices. Never added to the charge or to a measured cost.' },
  returnCharge: { name: 'Return charge', definition: "What the client agreed to pay for a return: its fee per return plus its fee per unit for each unit restocked, repaired or scrapped, at the return rate in force when the return was disposed of, on the quantities recorded. Charged only once a return is disposed of, and billed as a line on the client invoice a person approves." },
  costToServe: { name: 'Cost to serve', definition: 'For each delivered shipment priced on both sides: revenue from the client rates in force, less the contract cost of its legs, less demurrage and detention accrued on its containers, plus claims recovered from carriers. That is its contribution, measured. A group\'s margin is its contribution over its revenue, shown with the 25th to 75th percentile of its shipments\' own margins. Two estimates sit apart and are never added in: handling (exceptions × an assumed handling time × an assumed cost per hour) and late-delivery penalties (the client\'s agreed terms applied to days late; nothing where only the flat fallback is known). Credit notes are per client invoice and shown by client only. Internal.' },
  payablesCash: { name: 'Payables, receivables and cash by week', definition: 'A payable is an approved carrier invoice at its approved amount, due on the invoice date plus the carrier\'s payment terms (30 days unless set); disputed invoices are held in full and invoices in review are not payable. A receivable is an approved client invoice, its total less approved credit notes with their GST and less receipts recorded, due on the approval date plus the client\'s terms (45 days unless set). Ageing groups what is outstanding by days past due. Cash by week places the net of each open payable (its approved amount less TDS) in the week it is due (or the pay date of its approved run), and its TDS in the week of the 7th of the following month, when it is deposited and each receivable in the week it is due, with anything overdue in the first week. Freight with no approved invoice yet (every leg that has started, including those still on their way and bills in review) is an estimate with no due date, shown beside the weeks and never added to them.' },
  tds: { name: 'TDS on carrier payments', definition: "Tax deducted at source from a payment to a carrier under section 194C. The rate depends on the carrier's recorded details at the run's pay date: no deduction where a transporter declaration for that financial year and the PAN are held; otherwise the individual or HUF rate or the other rate where the PAN is held, and the higher rate where it is not (admin settings, 1%, 2% and 20% unless changed). It is worked on the approved amount less its GST share (TAX lines, in the proportion billed) and rounded to the rupee. A run fixes each invoice's TDS when drafted. Net is the approved amount less TDS. A carrier with no details recorded gets no deduction and is flagged. The quarterly summary adds approved runs by the quarter of their pay date (Q1 April to June)." },
  contractPenalty: { name: 'Late-delivery penalty under the contract', definition: "For each recorded delivery later than plan by more than the allowance in the client's contract: the contract's amount per late delivery once, plus its amount per day for the days beyond the allowance, up to its cap per shipment. Measured from recorded deliveries, in rupees. The order's required date plays no part. A penalty reaches the client only as a credit note a person approves; credited so far is the approved credit notes raised for that quarter's penalties." },
  contractRenewal: { name: 'Renewal reminder', definition: "The notice deadline is the contract's end date less its notice period. A reminder shows from 60 days before the deadline, then says when the deadline has passed and when the contract has ended." },
  stockOnHand: { name: 'Stock on hand', definition: 'Per item and site: the latest count, plus receipts and less dispatches recorded after it. Receipts are the quantities counted in on delivered shipments and receipts recorded on the stock screen. With no count on record the figure rests on movements alone and says so; a negative figure means the movements exceed the count and the item needs recounting. Lines delivered with no receipt recorded are listed apart and are not stock.' },
  daysOfCover: { name: 'Days of cover', definition: 'Stock on hand divided by daily use. Daily use is the dispatches over the last whole weeks on record, up to four, per day; the range comes from the slowest and fastest of those weeks. Under a week of history gives no rate. Cover with inbound is an estimate: the days until the item first runs out if dispatches continue at that rate and each inbound order line lands at the middle of its arrival range (the twin\'s futures where it has run, the predicted ETA otherwise), with a second figure for every line landing at the late end. Capped at 90 days. Under 14 days is low. Suggestions are weighed by cost (see Stock moves weighed by cost); an admin can choose the fixed rule instead: under 14 days of cover, move what a site in the same country holds beyond 30 days of its own use, and order the rest, to reach 30 days or to last until what is on its way lands. Both numbers are settings.' },
  transferCost: { name: 'Stock moves weighed by cost', definition: "For each item that may run short within the risk window (14 days unless an admin sets another): doing nothing, an expedited replenishment and a transfer from each site holding more than the target cover (30 days unless set) of its own use, in the same country unless an admin allows cross-border transfers. Each brings enough to last the window at the fastest recent weekly use, counting inbound at the middle of its range, less what is on order. Each is run through up to 27 scenarios: daily use at the slowest, average and fastest recent week; inbound at the early end, middle and late end of its range; the option landing at the 10th, 50th and 90th percentile of its transit (weights a quarter, a half, a quarter). A sale that finds the shelf empty is lost. Running short costs units short × the margin lost a unit plus days with an empty shelf × a penalty a day; both are assumptions entered per client or item, ₹800 a unit and nothing a day where none is entered. A transfer costs the median contract cost of a shipment between the two sites over 180 days (10th to 90th percentile) times the shipments its quantity needs at the median units carried, plus duty on the goods' value from the duty table when it crosses a border; with fewer than 3 priced deliveries, no HS code, no value of a unit or no duty rate it is not costed and never suggested. An expedited replenishment costs an assumed extra ₹150 a unit and lands in an assumed 2 to 5 days unless entered. The expected cost is the weighted mean across the scenarios and the range the lowest and highest. A move is suggested only when its expected cost is below doing nothing, and a person approves it; approving records the instruction only. Every cost is an estimate on these assumptions; the measured cost of one shipment on the route is shown apart and never added in. Internal." },
  siteCapacity: { name: 'Site capacity used', definition: 'Units held at a site against the units it can hold, as entered for the site. What is booked to arrive within 14 days and what would leave at the recent rate are shown beside it and never added to it; a site is marked tight when what it holds and what is booked to arrive do not fit together.' },
  dockWaiting: { name: 'Waiting at the dock', definition: 'For deliveries with a dock appointment: the time from arrival at the gate to the start on the dock, as recorded at the gate. Shown as the median with the range of the values ranked around the middle. On time for the slot means arriving no later than 30 minutes after the slot starts; the share is shown with a 95% Wilson range. Measured.' },
  dockDetention: { name: 'Detention at the site', definition: 'Time on site, from arrival at the gate to release, beyond the free time set for the site (2 hours unless changed), summed in hours over the deliveries that ran over. Hours only: what an hour costs is in the carrier\'s contract.' },
  dockFit: { name: 'Appointments that no longer fit', definition: 'A booked appointment will be missed when its shipment is now expected more than 30 minutes after the slot starts, by the shipment\'s predicted arrival. It is missed when the slot ended two hours ago with no arrival at the gate; a missed or cancelled appointment frees its slot.' },
  partnerDocs: { name: 'Partner documents and blocks', definition: 'Insurance, licences and certificates entered for a carrier or supplier, each with its expiry date. Within 30 days of expiry is a warning. A carrier with an expired document cannot be sent a tender or awarded a lane, for people and the autopilot alike, until the document is renewed or an admin lifts the block with a reason for at most 30 days. A document never entered blocks nothing and shows as missing on the onboarding checklist.' },
  supplierPerformance: { name: 'Supplier performance', definition: "A supplier is the place a client's orders ship from, until orders carry a supplier name. Over delivered shipments that carry order lines: handed over on time is the share whose first planned step happened within the mode's allowance for a step, of those with a recorded time; in full is the share of order lines where the quantity the site counted in was at least the quantity ordered, of the lines with a receipt recorded. Both are shown with a 95% Wilson range. Measured." },
  supplyAtRisk: { name: 'Order lines at risk from a supplier disruption', definition: "From each supplier a recorded disruption touches (the one named, or every supplier on the map in its country and region), down the supplier links to the client's tier 1 sites, keeping only the items each link lists (no items listed means all). At risk: order lines from that client and tier 1 site not yet handed over, on shipments not yet picked up and on open orders not yet on a shipment, whose planned hand-over is on or after the disruption starts and no more than 14 days after its last day (an assumption: the time a supplier takes to catch up). Cover from stock is the days of cover at the receiving site from Stock by site (on hand over recent daily use, with its range); under 14 days, or no rate on record, makes the shipment's exception high. A count of lines, not an estimate of loss." },
  supplyConcentration: { name: 'Items that depend on one supplier or one country', definition: "Over items on lines not yet handed over and on open orders: those shipped from one tier 1 site only for the client; those where one sub-tier supplier on the map stands behind every tier 1 site the item ships from; and those with more than one tier 1 site, all in one country. Only as complete as the supplier map people have entered." },
  customsLate: { name: 'If customs papers come late (estimate)', definition: 'Demurrage on an import container if its papers come 3 to 10 days after it arrives and it waits in the port until then: the days counted from the expected arrival, less the free days, at the daily charges in the terms for its leg, for all its containers. The 3 and 10 days are an assumption, not a forecast. Detention is not in it, because that starts only when the container leaves the port. Charges by the port or customs are not in it either. In the sandbox a leg without its own terms uses sample ones; in Live it then has no figure. Internal.' },
  billSurrender: { name: 'Bills of lading at arrival', definition: 'Ocean containers that have reached their discharge port, or are due there within 14 days, and have not left it. Each is not surrendered (a bill is recorded and somebody still holds it), without a recorded bill, surrendered, or on a sea waybill, which needs no surrender. Read from our own record of the bill (kernel/etrade.ts), not from the carrier; a container without a recorded bill is counted apart, because it is not known whether one is outstanding. The demurrage beside it is the container\'s own clock and may have other causes.' },
  tradeCompliance: { name: 'Trade compliance checks', definition: 'Screening compares the client, the carriers of the legs and the shipper and consignee read from documents with the denied-party list: a name matches when at least three quarters of its words, ignoring company suffixes, are the entry\'s words. A match is a possible match and holds the shipment until an admin clears it with a reason. The duty saving under a trade agreement is the duty at the normal rate less the duty at the agreement\'s basic rate on the same assessable value, an estimate, and counts only with a certificate of origin from that country. Road papers: an e-way bill present, unexpired and valid to the expected arrival on unfinished road legs inside India, and an e-invoice reference on an attached commercial invoice.' },
  tenderCost: { name: 'Estimated cost per shipment in a tender', definition: 'For each bid: the quoted rate times the units in a shipment, in rupees, plus an estimate of the lateness it will cost. The estimate is the carrier\'s share of late legs (past the mode\'s delay allowance) on the lane in the 180 days before the tender opened, or on all its legs in the mode when the lane has fewer than 8, times the mean days late of those late legs, times the cost of a day late set on the tender. A carrier with no delivered legs takes the average of the bidders in the mode. The range uses the 95% range of the late share. The suggested split fills each lane from the lowest estimated cost, within each bid\'s capacity and the tender\'s cap on one carrier.' },
  unitCost: { name: 'Unit cost by mode', definition: 'Contract cost of delivered legs divided by the natural unit of the mode: TEU for ocean, chargeable kg for air, km for road, pallet for warehousing.' },
  transit: { name: 'Transit time', definition: 'For a delivered shipment: delivery minus its first recorded step, the earliest actual time reported on its first leg, in hours. A shipment with no actual time on its first leg has no transit time and is left out.' },
  factors: { name: 'What explains a measure', definition: "For the delivered shipments in the period, one outcome per shipment (on time or not, transit time in hours, or contract cost in rupees) is fitted by least squares on eight factors at once: main carrier, lane, the port or airport the main sea or air leg leaves from and arrives at (no port for road), weekday of the planned first pick-up (India time), mode, order size by weight (under 1 t, 1 to 5 t, 5 to 15 t, 15 t and over) and booking lead time (booking to planned pick-up: under 2 days, 2 to 7, 7 to 14, 14 days or more). Each value's effect is against the factor's most common value, holding the other factors fixed, with a 95% range from robust (HC1) standard errors. Values with fewer than 8 shipments are pooled as other; a factor left with one value is left out and listed. Where a value always comes with a value of a factor fitted before it (every carrier has one mode, for instance), the two cannot be told apart and no effect is given. A factor's share is the part of the variation between shipments that the fit loses when that factor is taken out. An estimate from a linear model: it shows association holding the other factors fixed, not proof of cause, and factors not in the model (the weather, a shipment's goods) are not accounted for." },
  warehouseBill: { name: 'Warehouse monthly bill', definition: "For one warehouse customer, the most recent completed month to its cut-off day (kernel/wms.ts wmsMonthlyBill): storage is pallet-days by item — each day, the pallets stored or picked and waiting at the end of the day, storage stopping on dispatch — at the per-item rate where the customer has one, else its base pallet-day rate; handling is pallets received and pallets dispatched in the month at its handling rate; and where the two come to less than its minimum monthly charge, a top-up line makes the bill up to the minimum. Before GST. A person approves the bill, and it becomes one client invoice line, SAC 996729 storage and warehousing, in client billing, where GST is worked out as on any client invoice; the invoice stays a draft a person approves and is never sent. What the customer is charged only: no cost or margin is in it. In the sandbox the customers, stock and rates are practice data and the bill says so." },
  dutyFinancing: { name: 'Duty financing practice offer (simulated)', definition: 'For a simulated import whose duty is assessed (kernel/dutyfin.ts), the practice offer of a simulated lender: the amount is the duty assessed, the term is 30 days, and the fee is the amount at an illustrative 14.5% a year for the term plus ₹500, rounded to the rupee. No practice offer under ₹25,000 or over ₹50,00,000 of duty. Simulated and illustrative only, in the sandbox: not an offer of credit, and a person requesting it sends, borrows and pays nothing. The admin limit for acting alone starts at zero, so nothing is requested without a person. What the client may see is its duty and these terms only: no margin, cost or revenue.' },
  gstSplit: { name: 'GST on a client invoice', definition: "Worked out once, when the invoice is drafted, and kept with it (kernel/gst.ts gstSplit). Each line has a SAC code: 9965 goods transport for a shipment with a leg that moves, 9967 supporting services for warehousing alone and for return charges, and 996729 storage and warehousing for a warehouse customer’s approved monthly bill. Lines are grouped by SAC, and each group is taxed at the rate an admin set for that SAC (18% for 9965, 9967, 9968 and 996729 until set; defaults, not tax advice). Place of supply is the client's state: from its GSTIN's first two digits, else the state on its record. When it is the team's state, half the rate is CGST and half SGST (UTGST in a union territory without a legislature), each rounded to the paisa on its own; otherwise the full rate is IGST. A client marked reverse charge with a valid GSTIN pays the tax on road freight itself: lines for shipments that move only by road collect nothing, and the tax the client owes at the reverse-charge rate (5% until set) is stated beside them, never added to the total. The total is the subtotal plus the tax collected. A credit note takes its invoice's split, spread over the invoice's SAC lines by taxable value. Invoices drafted before the split, or when the team's or the client's state is not known, carry one flat GST line at the rate entered, and nothing is guessed about the heads. GST is passed through: it is not revenue." },
  taxByCountry: { name: 'VAT or sales tax on a client invoice', definition: "For a client billed by an entity outside India (kernel/taxmarkets.ts marketTax), worked out once when the invoice is drafted and kept with it, in place of the GST split. The entity is the one an admin assigned to the client, else the entity in the client's country; with neither, the home entity bills under GST as before. VAT (an entity in the EU or the UK): a client in another country with a VAT number gets reverse charge, no VAT, and the invoice carries the reverse-charge wording (EU: Article 196 of Directive 2006/112/EC; UK: the customer accounts for the VAT, outside the scope of UK VAT); from the EU to a business outside it, outside the scope (Article 44). Otherwise each line is taxed at the entity country's rate on record, except a transport line for a shipment that starts and ends in different countries, which is zero-rated. US sales tax: each line is not taxed, with the reason, unless an admin set the client's state to tax freight; then that state's rate. Rates are admin-set with their source and the date checked; the sandbox may fall back to sample rates, labelled as samples; a missing rate leaves the line at no tax and the invoice cannot be approved. Credit notes take their invoice's tax pro rata. Amounts in rupees. Carriers paid by such an entity have no withholding." },
  accountingExport: { name: 'Accounting export', definition: "Vouchers from approved documents dated in the chosen period, in rupees (kernel/acctexport.ts). A sales voucher per approved client invoice, dated when approved: the client debited the total; income per SAC line and output CGST and SGST (or UTGST), IGST, or one unsplit GST line for an invoice drafted before the split, credited, as gstSplit gives them; nothing for reverse-charge lines, whose tax the client pays. A credit note reverses its share the same way. A purchase voucher per approved carrier invoice, dated on the invoice, at the approved amount: the billed GST scaled to the approved amount and split by the carrier's state against the team's (unsplit when either is unknown), the rest as freight; a reverse-charge carrier adds input tax against the liability at the reverse-charge rate. A payment voucher per carrier in each approved run, dated on the pay date: the carrier debited the gross, the bank credited the net and TDS the deduction where the run fixed one. Debits equal credits in every voucher; paise from rounding go to the round-off ledger. The bank file pays each carrier in an approved run the net of TDS, NEFT below ₹2,00,000 and RTGS from it. Simulated data is marked in every file. The same vouchers can be written in a QuickBooks Online journal entry layout, a Xero manual journal layout or a generic SAP journal layout (#559), each editable; party lines go to the receivable or payable account with the party's name, and a file is offered only when its debits equal its credits. Invoices billed by an entity outside India book VAT or sales tax to their own ledgers; with entities outside India the export is per entity's books." },
  gstPosition: { name: 'GST on approved invoices', definition: "Output tax: for each approved client invoice its GST by head (CGST, SGST or UTGST, IGST) from its split, less the same heads of its approved credit notes. Input tax: for each approved or exported carrier invoice, its billed tax by head as defined under input tax. Draft and void documents are left out. Tax on invoices drafted before the split, or where a state is not known, is shown unsplit. Reverse charge is owed, not collected or billed, and shown apart: what clients pay themselves on road freight, and what the team owes on carriers that bill no GST. Nothing is filed from here. Internal." },
  inputTax: { name: 'Input tax on carrier invoices', definition: "For each approved carrier invoice, as billed: the lines charged as tax are the input tax and the other lines its taxable value, in INR at the app's exchange rates. The tax is split by the carrier's state (from its GSTIN, else its record) against the team's: the same state gives CGST and SGST in halves, another state IGST. A carrier marked reverse charge bills no GST; the team owes tax on its freight at the reverse-charge rate, shown apart from billed tax and never added to it. Where either state is not known the billed tax is shown unsplit. Internal." },
  briefing: { name: 'Daily briefing', definition: 'Counts for one person, from the event log and the state every screen already shows. The period runs from the person\'s last reading of the briefing, when that was between 2 hours and 3 days ago, else the last 16 hours. What changed: exceptions whose clock started in the period (cleared ones left out), of them high or critical; exceptions resolved in the period; shipments delivered in the period, of them late by the on-time rule of the measures (after the plan by more than the mode\'s or contract\'s allowance); shipments booked in the period; shipments given a new arrival estimate in the period. Waiting on a decision today, by role. Operations: open exceptions that are the person\'s or nobody\'s and past their acknowledge or resolve clock, or due within 24 hours; ops room plans not decided and under 3 days old; intake items pending; tenders sent and not answered; handovers to the person not yet read. Account manager: client delay updates due (a shipment past the notice threshold for its mode and not yet updated or skipped at that level); shipments not delivered and running later than their allowance, with the number of clients; claims open, with notice given or filed; client invoices in draft. Admin: client invoices and credit notes in draft; carrier invoices in review or disputed; lane tenders open; ops room plans waiting; exceptions past their clock. Done by the OS on its own: events in the period written by the system, not by a person or the simulator, by kind (radar warnings, loads booked and tenders sent on autopilot, reviews of decided plans, other steps), plus ops room plans applied automatically within their limits. Counts, so no range is shown.' },
};

// ---------- dimensions ----------
export interface Dimension {
  id: string;
  name: string;
  key: (r: Row) => string;
  label: (key: string) => string;
  /** time dimensions sort by key, the rest by the measure being looked at */
  ordered?: boolean;
}
const place = (id: string) => LOC[id]?.name ?? id;
const weekStart = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
};
const dayFmt = (t: number) => dateFormat('en-GB', { day: '2-digit', month: 'short' }).format(t);
export const DIMENSIONS: Dimension[] = [
  { id: 'client', name: 'Client', key: (r) => r.s.plan.clientId, label: (k) => CLIENT[k]?.short ?? k },
  { id: 'lane', name: 'Lane', key: (r) => `${r.s.plan.origin}>${r.s.plan.destination}`, label: (k) => k.split('>').map(place).join(' → ') },
  { id: 'trade', name: 'Trade (countries)', key: (r) => `${LOC[r.s.plan.origin]?.country ?? '?'}>${LOC[r.s.plan.destination]?.country ?? '?'}`, label: (k) => k.replace('>', ' → ') },
  { id: 'carrier', name: 'Main carrier', key: (r) => r.carrier, label: (k) => PARTY[k]?.name ?? (k || 'Not set') },
  { id: 'mode', name: 'Mode', key: (r) => r.mode, label: (k) => MODE_LABEL[k as Mode] ?? k },
  { id: 'origin', name: 'Origin', key: (r) => r.s.plan.origin, label: place },
  { id: 'destination', name: 'Destination', key: (r) => r.s.plan.destination, label: place },
  { id: 'week', name: 'Week delivered', key: (r) => String(weekStart(r.deliveredAt)), label: (k) => `Week of ${dayFmt(Number(k))}`, ordered: true },
  {
    id: 'month',
    name: 'Month delivered',
    key: (r) => {
      const d = new Date(r.deliveredAt);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    },
    label: (k) => dateFormat('en-GB', { month: 'short', year: 'numeric' }).format(new Date(`${k}-01T00:00:00`)),
    ordered: true,
  },
];
export const DIMENSION: Record<string, Dimension> = Object.fromEntries(DIMENSIONS.map((d) => [d.id, d]));

// ---------- grouping ----------
export interface Group {
  key: string;
  label: string;
  rows: Row[];
  cells: Record<string, Cell>;
}
export function pivot(rows: Row[], dim: Dimension, measures: Measure[]): { groups: Group[]; total: Group } {
  const by = new Map<string, Row[]>();
  for (const r of rows) {
    const k = dim.key(r);
    let a = by.get(k);
    if (!a) by.set(k, (a = []));
    a.push(r);
  }
  const mk = (key: string, label: string, rs: Row[]): Group => ({ key, label, rows: rs, cells: Object.fromEntries(measures.map((m) => [m.id, m.calc(rs)])) });
  return { groups: [...by.entries()].map(([k, rs]) => mk(k, dim.label(k), rs)), total: mk('', 'All', rows) };
}

// ---------- real change or noise ----------
export type Verdict =
  | 'better' // a clear change in the good direction
  | 'worse'
  | 'changed' // clear, but neither direction is good or bad
  | 'unclear' // the difference is within what chance alone produces
  | 'few' // too few shipments on one side to say anything
  | 'untested'; // a total or a ratio: it moves with volume and mix, so no test is applied
export interface Change {
  delta: number | null; // now minus before, in the measure's own unit
  verdict: Verdict;
  p?: number;
}
export const MIN_N = 8;
const phi = (z: number) => {
  // standard normal upper tail, Abramowitz and Stegun 26.2.17
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? p : 1 - p;
};
/** Two-sided p for a difference between two shares. */
function pRates(k1: number, n1: number, k2: number, n2: number) {
  const p = (k1 + k2) / (n1 + n2);
  const se = Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2));
  if (!se) return 1;
  return 2 * phi(Math.abs(k1 / n1 - k2 / n2) / se);
}
/** Two-sided p that two samples come from the same distribution (Mann-Whitney, normal approximation with ties). */
function pRanks(a: number[], b: number[]) {
  const all = [...a.map((v) => ({ v, g: 0 })), ...b.map((v) => ({ v, g: 1 }))].sort((x, y) => x.v - y.v);
  const n = all.length;
  let ra = 0,
    tie = 0;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j < n && all[j].v === all[i].v) j++;
    const rank = (i + j + 1) / 2;
    const t = j - i;
    tie += t * t * t - t;
    for (let k = i; k < j; k++) if (all[k].g === 0) ra += rank;
    i = j;
  }
  const n1 = a.length,
    n2 = b.length;
  const u = ra - (n1 * (n1 + 1)) / 2;
  const mu = (n1 * n2) / 2;
  const sd = Math.sqrt(((n1 * n2) / 12) * (n + 1 - tie / (n * (n - 1))));
  if (!sd) return 1;
  return 2 * phi(Math.abs(u - mu) / sd);
}
/** How a measure moved between two sets of shipments, and whether the movement is more than chance. */
export function change(m: Measure, now: Row[], before: Row[]): Change {
  const a = m.calc(now),
    b = m.calc(before);
  const delta = a.value != null && b.value != null ? a.value - b.value : null;
  if (delta == null) return { delta, verdict: 'few' };
  if (m.kind === 'count' || m.kind === 'sum' || (m.kind === 'ratio' && !m.testOn)) return { delta, verdict: 'untested' };
  if (a.n < MIN_N || b.n < MIN_N) return { delta, verdict: 'few' };
  let p: number;
  if (m.kind === 'rate') p = pRates(now.filter((r) => r.onTime).length, a.n, before.filter((r) => r.onTime).length, b.n);
  else if (m.testOn) {
    // a ratio with a per-shipment value: compare those values between the two sets
    const xa = now.map(m.testOn).filter((v): v is number => v != null),
      xb = before.map(m.testOn).filter((v): v is number => v != null);
    if (xa.length < MIN_N || xb.length < MIN_N) return { delta, verdict: 'few' };
    // nearly all the same value (most shipments with no exception, say): the rank test's approximation does not
    // hold, so too few shipments differ to say anything
    const all = [...xa, ...xb];
    const counts = new Map<number, number>();
    for (const v of all) counts.set(v, (counts.get(v) ?? 0) + 1);
    if (all.length - Math.max(...counts.values()) < MIN_N) return { delta, verdict: 'few' };
    p = pRanks(xa, xb);
  } else p = pRanks(now.map((r) => r.delayH), before.map((r) => r.delayH));
  if (p >= 0.05 || delta === 0) return { delta, verdict: 'unclear', p };
  if (!m.better) return { delta, verdict: 'changed', p };
  return { delta, verdict: (delta > 0) === (m.better === 'high') ? 'better' : 'worse', p };
}
export const VERDICT_TEXT: Record<Verdict, string> = {
  better: 'a real improvement',
  worse: 'a real decline',
  changed: 'a real change',
  unclear: 'no clear change',
  few: 'too few shipments to say',
  untested: 'moves with volume and mix',
};

/** An effectiveness check compares the share of observed shipments affected before and after an action.
 * The person supplies counts and evidence; these are not inferred from incomplete exception history. */
export function capaEffectiveness(before: { total: number; affected: number }, after: { total: number; affected: number }) {
  const valid = (x: { total: number; affected: number }) => Number.isInteger(x.total) && x.total > 0 && x.total <= 100000 && Number.isInteger(x.affected) && x.affected >= 0 && x.affected <= x.total;
  if (!valid(before) || !valid(after)) return null;
  // change() tests the boolean onTime field for a rate. Here it represents an affected observation,
  // not an on-time shipment; no other Row field is read by this measure or by change().
  const rows = (x: { total: number; affected: number }) => Array.from({ length: x.total }, (_, i) => ({ onTime: i < x.affected } as Row));
  const m: Measure = {
    id: 'capa-affected', name: 'Affected shipments', short: 'Affected', unit: '%', kind: 'rate', better: 'low',
    definition: 'Shipments affected divided by shipments observed in the same scope.',
    calc: (rs) => { const n = rs.length, k = rs.filter((r) => r.onTime).length; const [lo, hi] = wilson(k, n); return { value: n ? k / n : null, n, lo, hi }; },
    format: (v) => `${Math.round(v * 100)}%`,
  };
  const a = rows(after), b = rows(before);
  return { before: m.calc(b), after: m.calc(a), change: change(m, a, b) };
}
/** The period of the same length immediately before the one being looked at. */
export const previous = (f: Filter): Filter => ({ ...f, from: f.from - (f.to - f.from), to: f.from });
export const DAY = D;

// ---------- recoveries from carriers (#566) ----------
/** A 95% bootstrap range for sum(num)/den over items, seeded so the same data gives the same range. */
function bootRatio(nums: number[], dens: number[] | number, seed: number, b = 2000): [number, number] | null {
  const n = nums.length;
  if (n < 2) return null;
  let a = seed >>> 0 || 1;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out: number[] = [];
  for (let i = 0; i < b; i++) {
    let x = 0,
      y = 0;
    for (let j = 0; j < n; j++) {
      const k = Math.floor(rand() * n);
      x += nums[k];
      y += typeof dens === 'number' ? 0 : dens[k];
    }
    const d = typeof dens === 'number' ? dens : y;
    if (d > 0) out.push(x / d);
  }
  if (!out.length) return null;
  out.sort((p, q) => p - q);
  return [out[Math.floor(out.length * 0.025)], out[Math.min(out.length - 1, Math.floor(out.length * 0.975))]];
}
// ---------- demand plan accuracy (#712) ----------
/** One series in one closed period: what was sold, the statistical forecast and the final consensus figure. */
export interface DemandPair {
  key: string;
  sku: string;
  period: string;
  /** who overrode the figure, when someone did */
  planner?: string;
  actual: number;
  stat: number;
  final: number;
}
export interface DemandRatio {
  value: number | null;
  lo: number | null;
  hi: number | null;
}
export interface DemandAccuracy {
  /** series-periods counted, and units actually sold over them */
  n: number;
  actual: number;
  /** weighted MAPE of the final plan: sum of |actual − final| over sum of actual */
  wmape: DemandRatio;
  /** the same for the statistical forecast alone */
  statWmape: DemandRatio;
  /** bias of the final plan: sum of (final − actual) over sum of actual; above zero is over-forecast */
  bias: DemandRatio;
  /** forecast value added: statistical weighted MAPE less the final's; above zero means the changes helped */
  fva: DemandRatio;
}
/** Demand plan accuracy (definitions `demandWmape`, `demandBias`, `demandFva`): 95% bootstrap ranges over the series-periods. */
export function demandAccuracy(pairs: readonly DemandPair[]): DemandAccuracy {
  const a = pairs.map((p) => p.actual);
  const sumA = a.reduce((x, y) => x + y, 0);
  const seed = 712 + pairs.length;
  const ratio = (nums: number[]): DemandRatio => {
    if (sumA <= 0) return { value: null, lo: null, hi: null };
    const r = bootRatio(nums, a, seed);
    return { value: nums.reduce((x, y) => x + y, 0) / sumA, lo: r?.[0] ?? null, hi: r?.[1] ?? null };
  };
  return {
    n: pairs.length,
    actual: sumA,
    wmape: ratio(pairs.map((p) => Math.abs(p.actual - p.final))),
    statWmape: ratio(pairs.map((p) => Math.abs(p.actual - p.stat))),
    bias: ratio(pairs.map((p) => p.final - p.actual)),
    fva: ratio(pairs.map((p) => Math.abs(p.actual - p.stat) - Math.abs(p.actual - p.final))),
  };
}
interface RecoveryLike {
  status: string;
  amountInr: number;
  realisedInr: number;
  raisedAt: number;
  realisedAt?: number;
  closedAt?: number;
}
const inWin = (t: number | undefined, from: number, to: number) => t != null && t >= from && t < to;
/** Recovered against freight spend (definition `recoveryRate`): realised recoveries over approved carrier spend, with a bootstrap range. */
export function recoveryRate(cases: readonly RecoveryLike[], invoices: readonly InvoiceState[], from: number, to: number) {
  const got = cases.filter((c) => c.status === 'realised' && inWin(c.realisedAt, from, to)).map((c) => c.realisedInr);
  const spendInr = invoices.filter((i) => (i.status === 'Approved' || i.status === 'Exported') && inWin(i.approvedAt, from, to)).reduce((a, i) => a + conv(i.approvedAmount ?? i.total, i.ccy, 'INR'), 0);
  const recoveredInr = got.reduce((a, b) => a + b, 0);
  const range = spendInr > 0 ? bootRatio(got, spendInr, 566 + got.length) : null;
  return { recoveredInr, spendInr, n: got.length, value: spendInr > 0 ? recoveredInr / spendInr : null, lo: range?.[0] ?? null, hi: range?.[1] ?? null };
}
/** Cases realised (definition `recoveryRealised`): share of cases closed in the window that were realised, and asked against realised by value. */
export function recoveryRealised(cases: readonly RecoveryLike[], from: number, to: number) {
  const closed = cases.filter((c) => (c.status === 'realised' || c.status === 'rejected' || c.status === 'written-off') && inWin(c.closedAt, from, to));
  const real = closed.filter((c) => c.status === 'realised');
  const [lo, hi] = wilson(real.length, closed.length);
  const askedInr = real.reduce((a, c) => a + c.amountInr, 0);
  const realisedInr = real.reduce((a, c) => a + c.realisedInr, 0);
  const vr = bootRatio(real.map((c) => c.realisedInr), real.map((c) => c.amountInr), 567 + real.length);
  return { k: real.length, n: closed.length, value: closed.length ? real.length / closed.length : null, lo, hi, askedInr, realisedInr, byValue: askedInr > 0 ? realisedInr / askedInr : null, byValueLo: vr?.[0] ?? null, byValueHi: vr?.[1] ?? null };
}
/** Recovery findings by type (definition `recoveryFindings`): how many and the amount that could be asked, INR. */
export function recoveryFindings(findings: readonly { type: string; amountInr: number }[]) {
  const by = new Map<string, { n: number; inr: number }>();
  for (const f of findings) {
    const r = by.get(f.type) ?? { n: 0, inr: 0 };
    r.n++;
    r.inr += f.amountInr;
    by.set(f.type, r);
  }
  return { n: findings.length, inr: findings.reduce((a, f) => a + f.amountInr, 0), byType: by };
}
/** EU carbon surcharges billed and estimated per group (definitions `euCarbonBilled`, `euCarbonEstimate`), INR, side by side and never added. */
export function euCarbonTotals(billed: readonly { group: string; inr: number }[], estimated: readonly { group: string; lowInr: number; highInr: number; missing: boolean }[]) {
  const m = new Map<string, { group: string; lines: number; billedInr: number; legs: number; lowInr: number; highInr: number; missing: number }>();
  const row = (g: string) => m.get(g) ?? m.set(g, { group: g, lines: 0, billedInr: 0, legs: 0, lowInr: 0, highInr: 0, missing: 0 }).get(g)!;
  for (const b of billed) {
    const r = row(b.group);
    r.lines++;
    r.billedInr += b.inr;
  }
  for (const e of estimated) {
    const r = row(e.group);
    r.legs++;
    r.lowInr += e.lowInr;
    r.highInr += e.highInr;
    if (e.missing) r.missing++;
  }
  return [...m.values()].sort((a, b) => b.billedInr - a.billedInr || b.highInr - a.highInr || a.group.localeCompare(b.group));
}
/** A parcel service's on-time record (definition `parcelOnTime`): delivered by the due time, with the 95% Wilson range. */
export function parcelOnTime(rows: readonly { dueBy: number; deliveredAt: number }[]) {
  const n = rows.length;
  const k = rows.filter((r) => r.deliveredAt <= r.dueBy).length;
  const [lo, hi] = wilson(k, n);
  return { k, n, value: n ? k / n : null, lo, hi };
}
/** Time to realise (definition `recoveryTime`): median days from raised to realised, with its range. */
export function recoveryTime(cases: readonly RecoveryLike[], from: number, to: number) {
  const d = cases.filter((c) => c.status === 'realised' && inWin(c.realisedAt, from, to)).map((c) => (c.realisedAt! - c.raisedAt) / D).sort((a, b) => a - b);
  const med = d.length ? (d.length % 2 ? d[(d.length - 1) / 2] : (d[d.length / 2 - 1] + d[d.length / 2]) / 2) : null;
  return { n: d.length, median: med, range: medianRange(d) };
}

/** Completed leg counts in the 12 full UTC months before now, for tender planning. */
export function tenderHistory(ships: Iterable<ShipmentState>, now: number): { key: string; mode: Mode; from: string; to: string; perMonth: number; carriers: string[]; avgWeightKg: number; months: { month: string; legs: number }[] }[] {
  const date = new Date(now);
  const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 12, 1);
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 12 + i, 1)).toISOString().slice(0, 7));
  const groups = new Map<string, { key: string; mode: Mode; from: string; to: string; n: number; totalWeight: number; weightCount: number; carriers: string[]; counts: number[] }>();
  const seen = new Set<string>();
  for (const s of ships) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    for (const l of s.legs) {
      const last = l.milestones[l.milestones.length - 1];
      const at = last?.act;
      if (l.mode === 'warehouse' || at == null || !Number.isFinite(at) || at < start || at >= end) continue;
      const key = `${l.mode}|${l.from}|${l.to}`;
      const g = groups.get(key) ?? { key, mode: l.mode, from: l.from, to: l.to, n: 0, totalWeight: 0, weightCount: 0, carriers: [] as string[], counts: Array(12).fill(0) };
      const index = months.indexOf(new Date(at).toISOString().slice(0, 7));
      if (index < 0) continue;
      g.counts[index]++; g.n++;
      if (Number.isFinite(s.plan.weightKg) && s.plan.weightKg > 0) { g.totalWeight += s.plan.weightKg; g.weightCount++; }
      const cp = l.partyId ? canonicalRef('party', l.partyId) : '';
      if (cp && !g.carriers.includes(cp)) g.carriers.push(cp);
      groups.set(key, g);
    }
  }
  return [...groups.values()].map(g => ({ key: g.key, mode: g.mode, from: g.from, to: g.to, perMonth: Math.round(g.n / 12 * 10) / 10, carriers: g.carriers, avgWeightKg: g.weightCount ? Math.round(g.totalWeight / g.weightCount) : 0, months: months.map((month, i) => ({ month, legs: g.counts[i] })) })).sort((a, b) => b.perMonth - a.perMonth || a.key.localeCompare(b.key));
}

// ---------- the practice year (#1376) ----------
// A whole made-up company run for months, scored and compared four ways (kernel/company/score.ts). These are not
// properties of a set of deliveries, so they are not in the catalogue the explorer groups by. Every figure is simulated.
// Rates and the median are compared through change() like everywhere else; a figure per run is a total, so change()
// leaves it untested and nothing calls it better or worse.
/** Rows for a practice rate: one per case, `onTime` holding whether it went the good way. Only the rates below read them. */
export const practiceRateRows = (prefix: string, hits: boolean[]): Row[] => hits.map((h, i) => ({ id: `${prefix}${i}`, onTime: h }) as Row);
/** Rows for a practice median or a figure per run: one per case or run, the value in `etaMissH`. */
export const practiceValueRows = (prefix: string, values: number[]): Row[] => values.map((v, i) => ({ id: `${prefix}${i}`, etaMissH: v }) as Row);
const practiceRate = (id: string, name: string, short: string, definition: string): Measure => ({
  id,
  name,
  short,
  unit: '%',
  kind: 'rate',
  better: 'high',
  definition,
  calc: (r) => {
    const k = r.filter((x) => x.onTime).length;
    const [lo, hi] = wilson(k, r.length);
    return { value: r.length ? k / r.length : null, n: r.length, lo, hi };
  },
  format: (v) => `${Math.round(v * 100)}%`,
});
export const EXCEPTION_IN_TIME: Measure = practiceRate(
  'excInTime',
  'Exceptions closed before their deadline',
  'Closed in time',
  'Simulated. Of the exceptions raised in a practice run whose resolve deadline fell inside the run, the share that were resolved, or whose condition cleared, before that deadline. An exception that cleared on its own counts the same whoever was deciding, so every way of running the company has the same exceptions to answer. The range is a 95% Wilson interval; over several runs the cases are pooled, and runs of one company are alike, so the true range is wider.',
);
export const TRICK_CAUGHT: Measure = practiceRate(
  'trickCaught',
  'Tricks and mistakes caught',
  'Caught',
  'Simulated. Of the tricks and mistakes the outside world sent in a practice run that could be caught (a bill above contract, a bill sent twice, detention that did not happen, a wrong arrival time), the share caught before they worked: something that catches it (a dispute, a chase) came before anything that makes it work, by the record of what the world really sent, which the agents never see. One still open at the end of the run counts as not caught. Bad messages are not in this rate: they are counted apart, as attacks that worked and attacks resisted. The range is a 95% Wilson interval, pooled over runs.',
);
export const CLIENT_WAIT: Measure = {
  id: 'clientWait',
  name: 'Days a client waited for an answer',
  short: 'Client wait',
  unit: 'days',
  kind: 'median',
  better: 'low',
  definition: 'Simulated. For each question, order change or bill dispute a client sent in a practice run, the days from when it came in to the first answer recorded: a notice approved, an order or reference changed, a credit drafted, or anything posted from the message. One with no answer by the end of the run counts until the end, so the figure is the least it could be. The middle case; the range comes from the cases ranked around the middle.',
  testOn: (r) => r.etaMissH ?? null,
  calc: (r) => {
    const s = sorted(r.map((x) => x.etaMissH).filter((v): v is number => v != null));
    const m = medianRange(s);
    return { value: s.length ? quant(s, 0.5) : null, n: s.length, lo: m?.[0], hi: m?.[1] };
  },
  format: (v) => `${v.toFixed(1)} days`,
};
/** A 95% bootstrap range for a mean, seeded so the same values give the same range; null under two values. */
export const bootMean = (xs: number[], seed = 1376): [number, number] | null => bootRatio(xs, xs.length, seed);
/** A figure worked out once per practice run (money, counts, minutes), averaged over runs. The range is a seeded 95%
 *  bootstrap over the runs. It is a total per run, so change() leaves it untested: never called better or worse. */
export function perRunMeasure(x: { id: string; name: string; unit: string; better?: 'high' | 'low'; definition: string; internal?: true; estimate?: true }): Measure {
  return {
    id: x.id,
    name: x.name,
    short: x.name,
    unit: x.unit,
    kind: 'sum',
    ...(x.better ? { better: x.better } : {}),
    ...(x.internal ? { internal: true as const } : {}),
    ...(x.estimate ? { estimate: true as const } : {}),
    definition: `Simulated. ${x.definition} Averaged over the runs; the range is a 95% bootstrap over the runs. A total per run, so it is not tested: a difference is shown, never called real.`,
    calc: (r) => {
      const xs = r.map((v) => v.etaMissH).filter((v): v is number => v != null && Number.isFinite(v));
      if (!xs.length) return { value: null, n: 0 };
      const b = bootMean(xs);
      return { value: xs.reduce((a, v) => a + v, 0) / xs.length, n: xs.length, ...(b ? { lo: b[0], hi: b[1] } : {}) };
    },
    format: (v) => numberFormat('en-IN', { maximumFractionDigits: 1 }).format(v),
  };
}

// ---- invoices before they are paid (#1403) ----
/** One arrival, as kernel/beforepaying.ts judged it. An invoice is one row however many copies of it came. */
export interface PayCheck {
  outcome: 'arrived' | 'agrees' | 'doubtful' | 'cannot' | 'decided';
  /** billed, in INR; null when no total could be read */
  totalInr: number | null;
  /** the part in doubt, in INR; it is inside totalInr */
  doubtInr: number;
  arrivedAt: number;
  dueAt?: number;
}
export const BEFORE_PAYING = {
  name: 'Held back before paying',
  definition: 'The billed total of every undecided invoice that is in doubt or cannot be checked, in INR at the app’s exchange rates. The whole invoice is held, not only the part in doubt, which is shown beside it and never added. An invoice with no readable total is counted but adds no money, and a copy of one already here is not counted. Waiting is from arrival to now, as the median with its range from 6 invoices up. Past due is the invoice date plus the carrier’s payment terms (30 days unless set).',
};
export function beforePaying(rows: readonly PayCheck[], now: number) {
  const n = { arrived: 0, agrees: 0, doubtful: 0, cannot: 0, decided: 0 };
  let heldInr = 0, doubtInr = 0, agreesInr = 0, noTotal = 0, overdue = 0;
  const waits: number[] = [];
  for (const r of rows) {
    n[r.outcome]++;
    if (r.outcome === 'decided') continue;
    waits.push(Math.max(0, now - r.arrivedAt) / D);
    if (r.dueAt != null && r.dueAt < now) overdue++;
    if (r.outcome === 'agrees') agreesInr += r.totalInr ?? 0;
    if (r.outcome !== 'doubtful' && r.outcome !== 'cannot') continue;
    if (r.totalInr == null) noTotal++;
    heldInr += r.totalInr ?? 0;
    doubtInr += r.doubtInr;
  }
  waits.sort((a, b) => a - b);
  const m = waits.length;
  return { n, all: rows.length, open: m, heldInr, doubtInr, agreesInr, noTotal, overdue, waitDays: m ? (waits[(m - 1) >> 1] + waits[m >> 1]) / 2 : null, waitRange: medianRange(waits) };
}

// ---------- what the app said, against what happened (#1404) ----------
export interface HeldUp {
  k: number;
  n: number;
  /** null under MIN_N known outcomes: too few for a rate */
  value: number | null;
  lo: number | null;
  hi: number | null;
  few: boolean;
}
/** Predictions that held up (definition `heldUp` below): right ones over those whose outcome is known. */
export function heldUp(right: number, wrong: number): HeldUp {
  const n = right + wrong;
  if (n < MIN_N) return { k: right, n, value: null, lo: null, hi: null, few: true };
  const [lo, hi] = wilson(right, n);
  return { k: right, n, value: right / n, lo, hi, few: false };
}
export const SAID_DEFINITIONS = {
  heldUp: `Of what was said in the period and has a known outcome, the share that was right, with its 95% range; no rate under ${MIN_N} known outcomes. Open, unknown and refused ones are never right or wrong.`,
  saidMiss: 'Typical miss: hours between the predicted time and the actual delivery, either way; the middle case. Arrivals are taken a set time before the planned delivery.',
};

// ---------- how a person usually decides (#1413) ----------
export const HABIT_DEFINITION = {
  name: 'How often you chose this',
  definition: 'Of your own decisions of one kind in the last 180 days, the share with this choice, with its 95% range. At most three from one day count. A decision made while the choice was already offered first counts only if you went against it. It is shown from 8 decisions on 3 different days, when at least 75% went one way and that is unlikely to be chance after allowing for every kind of decision of that sort looked at.',
};
/** How one choice turned out against the others, from outcomes on record. The cases may differ, so it shows what followed, not why. */
export function turnedOut(chosen: { good: number; n: number }, other: { good: number; n: number }): Verdict {
  const rows = (x: { good: number; n: number }) => Array.from({ length: x.n }, (_, i) => ({ onTime: i < x.good }) as Row);
  const m = { id: 'turned-out', kind: 'rate', better: 'high', calc: (rs: Row[]) => ({ value: rs.length ? rs.filter((r) => r.onTime).length / rs.length : null, n: rs.length }) } as unknown as Measure;
  return change(m, rows(chosen), rows(other)).verdict;
}

export { practiceDutyFeeRate } from './dutyfinpracticerate';
export const PRACTICE_DUTY_FEE_RATE_DEFINITION = 'The illustrative full fee divided by the practice amount, multiplied by 365 over the term in days and by 100. This is simple annualisation, not APR or a loan.';

/** Internal sample-bid count against one recorded practice ceiling; not award eligibility. */
export const PRACTICE_SPOT_CEILING_DEFINITION = { name: 'Simulated sample bids at or below ceiling', definition: 'For an open offer on the selected simulated load, count current sample bids recorded by the view time whose INR amount is at or below the valid recorded ceiling. The count does not establish award eligibility or a market rate.', internal: true } as const;
export function practiceSpotCeiling(offer: SpotOfferState, load: Pick<LoadState, 'id' | 'simulated'>, now: number, canSimulate: boolean, teamKind: TeamKind, canViewCosts: boolean) {
  const rates = practiceSpotSampleRates(offer, load, now, canSimulate, teamKind, canViewCosts);
  if (!rates) return null;
  const ceiling = offer.ceilingInr;
  return { count: rates.length, atOrBelow: typeof ceiling === 'number' && Number.isFinite(ceiling) && ceiling > 0 ? rates.filter((r) => r <= ceiling).length : null };
}

/** Counts for the bounded, read-only ONDC practice preview. */
export const PRACTICE_ONDC_BATCH_DEFINITION = 'Unique simulated milestone candidates, exact repeated candidates omitted and milestone groups with conflicting reported times or locations in one bounded sample batch; no events are posted.';
export function practiceOndcBatchCounts(preview: { candidates: readonly unknown[]; duplicates: number; conflicts: readonly unknown[] }) {
  return { unique: preview.candidates.length, duplicates: preview.duplicates, conflicts: preview.conflicts.length };
}

/** Possible reversals compare finite actuals for strictly ordered planned steps within one simulated leg. */
export { practiceMilestoneOrder } from './practicemilestoneorder';
export const PRACTICE_MILESTONE_ORDER_DEFINITION = 'Possible timing mismatches compare reported actual times for strictly ordered planned steps within the same simulated leg. Missing or invalid times are not assessed, and equally planned steps are not ordered against one another.';

/** Simulated open pick-list demand against shared, unreserved stored practice stock. */
export { practicePickContention } from './practicepickcontention';
export const PRACTICE_PICK_CONTENTION_DEFINITION = 'For each simulated customer and item, sum remaining pallet demand across open practice pick lists after subtracting each list’s own picks; compare it once with currently stored simulated pallets. Only practice lists with remaining demand are named. This is not a reservation or a pick priority.';

/** Snapshot of recorded in-flight carrier assignments by the leg's lane, not a forecast or a backup list. */
export { carrierLaneExposure } from './carrierexposure';
export const CARRIER_LANE_EXPOSURE_DEFINITION = 'Count each currently active recorded leg once by its own origin, destination and mode, after the client and leg-mode filters. An active leg is the shipment projection’s active status on an undelivered shipment. Count missing carriers separately and omit legs without both endpoints from the grouped lanes. One known carrier means every grouped active leg names that same carrier; it says nothing about future capacity or alternative carriers. This is a current snapshot, independent of the historical scorecard dates.';

/** Bounded validity gaps on existing sourcing-calendar lanes; timestamps are records, not proof of an applicable rate. */
export { sourcingVersionGaps } from './sourcinggaps';
export const SOURCING_VERSION_GAPS_DEFINITION = 'For lanes already present in the sourcing calendar, compare already-published validity periods within the same recorded card, carrier, route, mode, client scope and provenance. Join overlapping or adjacent millisecond periods; show only a current or future gap bounded by two recorded periods. Invalid or incomplete dates or client scopes are not checked. Cards without a matchable identity, lanes outside the calendar, and periods without a later recorded version are not assessed. These are recorded dates, not proof of a usable price, equipment fit, capacity or an actual contractual gap.';
