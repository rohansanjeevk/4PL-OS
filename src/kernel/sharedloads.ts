// Shared loads across clients (#420): part-loads of different clients on the same lane and week, moved as one load.
//
// The consolidation finder (consolidate.ts, #16) groups one client's orders. A 4PL can also pool across clients: two
// half-loads from different clients on one lane and week make one full truck. This module finds such pools, prices
// them with the load planner's own costs, splits the cost between the clients and says what each one saves.
//
//   pool         open orders of two or more clients with the same origin and destination, ready within WINDOW_D
//                days of the first, on a lane in the lane book that serves every client in it (#370 `laneServes`).
//                An order joins only if no one in the pool would then miss a required date and every client still
//                saves. Nothing is merged here: a person approves the pool (SHARED_LOAD_APPROVED), or does not
//   goods        two orders travel together only when their goods can: the same temperature class (ambient, chilled,
//                frozen), no two different dangerous-goods classes, and no dangerous goods beside medicines or food.
//                The classes come from the sample item master below and from item handling instructions (#133)
//                that say "chilled", "frozen" or "dangerous goods class 3". A refused pair is shown with its reason
//   excluded     a client whose contract opts out of shared loads (#126, `sharedLoads: false`) is never pooled; an
//                order covered by a handling instruction against shared loads ("dedicated vehicle", "no shared
//                loads", for the client, the item, the lane or a site on it) is never pooled either
//   split        the cost of the one load is split between the clients by the rule an admin chooses
//                (SHARED_LOAD_RULE_SET): by weight, by volume or by pallet space (one pallet per PALLET_CBM cbm,
//                rounded up per order). A client's saving is what it would pay moving its own orders as one load,
//                less its share. CO2e: the same assumption as consolidate.ts (a unit emits about the same full or
//                not, so a unit off the road saves its whole trip); a client's saving is its own units' trips less
//                its share of the shared units' trips
//   confidential what a client is shown (`clientShare`) holds only its own orders, its share and its saving, as a
//                percentage and in CO2e: never another client's name, goods or figures, and no cost or price
//                (rule 11). Nothing here writes to the log, and no pool event reaches the client portal's copy.
//
// The pool is one load in planning terms: one equipment plan, one start, one cost. Booking it (#1469, sandbox
// only) offers that one load to carriers on the usual ranking; when every leg is agreed and a person books it,
// each client gets its own shipment (a shipment belongs to one client, orders.ts `oneClient`) and all of them
// point to the same carrier booking. The carrier bill comes once and is split by the rule frozen on approval.
import type { KernelEvent } from './types';
import type { ClientTerms } from './clientcontract';
import type { Instruction } from './instructions';
import { legOffers, loadPrice, type AgreedCtx } from './agreed';
import { loadCost, rankLeg, TENDER_WINDOW_H, type Ccy, type Equipment, type LoadPlan, type LoadState, type OrderState, type Scorecard } from './orders';
import { draftLoad, unitTripsKg, WINDOW_D } from './consolidate';
import { laneLegTemplates, lanesFor, laneServes, type Lane } from './lanes';
import { CLIENT, LOC } from './ref';
import { hash } from './ids';
import type { FamilyId } from './eventfamily';

const H = 36e5,
  D = 864e5;
export { WINDOW_D };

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

// ---------- goods ----------
export type Temp = 'ambient' | 'chilled' | 'frozen';
export interface Goods {
  temp: Temp;
  /** dangerous-goods class ("3", "8", or "unclassified"); null when not dangerous */
  hazard: string | null;
  /** medicines or food: never beside dangerous goods */
  sensitive: boolean;
}
/** Sample item master for the demo SKUs; a live item master would replace it. Items not named are ambient and not dangerous. */
export const CARGO: Record<string, Partial<Goods>> = {
  'AUR-API-22': { temp: 'chilled', sensitive: true },
  'AUR-INJ-10': { temp: 'chilled', sensitive: true },
  'AUR-TAB-500': { sensitive: true },
};
const DG = /\b(dangerous goods|hazardous|hazmat|DG|UN ?\d{4})\b/i;
const DG_CLASS = /\bclass ?(\d(?:\.\d)?)\b/i;
/** The goods on an order: the item master, then any item instruction that names a temperature or a dangerous-goods class. */
export function goodsOf(o: Pick<OrderState, 'lines'>, instructions: Instruction[] = []): Goods {
  const g: Goods = { temp: 'ambient', hazard: null, sensitive: false };
  const rank: Record<Temp, number> = { ambient: 0, chilled: 1, frozen: 2 };
  const cold = (t: Temp) => {
    if (rank[t] > rank[g.temp]) g.temp = t;
  };
  for (const l of o.lines) {
    const c = CARGO[l.sku] ?? {};
    if (c.temp) cold(c.temp);
    if (c.hazard) g.hazard = c.hazard;
    if (c.sensitive) g.sensitive = true;
    for (const i of instructions) {
      if (i.scope !== 'item' || i.value !== l.sku) continue;
      if (/\bfrozen\b|-18 ?°?C/i.test(i.text)) cold('frozen');
      else if (/\bchill|\bcold chain\b|\b2 ?(?:-|to|–) ?8 ?°?C|\breefer\b/i.test(i.text)) cold('chilled');
      if (DG.test(i.text)) g.hazard = DG_CLASS.exec(i.text)?.[1] ?? 'unclassified';
      if (/\b(medicine|pharma|food)\b/i.test(i.text)) g.sensitive = true;
    }
  }
  return g;
}

const name = (c: string) => CLIENT[c]?.short ?? CLIENT[c]?.name ?? c;
/** Why two orders' goods cannot share a unit, or null when they can. */
export function goodsConflict(a: OrderState, b: OrderState, ga: Goods, gb: Goods): string | null {
  if (ga.temp !== gb.temp) return `${name(a.clientId)}'s goods travel ${ga.temp} and ${name(b.clientId)}'s travel ${gb.temp}: one unit cannot hold both.`;
  if (ga.hazard && gb.hazard && ga.hazard !== gb.hazard) return `Dangerous goods of class ${ga.hazard} and class ${gb.hazard} do not travel together.`;
  if ((ga.hazard && gb.sensitive) || (gb.hazard && ga.sensitive)) {
    const [dg, s] = ga.hazard ? [a, b] : [b, a];
    return `${name(dg.clientId)}'s dangerous goods may not travel beside ${name(s.clientId)}'s medicines or food.`;
  }
  return null;
}

const NO_SHARE = /\b(no|not|never|without)\b[^.]{0,30}\b(shar|co-?load|consolidat|mix)|\bdedicated (truck|vehicle|trailer|container|unit|load)\b|\bexclusive use\b/i;
/** A handling instruction in force that rules out shared loads for this order, if any. */
export function noShareRule(o: OrderState, instructions: Instruction[]): Instruction | undefined {
  return instructions.find((i) => {
    if (!NO_SHARE.test(i.text)) return false;
    if (i.scope === 'client') return i.value === o.clientId;
    if (i.scope === 'item') return o.lines.some((l) => l.sku === i.value);
    if (i.scope === 'lane') return i.value === `${o.origin}|${o.destination}`;
    return i.value === o.origin || i.value === o.destination;
  });
}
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
/** What a load costs for all these clients: a rate each of them may use, the dearest where they differ; null where one has none (#1514). */
function priceFor(l: LoadState, clients: string[], cards: Map<string, Scorecard>, agreed?: AgreedCtx | null): number | null {
  if (!agreed) return loadCost(l, cards);
  const ps = clients.map((clientId) => loadPrice({ ...l, clientId }, cards, agreed));
  return ps.some((p) => p.open.length) ? null : Math.max(...ps.map((p) => p.inr));
}

/** The lane in the book from origin to destination that serves every client named, if any. */
export function laneForAll(origin: string, destination: string, clients: string[]): Lane | undefined {
  return lanesFor(origin, destination).find((l) => clients.every((c) => laneServes(l, c)));
}

/** Price a set of orders as one shared load on a lane, split by the rule. Pure; the costs are the load planner's own. */
export function pricePool(orders: OrderState[], laneId: string, rule: SplitRule, cards: Map<string, Scorecard>, now: number, agreed?: AgreedCtx | null): SharedPool {
  const together = draftLoad(orders, laneId, now);
  const costTogether = priceFor(together, [...clientsIn(orders)], cards, agreed) ?? 0;
  const tripsTogether = unitTripsKg(together.equipment, laneId);
  const byClient = new Map<string, OrderState[]>();
  for (const o of orders) byClient.set(o.clientId, [...(byClient.get(o.clientId) ?? []), o]);
  const total = orders.reduce((a, o) => a + basisOf(o, rule), 0) || 1;
  const shares: Share[] = [...byClient].map(([clientId, os]) => {
    const alone = draftLoad(os, laneId, now);
    const aloneInr = priceFor(alone, [clientId], cards, agreed) ?? 0;
    const basis = os.reduce((a, o) => a + basisOf(o, rule), 0);
    const share = basis / total;
    const costInr = share * costTogether;
    return { clientId, orderIds: os.map((o) => o.id), basis, share, costInr, aloneInr, savingInr: aloneInr - costInr, co2SavedKg: unitTripsKg(alone.equipment, laneId) - share * tripsTogether };
  });
  shares.sort((a, b) => b.share - a.share || a.clientId.localeCompare(b.clientId));
  const ids = orders.map((o) => o.id).sort();
  const costSeparately = shares.reduce((a, s) => a + s.aloneInr, 0);
  return {
    id: `shl_${hash(`${laneId}|${ids.join(',')}`)}`,
    laneId,
    origin: orders[0].origin,
    destination: orders[0].destination,
    rule,
    orderIds: ids,
    members: orders.map((o) => ({ orderId: o.id, clientId: o.clientId, ref: o.ref, waitH: (together.startAt - Math.max(now + 2 * H, o.readyAt)) / H, spareH: (o.requiredAt - together.plannedDelivery) / H })),
    shares,
    equipment: together.equipment,
    weightKg: together.weightKg,
    volumeCbm: together.volumeCbm,
    costTogether,
    costSeparately,
    savingInr: costSeparately - costTogether,
    co2SavedKg: shares.reduce((a, s) => a + s.co2SavedKg, 0),
    startAt: together.startAt,
    delivery: together.plannedDelivery,
  };
}
const clientsIn = (os: OrderState[]) => new Set(os.map((o) => o.clientId));
/** A pool is worth offering when it holds two or more clients, no one misses a required date, and every client saves. */
export const poolHolds = (p: SharedPool) => new Set(p.shares.map((s) => s.clientId)).size >= 2 && p.members.every((m) => m.spareH >= 0) && p.shares.every((s) => s.savingInr > 0);

export interface PoolFinding {
  pools: SharedPool[];
  refused: Refusal[];
  excluded: Exclusion[];
  rule: SplitRule;
}

export function findSharedLoads(orders: Iterable<OrderState>, cards: Map<string, Scorecard>, now: number, ctx: PoolContext = {}): PoolFinding {
  const rule = ctx.rule ?? DEFAULT_RULE;
  const instructions = ctx.instructions ?? [];
  const excluded: Exclusion[] = [];
  const refused = new Map<string, Refusal>();
  const goods = new Map<string, Goods>();
  const gOf = (o: OrderState) => {
    let g = goods.get(o.id);
    if (!g) goods.set(o.id, (g = goodsOf(o, instructions)));
    return g;
  };
  const by = new Map<string, OrderState[]>();
  const optOut = new Set<string>();
  for (const o of orders) {
    if (o.status !== 'Open') continue;
    if (optedOut(ctx.contracts?.get(o.clientId)?.terms)) {
      if (!optOut.has(o.clientId)) excluded.push({ clientId: o.clientId, reason: `${CLIENT[o.clientId]?.name ?? o.clientId} opted out of shared loads in its contract.` });
      optOut.add(o.clientId);
      continue;
    }
    const r = noShareRule(o, instructions);
    if (r) {
      excluded.push({ clientId: o.clientId, orderId: o.id, ref: o.ref, reason: `A handling instruction rules out shared loads: "${r.text}"` });
      continue;
    }
    const k = `${o.origin}|${o.destination}`;
    by.set(k, [...(by.get(k) ?? []), o]);
  }
  const pools: SharedPool[] = [];
  const side = (o: OrderState) => ({ orderId: o.id, clientId: o.clientId, ref: o.ref });
  for (const list of by.values()) {
    if (clientsIn(list).size < 2) continue;
    list.sort((a, b) => a.readyAt - b.readyAt || a.id.localeCompare(b.id));
    const used = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      const seed = list[i];
      if (used.has(seed.id)) continue;
      let group = [seed];
      let best: SharedPool | null = null;
      for (let j = i + 1; j < list.length; j++) {
        const o = list[j];
        if (used.has(o.id) || o.readyAt - seed.readyAt > WINDOW_D * D) continue;
        // the goods must travel with every other client's goods already in the pool
        const clash = group.filter((m) => m.clientId !== o.clientId).map((m) => ({ m, why: goodsConflict(m, o, gOf(m), gOf(o)) })).find((x) => x.why);
        if (clash) {
          const [a, b] = [clash.m, o].sort((x, y) => x.clientId.localeCompare(y.clientId));
          const key = `${a.clientId}|${b.clientId}|${a.origin}|${a.destination}|${clash.why}`;
          if (!refused.has(key)) refused.set(key, { key, a: side(a), b: side(b), reason: clash.why! });
          continue;
        }
        const next = [...group, o];
        const clients = [...clientsIn(next)];
        const lane = laneForAll(o.origin, o.destination, clients);
        if (!lane) {
          if (clients.length >= 2) {
            const key = `${clients.sort().join('|')}|${o.origin}|${o.destination}|lane`;
            if (!refused.has(key)) refused.set(key, { key, a: side(group.find((m) => m.clientId !== o.clientId) ?? group[0]), b: side(o), reason: 'No lane in the lane book serves both clients on this route.' });
          }
          continue;
        }
        if (clients.length < 2) {
          // still one client: the order waits for a second client, if waiting would not make anyone late
          if (draftLoad(next, lane.id, now).plannedDelivery <= Math.min(...next.map((x) => x.requiredAt))) group = next;
          continue;
        }
        if (ctx.agreed && clients.some((c) => loadPrice({ ...draftLoad(next, lane.id, now), clientId: c }, cards, ctx.agreed!).open.length)) {
          // no saving is shown on a price nobody agreed (#1514)
          const key = `${clients.sort().join('|')}|${o.origin}|${o.destination}|rate`;
          if (!refused.has(key)) refused.set(key, { key, a: side(group.find((m) => m.clientId !== o.clientId) ?? group[0]), b: side(o), reason: 'No carrier has an agreed rate for both clients on this route, so no saving can be worked out.' });
          continue;
        }
        const p = pricePool(next, lane.id, rule, cards, now, ctx.agreed);
        if (poolHolds(p) && (!best || p.savingInr >= best.savingInr)) {
          group = next;
          best = p;
        }
      }
      if (!best) continue;
      for (const id of best.orderIds) used.add(id);
      pools.push(best);
    }
  }
  pools.sort((a, b) => b.savingInr - a.savingInr);
  return { pools, refused: [...refused.values()], excluded, rule };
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

/** Why a pool cannot be approved now: it must still be on offer with the same orders, every client still saving and none opted out. Checked in code, not left to the screen. */
export function approvalErrors(pool: SharedPool, now: SharedPool[], ctx: PoolContext = {}): string[] {
  const err: string[] = [];
  const cur = now.find((p) => p.id === pool.id);
  if (!cur) err.push('This pool is no longer on offer: an order was planned, changed or cancelled, or the pool no longer saves money. Look again.');
  for (const s of pool.shares) if (optedOut(ctx.contracts?.get(s.clientId)?.terms)) err.push(`${CLIENT[s.clientId]?.name ?? s.clientId} opted out of shared loads.`);
  if (cur && cur.rule !== pool.rule) err.push('The split rule changed since this pool was worked out. Look again.');
  if (cur && !poolHolds(cur)) err.push('Not every client saves on this pool any more.');
  return err;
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
 *  rates the saving was worked out at (`priceFor`, #1514); empty where some leg has no rate the clients may use. */
export function sharedOffers(pool: SharedPool, cards: Map<string, Scorecard>, now: number, agreed?: AgreedCtx | null): SharedOffer[] {
  const load: LoadPlan = { id: pool.id, ref: pool.id, clientId: pool.shares[0].clientId, orderIds: pool.orderIds, laneId: pool.laneId, equipment: pool.equipment, startAt: pool.startAt, simulated: true, autopilot: false };
  const templates = laneLegTemplates(pool.laneId);
  let tops = templates.map((leg) => (agreed ? undefined : rankLeg(load, leg.seq, pool.weightKg, pool.volumeCbm, cards)[0]));
  if (agreed) {
    // the dearest client's rates, as the shared price was: nobody is offered less than a client's agreement allows
    const sums = pool.shares.map(({ clientId }) => {
      const l = { ...load, clientId, weightKg: pool.weightKg, volumeCbm: pool.volumeCbm, legs: templates.map((t) => ({ ...t, tenders: [] })) } as unknown as LoadState;
      return templates.map((leg) => legOffers(l, leg.seq, cards, agreed).ranked[0]);
    });
    if (sums.some((xs) => xs.some((x) => !x))) return [];
    const sum = (xs: (typeof sums)[number]) => xs.reduce((a, x) => a + x.rateInr, 0);
    tops = sums.reduce((a, b) => (sum(b) > sum(a) ? b : a));
  }
  return templates.map((leg, i) => {
    const top = tops[i]!;
    return { legSeq: leg.seq, partyId: top.partyId, rate: top.rate, ccy: top.ccy, rateInr: Math.round(top.rateInr), expiresAt: now + TENDER_WINDOW_H[leg.mode] * H };
  });
}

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
