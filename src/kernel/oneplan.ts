// One plan (#1386): loads, routes, containers, carriers and dates for every open order, decided together.
//
// Today each choice is made after the last: orders are grouped (consolidate.ts), a route and a container chosen,
// carriers ranked (orders.ts rankLeg), trips planned (trips.ts), stock looked at. Each step is good and the whole may
// still be poor. This module writes all of them as one mixed-integer model and gives it to HiGHS (optimise.ts).
//
//   order        kg, cbm, when it is ready, and what arriving late costs from which moment (`late`): the client's own
//                terms and the site's stock running out, on the lateness settings (lateness.ts). With nothing entered,
//                the same flat figure per client tier as everywhere else, called an assumption
//   route        a lane of the lane book from the order's origin to its destination, or a road trip with two to
//                MAX_STOPS stops that saves distance over separate trucks
//   choice       a route, a start and a carrier for each leg. A start is always a time some order is ready: a load
//                leaves when its last order is. Its prices are what its carriers would then be asked at (planprices.ts):
//                agreed rates for a client that has them, the sample rate catalogue for a sample client without, and no
//                price at all for a client the team added where nobody has agreed one: such a route is not offered
//   futures      how late each choice arrives is read from the network twin (twin.ts): FUTURES draws of the delays the
//                log teaches, kept as 21 values from best to worst. An order's cost of lateness on a choice is the mean
//                over them, so a plan that is on time only when all goes well is not preferred
//   a refusal    a carrier may turn a tender down. Its price carries the chance of that (one less its acceptance rate)
//                times what the cheapest other carrier would cost more. Space already held is never refused
//   waiting      a refusal also costs time: the next carrier is asked, and a load that was to leave soon leaves later. How
//                long that takes is read from past tenders (`tenderWaits`), by mode, and added to each choice's futures as
//                far as the time until its start does not cover it. With no such record nothing is added (#1453)
//
// The model, for order o, load l (a choice and a kind of goods) and container or truck type u:
//   x_{o,l}  1 if the order travels on the load            z_o      1 if no load takes it, at a cost that makes it last
//   t_{l,u}  1 if the load uses that type                  n_{l,u}  how many of them
//   minimise   Σ n·price + chargeable kg·price + Σ x·lateness + shortfall·penalty + Σ z·cost
//   subject to every order on one load or none; kg and cbm within the units; one type a load; held space not exceeded;
//              minimum commitments met or their penalty paid; free dock slots a day; a carbon limit when there is one
// Hard rules are left out of the choices altogether, so no answer can break them: blocked carriers, goods that may not
// travel together, orders that may not share with other clients, one client a load unless sharing is asked for.
//
// No later than today: unless told otherwise, the plan may not expect more late orders than today's plan does, in any
// group of orders that share routes. Cheaper by being late more often is not offered as a saving by default.
//
// Large books: orders that share no route, commitment or tight dock are separate problems, so a book splits by lane.
// Each is first solved whole. What is not proven best in that time is improved in turn: about PART orders that travel
// near each other in time and place are freed and solved again with the rest held. The gap is the plan's cost less the
// least any plan could cost (HiGHS's proven bound), as a share of the plan's cost. `best` means best under this model:
// one load for a route, start, carriers and kind of goods, all its units of one type, starting when an order is ready.
// Without the solver the step-by-step plan is the answer, and says so.
//
// Nothing here writes to the log. The result is a proposal of loads and tenders a person approves. Costs are internal.
import type { KernelEvent, LegState, Mode, ShipmentState } from './types';
import type { Allocation } from './allocation';
import { laneKeyOf, projectAllocations, WEEK, weeklyVolumes, weekStart } from './allocation';
import { findConsolidations, REFERENCE_FILL, WINDOW_D } from './consolidate';
import { INTENSITY, quoteCo2 } from './carbon';
import { CLIENT, LOC } from './ref';
import { D, H, rng } from './ids';
import { dayStart, projectDocks, slotsOf, tzOffset } from './docks';
import { HORIZON_D as STOCK_HORIZON_D, projectInventory } from './inventory';
import { projectInstructions, type Instruction } from './instructions';
import { laneById, lanesFor, laneDuration, legMilestones, type LaneLeg } from './lanes';
import { chargeFor, FALLBACK, type LatenessSettings } from './lateness';
import { Mip, solveMip } from './optimise';
import { type AgreedCtx } from './agreed';
import { Tariffs, type LegPrice } from './planprices';
export { legInr } from './planprices';
import { activeWeights, oceanUnit, PALLET_CBM, rankLeg, type Equipment, type LoadState, type OrderState, type Scorecard, type Weights } from './orders';
import { findSharedLoads, goodsOf, noShareRule, optedOut } from './sharedloads';
import { ordersByShipment } from './stock';
import { distanceKm } from './sim';
import { planTrips, TRIP_TRUCKS } from './trips';
import { runTwin, type StepModel } from './twin';

export const HORIZON_D = 14;
/** Futures drawn from the twin for each choice. */
export const FUTURES = 60;
export const MAX_STOPS = 3;
/** Orders freed at a time when a problem is improved in parts. */
export const PART = 16;
/** Starts tried for each group of orders; more ready times than this are thinned, keeping the last of each bunch. */
export const MAX_STARTS = 14;
/** Hours on site at each stop of a trip, as the trip planner's 45 minutes. */
const STOP_H = 0.75;
const PACE_H = 24 / 420; // hours a road km, the lane book's own pace

// ---------- the problem, as the solver sees it ----------
/** One reason arriving late costs money, from a moment on. */
export interface LatePart {
  what: string;
  from: number;
  perDay: number;
  perLate: number;
  cap?: number;
  source: string;
}
export interface PlanOrder {
  id: string;
  ref: string;
  clientId: string;
  origin: string;
  destination: string;
  kg: number;
  cbm: number;
  readyAt: number;
  requiredAt: number;
  /** who it may share a load with: '*' for any client that also may, else its own client only */
  pool: string;
  temp: string;
  hazard: string | null;
  sensitive: boolean;
  late: LatePart[];
}
export interface RouteStop {
  site: string;
  /** hours after the start, as planned */
  offH: number;
}
export interface PlanRoute {
  id: string;
  label: string;
  laneId: string; // for a trip, the lane to its last stop
  mode: Mode;
  legs: LaneLeg[];
  stops: RouteStop[];
  trip: boolean;
  /** road km of a trip; 0 otherwise */
  km: number;
}
export interface UnitPrice {
  type: string;
  kg: number;
  cbm: number;
  inr: number; // freight for one unit
  riskInr: number; // expected extra if a carrier refuses
  /** agreed rates only (#1514): what a load costs once, whatever is on it, and each kg on it */
  loadInr?: number;
  kgInr?: number;
  /** legs priced at an agreed rate; none when not set */
  agreedLegs?: number;
  co2Kg: number;
}
export interface Choice {
  id: string;
  route: number;
  start: number;
  parties: string[];
  /** the client whose agreed rates it is priced at (planprices.ts): only its orders may use it. Not set on practice prices */
  tariff?: string;
  units: UnitPrice[];
  /** air only: price and expected refusal cost for each chargeable kg */
  chgInr: number;
  chgRiskInr: number;
  /** where the route stands in a warehouse: price and expected refusal cost for each pallet, for the whole stay (#1521) */
  palletInr?: number;
  palletRiskInr?: number;
  co2PerKg: number;
  /** hours late against plan in the twin's futures, best to worst */
  delay: number[];
  /** the part of it lost finding carriers, on average; not set where there is time enough or no record */
  slipH?: number;
  /** ids of the commitments a load on this choice counts towards */
  commits: string[];
  /** dock keys (`site|day`) it needs a slot on, a unit each */
  docks: string[];
}
export interface Commitment {
  id: string;
  partyId: string;
  laneKey: string;
  week: number;
  /** space still free that week */
  free: number;
  /** shipments still needed for the minimum */
  needs: number;
  penaltyInr: number;
}
export interface Book {
  now: number;
  orders: PlanOrder[];
  routes: PlanRoute[];
  choices: Choice[];
  /** `order|choice` → what the futures say lateness costs, the chance of any, and the mean days late */
  late: Record<string, { inr: number; p: number; days: number }>;
  commitments: Commitment[];
  /** free slots by dock key; a key not listed has no limit */
  docks: Record<string, number>;
  co2CapKg: number | null;
  /** late orders expected, by order group, may not exceed today's plan's */
  noLater: boolean;
  /** what leaving each order unplanned is taken to cost: only so that it is the last resort */
  unplacedInr: Record<string, number>;
  futures: number;
  notes: string[];
  wishes: Wish[];
  /** the rules a pairing `order|choice` breaks, where it breaks any: `wish:<id>`, and in a loose book `ready:<order>` and `blocked:<carrier>` */
  breaks: Record<string, string[]>;
  /** orders left out because nobody has an agreed rate for them (#1514), a lane and client at a time */
  noRate?: NoRateOrders[];
  /** a plan already in hand (planchange.ts): the choice each order is on, and what moving one order must save to be worth it */
  stay?: { on: Record<string, string>; inr: number };
}
export interface NoRateOrders {
  clientId: string;
  origin: string;
  destination: string;
  orderIds: string[];
  refs: string[];
}
/** A load of a plan already made, as another book can hold it. */
export interface HeldLoad {
  route: PlanRoute;
  start: number;
  parties: string[];
  orderIds: string[];
  tariff?: string;
}
/**
 * A change a person asks of the plan (#1387, planwhy.ts), held as a rule: `want` false turns it round.
 *   carrier  the orders travel with (or without) this carrier on some leg
 *   day      they leave on this day, the origin's own ('2026-12-31')
 *   with     the first order shares a load with each of `others` (or with none of them)
 *   place    their route passes through (or keeps clear of) this port, airport or stop
 */
export interface Wish {
  id: string;
  kind: 'carrier' | 'day' | 'with' | 'place';
  orderIds: string[];
  value: string;
  others?: string[];
  want: boolean;
  by?: string;
  at?: number;
  why?: string;
  /** an admin's standing rule for a client, not one person's wish for an order */
  standing?: boolean;
}
export interface PlanLoad {
  choice: number;
  orderIds: string[];
  unit: string;
  count: number;
}
export interface PlanFigures {
  freightInr: number;
  refusalInr: number;
  latenessInr: number;
  shortfallInr: number;
  totalInr: number; // without the cost of unplaced orders, which is not money
  /** with it, and with the cost of moving orders where a plan is in hand: what the solver minimises */
  scoreInr: number;
  lateOrders: number; // expected
  daysLate: number; // expected
  co2Kg: number;
  units: number;
  loads: number;
  unplaced: string[];
}

const lateKey = (order: string, choice: string) => `${order}|${choice}`;
/** Rules switched off, to find which ones clash (planwhy.ts). */
export type Off = { has: (rule: string) => boolean };
const NONE: Off = new Set<string>();
/** What it counts against a choice that it moves an order from where the plan in hand has it. No money: it is in the score only. */
const moveInr = (b: Book, order: string, choice: string) => (b.stay && b.stay.on[order] != null && b.stay.on[order] !== choice ? b.stay.inr : 0);
/** Whether an order may use a choice, with some rules switched off. */
const open = (b: Book, order: string, choice: string, off: Off = NONE) => {
  const k = lateKey(order, choice);
  return b.late[k] != null && !b.breaks[k]?.some((r) => !off.has(r));
};
/** The day it is at a site, '2026-12-31'. */
export const siteDay = (site: string, t: number) => new Date(t + tzOffset(t, LOC[site]?.tz)).toISOString().slice(0, 10);
/** The first moment of a site's own day, and its noon. */
const noonOf = (site: string, ymd: string) => {
  const t = Date.parse(`${ymd}T12:00:00Z`);
  return t - tzOffset(t, LOC[site]?.tz);
};
/** Whether a choice keeps a wish that is about one order alone (every kind but `with`). */
export function keepsWish(w: Wish, r: PlanRoute, c: Pick<Choice, 'start' | 'parties'>): boolean {
  if (w.kind === 'with') return true;
  const is = w.kind === 'carrier' ? c.parties.includes(w.value) : w.kind === 'day' ? siteDay(r.legs[0].from, c.start) === w.value : r.legs.some((l) => l.from === w.value || l.to === w.value) || r.stops.some((s) => s.site === w.value);
  return is === w.want;
}
/** Whether two orders may be on one load. */
export function mayShare(a: PlanOrder, b: PlanOrder): boolean {
  if (a.clientId !== b.clientId && (a.pool !== '*' || b.pool !== '*')) return false;
  if (a.temp !== b.temp) return false;
  if (a.hazard && b.hazard && a.hazard !== b.hazard) return false;
  return !((a.hazard && b.sensitive) || (b.hazard && a.sensitive));
}
/** The kinds of load an order may join. Two orders share a kind exactly when `mayShare` allows it. */
function kindsOf(o: PlanOrder, hazards: Set<string>): string[] {
  const base = `${o.pool === '*' ? '*' : o.clientId}|${o.temp}|`;
  if (o.hazard) return [base + o.hazard];
  if (o.sensitive) return [`${base}-`];
  return [`${base}-`, ...[...hazards].filter((h) => h.startsWith(base))];
}

// ---------- prices ----------
export const CBM_KG = 167; // chargeable kg a cbm by air, as the rate catalogue
/** Units of a type a set of orders needs. */
const need = (u: UnitPrice, kg: number, cbm: number) => Math.max(1, Math.ceil(kg / u.kg - 1e-9), Math.ceil(cbm / u.cbm - 1e-9));
/** What a load costs beyond its units, at agreed rates: once, and for each kg. */
const onceOf = (u: UnitPrice, kg: number) => (u.loadInr ?? 0) + kg * (u.kgInr ?? 0);
/** The cheapest way to carry these orders on this choice, or null when none can. */
export function loadOn(b: Book, choice: number, orderIds: string[]): PlanLoad | null {
  const c = b.choices[choice];
  const os = orderIds.map((id) => b.orders.find((o) => o.id === id)!);
  const kg = os.reduce((a, o) => a + o.kg, 0),
    cbm = os.reduce((a, o) => a + o.cbm, 0);
  const trip = b.routes[c.route].trip;
  let best: { l: PlanLoad; inr: number } | null = null;
  for (const u of c.units) {
    const n = need(u, kg, cbm);
    if (trip && n > 1) continue;
    const inr = n * (u.inr + u.riskInr) + onceOf(u, kg);
    if (!best || inr < best.inr - 1e-6) best = { l: { choice, orderIds, unit: u.type, count: n }, inr };
  }
  return best?.l ?? null;
}
/** Pallets a warehouse charges for, as its quote counts them (orders.ts). */
export const palletsOf = (cbm: number) => Math.max(1, Math.ceil(cbm / PALLET_CBM - 1e-9));
/** What a plan costs and causes, by the book's own prices and futures. */
export function figuresOf(b: Book, loads: PlanLoad[]): PlanFigures {
  const by = new Map(b.orders.map((o) => [o.id, o]));
  const f: PlanFigures = { freightInr: 0, refusalInr: 0, latenessInr: 0, shortfallInr: 0, totalInr: 0, scoreInr: 0, lateOrders: 0, daysLate: 0, co2Kg: 0, units: 0, loads: loads.length, unplaced: [] };
  const used = new Map<string, number>();
  const seen = new Set<string>();
  let moves = 0;
  for (const l of loads) {
    const c = b.choices[l.choice];
    const u = c.units.find((x) => x.type === l.unit)!;
    let kg = 0,
      cbm = 0;
    for (const id of l.orderIds) {
      const o = by.get(id)!;
      seen.add(id);
      moves += moveInr(b, id, c.id);
      kg += o.kg;
      cbm += o.cbm;
      const x = b.late[lateKey(id, c.id)];
      f.latenessInr += x.inr;
      f.lateOrders += x.p;
      f.daysLate += x.days;
    }
    const chg = Math.max(kg, cbm * CBM_KG);
    const pallets = c.palletInr ? palletsOf(cbm) : 0;
    f.freightInr += l.count * u.inr + onceOf(u, kg) + chg * c.chgInr + pallets * (c.palletInr ?? 0);
    f.refusalInr += l.count * u.riskInr + chg * c.chgRiskInr + pallets * (c.palletRiskInr ?? 0);
    f.co2Kg += l.count * u.co2Kg + kg * c.co2PerKg;
    if (b.routes[c.route].mode !== 'air') f.units += l.count;
    for (const k of c.commits) used.set(k, (used.get(k) ?? 0) + 1);
  }
  for (const c of b.commitments) f.shortfallInr += Math.max(0, c.needs - (used.get(c.id) ?? 0)) * c.penaltyInr;
  f.unplaced = b.orders.filter((o) => !seen.has(o.id)).map((o) => o.id);
  f.totalInr = f.freightInr + f.refusalInr + f.latenessInr + f.shortfallInr;
  f.scoreInr = f.totalInr + moves + f.unplaced.reduce((a, id) => a + b.unplacedInr[id], 0);
  return f;
}
/** Every hard rule a plan breaks, in plain words; empty when it breaks none. Checked apart from the solver. */
export function ruleBreaks(b: Book, loads: PlanLoad[]): string[] {
  const out: string[] = [];
  const by = new Map(b.orders.map((o) => [o.id, o]));
  const on = new Map<string, number>();
  const used = new Map<string, number>();
  const docks = new Map<string, number>();
  let co2 = 0;
  for (const l of loads) {
    const c = b.choices[l.choice];
    const r = b.routes[c.route];
    const u = c.units.find((x) => x.type === l.unit);
    if (!l.orderIds.length) out.push('A load carries nothing.');
    if (!u || !(l.count >= 1)) {
      out.push(`A load uses ${l.unit}, which this route does not offer.`);
      continue;
    }
    const os = l.orderIds.map((id) => by.get(id)!);
    if (os.reduce((a, o) => a + o.kg, 0) > l.count * u.kg + 1e-3) out.push(`${l.count} × ${u.type} is over its weight.`);
    if (os.reduce((a, o) => a + o.cbm, 0) > l.count * u.cbm + 1e-3) out.push(`${l.count} × ${u.type} is over its volume.`);
    if (r.trip && l.count > 1) out.push('A trip uses more than one truck.');
    if (r.trip && r.stops.some((s) => !os.some((o) => o.destination === s.site))) out.push('A trip has a stop with nothing to deliver.');
    os.forEach((o, i) => {
      on.set(o.id, (on.get(o.id) ?? 0) + 1);
      if (o.readyAt > c.start + 1) out.push(`${o.ref} leaves before it is ready.`);
      if (!b.late[lateKey(o.id, c.id)]) out.push(`${o.ref} is on a load priced for somebody else.`);
      if (o.origin !== r.legs[0].from || !r.stops.some((s) => s.site === o.destination)) out.push(`${o.ref} is on a route that does not serve it.`);
      for (const p of os.slice(i + 1)) if (!mayShare(o, p)) out.push(`${o.ref} and ${p.ref} may not travel together.`);
    });
    for (const k of c.commits) used.set(k, (used.get(k) ?? 0) + 1);
    for (const k of c.docks) docks.set(k, (docks.get(k) ?? 0) + l.count);
    co2 += l.count * u.co2Kg + os.reduce((a, o) => a + o.kg, 0) * c.co2PerKg;
  }
  for (const [id, n] of on) if (n > 1) out.push(`${by.get(id)!.ref} is on ${n} loads.`);
  for (const c of b.commitments) if ((used.get(c.id) ?? 0) > c.free) out.push(`More loads than the space held on ${c.laneKey}.`);
  for (const [k, n] of docks) if (b.docks[k] != null && n > b.docks[k]) out.push(`More trucks than free dock slots at ${k}.`);
  if (b.co2CapKg != null && co2 > b.co2CapKg + 1e-3) out.push('The plan is over the carbon limit.');
  for (const w of b.wishes) if (!keptIn(b, loads, w)) out.push(`The plan does not keep the wish ${w.id}.`);
  return out;
}

/** Whether a plan keeps a wish, for the orders of it that are on a load. */
export function keptIn(b: Book, loads: PlanLoad[], w: Wish): boolean {
  if (w.kind !== 'with') return loads.every((l) => !l.orderIds.some((id) => w.orderIds.includes(id)) || keepsWish(w, b.routes[b.choices[l.choice].route], b.choices[l.choice]));
  const l = loads.find((x) => x.orderIds.includes(w.orderIds[0]));
  return !!l && (w.others ?? []).every((o) => l.orderIds.includes(o) === w.want);
}

// ---------- building the book ----------
export interface PlanInput {
  orders: OrderState[];
  now: number;
  cards: Map<string, Scorecard>;
  lateness: LatenessSettings;
  model: StepModel | null;
  blocked?: { has: (partyId: string) => boolean };
  allocations?: Allocation[];
  /** legs already booked, by `allocationId|week` */
  allocationUsed?: Record<string, number>;
  /** free slots by site and its own day (`dockKey`) */
  docks?: Record<string, number>;
  /** when stock of an item runs out at a site, ms, by `site|sku`; an item not listed is needed by the order's date */
  runsOutAt?: Record<string, number>;
  instructions?: Instruction[];
  /** clients whose contract opts out of shared loads */
  optedOut?: Iterable<string>;
  /** let consenting clients share a load (sharedloads.ts); without it a load holds one client's orders */
  share?: boolean;
  co2CapKg?: number | null;
  /** false lets the plan be late more often than today's where that is cheaper; true unless given */
  noLater?: boolean;
  /** 1 plans for the likely case only */
  futures?: number;
  weights?: Weights;
  /** how long past tenders took to find a carrier (`tenderWaits`) */
  waits?: Waits | null;
  /** carriers are asked no earlier than this many hours before a load leaves; as soon as the plan is made unless given */
  askAheadH?: number;
  /** changes people asked for, kept as rules of the model */
  wishes?: Wish[];
  /** keep pairings that break the ready time or a carrier block, marked as such, so that a clash can be named */
  loose?: boolean;
  /** choices that must stay in the book: those of the plan it is compared with */
  keep?: Iterable<string>;
  /** the loads of the plan in hand, offered as they are; one whose start has passed is offered as soon as a load can leave */
  held?: HeldLoad[];
  /** the rates the team has agreed, as loads are offered at them (agreed.ts); without it every load is at practice prices */
  agreed?: AgreedCtx | null;
  /** carriers that turned an order's load down lately, by order: `carrier|lane` (`refusedLately`). Not asked again for it where a leg has another */
  refused?: Record<string, string[]>;
}

/** `by`: hours from the first ask to a carrier's yes, by mode: `yes` where the first one asked took it, `no` where it did not.
 *  `book`: hours from the last carrier's yes to the start a load can be booked for. All sorted. */
export interface Waits {
  by: Partial<Record<Mode, { yes: number[]; no: number[] }>>;
  book: number[];
}
/** A load is booked to start this long after it is booked, at the soonest. */
const BOOK_AHEAD_H = 2;
/** Fewer refusals than this for a mode, and every mode's are used together; fewer in all, and ASSUMED_NO_H is used. */
const FEW_WAITS = 8;
/** Until there is a record, a refusal is taken to cost two days: an assumption, said in the plan's notes. */
const ASSUMED_NO_H = 48;
/** An open leg nobody has been asked about for this long is given up, not a search still going on. */
const GIVEN_UP_H = 72;
/** What past tenders say about finding a carrier. A leg refused and still open counts for the hours it has taken by
 *  `now`, unless it has been given up.
 *  `bookedAt`: when a load was booked, where it was. */
export function tenderWaits(loads: Iterable<Pick<LoadState, 'legs' | 'shipmentId' | 'status'>>, now: number, bookedAt: (shipmentId: string) => number | undefined = () => undefined): Waits {
  const out: Waits['by'] = {};
  const book: number[] = [];
  for (const l of loads) {
    if (l.status === 'Cancelled') continue;
    const at = l.shipmentId ? bookedAt(l.shipmentId) : undefined;
    const last = Math.max(...l.legs.map((g) => g.accepted?.respondedAt ?? Infinity));
    if (at != null && at >= last) book.push(BOOK_AHEAD_H + (at - last) / H);
    for (const g of l.legs) {
      const first = g.tenders[0];
      const got = g.accepted;
      if (!first || (got ? !got.respondedAt : first.status === 'sent')) continue;
      const last = g.tenders[g.tenders.length - 1];
      if (!got && now - (last.respondedAt ?? last.expiresAt) > GIVEN_UP_H * H) continue;
      const m = (out[g.mode] ??= { yes: [], no: [] });
      m[got === first ? 'yes' : 'no'].push(Math.max(0, ((got?.respondedAt ?? now) - first.sentAt) / H));
    }
  }
  for (const m of Object.values(out)) (m.yes.sort((a, b) => a - b), m.no.sort((a, b) => a - b));
  return { by: out, book: book.sort((a, b) => a - b) };
}

const day = (t: number) => Math.floor(t / D);
const offsets = new Map<string, number>();
/** A site and one of its own days. */
export function dockKey(site: string, t: number): string {
  const k = `${site}|${day(t)}`;
  let o = offsets.get(k);
  if (o == null) offsets.set(k, (o = tzOffset(t, LOC[site]?.tz)));
  return `${site}|${day(t + o)}`;
}

type PlannedLoad = Pick<LoadState, 'legs' | 'shipmentId' | 'status' | 'orderIds' | 'laneId' | 'startAt'>;
/** The carriers a load is with or waiting on, a leg each: carrier, lane and the week it leaves. */
function asksOf(l: PlannedLoad): [string, string, number][] {
  const legs = laneById(l.laneId)?.legs;
  if (!legs) return [];
  const at = legsAt({ legs } as PlanRoute, l.startAt, []);
  return l.legs.flatMap((g, i): [string, string, number][] => {
    const party = (g.accepted ?? g.live)?.partyId;
    return party && at[i] && g.mode !== 'warehouse' ? [[party, laneKeyOf(g.mode, g.from, g.to), weekStart(at[i].milestones[0].plannedAt)]] : [];
  });
}
/** A carrier's no on an order's load counts for this long when the order is planned again. */
export const REFUSED_D = 3;
/** The carriers that turned down, or let lapse, a load of each order in the last days: `carrier|lane`. */
export function refusedLately(loads: Iterable<Pick<LoadState, 'legs' | 'orderIds'>>, now: number): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const l of loads)
    for (const g of l.legs) for (const t of g.tenders) {
      if ((t.status !== 'rejected' && t.status !== 'expired') || now - (t.respondedAt ?? t.expiresAt) > REFUSED_D * D) continue;
      for (const id of l.orderIds) (out[id] ??= []).push(`${t.partyId}|${laneKeyOf(g.mode, g.from, g.to)}`);
    }
  return out;
}

/** What the plan needs, read from the workspace's own records. Pure. */
export function planInput(
  w: { events: KernelEvent[]; orders: Map<string, OrderState>; shipments: Map<string, ShipmentState>; cards: Map<string, Scorecard>; lateness: LatenessSettings; blocked: { has: (partyId: string) => boolean }; contracts: Map<string, { terms: { sharedLoads?: boolean } }>; loads?: Map<string, PlannedLoad> },
  now: number,
  model: StepModel | null,
  more: Pick<PlanInput, 'co2CapKg' | 'noLater' | 'share' | 'futures' | 'agreed'> = {},
): PlanInput {
  const { allocations } = projectAllocations(w.events);
  const vols = weeklyVolumes(w.shipments.values());
  const allocationUsed: Record<string, number> = {};
  for (const a of allocations) for (const [week, by] of vols.get(a.laneKey) ?? []) allocationUsed[`${a.id}|${week}`] = by.get(a.partyId) ?? 0;
  // a load approved but not booked yet has taken its space too
  for (const l of w.loads?.values() ?? []) if (l.status === 'Planning' || l.status === 'Tendering' || l.status === 'Covered') for (const [party, lane, week] of asksOf(l)) for (const a of allocations) if (a.partyId === party && a.laneKey === lane) allocationUsed[`${a.id}|${week}`] = (allocationUsed[`${a.id}|${week}`] ?? 0) + 1;
  const st = projectDocks(w.events, w.shipments, now);
  const docks: Record<string, number> = {};
  for (const [site, su] of st.setup)
    for (let i = 0; i < 60; i++) {
      const t = now + i * D;
      docks[dockKey(site, t)] = slotsOf(su, dayStart(site, t)).length * su.docks;
    }
  for (const a of st.appts) if (a.status !== 'cancelled' && a.status !== 'missed') {
    const k = dockKey(a.site, a.start);
    if (docks[k] != null) docks[k] = Math.max(0, docks[k] - 1);
  }
  const runsOutAt: Record<string, number> = {};
  for (const p of projectInventory(w.events, w.shipments.values(), now, undefined, ordersByShipment(w.orders)).positions) if (p.outInD != null && p.outInD < STOCK_HORIZON_D) runsOutAt[`${p.site}|${p.sku}`] = now + p.outInD * D;
  return { orders: [...w.orders.values()], now, cards: w.cards, lateness: w.lateness, model, blocked: w.blocked, allocations, allocationUsed, docks, runsOutAt, waits: w.loads ? tenderWaits(w.loads.values(), now, (id) => w.shipments.get(id)?.createdAt) : null, refused: w.loads ? refusedLately(w.loads.values(), now) : undefined, instructions: projectInstructions(w.events).active, optedOut: [...w.contracts].filter(([, c]) => optedOut(c.terms)).map(([id]) => id), ...more };
}

/** What lateness costs on an order, part by part, from the settings the whole app uses (lateness.ts). */
export function latePartsOf(o: OrderState, st: LatenessSettings, runsOutAt: Record<string, number> = {}): LatePart[] {
  const out: LatePart[] = [];
  const c = st.clients.get(o.clientId);
  if (c && (c.perDay || c.perLate)) out.push({ what: 'late-delivery penalty', from: o.requiredAt, perDay: c.perDay ?? 0, perLate: c.perLate ?? 0, cap: c.cap || undefined, source: 'entered for this client' });
  const s = st.sites.get(o.destination);
  if (s) {
    const need = o.lines.map((l) => ({ l, at: runsOutAt[`${o.destination}|${l.sku}`] ?? o.requiredAt }));
    if (s.stockoutPerLineDay) for (const { l, at } of need) out.push({ what: `stock of ${l.sku} running out`, from: at, perDay: s.stockoutPerLineDay, perLate: 0, source: 'entered for this site' });
    if (s.stoppagePerDay && need.length) out.push({ what: 'the line standing', from: Math.min(...need.map((x) => x.at)), perDay: s.stoppagePerDay, perLate: 0, source: 'entered for this site' });
  }
  if (!out.length) {
    const premium = CLIENT[o.clientId]?.sla === 'premium';
    out.push({ what: `flat figure for a ${premium ? 'premium' : 'standard'} client`, from: o.requiredAt, perDay: premium ? FALLBACK.premium : FALLBACK.standard, perLate: 0, source: 'assumption: nothing entered' });
  }
  return out;
}
/** The cost of one arrival, and the days past the required date. */
export function costOfArrival(o: Pick<PlanOrder, 'late' | 'requiredAt'>, at: number): { inr: number; days: number } {
  return { inr: o.late.reduce((a, p) => a + chargeFor(p, (at - p.from) / D), 0), days: Math.max(0, (at - o.requiredAt) / D) };
}
function lateOver(o: PlanOrder, planned: number, delay: number[]) {
  let inr = 0,
    p = 0,
    days = 0;
  for (const h of delay) {
    const x = costOfArrival(o, planned + h * H);
    inr += x.inr;
    days += x.days;
    if (x.days > 0) p++;
  }
  return { inr: inr / delay.length, p: p / delay.length, days: days / delay.length };
}

/** A route's legs with their planned times, as the lane book lays them out: 12 hours between legs. */
export function legsAt(r: PlanRoute, start: number, parties: string[]): LegState[] {
  let t = start;
  return r.legs.map((l, i) => {
    const { ms, end } = legMilestones(l, t, i === r.legs.length - 1);
    t = end + 12 * H;
    return { seq: i + 1, mode: l.mode, partyId: parties[i], from: l.from, to: l.to, milestones: ms, details: {} } as unknown as LegState;
  });
}

/** The containers or trucks a route's loads may use; by air, one entry for loose cargo. */
export function typesOf(r: PlanRoute): { type: string; kg: number; cbm: number }[] {
  if (r.mode === 'air') return [{ type: 'Loose', kg: Infinity, cbm: Infinity }];
  if (r.mode === 'ocean') return ['20GP', '40GP', '40HC'].map((type) => ({ type, ...oceanUnit(type) }));
  if (LOC[r.legs[0].from]?.country === 'IN') return TRIP_TRUCKS.map((t) => ({ type: t.type, kg: t.kg, cbm: t.cbm }));
  return [{ type: '13.6 m trailer', kg: 24_000, cbm: 90 }];
}
/** A choice's id: a load of a plan in hand is found again by it (planchange.ts). */
export const choiceId = (r: Pick<PlanRoute, 'id'>, start: number, parties: string[], tariff = '') => `${r.id}@${start}:${parties.join('+')}${tariff ? `#${tariff}` : ''}`;

/** Makes choices one at a time, so that today's plan and the model price a load by exactly the same rule. */
class Maker {
  readonly choices: Choice[] = [];
  private readonly at = new Map<string, number>();
  readonly weights: Weights;
  readonly x: PlanInput;
  readonly orders: PlanOrder[];
  readonly routes: PlanRoute[];
  readonly commitments: Commitment[];
  readonly tariffs: Tariffs;
  constructor(x: PlanInput, orders: PlanOrder[], routes: PlanRoute[], commitments: Commitment[], tariffs: Tariffs) {
    this.x = x;
    this.tariffs = tariffs;
    this.orders = orders;
    this.routes = routes;
    this.commitments = commitments;
    this.weights = x.weights ?? activeWeights();
    const w = Object.values(x.waits?.by ?? {});
    const yes = w.reduce((a, m) => a + m.yes.length, 0),
      no = w.reduce((a, m) => a + m.no.length, 0);
    this.usual = yes + no >= 20 ? yes / (yes + no) : null;
  }
  ok = (p: string) => !this.x.blocked?.has(p);
  /** carriers a load may be made with; a loose book holds blocked ones too */
  offered = (p: string) => !!this.x.loose || this.ok(p);
  /** Whether a carrier has just turned a leg down for one of these orders, where another could take it. */
  refusing(ids: string[], r: PlanRoute, i: number, partyId: string, tariff = '', start = 0): boolean {
    const no = ids.flatMap((id) => this.x.refused?.[id] ?? []);
    if (!no.length) return false;
    const on = (p: string) => no.includes(`${p}|${laneKeyOf(r.legs[i].mode, r.legs[i].from, r.legs[i].to)}`);
    return on(partyId) && this.tariffs.carriers(tariff, r, i, typesOf(r).map((t) => t.type), start).some((p) => !on(p) && this.ok(p));
  }
  /** Carriers for each leg that may be used. */
  carriers(r: PlanRoute, tariff = '', start = 0): string[][] {
    return r.legs.map((_, i) => this.tariffs.carriers(tariff, r, i, typesOf(r).map((t) => t.type), start).filter(this.offered));
  }
  /** how often first asks are taken, over all carriers; null with too few to say */
  private readonly usual: number | null;
  /** the chance a carrier takes a load: its own record, leaning on what is usual here where it is short (scorecards' weight, 6) */
  private accept(partyId: string) {
    const c = this.x.cards.get(partyId);
    if (this.usual == null) return c?.acceptPct ?? 0.8;
    return ((c?.accepted ?? 0) + 6 * this.usual) / ((c?.tenders ?? 0) + 6);
  }
  commitsOf(legs: LegState[]): string[] {
    const out: string[] = [];
    for (const l of legs) {
      if (l.mode === 'warehouse') continue;
      const week = weekStart(l.milestones[0].plannedAt);
      const c = this.commitments.find((k) => k.partyId === l.partyId && k.week === week && k.laneKey === laneKeyOf(l.mode, l.from, l.to));
      if (c) out.push(c.id);
    }
    return out;
  }
  /** The choice, or -1 where some carrier has no price in any size (agreed rates only). */
  make(route: number, start: number, parties: string[], tariff = ''): number {
    const id = choiceId(this.routes[route], start, parties, tariff);
    const hit = this.at.get(id);
    if (hit != null) return hit;
    const r = this.routes[route];
    const legs = legsAt(r, start, parties);
    const commits = this.commitsOf(legs);
    const held = (i: number) => commits.some((k) => k.includes(`|${parties[i]}|${laneKeyOf(r.legs[i].mode, r.legs[i].from, r.legs[i].to)}|`));
    const types = typesOf(r).filter((t) => r.legs.every((_, i) => this.tariffs.leg(tariff, r, i, t.type, start).by.has(parties[i])));
    if (!types.length) return -1;
    /** expected extra for a refusal on leg i: what the cheapest other carrier would cost more for this much freight */
    const risk = (i: number, type: string, of: (p: LegPrice) => number) => {
      if (held(i)) return 0;
      const by = this.tariffs.leg(tariff, r, i, type, start).by;
      const other = Math.min(...[...by].filter(([p]) => p !== parties[i] && this.offered(p)).map(([, p]) => of(p)));
      return Number.isFinite(other) ? (1 - this.accept(parties[i])) * Math.max(0, other - of(by.get(parties[i])!)) : 0;
    };
    const units: UnitPrice[] = [];
    let chgInr = 0,
      chgRiskInr = 0,
      palletInr = 0,
      palletRiskInr = 0,
      co2PerKg = 0;
    const air = r.mode === 'air';
    for (const t of types) {
      const u: UnitPrice = { type: t.type, kg: t.kg, cbm: t.cbm, inr: 0, riskInr: 0, co2Kg: 0 };
      let once = 0,
        perKg = 0,
        agreed = 0;
      // a card may charge by the unit, the kg and the load at once: a refusal is weighed on a unit filled as usual, or a tonne by air
      const typical = air ? 1000 : t.kg * REFERENCE_FILL;
      r.legs.forEach((l, i) => {
        const at = this.tariffs.leg(tariff, r, i, t.type, start);
        const p = at.by.get(parties[i])!;
        if (at.basis === 'agreed') agreed++;
        // the practice prices by the chargeable kg and by the pallet are the same whatever unit carries the load
        if (t === types[0]) {
          chgInr += p.chg;
          chgRiskInr += risk(i, t.type, (q) => q.chg);
          palletInr += p.pallet;
          palletRiskInr += risk(i, t.type, (q) => q.pallet);
          if (air) co2PerKg += quoteCo2(parties[i], l.mode, l.from, l.to, 1000).kg / 1000;
        }
        u.inr += p.unit;
        once += p.load;
        perKg += p.kg;
        u.riskInr += risk(i, t.type, (q) => q.unit + q.load + q.kg * typical);
        // a unit emits about the same full or part full (consolidate.ts, an assumption)
        if (!air && l.mode !== 'warehouse') u.co2Kg += ((t.kg / 1000) * REFERENCE_FILL * (r.trip ? r.km : distanceKm(l.from, l.to)) * INTENSITY[l.mode as Exclude<Mode, 'warehouse'>]) / 1000;
      });
      units.push({ ...u, ...(once ? { loadInr: once } : {}), ...(perKg ? { kgInr: perKg } : {}), ...(agreed ? { agreedLegs: agreed } : {}) });
    }
    const docks = r.stops.map((s) => dockKey(s.site, start + s.offH * H)).filter((k) => this.x.docks?.[k] != null);
    this.choices.push({ id, route, start, parties, ...(tariff ? { tariff } : {}), units, chgInr, chgRiskInr, ...(palletInr ? { palletInr, palletRiskInr } : {}), co2PerKg, delay: [0], commits, docks });
    this.at.set(id, this.choices.length - 1);
    return this.choices.length - 1;
  }
  /** Ask the twin how late each choice made since `from` arrives. The same draws for every choice, so a difference is the choice. */
  learn(from = 0) {
    const m = this.x.model;
    if (!m) return;
    const n = Math.max(1, this.x.futures ?? FUTURES);
    // the twin's answer depends on the route, the carriers and the day; two starts on a day share it
    const key = (c: Choice) => `${c.route}|${c.parties.join('+')}|${day(c.start)}`;
    const done = new Map<string, number[]>();
    for (const c of this.choices.slice(0, from)) done.set(key(c), c.delay);
    const ask = new Map<string, Choice>();
    for (const c of this.choices.slice(from)) if (!done.has(key(c)) && !ask.has(key(c))) ask.set(key(c), c);
    const ships = [...ask].map(([k, c]) => {
      const legs = legsAt(this.routes[c.route], c.start, c.parties);
      const ms = legs[legs.length - 1].milestones;
      return { id: k, legs, modes: [...new Set(legs.map((l) => l.mode))], plan: { clientId: '', ref: k }, plannedEta: ms[ms.length - 1].plannedAt, events: [] } as unknown as ShipmentState;
    });
    const zero = Object.fromEntries(ships.map((s) => [s.id, 0]));
    const flat = { standard: 0, premium: 0, of: () => ({ perDay: 0, perLate: 0, parts: [], assumed: true }) };
    const r = runTwin(m, ships, this.x.now, null, [], Math.max(n, 21), flat, undefined, undefined, Object.fromEntries(ships.map((s) => [s.id, 41])), zero);
    for (const s of r.ships) done.set(s.sid, n === 1 ? [s.base.grid[10]] : s.base.grid);
    for (const c of this.choices.slice(from)) c.delay = done.get(key(c)) ?? [0];
  }
  /** Add to each choice the time it may lose finding carriers, beyond what there is before its start. The same luck for all. */
  waitFor() {
    const w = this.x.waits;
    if (!w || this.x.futures === 1) return;
    let all = Object.values(w.by).flatMap((m) => m.no).sort((a, b) => a - b);
    if (all.length < FEW_WAITS) all = [ASSUMED_NO_H];
    const LUCK = 40;
    const r = rng(1453);
    const luck = Array.from({ length: LUCK }, () => Array.from({ length: 8 }, () => [r(), r()] as const));
    const books = luck.map(() => r());
    const at = (xs: number[], u: number) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(u * xs.length))] : 0);
    for (const c of this.choices) {
      const legs = this.routes[c.route].legs;
      const ahead = Math.min((c.start - this.x.now) / H, this.x.askAheadH ?? Infinity);
      const held = legs.map((l, i) => c.commits.some((k) => k.includes(`|${c.parties[i]}|${laneKeyOf(l.mode, l.from, l.to)}|`)));
      const slips = luck.map((us, k) => {
        let h = 0;
        legs.forEach((l, i) => {
          const [u, v] = us[i % us.length];
          const m = w.by[l.mode];
          const no = !held[i] && u < 1 - this.accept(c.parties[i]);
          h = Math.max(h, no ? at(m && m.no.length >= FEW_WAITS ? m.no : all, v) : at(m?.yes ?? [], v));
        });
        return Math.max(0, h + (w.book.length ? at(w.book, books[k]) : BOOK_AHEAD_H) - ahead);
      });
      if (!slips.some((q) => q > 0)) continue;
      c.slipH = slips.reduce((a, q) => a + q, 0) / slips.length;
      const sums = c.delay.flatMap((q) => slips.map((z) => q + z)).sort((a, b) => a - b);
      // as many values as the futures have, each the mean of an equal share of them
      const n = Math.max(21, c.delay.length);
      c.delay = Array.from({ length: n }, (_, i) => {
        const part = sums.slice(Math.floor((i * sums.length) / n), Math.floor(((i + 1) * sums.length) / n));
        return part.reduce((a, q) => a + q, 0) / part.length;
      });
    }
  }
}

const roadOnly = (legs: LaneLeg[]) => legs.length === 1 && legs[0].mode === 'road' && LOC[legs[0].from]?.country === 'IN' && LOC[legs[0].to]?.country === 'IN';

/** The routes open to the orders: every lane of the book that serves them, then trips that save distance. */
function routesFor(orders: PlanOrder[]): { routes: PlanRoute[]; serves: Map<string, Set<number>> } {
  const routes: PlanRoute[] = [];
  const serves = new Map<string, Set<number>>(orders.map((o) => [o.id, new Set<number>()]));
  const at = new Map<string, number>();
  const road = new Map<string, Map<string, { laneId: string; ids: string[] }>>(); // origin → destination
  for (const o of orders)
    for (const l of lanesFor(o.origin, o.destination, o.clientId)) {
      let i = at.get(l.id);
      if (i == null) {
        const modes = l.legs.map((x) => x.mode);
        i = routes.length;
        at.set(l.id, i);
        routes.push({ id: l.id, label: l.label, laneId: l.id, mode: modes.includes('ocean') ? 'ocean' : modes.includes('air') ? 'air' : 'road', legs: l.legs, stops: [{ site: o.destination, offH: laneDuration(l.id) / H }], trip: false, km: 0 });
      }
      serves.get(o.id)!.add(i);
      if (roadOnly(l.legs)) {
        const m = road.get(o.origin) ?? new Map<string, { laneId: string; ids: string[] }>();
        const e = m.get(o.destination) ?? { laneId: l.id, ids: [] };
        if (!e.ids.includes(o.id)) e.ids.push(o.id);
        m.set(o.destination, e);
        road.set(o.origin, m);
      }
    }
  for (const [origin, m] of road) {
    const sites = [...m.keys()].sort();
    const km = (a: string, b: string) => distanceKm(a, b);
    const add = (set: string[]) => {
      // the shortest order of the stops, last stop open: the empty run home is not priced, as in the rate cards
      let best: { seq: string[]; km: number } | null = null;
      const walk = (left: string[], seq: string[], sum: number) => {
        if (!left.length) {
          if (!best || sum < best.km) best = { seq, km: sum };
          return;
        }
        for (const s of left) walk(left.filter((x) => x !== s), [...seq, s], sum + km(seq[seq.length - 1] ?? origin, s));
      };
      walk(set, [], 0);
      const b = best as unknown as { seq: string[]; km: number };
      const apart = set.reduce((a, s) => a + km(origin, s), 0);
      if (b.km > 0.85 * apart) return;
      let sum = 0,
        prev = origin;
      const stops = b.seq.map((s, i) => {
        sum += km(prev, s);
        prev = s;
        return { site: s, offH: sum * PACE_H + i * STOP_H };
      });
      const lastSite = b.seq[b.seq.length - 1];
      const i = routes.length;
      routes.push({ id: `trip:${origin}>${b.seq.join('>')}`, label: `Trip: ${b.seq.map((s) => LOC[s]?.name ?? s).join(', then ')}`, laneId: m.get(lastSite)!.laneId, mode: 'road', legs: [{ mode: 'road', from: origin, to: lastSite, transitH: stops[stops.length - 1].offH }], stops, trip: true, km: b.km });
      for (const s of set) for (const id of m.get(s)!.ids) serves.get(id)!.add(i);
    };
    for (let a = 0; a < sites.length; a++)
      for (let c = a + 1; c < sites.length; c++) {
        add([sites[a], sites[c]]);
        if (MAX_STOPS >= 3) for (let e = c + 1; e < sites.length; e++) add([sites[a], sites[c], sites[e]]);
      }
  }
  return { routes, serves };
}

/** The ready times to start at, thinned to `MAX_STARTS`: neighbours are joined, closest first, keeping the later one. */
function startsOf(times: number[], max = MAX_STARTS): number[] {
  const s = [...new Set(times)].sort((a, b) => a - b);
  while (s.length > max) {
    let k = 0;
    for (let i = 1; i < s.length - 1; i++) if (s[i + 1] - s[i] < s[k + 1] - s[k]) k = i;
    s.splice(k, 1);
  }
  return s;
}

export interface Built {
  book: Book;
  /** today's plan, step by step, in the same choices and prices */
  today: PlanLoad[];
}
const readyFrom = (o: { readyAt: number }, now: number) => Math.max(now + 2 * H, o.readyAt);

/** The book for the open orders ready within the horizon, with today's step-by-step plan beside it. */
export function buildBook(x: PlanInput): Built {
  const instructions = x.instructions ?? [];
  const out = new Set(x.optedOut ?? []);
  const notes: string[] = [];
  const open = x.orders.filter((o) => o.status === 'Open' && o.readyAt <= x.now + HORIZON_D * D);
  const states = new Map(open.map((o) => [o.id, o]));
  const all: PlanOrder[] = open.map((o) => {
    const g = goodsOf(o, instructions);
    const alone = !x.share || out.has(o.clientId) || !!noShareRule(o, instructions);
    return { id: o.id, ref: o.ref, clientId: o.clientId, origin: o.origin, destination: o.destination, kg: o.weightKg, cbm: o.volumeCbm, readyAt: readyFrom(o, x.now), requiredAt: o.requiredAt, pool: alone ? o.clientId : '*', temp: g.temp, hazard: g.hazard, sensitive: g.sensitive, late: latePartsOf(o, x.lateness, x.runsOutAt) };
  });
  const tariffs = new Tariffs(x.agreed);
  // an order every route of which has a leg nobody has agreed a rate for is left out and named, never planned at a made-up price
  const known = routesFor(all);
  const pricedOn = (o: PlanOrder, i: number) => tariffs.priced(tariffs.of(o.clientId, known.routes[i]), known.routes[i], typesOf(known.routes[i]).map((t) => t.type), o.readyAt);
  const noRate: NoRateOrders[] = [];
  const orders = all.filter((o) => {
    const on = [...known.serves.get(o.id)!];
    if (!on.length || on.some((i) => pricedOn(o, i))) return true;
    let g = noRate.find((q) => q.clientId === o.clientId && q.origin === o.origin && q.destination === o.destination);
    if (!g) noRate.push((g = { clientId: o.clientId, origin: o.origin, destination: o.destination, orderIds: [], refs: [] }));
    g.orderIds.push(o.id);
    g.refs.push(o.ref);
    return false;
  });
  const { routes, serves } = noRate.length ? routesFor(orders) : known;
  const skipped = orders.filter((o) => [...serves.get(o.id)!].some((i) => !routes[i].trip && !tariffs.priced(tariffs.of(o.clientId, routes[i]), routes[i], typesOf(routes[i]).map((t) => t.type), o.readyAt)));
  const own = orders.filter((o) => [...serves.get(o.id)!].some((i) => tariffs.of(o.clientId, routes[i]))).length;
  const first = weekStart(x.now);
  const commitments: Commitment[] = [];
  const lastReady = Math.max(x.now, ...orders.map((o) => o.readyAt));
  for (const a of x.allocations ?? [])
    for (let w = first; w < x.now + (HORIZON_D + 7) * D; w += WEEK) {
      if (a.from > w || a.to <= w) continue;
      const used = x.allocationUsed?.[`${a.id}|${w}`] ?? 0;
      // a minimum is only counted in weeks the known orders nearly cover: orders still to come may fill the others
      const whole = w + WEEK <= lastReady + 3 * D;
      commitments.push({ id: `${a.id}|${a.partyId}|${a.laneKey}|${w}`, partyId: a.partyId, laneKey: a.laneKey, week: w, free: Math.max(0, a.perWeek - used), needs: whole ? Math.max(0, (a.minPerWeek ?? 0) - used) : 0, penaltyInr: a.penaltyInr ?? 0 });
    }
  const mk = new Maker(x, orders, routes, commitments, tariffs);
  const today = stepByStep(mk, states);
  // a trip of the plan in hand that no list above has is offered again; a lane that is gone from the lane book is not
  const heldOn = (x.held ?? []).flatMap((l) => {
    let i = routes.findIndex((r) => r.id === l.route.id);
    if (i < 0 && !l.route.trip) return [];
    if (i < 0) i = routes.push(l.route) - 1;
    for (const id of l.orderIds) serves.get(id)?.add(i);
    return [{ ...l, i, start: Math.max(l.start, x.now + 2 * H) }];
  });
  const inHand = new Set(heldOn.flatMap((l) => l.orderIds));

  const wishes = x.wishes ?? [];
  const named = new Set(wishes.flatMap((w) => [...w.orderIds, ...(w.others ?? [])]));
  // every start and carrier for each route, over the orders that could use it
  const byRoute = routes.map((_, i) => orders.filter((o) => serves.get(o.id)!.has(i)));
  routes.forEach((r, i) => {
    const os = byRoute[i];
    if (!os.length) return;
    // the clients on this route, by whose rates they are planned at
    const tariffsOn = [...new Set(os.map((o) => tariffs.of(o.clientId, r)))];
    const pathsAt = (tariff: string, start: number) => {
      const legs = mk.carriers(r, tariff, start);
      if (legs.some((l) => !l.length)) return [];
      let paths: string[][] = [[]];
      for (const l of legs) paths = paths.flatMap((p) => l.map((c) => [...p, c]));
      return paths;
    };
    const usual = tariffsOn.includes('') ? pathsAt('', 0) : [];
    if (!usual.length && tariffsOn.join() === '') return;
    const starts = new Set(startsOf(os.map((o) => o.readyAt), r.trip ? 8 : MAX_STARTS));
    // an order somebody asked about may leave when it is ready, and on the day they asked for, whoever else is ready then
    for (const o of os)
      if (named.has(o.id)) {
        starts.add(o.readyAt);
        // kept off its day, it can wait for one of the next three
        if (wishes.some((w) => w.kind === 'day' && !w.want && w.orderIds.includes(o.id))) for (let i = 1; i <= 3; i++) starts.add(noonOf(o.origin, siteDay(o.origin, o.readyAt + i * D)));
        for (const w of wishes) if (w.kind === 'day' && w.want && w.orderIds.includes(o.id)) for (const t of [noonOf(o.origin, w.value), ...(siteDay(o.origin, o.readyAt) === w.value ? [o.readyAt] : [])]) if (t >= x.now + 2 * H) starts.add(t);
      }
    // an order new to the plan in hand may leave when it is ready, or with a load that is already planned
    if (x.held) {
      for (const o of os) if (!inHand.has(o.id)) starts.add(o.readyAt);
      for (const l of heldOn) if (l.i === i) starts.add(l.start);
    }
    for (const s of starts) for (const t of tariffsOn) for (const p of t ? pathsAt(t, s) : usual) mk.make(i, s, p, t);
  });
  const heldAt = heldOn.filter((l) => l.parties.every(mk.offered) && l.orderIds.some((id) => orders.some((o) => o.id === id && tariffs.of(o.clientId, routes[l.i]) === (l.tariff ?? '')))).map((l) => mk.make(l.i, l.start, l.parties, l.tariff)).filter((i) => i >= 0);
  mk.learn();
  mk.waitFor();
  const by = new Map(orders.map((o) => [o.id, o]));
  const late: Book['late'] = {};
  const able = (c: Choice) => byRoute[c.route].filter((o) => tariffs.of(o.clientId, routes[c.route]) === (c.tariff ?? '') && (o.readyAt <= c.start + 1 || (x.loose && named.has(o.id))) && (c.start - o.readyAt <= WINDOW_D * D || named.has(o.id)));
  /** the rules an order breaks on a choice */
  const broken = (o: PlanOrder, c: Choice) => [...(x.refused?.[o.id] ? c.parties.filter((p, i) => mk.refusing([o.id], routes[c.route], i, p, c.tariff, c.start)).map((p) => `refused:${p}`) : []), ...wishes.filter((w) => w.orderIds.includes(o.id) && !keepsWish(w, routes[c.route], c)).map((w) => `wish:${w.id}`), ...(o.readyAt > c.start + 1 ? [`ready:${o.id}`] : []), ...[...new Set(c.parties)].filter((p) => !mk.ok(p)).map((p) => `blocked:${p}`)];
  const price = (c: Choice, o: PlanOrder) => {
    const stop = routes[c.route].stops.find((s) => s.site === o.destination)!;
    return (late[lateKey(o.id, c.id)] ??= lateOver(o, c.start + stop.offH * H, c.delay));
  };
  for (const l of today) for (const id of l.orderIds) price(mk.choices[l.choice], by.get(id)!);
  for (const c of mk.choices) for (const o of able(c)) price(c, o);
  // drop a carrier path another one beats on price, on lateness for every order and on nothing committed: it can't be in the best plan
  // (one that breaks a rule the other keeps, a wish say, does not beat it)
  const breaks: Book['breaks'] = {};
  for (const c of mk.choices) for (const o of byRoute[c.route]) if (late[lateKey(o.id, c.id)]) {
    const k = broken(o, c);
    if (k.length) breaks[lateKey(o.id, c.id)] = k;
  }
  const wanted = new Set(x.keep ?? []);
  const keep = new Set<number>(today.map((l) => l.choice));
  mk.choices.forEach((c, i) => wanted.has(c.id) && keep.add(i));
  for (const i of heldAt) keep.add(i);
  const noWorse = (a: Choice, b: Choice, os: PlanOrder[]) => os.every((o) => (breaks[lateKey(o.id, a.id)] ?? []).every((r) => breaks[lateKey(o.id, b.id)]?.includes(r)));
  const groups = new Map<string, number[]>();
  mk.choices.forEach((c, i) => {
    const k = `${c.route}|${c.start}|${c.tariff ?? ''}`;
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });
  const beats = (a: Choice, b: Choice, os: PlanOrder[]) => a.commits.every((k) => b.commits.includes(k)) && b.commits.every((k) => a.commits.includes(k)) && a.chgInr + a.chgRiskInr <= b.chgInr + b.chgRiskInr + 1e-9 && (a.palletInr ?? 0) + (a.palletRiskInr ?? 0) <= (b.palletInr ?? 0) + (b.palletRiskInr ?? 0) + 1e-9 && b.units.every((u) => a.units.some((v) => v.type === u.type && v.inr + v.riskInr <= u.inr + u.riskInr + 1e-6 && (v.loadInr ?? 0) <= (u.loadInr ?? 0) + 1e-6 && (v.kgInr ?? 0) <= (u.kgInr ?? 0) + 1e-9)) && os.every((o) => late[lateKey(o.id, a.id)].inr <= late[lateKey(o.id, b.id)].inr + 1e-6) && noWorse(a, b, os);
  for (const ids of groups.values()) {
    const os = able(mk.choices[ids[0]]);
    if (!os.length) continue;
    const left: number[] = [];
    for (const i of ids) {
      if (left.some((j) => beats(mk.choices[j], mk.choices[i], os))) continue;
      for (let k = left.length - 1; k >= 0; k--) if (beats(mk.choices[i], mk.choices[left[k]], os)) left.splice(k, 1);
      left.push(i);
    }
    for (const i of left) keep.add(i);
  }
  const at = new Map<number, number>();
  const choices = mk.choices.filter((_, i) => keep.has(i) && (at.set(i, at.size), true));
  const ids = new Set(choices.map((c) => c.id));
  for (const k of Object.keys(late)) if (!ids.has(k.slice(k.indexOf('|') + 1))) (delete late[k], delete breaks[k]);
  const unplacedInr: Record<string, number> = {};
  const book: Book = { now: x.now, orders, routes, choices, late, commitments, docks: x.docks ?? {}, co2CapKg: x.co2CapKg ?? null, noLater: x.noLater !== false, unplacedInr, futures: x.model ? Math.max(1, x.futures ?? FUTURES) : 1, notes, wishes, breaks, ...(noRate.length ? { noRate } : {}) };
  const biggest = Math.max(1, ...choices.flatMap((c) => c.units.map((u) => u.inr + u.riskInr + onceOf(u, Number.isFinite(u.kg) ? u.kg : 15_000))));
  for (const o of orders) unplacedInr[o.id] = 50 * biggest * Math.max(1, Math.ceil(o.kg / 15_000), Math.ceil(o.cbm / 60));
  const asked = Object.values(x.waits?.by ?? {}).reduce((a, m) => a + m.no.length, 0);
  if (x.waits && x.futures !== 1) notes.push(asked >= FEW_WAITS ? `How long a new carrier takes to find is learnt from ${asked} past refusals.` : `Too few refusals on record to learn from, so one is taken to cost ${ASSUMED_NO_H} hours: an assumption.`);
  if (own) notes.push(own === orders.length ? 'Priced at the rates the team has agreed with carriers.' : `${own} of ${orders.length} orders are priced at the rates the team has agreed with carriers, the others at practice prices.`);
  if (skipped.length) notes.push(`${skipped.length > 3 ? `${skipped.length} orders` : skipped.map((o) => o.ref).join(', ')} could also go another way that nobody has an agreed rate for, so that way is not compared.`);
  if (!x.model) notes.push('No delay history to learn from yet, so every load is taken to arrive as planned.');
  if (orders.some((o) => o.late.some((p) => p.source.startsWith('assumption')))) notes.push('Where no cost of lateness is entered for a client or site, the flat figure per client tier is used: an assumption.');
  return { book, today: today.map((l) => ({ ...l, choice: at.get(l.choice)! })) };
}

/**
 * Today's plan: the steps a planner takes with the app's own screens, each done well. Orders are grouped by the
 * consolidation finder (and the shared-loads finder when clients may share), road orders by the trip planner where that is
 * cheaper; each group takes the cheapest route that is on time by plan, else the fastest; the cheapest container or
 * truck; the best-ranked carrier with space, one leg after another. It leaves when its last order is ready.
 */
function stepByStep(mk: Maker, states: Map<string, OrderState>): PlanLoad[] {
  const { x, orders, routes } = mk;
  const spent = new Map<string, number>(); // commitment → loads
  const docks = new Map<string, number>();
  const by = new Map(orders.map((o) => [o.id, o]));
  const routeOf = new Map(routes.map((r, i) => [r.id, i]));
  const book = (): Book => ({ now: x.now, orders, routes, choices: mk.choices, late: {}, commitments: mk.commitments, docks: x.docks ?? {}, co2CapKg: null, noLater: false, unplacedInr: {}, futures: 1, notes: [], wishes: [], breaks: {} });
  /** the best-ranked carrier for each leg, by the app's own ranking, passing over blocked ones and full space */
  const ranked = (ids: string[], i: number, start: number, kg: number, cbm: number, eqType: string, tariff: string): string[] | null => {
    const r = routes[i];
    const parties: string[] = [];
    for (let k = 0; k < r.legs.length; k++) {
      const eq: Equipment = { mode: r.mode, type: eqType, count: 1, utilVol: 0, utilWt: 0, label: '' };
      const load = { laneId: r.laneId, equipment: eq } as Parameters<typeof rankLeg>[0];
      const l = legsAt(r, start, r.legs.map(() => ''))[k];
      const space = (p: string) => {
        const c = mk.commitments.find((q) => q.partyId === p && q.week === weekStart(l.milestones[0].plannedAt) && q.laneKey === laneKeyOf(l.mode, l.from, l.to));
        return !c || (spent.get(c.id) ?? 0) < c.free;
      };
      const list = tariff ? mk.tariffs.ranked(tariff, r, k, eqType, start, kg, cbm, x.cards, mk.weights) : rankLeg(load, r.trip ? 1 : k + 1, kg, cbm, x.cards, mk.weights);
      const best = list.find((q) => mk.ok(q.partyId) && space(q.partyId) && !mk.refusing(ids, r, k, q.partyId, tariff, start));
      if (!best) return null;
      parties.push(best.partyId);
    }
    return parties;
  };
  const place = (ids: string[], fixed: number | null, commit: boolean): { l: PlanLoad; inr: number } | null => {
    const os = ids.map((id) => by.get(id)!);
    const kg = os.reduce((a, o) => a + o.kg, 0),
      cbm = os.reduce((a, o) => a + o.cbm, 0);
    const ready = Math.max(...os.map((o) => o.readyAt));
    const options = fixed != null ? [fixed] : routes.map((_, i) => i).filter((i) => !routes[i].trip && os.every((o) => o.origin === routes[i].legs[0].from && o.destination === routes[i].stops[0].site && lanesFor(o.origin, o.destination, o.clientId).some((l) => l.id === routes[i].laneId)));
    let best: { l: PlanLoad; inr: number; late: number; eta: number } | null = null;
    // a day at a time when the dock has no free slot
    for (let wait = 0; wait < 7 && !best; wait++)
      for (const i of options) {
        const start = ready + wait * D;
        const r = routes[i];
        const tariff = mk.tariffs.of(os[0].clientId, r);
        if (os.some((o) => mk.tariffs.of(o.clientId, r) !== tariff)) continue;
        const usual = r.mode === 'ocean' ? '40HC' : r.mode === 'air' ? 'Loose' : TRIP_TRUCKS[2].type;
        // agreed rates may be for some sizes only: the first size every leg has a carrier for
        const sizes = tariff ? [usual, ...typesOf(r).map((t) => t.type).filter((t) => t !== usual)] : [usual];
        let p0: string[] | null = null;
        for (const t of sizes) if ((p0 = ranked(ids, i, start, kg, cbm, t, tariff))) break;
        if (!p0) continue;
        const c = mk.make(i, start, p0, tariff);
        if (c < 0) continue;
        const l = loadOn(book(), c, ids);
        if (!l) continue;
        if (mk.choices[c].docks.some((k) => (docks.get(k) ?? 0) + l.count > (x.docks?.[k] ?? Infinity))) continue;
        const u = mk.choices[c].units.find((q) => q.type === l.unit)!;
        const inr = l.count * u.inr + onceOf(u, kg) + Math.max(kg, cbm * CBM_KG) * mk.choices[c].chgInr + palletsOf(cbm) * (mk.choices[c].palletInr ?? 0);
        const lateH = Math.max(...os.map((o) => start + r.stops.find((s) => s.site === o.destination)!.offH * H - o.requiredAt)) / H;
        const eta = start + r.stops[r.stops.length - 1].offH * H;
        const on = lateH <= 0;
        const bestOn = best ? best.late <= 0 : false;
        if (!best || (on && !bestOn) || (on === bestOn && (on ? inr < best.inr : eta < best.eta))) best = { l, inr, late: lateH, eta };
      }
    if (!best) return null;
    if (commit) {
      for (const k of mk.choices[best.l.choice].commits) spent.set(k, (spent.get(k) ?? 0) + 1);
      for (const k of mk.choices[best.l.choice].docks) docks.set(k, (docks.get(k) ?? 0) + best.l.count);
    }
    return best;
  };

  const groups: { ids: string[]; route: number | null }[] = [];
  const taken = new Set<string>();
  const kind = (o: PlanOrder) => `${o.temp}|${o.hazard ?? (o.sensitive ? 'clean' : '')}`;
  const cons = (list: PlanOrder[]) => {
    const res: string[][] = [];
    const kinds = new Set(list.map(kind));
    for (const k of kinds) for (const c of findConsolidations(list.filter((o) => kind(o) === k).map((o) => states.get(o.id)!), x.cards, x.now, x.agreed)) res.push(c.members.map((m) => m.order.id));
    return res;
  };
  // road trips, a client, a site and a ready day at a time
  const roadGroups = new Map<string, PlanOrder[]>();
  for (const o of orders) {
    if (!lanesFor(o.origin, o.destination, o.clientId).some((l) => roadOnly(l.legs))) continue;
    const k = `${o.clientId}|${o.origin}|${kind(o)}`;
    roadGroups.set(k, [...(roadGroups.get(k) ?? []), o]);
  }
  const score = (gs: { ids: string[]; route: number | null }[]) => {
    let inr = 0;
    for (const g of gs) {
      const p = place(g.ids, g.route, false);
      if (!p) return Infinity;
      const start = mk.choices[p.l.choice].start;
      const r = routes[mk.choices[p.l.choice].route];
      inr += p.inr + g.ids.reduce((a, id) => a + costOfArrival(by.get(id)!, start + r.stops.find((s) => s.site === by.get(id)!.destination)!.offH * H).inr, 0);
    }
    return inr;
  };
  for (const list of roadGroups.values()) {
    if (new Set(list.map((o) => o.destination)).size < 2) continue;
    const days = new Map<number, PlanOrder[]>();
    for (const o of list) days.set(day(o.readyAt), [...(days.get(day(o.readyAt)) ?? []), o]);
    const trips: { ids: string[]; route: number | null }[] = [];
    for (const os of days.values()) {
      const pts = [...new Set([os[0].origin, ...os.map((o) => o.destination)])].map((id) => ({ id, lat: LOC[id].lat, lon: LOC[id].lon }));
      const km: Record<string, number> = {};
      for (const a of pts) for (const c of pts) if (a.id < c.id) km[`${a.id}|${c.id}`] = distanceKm(a.id, c.id);
      const plan = planTrips(os[0].origin, os.map((o) => ({ id: o.id, ref: o.ref, destination: o.destination, weightKg: o.kg, volumeCbm: o.cbm, readyAt: o.readyAt, requiredAt: o.requiredAt })), pts, { departAt: Math.min(...os.map((o) => o.readyAt)), speedKmh: 1 / PACE_H, serviceMin: STOP_H * 60 }, undefined, km);
      for (const t of plan.trips) {
        const seq = t.stops.map((s) => s.destination);
        let i: number | null = null;
        if (seq.length > 1) {
          i = routeOf.get(`trip:${os[0].origin}>${seq.join('>')}`) ?? null;
          if (i == null) {
            // the trip planner may run more stops, or another order of them, than the model's own routes
            let off = 0,
              prev = os[0].origin;
            const stops = seq.map((s, n) => {
              off += distanceKm(prev, s);
              prev = s;
              return { site: s, offH: off * PACE_H + n * STOP_H };
            });
            const lane = lanesFor(os[0].origin, prev, os[0].clientId).find((l) => roadOnly(l.legs))!;
            i = routes.length;
            routes.push({ id: `trip:${os[0].origin}>${seq.join('>')}`, label: `Trip: ${seq.map((s) => LOC[s]?.name ?? s).join(', then ')}`, laneId: lane.id, mode: 'road', legs: [{ mode: 'road', from: os[0].origin, to: prev, transitH: stops[stops.length - 1].offH }], stops, trip: true, km: off });
            routeOf.set(routes[i].id, i);
          }
        }
        trips.push({ ids: t.stops.flatMap((s) => s.orderIds), route: i });
      }
      for (const u of plan.unplaced) trips.push({ ids: [u.orderId], route: null });
    }
    const g = cons(list);
    const inG = new Set(g.flat());
    const plain = [...g.map((ids) => ({ ids, route: null })), ...list.filter((o) => !inG.has(o.id)).map((o) => ({ ids: [o.id], route: null }))];
    const best = score(trips) < score(plain) ? trips : plain;
    for (const t of best) {
      groups.push(t);
      for (const id of t.ids) taken.add(id);
    }
  }
  const rest = orders.filter((o) => !taken.has(o.id));
  const own = cons(rest);
  const single = (gs: string[][]) => {
    const inG = new Set(gs.flat());
    return [...gs, ...rest.filter((o) => !inG.has(o.id)).map((o) => [o.id])].map((ids) => ({ ids, route: null }));
  };
  let best = single(own);
  if (x.share) {
    const contracts = new Map([...(x.optedOut ?? [])].map((c) => [c, { terms: { sharedLoads: false } as never }]));
    const pools = findSharedLoads(rest.map((o) => states.get(o.id)!), x.cards, x.now, { contracts, instructions: x.instructions, agreed: x.agreed }).pools.map((p) => p.orderIds).filter((ids) => ids.every((a, i) => ids.slice(i + 1).every((c) => mayShare(by.get(a)!, by.get(c)!))));
    const inP = new Set(pools.flat());
    const mixed = single([...pools, ...cons(rest.filter((o) => !inP.has(o.id)))]);
    if (score(mixed) < score(best)) best = mixed;
  }
  groups.push(...best);
  // the soonest to leave is booked first
  const readyOf = (ids: string[]) => Math.max(...ids.map((id) => by.get(id)!.readyAt));
  groups.sort((a, b) => readyOf(a.ids) - readyOf(b.ids) || (a.ids[0] < b.ids[0] ? -1 : 1));
  const loads: PlanLoad[] = [];
  for (const g of groups) {
    const p = place(g.ids, g.route, true);
    if (p) loads.push(p.l);
    else for (const id of g.ids) {
      const q = place([id], null, true);
      if (q) loads.push(q.l);
    }
  }
  return loads;
}

// ---------- the model ----------
interface Part {
  orders: PlanOrder[];
  /** what loads outside this part already use */
  used: Map<string, number>;
  docks: Map<string, number>;
  co2Kg: number;
  /** late orders these may be expected to have; null for no limit */
  late: number | null;
  /** orders that must be on a load: with a wish in force, leaving one out is not an answer */
  placed?: Set<string>;
  off?: Off;
}
interface Model {
  mip: Mip;
  loads: { choice: number; kind: string; x: [order: string, col: number][]; units: { type: string; t: number; n: number; w: number | null }[]; chg: number | null; pal: number | null }[];
  z: Map<string, number>;
}
const sumOver = (b: Book, loads: PlanLoad[]) => {
  const used = new Map<string, number>(),
    docks = new Map<string, number>();
  let co2 = 0;
  const kg = new Map(b.orders.map((o) => [o.id, o.kg]));
  for (const l of loads) {
    const c = b.choices[l.choice];
    for (const k of c.commits) used.set(k, (used.get(k) ?? 0) + 1);
    for (const k of c.docks) docks.set(k, (docks.get(k) ?? 0) + l.count);
    co2 += l.count * c.units.find((u) => u.type === l.unit)!.co2Kg + l.orderIds.reduce((a, id) => a + kg.get(id)!, 0) * c.co2PerKg;
  }
  return { used, docks, co2 };
};

const tightCache = new WeakMap<Book, Set<string>>();
/** The dock days that could run out: more trucks could arrive than there are free slots. The others limit nothing. */
export function tightDocks(b: Book): Set<string> {
  let t = tightCache.get(b);
  if (t) return t;
  const most = new Map<string, Map<string, number>>();
  for (const c of b.choices) for (const k of c.docks) {
    const m = most.get(k) ?? new Map<string, number>();
    for (const o of b.orders) if (b.late[lateKey(o.id, c.id)]) m.set(o.id, Math.max(m.get(o.id) ?? 0, ...c.units.map((u) => need(u, o.kg, o.cbm))));
    most.set(k, m);
  }
  t = new Set([...most].filter(([k, m]) => b.docks[k] != null && [...m.values()].reduce((a, n) => a + n, 0) > b.docks[k]).map(([k]) => k));
  tightCache.set(b, t);
  return t;
}

/** The orders named in people's wishes. */
const askedIn = (b: Book) => new Set(b.wishes.filter((w) => !w.standing).flatMap((w) => [...w.orderIds, ...(w.others ?? [])]));
/** The model for a set of orders, with the room the rest of the plan leaves. */
function modelFor(b: Book, part: Part): Model {
  const m = new Mip();
  const off = part.off ?? NONE;
  const pairs = b.wishes.filter((w) => w.kind === 'with' && !off.has(`wish:${w.id}`)).flatMap((w) => (w.others ?? []).map((o) => ({ a: w.orderIds[0], o, want: w.want })));
  const mates = b.wishes.filter((w) => w.kind === 'with');
  /** named in a person's wish: how late these may be is that person's call, shown with the price */
  const asked = askedIn(b);
  const oneTruck = !off.has('size');
  const hazards = new Set(part.orders.filter((o) => o.hazard).map((o) => `${o.pool === '*' ? '*' : o.clientId}|${o.temp}|${o.hazard}`));
  const kinds = new Map(part.orders.map((o) => [o.id, kindsOf(o, hazards)]));
  if (off.has('share')) for (const w of mates) for (const o of w.others ?? []) {
    const both = [...new Set([...(kinds.get(w.orderIds[0]) ?? []), ...(kinds.get(o) ?? [])])];
    for (const id of [w.orderIds[0], o]) if (kinds.has(id)) kinds.set(id, both);
  }
  const z = new Map(part.orders.map((o) => [o.id, m.col(b.unplacedInr[o.id], 0, part.placed?.has(o.id) ? 0 : 1, true)]));
  const loads: Model['loads'] = [];
  const onOf = new Map<string, [number, number][]>(part.orders.map((o) => [o.id, [[z.get(o.id)!, 1]]]));
  const commit = new Map<string, [number, number][]>();
  const dock = new Map<string, [number, number][]>();
  const co2: [number, number][] = [];
  const late: [number, number][] = [];
  const capped = b.co2CapKg != null;
  const free = new Map(b.commitments.map((c) => [c.id, c.free - (part.used.get(c.id) ?? 0)]));
  b.choices.forEach((c, ci) => {
    const trip = b.routes[c.route].trip;
    if (c.commits.some((k) => (free.get(k) ?? 1) <= 0 && !off.has(`space:${k}`))) return;
    const byKind = new Map<string, PlanOrder[]>();
    for (const o of part.orders) if (open(b, o.id, c.id, off)) for (const k of kinds.get(o.id)!) byKind.set(k, [...(byKind.get(k) ?? []), o]);
    // two orders kept apart may still leave alike, each on a load of its own
    const twice = pairs.filter((q) => !q.want && b.late[lateKey(q.a, c.id)] && b.late[lateKey(q.o, c.id)]).length > 0;
    for (const [kind, os0] of [...byKind].flatMap((e) => (twice ? [e, e] : [e]))) {
      // a trip delivers at every one of its stops; with an order for fewer it is another load
      const os = trip && oneTruck ? os0.filter((o) => c.units.some((u) => o.kg <= u.kg && o.cbm <= u.cbm)) : os0;
      const stops = b.routes[c.route].stops.map((q) => q.site);
      if (trip && stops.some((q) => !os.some((o) => o.destination === q))) continue;
      // the load leaves when its last order is ready: one of them must be ready at this start, or the same load exists earlier
      const kg = os.reduce((a, o) => a + o.kg, 0),
        cbm = os.reduce((a, o) => a + o.cbm, 0);
      const units = c.units
        .map((u) => ({ u, max: trip && oneTruck ? 1 : need(u, kg, cbm) }))
        .map(({ u, max }) => {
          const price = u.inr + u.riskInr;
          const once = u.loadInr ?? 0;
          const t = m.col(once + (max === 1 ? price : 0), 0, 1, true);
          const n = max === 1 ? t : m.col(price, 0, max, true);
          if (n !== t) {
            m.row(0, Infinity, [[n, 1], [t, -1]]);
            m.row(-Infinity, 0, [[n, 1], [t, -max]]);
          }
          if (u.co2Kg && capped) co2.push([n, u.co2Kg]);
          return { type: u.type, t, n, u };
        });
      // each kg at its rate; where the rate depends on the size, the difference counts on the size the load uses
      const perKg = Math.min(...units.map((q) => q.u.kgInr ?? 0));
      const more = units.map((q) => {
        const extra = (q.u.kgInr ?? 0) - perKg;
        return extra > 1e-9 ? m.col(extra, 0, Infinity, false) : null;
      });
      const x: [string, number][] = os.map((o) => {
        const col = m.col(b.late[lateKey(o.id, c.id)].inr + moveInr(b, o.id, c.id) + o.kg * perKg, 0, 1, true);
        onOf.get(o.id)!.push([col, 1]);
        if (b.late[lateKey(o.id, c.id)].p && !asked.has(o.id)) late.push([col, b.late[lateKey(o.id, c.id)].p]);
        if (capped && c.co2PerKg) co2.push([col, o.kg * c.co2PerKg]);
        return [o.id, col];
      });
      units.forEach((q, i) => more[i] != null && m.row(-kg, Infinity, [[more[i]!, 1], ...x.map(([, col], k) => [col, -os[k].kg] as [number, number]), [q.t, -kg]]));
      const ts = units.map((q) => [q.t, 1] as [number, number]);
      if (ts.length > 1) m.row(-Infinity, 1, ts);
      for (const [, col] of x) m.row(-Infinity, 0, [[col, 1], ...ts.map(([t]) => [t, -1] as [number, number])]);
      if (trip) for (const q of stops) m.row(-Infinity, 0, [...ts, ...x.filter((_, i) => os[i].destination === q).map(([, col]) => [col, -1] as [number, number])]);
      for (const q of pairs) {
        const xa = x.find(([id]) => id === q.a)?.[1],
          xo = x.find(([id]) => id === q.o)?.[1];
        if (xa != null && xo != null) q.want ? m.row(0, 0, [[xa, 1], [xo, -1]]) : m.row(-Infinity, 1, [[xa, 1], [xo, 1]]);
        else if (q.want && (xa ?? xo) != null && part.orders.some((o) => o.id === (xa != null ? q.o : q.a))) m.row(0, 0, [[(xa ?? xo)!, 1]]);
      }
      let chg: number | null = null;
      if (Number.isFinite(units[0].u.kg)) {
        m.row(-Infinity, 0, [...x.map(([, col], i) => [col, os[i].kg / 1000] as [number, number]), ...units.map((q) => [q.n, -q.u.kg / 1000] as [number, number])]);
        m.row(-Infinity, 0, [...x.map(([, col], i) => [col, os[i].cbm] as [number, number]), ...units.map((q) => [q.n, -q.u.cbm] as [number, number])]);
      }
      if (c.chgInr + c.chgRiskInr > 0) {
        chg = m.col(c.chgInr + c.chgRiskInr, 0, Infinity, false);
        m.row(0, Infinity, [[chg, 1], ...x.map(([, col], i) => [col, -os[i].kg] as [number, number])]);
        m.row(0, Infinity, [[chg, 1], ...x.map(([, col], i) => [col, -os[i].cbm * CBM_KG] as [number, number])]);
      }
      let pal: number | null = null;
      if (c.palletInr) {
        pal = m.col(c.palletInr + (c.palletRiskInr ?? 0), 0, Infinity, true);
        m.row(0, Infinity, [[pal, 1], ...x.map(([, col], i) => [col, -os[i].cbm / PALLET_CBM] as [number, number])]);
        m.row(0, Infinity, [[pal, 1], ...ts.map(([t]) => [t, -1] as [number, number])]);
      }
      // an empty truck counts towards no commitment: without this the solver may send one where that is cheaper than the penalty
      if (c.commits.length && !trip) m.row(-Infinity, 0, [...ts, ...x.map(([, col]) => [col, -1] as [number, number])]);
      for (const k of c.commits) commit.set(k, [...(commit.get(k) ?? []), ...ts]);
      for (const k of c.docks) dock.set(k, [...(dock.get(k) ?? []), ...units.map((q) => [q.n, 1] as [number, number])]);
      loads.push({ choice: ci, kind, x, units: units.map(({ type, t, n }, i) => ({ type, t, n, w: more[i] })), chg, pal });
    }
  });
  for (const terms of onOf.values()) m.row(1, 1, terms);
  for (const c of b.commitments) {
    const terms = commit.get(c.id);
    if (!terms) continue;
    if (!off.has(`space:${c.id}`)) m.row(-Infinity, free.get(c.id)!, terms);
    const needs = c.needs - (part.used.get(c.id) ?? 0);
    if (needs > 0 && c.penaltyInr > 0) m.row(needs, Infinity, [...terms, [m.col(c.penaltyInr, 0, needs, false), 1]]);
  }
  // Whole boxes and trucks: orders ready from some moment on need at least so many units on loads leaving from then on.
  // True of every plan, so it changes no answer; it lets the solver prove one much sooner.
  const groups = new Map<string, PlanOrder[]>();
  for (const o of part.orders) {
    const base = `${o.pool === '*' ? '*' : o.clientId}|${o.temp}|`;
    for (const k of [`${base}@${o.origin}`, `${base}@${o.origin}>${o.destination}`]) groups.set(k, [...(groups.get(k) ?? []), o]);
  }
  const most = b.choices.reduce((a, c) => (b.routes[c.route].mode === 'air' ? a : c.units.reduce((q, u) => ({ kg: Math.max(q.kg, u.kg), cbm: Math.max(q.cbm, u.cbm) }), a)), { kg: 0, cbm: 0 });
  if (most.kg > 0)
    for (const os of groups.values()) {
      const inS = new Set(os.map((o) => o.id));
      const units = (list: PlanOrder[]) => Math.ceil(Math.max(list.reduce((a, o) => a + o.kg, 0) / most.kg, list.reduce((a, o) => a + o.cbm, 0) / most.cbm) - 1e-6);
      for (const s of new Set(os.map((o) => o.readyAt))) {
        const S = os.filter((o) => o.readyAt >= s);
        const ids = new Set(S.map((o) => o.id));
        const terms: [number, number][] = S.map((o) => [z.get(o.id)!, units([o])]);
        for (const l of loads) {
          if (b.choices[l.choice].start < s - 1 || !l.x.some(([id]) => inS.has(id))) continue;
          if (l.chg != null) for (const [id, col] of l.x) { if (ids.has(id)) terms.push([col, units([S.find((o) => o.id === id)!])]); }
          else if (l.x.some(([id]) => ids.has(id))) for (const u of l.units) terms.push([u.n, 1]);
        }
        if (S.length > 1) m.row(units(S), Infinity, terms);
      }
    }
  const tight = tightDocks(b);
  for (const [k, terms] of dock) if (tight.has(k) && !off.has(`dock:${k}`)) m.row(-Infinity, b.docks[k] - (part.docks.get(k) ?? 0), terms);
  if (part.late != null && late.length && !off.has('late')) m.row(-Infinity, part.late + 1e-6, late);
  if (capped && co2.length && !off.has('co2')) m.row(-Infinity, b.co2CapKg! - part.co2Kg, co2);
  return { mip: m, loads, z };
}
/** The model's answer as loads. A load's units are counted again from what is on it, so nothing rides on rounding. */
function readLoads(b: Book, m: Model, x: ArrayLike<number>): PlanLoad[] {
  const out: PlanLoad[] = [];
  for (const l of m.loads) {
    const ids = l.x.filter(([, c]) => x[c] > 0.5).map(([id]) => id);
    if (!ids.length) continue;
    const u = l.units.find((q) => x[q.t] > 0.5);
    const tight = loadOn(b, l.choice, ids);
    let own: PlanLoad | null = null;
    if (u) {
      const os = ids.map((id) => b.orders.find((o) => o.id === id)!);
      const p = b.choices[l.choice].units.find((q) => q.type === u.type)!;
      own = { choice: l.choice, orderIds: ids, unit: u.type, count: need(p, os.reduce((a, o) => a + o.kg, 0), os.reduce((a, o) => a + o.cbm, 0)) };
    }
    // the solver may prefer a dearer type for a rule's sake: one that emits less, or fewer trucks where dock slots are short
    if (tight && (!own || (b.co2CapKg == null && (tight.count <= own.count || !b.choices[l.choice].docks.length)))) out.push(tight);
    else if (own) out.push(own);
  }
  return out;
}
/** A plan as values for the model's columns, to start the solver from; null when the model can't express it. */
function startFrom(b: Book, m: Model, loads: PlanLoad[]): Float64Array | null {
  const x = new Float64Array(m.mip.cost.length);
  const by = new Map(b.orders.map((o) => [o.id, o]));
  const on = new Set<string>();
  const busy = new Set<number>();
  for (const l of loads) {
    const i = m.loads.findIndex((q, k) => !busy.has(k) && q.choice === l.choice && l.orderIds.every((id) => q.x.some(([o]) => o === id)));
    if (i < 0) return null; // two loads alike, a trip the model does not hold, or a load a wish rules out
    busy.add(i);
    const q = m.loads[i];
    const u = q.units.find((w) => w.type === l.unit)!;
    x[u.t] = 1;
    x[u.n] = l.count;
    if (u.w != null) x[u.w] = l.orderIds.reduce((a, id) => a + by.get(id)!.kg, 0);
    for (const [id, c] of q.x) if (l.orderIds.includes(id)) ((x[c] = 1), on.add(id));
    if (q.chg != null) x[q.chg] = Math.max(l.orderIds.reduce((a, id) => a + by.get(id)!.kg, 0), l.orderIds.reduce((a, id) => a + by.get(id)!.cbm * CBM_KG, 0));
    if (q.pal != null) x[q.pal] = palletsOf(l.orderIds.reduce((a, id) => a + by.get(id)!.cbm, 0));
  }
  for (const [id, c] of m.z) if (!on.has(id)) x[c] = 1;
  return x;
}

/** Orders that share no route, commitment or limited dock, as separate problems; one problem when there is a carbon limit. */
export function blocksOf(b: Book): PlanOrder[][] {
  const up = new Map<string, string>();
  const find = (a: string): string => {
    const p = up.get(a) ?? a;
    if (p === a) return a;
    const r = find(p);
    up.set(a, r);
    return r;
  };
  const join = (a: string, c: string) => up.set(find(a), find(c));
  const tight = tightDocks(b);
  if (b.co2CapKg != null) for (const o of b.orders) join(`o:${o.id}`, 'co2');
  for (const c of b.choices) for (const o of b.orders) if (b.late[lateKey(o.id, c.id)]) {
    join(`o:${o.id}`, `r:${c.route}`);
    for (const k of c.commits) join(`o:${o.id}`, `c:${k}`);
    for (const k of c.docks) if (tight.has(k)) join(`o:${o.id}`, `d:${k}`);
  }
  for (const w of b.wishes) if (w.kind === 'with') for (const o of w.others ?? []) join(`o:${w.orderIds[0]}`, `o:${o}`);
  const g = new Map<string, PlanOrder[]>();
  for (const o of b.orders) g.set(find(`o:${o.id}`), [...(g.get(find(`o:${o.id}`)) ?? []), o]);
  return [...g.values()];
}

export interface OnePlan {
  method: 'solver' | 'step by step';
  loads: PlanLoad[];
  figures: PlanFigures;
  today: { loads: PlanLoad[]; figures: PlanFigures };
  /** no plan can cost less than this, by the book's own prices; null when nothing was proven */
  boundInr: number | null;
  /** (cost − bound) / cost; 0 when the plan is proven the best */
  gap: number | null;
  proven: boolean;
  seconds: number;
  futures: number;
  note?: string;
  /** no plan was found that keeps the carbon limit and every wish */
  none?: boolean;
}
export interface SolveOptions {
  /** wall clock for the whole book */
  seconds?: number;
  /** another solver behind the same seam; the tests take it away */
  solve?: typeof solveMip;
  /** told of each better plan as it is found (#1475): whole, keeping every rule, and no dearer than step by step */
  onStep?: (p: OnePlan) => void | Promise<void>;
}
export const PLAN_SECONDS = 40;
/** Share of the time left that goes on improving in parts; the rest goes on proving how much better a plan could be. */
const PARTS_SHARE = 0.45;

export interface Run {
  /** the plan to start from; it may break the wishes */
  from: PlanLoad[];
  /** late orders expected may not exceed this plan's, block by block; null for no limit */
  lateAs: PlanLoad[] | null;
  /** solve only blocks with one of these orders; the rest of the plan stays */
  only?: Set<string>;
  /** loads that stay as they are, those already approved */
  fixed?: PlanLoad[];
  /** `from` already keeps every rule */
  ok: boolean;
  seconds: number;
  solve: typeof solveMip;
  /** with `only`: a change to a plan in hand. Free just the loads around those orders first, then the whole of their problems */
  near?: boolean;
  /** told of each better plan, or better proof, as it is found; waited for, so that it can stop the work by throwing */
  onStep?: (r: Ran) => void | Promise<void>;
}
export interface Ran {
  loads: PlanLoad[];
  /** no plan for the solved blocks costs less than this; the plan in hand for them costs `score` */
  bound: number;
  score: number;
  /** what the plan it started from cost for those blocks */
  was: number;
  failed?: string;
  /** a block for which no plan keeps the rules: proven impossible, or just not found in time */
  none?: 'impossible' | 'not found';
}

/** Improve a plan with the solver: whole blocks first, then parts of them, then whole blocks again. */
export async function runPlan(b: Book, o: Run): Promise<Ran> {
  const t0 = performance.now();
  const secs = () => (performance.now() - t0) / 1000;
  const { solve, seconds: limit } = o;
  const fixed = o.fixed ?? [];
  const still = new Set(fixed.flatMap((l) => l.orderIds));
  const asked = askedIn(b);
  const pOf = (l: PlanLoad) => l.orderIds.reduce((a, id) => a + (asked.has(id) ? 0 : b.late[lateKey(id, b.choices[l.choice].id)].p), 0);
  const lateIn = (ls: PlanLoad[]) => ls.reduce((a, l) => a + pOf(l), 0);
  const lateAll = (ls: PlanLoad[]) => ls.reduce((a, l) => a + l.orderIds.reduce((q, id) => q + b.late[lateKey(id, b.choices[l.choice].id)].p, 0), 0);
  const keptOut = new Set(o.from.flatMap((l) => l.orderIds));
  const placed = b.wishes.length || o.near ? new Set([...keptOut].filter((id) => !still.has(id))) : undefined;

  const all = blocksOf(b).map((os) => os.filter((q) => !still.has(q.id))).filter((os) => os.length).sort((x, y) => x.length - y.length);
  const blocks = o.only ? all.filter((os) => os.some((q) => o.only!.has(q.id))) : all;
  const blockOf = new Map<string, number>();
  blocks.forEach((os, i) => os.forEach((q) => blockOf.set(q.id, i)));
  const free = o.from.filter((l) => !still.has(l.orderIds[0]));
  const inBlock = (ls: PlanLoad[], i: number) => ls.filter((l) => blockOf.get(l.orderIds[0]) === i);
  const plans = blocks.map((_, i) => inBlock(free, i));
  /** loads no block frees */
  const aside = [...fixed, ...free.filter((l) => !blockOf.has(l.orderIds[0]))];
  // orders somebody asked about are left out of the limit, with the lateness they had
  const caps = plans.map((p, i) => (o.lateAs ? lateAll(inBlock(o.lateAs.filter((l) => !still.has(l.orderIds[0])), i)) - (lateAll(p) - lateIn(p)) : null));
  /** How late a block may be now. A change to a plan in hand may itself make orders late (one is ready two days later, say): that
   *  much is allowed while the whole plan keeps the whole limit. More is not, or a small change would move orders to use it up. */
  const began = plans.map(lateIn);
  const capOf = (i: number) => {
    if (caps[i] == null || !o.near) return caps[i];
    const left = o.lateAs!.reduce((a, l) => a + pOf(l), 0) - lateIn(aside) - plans.reduce((a, p, j) => a + (j === i ? 0 : lateIn(p)), 0);
    return Math.max(caps[i]!, Math.min(left, began[i]));
  };
  const bounds = blocks.map(() => 0);
  const proven = blocks.map(() => false);
  const mineOf = blocks.map(() => new Set<string>());
  for (const c of b.choices) if (c.commits.length) for (const [q, i] of blockOf) if (b.late[lateKey(q, c.id)]) for (const k of c.commits) mineOf[i].add(k);
  const score = (i: number, p: PlanLoad[]) => {
    const mine = b.commitments.filter((c) => mineOf[i].has(c.id));
    const f = figuresOf({ ...b, orders: blocks[i], commitments: [] }, p).scoreInr;
    const used = mine.length ? sumOver(b, [...aside, ...p]).used : null;
    return f + mine.reduce((a, c) => a + Math.max(0, c.needs - (used!.get(c.id) ?? 0)) * c.penaltyInr, 0);
  };
  const was = plans.reduce((a, p, i) => a + score(i, p), 0);
  /** whether the plan in hand keeps the rules */
  const found = blocks.map((_, i) => o.ok && (caps[i] == null || lateIn(plans[i]) <= capOf(i)! + 1e-6) && plans[i].every((l) => l.orderIds.every((id) => open(b, id, b.choices[l.choice].id))) && b.wishes.every((w) => w.kind !== 'with' || blockOf.get(w.orderIds[0]) !== i || keptIn(b, plans[i], w)));

  /** the best loads found for some orders, everything else staying as it is */
  const solvePart = async (orders: PlanOrder[], mine: PlanLoad[], rest: PlanLoad[], late: number | null, seconds: number, warm: boolean) => {
    const u = sumOver(b, [...aside, ...rest]);
    const model = modelFor(b, { orders, used: u.used, docks: u.docks, co2Kg: u.co2, late, placed });
    const r = await solve(model.mip, { seconds, gap: 1e-4, start: (warm && startFrom(b, model, mine)) || undefined });
    return { r, loads: r.x ? readLoads(b, model, r.x) : null };
  };
  const capLeft = (i: number, rest: PlanLoad[]) => (caps[i] == null ? null : capOf(i)! - lateIn(rest));
  /** the loads nearest to one or more others, by time and route, up to so many orders */
  const nearest = (i: number, seeds: PlanLoad[], most: number, shake: () => number) => {
    const far = (l: PlanLoad) => {
      if (seeds.includes(l)) return -1;
      const c = b.choices[l.choice];
      return Math.min(...seeds.map((q) => {
        const s = b.choices[q.choice];
        const same = b.routes[c.route].stops.some((x) => b.routes[s.route].stops.some((y) => x.site === y.site));
        return Math.abs(c.start - s.start) / D + (same ? 0 : 3);
      })) + shake() * 1.5;
    };
    const near = plans[i].map((l) => ({ l, d: far(l) })).sort((x, y) => x.d - y.d);
    const freed: PlanLoad[] = [];
    let n = 0;
    for (const { l } of near) {
      if (n + l.orderIds.length > most && freed.length > 1 && !seeds.includes(l)) break;
      freed.push(l);
      n += l.orderIds.length;
    }
    const on = new Set(plans[i].flatMap((l) => l.orderIds));
    const ids = new Set(freed.flatMap((l) => l.orderIds));
    return { freed, rest: plans[i].filter((l) => !freed.includes(l)), orders: blocks[i].filter((q) => ids.has(q.id) || !on.has(q.id)) };
  };

  /** a turn at a whole problem: a better plan, a better proof, or neither */
  const turn = async (i: number, seconds: number): Promise<Pick<Ran, 'failed' | 'none'> | null> => {
    const got = await solvePart(blocks[i], plans[i], [], capOf(i), seconds, found[i]);
    if (got.r.status === 'failed') return { failed: got.r.note ?? 'no reason given' };
    if (got.r.status === 'infeasible' && !found[i]) return { none: 'impossible' };
    bounds[i] = Math.max(bounds[i], got.r.status === 'infeasible' ? 0 : got.r.bound);
    proven[i] = got.r.status === 'optimal';
    if (got.loads && (!found[i] || score(i, got.loads) <= score(i, plans[i]) + 1e-6)) {
      plans[i] = got.loads;
      found[i] = true;
    }
    return null;
  };
  const end = (x: Pick<Ran, 'failed' | 'none'> = {}): Ran => ({ loads: [...aside, ...plans.flat()], bound: bounds.reduce((a, q) => a + q, 0), score: plans.reduce((a, p, i) => a + score(i, p), 0), was, ...x });
  let told = Infinity;
  /** say what there is now, when it is a whole plan and better than what was last said, or better proven */
  const tell = async (proof = false) => {
    if (!o.onStep || found.includes(false)) return;
    const now = end();
    if (!proof && now.score > told - 1) return;
    told = now.score;
    await o.onStep(now);
  };
  // a change to a plan in hand: first only the loads around the orders it is about
  if (o.near && o.only) for (let i = 0; i < blocks.length; i++) {
    const on = plans[i].filter((l) => l.orderIds.some((id) => o.only!.has(id)));
    if (!on.length) continue;
    const { freed, rest, orders } = nearest(i, on, PART * 1.5, () => 0);
    if (!rest.length) continue;
    const got = await solvePart(orders, freed, rest, capLeft(i, rest), Math.max(0.3, Math.min(1.5, limit * 0.4)), found[i]);
    if (got.r.status === 'failed') return end({ failed: got.r.note ?? 'no reason given' });
    if (got.loads && (!found[i] || score(i, [...rest, ...got.loads]) < score(i, plans[i]) - 1)) ((plans[i] = [...rest, ...got.loads]), (found[i] = true));
    await tell();
  }
  // a wish the plan does not keep yet: try it first with only the loads around it freed
  if (b.wishes.length) for (let i = 0; i < blocks.length; i++) {
    const bad = plans[i].filter((l) => l.orderIds.some((id) => !open(b, id, b.choices[l.choice].id) || b.wishes.some((w) => w.kind === 'with' && [w.orderIds[0], ...(w.others ?? [])].includes(id))));
    if (found[i] || !bad.length) continue;
    const { freed, rest, orders } = nearest(i, bad, PART * 1.5, () => 0);
    if (!rest.length) continue;
    const got = await solvePart(orders, freed, rest, capLeft(i, rest), Math.min(4, limit * 0.2), false);
    if (got.r.status === 'failed') return end({ failed: got.r.note ?? 'no reason given' });
    if (got.loads) ((plans[i] = [...rest, ...got.loads]), (found[i] = true));
  }
  // a short turn for each, to settle the easy ones
  for (let i = 0; i < blocks.length; i++) {
    const no = await turn(i, Math.max(0.5, limit * (found[i] ? (o.only ? 0.2 : 0.02) : 0.5)));
    if (no) return end(no);
    await tell(i === blocks.length - 1);
  }
  if (found.includes(false)) return end({ none: 'not found' });

  // then the others in parts: free the loads around one of them, by time and route, and solve only those again
  const r = rng(b.orders.length * 7919 + 1);
  // a problem small enough to be freed whole has had its turn already
  for (let round = 0; round < 6 && proven.includes(false) && secs() < limit - 1; round++) {
    const left = blocks.map((_, i) => i).filter((i) => !proven[i] && blocks[i].length > PART);
    const until = secs() + (limit - secs()) * PARTS_SHARE;
    for (let k = 0; left.length && secs() < until; k++) {
      const i = left[k % left.length];
      const { freed, rest, orders } = nearest(i, [plans[i][Math.floor(r() * plans[i].length)]], PART, r);
      const got = await solvePart(orders, freed, rest, capLeft(i, rest), Math.max(0.5, Math.min(1.5, until - secs())), true);
      if (!got.loads) continue;
      const next = [...rest, ...got.loads];
      if (score(i, next) >= score(i, plans[i]) - 1) continue;
      plans[i] = next;
      await tell();
    }
    // last, the whole problems again from there, the most time to the one with the most left to prove
    const todo = blocks.map((_, i) => ({ i, left: score(i, plans[i]) - bounds[i] })).filter((x) => !proven[x.i]).sort((x, y) => x.left - y.left);
    for (let n = 0; n < todo.length; n++) {
      const time = limit - secs();
      if (time < 0.5) break;
      await turn(todo[n].i, Math.max(0.5, (time * todo[n].left) / todo.slice(n).reduce((a, x) => a + x.left, 0)));
      await tell(true);
    }
  }
  return end();
}

/** The one plan for a book: never worse, on the book's own prices, than today's step-by-step plan it starts from. */
export async function solveBook(built: Built, o: SolveOptions = {}): Promise<OnePlan> {
  const { book: b, today } = built;
  const t0 = performance.now();
  const secs = () => (performance.now() - t0) / 1000;
  const todayFig = figuresOf(b, today);
  // a plan over the carbon limit is no starting point, and staying within it may cost some lateness
  const overCap = b.co2CapKg != null && todayFig.co2Kg > b.co2CapKg;
  const step = (note: string): OnePlan => ({ method: 'step by step', loads: today, figures: todayFig, today: { loads: today, figures: todayFig }, boundInr: null, gap: null, proven: false, seconds: secs(), futures: b.futures, note });
  // minimums no open order can help are owed whatever the plan
  const helped = new Set(b.choices.flatMap((c) => (c.commits.length && b.orders.some((q) => b.late[lateKey(q.id, c.id)]) ? c.commits : [])));
  const owed = b.commitments.filter((c) => !helped.has(c.id)).reduce((q, c) => q + c.needs * c.penaltyInr, 0);
  const as = (r: Ran): OnePlan => {
    const figures = figuresOf(b, r.loads);
    const bound = Math.min(figures.scoreInr, r.bound + owed);
    const gap = figures.scoreInr > 0 ? (figures.scoreInr - bound) / figures.scoreInr : 0;
    return { method: 'solver', loads: r.loads, figures, today: { loads: today, figures: todayFig }, boundInr: bound, gap, proven: gap <= 2e-4, seconds: secs(), futures: b.futures };
  };
  const got = await runPlan(b, { from: today, lateAs: b.noLater && !overCap ? today : null, ok: !overCap, seconds: o.seconds ?? PLAN_SECONDS, solve: o.solve ?? solveMip, onStep: o.onStep && ((r) => o.onStep!(as(r))) });
  if (got.failed) return step(`The solver could not run here, so this is today’s step-by-step plan (${got.failed}).`);
  if (got.none) return { none: true, ...step(`No plan ${b.co2CapKg != null ? 'within the carbon limit ' : ''}${b.wishes.length ? 'that keeps every wish ' : ''}was found in the time allowed. This is today’s plan, which does not keep ${b.co2CapKg != null && !b.wishes.length ? 'it' : 'them all'}.`) };
  return as(got);
}

/** Every order a wish names. */
const namedIn = (b: Book) => new Set(b.wishes.flatMap((w) => [...w.orderIds, ...(w.others ?? [])]));
/**
 * Whether any plan at all keeps the rules that are on, whatever it costs: 'no' is the solver's proof. Every order on a load
 * in `from` must still be on one. Used to find which rules clash.
 */
export async function anyPlan(b: Book, o: Pick<Run, 'from' | 'lateAs' | 'fixed' | 'solve' | 'seconds'> & { off: Off }): Promise<'yes' | 'no' | 'unknown'> {
  const fixed = o.fixed ?? [];
  const still = new Set(fixed.flatMap((l) => l.orderIds));
  const named = namedIn(b);
  const asked = askedIn(b);
  const free = o.from.filter((l) => !still.has(l.orderIds[0]));
  const placed = new Set(free.flatMap((l) => l.orderIds));
  const late = (ls: PlanLoad[], all: boolean) => ls.reduce((a, l) => a + l.orderIds.reduce((q, id) => q + (all || !asked.has(id) ? b.late[lateKey(id, b.choices[l.choice].id)].p : 0), 0), 0);
  let out: 'yes' | 'unknown' = 'yes';
  for (const os of blocksOf(b).map((q) => q.filter((x) => !still.has(x.id))).filter((q) => q.some((x) => named.has(x.id)))) {
    const ids = new Set(os.map((x) => x.id));
    const mine = free.filter((l) => ids.has(l.orderIds[0]));
    const cap = o.lateAs ? late(o.lateAs.filter((l) => ids.has(l.orderIds[0]) && !still.has(l.orderIds[0])), true) - (late(mine, true) - late(mine, false)) : null;
    const ask = async (rest: PlanLoad[], orders: PlanOrder[]) => {
      const u = sumOver(b, [...fixed, ...free.filter((l) => !ids.has(l.orderIds[0])), ...rest]);
      const m = modelFor(b, { orders, used: u.used, docks: u.docks, co2Kg: u.co2, late: cap == null ? null : cap - late(rest, false), placed, off: o.off });
      m.mip.cost.fill(0); // any plan will do
      return o.solve(m.mip, { seconds: o.seconds, gap: 1e6 });
    };
    // with only the loads around them freed it is quick, and a yes there is a yes
    const seeds = mine.filter((l) => l.orderIds.some((id) => named.has(id)));
    const days = seeds.map((l) => b.choices[l.choice].start);
    const near = [...seeds, ...mine.filter((l) => !seeds.includes(l)).sort((x, y) => Math.min(...days.map((d) => Math.abs(b.choices[x.choice].start - d))) - Math.min(...days.map((d) => Math.abs(b.choices[y.choice].start - d)))).slice(0, 8)];
    if (seeds.length && near.length < mine.length) {
      const on = new Set(near.flatMap((l) => l.orderIds));
      if ((await ask(mine.filter((l) => !near.includes(l)), os.filter((x) => on.has(x.id)))).x) continue;
    }
    const r = await ask([], os);
    if (r.status === 'infeasible') return 'no';
    if (!r.x) out = 'unknown';
  }
  return out;
}
