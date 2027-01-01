// Returns for e-commerce brands (#518): the lighter, brand-facing version of the 4PL reverse flows (#131).
// A brand's customer asks to return an item; the brand's own routing rules send it to a warehouse, repair or
// liquidation; a carrier pickup is booked; the site checks it in with photos and a grade; and the brand's own
// system is told, so the refund or replacement happens there, never here.
//
//   routing    rules the brand sets (BRAND_RETURN_RULE_SET, admin only): first matching rule wins, by reason,
//              item category or value; no match falls back to the brand's default site, and with neither the
//              request is refused rather than guessed. The decision and the rule that made it are recorded on
//              the request, so a later rule change never rewrites where a return was sent
//   pickup     booked with a carrier by a person (BRAND_RETURN_PICKUP_BOOKED): carrier and tracking reference
//              as entered. No carrier is called from here; the tracking reference is what the customer follows
//   check-in   photos (references, not files) and a grade A/B/C/scrap (BRAND_RETURN_CHECKED_IN). The grade
//              decides the next home: A restock, B repair, C liquidation, scrap disposal
//   webhook    telling the brand's system is a held outbox event (BRAND_RETURN_WEBHOOK_QUEUED), written with
//              the payload that would be sent. Nothing is sent: no live call is made from the page, and the
//              screen says so. A real sender behind the worker is a later slice
//   lost/damaged  recorded as an exception with its evidence (BRAND_RETURN_EXCEPTION); the projection turns it
//              into a claim trigger for the claims desk (claimForReturn), opened by a person as CLAIM_OPENED
//              against the pickup carrier for the item's value. One claim per return, however often recorded
import type { KernelEvent } from './types';
import type { FamilyId } from './eventfamily';
import type { Claim } from './claims';

export type BrandReturnReason = 'damaged' | 'wrong item' | 'faulty' | 'changed mind' | 'size or fit' | 'other';
export const BRAND_REASON_LABEL: Record<BrandReturnReason, string> = {
  damaged: 'Damaged',
  'wrong item': 'Wrong item sent',
  faulty: 'Faulty',
  'changed mind': 'Changed mind',
  'size or fit': 'Size or fit',
  other: 'Other',
};
export type ReturnSiteKind = 'warehouse' | 'repair' | 'liquidation';
export const SITE_KIND_LABEL: Record<ReturnSiteKind, string> = { warehouse: 'Warehouse', repair: 'Repair', liquidation: 'Liquidation' };
export type Grade = 'A' | 'B' | 'C' | 'scrap';
export const GRADE_LABEL: Record<Grade, string> = { A: 'A — as new', B: 'B — minor wear', C: 'C — worn or incomplete', scrap: 'Scrap — not saleable' };
/** Where a grade goes next, once checked in. */
export const GRADE_HOME: Record<Grade, ReturnSiteKind | 'disposal'> = { A: 'warehouse', B: 'repair', C: 'liquidation', scrap: 'disposal' };

export interface RoutingRule {
  /** match when set; an unset field matches anything */
  reason?: BrandReturnReason;
  category?: string;
  /** match items worth at most this many rupees */
  maxValueInr?: number;
  /** match items worth at least this many rupees */
  minValueInr?: number;
  site: string;
  siteKind: ReturnSiteKind;
}
export interface BrandReturnRules {
  brandId: string;
  rules: RoutingRule[];
  /** where a return goes when no rule matches; without one, an unmatched request is refused */
  defaultSite?: string;
  defaultSiteKind?: ReturnSiteKind;
  /** the brand's webhook address, shown on the held outbox entry; nothing is sent to it from here */
  webhookUrl?: string;
}
export interface BrandReturnRequest {
  id: string;
  brandId: string;
  /** the brand's order reference the customer quoted */
  orderRef: string;
  item: string;
  category?: string;
  qty: number;
  reason: BrandReturnReason;
  /** what the item is worth, rupees: the claim amount if the carrier loses or damages it */
  valueInr: number;
  requestedAt: number;
  /** routing decision recorded at request time, with the rule that made it (null = the brand's default) */
  site: string;
  siteKind: ReturnSiteKind;
  ruleIndex: number | null;
}
export type BrandReturnEvent =
  | { type: 'BRAND_RETURN_RULE_SET'; rules: BrandReturnRules }
  | { type: 'BRAND_RETURN_REQUESTED'; ret: BrandReturnRequest }
  | { type: 'BRAND_RETURN_PICKUP_BOOKED'; returnId: string; carrierId: string; trackingRef: string; at: number }
  | { type: 'BRAND_RETURN_CHECKED_IN'; returnId: string; at: number; site: string; photos: string[]; grade: Grade; note?: string }
  | { type: 'BRAND_RETURN_WEBHOOK_QUEUED'; returnId: string; action: 'refund' | 'replacement'; payload: Record<string, string | number> }
  | { type: 'BRAND_RETURN_EXCEPTION'; returnId: string; kind: 'lost' | 'damaged'; at: number; note: string; evidence: string[] };

export const BRAND_RETURN_EVENT_FAMILY: Record<BrandReturnEvent['type'], FamilyId> = {
  BRAND_RETURN_RULE_SET: 'orders', BRAND_RETURN_REQUESTED: 'orders', BRAND_RETURN_PICKUP_BOOKED: 'orders',
  BRAND_RETURN_CHECKED_IN: 'orders', BRAND_RETURN_WEBHOOK_QUEUED: 'orders', BRAND_RETURN_EXCEPTION: 'orders',
};

export type BrandReturnStatus = 'requested' | 'pickup booked' | 'checked in' | 'lost' | 'damaged';
export interface BrandReturnState extends BrandReturnRequest {
  status: BrandReturnStatus;
  carrierId?: string;
  trackingRef?: string;
  pickupAt?: number;
  checkedInAt?: number;
  checkInSite?: string;
  photos: string[];
  grade?: Grade;
  checkInNote?: string;
  /** held webhook outbox entries: written, never sent from here */
  outbox: { action: 'refund' | 'replacement'; payload: Record<string, string | number>; queuedAt: number; held: true }[];
  exception?: { kind: 'lost' | 'damaged'; at: number; note: string; evidence: string[] };
  /** a CLAIM_OPENED for this return exists in the log */
  claimed: boolean;
  by: string;
}
/** The queues an operator works on the Brand returns list; 'lost or damaged' is one queue for both exceptions. */
export type BrandReturnFilter = 'all' | 'waiting pickup' | 'pickup booked' | 'checked in' | 'lost or damaged';
export const BRAND_RETURN_FILTER_LABEL: Record<BrandReturnFilter, string> = {
  all: 'All returns',
  'waiting pickup': 'Waiting for pickup',
  'pickup booked': 'Pickup booked',
  'checked in': 'Checked in',
  'lost or damaged': 'Lost or damaged',
};
export function filterBrandReturns(returns: BrandReturnState[], filter: BrandReturnFilter): BrandReturnState[] {
  if (filter === 'all') return returns;
  if (filter === 'waiting pickup') return returns.filter((r) => r.status === 'requested');
  if (filter === 'lost or damaged') return returns.filter((r) => r.status === 'lost' || r.status === 'damaged');
  return returns.filter((r) => r.status === filter);
}

export interface BrandReturnsState {
  returns: BrandReturnState[];
  rulesByBrand: Map<string, BrandReturnRules>;
}

/** The first rule that matches, else the brand's default, else null: an unmatched return is not guessed. */
export function routeReturn(
  rules: BrandReturnRules | undefined,
  r: { reason: BrandReturnReason; category?: string; valueInr: number },
): { site: string; siteKind: ReturnSiteKind; ruleIndex: number | null } | null {
  if (!rules) return null;
  for (const [i, rule] of rules.rules.entries()) {
    if (rule.reason && rule.reason !== r.reason) continue;
    if (rule.category && rule.category.toLowerCase() !== (r.category ?? '').toLowerCase()) continue;
    if (rule.maxValueInr != null && r.valueInr > rule.maxValueInr) continue;
    if (rule.minValueInr != null && r.valueInr < rule.minValueInr) continue;
    return { site: rule.site, siteKind: rule.siteKind, ruleIndex: i };
  }
  if (rules.defaultSite && rules.defaultSiteKind) return { site: rules.defaultSite, siteKind: rules.defaultSiteKind, ruleIndex: null };
  return null;
}

export function brandRequestErrors(
  r: Omit<BrandReturnRequest, 'site' | 'siteKind' | 'ruleIndex'>,
  rules: BrandReturnRules | undefined,
  existing: BrandReturnState[],
): string[] {
  const out: string[] = [];
  if (!r.brandId.trim()) out.push('Name the brand.');
  if (!r.orderRef.trim()) out.push("Give the brand's order reference.");
  if (!r.item.trim()) out.push('Name the item coming back.');
  if (!Number.isInteger(r.qty) || r.qty <= 0) out.push('Give a whole quantity above 0.');
  if (!(r.valueInr > 0) || !Number.isFinite(r.valueInr)) out.push("Give the item's value in rupees, above 0: it is the claim amount if the carrier loses it.");
  if (existing.some((x) => x.id === r.id)) out.push('That return already exists.');
  if (existing.some((x) => x.brandId === r.brandId && x.orderRef === r.orderRef && x.item === r.item && x.status !== 'lost')) out.push('A return for this order and item is already open.');
  if (!rules) out.push('Set this brand\'s routing rules first: where its returns go is the brand\'s decision, not a guess.');
  else if (!routeReturn(rules, r)) out.push('No routing rule matches and the brand has no default site, so this return has nowhere to go.');
  return out;
}

export function projectBrandReturns(events: KernelEvent[]): BrandReturnsState {
  const byId = new Map<string, BrandReturnState>();
  const rulesByBrand = new Map<string, BrandReturnRules>();
  const claimedIds = new Set<string>();
  for (const ev of events) {
    if (ev.type === 'CLAIM_OPENED' && ev.claim.from === 'manual' && ev.claim.shipmentId.startsWith('brand-return:')) claimedIds.add(ev.claim.shipmentId.slice('brand-return:'.length));
    if (!ev.type.startsWith('BRAND_RETURN_')) continue;
    const e = ev as Extract<KernelEvent, BrandReturnEvent>;
    if (e.type === 'BRAND_RETURN_RULE_SET') {
      rulesByBrand.set(e.rules.brandId, e.rules);
      continue;
    }
    if (e.type === 'BRAND_RETURN_REQUESTED') {
      if (byId.has(e.ret.id) || !(e.ret.qty > 0)) continue;
      byId.set(e.ret.id, { ...e.ret, status: 'requested', photos: [], outbox: [], claimed: false, by: ev.actor });
      continue;
    }
    const r = byId.get(e.returnId);
    if (!r) continue;
    if (e.type === 'BRAND_RETURN_PICKUP_BOOKED' && r.status === 'requested' && e.at >= r.requestedAt) {
      Object.assign(r, { status: 'pickup booked', carrierId: e.carrierId, trackingRef: e.trackingRef, pickupAt: e.at });
    } else if (e.type === 'BRAND_RETURN_CHECKED_IN' && r.status === 'pickup booked' && e.at >= (r.pickupAt ?? 0)) {
      Object.assign(r, { status: 'checked in', checkedInAt: e.at, checkInSite: e.site, photos: e.photos, grade: e.grade, checkInNote: e.note });
    } else if (e.type === 'BRAND_RETURN_WEBHOOK_QUEUED' && r.status === 'checked in' && !r.outbox.some((o) => o.action === e.action)) {
      r.outbox.push({ action: e.action, payload: e.payload, queuedAt: ev.recordedAt, held: true });
    } else if (e.type === 'BRAND_RETURN_EXCEPTION' && (r.status === 'pickup booked' || r.status === 'checked in') && !r.exception) {
      r.exception = { kind: e.kind, at: e.at, note: e.note, evidence: e.evidence };
      r.status = e.kind;
    }
  }
  for (const r of byId.values()) r.claimed = claimedIds.has(r.id);
  return { returns: [...byId.values()].sort((a, b) => b.requestedAt - a.requestedAt), rulesByBrand };
}

/** The payload that would be sent to the brand's system at check-in. Held in the outbox; never sent from here. */
export function webhookPayload(r: BrandReturnState, action: 'refund' | 'replacement'): Record<string, string | number> {
  return {
    event: 'return.checked_in',
    return_id: r.id,
    order_ref: r.orderRef,
    item: r.item,
    qty: r.qty,
    grade: r.grade ?? '',
    site: r.checkInSite ?? r.site,
    action,
    value_inr: r.valueInr,
  };
}

/**
 * The carrier claim a lost or damaged brand return triggers, for the claims desk: against the pickup carrier,
 * for the item's value, with the return's own trail as the description. Null until an exception is recorded,
 * without a carrier, or once a claim already exists. A person opens it; nothing is filed from here.
 */
export function claimForReturn(r: BrandReturnState): Omit<Claim, 'id'> | null {
  if (!r.exception || !r.carrierId || r.claimed) return null;
  const trail = [
    `Brand return ${r.id} for ${r.brandId}, order ${r.orderRef}: ${r.qty} × ${r.item} (₹${r.valueInr.toLocaleString('en-IN')}), reason ${BRAND_REASON_LABEL[r.reason].toLowerCase()}.`,
    `Routed to ${r.site} (${SITE_KIND_LABEL[r.siteKind].toLowerCase()}); pickup booked with tracking ${r.trackingRef ?? '—'}.`,
    r.checkedInAt ? `Checked in at ${r.checkInSite ?? r.site}, grade ${r.grade ?? '—'}, ${r.photos.length} photo reference(s).` : 'Never checked in.',
    `${r.exception.kind === 'lost' ? 'Lost' : 'Damaged'}: ${r.exception.note}`,
    ...(r.exception.evidence.length ? [`Evidence: ${r.exception.evidence.join('; ')}`] : []),
  ];
  return {
    shipmentId: `brand-return:${r.id}`,
    legSeq: 0,
    partyId: r.carrierId,
    kind: r.exception.kind === 'lost' ? 'shortage' : 'damage',
    amount: r.valueInr,
    ccy: 'INR',
    description: trail.join(' '),
    from: 'manual',
  };
}
