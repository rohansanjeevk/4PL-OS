// Inventory and transport together: cost per lane (#182).
//
// For each lane (where the stock comes from, by country, to the site that holds it) and each main mode, from
// delivered shipments: the contract cost of moving it, the door-to-door transit time and its spread, the safety
// stock that spread needs at a chosen service level, the stock that sits in transit, and the cost of holding both.
// The comparison is "if all of this lane's flow went this way", so every option is costed at the same demand.
//
// What is measured and what is assumed are kept apart (rules 9 and 10):
// - measured: transit days and their spread, contract cost per shipment and per unit, units per shipment, demand
// - assumed (entered, labelled): the value of a unit, the yearly holding rate, the service level, demand variability
// - estimated: transport per year at the lane's demand, the stock to hold, the cost of holding it, and the total.
//   The total adds transport per year (an estimate at the lane's demand) to holding (an estimate on the assumptions);
//   both are estimates, and the measured contract cost per shipment is shown on its own.
//
// Safety stock is the standard formula for uncertain demand and uncertain lead time:
//   SS = z × sqrt(L × σd² + d² × σL²)
// where z is the service-level factor, L the mean transit in days, σL its standard deviation in days, d the mean
// demand in units a day and σd its standard deviation a day. With σd = 0 it is z × d × σL, the stock the transit
// spread alone needs. Stock in transit is d × L.

import type { Mode, ShipmentState } from './types';
import { LOC } from './ref';
import type { FamilyId } from './eventfamily';

const D = 864e5;

/** The service-level factor z: the inverse of the standard normal distribution (Acklam's approximation, error < 1.2e-9). */
export function zFor(p: number): number {
  if (!(p > 0 && p < 1)) throw new RangeError('service level must be between 0 and 1');
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - lo) return -zFor(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Safety stock in units: z × sqrt(L × σd² + d² × σL²). All times in days, demand in units a day. */
export function safetyStock(z: number, dailyDemand: number, transitD: number, transitSdD: number, demandSdPerDay = 0): number {
  return z * Math.sqrt(transitD * demandSdPerDay ** 2 + dailyDemand ** 2 * transitSdD ** 2);
}

/** The cost of holding a quantity for a year, in INR: units × value of a unit × yearly holding rate. */
export const holdingPerYear = (units: number, unitValueInr: number, ratePerYear: number) => units * unitValueInr * ratePerYear;

/** The main mode of a shipment: air or ocean where a leg uses it, road otherwise; null for warehouse-only flows. */
export function mainMode(s: Pick<ShipmentState, 'modes'>): Mode | null {
  if (s.modes.includes('air')) return 'air';
  if (s.modes.includes('ocean')) return 'ocean';
  if (s.modes.includes('road')) return 'road';
  return null;
}

/** Where the stock comes from (the origin's country) to the site that holds it. */
export const laneOf = (s: Pick<ShipmentState, 'plan'>) => ({ fromCountry: LOC[s.plan.origin]?.country ?? s.plan.origin, to: s.plan.destination });
export const laneId = (fromCountry: string, to: string) => `${fromCountry}>${to}`;

const q = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null);
/** Sample standard deviation (n − 1). */
export const sampleSd = (xs: number[]) => {
  if (xs.length < 2) return null;
  const m = mean(xs)!;
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
};

/** Too few deliveries to measure a spread: below this, the option shows no safety stock. */
export const MIN_SHIPMENTS = 5;

export interface LaneFilter {
  clientId?: string;
  /** count only this item's units; shipments that do not carry it are left out */
  sku?: string;
}
/** Measured from delivered shipments for one lane and main mode. */
export interface ModeHistory {
  mode: Mode;
  origins: string[];
  shipments: number;
  transitMeanD: number | null;
  transitSdD: number | null;
  transitP10: number | null;
  transitP50: number | null;
  transitP90: number | null;
  /** median contract cost of a whole shipment, every leg priced (measured) */
  costPerShipmentInr: number | null;
  costP10: number | null;
  costP90: number | null;
  /** median contract cost per unit carried, over priced shipments with known units (measured) */
  costPerUnitInr: number | null;
  priced: number;
  unitsPerShipment: number | null;
  units: number; // units carried in the window, where known
  unitsKnown: number; // shipments whose units are known
}
export interface LaneHistory {
  id: string;
  fromCountry: string;
  to: string;
  shipments: number;
  units: number;
  /** units a day over the window, all modes (measured) */
  dailyDemand: number | null;
  modes: ModeHistory[];
}

/** The units a shipment carries: the sum of its order lines, or of one item's lines; null when it has none. */
export function unitsOf(s: Pick<ShipmentState, 'plan'>, sku?: string): number | null {
  const lines = s.plan.lines;
  if (!lines?.length) return null;
  const xs = sku ? lines.filter((l) => l.sku === sku) : lines;
  return xs.length ? xs.reduce((a, l) => a + l.qty, 0) : null;
}

/** Door-to-door transit in days: first leg's first milestone to the last leg's delivery. */
export function doorToDoorD(s: ShipmentState): number | null {
  if (!s.legs.length) return null;
  const first = s.legs[0].milestones[0];
  const lastLeg = s.legs[s.legs.length - 1];
  const end = lastLeg.milestones[lastLeg.milestones.length - 1];
  if (end.act == null) return null;
  return (end.act - (first.act ?? first.plannedAt)) / D;
}

/**
 * Lane history from delivered shipments in [since, now). `legCostInr` gives a leg's contract cost in INR, or null
 * when it is not priced; a shipment counts as priced only when every leg is.
 */
export function laneHistory(ships: Iterable<ShipmentState>, since: number, now: number, legCostInr: (s: ShipmentState, seq: number) => number | null, f: LaneFilter = {}): LaneHistory[] {
  const lanes = new Map<string, { fromCountry: string; to: string; byMode: Map<Mode, { origins: Set<string>; transit: number[]; cost: number[]; perUnit: number[]; units: number[] }> }>();
  for (const s of ships) {
    if (f.clientId && s.plan.clientId !== f.clientId) continue;
    if (s.actualDelivery == null || s.actualDelivery < since || s.actualDelivery >= now) continue;
    const mode = mainMode(s);
    if (!mode) continue;
    const units = unitsOf(s, f.sku);
    if (f.sku && units == null) continue;
    const t = doorToDoorD(s);
    if (t == null || t < 0) continue;
    const { fromCountry, to } = laneOf(s);
    const id = laneId(fromCountry, to);
    const lane = lanes.get(id) ?? { fromCountry, to, byMode: new Map() };
    const m = lane.byMode.get(mode) ?? { origins: new Set(), transit: [], cost: [], perUnit: [], units: [] };
    m.origins.add(s.plan.origin);
    m.transit.push(t);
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
    if (cost != null) {
      m.cost.push(cost);
      if (units) m.perUnit.push(cost / units);
    }
    if (units != null) m.units.push(units);
    lane.byMode.set(mode, m);
    lanes.set(id, lane);
  }
  const days = Math.max(1, (now - since) / D);
  return [...lanes.entries()]
    .map(([id, l]) => {
      const modes: ModeHistory[] = [...l.byMode.entries()]
        .map(([mode, m]) => ({
          mode,
          origins: [...m.origins].sort(),
          shipments: m.transit.length,
          transitMeanD: mean(m.transit),
          transitSdD: m.transit.length >= MIN_SHIPMENTS ? sampleSd(m.transit) : null,
          transitP10: q(m.transit, 0.1),
          transitP50: q(m.transit, 0.5),
          transitP90: q(m.transit, 0.9),
          costPerShipmentInr: q(m.cost, 0.5),
          costP10: q(m.cost, 0.1),
          costP90: q(m.cost, 0.9),
          costPerUnitInr: q(m.perUnit, 0.5),
          priced: m.cost.length,
          unitsPerShipment: q(m.units, 0.5),
          units: m.units.reduce((a, x) => a + x, 0),
          unitsKnown: m.units.length,
        }))
        .sort((a, b) => b.shipments - a.shipments);
      const units = modes.reduce((a, m) => a + m.units, 0);
      const known = modes.reduce((a, m) => a + m.unitsKnown, 0);
      return { id, fromCountry: l.fromCountry, to: l.to, shipments: modes.reduce((a, m) => a + m.shipments, 0), units, dailyDemand: known ? units / days : null, modes };
    })
    .sort((a, b) => b.shipments - a.shipments || a.id.localeCompare(b.id));
}

/** What the person enters per client or item. Each is an assumption, and the screen says so. */
export interface Assumptions {
  unitValueInr: number | null; // value of one unit held in stock
  holdingRatePct: number; // cost of holding stock, % of its value a year (capital, storage, insurance, shrinkage)
  serviceLevelPct: number; // chance of not running out while waiting for the next shipment
  demandSdPerDay: number; // how much daily demand varies, units a day; 0 counts the transit spread alone
}
export const DEFAULT_ASSUMPTIONS: Assumptions = { unitValueInr: null, holdingRatePct: 20, serviceLevelPct: 95, demandSdPerDay: 0 };
export const LIMITS = { serviceLevelPct: [50, 99.9] as const, holdingRatePct: [0, 100] as const };
const KEYS = Object.keys(DEFAULT_ASSUMPTIONS) as (keyof Assumptions)[];

export function assumptionErrors(a: Partial<Assumptions>, dailyDemand?: number | null): string[] {
  const e: string[] = [];
  if (a.serviceLevelPct != null && !(a.serviceLevelPct >= LIMITS.serviceLevelPct[0] && a.serviceLevelPct <= LIMITS.serviceLevelPct[1])) e.push(`The service level must be between ${LIMITS.serviceLevelPct[0]}% and ${LIMITS.serviceLevelPct[1]}%.`);
  if (a.holdingRatePct != null && !(a.holdingRatePct >= LIMITS.holdingRatePct[0] && a.holdingRatePct <= LIMITS.holdingRatePct[1])) e.push(`The holding rate must be between ${LIMITS.holdingRatePct[0]}% and ${LIMITS.holdingRatePct[1]}% a year.`);
  if (a.unitValueInr != null && !(a.unitValueInr > 0)) e.push('The value of a unit must be more than zero.');
  if (a.demandSdPerDay != null && !(a.demandSdPerDay >= 0)) e.push('Demand variability cannot be negative.');
  if (dailyDemand != null && !(dailyDemand > 0)) e.push('Demand must be more than zero units a day.');
  return e;
}

/** One option costed at the lane's demand. Every figure here is an estimate except those copied from history. */
export interface OptionCost {
  history: ModeHistory;
  /** shipments a year to carry the lane's demand this way */
  shipmentsPerYear: number | null;
  transportPerYearInr: number | null;
  safetyStockUnits: number | null;
  inTransitUnits: number | null;
  safetyHoldingPerYearInr: number | null;
  inTransitHoldingPerYearInr: number | null;
  /** transport plus holding a year: an estimate on the stated assumptions */
  totalPerYearInr: number | null;
  totalPerUnitInr: number | null;
  /** what stops a figure from being worked out, in words */
  missing: string[];
}
export interface LaneCost {
  lane: LaneHistory;
  demand: number | null; // units a day used for every option
  demandFrom: 'entered' | 'measured' | 'none';
  z: number;
  options: OptionCost[];
  /** the option with the lowest total, when at least two can be compared */
  cheapest: Mode | null;
}

/** Cost every option of a lane at the same demand: the lane's measured units a day, or `dailyDemand` when entered. */
export function costLane(lane: LaneHistory, a: Assumptions, dailyDemand?: number | null): LaneCost {
  const z = zFor(a.serviceLevelPct / 100);
  const demand = dailyDemand ?? lane.dailyDemand;
  const demandFrom = dailyDemand != null ? 'entered' : lane.dailyDemand != null ? 'measured' : 'none';
  const rate = a.holdingRatePct / 100;
  const options = lane.modes.map((h): OptionCost => {
    const missing: string[] = [];
    if (demand == null) missing.push('No units are recorded on these shipments: enter the demand in units a day.');
    if (h.transitSdD == null) missing.push(`Fewer than ${MIN_SHIPMENTS} deliveries: too few to measure the transit spread.`);
    if (h.costPerUnitInr == null) missing.push(h.priced ? 'The units on the priced shipments are not known.' : 'No rate card or accepted tender prices these shipments.');
    if (a.unitValueInr == null) missing.push('Enter the value of a unit to cost the stock.');
    const yearly = demand == null ? null : demand * 365;
    const shipmentsPerYear = yearly != null && h.unitsPerShipment ? yearly / h.unitsPerShipment : null;
    const transport = yearly != null && h.costPerUnitInr != null ? yearly * h.costPerUnitInr : null;
    const ss = demand != null && h.transitMeanD != null && h.transitSdD != null ? safetyStock(z, demand, h.transitMeanD, h.transitSdD, a.demandSdPerDay) : null;
    const pipe = demand != null && h.transitMeanD != null ? demand * h.transitMeanD : null;
    const ssHold = ss != null && a.unitValueInr != null ? holdingPerYear(ss, a.unitValueInr, rate) : null;
    const pipeHold = pipe != null && a.unitValueInr != null ? holdingPerYear(pipe, a.unitValueInr, rate) : null;
    const total = transport != null && ssHold != null && pipeHold != null ? transport + ssHold + pipeHold : null;
    return {
      history: h,
      shipmentsPerYear,
      transportPerYearInr: transport,
      safetyStockUnits: ss,
      inTransitUnits: pipe,
      safetyHoldingPerYearInr: ssHold,
      inTransitHoldingPerYearInr: pipeHold,
      totalPerYearInr: total,
      totalPerUnitInr: total != null && yearly ? total / yearly : null,
      missing,
    };
  });
  const costed = options.filter((o) => o.totalPerYearInr != null);
  const cheapest = costed.length >= 2 ? costed.reduce((b, o) => (o.totalPerYearInr! < b.totalPerYearInr! ? o : b)).history.mode : null;
  return { lane, demand, demandFrom, z, options, cheapest };
}

// ---- assumptions entered per client or item (events) ----

export type LaneCostEvent =
  | { type: 'LANE_COST_ASSUMPTIONS_SET'; clientId: string; sku?: string; unitValueInr?: number | null; holdingRatePct?: number; serviceLevelPct?: number; demandSdPerDay?: number; note?: string }
  | { type: 'LANE_COST_ASSUMPTIONS_CLEARED'; clientId: string; sku?: string };

/** Security-pack family of each LaneCostEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const LANE_COST_EVENT_FAMILY: Record<LaneCostEvent['type'], FamilyId> = {
  LANE_COST_ASSUMPTIONS_SET: 'terms',
  LANE_COST_ASSUMPTIONS_CLEARED: 'terms',
};

export const assumptionKey = (clientId: string, sku?: string) => `${clientId}|${sku ?? ''}`;

export interface StoredAssumptions extends Partial<Assumptions> {
  at: number;
  by: string;
  note?: string;
}
/** The assumptions on record, by client and item; a later record replaces an earlier one. */
export function projectAssumptions(events: Iterable<{ type: string; recordedAt?: number; actor?: string }>): Map<string, StoredAssumptions> {
  const m = new Map<string, StoredAssumptions>();
  for (const e of events) {
    if (e.type === 'LANE_COST_ASSUMPTIONS_SET') {
      const x = e as Extract<LaneCostEvent, { type: 'LANE_COST_ASSUMPTIONS_SET' }> & { recordedAt?: number; actor?: string };
      const keep: StoredAssumptions = { at: x.recordedAt ?? 0, by: x.actor ?? '', ...(x.note ? { note: x.note } : {}) };
      for (const k of KEYS) if (x[k] !== undefined) (keep as unknown as Record<string, unknown>)[k] = x[k];
      m.set(assumptionKey(x.clientId, x.sku), keep);
    } else if (e.type === 'LANE_COST_ASSUMPTIONS_CLEARED') {
      const x = e as Extract<LaneCostEvent, { type: 'LANE_COST_ASSUMPTIONS_CLEARED' }>;
      m.delete(assumptionKey(x.clientId, x.sku));
    }
  }
  return m;
}

/** The assumptions that apply: the item's own over the client's over the defaults, and where each came from. */
export function assumptionsFor(stored: Map<string, Partial<Assumptions>>, clientId: string, sku?: string): { a: Assumptions; from: Record<keyof Assumptions, 'item' | 'client' | 'default'> } {
  const client = stored.get(assumptionKey(clientId)) ?? {};
  const item = sku ? (stored.get(assumptionKey(clientId, sku)) ?? {}) : {};
  const a = { ...DEFAULT_ASSUMPTIONS };
  const from = {} as Record<keyof Assumptions, 'item' | 'client' | 'default'>;
  for (const k of KEYS) {
    const v = item[k] !== undefined ? item[k] : client[k];
    from[k] = item[k] !== undefined ? 'item' : client[k] !== undefined ? 'client' : 'default';
    if (v !== undefined) (a as unknown as Record<string, unknown>)[k] = v;
  }
  return { a, from };
}
