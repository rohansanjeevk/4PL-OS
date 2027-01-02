// Light seam for shared loads (#2123): the kernel reads the approved-pool projection,
// the step check, the booking split and what one client sees on every screen, so those
// pieces live here and the pool finder, pricing and carrier offers in sharedloads.ts
// arrive with their screens. sharedloads.ts re-exports everything here, so its screens
// and tests are unchanged.
import type { KernelEvent } from './types';
import type { ClientTerms } from './contractseam';
import type { Instruction } from './instructions';
import type { AgreedCtx } from './agreed';
import type { Ccy, Equipment, OrderState } from './orders';
import { CLIENT, LOC } from './ref';
import { hash } from './ids';
import type { FamilyId } from './eventfamily';

// ---------- the split rule ----------
export type SplitRule = 'weight' | 'volume' | 'pallets';
export const SPLIT_RULES: SplitRule[] = ['weight', 'volume', 'pallets'];
export const RULE_LABEL: Record<SplitRule, string> = { weight: 'By weight', volume: 'By volume', pallets: 'By pallet space' };
const RULE_WORD: Record<SplitRule, string> = { weight: 'by weight', volume: 'by volume', pallets: 'by pallet space' };
export const DEFAULT_RULE: SplitRule = 'weight';
/** One pallet place per this many cubic metres, rounded up per order (the warehouse quote counts pallets the same way). */
export const PALLET_CBM = 1.6;
export const palletsOf = (o: Pick<OrderState, 'volumeCbm'>) => Math.max(1, Math.ceil(o.volumeCbm / PALLET_CBM));
export function basisOf(o: Pick<OrderState, 'weightKg' | 'volumeCbm'>, rule: SplitRule): number {
  return rule === 'weight' ? o.weightKg : rule === 'volume' ? o.volumeCbm : palletsOf(o);
}
const UNIT: Record<SplitRule, string> = { weight: 'kg', volume: 'cbm', pallets: 'pallets' };
/** A client opted out of shared loads in its contract (#126). */
export const optedOut = (terms: Pick<ClientTerms, 'sharedLoads'> | undefined) => terms?.sharedLoads === false;
// ---------- pools ----------
export interface Share {
  clientId: string;
  orderIds: string[];
  /** the client's weight, volume or pallets, by the rule */
  basis: number;
  /** 0..1 */
  share: number;
  /** its share of the one load's cost */
  costInr: number;
  /** what its own orders would cost as one load of their own */
  aloneInr: number;
  savingInr: number;
  /** its own units' trips less its share of the shared units' trips; negative when the pool adds emissions for it */
  co2SavedKg: number;
}
export interface PoolMember {
  orderId: string;
  clientId: string;
  ref: string;
  waitH: number; // how long it waits for the pool, beyond its own earliest start
  spareH: number; // the shared delivery against its required date: negative is late
}
export interface SharedPool {
  id: string;
  laneId: string;
  origin: string;
  destination: string;
  rule: SplitRule;
  orderIds: string[];
  members: PoolMember[];
  shares: Share[];
  equipment: Equipment;
  weightKg: number;
  volumeCbm: number;
  costTogether: number;
  costSeparately: number;
  savingInr: number;
  co2SavedKg: number;
  startAt: number;
  delivery: number;
}
export interface Refusal {
  key: string;
  a: { orderId: string; clientId: string; ref: string };
  b: { orderId: string; clientId: string; ref: string };
  reason: string;
}
export interface Exclusion {
  clientId: string;
  orderId?: string;
  ref?: string;
  reason: string;
}
export interface PoolContext {
  rule?: SplitRule;
  contracts?: Map<string, { terms: ClientTerms }>;
  instructions?: Instruction[];
  /** the rates loads are offered at (agreed.ts, #1499); without it every load is priced from the catalogue */
  agreed?: AgreedCtx | null;
}
// ---------- events and their projection ----------
export interface SharedOffer { legSeq: number; partyId: string; rate: number; ccy: Ccy; rateInr: number; expiresAt: number; response?: 'accepted' | 'rejected'; respondedAt?: number }
export interface SharedBooking {
  bookingRef: string;
  /** the carrier bill, once, in rupees: the agreed legs added up */
  billInr: number;
  legs: { legSeq: number; partyId: string; rateInr: number }[];
  /** one shipment per client, all on the same booking; shareInr is that client's part of the bill */
  shipments: { clientId: string; shipmentId: string; orderIds: string[]; shareInr: number }[];
}
export type SharedLoadEvent =
  | { type: 'SHARED_LOAD_RULE_SET'; rule: SplitRule }
  | { type: 'SHARED_LOAD_APPROVED'; pool: SharedPool }
  | { type: 'SHARED_LOAD_OFFERED'; poolId: string; offers: SharedOffer[] }
  | { type: 'SHARED_LOAD_RESPONSE'; poolId: string; legSeq: number; response: 'accepted' | 'rejected' }
  | { type: 'SHARED_LOAD_BOOKED'; poolId: string; booking: SharedBooking }
  | { type: 'SHARED_LOAD_CANCELLED'; poolId: string; reason: string };

/** Security-pack family of each SharedLoadEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SHARED_LOAD_EVENT_FAMILY: Record<SharedLoadEvent['type'], FamilyId> = {
  SHARED_LOAD_RULE_SET: 'orders',
  SHARED_LOAD_APPROVED: 'orders',
  SHARED_LOAD_OFFERED: 'orders',
  SHARED_LOAD_RESPONSE: 'orders',
  SHARED_LOAD_BOOKED: 'orders',
  SHARED_LOAD_CANCELLED: 'orders',
};

export interface PoolState extends SharedPool {
  status: 'approved' | 'offered' | 'covered' | 'booked' | 'cancelled';
  offers?: SharedOffer[];
  booking?: SharedBooking;
  bookedBy?: string;
  bookedAt?: number;
  approvedBy: string;
  approvedAt: number;
  cancelledBy?: string;
  cancelledAt?: number;
  cancelReason?: string;
}
export interface SharedLoadsState {
  rule: SplitRule;
  ruleBy?: string;
  ruleAt?: number;
  pools: Map<string, PoolState>;
}
export function projectSharedLoads(events: KernelEvent[]): SharedLoadsState {
  const st: SharedLoadsState = { rule: DEFAULT_RULE, pools: new Map() };
  for (const ev of events) {
    if (!ev.type.startsWith('SHARED_LOAD_')) continue;
    const e = ev as Extract<KernelEvent, SharedLoadEvent>;
    if (e.type === 'SHARED_LOAD_RULE_SET') {
      if (SPLIT_RULES.includes(e.rule)) Object.assign(st, { rule: e.rule, ruleBy: ev.actor, ruleAt: ev.recordedAt });
    } else if (e.type === 'SHARED_LOAD_APPROVED') {
      if (e.pool?.id && !st.pools.has(e.pool.id) && Array.isArray(e.pool.orderIds) && e.pool.orderIds.length >= 2) st.pools.set(e.pool.id, { ...e.pool, status: 'approved', approvedBy: ev.actor, approvedAt: ev.recordedAt });
    } else if (e.type === 'SHARED_LOAD_OFFERED') {
      const p = st.pools.get(e.poolId);
      if (p && (p.status === 'approved' || p.status === 'offered') && Array.isArray(e.offers) && e.offers.length) Object.assign(p, { status: 'offered', offers: e.offers.map((o) => ({ ...o })) });
    } else if (e.type === 'SHARED_LOAD_RESPONSE') {
      const p = st.pools.get(e.poolId);
      const o = p?.offers?.find((x) => x.legSeq === e.legSeq && !x.response);
      if (p && o && ev.recordedAt <= o.expiresAt + 5 * 60_000) {
        o.response = e.response;
        o.respondedAt = ev.recordedAt;
        if (p.offers!.every((x) => x.response === 'accepted')) p.status = 'covered';
      }
    } else if (e.type === 'SHARED_LOAD_BOOKED') {
      const p = st.pools.get(e.poolId);
      if (p && p.status === 'covered' && e.booking?.shipments?.length === p.shares.length) Object.assign(p, { status: 'booked', booking: e.booking, bookedBy: ev.actor, bookedAt: ev.recordedAt });
    } else if (e.type === 'SHARED_LOAD_CANCELLED') {
      const p = st.pools.get(e.poolId);
      if (p && p.status !== 'booked' && p.status !== 'cancelled') Object.assign(p, { status: 'cancelled', cancelledBy: ev.actor, cancelledAt: ev.recordedAt, cancelReason: e.reason });
    }
  }
  return st;
}

/** The queues the Approved shared loads list can be filtered to (#1872): needs action is every
 *  pool not yet booked or cancelled — waiting to offer, waiting on carriers, or ready to book —
 *  in the same status meanings the screen already acts on. Filtering changes only what is shown;
 *  it never approves, offers, books or cancels a load. */
export type SharedPoolQueue = 'attention' | 'to-offer' | 'waiting' | 'ready' | 'booked' | 'all';
export function filterSharedPools<T extends Pick<PoolState, 'status'>>(pools: readonly T[], queue: SharedPoolQueue): T[] {
  if (queue === 'all') return [...pools];
  if (queue === 'attention') return pools.filter((p) => p.status === 'approved' || p.status === 'offered' || p.status === 'covered');
  if (queue === 'to-offer') return pools.filter((p) => p.status === 'approved');
  if (queue === 'waiting') return pools.filter((p) => p.status === 'offered');
  if (queue === 'ready') return pools.filter((p) => p.status === 'covered');
  return pools.filter((p) => p.status === 'booked');
}
/** Why a pool cannot be offered to carriers or booked now. `approvalErrors` runs again at each step (#1469): a
 *  client that has opted out since approval stops the load, and cancelling before booking frees the orders. */
export function stepErrors(pool: PoolState, ctx: PoolContext = {}): string[] {
  const err: string[] = [];
  if (pool.status === 'cancelled') err.push('This shared load was cancelled.');
  if (pool.status === 'booked') err.push('This shared load is already booked.');
  for (const s of pool.shares) if (optedOut(ctx.contracts?.get(s.clientId)?.terms)) err.push(`${CLIENT[s.clientId]?.name ?? s.clientId} opted out of shared loads.`);
  return err;
}

/** The one load offered to carriers: the best-ranked carrier for each leg, on the usual ranking and windows. With `agreed`, at the
/** Split one carrier bill by the shares frozen on approval, to the rupee: largest remainder first, so the parts
 *  always add up to the bill exactly, for every split rule. */
export function splitBill(pool: Pick<SharedPool, 'shares'>, billInr: number): { clientId: string; shareInr: number }[] {
  const bill = Math.round(billInr);
  const parts = pool.shares.map((s) => ({ clientId: s.clientId, exact: s.share * bill }));
  const out = parts.map((x) => ({ clientId: x.clientId, shareInr: Math.floor(x.exact), rest: x.exact - Math.floor(x.exact) }));
  let left = bill - out.reduce((a, x) => a + x.shareInr, 0);
  for (const x of [...out].sort((a, b) => b.rest - a.rest || a.clientId.localeCompare(b.clientId))) {
    if (left <= 0) break;
    x.shareInr += 1;
    left -= 1;
  }
  return out.map(({ clientId, shareInr }) => ({ clientId, shareInr }));
}
/** The booking a person makes once every leg is agreed: one bill, one shipment per client on the same booking. */
export function sharedBooking(pool: PoolState, shipmentIdOf: (clientId: string) => string): SharedBooking {
  const legs = (pool.offers ?? []).filter((o) => o.response === 'accepted').map((o) => ({ legSeq: o.legSeq, partyId: o.partyId, rateInr: o.rateInr }));
  const billInr = legs.reduce((a, l) => a + l.rateInr, 0);
  const shares = splitBill(pool, billInr);
  return {
    bookingRef: `SHL-${hash(pool.id).slice(0, 8).toUpperCase()}`,
    billInr,
    legs,
    shipments: pool.shares.map((s) => ({ clientId: s.clientId, shipmentId: shipmentIdOf(s.clientId), orderIds: [...s.orderIds], shareInr: shares.find((x) => x.clientId === s.clientId)!.shareInr })),
  };
}
// ---------- what one client sees ----------
export interface ClientShareView {
  clientId: string;
  route: string;
  /** this client's own order references only */
  orders: string[];
  how: string;
  sharePct: number;
  savingPct: number;
  co2SavedKg: number;
  text: string;
}
/**
 * One client's part of a pool, for anything the client sees (an invoice line, a client update): its own order
 * references, its share and the rule, its saving as a percentage of moving alone and in CO2e. Never another client's
 * name, orders, goods or figures, and no cost or price (rule 11).
 */
export function clientShare(pool: SharedPool, clientId: string): ClientShareView | null {
  const s = pool.shares.find((x) => x.clientId === clientId);
  if (!s) return null;
  const own = pool.members.filter((m) => m.clientId === clientId).map((m) => m.ref);
  const route = `${LOC[pool.origin]?.name ?? pool.origin} to ${LOC[pool.destination]?.name ?? pool.destination}`;
  const sharePct = Math.round(s.share * 100);
  const savingPct = s.aloneInr > 0 ? Math.round((s.savingInr / s.aloneInr) * 100) : 0;
  const co2 = Math.round(s.co2SavedKg);
  const basis = pool.rule === 'pallets' ? `${s.basis} pallet${s.basis === 1 ? '' : 's'}` : `${Math.round(s.basis * 10) / 10} ${UNIT[pool.rule]}`;
  const how = `Shared load, your share ${sharePct}% ${RULE_WORD[pool.rule]} (${basis})`;
  const co2Text = co2 > 0 ? `, about ${co2.toLocaleString('en-IN')} kg CO2e less (estimate: a truck or container emits about the same full or part-full)` : '';
  return { clientId, route, orders: own, how, sharePct, savingPct, co2SavedKg: co2, text: `${how} on ${route} for ${own.join(', ')}: about ${savingPct}% less than moving alone${co2Text}.` };
}
