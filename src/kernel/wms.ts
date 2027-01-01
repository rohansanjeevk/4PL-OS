// Light warehouse for 3PL operators (#516): receiving against advance notices, putaway to locations, stock
// per customer per location, outbound picks and dispatch, and storage billing per customer. The design and the
// slices still to come are in docs/WAREHOUSE.md. In the sandbox with practice customers, and in the live workspace with
// the team's own clients, sites, orders and shipments: the same events and the same rules, nothing made up (rule 7).
//
//   site        locations as aisle, bay and level (A01-03-2), one pallet each (WMS_SITE_SET). Two sites can both have an
//               A01-01-1, so a location is always read with its site; a new layout may not drop one that holds a pallet
//   customer    a brand the warehouse stores for, its site and its rates: storage per pallet a day and handling per
//               pallet received (WMS_CUSTOMER_SET, admin only: the rates are what the customer is charged)
//   notice      an advance shipping notice: what a customer says is coming, by item, in pallets and units (WMS_ASN_SET)
//   received    what was counted in at the dock against a notice (WMS_RECEIVED); short and over are shown, never fixed
//               up. Received pallets wait at the dock until put away
//   putaway     one pallet from the dock to an empty location (WMS_PUTAWAY). A location holds one pallet and one
//               customer; a pallet can only be put away once it was received
//   stock       pallets and units per customer, item and location
//   pick list   what an order asks the warehouse to send out, by item, in pallets and units (WMS_PICK_LIST_SET,
//               made from an order's lines by pickListFromOrder). A shortfall against stock is shown, never hidden. A
//               list can be corrected until it is dispatched, never below what is already picked
//   request     a customer asks in its portal for goods to be sent out, in units (WMS_DISPATCH_REQUESTED). It moves
//               nothing: the warehouse makes a pick list from it, or declines it with a reason the customer reads
//               (WMS_DISPATCH_DECLINED)
//   picked      one pallet taken from its location for a pick list (WMS_PICKED), oldest putaway first: a pick that
//               is not first in, first out for that customer and item is refused with the location to pick instead
//   dispatched  a fully picked list leaves against a shipment reference (WMS_DISPATCHED). Storage is charged until
//               dispatch, not until picking: a picked pallet waiting to leave still counts pallet-days
//   dock slot   a receiving slot for a notice or a dispatch slot for a pick list (WMS_SLOT_BOOKED), on the dock
//               appointment rules in docks.ts: a setup per site (WMS_DOCK_SETUP_SET), one truck per dock per
//               slot, one live slot per notice or pick list. A carrier can book through a link offer
//               (WMS_CARRIER_LINK_SET, token after the # as the driver and carrier links do); minting and
//               checking a real token is a server route and database rule for the code session, so here the
//               link is practice only and the screen says so
//   yard        gate stages for a booked truck (WMS_TRUCK_GATE: arrived, on dock, released), so the yard view
//               shows the warehouse's own trucks waiting, on a dock and gone
//   count       a cycle count of a location or an item (WMS_STOCK_COUNTED): counted pallets and units beside what
//               the system holds, with the difference shown, never fixed up silently
//   adjustment  the difference recorded with a reason (WMS_STOCK_ADJUSTED: damaged, found, miscounted or lost).
//               A small one is applied by the counter; one over the threshold (more than 2 pallets, or more
//               than 5% of the system stock of that item, whichever is larger) waits for a second person to
//               approve it (WMS_ADJUSTMENT_APPROVED), and the same person cannot approve their own, enforced
//               here. Stock, the customer's view and storage billing follow approved adjustments only, from
//               the day one is applied
//   storage     each day, the pallets a customer has stored or picked-and-waiting at the end of the day (UTC) is
//               that day's pallet-days
//   task        value-added work beyond storage (WMS_TASK_DONE: kitting, labelling, repacking or other, in
//               units, cartons or pallets, against a customer and where it applies a pick list or a notice),
//               billed per task at the customer's own task rates, which sit with its other rates in the
//               admin-only customer setting. A task with no rate set shows on the bill at zero, never priced
//               by guesswork
//   billing     A bill for a period is pallet-days × the storage rate (a per-item rate where the customer has
//               one) plus pallets received and pallets dispatched, each × the handling rate. The monthly bill runs
//               to the customer’s cut-off day and is topped up to its minimum monthly charge where it comes to
//               less. A person approves that bill (WMS_BILL_APPROVED) and it becomes one client invoice line, SAC
//               996729, in client billing; the invoice stays a draft a person approves and is never sent (rule 4),
//               and every line says simulated in the sandbox (rule 8)
//
// A customer's view (customerView) holds only its own stock, notices and bill: never another customer's, and never a
// cost or margin (rule 11; this module records what customers are charged, not what anything costs).
import type { InvoiceLineOut } from './billing';
import type { FamilyId } from './eventfamily';
import type { Order } from './orders';
import type { ProcessCard } from './processhub';
import type { KernelEvent } from './types';
import { bookErrors, freeSlot, okSetup, type DockSetup, type DockState } from './docks';

const D = 864e5;
export const WMS_NOTE = 'Practice warehouse: made-up customers, stock and rates. Draft bills only; nothing is sent.';

export interface WmsLine {
  sku: string;
  pallets: number;
  units: number;
}
/** One line of a dispatch request: the customer thinks in units, the warehouse works out the pallets. */
export interface WmsRequestLine {
  sku: string;
  units: number;
}
/** One line of a pick list: whole pallets of an item, and the units the order asked for. */
export type WmsPickLine = WmsLine;
export type WmsEvent =
  | { type: 'WMS_SITE_SET'; site: string; aisles: number; bays: number; levels: number; simulated?: boolean }
  | { type: 'WMS_CUSTOMER_SET'; customerId: string; name: string; site: string; storagePalletDayInr: number; inboundPalletInr: number; monthlyMinimumInr?: number; cutoffDay?: number; skuStorageRates?: WmsSkuRate[]; taskRates?: WmsTaskRate[]; gstState?: string; simulated?: boolean }
  | { type: 'WMS_ASN_SET'; asnId: string; customerId: string; ref: string; expectedAt: number; lines: WmsLine[]; simulated?: boolean }
  | { type: 'WMS_RECEIVED'; asnId: string; at: number; lines: WmsLine[]; note?: string }
  | { type: 'WMS_PUTAWAY'; asnId: string; sku: string; location: string; at: number }
  | { type: 'WMS_PICK_LIST_SET'; pickId: string; customerId: string; orderRef: string; lines: WmsPickLine[]; simulated?: boolean }
  | { type: 'WMS_PICKED'; pickId: string; sku: string; location: string; at: number }
  | { type: 'WMS_DISPATCHED'; pickId: string; shipmentRef: string; at: number }
  | { type: 'WMS_DOCK_SETUP_SET'; site: string; docks: number; slotMin: number; openFrom: number; openTo: number; freeH: number; yardSpots: number; simulated?: boolean }
  | { type: 'WMS_CARRIER_LINK_SET'; linkId: string; customerId: string; kind: WmsSlotKind; refId: string; carrier: string; expiresAt: number; simulated?: boolean }
  | { type: 'WMS_SLOT_BOOKED'; slotId: string; site: string; customerId: string; kind: WmsSlotKind; refId: string; carrier: string; truckRef?: string; dock: number; start: number; bookedBy: 'warehouse' | 'carrier-link'; linkId?: string; simulated?: boolean }
  | { type: 'WMS_SLOT_CANCELLED'; slotId: string; reason: string }
  | { type: 'WMS_TRUCK_GATE'; slotId: string; stage: WmsGateStage; at: number }
  | { type: 'WMS_DISPATCH_REQUESTED'; requestId: string; customerId: string; orderRef: string; wantedAt: number; lines: WmsRequestLine[]; note?: string; simulated?: boolean }
  | { type: 'WMS_DISPATCH_DECLINED'; requestId: string; reason: string }
  | { type: 'WMS_STOCK_COUNTED'; countId: string; customerId: string; sku: string; location?: string; countedPallets: number; countedUnits: number; at: number; simulated?: boolean }
  | { type: 'WMS_STOCK_ADJUSTED'; adjustmentId: string; countId: string; reason: WmsAdjustReason; at: number; simulated?: boolean }
  | { type: 'WMS_ADJUSTMENT_APPROVED'; adjustmentId: string; at: number }
  | { type: 'WMS_TASK_DONE'; taskId: string; customerId: string; kind: WmsTaskKind; quantity: number; unit: WmsTaskUnit; pickId?: string; asnId?: string; at: number; simulated?: boolean }
  | { type: 'WMS_BILL_APPROVED'; billId: string; customerId: string; from: number; to: number; totalInr: number; simulated?: boolean };

/** A per-item storage rate, in place of the customer’s base pallet-day rate for that item. */
export interface WmsSkuRate {
  sku: string;
  storagePalletDayInr: number;
}

export type WmsAdjustReason = 'damaged' | 'found' | 'miscounted' | 'lost';
export const WMS_ADJUST_REASONS: WmsAdjustReason[] = ['damaged', 'found', 'miscounted', 'lost'];
/** An adjustment over this many pallets, or over this share of the system stock of the item, whichever is
 *  larger, waits for a second person. */
export const WMS_ADJUST_THRESHOLD_PALLETS = 2;
export const WMS_ADJUST_THRESHOLD_PCT = 5;
export type WmsTaskKind = 'kitting' | 'labelling' | 'repacking' | 'other';
export const WMS_TASK_KINDS: WmsTaskKind[] = ['kitting', 'labelling', 'repacking', 'other'];
export type WmsTaskUnit = 'units' | 'cartons' | 'pallets';
export const WMS_TASK_UNITS: WmsTaskUnit[] = ['units', 'cartons', 'pallets'];
/** A per-task rate for value-added work, beside the customer's storage and handling rates. */
export interface WmsTaskRate {
  kind: WmsTaskKind;
  unit: WmsTaskUnit;
  rateInr: number;
}
export type WmsSlotKind = 'receiving' | 'dispatch';
export type WmsGateStage = 'arrived' | 'on dock' | 'released';

/** Security-pack family of each WmsEvent (#487). */
export const WMS_EVENT_FAMILY: Record<WmsEvent['type'], FamilyId> = {
  WMS_SITE_SET: 'warehouse',
  WMS_CUSTOMER_SET: 'terms',
  WMS_ASN_SET: 'warehouse',
  WMS_RECEIVED: 'warehouse',
  WMS_PUTAWAY: 'warehouse',
  WMS_PICK_LIST_SET: 'warehouse',
  WMS_PICKED: 'warehouse',
  WMS_DISPATCHED: 'warehouse',
  WMS_DOCK_SETUP_SET: 'warehouse',
  WMS_CARRIER_LINK_SET: 'warehouse',
  WMS_SLOT_BOOKED: 'warehouse',
  WMS_SLOT_CANCELLED: 'warehouse',
  WMS_TRUCK_GATE: 'warehouse',
  WMS_DISPATCH_REQUESTED: 'warehouse',
  WMS_DISPATCH_DECLINED: 'warehouse',
  WMS_STOCK_COUNTED: 'warehouse',
  WMS_STOCK_ADJUSTED: 'warehouse',
  WMS_ADJUSTMENT_APPROVED: 'warehouse',
  WMS_TASK_DONE: 'warehouse',
  WMS_BILL_APPROVED: 'billing',
};

export interface WmsCustomer {
  id: string;
  name: string;
  site: string;
  storagePalletDayInr: number;
  inboundPalletInr: number;
  /** the least a monthly bill comes to, topped up where storage and handling come to less */
  monthlyMinimumInr: number;
  /** the day of the month the monthly bill runs to, 1 to 28 */
  cutoffDay: number;
  skuStorageRates: WmsSkuRate[];
  taskRates: WmsTaskRate[];
  /** GST state code for the client invoice’s place of supply, where known */
  gstState?: string;
  /** when the customer was first set up: no minimum is charged for a month that ended before it */
  since: number;
  simulated: boolean;
}
/** A monthly bill a person approved, ready to become a client invoice line. The invoice itself is a draft. */
export interface WmsApprovedBill {
  billId: string;
  customerId: string;
  from: number;
  to: number;
  totalInr: number;
  by: string;
  at: number;
  simulated: boolean;
}
export interface WmsAsn {
  asnId: string;
  customerId: string;
  ref: string;
  expectedAt: number;
  lines: WmsLine[];
  /** sent by the customer from its portal, or entered by the warehouse */
  from: 'customer' | 'warehouse';
  received?: { at: number; lines: WmsLine[]; by: string; note?: string };
  /** pallets put away, per item */
  putAway: Record<string, number>;
  status: 'expected' | 'received' | 'stored';
  simulated: boolean;
}
export interface WmsPallet {
  site: string;
  location: string;
  customerId: string;
  sku: string;
  units: number;
  asnId: string;
  at: number;
}
export interface WmsPick {
  pickId: string;
  customerId: string;
  orderRef: string;
  lines: WmsPickLine[];
  /** pallets taken from locations for this list, in pick order; they leave the stock but still count storage
   *  until the list is dispatched */
  picked: (WmsPallet & { pickedAt: number })[];
  status: 'open' | 'picking' | 'picked' | 'dispatched';
  dispatched?: { at: number; shipmentRef: string; by: string };
  simulated: boolean;
}
/** What a customer asked to have sent out. Its pick list, once made, is `pick-<requestId>`. */
export interface WmsRequest {
  requestId: string;
  customerId: string;
  orderRef: string;
  wantedAt: number;
  lines: WmsRequestLine[];
  note?: string;
  at: number;
  declined?: { at: number; reason: string };
  simulated: boolean;
}
export interface WmsDockSetup extends DockSetup {
  yardSpots: number;
  simulated: boolean;
}
export interface WmsCarrierLink {
  linkId: string;
  customerId: string;
  kind: WmsSlotKind;
  refId: string;
  carrier: string;
  expiresAt: number;
  simulated: boolean;
  usedSlotId?: string;
}
export interface WmsSlot {
  slotId: string;
  site: string;
  customerId: string;
  kind: WmsSlotKind;
  refId: string;
  carrier: string;
  truckRef?: string;
  dock: number;
  start: number;
  end: number;
  bookedBy: 'warehouse' | 'carrier-link';
  linkId?: string;
  status: 'booked' | WmsGateStage | 'cancelled';
  arrivedAt?: number;
  startedAt?: number;
  releasedAt?: number;
  /** how many times this dock and time was booked for this notice or pick list, counting bookings since cancelled */
  times: number;
  simulated: boolean;
}
export interface WmsCount {
  countId: string;
  customerId: string;
  sku: string;
  location?: string;
  countedPallets: number;
  countedUnits: number;
  systemPallets: number;
  systemUnits: number;
  by: string;
  at: number;
  simulated: boolean;
}
export interface WmsAdjustment {
  adjustmentId: string;
  countId: string;
  customerId: string;
  sku: string;
  location?: string;
  reason: WmsAdjustReason;
  deltaPallets: number;
  deltaUnits: number;
  status: 'waiting' | 'approved';
  /** the counter who recorded it */
  by: string;
  at: number;
  approvedBy?: string;
  appliedAt?: number;
  /** pallets an approved adjustment took out of stock: storage is charged until the day it was applied */
  removed: WmsPallet[];
  simulated: boolean;
}
export interface WmsTask {
  taskId: string;
  customerId: string;
  kind: WmsTaskKind;
  quantity: number;
  unit: WmsTaskUnit;
  pickId?: string;
  asnId?: string;
  by: string;
  at: number;
  simulated: boolean;
}
export interface WmsState {
  sites: Map<string, { aisles: number; bays: number; levels: number; locations: string[] }>;
  customers: Map<string, WmsCustomer>;
  asns: Map<string, WmsAsn>;
  /** site and location (palletKey) → the pallet in it */
  pallets: Map<string, WmsPallet>;
  picks: Map<string, WmsPick>;
  dockSetup: Map<string, WmsDockSetup>;
  carrierLinks: Map<string, WmsCarrierLink>;
  slots: Map<string, WmsSlot>;
  bills: Map<string, WmsApprovedBill>;
  requests: Map<string, WmsRequest>;
  counts: Map<string, WmsCount>;
  adjustments: Map<string, WmsAdjustment>;
  tasks: Map<string, WmsTask>;
  /** events refused by the rules above, with the reason, so a screen can say why something did not happen */
  refused: { type: string; reason: string; at: number; by: string }[];
}
/** Where a pallet is, as one key: locations are named alike at every site. */
export const palletKey = (site: string, location: string) => `${site}|${location}`;
export const palletAt = (st: WmsState, site: string, location: string): WmsPallet | undefined => st.pallets.get(palletKey(site, location));

const loc = (a: number, b: number, l: number) => `A${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}-${l}`;
export function siteLocations(aisles: number, bays: number, levels: number): string[] {
  const out: string[] = [];
  for (let a = 1; a <= aisles; a++) for (let b = 1; b <= bays; b++) for (let l = 1; l <= levels; l++) out.push(loc(a, b, l));
  return out;
}
const goodLines = (ls: unknown): ls is WmsLine[] =>
  Array.isArray(ls) && ls.length > 0 && ls.length <= 200 && ls.every((x) => x && typeof x.sku === 'string' && x.sku.length > 0 && x.sku.length <= 60 && Number.isInteger(x.pallets) && x.pallets >= 0 && x.pallets <= 1000 && Number.isFinite(x.units) && x.units >= 0);
const goodPickLines = (ls: unknown): ls is WmsPickLine[] => goodLines(ls) && ls.some((x) => x.pallets > 0);
const sum = (ls: WmsLine[], sku: string, k: 'pallets' | 'units') => ls.filter((x) => x.sku === sku).reduce((a, x) => a + x[k], 0);

/** The pick list made from a request, by the same rule as one made from an order (pickListFromOrder). */
export const requestPickId = (requestId: string) => `pick-${requestId}`;
/** Where a request stands: still to answer, declined, or on its pick list. */
export const requestStatus = (st: WmsState, x: WmsRequest): 'asked' | 'declined' | WmsPick['status'] => (x.declined ? 'declined' : (st.picks.get(requestPickId(x.requestId))?.status ?? 'asked'));
/** A pick list from a customer's request, in whole pallets of what is stored. Payload for `record()`. */
export const pickListFromRequest = (st: WmsState, x: WmsRequest): WmsEvent =>
  pickListFromOrder({ id: x.requestId, ref: x.orderRef, lines: x.lines.map((l) => ({ sku: l.sku, description: '', qty: l.units, weightKg: 0, volumeCbm: 0 })) }, x.customerId, st, x.simulated);
const pickStatus = (pk: WmsPick): 'open' | 'picking' | 'picked' =>
  !pk.picked.length ? 'open' : pk.lines.every((l) => pk.picked.filter((x) => x.sku === l.sku).length >= sum(pk.lines, l.sku, 'pallets')) ? 'picked' : 'picking';

export function adjustmentNeedsSecondPerson(count: Pick<WmsCount, 'countedPallets' | 'systemPallets'>): boolean {
  const threshold = Math.max(WMS_ADJUST_THRESHOLD_PALLETS, Math.ceil((count.systemPallets * WMS_ADJUST_THRESHOLD_PCT) / 100));
  return Math.abs(count.countedPallets - count.systemPallets) > threshold;
}
/** Apply an approved adjustment to stock, or say why not. Stock must still be what the count saw. */
function applyAdjustment(st: WmsState, adj: WmsAdjustment, at: number): string | null {
  const count = st.counts.get(adj.countId)!;
  const c = st.customers.get(adj.customerId)!;
  const stock = adj.location ? [palletAt(st, c.site, adj.location)].filter((x): x is WmsPallet => !!x) : fifoPallets(st, adj.customerId, adj.sku);
  if (stock.length !== count.systemPallets) return `stock of ${adj.sku} has moved since the count (${count.systemPallets} pallets then, ${stock.length} now): count again`;
  if (adj.deltaPallets < 0) {
    const out = stock.slice(0, -adj.deltaPallets);
    for (const x of out) st.pallets.delete(palletKey(x.site, x.location));
    adj.removed = out;
  } else if (adj.deltaPallets > 0) {
    const site = st.sites.get(c.site);
    const empty = adj.location ? [adj.location] : (site?.locations.filter((l) => !palletAt(st, c.site, l)) ?? []);
    if (empty.length < adj.deltaPallets) return 'no empty location for the pallets the count found';
    const per = Math.round(adj.deltaUnits / adj.deltaPallets);
    empty.slice(0, adj.deltaPallets).forEach((location, i) => {
      st.pallets.set(palletKey(c.site, location), { site: c.site, location, customerId: adj.customerId, sku: adj.sku, units: i === adj.deltaPallets - 1 ? adj.deltaUnits - per * (adj.deltaPallets - 1) : per, asnId: `count-${adj.countId}`, at });
    });
  } else if (adj.deltaUnits) {
    let left = adj.deltaUnits;
    for (const x of stock) {
      if (!left) break;
      const take = left > 0 ? left : Math.max(left, -x.units);
      x.units += take;
      left -= take;
    }
    if (left) return `the counted units cannot be taken from the pallets of ${adj.sku} in stock`;
  }
  return null;
}
/** Record a count's difference as an adjustment with its reason. Payload for `record()`. */
export function adjustmentFor(count: WmsCount, reason: WmsAdjustReason, at: number): WmsEvent {
  return { type: 'WMS_STOCK_ADJUSTED', adjustmentId: `adj-${count.countId}`, countId: count.countId, reason, at, ...(count.simulated ? { simulated: true } : {}) };
}

/** Whose log is read: the team's own, or the client-safe copy a customer reads in its portal (`client_events`). The copy
 *  has no site layout, dock setup or other customers, so what depends on those was decided when the team wrote it. */
export type WmsLog = 'team' | 'customer copy';
/** The warehouse as the log tells it, as of `asOf` (default: everything). */
export function projectWms(events: readonly KernelEvent[], asOf = Infinity, log: WmsLog = 'team'): WmsState {
  const copy = log === 'customer copy';
  const st: WmsState = { sites: new Map(), customers: new Map(), asns: new Map(), pallets: new Map(), picks: new Map(), dockSetup: new Map(), carrierLinks: new Map(), slots: new Map(), bills: new Map(), requests: new Map(), counts: new Map(), adjustments: new Map(), tasks: new Map(), refused: [] };
  let cur: KernelEvent | undefined;
  const no = (type: string, reason: string) => st.refused.push({ type, reason, at: cur?.recordedAt ?? 0, by: cur?.actor ?? '' });
  // events written in the same millisecond can come back in any order (a batch, the practice loader): within one
  // millisecond, apply them in the order the rules need: site, customer, notice, receipt, putaway, pick list, pick, dispatch
  const rank: Record<string, number> = { WMS_SITE_SET: 0, WMS_CUSTOMER_SET: 1, WMS_ASN_SET: 2, WMS_DISPATCH_REQUESTED: 2, WMS_DISPATCH_DECLINED: 3, WMS_RECEIVED: 3, WMS_PUTAWAY: 4, WMS_PICK_LIST_SET: 5, WMS_PICKED: 6, WMS_DISPATCHED: 7, WMS_DOCK_SETUP_SET: 8, WMS_CARRIER_LINK_SET: 9, WMS_SLOT_BOOKED: 10, WMS_TRUCK_GATE: 11, WMS_SLOT_CANCELLED: 12, WMS_STOCK_COUNTED: 13, WMS_STOCK_ADJUSTED: 14, WMS_ADJUSTMENT_APPROVED: 15, WMS_TASK_DONE: 16, WMS_BILL_APPROVED: 17 };
  // picks written in one millisecond apply oldest-putaway first, so a batch cannot break first in, first out
  const putaways = events.filter((e) => e.type === 'WMS_PUTAWAY') as (KernelEvent & { location: string; at: number })[];
  const putawayAt = (e: KernelEvent) => {
    if (e.type !== 'WMS_PICKED') return 0;
    const pick = e as KernelEvent & { location: string; at: number };
    const ats = putaways.filter((x) => x.location === pick.location && x.at <= pick.at).map((x) => x.at);
    return ats.length ? Math.max(...ats) : 0;
  };
  const gateAt = (e: KernelEvent) => (e.type === 'WMS_TRUCK_GATE' ? ((e as KernelEvent & { at: number }).at ?? 0) : 0);
  const ordered = events.filter((e) => e.type.startsWith('WMS_')).map((e, i) => ({ e, i })).sort((a, b) => a.e.recordedAt - b.e.recordedAt || rank[a.e.type] - rank[b.e.type] || putawayAt(a.e) - putawayAt(b.e) || gateAt(a.e) - gateAt(b.e) || a.i - b.i).map((x) => x.e);
  for (const raw of ordered) {
    const e = raw as KernelEvent & WmsEvent;
    cur = raw;
    if (e.type === 'WMS_SITE_SET') {
      const ok = [e.aisles, e.bays, e.levels].every((n) => Number.isInteger(n) && n >= 1) && e.aisles <= 50 && e.bays <= 99 && e.levels <= 9;
      if (!ok) { no(e.type, 'a site needs 1 to 50 aisles, 1 to 99 bays and 1 to 9 levels'); continue; }
      const locations = siteLocations(e.aisles, e.bays, e.levels);
      const kept = new Set(locations);
      const lost = [...st.pallets.values()].find((x) => x.site === e.site && !kept.has(x.location));
      if (lost) { no(e.type, `${lost.location} holds a pallet, so the layout must keep it`); continue; }
      st.sites.set(e.site, { aisles: e.aisles, bays: e.bays, levels: e.levels, locations });
    } else if (e.type === 'WMS_CUSTOMER_SET') {
      const skuRates = e.skuStorageRates ?? [];
      const taskRates = e.taskRates ?? [];
      const termsOk =
        (e.monthlyMinimumInr === undefined || (Number.isFinite(e.monthlyMinimumInr) && e.monthlyMinimumInr >= 0)) &&
        (e.cutoffDay === undefined || (Number.isInteger(e.cutoffDay) && e.cutoffDay >= 1 && e.cutoffDay <= 28)) &&
        Array.isArray(skuRates) && skuRates.length <= 50 &&
        skuRates.every((r) => r && typeof r.sku === 'string' && r.sku.length > 0 && r.sku.length <= 60 && Number.isFinite(r.storagePalletDayInr) && r.storagePalletDayInr >= 0) &&
        Array.isArray(taskRates) && taskRates.length <= 20 &&
        taskRates.every((r) => r && WMS_TASK_KINDS.includes(r.kind) && WMS_TASK_UNITS.includes(r.unit) && Number.isFinite(r.rateInr) && r.rateInr >= 0) &&
        (e.gstState === undefined || /^[0-9]{2}$/.test(e.gstState));
      if (!(e.storagePalletDayInr >= 0 && e.inboundPalletInr >= 0) || !e.name?.trim() || !termsOk) { no(e.type, 'a customer needs a name, rates of zero or more, a cut-off day of 1 to 28 and per-item rates of zero or more'); continue; }
      const was = st.customers.get(e.customerId);
      if (was && was.site !== e.site && ([...st.pallets.values()].some((x) => x.customerId === e.customerId) || atDock(st, e.customerId).length)) { no(e.type, 'a customer with pallets at a site cannot be moved to another one'); continue; }
      const bySku = new Map(skuRates.map((r) => [r.sku, r.storagePalletDayInr]));
      st.customers.set(e.customerId, {
        id: e.customerId,
        name: e.name.trim().slice(0, 80),
        site: e.site,
        storagePalletDayInr: e.storagePalletDayInr,
        inboundPalletInr: e.inboundPalletInr,
        monthlyMinimumInr: e.monthlyMinimumInr ?? 0,
        cutoffDay: e.cutoffDay ?? 1,
        skuStorageRates: [...bySku.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sku, storagePalletDayInr]) => ({ sku, storagePalletDayInr })),
        taskRates: [...new Map(taskRates.map((r) => [`${r.kind}|${r.unit}`, r])).values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.unit.localeCompare(b.unit)),
        ...(e.gstState ? { gstState: e.gstState } : {}),
        since: was?.since ?? raw.recordedAt,
        simulated: !!e.simulated,
      });
    } else if (e.type === 'WMS_ASN_SET') {
      if (!st.customers.has(e.customerId)) { no(e.type, 'no such customer'); continue; }
      if (!goodLines(e.lines)) { no(e.type, 'a notice needs lines of items with whole pallets'); continue; }
      const prev = st.asns.get(e.asnId);
      if (prev && (prev.customerId !== e.customerId || prev.received)) { no(e.type, 'a notice cannot change once received or move to another customer'); continue; }
      st.asns.set(e.asnId, { asnId: e.asnId, customerId: e.customerId, ref: String(e.ref ?? '').slice(0, 60), expectedAt: e.expectedAt, lines: e.lines, from: raw.source === 'portal' ? 'customer' : 'warehouse', putAway: {}, status: 'expected', simulated: !!e.simulated });
    } else if (e.type === 'WMS_RECEIVED') {
      const a = st.asns.get(e.asnId);
      if (!a) { no(e.type, 'no such notice'); continue; }
      if (a.received) { no(e.type, 'already received'); continue; }
      if (!goodLines(e.lines) || !Number.isFinite(e.at) || e.at > raw.recordedAt || e.at > asOf) { no(e.type, 'a receipt needs counted lines and a time not in the future'); continue; }
      a.received = { at: e.at, lines: e.lines, by: raw.actor, ...(e.note ? { note: e.note.slice(0, 200) } : {}) };
      a.status = 'received';
    } else if (e.type === 'WMS_PUTAWAY') {
      if (e.at > asOf) continue;
      const a = st.asns.get(e.asnId);
      if (!a?.received) { no(e.type, 'the notice has not been received'); continue; }
      const c = st.customers.get(a.customerId)!;
      const site = st.sites.get(c.site);
      if (!copy && !site?.locations.includes(e.location)) { no(e.type, `no location ${e.location} at the customer's site`); continue; }
      if (palletAt(st, c.site, e.location)) { no(e.type, `${e.location} already holds a pallet`); continue; }
      const got = sum(a.received.lines, e.sku, 'pallets');
      const done = a.putAway[e.sku] ?? 0;
      if (done >= got) { no(e.type, `every received pallet of ${e.sku} is already put away`); continue; }
      if (!Number.isFinite(e.at) || e.at < a.received.at) { no(e.type, 'a pallet is put away after it is received'); continue; }
      const units = got ? Math.round(sum(a.received.lines, e.sku, 'units') / got) : 0;
      a.putAway[e.sku] = done + 1;
      st.pallets.set(palletKey(c.site, e.location), { site: c.site, location: e.location, customerId: a.customerId, sku: e.sku, units, asnId: a.asnId, at: e.at });
      if (a.received.lines.every((l) => (a.putAway[l.sku] ?? 0) >= sum(a.received!.lines, l.sku, 'pallets'))) a.status = 'stored';
    } else if (e.type === 'WMS_PICK_LIST_SET') {
      if (!st.customers.has(e.customerId)) { no(e.type, 'no such customer'); continue; }
      if (!goodPickLines(e.lines)) { no(e.type, 'a pick list needs lines of items with whole pallets, at least one pallet'); continue; }
      if ([...st.requests.values()].some((x) => x.declined && e.pickId === requestPickId(x.requestId))) { no(e.type, 'that request was declined'); continue; }
      const prev = st.picks.get(e.pickId);
      if (prev && (prev.customerId !== e.customerId || prev.status === 'dispatched')) { no(e.type, 'a pick list cannot change once dispatched or move to another customer'); continue; }
      const less = prev?.picked.find((x) => sum(e.lines, x.sku, 'pallets') < prev.picked.filter((y) => y.sku === x.sku).length);
      if (less) { no(e.type, `a pick list cannot ask for less ${less.sku} than is already picked`); continue; }
      const pk: WmsPick = { pickId: e.pickId, customerId: e.customerId, orderRef: String(e.orderRef ?? '').slice(0, 60), lines: e.lines, picked: prev?.picked ?? [], status: 'open', simulated: !!e.simulated };
      pk.status = pickStatus(pk);
      st.picks.set(e.pickId, pk);
    } else if (e.type === 'WMS_PICKED') {
      if (e.at > asOf) continue;
      const pk = st.picks.get(e.pickId);
      if (!pk) { no(e.type, 'no such pick list'); continue; }
      if (pk.status === 'dispatched') { no(e.type, 'that pick list has already been dispatched'); continue; }
      const want = sum(pk.lines, e.sku, 'pallets');
      const got = pk.picked.filter((x) => x.sku === e.sku).length;
      if (got >= want) { no(e.type, `every pallet of ${e.sku} on that pick list is already picked`); continue; }
      const pallet = palletAt(st, st.customers.get(pk.customerId)!.site, e.location);
      if (!pallet) { no(e.type, `no pallet at ${e.location}`); continue; }
      if (pallet.customerId !== pk.customerId) { no(e.type, `${e.location} holds another customer's pallet`); continue; }
      if (pallet.sku !== e.sku) { no(e.type, `${e.location} holds ${pallet.sku}, not ${e.sku}`); continue; }
      const oldest = fifoPallets(st, pk.customerId, e.sku)[0];
      if (oldest && oldest.location !== e.location) { no(e.type, `first in, first out: pick ${oldest.location} before ${e.location}`); continue; }
      if (!Number.isFinite(e.at) || e.at < pallet.at || e.at > raw.recordedAt) { no(e.type, 'a pallet is picked after it is put away, not in the future'); continue; }
      st.pallets.delete(palletKey(pallet.site, pallet.location));
      pk.picked.push({ ...pallet, pickedAt: e.at });
      pk.status = pickStatus(pk);
    } else if (e.type === 'WMS_DISPATCHED') {
      if (e.at > asOf) continue;
      const pk = st.picks.get(e.pickId);
      if (!pk) { no(e.type, 'no such pick list'); continue; }
      if (pk.status === 'dispatched') { no(e.type, 'that pick list has already been dispatched'); continue; }
      if (pk.status !== 'picked') { no(e.type, 'a pick list is dispatched once every pallet on it is picked'); continue; }
      if (!e.shipmentRef?.trim()) { no(e.type, 'a dispatch needs the shipment it leaves against'); continue; }
      const lastPick = Math.max(...pk.picked.map((x) => x.pickedAt), 0);
      if (!Number.isFinite(e.at) || e.at < lastPick || e.at > raw.recordedAt) { no(e.type, 'a dispatch comes after its picks, not in the future'); continue; }
      pk.status = 'dispatched';
      pk.dispatched = { at: e.at, shipmentRef: e.shipmentRef.trim().slice(0, 60), by: raw.actor };
    } else if (e.type === 'WMS_DOCK_SETUP_SET') {
      const setup: DockSetup = { site: e.site, docks: e.docks, slotMin: e.slotMin, openFrom: e.openFrom, openTo: e.openTo, freeH: e.freeH };
      if (!st.sites.has(e.site) || !okSetup(setup) || !Number.isInteger(e.yardSpots) || e.yardSpots < 0 || e.yardSpots > 200) { no(e.type, 'a dock setup needs a known site, docks and hours the dock rules accept, and 0 to 200 yard spots'); continue; }
      st.dockSetup.set(e.site, { ...setup, yardSpots: e.yardSpots, simulated: !!e.simulated });
    } else if (e.type === 'WMS_CARRIER_LINK_SET') {
      if (!slotRefOk(st, e.customerId, e.kind, e.refId)) { no(e.type, 'a carrier link needs that customer’s notice or pick list'); continue; }
      if (!e.carrier?.trim() || !Number.isFinite(e.expiresAt) || e.expiresAt <= raw.recordedAt) { no(e.type, 'a carrier link needs a carrier and an expiry in the future'); continue; }
      if (st.carrierLinks.has(e.linkId)) { no(e.type, 'that carrier link already exists'); continue; }
      st.carrierLinks.set(e.linkId, { linkId: e.linkId, customerId: e.customerId, kind: e.kind, refId: e.refId, carrier: e.carrier.trim().slice(0, 80), expiresAt: e.expiresAt, simulated: !!e.simulated });
    } else if (e.type === 'WMS_SLOT_BOOKED') {
      const c = st.customers.get(e.customerId);
      if (!c || c.site !== e.site || !slotRefOk(st, e.customerId, e.kind, e.refId)) { no(e.type, 'a slot needs that customer’s notice or pick list at its site'); continue; }
      if (!e.carrier?.trim() || !Number.isFinite(e.start)) { no(e.type, 'a slot needs a carrier and a start time'); continue; }
      const prev = st.slots.get(e.slotId);
      if (prev && prev.status !== 'cancelled') { no(e.type, 'that slot already exists'); continue; }
      let link: WmsCarrierLink | undefined;
      if (e.bookedBy === 'carrier-link') {
        link = e.linkId ? st.carrierLinks.get(e.linkId) : undefined;
        if (!link || link.customerId !== e.customerId || link.kind !== e.kind || link.refId !== e.refId || link.carrier !== e.carrier.trim() || link.usedSlotId || link.expiresAt <= raw.recordedAt) { no(e.type, 'that carrier link cannot book this slot'); continue; }
      }
      const errors = copy ? [] : bookErrors(dockStateOf(st), { site: e.site, dock: e.dock, start: e.start, sid: e.refId });
      if (errors.length) { no(e.type, errors[0]); continue; }
      const slotMin = st.dockSetup.get(e.site)?.slotMin ?? 0;
      st.slots.set(e.slotId, { slotId: e.slotId, site: e.site, customerId: e.customerId, kind: e.kind, refId: e.refId, carrier: e.carrier.trim().slice(0, 80), ...(e.truckRef?.trim() ? { truckRef: e.truckRef.trim().slice(0, 40) } : {}), dock: e.dock, start: e.start, end: e.start + slotMin * 60_000, bookedBy: e.bookedBy, ...(e.linkId ? { linkId: e.linkId } : {}), status: 'booked', times: (prev?.times ?? 0) + 1, simulated: !!e.simulated });
      if (link) link.usedSlotId = e.slotId;
    } else if (e.type === 'WMS_TRUCK_GATE') {
      if (e.at > asOf) continue;
      const slot = st.slots.get(e.slotId);
      if (!slot || slot.status === 'cancelled' || slot.status === 'released') { no(e.type, 'no live slot for that truck'); continue; }
      const next: Record<string, WmsGateStage> = { booked: 'arrived', arrived: 'on dock', 'on dock': 'released' };
      if (next[slot.status] !== e.stage) { no(e.type, `a truck goes arrived, then on dock, then released; this one is ${slot.status}`); continue; }
      const prevAt = slot.startedAt ?? slot.arrivedAt ?? 0;
      if (!Number.isFinite(e.at) || e.at < prevAt || e.at > raw.recordedAt) { no(e.type, 'a gate time comes after the last one, not in the future'); continue; }
      if (e.stage === 'arrived') slot.arrivedAt = e.at;
      if (e.stage === 'on dock') slot.startedAt = e.at;
      if (e.stage === 'released') slot.releasedAt = e.at;
      slot.status = e.stage;
    } else if (e.type === 'WMS_SLOT_CANCELLED') {
      const slot = st.slots.get(e.slotId);
      if (!slot || slot.status !== 'booked' || !e.reason?.trim()) { no(e.type, 'only a booked slot can be cancelled, with a reason'); continue; }
      slot.status = 'cancelled';
    } else if (e.type === 'WMS_DISPATCH_REQUESTED') {
      if (!st.customers.has(e.customerId)) { no(e.type, 'no such customer'); continue; }
      if (st.requests.has(e.requestId)) { no(e.type, 'that request already exists'); continue; }
      const ok = Array.isArray(e.lines) && e.lines.length > 0 && e.lines.length <= 200 && e.lines.every((x) => typeof x?.sku === 'string' && !!x.sku.trim() && x.sku.length <= 60 && Number.isFinite(x.units) && x.units > 0);
      if (!ok || !e.orderRef?.trim() || !Number.isFinite(e.wantedAt)) { no(e.type, 'a dispatch request needs an order reference, a day, and items with units above zero'); continue; }
      st.requests.set(e.requestId, { requestId: e.requestId, customerId: e.customerId, orderRef: e.orderRef.trim().slice(0, 60), wantedAt: e.wantedAt, lines: e.lines, ...(e.note?.trim() ? { note: e.note.trim().slice(0, 400) } : {}), at: raw.recordedAt, simulated: !!e.simulated });
    } else if (e.type === 'WMS_DISPATCH_DECLINED') {
      const rq = st.requests.get(e.requestId);
      if (!rq || rq.declined || st.picks.has(requestPickId(e.requestId))) { no(e.type, 'only a request still open, with no pick list, can be declined'); continue; }
      if (!e.reason?.trim()) { no(e.type, 'declining needs a reason: the customer reads it'); continue; }
      rq.declined = { at: raw.recordedAt, reason: e.reason.trim().slice(0, 300) };
    } else if (e.type === 'WMS_STOCK_COUNTED') {
      const c = st.customers.get(e.customerId);
      if (!c) { no(e.type, 'no such customer'); continue; }
      if (st.counts.has(e.countId)) { no(e.type, 'that count already exists'); continue; }
      if (!e.sku?.trim() || e.sku.length > 60 || !Number.isInteger(e.countedPallets) || e.countedPallets < 0 || e.countedPallets > 1000 || !Number.isFinite(e.countedUnits) || e.countedUnits < 0 || !Number.isFinite(e.at) || e.at > raw.recordedAt) { no(e.type, 'a count needs an item, whole counted pallets, counted units and a time not in the future'); continue; }
      let systemPallets = 0, systemUnits = 0;
      if (e.location) {
        if (!copy && !st.sites.get(c.site)?.locations.includes(e.location)) { no(e.type, `no location ${e.location} at the customer’s site`); continue; }
        const pallet = palletAt(st, c.site, e.location);
        if (pallet && (pallet.customerId !== e.customerId || pallet.sku !== e.sku.trim())) { no(e.type, `${e.location} holds ${pallet.customerId === e.customerId ? pallet.sku : 'another customer’s pallet'}, not ${e.sku.trim()}`); continue; }
        if (e.countedPallets > 1) { no(e.type, 'a location holds one pallet, so a location count is 0 or 1 pallets'); continue; }
        systemPallets = pallet ? 1 : 0;
        systemUnits = pallet?.units ?? 0;
      } else {
        const stock = fifoPallets(st, e.customerId, e.sku.trim());
        systemPallets = stock.length;
        systemUnits = stock.reduce((a, x) => a + x.units, 0);
      }
      st.counts.set(e.countId, { countId: e.countId, customerId: e.customerId, sku: e.sku.trim(), ...(e.location ? { location: e.location } : {}), countedPallets: e.countedPallets, countedUnits: e.countedUnits, systemPallets, systemUnits, by: raw.actor, at: e.at, simulated: !!e.simulated });
    } else if (e.type === 'WMS_STOCK_ADJUSTED') {
      const count = st.counts.get(e.countId);
      if (!count) { no(e.type, 'no such count'); continue; }
      if (st.adjustments.has(e.adjustmentId) || [...st.adjustments.values()].some((x) => x.countId === e.countId)) { no(e.type, 'that count already has an adjustment'); continue; }
      if (!WMS_ADJUST_REASONS.includes(e.reason)) { no(e.type, 'an adjustment needs a reason: damaged, found, miscounted or lost'); continue; }
      if (!Number.isFinite(e.at) || e.at < count.at || e.at > raw.recordedAt) { no(e.type, 'an adjustment comes after its count, not in the future'); continue; }
      const deltaPallets = count.countedPallets - count.systemPallets;
      const deltaUnits = count.countedUnits - count.systemUnits;
      if (!deltaPallets && !deltaUnits) { no(e.type, 'that count agrees with the system, so there is nothing to adjust'); continue; }
      const adj: WmsAdjustment = { adjustmentId: e.adjustmentId, countId: e.countId, customerId: count.customerId, sku: count.sku, ...(count.location ? { location: count.location } : {}), reason: e.reason, deltaPallets, deltaUnits, status: 'waiting', by: raw.actor, at: e.at, removed: [], simulated: !!e.simulated };
      if (adjustmentNeedsSecondPerson(count)) { st.adjustments.set(e.adjustmentId, adj); continue; }
      const why = applyAdjustment(st, adj, e.at);
      if (why) { no(e.type, why); continue; }
      adj.status = 'approved';
      adj.appliedAt = e.at;
      st.adjustments.set(e.adjustmentId, adj);
    } else if (e.type === 'WMS_ADJUSTMENT_APPROVED') {
      const adj = st.adjustments.get(e.adjustmentId);
      if (!adj || adj.status !== 'waiting') { no(e.type, 'no adjustment waiting for a second person under that id'); continue; }
      const count = st.counts.get(adj.countId)!;
      if (!raw.actor || raw.actor === adj.by || raw.actor === count.by) { no(e.type, 'an adjustment over the threshold waits for a second person: the counter cannot approve their own'); continue; }
      if (!Number.isFinite(e.at) || e.at < adj.at || e.at > raw.recordedAt) { no(e.type, 'an approval comes after the adjustment, not in the future'); continue; }
      const why = applyAdjustment(st, adj, e.at);
      if (why) { no(e.type, why); continue; }
      adj.status = 'approved';
      adj.approvedBy = raw.actor;
      adj.appliedAt = e.at;
    } else if (e.type === 'WMS_TASK_DONE') {
      if (!st.customers.has(e.customerId)) { no(e.type, 'no such customer'); continue; }
      if (st.tasks.has(e.taskId)) { no(e.type, 'that task already exists'); continue; }
      if (!WMS_TASK_KINDS.includes(e.kind) || !WMS_TASK_UNITS.includes(e.unit) || !Number.isFinite(e.quantity) || e.quantity <= 0 || e.quantity > 1_000_000 || !Number.isFinite(e.at) || e.at > raw.recordedAt) { no(e.type, 'a task needs a kind (kitting, labelling, repacking or other), a quantity above zero, a unit (units, cartons or pallets) and a time not in the future'); continue; }
      if (e.pickId && st.picks.get(e.pickId)?.customerId !== e.customerId) { no(e.type, 'that pick list is not this customer’s'); continue; }
      if (e.asnId && st.asns.get(e.asnId)?.customerId !== e.customerId) { no(e.type, 'that notice is not this customer’s'); continue; }
      st.tasks.set(e.taskId, { taskId: e.taskId, customerId: e.customerId, kind: e.kind, quantity: e.quantity, unit: e.unit, ...(e.pickId ? { pickId: e.pickId } : {}), ...(e.asnId ? { asnId: e.asnId } : {}), by: raw.actor, at: e.at, simulated: !!e.simulated });
    } else if (e.type === 'WMS_BILL_APPROVED') {
      const c = st.customers.get(e.customerId);
      if (!c) { no(e.type, 'no such customer'); continue; }
      if (!Number.isFinite(e.from) || !Number.isFinite(e.to) || e.to <= e.from || e.to > raw.recordedAt || !(e.totalInr >= 0)) { no(e.type, 'an approved bill needs a finished period and a total of zero or more'); continue; }
      if (e.billId !== wmsBillId(e.customerId, e.from, e.to)) { no(e.type, 'that bill id does not match its customer and period'); continue; }
      if ([...st.bills.values()].some((b) => b.customerId === e.customerId && b.from === e.from && b.to === e.to)) { no(e.type, 'that month’s bill is already approved'); continue; }
      st.bills.set(e.billId, { billId: e.billId, customerId: e.customerId, from: e.from, to: e.to, totalInr: e.totalInr, by: raw.actor, at: raw.recordedAt, simulated: !!e.simulated });
    }
  }
  return st;
}

/** Why the rules would refuse this event if it were written now, or null. A screen asks before it writes, so a person is
 *  told the reason instead of an event being kept that changes nothing. The rules above still decide on every reading. */
export function wmsRefusal(events: readonly KernelEvent[], ev: WmsEvent, now: number, actor = ''): string | null {
  const last = events.reduce((m, e) => (e.type.startsWith('WMS_') && e.recordedAt > m ? e.recordedAt : m), 0);
  const at = Math.max(now, last + 1);
  const next = { ...ev, id: 'wms-check', aggregateId: '_wms', shipmentId: '_wms', occurredAt: at, recordedAt: at, source: 'manual', actor } as unknown as KernelEvent;
  const st = projectWms([...events, next]);
  const refused = st.refused[st.refused.length - 1];
  return refused && refused.at === at ? refused.reason : null;
}
/** The write key of a warehouse event, so a repeated write is the same fact (rule 1) while a location, a notice or a site
 *  used again later is a new one: a putaway carries how many of that item were already away, a pick the time its pallet
 *  was put there. */
export function wmsKey(st: WmsState, ev: WmsEvent, now: number): string {
  switch (ev.type) {
    case 'WMS_SITE_SET':
    case 'WMS_DOCK_SETUP_SET':
      return `${ev.site}:${now}`;
    case 'WMS_CUSTOMER_SET':
      return `${ev.customerId}:${now}`;
    case 'WMS_ASN_SET':
      return st.asns.has(ev.asnId) ? `${ev.asnId}:${now}` : ev.asnId;
    case 'WMS_PICK_LIST_SET':
      return st.picks.has(ev.pickId) ? `${ev.pickId}:${now}` : ev.pickId;
    case 'WMS_PUTAWAY':
      return `${ev.asnId}:${ev.sku}:${ev.location}:${st.asns.get(ev.asnId)?.putAway[ev.sku] ?? 0}`;
    case 'WMS_PICKED': {
      const site = st.customers.get(st.picks.get(ev.pickId)?.customerId ?? '')?.site ?? '';
      return `${ev.pickId}:${ev.location}:${palletAt(st, site, ev.location)?.at ?? 0}`;
    }
    case 'WMS_RECEIVED':
      return `${ev.asnId}:received`;
    case 'WMS_DISPATCHED':
      return `${ev.pickId}:dispatched`;
    case 'WMS_TRUCK_GATE':
      return `${ev.slotId}:${ev.stage}`;
    case 'WMS_SLOT_BOOKED': {
      const times = st.slots.get(ev.slotId)?.times ?? 0;
      return times ? `${ev.slotId}:${times + 1}` : ev.slotId;
    }
    case 'WMS_SLOT_CANCELLED':
      return `${ev.slotId}:cancelled:${st.slots.get(ev.slotId)?.times ?? 1}`;
    case 'WMS_CARRIER_LINK_SET':
      return ev.linkId;
    case 'WMS_DISPATCH_REQUESTED':
      return ev.requestId;
    case 'WMS_DISPATCH_DECLINED':
      return `${ev.requestId}:declined`;
    case 'WMS_STOCK_COUNTED':
      return ev.countId;
    case 'WMS_STOCK_ADJUSTED':
      return ev.adjustmentId;
    case 'WMS_ADJUSTMENT_APPROVED':
      return `${ev.adjustmentId}:approved`;
    case 'WMS_TASK_DONE':
      return ev.taskId;
    case 'WMS_BILL_APPROVED':
      return ev.billId;
  }
}

/** Per-item storage rates typed one to a line, as "item, rate". A line that is not one is named, never skipped. */
export function skuRatesFrom(text: string): WmsSkuRate[] {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^(.+?)[,;\t]\s*(\d+(?:\.\d+)?)$/.exec(l);
    if (!m) throw new Error(`Write each item rate as item, rate: "${l.slice(0, 60)}" is not.`);
    return { sku: m[1].trim(), storagePalletDayInr: Number(m[2]) };
  });
}

export function taskRatesFrom(text: string): WmsTaskRate[] {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^(kitting|labelling|repacking|other)[,;\t]\s*(units|cartons|pallets)[,;\t]\s*(\d+(?:\.\d+)?)$/.exec(l.toLowerCase());
    if (!m) throw new Error(`Write each task rate as kind, unit, rate (kitting, units, 12): "${l.slice(0, 60)}" is not.`);
    return { kind: m[1] as WmsTaskKind, unit: m[2] as WmsTaskUnit, rateInr: Number(m[3]) };
  });
}

/** Whether a notice (receiving) or pick list (dispatch) exists and belongs to that customer. */
function slotRefOk(st: WmsState, customerId: string, kind: WmsSlotKind, refId: string): boolean {
  return kind === 'receiving' ? st.asns.get(refId)?.customerId === customerId : kind === 'dispatch' ? st.picks.get(refId)?.customerId === customerId : false;
}
/** The warehouse's slots as docks.ts appointments, so its booking rules (bookErrors, freeSlot) decide. */
export function dockStateOf(st: WmsState): DockState {
  return {
    setup: new Map([...st.dockSetup.values()].map((s) => [s.site, { site: s.site, docks: s.docks, slotMin: s.slotMin, openFrom: s.openFrom, openTo: s.openTo, freeH: s.freeH }])),
    appts: [...st.slots.values()].map((x) => ({ id: x.slotId, site: x.site, dock: x.dock, start: x.start, sid: x.refId, ref: x.refId, end: x.end, status: x.status === 'cancelled' ? 'cancelled' as const : x.status === 'released' ? 'done' as const : x.status === 'on dock' ? 'on dock' as const : x.status === 'arrived' ? 'arrived' as const : 'booked' as const, by: x.bookedBy, moves: 0, willMiss: false })),
    hasSample: [...st.slots.values()].some((x) => x.simulated),
  };
}
const slug = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
/** A slot's deterministic id: the same notice or pick list, dock and start is the same booking (rule 1). */
export const wmsSlotId = (kind: WmsSlotKind, refId: string, dock: number, start: number) => `slot-${kind}-${refId}-${dock}-${start}`;
/** A carrier link offer's deterministic id. Practice only: a real link's token is minted and checked by a
 *  server route with a database rule (the code session's part), never derived in the page. */
export const carrierLinkId = (kind: WmsSlotKind, refId: string, carrier: string) => `docklink-${kind}-${refId}-${slug(carrier)}`;
/** The page a carrier opens; the token goes after the # so it never reaches a server log, as the driver,
 *  tender and rate links do. */
export const carrierLinkUrl = (origin: string, linkId: string) => `${origin.replace(/\/+$/, '')}/dock.html#t=${linkId}`;
/** Offer a practice carrier a booking link for a notice or pick list. Payload for `record()`. */
export function carrierLinkFor(st: WmsState, o: { customerId: string; kind: WmsSlotKind; refId: string; carrier: string; expiresAt: number; simulated?: boolean }): WmsEvent {
  if (!o.simulated) throw new Error('Carrier booking links here are practice only; a real link needs the server route and database rule.');
  if (!slotRefOk(st, o.customerId, o.kind, o.refId)) throw new Error('That notice or pick list is not this customer’s.');
  if (!o.carrier.trim()) throw new Error('A carrier link needs a carrier.');
  return { type: 'WMS_CARRIER_LINK_SET', linkId: carrierLinkId(o.kind, o.refId, o.carrier), customerId: o.customerId, kind: o.kind, refId: o.refId, carrier: o.carrier.trim(), expiresAt: o.expiresAt, simulated: true };
}
/** Book the first free dock slot at or after `from` for a notice or pick list, by the dock rules in docks.ts.
 *  Payload for `record()`; refused here, with the reason, rather than invented (rule 7). */
export function bookWmsSlot(st: WmsState, o: { customerId: string; kind: WmsSlotKind; refId: string; carrier: string; truckRef?: string; from: number; bookedBy?: 'warehouse' | 'carrier-link'; linkId?: string; simulated?: boolean }): WmsEvent {
  const c = st.customers.get(o.customerId);
  if (!c || !slotRefOk(st, o.customerId, o.kind, o.refId)) throw new Error('That notice or pick list is not this customer’s.');
  if (!o.carrier.trim()) throw new Error('A slot needs a carrier.');
  if (!st.dockSetup.has(c.site)) throw new Error('This site has no docks set up.');
  const free = freeSlot(dockStateOf(st), c.site, o.from);
  if (!free) throw new Error('No free dock slot in the next two weeks.');
  const errors = bookErrors(dockStateOf(st), { site: c.site, dock: free.dock, start: free.start, sid: o.refId });
  if (errors.length) throw new Error(errors[0]);
  return { type: 'WMS_SLOT_BOOKED', slotId: wmsSlotId(o.kind, o.refId, free.dock, free.start), site: c.site, customerId: o.customerId, kind: o.kind, refId: o.refId, carrier: o.carrier.trim(), ...(o.truckRef?.trim() ? { truckRef: o.truckRef.trim() } : {}), dock: free.dock, start: free.start, bookedBy: o.bookedBy ?? 'warehouse', ...(o.linkId ? { linkId: o.linkId } : {}), ...(o.simulated ? { simulated: true } : {}) };
}
/** The live slot for a notice or pick list, if it has one. */
export const liveSlotFor = (st: WmsState, kind: WmsSlotKind, refId: string) => [...st.slots.values()].find((x) => x.kind === kind && x.refId === refId && x.status !== 'cancelled' && x.status !== 'released');
/** The yard at a site: the warehouse's own trucks by where they are, and the spots they wait in. */
export function yardView(st: WmsState, site: string) {
  const trucks = [...st.slots.values()].filter((x) => x.site === site && x.status !== 'cancelled').sort((a, b) => a.start - b.start || a.dock - b.dock);
  const count = (status: WmsSlot['status']) => trucks.filter((x) => x.status === status).length;
  return { site, yardSpots: st.dockSetup.get(site)?.yardSpots ?? 0, trucks, booked: count('booked'), waiting: count('arrived'), onDock: count('on dock'), released: count('released') };
}

/** A customer's stored pallets of one item, oldest putaway first (location breaks a tie, so the order is fixed). */
export function fifoPallets(st: WmsState, customerId: string, sku: string): WmsPallet[] {
  return [...st.pallets.values()].filter((x) => x.customerId === customerId && x.sku === sku).sort((a, b) => a.at - b.at || a.location.localeCompare(b.location));
}
/** A pick list made from an order's lines (`orders.ts`): whole pallets, rounded up from the units asked for at the
 *  units a stored pallet of that item holds. An item with nothing stored asks for no pallets and shows as short.
 *  The id is the order's, so making the same list twice is the same fact (rule 1). Payload for `record()`. */
export function pickListFromOrder(order: Pick<Order, 'id' | 'ref' | 'lines'>, customerId: string, st: WmsState, simulated = false): WmsEvent {
  const units = new Map<string, number>();
  for (const l of order.lines) {
    if (!l.sku?.trim() || !(l.qty > 0)) throw new Error('An order line needs an item and a quantity above zero to pick from.');
    units.set(l.sku, (units.get(l.sku) ?? 0) + l.qty);
  }
  if (!units.size) throw new Error('That order has no lines to pick.');
  const lines = [...units.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([sku, qty]) => {
    const per = fifoPallets(st, customerId, sku)[0]?.units ?? 0;
    return { sku, pallets: per > 0 ? Math.ceil(qty / per) : 0, units: qty };
  });
  return { type: 'WMS_PICK_LIST_SET', pickId: `pick-${order.id}`, customerId, orderRef: order.ref, lines, ...(simulated ? { simulated: true } : {}) };
}
/** The next pallet to pick for a list: the oldest stored pallet of the first item still short, or null. */
export function nextPick(st: WmsState, pickId: string): WmsPallet | null {
  const pk = st.picks.get(pickId);
  if (!pk || pk.status === 'dispatched' || pk.status === 'picked') return null;
  for (const sku of [...new Set(pk.lines.map((l) => l.sku))]) {
    if (pk.picked.filter((x) => x.sku === sku).length >= sum(pk.lines, sku, 'pallets')) continue;
    const next = fifoPallets(st, pk.customerId, sku)[0];
    if (next) return next;
  }
  return null;
}
/** Where a pick list cannot be filled from stock: pallets asked for, picked and stored, by item. */
export function pickShortfall(st: WmsState, pk: WmsPick): { sku: string; asked: number; picked: number; stored: number }[] {
  return [...new Set(pk.lines.map((l) => l.sku))]
    .map((sku) => ({ sku, asked: sum(pk.lines, sku, 'pallets'), picked: pk.picked.filter((x) => x.sku === sku).length, stored: fifoPallets(st, pk.customerId, sku).length }))
    .filter((x) => x.picked + x.stored < x.asked || (x.asked === 0 && sum(pk.lines, x.sku, 'units') > 0));
}
/** A practice order for a customer, from what it has stored: two pallets' worth of its most-stored item (one if
 *  that is all there is). Sandbox only, like the rest of the practice warehouse (rule 6). */
export function practicePickOrder(st: WmsState, customerId: string): Pick<Order, 'id' | 'ref' | 'lines'> {
  const c = st.customers.get(customerId);
  if (!c?.simulated) throw new Error('Practice orders are for practice customers in the sandbox only.');
  const bySku = new Map<string, WmsPallet[]>();
  for (const x of stockOf(st, customerId)) bySku.set(x.sku, [...(bySku.get(x.sku) ?? []), x]);
  const [sku, pallets] = [...bySku.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0] ?? [];
  if (!sku || !pallets?.length) throw new Error('That customer has nothing stored to pick.');
  const n = [...st.picks.values()].filter((x) => x.customerId === customerId).length + 1;
  const per = fifoPallets(st, customerId, sku)[0].units;
  return {
    id: `practice-${customerId}-${n}`,
    ref: `PRACTICE-ORDER-${customerId.replace(/^wc-/, '').toUpperCase()}-${n}`,
    lines: [{ sku, description: `${sku} (practice)`, qty: per * Math.min(2, pallets.length), weightKg: 0, volumeCbm: 0 }],
  };
}

/** What was received against a notice that differs from it, by item. */
export function asnDifferences(a: WmsAsn): { sku: string; expected: number; received: number }[] {
  if (!a.received) return [];
  const skus = [...new Set([...a.lines, ...a.received.lines].map((l) => l.sku))].sort();
  return skus.map((sku) => ({ sku, expected: sum(a.lines, sku, 'pallets'), received: sum(a.received!.lines, sku, 'pallets') })).filter((d) => d.expected !== d.received);
}
export type NoticeQueue = 'attention' | 'expected' | 'received' | 'stored' | 'all';
/** The portal notices list by queue (#2032): needs attention is a notice whose received pallets differ
 *  from what it said was coming, by the same differences each row states; the three status queues
 *  partition the list, so filter and rows never disagree. */
export function filterNotices<T extends { status: WmsAsn['status']; differences: readonly unknown[] }>(list: readonly T[], queue: NoticeQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'attention') return list.filter((n) => n.differences.length > 0);
  return list.filter((n) => n.status === queue);
}
/** Pallets received and not yet put away, per notice and item. */
export function atDock(st: WmsState, customerId?: string): { asnId: string; customerId: string; sku: string; pallets: number }[] {
  const out: { asnId: string; customerId: string; sku: string; pallets: number }[] = [];
  for (const a of st.asns.values()) {
    if (!a.received || (customerId && a.customerId !== customerId)) continue;
    for (const sku of [...new Set(a.received.lines.map((l) => l.sku))]) {
      const left = sum(a.received.lines, sku, 'pallets') - (a.putAway[sku] ?? 0);
      if (left > 0) out.push({ asnId: a.asnId, customerId: a.customerId, sku, pallets: left });
    }
  }
  return out;
}
/** An empty location for a customer's pallet: next to its own pallets where there is room, else the first empty one. */
export function suggestLocation(st: WmsState, customerId: string): string | null {
  const c = st.customers.get(customerId);
  const site = c && st.sites.get(c.site);
  if (!site) return null;
  const own = [...st.pallets.values()].filter((p) => p.customerId === customerId && p.site === c.site).map((p) => p.location.slice(0, 3));
  const aisle = own.length ? own.sort((x, y) => own.filter((v) => v === y).length - own.filter((v) => v === x).length)[0] : null;
  const empty = site.locations.filter((l) => !palletAt(st, c.site, l));
  // A location a pick has freed is empty, but events written in one batch apply putaways before picks, so
  // suggesting it would be refused as still occupied when the batch is read back. Prefer a location no pick
  // has freed; reuse a freed one only when nothing else is empty.
  const freed = new Set([...st.picks.values()].flatMap((pk) => pk.picked.filter((x) => x.site === c.site).map((x) => x.location)));
  const fresh = empty.filter((l) => !freed.has(l));
  const pool = fresh.length ? fresh : empty;
  return (aisle && pool.find((l) => l.startsWith(aisle))) || pool[0] || null;
}
/** A customer's stock: pallets and units per item and location. */
export function stockOf(st: WmsState, customerId: string) {
  return [...st.pallets.values()].filter((p) => p.customerId === customerId).sort((a, b) => a.sku.localeCompare(b.sku) || a.location.localeCompare(b.location));
}

const dayStart = (t: number) => Math.floor(t / D) * D;
export interface WmsBillLine {
  what: 'storage' | 'inbound' | 'outbound' | 'task' | 'minimum';
  label: string;
  qty: number;
  unit: string;
  rateInr: number;
  amountInr: number;
}
export interface WmsBill {
  customerId: string;
  from: number;
  to: number;
  lines: WmsBillLine[];
  totalInr: number;
  draft: true;
  simulated: boolean;
  /** set on a monthly bill: the cut-off day it ran to and the minimum it was topped up to, where one is set */
  cutoffDay?: number;
  monthlyMinimumInr?: number;
}
export type BillLineQueue = 'storage' | 'handling' | 'task' | 'minimum' | 'all';
/** The warehouse bill line list by queue (#2036): handling is receiving and putaway plus picking and
 *  dispatch, by the same `what` kind each line states; the four kind queues partition the lines, so
 *  filter and rows never disagree. The bill total is the whole bill, whatever queue is shown. */
export function filterBillLines<T extends { what: WmsBillLine['what'] }>(list: readonly T[], queue: BillLineQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'handling') return list.filter((l) => l.what === 'inbound' || l.what === 'outbound');
  return list.filter((l) => l.what === queue);
}
/** Pallet-days a customer had in storage over [from, to), by item: each day’s pallets in locations at the end of
 *  the day, and picked pallets waiting to leave (storage stops on dispatch, not on picking). */
export function palletDaysBySku(events: readonly KernelEvent[], customerId: string, from: number, to: number): Map<string, number> {
  return palletDaysOf(projectWms(events), customerId, from, to);
}
/** The same from one reading of the log: each pallet counts from its putaway until its list is dispatched. */
function palletDaysOf(st: WmsState, customerId: string, from: number, to: number): Map<string, number> {
  const bySku = new Map<string, number>();
  const stays = [
    ...[...st.pallets.values()].filter((x) => x.customerId === customerId).map((x) => ({ sku: x.sku, in: x.at, out: Infinity })),
    ...[...st.picks.values()].filter((pk) => pk.customerId === customerId).flatMap((pk) => pk.picked.map((x) => ({ sku: x.sku, in: x.at, out: pk.dispatched?.at ?? Infinity }))),
    ...[...st.adjustments.values()].filter((a) => a.customerId === customerId && a.appliedAt !== undefined).flatMap((a) => a.removed.map((x) => ({ sku: x.sku, in: x.at, out: a.appliedAt! }))),
  ];
  for (let d = dayStart(from); d < to; d += D) {
    const end = Math.min(d + D, to) - 1;
    if (end < from) continue;
    for (const x of stays) if (x.in <= end && x.out > end) bySku.set(x.sku, (bySku.get(x.sku) ?? 0) + 1);
  }
  return bySku;
}
/** Pallet-days a customer had in storage over [from, to). */
export function palletDays(events: readonly KernelEvent[], customerId: string, from: number, to: number): number {
  return [...palletDaysBySku(events, customerId, from, to).values()].reduce((a, n) => a + n, 0);
}
const r2 = (x: number) => Math.round(x * 100) / 100;
function billFor(events: readonly KernelEvent[], customerId: string, from: number, to: number, monthly: boolean, log: WmsLog): WmsBill {
  const st = projectWms(events, Infinity, log);
  const c = st.customers.get(customerId);
  if (!c) throw new Error('No such warehouse customer.');
  const bySku = palletDaysOf(st, customerId, from, to);
  const rateOf = (sku: string) => c.skuStorageRates.find((r) => r.sku === sku)?.storagePalletDayInr ?? c.storagePalletDayInr;
  const storage: WmsBillLine[] = [...bySku.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([sku, qty]) => ({ what: 'storage' as const, label: `Storage ${sku}`, qty, unit: 'pallet-days', rateInr: rateOf(sku), amountInr: r2(qty * rateOf(sku)) }));
  if (!storage.length) storage.push({ what: 'storage', label: 'Storage', qty: 0, unit: 'pallet-days', rateInr: c.storagePalletDayInr, amountInr: 0 });
  const inPallets = [...st.asns.values()].filter((a) => a.customerId === customerId && a.received && a.received.at >= from && a.received.at < to).reduce((n, a) => n + a.received!.lines.reduce((m, l) => m + l.pallets, 0), 0);
  const outPallets = [...st.picks.values()].filter((pk) => pk.customerId === customerId && pk.dispatched && pk.dispatched.at >= from && pk.dispatched.at < to).reduce((n, pk) => n + pk.picked.length, 0);
  const taskGroups = new Map<string, { kind: WmsTaskKind; unit: WmsTaskUnit; qty: number }>();
  for (const t of st.tasks.values()) {
    if (t.customerId !== customerId || t.at < from || t.at >= to) continue;
    const g = taskGroups.get(`${t.kind}|${t.unit}`) ?? { kind: t.kind, unit: t.unit, qty: 0 };
    g.qty += t.quantity;
    taskGroups.set(`${t.kind}|${t.unit}`, g);
  }
  const taskLines: WmsBillLine[] = [...taskGroups.values()]
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.unit.localeCompare(b.unit))
    .map((g) => {
      const rateInr = c.taskRates.find((r) => r.kind === g.kind && r.unit === g.unit)?.rateInr ?? 0;
      return { what: 'task' as const, label: `${g.kind[0].toUpperCase()}${g.kind.slice(1)}`, qty: g.qty, unit: g.unit, rateInr, amountInr: r2(g.qty * rateInr) };
    });
  const lines: WmsBillLine[] = [
    ...storage,
    ...taskLines,
    { what: 'inbound', label: 'Receiving and putaway', qty: inPallets, unit: 'pallets', rateInr: c.inboundPalletInr, amountInr: r2(inPallets * c.inboundPalletInr) },
    { what: 'outbound', label: 'Picking and dispatch', qty: outPallets, unit: 'pallets', rateInr: c.inboundPalletInr, amountInr: r2(outPallets * c.inboundPalletInr) },
  ];
  const beforeMinimum = r2(lines.reduce((a, l) => a + l.amountInr, 0));
  // practice data is written all at once, so its customers have no setup date to go by
  if (monthly && c.monthlyMinimumInr > beforeMinimum && (c.simulated || c.since < to))
    lines.push({ what: 'minimum', label: 'Minimum monthly charge top-up', qty: 1, unit: 'month', rateInr: r2(c.monthlyMinimumInr - beforeMinimum), amountInr: r2(c.monthlyMinimumInr - beforeMinimum) });
  return {
    customerId,
    from,
    to,
    lines,
    totalInr: r2(lines.reduce((a, l) => a + l.amountInr, 0)),
    draft: true,
    simulated: c.simulated,
    ...(monthly ? { cutoffDay: c.cutoffDay, monthlyMinimumInr: c.monthlyMinimumInr } : {}),
  };
}
/** A customer’s draft bill for [from, to): storage by pallet-day at the per-item rate where one is set, else the
 *  base rate, and handling by pallet received and by pallet dispatched at the handling rate. No minimum: that is
 *  a monthly term, applied by `wmsMonthlyBill`. */
export function wmsBill(events: readonly KernelEvent[], customerId: string, from: number, to: number, log: WmsLog = 'team'): WmsBill {
  return billFor(events, customerId, from, to, false, log);
}
/** The most recent completed monthly period at `at` for a cut-off day: [the cut-off day a month before, the
 *  cut-off day], in UTC. A cut-off of 1 is the calendar month just ended. */
export function wmsMonthPeriod(at: number, cutoffDay: number): { from: number; to: number } {
  const day = Math.min(28, Math.max(1, Math.trunc(cutoffDay) || 1));
  const d = new Date(at);
  let to = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), day);
  if (to > at) to = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, day);
  const end = new Date(to);
  return { from: Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, day), to };
}
/** A customer’s monthly draft bill: the most recent completed month to its cut-off day, topped up to its minimum
 *  monthly charge where storage and handling come to less. The bill a person approves. */
export function wmsMonthlyBill(events: readonly KernelEvent[], customerId: string, at: number, log: WmsLog = 'team'): WmsBill {
  const c = projectWms(events, Infinity, log).customers.get(customerId);
  if (!c) throw new Error('No such warehouse customer.');
  const { from, to } = wmsMonthPeriod(at, c.cutoffDay);
  return billFor(events, customerId, from, to, true, log);
}
/** A monthly bill’s deterministic id: the same customer and period is the same bill, approved once (rule 1). */
export const wmsBillId = (customerId: string, from: number, to: number) => `wmsbill-${customerId}-${from}-${to}`;
/** Approve a monthly bill. Payload for `record()`; the client invoice it becomes is still a draft (rule 4). */
export function approveWmsBill(bill: WmsBill): WmsEvent {
  if (bill.cutoffDay === undefined) throw new Error('Only a monthly bill, to the customer’s cut-off day, is approved.');
  return { type: 'WMS_BILL_APPROVED', billId: wmsBillId(bill.customerId, bill.from, bill.to), customerId: bill.customerId, from: bill.from, to: bill.to, totalInr: bill.totalInr, ...(bill.simulated ? { simulated: true } : {}) };
}
/** The SAC code of a warehouse bill’s client invoice line: storage and warehousing. */
export const WMS_SAC = '996729';
/** An approved monthly bill as one client invoice line (SAC 996729), for `draftInvoice`’s extra lines. The
 *  amount is what the customer is charged, before GST; no cost or margin is on it (rule 11). */
export function wmsInvoiceLine(bill: WmsBill, customerName: string): InvoiceLineOut {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const parts = bill.lines.filter((l) => l.amountInr > 0).map((l) => `${l.label} ${l.qty.toLocaleString('en-IN')} ${l.unit} at ₹${l.rateInr.toLocaleString('en-IN')}`);
  return {
    shipmentId: wmsBillId(bill.customerId, bill.from, bill.to),
    ref: `Warehouse ${day(bill.from)} to ${day(bill.to - D)}`,
    deliveredAt: bill.to - 1,
    amountInr: bill.totalInr,
    how: `Storage and warehousing for ${customerName}, monthly bill to the cut-off day${bill.simulated ? ' (practice, simulated)' : ''}: ${parts.join('; ') || 'minimum monthly charge'}. Approved warehouse bill; this invoice is a draft and is not sent.`,
    sac: WMS_SAC,
    road: false,
  };
}

/** Everything a warehouse customer may see: its own stock, notices, requests, pick lists, dock slots, approved stock adjustments and draft bill.
 *  Nothing of others. The portal gives the client-safe copy it can read; the warehouse, its own log. */
export function customerView(events: readonly KernelEvent[], customerId: string, from: number, to: number, log: WmsLog = 'team') {
  const st = projectWms(events, Infinity, log);
  const c = st.customers.get(customerId);
  if (!c) throw new Error('No such warehouse customer.');
  return {
    customer: { id: c.id, name: c.name },
    stock: stockOf(st, customerId).map(({ location, sku, units, at }) => ({ location, sku, units, since: at })),
    notices: [...st.asns.values()].filter((a) => a.customerId === customerId).map((a) => ({ ref: a.ref, expectedAt: a.expectedAt, lines: a.lines, from: a.from, status: a.status, differences: asnDifferences(a) })),
    requests: [...st.requests.values()].filter((x) => x.customerId === customerId).sort((a, b) => b.at - a.at).map((x) => ({ id: x.requestId, orderRef: x.orderRef, wantedAt: x.wantedAt, lines: x.lines, status: requestStatus(st, x), ...(x.declined ? { reason: x.declined.reason } : {}) })),
    pickLists: [...st.picks.values()].filter((pk) => pk.customerId === customerId).map((pk) => ({
      orderRef: pk.orderRef,
      status: pk.status,
      lines: pk.lines,
      pickedPallets: pk.picked.length,
      ...(pk.dispatched ? { shipmentRef: pk.dispatched.shipmentRef, dispatchedAt: pk.dispatched.at } : {}),
    })),
    dockSlots: [...st.slots.values()].filter((x) => x.customerId === customerId && x.status !== 'cancelled').sort((a, b) => a.start - b.start).map((x) => ({ kind: x.kind, ref: x.kind === 'receiving' ? st.asns.get(x.refId)?.ref : st.picks.get(x.refId)?.orderRef, carrier: x.carrier, dock: x.dock, start: x.start, status: x.status })),
    adjustments: [...st.adjustments.values()].filter((a) => a.customerId === customerId && a.status === 'approved').sort((a, b) => (a.appliedAt ?? 0) - (b.appliedAt ?? 0)).map((a) => ({ sku: a.sku, ...(a.location ? { location: a.location } : {}), deltaPallets: a.deltaPallets, deltaUnits: a.deltaUnits, reason: a.reason, at: a.appliedAt })),
    tasks: [...st.tasks.values()].filter((t) => t.customerId === customerId).sort((a, b) => a.at - b.at).map((t) => ({ kind: t.kind, quantity: t.quantity, unit: t.unit, at: t.at })),
    bill: wmsBill(events, customerId, from, to, log),
    approvedBills: [...st.bills.values()].filter((b) => b.customerId === customerId).sort((a, b) => a.from - b.from).map((b) => ({ from: b.from, to: b.to, totalInr: b.totalInr })),
  };
}

/** Practice data for the sandbox: one site and two made-up customers with notices received, put away and still
 *  expected over the last three weeks. Refuses outside the sandbox (rule 6). Payloads for `record()`. */
export function sampleWms(o: { canSimulate: boolean; now: number }): WmsEvent[] {
  if (!o.canSimulate) throw new Error('Practice warehouse data is for the sandbox only.');
  const site = 'PRACTICE-WH-BHW';
  const ev: WmsEvent[] = [
    { type: 'WMS_SITE_SET', site, aisles: 2, bays: 10, levels: 3, simulated: true },
    { type: 'WMS_CUSTOMER_SET', customerId: 'wc-lumen', name: 'Lumen Home (practice)', site, storagePalletDayInr: 28, inboundPalletInr: 150, monthlyMinimumInr: 6000, cutoffDay: 20, skuStorageRates: [{ sku: 'LAMP-200', storagePalletDayInr: 34 }, { sku: 'SOFA-3S', storagePalletDayInr: 60 }], taskRates: [{ kind: 'kitting', unit: 'units', rateInr: 15 }, { kind: 'labelling', unit: 'units', rateInr: 4 }], gstState: '27', simulated: true },
    { type: 'WMS_CUSTOMER_SET', customerId: 'wc-kiran', name: 'Kiran Foods (practice)', site, storagePalletDayInr: 32, inboundPalletInr: 120, monthlyMinimumInr: 4000, cutoffDay: 20, skuStorageRates: [{ sku: 'RICE-25KG', storagePalletDayInr: 36 }], taskRates: [{ kind: 'kitting', unit: 'units', rateInr: 12 }, { kind: 'labelling', unit: 'units', rateInr: 3 }, { kind: 'repacking', unit: 'cartons', rateInr: 45 }], gstState: '29', simulated: true },
  ];
  const day0 = dayStart(o.now);
  // the bill covers the most recent completed period (cut-off day 20): the oldest receipt is at least five days before
  // its end, so the bill has storage on it whatever day the practice warehouse is loaded
  const billTo = wmsMonthPeriod(o.now, 20).to;
  const oldest = (ago: number) => Math.max(ago, Math.round((day0 - billTo) / D) + 5);
  const plan = [
    { c: 'wc-lumen', aisle: 1, notices: [{ ago: oldest(20), lines: [{ sku: 'LAMP-200', pallets: 4, units: 160 }, { sku: 'RUG-140', pallets: 2, units: 40 }] }, { ago: 9, lines: [{ sku: 'LAMP-200', pallets: 3, units: 120 }], short: 1 }, { ago: -2, lines: [{ sku: 'SOFA-3S', pallets: 5, units: 10 }] }] },
    { c: 'wc-kiran', aisle: 2, notices: [{ ago: oldest(15), lines: [{ sku: 'RICE-25KG', pallets: 6, units: 240 }] }, { ago: 4, lines: [{ sku: 'OIL-15L', pallets: 3, units: 180 }, { sku: 'RICE-25KG', pallets: 2, units: 80 }] }, { ago: -1, lines: [{ sku: 'DAL-30KG', pallets: 4, units: 160 }] }] },
  ];
  for (const p of plan) {
    let slot = 0;
    p.notices.forEach((n, i) => {
      const asnId = `asn-${p.c}-${i + 1}`;
      const expectedAt = day0 - n.ago * D + 10 * 3600_000;
      ev.push({ type: 'WMS_ASN_SET', asnId, customerId: p.c, ref: `PRACTICE-ASN-${p.c.slice(3).toUpperCase()}-${i + 1}`, expectedAt, lines: n.lines, simulated: true });
      if (n.ago <= 0) return; // still expected
      const at = expectedAt + 2 * 3600_000;
      const counted = n.lines.map((l, j) => (j === 0 && n.short ? { ...l, pallets: l.pallets - n.short, units: Math.round((l.units * (l.pallets - n.short)) / l.pallets) } : l));
      ev.push({ type: 'WMS_RECEIVED', asnId, at, lines: counted, ...(n.short ? { note: 'Practice: one pallet short on arrival' } : {}) });
      // the most recent receipt keeps two pallets at the dock to put away
      const keep = i === p.notices.length - 2 ? 2 : 0;
      const all = counted.flatMap((l) => Array.from({ length: l.pallets }, () => l.sku));
      all.slice(0, all.length - keep).forEach((sku, k) => {
        slot++;
        ev.push({ type: 'WMS_PUTAWAY', asnId, sku, location: loc(p.aisle, Math.ceil(slot / 3), ((slot - 1) % 3) + 1), at: at + (k + 1) * 600_000 });
      });
    });
  }
  // outbound, so the screen opens with both ends of the story: one order picked oldest-first and dispatched five
  // days ago (storage stopped then, handling out on the bill), and one pick list still open
  ev.push(
    { type: 'WMS_PICK_LIST_SET', pickId: 'pick-practice-wc-lumen-1', customerId: 'wc-lumen', orderRef: 'PRACTICE-ORDER-LUMEN-1', lines: [{ sku: 'LAMP-200', pallets: 2, units: 80 }], simulated: true },
    { type: 'WMS_PICKED', pickId: 'pick-practice-wc-lumen-1', sku: 'LAMP-200', location: 'A01-01-1', at: day0 - 6 * D + 10 * 3600_000 },
    { type: 'WMS_PICKED', pickId: 'pick-practice-wc-lumen-1', sku: 'LAMP-200', location: 'A01-01-2', at: day0 - 6 * D + 10 * 3600_000 + 600_000 },
    { type: 'WMS_DISPATCHED', pickId: 'pick-practice-wc-lumen-1', shipmentRef: 'PRACTICE-SHP-LUMEN-1', at: day0 - 5 * D + 10 * 3600_000 },
    { type: 'WMS_PICK_LIST_SET', pickId: 'pick-practice-wc-kiran-1', customerId: 'wc-kiran', orderRef: 'PRACTICE-ORDER-KIRAN-1', lines: [{ sku: 'RICE-25KG', pallets: 2, units: 80 }], simulated: true },
  );
  // value-added work inside the most recent completed bill period (cut-off day 20), so it is on the
  // monthly bill whatever day the practice warehouse is loaded, not fixed days before today
  ev.push(
    { type: 'WMS_TASK_DONE', taskId: 'task-practice-kiran-kitting-1', customerId: 'wc-kiran', kind: 'kitting', quantity: 40, unit: 'units', pickId: 'pick-practice-wc-kiran-1', at: billTo - 3 * D + 11 * 3600_000, simulated: true },
    { type: 'WMS_TASK_DONE', taskId: 'task-practice-kiran-kitting-2', customerId: 'wc-kiran', kind: 'kitting', quantity: 25, unit: 'units', at: billTo - 2 * D + 11 * 3600_000, simulated: true },
    { type: 'WMS_TASK_DONE', taskId: 'task-practice-kiran-labelling-1', customerId: 'wc-kiran', kind: 'labelling', quantity: 100, unit: 'units', at: billTo - 1 * D + 11 * 3600_000, simulated: true },
  );
  // docks and yard: a setup, a carrier-link booking for a notice still expected, a dispatch slot for the open
  // pick list, one truck waiting in the yard today and the dispatched order's truck already released
  const slot = (kind: WmsSlotKind, refId: string, customerId: string, carrier: string, dock: number, start: number, bookedBy: 'warehouse' | 'carrier-link', linkId?: string): WmsEvent => ({ type: 'WMS_SLOT_BOOKED', slotId: wmsSlotId(kind, refId, dock, start), site, customerId, kind, refId, carrier, dock, start, bookedBy, ...(linkId ? { linkId } : {}), simulated: true });
  const lumenLink = carrierLinkId('receiving', 'asn-wc-lumen-3', 'Practice Freight (practice)');
  ev.push(
    { type: 'WMS_DOCK_SETUP_SET', site, docks: 3, slotMin: 60, openFrom: 8, openTo: 18, freeH: 2, yardSpots: 6, simulated: true },
    { type: 'WMS_CARRIER_LINK_SET', linkId: lumenLink, customerId: 'wc-lumen', kind: 'receiving', refId: 'asn-wc-lumen-3', carrier: 'Practice Freight (practice)', expiresAt: day0 + 3 * D, simulated: true },
    slot('receiving', 'asn-wc-lumen-3', 'wc-lumen', 'Practice Freight (practice)', 1, day0 + 2 * D + 10 * 3600_000, 'carrier-link', lumenLink),
    slot('dispatch', 'pick-practice-wc-kiran-1', 'wc-kiran', 'Practice Freight (practice)', 2, day0 + D + 11 * 3600_000, 'warehouse'),
    slot('receiving', 'asn-wc-kiran-3', 'wc-kiran', 'Practice Freight (practice)', 3, day0 + 12 * 3600_000, 'warehouse'),
    { type: 'WMS_TRUCK_GATE', slotId: wmsSlotId('receiving', 'asn-wc-kiran-3', 3, day0 + 12 * 3600_000), stage: 'arrived', at: Math.min(o.now - 30 * 60_000, day0 + 12 * 3600_000) },
    slot('dispatch', 'pick-practice-wc-lumen-1', 'wc-lumen', 'Practice Freight (practice)', 1, day0 - 5 * D + 9 * 3600_000, 'warehouse'),
    { type: 'WMS_TRUCK_GATE', slotId: wmsSlotId('dispatch', 'pick-practice-wc-lumen-1', 1, day0 - 5 * D + 9 * 3600_000), stage: 'arrived', at: day0 - 5 * D + 9 * 3600_000 },
    { type: 'WMS_TRUCK_GATE', slotId: wmsSlotId('dispatch', 'pick-practice-wc-lumen-1', 1, day0 - 5 * D + 9 * 3600_000), stage: 'on dock', at: day0 - 5 * D + 9 * 3600_000 + 20 * 60_000 },
    { type: 'WMS_TRUCK_GATE', slotId: wmsSlotId('dispatch', 'pick-practice-wc-lumen-1', 1, day0 - 5 * D + 9 * 3600_000), stage: 'released', at: day0 - 5 * D + 10 * 3600_000 },
  );
  // Append sample requests so existing sample event keys stay stable.
  ev.push(
    { type: 'WMS_DISPATCH_REQUESTED', requestId: 'practice-request-lumen', customerId: 'wc-lumen', orderRef: 'PRACTICE-REQUEST-LUMEN', wantedAt: day0 + 2 * D, lines: [{ sku: 'LAMP-200', units: 40 }], simulated: true },
    { type: 'WMS_DISPATCH_REQUESTED', requestId: 'practice-request-kiran', customerId: 'wc-kiran', orderRef: 'PRACTICE-REQUEST-KIRAN', wantedAt: day0 + D, lines: [{ sku: 'RICE-25KG', units: 40 }], simulated: true },
  );
  return ev;
}

/** Processes hub card (#728) for the warehouse for customers (#516). Health is filled in by the caller from
 *  `projectWms`: customers, pallets stored, pick lists open. */
export function wmsCard(health: string, attention: boolean): ProcessCard {
  return {
    id: 'warehouse-for-customers',
    issue: 516,
    title: 'Warehouse for customers',
    framework: 'A light warehouse management layer for a 3PL operator storing for several brands: every receipt, putaway, pick, dispatch and dock slot is an event, picks are first in, first out by putaway time, and each customer sees only its own stock, slots and bill.',
    what: 'In the sandbox with practice customers, and in the live workspace with your own clients: receiving against advance notices with shortages shown, putaway to empty locations, stock per customer per location, pick lists from order lines, oldest-first picks, dispatch against a shipment, receiving and dispatch dock slots (carriers book by a link in the sandbox only), a yard view of the warehouse’s own trucks, cycle counts with adjustments recorded by reason (over the threshold, a second person approves), value-added tasks (kitting, labelling, repacking) billed per task, and monthly bills to each customer’s cut-off day — storage per pallet-day at per-item rates, handling per pallet in and out, topped up to a minimum monthly charge. A handheld scanner page counts receipts in, puts pallets away and confirms picks. A person approves the bill and it becomes a draft client invoice line (SAC 996729) with GST, never sent. Storage stops on dispatch.',
    stages: ['Notice', 'Book a dock slot', 'Receive', 'Put away', 'Pick oldest first', 'Dispatch', 'Approve the monthly bill'],
    route: 'network',
    click: ['Warehouse for customers'],
    academyTrack: 'analytics-planning',
    health,
    attention,
  };
}
