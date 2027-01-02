// Orders, load planning, carrier ranking and the tender waterfall.
// All of it is events in the same log; this module projects and decides.
import * as clock from './clock';
import { quoteCo2 } from './carbon';
import type { KernelEvent, Mode, ShipmentState } from './types';
import { CLIENTS, LOC, PARTY, PARTIES, SAMPLE_SKUS } from './ref';
import { D, H, evtId, hash, rng } from './ids';
import { active } from './config';
import { distanceKm, eligibleParties, PROFILES } from './sim';
import { laneById, laneDuration, laneLegTemplates } from './lanes';
import type { FamilyId } from './eventfamily';
import type { ShipperPlanning } from './practiceshipper';
import { numberFormat, rateMoney } from './intl';

// ---------- types ----------
export interface OrderLine {
  sku: string;
  description: string;
  qty: number;
  weightKg: number;
  volumeCbm: number;
  /** the lot or batch recorded for this line, where one was given (#2339); absent means not recorded, never inferred */
  lotId?: string;
}
export interface Order {
  id: string;
  ref: string; // PO number
  clientId: string;
  origin: string;
  destination: string;
  readyAt: number;
  requiredAt: number;
  incoterm: string;
  lines: OrderLine[];
  weightKg: number;
  volumeCbm: number;
}
export interface Equipment {
  mode: Mode;
  type: string;
  count: number;
  utilVol: number; // 0..1
  utilWt: number;
  label: string;
}
export interface LoadPlan {
  id: string;
  ref: string;
  clientId: string;
  orderIds: string[];
  laneId: string;
  equipment: Equipment;
  startAt: number;
  simulated: boolean; // simulated carriers respond, and the booked shipment runs in the simulator
  autopilot: boolean; // cascade on reject/expiry and book when every leg is covered
}
export interface Tender {
  id: string;
  loadId: string;
  legSeq: number;
  partyId: string;
  rank: number;
  rate: number;
  ccy: Ccy;
  rateInr: number;
  expiresAt: number;
  /** the rate card its price came from (#1499): the leg is then settled by that card's terms, not as one all-in amount */
  card?: { id: string; version: number };
  /** where a price without a card came from (#1513): a person typed it (the event says who and when), or a carrier bid it */
  priced?: 'typed' | 'bid';
}
export type Ccy = 'INR' | 'USD' | 'EUR';

export type OrderEvent =
  | { type: 'ORDER_CREATED'; order: Order }
  | { type: 'ORDER_CANCELLED'; orderId: string }
  // a person records that an order's goods will be ready later (or earlier) than ordered (#696): the pickup moved
  | { type: 'ORDER_PICKUP_MOVED'; orderId: string; readyAt: number; was: number; reason?: string }
  | { type: 'LOAD_PLANNED'; load: LoadPlan }
  | { type: 'LOAD_CANCELLED'; loadId: string }
  // a person picked the container option for a load before any tender went out (#180)
  | { type: 'LOAD_EQUIPMENT_SET'; loadId: string; equipment: Equipment; was: string }
  // the loader ticks (or unticks) a line of the load's securing checklist (#179); item is the line's key in kernel/securing.ts
  | { type: 'SECURING_TICKED'; loadId: string; item: string; done: boolean }
  | { type: 'TENDER_SENT'; tender: Tender }
  // via 'link': the carrier answered from their tender link (#381), with the vehicle and driver's phone on an acceptance
  | { type: 'TENDER_RESPONSE'; tenderId: string; loadId: string; response: 'accepted' | 'rejected'; reason?: string; via: 'manual' | 'email' | 'sim' | 'link'; vehicle?: string; driverPhone?: string; nonce?: string }
  | { type: 'TENDER_WITHDRAWN'; tenderId: string; loadId: string }
  // a person confirms or replaces the price of an accepted tender that came from the practice formula (#1513); the tender itself stays
  | { type: 'TENDER_PRICE_SET'; tenderId: string; loadId: string; rate: number; ccy: Ccy; rateInr: number }
  | { type: 'LOAD_BOOKED'; loadId: string; bookedShipmentId: string }
  // a booking message written to the team's EDI outbox by the scheduled worker; never sent by the OS (#105)
  | { type: 'BOOKING_MESSAGE_WRITTEN'; loadId: string; legSeq: number; partyId: string; format: 'IFTMIN'; path: string; controlRef: string }
  // a person approved a planned trip as this load (#388): its stops in delivery order, the truck and the road km
  // departAt and serviceMin (#696): when the trucks were to leave and the minutes a stop, as planned, so re-planning
  // starts from the same inputs; absent on trips approved before them
  | { type: 'TRIP_APPROVED'; loadId: string; origin: string; stops: { destination: string; orderIds: string[] }[]; truck: string; km: number; departAt?: number; serviceMin?: number };

/** Security-pack family of each OrderEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const ORDER_EVENT_FAMILY: Record<OrderEvent['type'], FamilyId> = {
  ORDER_CREATED: 'orders',
  ORDER_CANCELLED: 'orders',
  ORDER_PICKUP_MOVED: 'orders',
  LOAD_PLANNED: 'orders',
  LOAD_CANCELLED: 'orders',
  LOAD_EQUIPMENT_SET: 'orders',
  SECURING_TICKED: 'orders',
  TENDER_SENT: 'orders',
  TENDER_RESPONSE: 'orders',
  TENDER_WITHDRAWN: 'orders',
  TENDER_PRICE_SET: 'orders',
  LOAD_BOOKED: 'orders',
  BOOKING_MESSAGE_WRITTEN: 'shipments',
  TRIP_APPROVED: 'orders',
};

// ---------- money (sample rates; finance enters real ones in slice 3) ----------
export const FX_SAMPLE: Record<Ccy, number> = { INR: 1, USD: 84.5, EUR: 91.2 };
// Live FX: finance's latest entries override the sample rates (set by the kernel from FX_RATE_SET events)
const FX: Record<Ccy, number> = { ...FX_SAMPLE };
export function setFx(r: Partial<Record<Ccy, number>>) {
  Object.assign(FX, FX_SAMPLE, r);
}
/** Finance's latest rate per currency from FX_RATE_SET events, for `setFx` (the app's kernel does the same). */
export function fxFromEvents(events: Iterable<{ type: string }>): Partial<Record<Ccy, number>> {
  const m: Partial<Record<Ccy, number>> = {};
  for (const e of events) if (e.type === 'FX_RATE_SET') {
    const x = e as unknown as { ccy: Ccy; rate: number };
    if (x.rate > 0) m[x.ccy] = x.rate;
  }
  return m;
}
export const fxRate = (c: Ccy) => FX[c];
export const toInr = (v: number, c: Ccy) => v * FX[c];
export const fmtMoney = (v: number, c: Ccy) =>
  numberFormat(c === 'INR' ? 'en-IN' : 'en-GB', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(v);

// ---------- load building ----------
const OCEAN_EQ = [
  { type: '20GP', cbm: 28, kg: 21700 },
  { type: '40GP', cbm: 58, kg: 26500 },
  { type: '40HC', cbm: 68, kg: 26500 },
];
const ROAD_IN = [
  { type: 'Tata 407 (2.5 t)', cbm: 14, kg: 2500, perKm: 28, min: 4500 },
  { type: '20 ft SXL (7 t)', cbm: 32, kg: 7000, perKm: 44, min: 7500 },
  { type: '32 ft MXL (15 t)', cbm: 62, kg: 15000, perKm: 62, min: 11000 },
];

/** Usable volume and payload of one ocean container type, as the load builder counts them. */
export function oceanUnit(type: string): { cbm: number; kg: number } {
  const u = OCEAN_EQ.find((x) => x.type === type) ?? OCEAN_EQ[2];
  return { cbm: u.cbm, kg: u.kg };
}

/** The payload one unit of this equipment carries, kg (a container or a truck); air has no units. */
export function unitCapacityKg(eq: Equipment): number {
  if (eq.mode === 'ocean') return OCEAN_EQ.find((x) => x.type === eq.type)?.kg ?? 26500;
  if (eq.mode === 'road') return ROAD_IN.find((x) => x.type === eq.type)?.kg ?? 24000;
  return 0;
}

/** A load, and so a shipment, belongs to one client: a client portal shows a shipment's orders and lines to
 *  that client only (#106), so orders of two clients never share a load. */
export function oneClient(orders: { clientId: string }[]): string {
  const ids = [...new Set(orders.map((o) => o.clientId))];
  if (ids.length !== 1) throw new Error(ids.length ? `A load holds one client's orders; these belong to ${ids.join(', ')}.` : 'No orders to plan.');
  return ids[0];
}

export function buildEquipment(laneId: string, weightKg: number, volumeCbm: number): Equipment {
  const legs = laneById(laneId)?.legs ?? [];
  const modes = legs.map((l) => l.mode);
  const fit = <T extends { cbm: number; kg: number }>(opts: T[]) => {
    // smallest total capacity that fits, with as few units as possible
    let best: { o: T; n: number } | null = null;
    for (const o of opts) {
      const n = Math.max(1, Math.ceil(volumeCbm / o.cbm), Math.ceil(weightKg / o.kg));
      if (!best || n < best.n || (n === best.n && o.cbm < best.o.cbm)) best = { o, n };
    }
    return best!;
  };
  if (modes.includes('ocean')) {
    const b = fit(OCEAN_EQ);
    return { mode: 'ocean', type: b.o.type, count: b.n, utilVol: volumeCbm / (b.o.cbm * b.n), utilWt: weightKg / (b.o.kg * b.n), label: `${b.n} × ${b.o.type}` };
  }
  if (modes.includes('air')) {
    const chg = Math.max(weightKg, volumeCbm * 167);
    return { mode: 'air', type: 'Loose', count: 1, utilVol: 0, utilWt: 0, label: `Loose cargo · ${Math.round(chg).toLocaleString('en-IN')} kg chargeable` };
  }
  const road = legs.find((l) => l.mode === 'road');
  if (road && LOC[road.from].country === 'IN') {
    const b = fit(ROAD_IN);
    return { mode: 'road', type: b.o.type, count: b.n, utilVol: volumeCbm / (b.o.cbm * b.n), utilWt: weightKg / (b.o.kg * b.n), label: `${b.n} × ${b.o.type}` };
  }
  const n = Math.max(1, Math.ceil(volumeCbm / 90), Math.ceil(weightKg / 24000));
  return { mode: 'road', type: '13.6 m trailer', count: n, utilVol: volumeCbm / (90 * n), utilWt: weightKg / (24000 * n), label: `${n} × 13.6 m trailer` };
}

// ---------- rate catalog (sample, deterministic per carrier and lane) ----------
const mult = (partyId: string, key: string, lo = 0.86, hi = 1.16) => lo + rng(Number.parseInt(hash(`${partyId}|${key}`).slice(0, 8), 36) >>> 0)() * (hi - lo);

export interface Quote {
  partyId: string;
  rate: number;
  ccy: Ccy;
  rateInr: number;
  transitH: number;
  basis: string;
  /** set when the price is a rate card's (#1499) */
  card?: { id: string; version: number };
  /** set when a person typed the price, or a carrier bid it (#1513) */
  priced?: 'typed' | 'bid';
}

/** Cargo on one pallet in a warehouse, for its price. */
export const PALLET_CBM = 1.6;

/** `leg.km`: the km the truck runs where that is not the direct road, as on a trip with several stops (#1478). */
export function quote(partyId: string, leg: { mode: Mode; from: string; to: string; transitH: number; km?: number }, eq: Equipment, weightKg: number, volumeCbm: number, laneId: string): Quote {
  const km = leg.km ?? distanceKm(leg.from, leg.to);
  const m = mult(partyId, `${leg.from}-${leg.to}`);
  const tm = mult(partyId, `${leg.from}-${leg.to}-t`, 0.9, 1.12);
  if (leg.mode === 'ocean' && eq.type === 'LCL') {
    // a share of a consolidator's box, by the revenue tonne: the larger of cbm and tonnes, at least one (#180)
    const wm = Math.max(1, volumeCbm, weightKg / 1000);
    const per = Math.round(((380 + km * 0.11) * m) / 16);
    const rate = Math.round(per * wm);
    return { partyId, rate, ccy: 'USD', rateInr: toInr(rate, 'USD'), transitH: leg.transitH * tm, basis: `${fmtMoney(per, 'USD')} per W/M × ${wm.toFixed(1)}` };
  }
  if (leg.mode === 'ocean') {
    const per = Math.round((380 + km * 0.11) * m * (eq.type === '20GP' ? 0.62 : eq.type === '40GP' ? 0.94 : 1));
    const rate = per * eq.count;
    return { partyId, rate, ccy: 'USD', rateInr: toInr(rate, 'USD'), transitH: leg.transitH * tm, basis: `${fmtMoney(per, 'USD')} per ${eq.type}` };
  }
  if (leg.mode === 'air') {
    const chg = Math.max(weightKg, volumeCbm * 167);
    const perKg = +((1.6 + km / 6500) * m).toFixed(2);
    const rate = Math.round(chg * perKg);
    return { partyId, rate, ccy: 'USD', rateInr: toInr(rate, 'USD'), transitH: leg.transitH * tm, basis: `${rateMoney(perKg, 'USD')}/kg × ${Math.round(chg)} kg` };
  }
  if (leg.mode === 'warehouse') {
    const pallets = Math.max(1, Math.ceil(volumeCbm / PALLET_CBM));
    const days = Math.max(1, Math.round(leg.transitH / 24) || 4);
    const rate = Math.round(38 * m * pallets * days);
    return { partyId, rate, ccy: 'INR', rateInr: rate, transitH: leg.transitH, basis: `₹${Math.round(38 * m)}/pallet-day × ${pallets} × ${days} d` };
  }
  const country = LOC[leg.from].country;
  const units = eq.mode === 'ocean' ? eq.count : eq.mode === 'road' ? eq.count : 1;
  if (country === 'IN') {
    const v = eq.mode === 'road' ? ROAD_IN.find((x) => x.type === eq.type) ?? ROAD_IN[2] : ROAD_IN[2];
    const trip = Math.round(Math.max(v.min, km * v.perKm) * m);
    const rate = trip * units;
    void laneId;
    return { partyId, rate, ccy: 'INR', rateInr: rate, transitH: leg.transitH * tm, basis: `₹${trip.toLocaleString('en-IN')} per trip × ${units}` };
  }
  const ccy: Ccy = country === 'US' ? 'USD' : 'EUR';
  const trip = Math.round(Math.max(ccy === 'USD' ? 520 : 460, km * (ccy === 'USD' ? 2.6 : 1.75)) * m);
  return { partyId, rate: trip * units, ccy, rateInr: toInr(trip * units, ccy), transitH: leg.transitH * tm, basis: `${fmtMoney(trip, ccy)} per trip × ${units}` };
}

// ---------- scorecards, from the event log ----------
export interface Scorecard {
  partyId: string;
  legs: number;
  onTime: number; // raw count
  onTimePct: number; // smoothed 0..1
  avgDelayH: number;
  tenders: number;
  accepted: number;
  acceptPct: number; // smoothed
}
const PRIOR = { onTime: 0.82, accept: 0.8, weight: 6 };
const LEG_GRACE: Record<Mode, number> = { ocean: 24, air: 6, road: 4, warehouse: 24 };

export function scorecards(shipments: Iterable<ShipmentState>, tenders: TenderState[]): Map<string, Scorecard> {
  const m = new Map<string, Scorecard>();
  const get = (id: string) => {
    let s = m.get(id);
    if (!s) m.set(id, (s = { partyId: id, legs: 0, onTime: 0, onTimePct: PRIOR.onTime, avgDelayH: 0, tenders: 0, accepted: 0, acceptPct: PRIOR.accept }));
    return s;
  };
  const delay = new Map<string, number>();
  for (const s of shipments)
    for (const l of s.legs) {
      const last = l.milestones[l.milestones.length - 1];
      if (last.act == null) continue;
      const sc = get(l.partyId);
      const d = (last.act - last.plannedAt) / H;
      sc.legs++;
      if (d <= LEG_GRACE[l.mode]) sc.onTime++;
      delay.set(l.partyId, (delay.get(l.partyId) ?? 0) + Math.max(0, d));
    }
  for (const t of tenders) {
    if (t.status === 'withdrawn') continue;
    if (t.status === 'sent') continue;
    const sc = get(t.partyId);
    sc.tenders++;
    if (t.status === 'accepted') sc.accepted++;
  }
  for (const p of PARTIES) get(p.id);
  for (const sc of m.values()) {
    sc.onTimePct = (sc.onTime + PRIOR.onTime * PRIOR.weight) / (sc.legs + PRIOR.weight);
    sc.acceptPct = (sc.accepted + PRIOR.accept * PRIOR.weight) / (sc.tenders + PRIOR.weight);
    sc.avgDelayH = sc.legs ? (delay.get(sc.partyId) ?? 0) / sc.legs : 0;
  }
  return m;
}

// ---------- ranking ----------
export interface Weights {
  cost: number;
  onTime: number;
  accept: number;
}
export const DEFAULT_WEIGHTS: Weights = { cost: 0.5, onTime: 0.3, accept: 0.2 };
export const activeWeights = (): Weights => {
  const w = active().weights;
  return { cost: w.cost, onTime: w.onTime, accept: w.accept };
};

export interface Ranked extends Quote {
  rank: number;
  score: number;
  costScore: number;
  onTimePct: number;
  acceptPct: number;
  legsSeen: number;
  co2Kg: number; // emissions of this leg with this carrier
  carbonInr: number; // the same, at the internal carbon price (0 when carbon is not priced in)
}

/** `price` replaces a carrier's catalogue quote with a better-founded price (a contract or a bid) before ranking (#1173).
 *  `parties` names the carriers to rank instead of the practice catalogue's own (agreed.ts, #1499).
 *  A load approved as a trip is quoted on the trip's own km, so the plan, the ask and the freight audit agree (#1478). */
export function rankLeg(load: LoadPlan & { trip?: { km: number } }, legSeq: number, weightKg: number, volumeCbm: number, cards: Map<string, Scorecard>, w: Weights = activeWeights(), carbonPriceInr = 0, price?: (q: Quote) => Quote, parties?: { id: string }[]): Ranked[] {
  const lane = laneLegTemplates(load.laneId).find((l) => l.seq === legSeq)!;
  const leg = load.trip && lane.mode === 'road' ? { ...lane, km: load.trip.km } : lane;
  const quotes = (parties ?? eligibleParties(leg.mode, leg.from)).map((p) => quote(p.id, leg, load.equipment, weightKg, volumeCbm, load.laneId)).map((q) => (price ? price(q) : q));
  // with a carbon price, a carrier's cost is its rate plus what its emissions would cost
  const co2 = new Map(quotes.map((q) => [q.partyId, quoteCo2(q.partyId, leg.mode, leg.from, leg.to, weightKg).kg]));
  const all = (q: Quote) => q.rateInr + ((co2.get(q.partyId) ?? 0) / 1000) * carbonPriceInr;
  const min = Math.min(...quotes.map(all));
  const total = w.cost + w.onTime + w.accept || 1;
  return quotes
    .map((q) => {
      const sc = cards.get(q.partyId);
      const costScore = min / all(q);
      const onTimePct = sc?.onTimePct ?? PRIOR.onTime;
      const acceptPct = sc?.acceptPct ?? PRIOR.accept;
      return { ...q, rank: 0, costScore, onTimePct, acceptPct, legsSeen: sc?.legs ?? 0, co2Kg: co2.get(q.partyId) ?? 0, carbonInr: Math.round(((co2.get(q.partyId) ?? 0) / 1000) * carbonPriceInr), score: (w.cost * costScore + w.onTime * onTimePct + w.accept * acceptPct) / total };
    })
    .sort((a, b) => b.score - a.score)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

export const TENDER_WINDOW_H: Record<Mode, number> = { road: 2, air: 4, ocean: 24, warehouse: 12 };

// ---------- projection ----------
export interface TenderState extends Tender {
  sentAt: number;
  sentBy: string;
  status: 'sent' | 'accepted' | 'rejected' | 'expired' | 'withdrawn';
  respondedAt?: number;
  reason?: string;
  via?: string;
  /** Live only (#1513): its price came from the practice formula, before that was stopped. It is no agreement until a person says so */
  formula?: true;
  /** a person confirmed or replaced a formula price: who, when, and what it was */
  settled?: { by: string; at: number; was: { rate: number; ccy: Ccy } };
  /** from a carrier's tender link (#381) */
  vehicle?: string;
  driverPhone?: string;
}
export interface LegCover {
  seq: number;
  mode: Mode;
  from: string;
  to: string;
  tenders: TenderState[];
  accepted?: TenderState;
  live?: TenderState;
}
export type LoadStatus = 'Planning' | 'Tendering' | 'Covered' | 'Booked' | 'Cancelled';
export interface LoadState extends LoadPlan {
  createdAt: number;
  createdBy: string;
  status: LoadStatus;
  legs: LegCover[];
  weightKg: number;
  volumeCbm: number;
  plannedDelivery: number;
  requiredAt: number;
  shipmentId?: string;
  costInr: number; // accepted legs + best quote for the rest; in Live, agreed and typed prices only (#1513)
  live?: true; // planned in the live workspace
  messages?: { legSeq: number; partyId: string; format: 'IFTMIN'; path: string; at: number }[]; // booking messages in the outbox, not sent
  equipmentSet?: { by: string; at: number; was: string }; // a person chose the container option (#180); was: the label before
  securing?: Record<string, { by: string; at: number }>; // securing checklist lines ticked by the loader (#179), by line key
  trip?: { origin: string; stops: { destination: string; orderIds: string[] }[]; truck: string; km: number; by: string; at: number; departAt?: number; serviceMin?: number }; // a multi-drop trip a person approved (#388); the latest approval holds (#696)
}
export type OrderStatus = 'Open' | 'Planned' | 'Tendering' | 'Covered' | 'Booked' | 'In transit' | 'Delivered' | 'Cancelled';
export interface OrderState extends Order {
  createdAt: number;
  createdBy: string;
  source: string;
  status: OrderStatus;
  loadId?: string;
  shipmentId?: string;
  promisedAt?: number; // planned or predicted delivery
  pickupMoved?: { was: number; at: number; by: string }; // the latest ORDER_PICKUP_MOVED (#696): the ready time before it
  poolId?: string; // approved into a shared load with other clients' orders (#420, kernel/sharedloads.ts)
}

type Ev<T extends OrderEvent['type']> = Extract<KernelEvent, { type: T }>;

export function projectOrders(events: KernelEvent[], shipments: Map<string, ShipmentState>, now: number) {
  const orders = new Map<string, OrderState>();
  const loads = new Map<string, LoadState>();
  const tenders = new Map<string, TenderState>();
  const offered = new Map<string, string>(); // spot offer -> load and leg
  const awarded = new Set<string>(); // legs a bid was awarded on, with the carrier and its price
  const pools = new Map<string, { orderIds: string[]; delivery: number; booked?: { clientId: string; shipmentId: string; orderIds: string[] }[] }>(); // shared loads approved and not cancelled (#420); booked ones carry each client's shipment (#1469)
  for (const e of events) {
    switch (e.type) {
      case 'SHARED_LOAD_APPROVED': {
        const p = (e as Extract<KernelEvent, { type: 'SHARED_LOAD_APPROVED' }>).pool;
        if (p?.id && Array.isArray(p.orderIds) && !pools.has(p.id)) pools.set(p.id, { orderIds: p.orderIds, delivery: p.delivery });
        break;
      }
      case 'SHARED_LOAD_BOOKED': {
        const b = (e as Extract<KernelEvent, { type: 'SHARED_LOAD_BOOKED' }>);
        const p = pools.get(b.poolId);
        if (p && !p.booked && Array.isArray(b.booking?.shipments)) p.booked = b.booking.shipments;
        break;
      }
      case 'SHARED_LOAD_CANCELLED': {
        const id = (e as Extract<KernelEvent, { type: 'SHARED_LOAD_CANCELLED' }>).poolId;
        if (!pools.get(id)?.booked) pools.delete(id); // cancelling before booking frees the orders; after, it does not
        break;
      }
      case 'ORDER_CREATED': {
        const o = (e as Ev<'ORDER_CREATED'>).order;
        orders.set(o.id, { ...o, createdAt: e.recordedAt, createdBy: e.actor, source: e.source, status: 'Open' });
        break;
      }
      case 'ORDER_CANCELLED': {
        const o = orders.get((e as Ev<'ORDER_CANCELLED'>).orderId);
        if (o) o.status = 'Cancelled';
        break;
      }
      case 'ORDER_PICKUP_MOVED': {
        const x = e as Ev<'ORDER_PICKUP_MOVED'>;
        const o = orders.get(x.orderId);
        if (o && o.status !== 'Cancelled' && Number.isFinite(x.readyAt)) {
          o.pickupMoved = { was: o.pickupMoved?.was ?? o.readyAt, at: e.recordedAt, by: e.actor };
          o.readyAt = x.readyAt;
        }
        break;
      }
      case 'LOAD_PLANNED': {
        const l = (e as Ev<'LOAD_PLANNED'>).load;
        const legs = laneLegTemplates(l.laneId).map((t) => ({ seq: t.seq, mode: t.mode, from: t.from, to: t.to, tenders: [] as TenderState[] }));
        loads.set(l.id, { ...l, createdAt: e.recordedAt, createdBy: e.actor, status: 'Planning', legs, weightKg: 0, volumeCbm: 0, plannedDelivery: l.startAt + laneDuration(l.laneId), requiredAt: Infinity, costInr: 0, ...(e.ws === 'live' ? { live: true as const } : {}) });
        break;
      }
      case 'LOAD_CANCELLED': {
        const l = loads.get((e as Ev<'LOAD_CANCELLED'>).loadId);
        if (l && l.status !== 'Booked') l.status = 'Cancelled';
        break;
      }
      case 'LOAD_EQUIPMENT_SET': {
        // only while the load is still being planned: tenders already sent were priced for the old equipment
        const x = e as Ev<'LOAD_EQUIPMENT_SET'>;
        const l = loads.get(x.loadId);
        if (l && l.status === 'Planning' && l.legs.every((g) => g.tenders.length === 0) && x.equipment?.mode === l.equipment.mode) {
          l.equipment = x.equipment;
          l.equipmentSet = { by: e.actor, at: e.recordedAt, was: x.was };
        }
        break;
      }
      case 'SECURING_TICKED': {
        const x = e as Ev<'SECURING_TICKED'>;
        const l = loads.get(x.loadId);
        if (l && typeof x.item === 'string') {
          const ticks = { ...(l.securing ?? {}) };
          if (x.done) ticks[x.item] = { by: e.actor, at: e.recordedAt };
          else delete ticks[x.item];
          l.securing = ticks;
        }
        break;
      }
      case 'TENDER_SENT': {
        const t = (e as Ev<'TENDER_SENT'>).tender;
        // in Live, a price that no card, person or bid stands behind is the formula's (#1513). A bid awarded before tenders said so counts
        const made = e.ws === 'live' && !t.card && !t.priced && !awarded.has(`${t.loadId}|${t.legSeq}|${t.partyId}|${t.rateInr}`);
        const ts: TenderState = { ...t, sentAt: e.recordedAt, sentBy: e.actor, status: 'sent', ...(made ? { formula: true as const } : {}) };
        tenders.set(t.id, ts);
        loads.get(t.loadId)?.legs.find((x) => x.seq === t.legSeq)?.tenders.push(ts);
        break;
      }
      case 'TENDER_RESPONSE': {
        const r = e as Ev<'TENDER_RESPONSE'>;
        const t = tenders.get(r.tenderId);
        if (t && t.status === 'sent' && e.recordedAt <= t.expiresAt + 5 * 60_000) {
          t.status = r.response;
          t.respondedAt = e.recordedAt;
          t.reason = r.reason;
          t.via = r.via;
          if (r.vehicle) t.vehicle = r.vehicle;
          if (typeof r.driverPhone === 'string' && r.driverPhone) t.driverPhone = r.driverPhone; // not once purged (#392)
        }
        break;
      }
      case 'SPOT_OFFERED':
        offered.set(e.offer.id, `${e.offer.loadId}|${e.offer.legSeq}`);
        break;
      case 'SPOT_AWARDED':
        if (offered.has(e.offerId)) awarded.add(`${offered.get(e.offerId)}|${e.partyId}|${e.rateInr}`);
        break;
      case 'TENDER_PRICE_SET': {
        const t = tenders.get(e.tenderId);
        if (t?.formula && t.status === 'accepted' && Number.isFinite(e.rate) && e.rate > 0) {
          t.settled = { by: e.actor, at: e.recordedAt, was: { rate: t.rate, ccy: t.ccy } };
          Object.assign(t, { rate: e.rate, ccy: e.ccy, rateInr: Math.round(toInr(e.rate, e.ccy)) });
          delete t.formula;
        }
        break;
      }
      case 'TENDER_WITHDRAWN': {
        const t = tenders.get((e as Ev<'TENDER_WITHDRAWN'>).tenderId);
        if (t && (t.status === 'sent' || t.status === 'accepted')) t.status = 'withdrawn';
        break;
      }
      case 'TRIP_APPROVED': {
        // only on a load still being planned, and only with the load's own orders
        const x = e as Ev<'TRIP_APPROVED'>;
        const l = loads.get(x.loadId);
        const ids = new Set(l?.orderIds ?? []);
        if (l && l.status === 'Planning' && x.stops.length && x.stops.every((s) => s.orderIds.every((id) => ids.has(id)))) l.trip = { origin: x.origin, stops: x.stops, truck: x.truck, km: x.km, by: e.actor, at: e.recordedAt, ...(Number.isFinite(x.departAt) ? { departAt: x.departAt } : {}), ...(Number.isFinite(x.serviceMin) ? { serviceMin: x.serviceMin } : {}) };
        break;
      }
      case 'LOAD_BOOKED': {
        const b = e as Ev<'LOAD_BOOKED'>;
        const l = loads.get(b.loadId);
        if (l) {
          l.status = 'Booked';
          l.shipmentId = b.bookedShipmentId;
        }
        break;
      }
      case 'BOOKING_MESSAGE_WRITTEN': {
        const m = e as Ev<'BOOKING_MESSAGE_WRITTEN'>;
        const l = loads.get(m.loadId);
        if (l) (l.messages ??= []).push({ legSeq: m.legSeq, partyId: m.partyId, format: m.format, path: m.path, at: m.occurredAt });
        break;
      }
    }
  }
  for (const t of tenders.values()) if (t.status === 'sent' && now > t.expiresAt) t.status = 'expired';
  for (const l of loads.values()) {
    const os = l.orderIds.map((id) => orders.get(id)).filter(Boolean) as OrderState[];
    l.weightKg = os.reduce((a, o) => a + o.weightKg, 0);
    l.volumeCbm = os.reduce((a, o) => a + o.volumeCbm, 0);
    l.requiredAt = Math.min(...os.map((o) => o.requiredAt));
    for (const leg of l.legs) {
      leg.accepted = leg.tenders.find((t) => t.status === 'accepted');
      leg.live = leg.tenders.find((t) => t.status === 'sent');
    }
    if (l.status !== 'Booked' && l.status !== 'Cancelled') {
      if (l.legs.every((x) => x.accepted)) l.status = 'Covered';
      else if (l.legs.some((x) => x.tenders.length)) l.status = 'Tendering';
    }
    const s = l.shipmentId ? shipments.get(l.shipmentId) : undefined;
    if (s) l.plannedDelivery = s.predictedEta;
    for (const o of os) {
      if (o.status === 'Cancelled') continue;
      if (l.status === 'Cancelled') continue;
      o.loadId = l.id;
      o.status = l.status === 'Planning' ? 'Planned' : l.status === 'Booked' ? 'Booked' : l.status;
      o.promisedAt = l.plannedDelivery;
      if (s) {
        o.shipmentId = s.id;
        o.status = s.actualDelivery ? 'Delivered' : s.legs.some((x) => x.milestones.some((m) => m.act != null)) ? 'In transit' : 'Booked';
      }
    }
  }
  // a shared load holds its orders only while none of them is cancelled, in a load of its own or in an earlier pool
  for (const [id, p] of pools) {
    const os = p.orderIds.map((x) => orders.get(x));
    if (os.length < 2 || os.some((o) => !o || o.status !== 'Open' || o.loadId || o.poolId)) continue;
    for (const o of os as OrderState[]) {
      o.status = 'Planned';
      o.poolId = id;
      o.promisedAt = p.delivery;
      const mine = p.booked?.find((x) => x.orderIds.includes(o.id));
      if (mine) {
        o.shipmentId = mine.shipmentId;
        const s = shipments.get(mine.shipmentId);
        o.status = s?.actualDelivery ? 'Delivered' : s?.legs.some((x) => x.milestones.some((m) => m.act != null)) ? 'In transit' : 'Booked';
        if (s) o.promisedAt = s.predictedEta;
      }
    }
  }
  return { orders, loads, tenders: [...tenders.values()] };
}

/** The best quote for each leg not yet accepted, plus accepted rates: what the load will cost. */
export function loadCost(l: LoadState, cards: Map<string, Scorecard>) {
  let total = 0;
  for (const leg of l.legs) {
    if (leg.accepted?.formula || (l.live && !leg.accepted)) continue; // nobody agreed a price (#1513)
    if (leg.accepted) total += leg.accepted.rateInr;
    else total += rankLeg(l, leg.seq, l.weightKg, l.volumeCbm, cards)[0]?.rateInr ?? 0;
  }
  return total;
}

// ---------- event builders ----------
const base = (aggregate: string, actor: string, source: KernelEvent['source'] = 'manual', t = clock.now()) => {
  return { aggregateId: aggregate, shipmentId: aggregate, occurredAt: t, recordedAt: t, source, actor };
};

/** The tender sent to a carrier for a leg, written at `now` (the app's clock unless a caller with a clock of its own, such
 *  as the practice year's runner, passes one; #1444). */
export function tenderEvent(load: LoadState, legSeq: number, r: Ranked, actor: string, source: KernelEvent['source'] = 'manual', now = clock.now()): KernelEvent {
  const leg = load.legs.find((x) => x.seq === legSeq)!;
  const attempt = leg.tenders.length;
  const id = `tdr_${hash(`${load.id}:${legSeq}:${r.partyId}:${attempt}`)}`;
  return {
    ...base(load.id, actor, source, now),
    id: evtId('tender', id),
    type: 'TENDER_SENT',
    tender: { id, loadId: load.id, legSeq, partyId: r.partyId, rank: r.rank, rate: r.rate, ccy: r.ccy, rateInr: Math.round(r.rateInr), expiresAt: now + TENDER_WINDOW_H[leg.mode] * H, ...(r.card ? { card: r.card } : {}), ...(r.priced ? { priced: r.priced } : {}) },
  } as KernelEvent;
}

/** The best-ranked carrier not yet tried on this leg. `blocked` carriers (a lapsed document, #130) are passed over.
 *  `ranked` is the list to choose from when the caller has a better one than the catalogue's (agreed.ts, #1499). */
export function nextToTender(load: LoadState, legSeq: number, cards: Map<string, Scorecard>, blocked?: { has: (partyId: string) => boolean }, ranked?: Ranked[]): Ranked | undefined {
  const leg = load.legs.find((x) => x.seq === legSeq)!;
  const tried = new Set(leg.tenders.map((t) => t.partyId));
  return (ranked ?? rankLeg(load, legSeq, load.weightKg, load.volumeCbm, cards)).find((r) => !tried.has(r.partyId) && !blocked?.has(r.partyId));
}

// ---------- simulated carriers ----------
/** What a simulated carrier does with a tender: deterministic per tender id. */
export function simResponse(t: TenderState, mode: Mode): { at: number; response: 'accepted' | 'rejected'; reason?: string } | null {
  const r = rng(Number.parseInt(hash(t.id).slice(0, 8), 36) >>> 0);
  const base = Number.parseInt(hash(t.partyId).slice(0, 4), 36) % 30; // carrier temperament
  const acceptP = 0.6 + base / 100 + (t.rank === 1 ? 0 : 0.05);
  if (r() < 0.12) return null; // never answers: tender expires
  const windowH = TENDER_WINDOW_H[mode];
  const at = t.sentAt + (0.05 + r() * 0.7) * windowH * H;
  const accept = r() < acceptP;
  const reasons = ['No equipment available on that date', 'Rate below our current market level', 'Lane capacity full this week', 'Driver shortage on this corridor'];
  return { at, response: accept ? 'accepted' : 'rejected', reason: accept ? undefined : reasons[Math.floor(r() * reasons.length)] };
}

// ---------- sample orders ----------

/** `shipper` (practiceshipper.ts, sandbox only, #494): the orders are the practice shipper's, its plants as the
 *  client, its items and its reference prefix; the lanes and times are the same as without it. */
export function sampleOrders(n: number, now: number, seed: number, shipper?: ShipperPlanning): Order[] {
  const r = rng(seed);
  const out: Order[] = [];
  const lanes = PROFILES.filter((p) => p.id !== 'DC_FLOW');
  for (let i = 0; i < n; i++) {
    // half the time, repeat the previous lane + client so there's something to consolidate
    const prev = out[out.length - 1];
    // sample orders run on the simulator's own lanes, which carry the sample clients that ship on them
    const again = prev && lanes.find((p) => p.legs[0].from === prev.origin && p.legs[p.legs.length - 1].to === prev.destination);
    const lane = again && r() < 0.45 ? again : lanes[Math.floor(r() * lanes.length)];
    const sampleClient = prev && lane === again ? prev.clientId : lane.shippers[Math.floor(r() * lane.shippers.length)];
    const clientId = shipper && !(prev && lane === again) ? shipper.clientFor(lane.id, seed + i) : sampleClient;
    const air = lane.legs.some((l) => l.mode === 'air');
    const ocean = lane.legs.some((l) => l.mode === 'ocean');
    const skus = SAMPLE_SKUS[clientId] ?? SAMPLE_SKUS.KES;
    const lines: OrderLine[] = Array.from({ length: 1 + Math.floor(r() * 3) }, () => {
      const [sku, description] = skus[Math.floor(r() * skus.length)];
      const wt = air ? 80 + r() * 600 : ocean ? 1500 + r() * 6000 : 600 + r() * 3500;
      const vol = wt / (air ? 180 : ocean ? 260 : 220);
      return { sku, description, qty: Math.round(10 + r() * 400), weightKg: Math.round(wt), volumeCbm: +vol.toFixed(1) };
    });
    const readyAt = Math.round((now + (0.3 + r() * 4) * D) / (30 * 60_000)) * 30 * 60_000;
    const dur = laneDuration(lane.id);
    out.push({
      id: `O${hash(`${seed}:${i}`).slice(0, 9).toUpperCase()}`,
      ref: `PO-${shipper ? `${shipper.refPrefix}-${clientId.replace(/^BU-/, '')}` : clientId}-${String(Math.floor(r() * 900000) + 100000)}`,
      clientId,
      origin: lane.legs[0].from,
      destination: lane.legs[lane.legs.length - 1].to,
      readyAt,
      requiredAt: readyAt + dur * (1.12 + r() * 0.35),
      incoterm: lane.id.startsWith('IMP') ? 'FOB' : lane.id.startsWith('EXP') ? 'CIF' : 'DAP',
      lines,
      weightKg: lines.reduce((a, l) => a + l.weightKg, 0),
      volumeCbm: +lines.reduce((a, l) => a + l.volumeCbm, 0).toFixed(1),
    });
  }
  return out;
}

export const ORDER_CSV_HEADERS = 'PO,Client,Origin,Destination,Ready,Required,Incoterm,SKU,Description,Qty,Weight kg,Volume cbm';
/** A company name without its legal form and punctuation: "Himalaya Fresh Foods Pvt. Ltd." reads as "himalaya fresh foods". */
export const bareName = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(?:pvt|private|ltd|limited|llp|inc|incorporated|llc|gmbh|bv|b v|nv|ag|sa|plc|co|company|corp|corporation)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
export function clientByText(t: string) {
  const v = t.trim().toLowerCase();
  const exact = CLIENTS.find((c) => c.id.toLowerCase() === v || c.short.toLowerCase() === v || c.name.toLowerCase() === v)?.id;
  if (exact) return exact;
  // the registered name written without its legal form, or the other way round; only when it names one client
  const b = bareName(t);
  const hits = b ? CLIENTS.filter((c) => bareName(c.name) === b) : [];
  return hits.length === 1 ? hits[0].id : undefined;
}
export const partyName = (id: string) => PARTY[id]?.name ?? id;
