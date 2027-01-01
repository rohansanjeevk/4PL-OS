// Cargo insurance per shipment through a licensed partner (#514). The OS never underwrites, holds premium or
// settles a claim: it asks a partner for a quote, the shipper accepts on the partner's own page and terms, and the
// policy number comes back to be kept on the shipment. Selling insurance needs an IRDAI licence or a licensed broker
// partner, and the owner's legal advice first, so until then there is no live partner: only the simulated one in
// the sandbox, and every write below refuses the live workspace.
//
//   quote       cargo value, goods type, lane and mode go to the partner. The simulated partner prices on a base
//               rate for the goods and mode plus a loading from the lane's measured record: the share of delivered
//               shipments on the lane with a damage or shortage claim, taken at the top of its range (an estimate,
//               and it says so)
//   policy      the shipper accepts on the partner's page; the policy number and cover are stored (INSURANCE_BOUND)
//   claim       a damage or shortage claim on the claims desk becomes a pack for the partner: the policy, the
//               amount and the evidence the log holds (milestones, proof of delivery, counts, sensors, pieces)
//   commission  recorded from the partner's statement only, never worked out here (rule 10), and internal
import type { ShipmentState } from './types';
import type { ClaimState, Evidence } from './claims';
import { wilson } from './metrics';
import { hash } from './ids';
import { LOC } from './ref';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export type GoodsType = 'general' | 'electronics' | 'pharma' | 'perishable' | 'machinery' | 'fragile';
export const GOODS_LABEL: Record<GoodsType, string> = { general: 'General goods', electronics: 'Electronics', pharma: 'Pharmaceuticals', perishable: 'Perishables', machinery: 'Machinery', fragile: 'Glass and other fragile goods' };

export interface QuoteRequest {
  shipmentId: string;
  valueInr: number;
  goods: GoodsType;
  from: string;
  to: string;
  mode: 'road' | 'rail' | 'ocean' | 'air';
}
export interface InsuranceQuote {
  id: string; // iq_…
  partner: string;
  shipmentId: string;
  valueInr: number;
  goods: GoodsType;
  premiumInr: number;
  ratePct: number;
  deductibleInr: number;
  basis: string; // how the price was reached, in words
  validTo: number;
  termsUrl: string; // the partner's own page and terms
  simulated: boolean;
}
export interface Policy {
  number: string;
  partner: string;
  quoteId: string;
  coverInr: number;
  premiumInr: number;
  deductibleInr: number;
  from: number;
  to: number;
  simulated: boolean;
}
export type InsuranceEvent =
  | { type: 'INSURANCE_QUOTED'; forShipment: string; quote: InsuranceQuote }
  | { type: 'INSURANCE_BOUND'; forShipment: string; policy: Policy }
  | { type: 'INSURANCE_CLAIM_SENT'; forShipment: string; claimId: string; policyNumber: string; amountInr: number; evidence: Evidence[]; ackRef: string; partner: string; simulated: boolean }
  | { type: 'INSURANCE_COMMISSION_RECORDED'; statementRef: string; partner: string; lines: { policyNumber: string; commissionInr: number }[]; simulated: boolean };

/** A licensed partner behind a seam: a real one replaces the simulated one when the owner has one and the go-ahead. */
export interface InsurancePartner {
  id: string;
  name: string;
  simulated: boolean;
  quote(r: QuoteRequest, lane: LaneRecord, now: number): InsuranceQuote;
  /** the shipper accepted on the partner's page: the partner issues the policy */
  bind(q: InsuranceQuote, now: number): Policy;
  fileClaim(policy: Policy, claimId: string, now: number): { ackRef: string };
  statement(policies: Policy[], now: number): { ref: string; lines: { policyNumber: string; commissionInr: number }[] };
}

// ---------- the lane's record ----------
export interface LaneRecord {
  delivered: number;
  withClaim: number;
  lo: number;
  hi: number;
}
const mainMode = (s: ShipmentState): QuoteRequest['mode'] => (s.legs.some((l) => l.mode === 'ocean') ? 'ocean' : s.legs.some((l) => l.mode === 'air') ? 'air' : 'road');
/** Delivered shipments on the same lane and main mode, and how many had a damage or shortage claim. */
export function laneRecord(ships: Iterable<ShipmentState>, claims: readonly Pick<ClaimState, 'shipmentId' | 'kind'>[], from: string, to: string, mode: QuoteRequest['mode']): LaneRecord {
  const hit = new Set(claims.filter((c) => c.kind === 'damage' || c.kind === 'shortage').map((c) => c.shipmentId));
  let delivered = 0,
    withClaim = 0;
  for (const s of ships) {
    if (s.actualDelivery == null || s.plan.origin !== from || s.plan.destination !== to || mainMode(s) !== mode) continue;
    delivered++;
    if (hit.has(s.id)) withClaim++;
  }
  const [lo, hi] = wilson(withClaim, delivered);
  return { delivered, withClaim, lo, hi };
}
export const requestFor = (s: ShipmentState, valueInr: number, goods: GoodsType): QuoteRequest => ({ shipmentId: s.id, valueInr, goods, from: s.plan.origin, to: s.plan.destination, mode: mainMode(s) });

export function requestErrors(r: QuoteRequest): string[] {
  const e: string[] = [];
  if (!(Number.isFinite(r.valueInr) && r.valueInr >= 1000 && r.valueInr <= 50_00_00_000)) e.push('The cargo value is from ₹1,000 to ₹50 crore.');
  if (!(r.goods in GOODS_LABEL)) e.push('Choose the type of goods.');
  return e;
}

// ---------- the simulated partner ----------
const BASE_PCT: Record<GoodsType, number> = { general: 0.12, electronics: 0.25, pharma: 0.22, perishable: 0.3, machinery: 0.15, fragile: 0.35 };
const MODE_FACTOR: Record<QuoteRequest['mode'], number> = { road: 1.2, rail: 1, ocean: 0.9, air: 0.7 };
const MIN_PREMIUM = 250;
export const SIM_PARTNER: InsurancePartner = {
  id: 'sim-insurer',
  name: 'Practice insurance partner (simulated)',
  simulated: true,
  quote(r, lane, now) {
    const base = BASE_PCT[r.goods] * MODE_FACTOR[r.mode];
    // the lane's loading: the top of the claim-rate range, so a lane with few shipments is not priced as safe
    const loading = lane.delivered >= 5 ? Math.min(1, lane.hi) * 2 : 0.1;
    const ratePct = Math.round((base + loading) * 1000) / 1000;
    const premiumInr = Math.max(MIN_PREMIUM, Math.round((r.valueInr * ratePct) / 100));
    const basis =
      lane.delivered >= 5
        ? `${GOODS_LABEL[r.goods]} by ${r.mode}: ${(base).toFixed(2)}% base, plus ${loading.toFixed(2)}% for the lane, whose record is ${lane.withClaim} damage or shortage claims in ${lane.delivered} delivered shipments (${(lane.lo * 100).toFixed(1)}–${(lane.hi * 100).toFixed(1)}%, priced at the top of the range). An estimate by the practice partner.`
        : `${GOODS_LABEL[r.goods]} by ${r.mode}: ${(base).toFixed(2)}% base, plus 0.10% because the lane has fewer than 5 delivered shipments to measure. An estimate by the practice partner.`;
    return {
      id: `iq_${hash(`${r.shipmentId}:${r.valueInr}:${r.goods}:${Math.floor(now / D)}`).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 12)}`,
      partner: this.name,
      shipmentId: r.shipmentId,
      valueInr: Math.round(r.valueInr),
      goods: r.goods,
      premiumInr,
      ratePct,
      deductibleInr: Math.round(Math.max(5000, r.valueInr * 0.005)),
      basis,
      validTo: now + 3 * D,
      termsUrl: 'https://example.org/practice-insurer/terms',
      simulated: true,
    };
  },
  bind(q, now) {
    return { number: `PRAC-${hash(q.id).replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 8)}`, partner: q.partner, quoteId: q.id, coverInr: q.valueInr, premiumInr: q.premiumInr, deductibleInr: q.deductibleInr, from: now, to: now + 60 * D, simulated: true };
  },
  fileClaim(policy, claimId) {
    return { ackRef: `PRAC-CLM-${hash(policy.number + claimId).replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6)}` };
  },
  statement(policies, now) {
    return { ref: `PRAC-STMT-${new Date(now).toISOString().slice(0, 7)}`, lines: policies.filter((p) => p.simulated).map((p) => ({ policyNumber: p.number, commissionInr: Math.round(p.premiumInr * 0.1) })) };
  },
};
/** The partner for a workspace: the simulated one in the sandbox, none in live until a licensed partner is set up. */
export const partnerFor = (canSimulate: boolean): InsurancePartner | null => (canSimulate ? SIM_PARTNER : null);
export const NO_LIVE_PARTNER = 'No licensed insurance partner is set up, so insurance can only be practised in the sandbox. Selling it needs an IRDAI-licensed partner and the owner’s go-ahead.';

// ---------- the state ----------
export interface ShipmentInsurance {
  quotes: InsuranceQuote[];
  policy?: Policy;
  claims: { claimId: string; ackRef: string; amountInr: number; at: number }[];
}
type Ev = { type: string; recordedAt: number };
export function projectInsurance(events: readonly Ev[]): { byShipment: Map<string, ShipmentInsurance>; commission: { statementRef: string; partner: string; at: number; totalInr: number; simulated: boolean }[] } {
  const byShipment = new Map<string, ShipmentInsurance>();
  const commission: { statementRef: string; partner: string; at: number; totalInr: number; simulated: boolean }[] = [];
  const get = (id: string) => byShipment.get(id) ?? (byShipment.set(id, { quotes: [], claims: [] }), byShipment.get(id)!);
  const seen = new Set<string>();
  for (const e0 of events) {
    const e = e0 as Ev & Partial<InsuranceEvent & { forShipment: string; quote: InsuranceQuote; policy: Policy; claimId: string; ackRef: string; amountInr: number; policyNumber: string; statementRef: string; partner: string; lines: { policyNumber: string; commissionInr: number }[]; simulated: boolean }>;
    if (e.type === 'INSURANCE_QUOTED' && e.forShipment && e.quote) get(e.forShipment).quotes.push(e.quote);
    else if (e.type === 'INSURANCE_BOUND' && e.forShipment && e.policy) {
      const x = get(e.forShipment);
      if (!x.policy && x.quotes.some((q) => q.id === e.policy!.quoteId)) x.policy = e.policy;
    } else if (e.type === 'INSURANCE_CLAIM_SENT' && e.forShipment && e.claimId) {
      const x = get(e.forShipment);
      if (x.policy?.number === e.policyNumber && !x.claims.some((c) => c.claimId === e.claimId)) x.claims.push({ claimId: e.claimId, ackRef: e.ackRef ?? '', amountInr: e.amountInr ?? 0, at: e.recordedAt });
    } else if (e.type === 'INSURANCE_COMMISSION_RECORDED' && e.statementRef && Array.isArray(e.lines) && !seen.has(e.statementRef)) {
      seen.add(e.statementRef);
      commission.push({ statementRef: e.statementRef, partner: e.partner ?? '', at: e.recordedAt, totalInr: e.lines.reduce((a, l) => a + (Number.isFinite(l.commissionInr) ? l.commissionInr : 0), 0), simulated: !!e.simulated });
    }
  }
  return { byShipment, commission };
}

export type InsuranceQueue = 'all' | 'in-force' | 'ended' | 'claim-sent';
/** One queue at a time (#1852): in force and ended mean what the cargo-insurance summary counts
 *  (kernel/metrics.ts cargoInsuranceSummary), so those queue counts agree with the summary. A policy
 *  that has not started yet is in neither; claim sent overlaps both and counts policies, not claims. */
export function filterInsurancePolicies<T extends readonly [string, { policy?: Pick<Policy, 'from' | 'to'>; claims: readonly unknown[] }]>(entries: readonly T[], queue: InsuranceQueue, now: number): T[] {
  const policies = entries.filter(([, x]) => x.policy);
  if (queue === 'all') return policies;
  return policies.filter(([, x]) => {
    const p = x.policy!;
    if (queue === 'claim-sent') return x.claims.length > 0;
    if (!Number.isFinite(now)) return false;
    return queue === 'in-force' ? p.from <= now && now <= p.to : p.to < now;
  });
}

// ---------- the guards ----------
const live = (canSimulate: boolean) => {
  if (!canSimulate) throw new Error(NO_LIVE_PARTNER);
};
export function quoteEvent(canSimulate: boolean, r: QuoteRequest, lane: LaneRecord, now: number): Extract<InsuranceEvent, { type: 'INSURANCE_QUOTED' }> {
  live(canSimulate);
  const e = requestErrors(r);
  if (e.length) throw new Error(e.join(' '));
  return { type: 'INSURANCE_QUOTED', forShipment: r.shipmentId, quote: SIM_PARTNER.quote(r, lane, now) };
}
/** The shipper accepted on the partner's page: the policy the partner issued. */
export function bindEvent(canSimulate: boolean, st: ShipmentInsurance | undefined, quoteId: string, now: number): Extract<InsuranceEvent, { type: 'INSURANCE_BOUND' }> {
  live(canSimulate);
  if (st?.policy) throw new Error(`This shipment is already covered by policy ${st.policy.number}.`);
  const q = st?.quotes.find((x) => x.id === quoteId);
  if (!q) throw new Error('There is no such quote for this shipment.');
  if (now > q.validTo) throw new Error('The quote has expired. Ask for a new one.');
  return { type: 'INSURANCE_BOUND', forShipment: q.shipmentId, policy: SIM_PARTNER.bind(q, now) };
}
export function claimEvent(canSimulate: boolean, st: ShipmentInsurance | undefined, claim: Pick<ClaimState, 'id' | 'shipmentId' | 'kind' | 'amountInr'>, evidence: Evidence[], now: number): Extract<InsuranceEvent, { type: 'INSURANCE_CLAIM_SENT' }> {
  live(canSimulate);
  const p = st?.policy;
  if (!p) throw new Error('This shipment has no policy, so there is nothing to claim on.');
  if (claim.kind === 'delay') throw new Error('Cargo insurance covers loss and damage, not delay.');
  if (st!.claims.some((c) => c.claimId === claim.id)) throw new Error('This claim has already been sent to the insurer.');
  if (!(claim.amountInr > 0)) throw new Error('The claim has no amount.');
  return { type: 'INSURANCE_CLAIM_SENT', forShipment: claim.shipmentId, claimId: claim.id, policyNumber: p.number, amountInr: Math.min(claim.amountInr, p.coverInr), evidence: evidence.slice(0, 60), ackRef: SIM_PARTNER.fileClaim(p, claim.id, now).ackRef, partner: p.partner, simulated: p.simulated };
}
export function commissionEvent(canSimulate: boolean, policies: Policy[], now: number): Extract<InsuranceEvent, { type: 'INSURANCE_COMMISSION_RECORDED' }> {
  live(canSimulate);
  const st = SIM_PARTNER.statement(policies, now);
  if (!st.lines.length) throw new Error('No policy is on the partner’s statement yet.');
  return { type: 'INSURANCE_COMMISSION_RECORDED', statementRef: st.ref, partner: SIM_PARTNER.name, lines: st.lines, simulated: true };
}
export const laneText = (r: Pick<QuoteRequest, 'from' | 'to' | 'mode'>) => `${LOC[r.from]?.name ?? r.from} → ${LOC[r.to]?.name ?? r.to} by ${r.mode}`;

/** Security-pack family of each InsuranceEvent (#487, per-module maps). */
export const INSURANCE_EVENT_FAMILY: Record<InsuranceEvent['type'], FamilyId> = {
  INSURANCE_QUOTED: 'claims',
  INSURANCE_BOUND: 'claims',
  INSURANCE_CLAIM_SENT: 'claims',
  INSURANCE_COMMISSION_RECORDED: 'claims',
};
