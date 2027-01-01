// Stock transfers weighed by cost (#421): for each item at risk of running short, the cost of moving stock from
// another site, of an expedited replenishment and of doing nothing, set against what running short costs.
//
//   at risk       an item with a rate of use that runs short within the risk window (14 days unless set) in at
//                 least one of the scenarios below. The fixed rule (inventory.ts suggest) is kept as a setting
//   quantity      enough to last the risk window at the fastest recent weekly use, counting inbound at the middle
//                 of its range, less what is already on order. What is needed after that is ordered as usual and
//                 costs the same whichever option is chosen, so it is left out of the comparison
//   scenarios     daily use at the slowest, average and fastest of the recent weeks (weights 1/4, 1/2, 1/4);
//                 every inbound line at the early end, middle and late end of its arrival range (the same
//                 weights); and the option's own arrival at the 10th, 50th and 90th percentile of its transit.
//                 Where a range is not known only the middle is used. Up to 27 scenarios per option
//   running short in each scenario, stock is used at the daily rate and a sale that finds the shelf empty is
//                 lost (not carried over); units short and days with nothing on the shelf are counted over the
//                 risk window. The chance of running short is the weight of the scenarios with any unit short
//   short cost    units short × the margin lost on a unit, plus days short × a penalty a day. Both are
//                 assumptions entered per client or item, with a labelled default where nothing is entered
//   transfer      from a site holding more than the target cover of its own use (same country unless an admin
//                 allows cross-border transfers). Its cost and transit come from delivered shipments between the
//                 two sites over the last 180 days (transit from the first leg that moves, so a warehouse stay
//                 before it is left out): the median cost of a shipment (10th to 90th percentile) times
//                 the trucks the quantity needs at the median units a shipment carried. With fewer than 3 priced
//                 deliveries it is not costed and never suggested. A cross-border transfer adds duty on the
//                 value of the goods from the duty table (landed cost, #103); with no duty rate, no HS code or no
//                 value of a unit it is not costed
//   expedited     the quantity at an assumed extra cost a unit over the usual order, landing within an assumed
//                 number of days
//   replenishment
//   choice        the option with the lowest expected cost; a transfer or replenishment is suggested only when it
//                 costs less than doing nothing. A person approves it; approving records the instruction only
//
// Every cost here is an estimate on the stated assumptions (rule 10): transport is an estimate for this quantity
// from measured shipment costs, and running short is an estimate from the rate of use, the arrival ranges and the
// entered costs. The measured cost of a shipment on the route is shown on its own and never added in.
import type { ShipmentState } from './types';
import type { DutyRate } from './landed';
import { dutyOn } from './landed';
import { doorToDoorD } from './lanecost';
import { LOC } from './ref';
import { sortedNums } from './stats';
import { MIN_COVER_D, TARGET_COVER_D, HORIZON_D, shortBy, type Inventory, type Position, type StockAction } from './inventory';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export const ROUTE_WINDOW_D = 180;
export const MIN_PRICED = 3;

// ---------- settings and assumptions (events) ----------
export interface StockPlanSettings {
  method: 'cost' | 'rule';
  minCoverD: number;
  targetCoverD: number;
  crossBorder: boolean;
}
export const DEFAULT_PLAN: StockPlanSettings = { method: 'cost', minCoverD: MIN_COVER_D, targetCoverD: TARGET_COVER_D, crossBorder: false };

export interface StockCostAssumptions {
  lostMarginPerUnitInr: number; // margin lost on each unit a customer cannot have
  penaltyPerDayInr: number; // a penalty for each day the shelf is empty
  expediteCostPerUnitInr: number; // the extra over ordering as usual
  expediteLeadLoD: number;
  expediteLeadHiD: number;
  hs: string | null; // for duty on a cross-border transfer
}
/** Used where nothing is entered, and labelled as such on the screen. Not measured. */
export const DEFAULT_COSTS: StockCostAssumptions = { lostMarginPerUnitInr: 800, penaltyPerDayInr: 0, expediteCostPerUnitInr: 150, expediteLeadLoD: 2, expediteLeadHiD: 5, hs: null };
const COST_KEYS = Object.keys(DEFAULT_COSTS) as (keyof StockCostAssumptions)[];

export type TransferCostEvent =
  | { type: 'STOCK_PLAN_SET'; method?: 'cost' | 'rule'; minCoverD?: number; targetCoverD?: number; crossBorder?: boolean }
  | ({ type: 'STOCK_COST_SET'; clientId: string; sku?: string } & { [K in keyof StockCostAssumptions]?: StockCostAssumptions[K] | null });

/** Security-pack family of each TransferCostEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const TRANSFER_COST_EVENT_FAMILY: Record<TransferCostEvent['type'], FamilyId> = {
  STOCK_PLAN_SET: 'warehouse',
  STOCK_COST_SET: 'warehouse',
};

export function planErrors(s: Partial<StockPlanSettings>): string[] {
  const e: string[] = [];
  if (s.method != null && s.method !== 'cost' && s.method !== 'rule') e.push('Choose weighing by cost or the fixed rule.');
  if (s.minCoverD != null && !(Number.isInteger(s.minCoverD) && s.minCoverD >= 1 && s.minCoverD <= 60)) e.push('The risk window must be a whole number of days from 1 to 60.');
  if (s.targetCoverD != null && !(Number.isInteger(s.targetCoverD) && s.targetCoverD >= 1 && s.targetCoverD <= HORIZON_D)) e.push(`The target cover must be a whole number of days from 1 to ${HORIZON_D}.`);
  if (s.minCoverD != null && s.targetCoverD != null && s.targetCoverD < s.minCoverD) e.push('The target cover cannot be shorter than the risk window.');
  return e;
}
export function costErrors(a: Partial<Record<keyof StockCostAssumptions, unknown>>): string[] {
  const e: string[] = [];
  const nonNeg = (k: keyof StockCostAssumptions, what: string) => a[k] != null && !(typeof a[k] === 'number' && Number.isFinite(a[k]) && (a[k] as number) >= 0) && e.push(`${what} cannot be negative.`);
  nonNeg('lostMarginPerUnitInr', 'The margin lost a unit');
  nonNeg('penaltyPerDayInr', 'The penalty a day');
  nonNeg('expediteCostPerUnitInr', 'The expedite cost a unit');
  const lo = a.expediteLeadLoD as number | null | undefined,
    hi = a.expediteLeadHiD as number | null | undefined;
  if ((lo != null && !(lo >= 0 && lo <= 60)) || (hi != null && !(hi >= 0 && hi <= 60))) e.push('The expedite lead time must be from 0 to 60 days.');
  if (lo != null && hi != null && hi < lo) e.push('The longest expedite lead time cannot be shorter than the shortest.');
  if (a.hs != null && !/^\d{4,10}$/.test(String(a.hs))) e.push('An HS code is 4 to 10 digits.');
  return e;
}

export const costKey = (clientId: string, sku?: string) => `${clientId}|${sku ?? ''}`;
export interface TransferSetup {
  plan: StockPlanSettings;
  planBy?: { by: string; at: number };
  costs: Map<string, Partial<StockCostAssumptions>>;
}
/** The settings and the cost assumptions on record; a later record replaces an earlier one field by field. */
export function projectTransferSetup(events: Iterable<{ type: string; recordedAt?: number; actor?: string }>): TransferSetup {
  const plan = { ...DEFAULT_PLAN };
  let planBy: TransferSetup['planBy'];
  const costs = new Map<string, Partial<StockCostAssumptions>>();
  for (const e of events) {
    if (e.type === 'STOCK_PLAN_SET') {
      const x = e as Extract<TransferCostEvent, { type: 'STOCK_PLAN_SET' }> & { recordedAt?: number; actor?: string };
      const next = { ...plan };
      if (x.method === 'cost' || x.method === 'rule') next.method = x.method;
      if (x.minCoverD != null) next.minCoverD = x.minCoverD;
      if (x.targetCoverD != null) next.targetCoverD = x.targetCoverD;
      if (typeof x.crossBorder === 'boolean') next.crossBorder = x.crossBorder;
      if (planErrors(next).length) continue;
      Object.assign(plan, next);
      planBy = { by: x.actor ?? '', at: x.recordedAt ?? 0 };
    } else if (e.type === 'STOCK_COST_SET') {
      const x = e as Extract<TransferCostEvent, { type: 'STOCK_COST_SET' }>;
      if (!x.clientId || costErrors(x).length) continue;
      const k = costKey(x.clientId, x.sku || undefined);
      const cur: Partial<StockCostAssumptions> = { ...(costs.get(k) ?? {}) };
      for (const f of COST_KEYS) {
        if (x[f] === null) delete cur[f];
        else if (x[f] !== undefined) (cur as Record<string, unknown>)[f] = x[f];
      }
      costs.set(k, cur);
    }
  }
  return { plan, planBy, costs };
}
export type CostSource = 'item' | 'client' | 'default';
/** The item's own assumptions over its client's over the defaults, and where each came from. */
export function costsFor(costs: Map<string, Partial<StockCostAssumptions>>, clientId: string | undefined, sku: string): { a: StockCostAssumptions; from: Record<keyof StockCostAssumptions, CostSource> } {
  const item = clientId ? (costs.get(costKey(clientId, sku)) ?? {}) : {};
  const client = clientId ? (costs.get(costKey(clientId)) ?? {}) : {};
  const a = { ...DEFAULT_COSTS };
  const from = {} as Record<keyof StockCostAssumptions, CostSource>;
  for (const k of COST_KEYS) {
    const v = item[k] !== undefined ? item[k] : client[k];
    from[k] = item[k] !== undefined ? 'item' : client[k] !== undefined ? 'client' : 'default';
    if (v !== undefined) (a as Record<string, unknown>)[k] = v;
  }
  return { a, from };
}

// ---------- routes between sites, measured ----------
export interface RouteCost {
  from: string;
  to: string;
  shipments: number;
  priced: number;
  transitD: [number, number, number]; // 10th, 50th, 90th percentile, door to door
  /** contract cost of a whole shipment, every leg priced: 10th, 50th, 90th percentile (measured) */
  costInr: [number, number, number] | null;
  unitsPerShipment: number | null;
}
// one sort serves every percentile of a route (#1472), in a typed array as elsewhere
const quant = (s: ArrayLike<number>, p: number) => {
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
export const routeKey = (from: string, to: string) => `${from}>${to}`;
/** Delivered shipments from one site straight to another in [since, now): transit, contract cost and units carried. */
export function routeCosts(ships: Iterable<ShipmentState>, since: number, now: number, legCostInr: (s: ShipmentState, seq: number) => number | null): Map<string, RouteCost> {
  const acc = new Map<string, { t: number[]; c: number[]; u: number[] }>();
  for (const s of ships) {
    if (s.actualDelivery == null || s.actualDelivery < since || s.actualDelivery >= now || s.plan.origin === s.plan.destination) continue;
    // door to door from the first leg that moves: a warehouse stay before it is not transit
    const moving = s.legs.find((l) => l.mode !== 'warehouse');
    const t = moving && moving !== s.legs[0] ? doorToDoorD({ ...s, legs: s.legs.slice(s.legs.indexOf(moving)) }) : doorToDoorD(s);
    if (t == null || t < 0) continue;
    const k = routeKey(s.plan.origin, s.plan.destination);
    const a = acc.get(k) ?? { t: [], c: [], u: [] };
    a.t.push(t);
    let cost: number | null = 0;
    for (const l of s.legs) {
      if (l.mode === 'warehouse') continue;
      const c = legCostInr(s, l.seq);
      if (c == null) {
        cost = null;
        break;
      }
      cost += c;
    }
    if (cost != null) a.c.push(cost);
    const units = s.plan.lines?.reduce((x, l) => x + l.qty, 0);
    if (units) a.u.push(units);
    acc.set(k, a);
  }
  const out = new Map<string, RouteCost>();
  for (const [k, a] of acc) {
    const [from, to] = k.split('>');
    const t = sortedNums(a.t);
    const c = a.c.length ? sortedNums(a.c) : null;
    out.set(k, { from, to, shipments: a.t.length, priced: a.c.length, transitD: [quant(t, 0.1), quant(t, 0.5), quant(t, 0.9)], costInr: c ? [quant(c, 0.1), quant(c, 0.5), quant(c, 0.9)] : null, unitsPerShipment: a.u.length ? quant(sortedNums(a.u), 0.5) : null });
  }
  return out;
}

// ---------- running short ----------
/** Units short and days with an empty shelf over `days`, at `daily` use, with sales lost (not carried over) when empty. */
export function lostSales(onHand: number, daily: number, arrivals: { at: number; qty: number }[], now: number, days: number): { units: number; days: number } {
  let s = Math.max(0, onHand),
    t = 0,
    units = 0,
    empty = 0;
  const run = (until: number) => {
    const span = until - t;
    if (span <= 0) return;
    const lasts = daily > 0 ? s / daily : Infinity;
    if (lasts >= span) s -= daily * span;
    else {
      units += daily * (span - lasts);
      empty += span - lasts;
      s = 0;
    }
    t = until;
  };
  for (const a of [...arrivals].sort((x, y) => x.at - y.at)) {
    const d = Math.max(0, (a.at - now) / D);
    if (d >= days) break;
    run(d);
    s += a.qty;
  }
  run(days);
  return { units, days: empty };
}

const W3 = [0.25, 0.5, 0.25];
type Pt = { v: number; w: number }[];
const three = (lo: number | undefined, mid: number, hi: number | undefined): Pt => (lo != null && hi != null && (lo !== mid || hi !== mid) ? [lo, mid, hi].map((v, i) => ({ v, w: W3[i] })) : [{ v: mid, w: 1 }]);
export interface Spread {
  mean: number;
  lo: number;
  hi: number;
}

export interface OptionCost {
  kind: 'nothing' | 'transfer' | 'expedite';
  from?: string;
  qty: number;
  /** days until it lands: earliest, middle, latest */
  arriveD?: [number, number, number];
  shortUnits: Spread;
  shortDays: Spread;
  chanceShort: number;
  shortCostInr: Spread;
  transportInr?: Spread; // estimate for this quantity
  trucks?: number;
  dutyInr?: number; // estimate
  /** measured: the median contract cost of one shipment on the route, shown apart */
  shipmentCostInr?: number;
  totalInr: Spread | null;
  /** why it cannot be costed, when it cannot */
  notCosted?: string;
  restsOn: string[];
}
export interface ItemPlan {
  p: Position;
  clientId?: string;
  need: number;
  windowD: number;
  options: OptionCost[];
  /** the cheapest costed option */
  best: OptionCost;
  action: StockAction | null;
  costs: { a: StockCostAssumptions; from: Record<keyof StockCostAssumptions, CostSource> };
}
export type ItemPlanQueue = 'attention' | 'move' | 'notcosted' | 'nothing' | 'all';
/** The queue an item at risk sits in, from the same action and not-costed facts its row states (#2064). */
export function filterItemPlans<T extends Pick<ItemPlan, 'action' | 'options'>>(plans: readonly T[], queue: ItemPlanQueue): T[] {
  const notCosted = (x: T) => x.options.some((o) => o.notCosted);
  switch (queue) {
    case 'attention': return plans.filter((x) => x.action != null || notCosted(x));
    case 'move': return plans.filter((x) => x.action != null);
    case 'notcosted': return plans.filter(notCosted);
    case 'nothing': return plans.filter((x) => x.action == null);
    case 'all': return [...plans];
  }
}
export interface WeighContext {
  setup: TransferSetup;
  routes: Map<string, RouteCost>;
  /** the client whose item it is, from the order lines */
  clientOf: (sku: string) => string | undefined;
  /** the value of one unit, from the lane cost assumptions (#182); null when not entered */
  unitValueInr: (clientId: string | undefined, sku: string) => number | null;
  /** the duty rate on goods of an HS code entering a country, or why there is none */
  dutyRate: (hs: string, intoCountry: string) => Pick<DutyRate, 'bcd' | 'sws' | 'igst'> | string;
  /** names a lane in the lane book between two sites, if there is one */
  laneLabel?: (from: string, to: string) => string | undefined;
}

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

/** What every item at risk could do, each option costed, and the suggestion where one beats doing nothing. */
export function weighTransfers(inv: Inventory, now: number, ctx: WeighContext): ItemPlan[] {
  const { minCoverD: W, targetCoverD: T, crossBorder } = ctx.setup.plan; // T: what a sending site keeps for itself
  const day = new Date(now).toISOString().slice(0, 10);
  const spare = spareBeyond(inv.positions, T);
  const out: ItemPlan[] = [];
  const atRisk = inv.positions.filter((p) => p.daily != null && p.daily > 0 && p.state !== 'recount');
  for (const p of atRisk) {
    const daily = p.daily!;
    const free = Math.max(0, p.onHand - p.reserved);
    const demand = three(p.dailyLo, daily, p.dailyHi);
    const inboundAt = (i: 0 | 1 | 2) => p.inbound.map((x) => ({ at: i === 0 ? (x.lo ?? x.at) : i === 2 ? (x.hi ?? x.at) : x.at, qty: x.qty }));
    const hasRange = p.inbound.some((x) => x.lo != null && x.hi != null);
    const inbound: { arr: { at: number; qty: number }[]; w: number }[] = hasRange ? ([0, 1, 2] as const).map((i) => ({ arr: inboundAt(i), w: W3[i] })) : [{ arr: inboundAt(1), w: 1 }];
    const costs = costsFor(ctx.setup.costs, ctx.clientOf(p.sku), p.sku);
    const c = costs.a;
    /** short across the scenarios, with an extra arrival of `qty` landing at each point of `arrive` */
    const weigh = (qty: number, arrive?: Pt) => {
      const rows: { u: number; d: number; w: number }[] = [];
      for (const dm of demand)
        for (const ib of inbound)
          for (const ar of arrive ?? [{ v: 0, w: 1 }]) {
            const extra = arrive && qty > 0 ? [{ at: now + ar.v * D, qty }] : [];
            const r = lostSales(free, dm.v, [...ib.arr, ...extra], now, W);
            rows.push({ u: r.units, d: r.days, w: dm.w * ib.w * ar.w });
          }
      const spread = (f: (r: (typeof rows)[number]) => number): Spread => ({ mean: rows.reduce((a, r) => a + f(r) * r.w, 0), lo: Math.min(...rows.map(f)), hi: Math.max(...rows.map(f)) });
      const cost = (r: (typeof rows)[number]) => r.u * c.lostMarginPerUnitInr + r.d * c.penaltyPerDayInr;
      return { shortUnits: spread((r) => r.u), shortDays: spread((r) => r.d), shortCostInr: spread(cost), chanceShort: rows.reduce((a, r) => a + (r.u > 1e-9 ? r.w : 0), 0) };
    };
    const nothing = weigh(0);
    if (nothing.chanceShort === 0) continue; // not at risk within the window in any scenario
    // enough to last the window at the fastest recent use; the rest is ordered as usual and costs the same whatever is chosen
    const need = shortBy(free, p.dailyHi ?? daily, p.inbound, now, W) - p.onOrder;
    if (need <= 0) continue; // enough is already on order
    const shortWhy = `running short costs ${inr(c.lostMarginPerUnitInr)} a unit${c.penaltyPerDayInr ? ` and ${inr(c.penaltyPerDayInr)} a day` : ''} (${costs.from.lostMarginPerUnitInr === 'default' ? 'assumed, nothing entered' : `entered for the ${costs.from.lostMarginPerUnitInr}`})`;
    const rate = `use of ${daily.toFixed(1)} a day${p.dailyLo != null ? ` (${p.dailyLo.toFixed(1)} to ${p.dailyHi!.toFixed(1)})` : ''} over ${p.weeks} week${p.weeks === 1 ? '' : 's'}`;
    const options: OptionCost[] = [{ kind: 'nothing', qty: 0, ...nothing, totalInr: nothing.shortCostInr, restsOn: [rate, hasRange ? "arrival ranges from the twin's futures" : 'arrivals at the predicted ETA, no range', shortWhy] }];
    // expedited replenishment
    {
      const lo = c.expediteLeadLoD,
        hi = Math.max(lo, c.expediteLeadHiD),
        mid = (lo + hi) / 2;
      const r = weigh(need, three(lo, mid, hi));
      const t = need * c.expediteCostPerUnitInr;
      const tr: Spread = { mean: t, lo: t, hi: t };
      options.push({ kind: 'expedite', qty: need, arriveD: [lo, mid, hi], ...r, transportInr: tr, totalInr: add(tr, r.shortCostInr), restsOn: [`${inr(c.expediteCostPerUnitInr)} a unit, landing in ${lo} to ${hi} days (${costs.from.expediteCostPerUnitInr === 'default' ? 'assumed, nothing entered' : `entered for the ${costs.from.expediteCostPerUnitInr}`})`, rate, shortWhy] });
    }
    // transfers from each site with spare stock
    const country = LOC[p.site]?.country;
    for (const q of inv.positions) {
      if (q.sku !== p.sku || q.site === p.site || !((spare.get(q.key) ?? 0) > 0)) continue;
      const qCountry = LOC[q.site]?.country;
      const cross = !!country && !!qCountry && qCountry !== country;
      if (cross && !crossBorder) continue;
      const qty = Math.min(need, spare.get(q.key)!);
      const route = ctx.routes.get(routeKey(q.site, p.site));
      const lane = ctx.laneLabel?.(q.site, p.site);
      const base: OptionCost = { kind: 'transfer', from: q.site, qty, ...nothing, totalInr: null, restsOn: [] };
      if (!route || route.priced < MIN_PRICED || !route.costInr) {
        options.push({ ...base, notCosted: route ? `only ${route.priced} priced deliver${route.priced === 1 ? 'y' : 'ies'} from ${q.site} to ${p.site} in ${ROUTE_WINDOW_D} days; ${MIN_PRICED} are needed` : `no deliveries from ${q.site} to ${p.site} in ${ROUTE_WINDOW_D} days${lane ? ` (lane ${lane} is in the book but has no history)` : ''}` });
        continue;
      }
      let dutyInr: number | undefined;
      const restsOn: string[] = [];
      if (cross) {
        const value = ctx.unitValueInr(ctx.clientOf(p.sku), p.sku);
        const rateOrWhy = c.hs ? ctx.dutyRate(c.hs, country!) : 'no HS code entered for the item';
        if (value == null || typeof rateOrWhy === 'string') {
          options.push({ ...base, notCosted: `cross-border: ${value == null ? 'no value of a unit entered (stock and transport cost per lane)' : rateOrWhy}` });
          continue;
        }
        dutyInr = dutyOn(qty * value, rateOrWhy).totalInr;
        restsOn.push(`duty of ${inr(dutyInr)} on ${inr(qty * value)} of goods at HS ${c.hs} (estimate from the duty table)`);
      }
      const trucks = route.unitsPerShipment ? Math.max(1, Math.ceil(qty / route.unitsPerShipment)) : 1;
      const tr: Spread = { mean: trucks * route.costInr[1] + (dutyInr ?? 0), lo: trucks * route.costInr[0] + (dutyInr ?? 0), hi: trucks * route.costInr[2] + (dutyInr ?? 0) };
      const r = weigh(qty, three(route.transitD[0], route.transitD[1], route.transitD[2]));
      restsOn.unshift(`${route.priced} priced deliveries from ${q.site} to ${p.site}: ${trucks} shipment${trucks === 1 ? '' : 's'} at ${inr(route.costInr[1])} each (${inr(route.costInr[0])} to ${inr(route.costInr[2])}), ${route.transitD[0].toFixed(1)} to ${route.transitD[2].toFixed(1)} days in transit`);
      restsOn.push(rate, shortWhy);
      if (qty < need) restsOn.push(`${q.site} can spare ${qty} of the ${need} units`);
      options.push({ ...base, arriveD: [...route.transitD], ...r, transportInr: tr, trucks, dutyInr, shipmentCostInr: route.costInr[1], totalInr: add(tr, r.shortCostInr), restsOn });
    }
    const costed = options.filter((o) => o.totalInr != null);
    const best = costed.reduce((b, o) => (o.totalInr!.mean < b.totalInr!.mean - 1e-6 ? o : b), options[0]);
    let action: StockAction | null = null;
    if (best.kind !== 'nothing') {
      const why = `Cheapest expected option: ${inr(best.totalInr!.mean)} (${inr(best.totalInr!.lo)} to ${inr(best.totalInr!.hi)}) against ${inr(options[0].totalInr!.mean)} for doing nothing, over the next ${W} days; an estimate on ${best.restsOn.join('; ')}`;
      if (best.kind === 'transfer') {
        action = { id: `tr:${p.sku}:${best.from}:${p.site}:${day}`, kind: 'transfer', sku: p.sku, from: best.from, to: p.site, qty: best.qty, why };
        spare.set(`${best.from}|${p.sku}`, (spare.get(`${best.from}|${p.sku}`) ?? 0) - best.qty);
      } else action = { id: `rp:${p.sku}:${p.site}:${day}`, kind: 'replenish', sku: p.sku, to: p.site, qty: best.qty, why: `Expedited replenishment. ${why}` };
    }
    out.push({ p, clientId: ctx.clientOf(p.sku), need, windowD: W, options, best, action, costs });
  }
  return out.sort((a, b) => b.options[0].totalInr!.mean - a.options[0].totalInr!.mean || a.p.key.localeCompare(b.p.key));
}

const add = (a: Spread, b: Spread): Spread => ({ mean: a.mean + b.mean, lo: a.lo + b.lo, hi: a.hi + b.hi });

/** What each site can spare of an item: beyond `targetD` days of its own use and anything already promised. */
function spareBeyond(positions: readonly Position[], targetD: number) {
  const spare = new Map<string, number>();
  for (const p of positions) {
    if (p.noCount || p.onHand <= 0 || p.daily == null || p.weeks < 4) continue;
    const s = Math.floor(p.onHand - p.reserved - p.daily * targetD);
    if (s > 0 && (p.outInD ?? HORIZON_D) >= targetD) spare.set(p.key, s);
  }
  return spare;
}
