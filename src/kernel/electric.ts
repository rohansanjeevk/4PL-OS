// Lane-level what-if for the electric lever (#423). All inputs except the lane book and
// the existing diesel series are explicit assumptions. No charger availability feed.
import type { KernelEvent, ShipmentState } from './types';
import { laneServes, type Lane } from './lanes';
import { dieselForTrip, legKm, isTruck, type Truck, type CostInputState, type CostLeg } from './shouldcost';
import type { FamilyId } from './eventfamily';

export interface Charger extends CostLeg {
  name: string;
  km: number; // distance from the named origin, in this direction only
  kw: number; // effective charging power
}
export interface ElectricPlan {
  truck: Truck;
  rangeKm: number;
  kwhKm: number;
  tariff: number;
  gridKg: number;
  dieselKg: number;
  electricInr: number;
  dieselInr: number;
  lifeKm: number;
  runningKm: number;
  chargers: Charger[];
}

export type ElectricEvent = { type: 'ELECTRIC_PLAN_SET'; clientId: string; plan: ElectricPlan };

/** Security-pack family of each ElectricEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const ELECTRIC_EVENT_FAMILY: Record<ElectricEvent['type'], FamilyId> = {
  ELECTRIC_PLAN_SET: 'terms',
};

export const PAYLOAD: Record<Truck, number> = { 'Tata 407 (2.5 t)': 2500, '20 ft SXL (7 t)': 7000, '32 ft MXL (15 t)': 15000 };
export function electricDefaults(truck: Truck): ElectricPlan {
  const [rangeKm, kwhKm, electricInr, dieselInr, runningKm] = ({
    'Tata 407 (2.5 t)': [160, 0.38, 1600000, 900000, 1.5],
    '20 ft SXL (7 t)': [240, 0.65, 3500000, 1900000, 2.5],
    '32 ft MXL (15 t)': [300, 1, 6000000, 3200000, 4],
  })[truck];
  return { truck, rangeKm, kwhKm, tariff: 8, gridKg: 0.5, dieselKg: 3.2, electricInr, dieselInr, lifeKm: 600000, runningKm, chargers: [] };
}

const positive = (v: number) => Number.isFinite(v) && v > 0;
export function validPlan(p: ElectricPlan): boolean {
  return !!p && isTruck(p.truck) && [p.rangeKm, p.kwhKm, p.lifeKm, p.dieselKg].every(positive)
    && [p.tariff, p.gridKg, p.electricInr, p.dieselInr, p.runningKm].every(x => Number.isFinite(x) && x >= 0)
    && Array.isArray(p.chargers) && p.chargers.length <= 200 && p.chargers.every(c =>
      !!c && [c.name, c.from, c.to].every(s => typeof s === 'string' && s.trim().length && s.length <= 80)
      && c.from !== c.to && positive(c.km) && positive(c.kw));
}
export function savedElectric(events: KernelEvent[], clientId: string) {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === 'ELECTRIC_PLAN_SET' && e.clientId === clientId && validPlan(e.plan)) return e.plan;
  }
  return null;
}

export interface Stop extends Charger { kwh: number; minutes: number }
export interface Charging { feasible: boolean; stops: Stop[]; minutes: number | null; reachedKm: number }
/** Start with the usable range full. The furthest reachable station at each step
 * minimises stops. Refill only as far as a full battery or the destination. */
export function charging(km: number, range: number, kwhKm: number, chargers: Charger[]): Charging {
  const stops: Stop[] = [];
  let at = 0;
  const blocked = () => ({ feasible: false, stops, minutes: null, reachedKm: at });
  if (![km, range, kwhKm].every(positive)) return blocked();
  const points = chargers.filter(c => positive(c.km) && positive(c.kw) && c.km < km).sort((a, b) => b.km - a.km || b.kw - a.kw);
  while (km - at > range) {
    const next = points.find(c => c.km > at && c.km - at <= range);
    if (!next) return blocked();
    const kwh = (Math.min(range, km - next.km) - (range - (next.km - at))) * kwhKm;
    stops.push({ ...next, kwh, minutes: 60 * kwh / next.kw });
    at = next.km;
  }
  return { feasible: true, stops, minutes: stops.reduce((n, s) => n + s.minutes, 0), reachedKm: km };
}

export function electricLane(leg: CostLeg, plan: ElectricPlan, cost: CostInputState, now: number) {
  const km = legKm(leg, cost.inputs.roadFactor);
  const chargers = plan.chargers.filter(c => c.from === leg.from && c.to === leg.to);
  const route = charging(km ?? 0, plan.rangeKm, plan.kwhKm, chargers);
  const diesel = dieselForTrip(cost, leg.from, now, cost.inputs.dieselMaxAgeDays);
  const truck = cost.inputs.trucks[plan.truck];
  const dieselKm = diesel ? diesel.inrPerL / truck.kmPerL + truck.maintPerKm + truck.tyresPerKm + plan.dieselInr / plan.lifeKm : null;
  const electricKm = plan.tariff * plan.kwhKm + plan.runningKm + plan.electricInr / plan.lifeKm;
  const dieselKgKm = plan.dieselKg / truck.kmPerL;
  const electricKgKm = plan.gridKg * plan.kwhKm;
  const savedKg = route.feasible && km ? km * (dieselKgKm - electricKgKm) : null;
  const savedInr = dieselKm != null && route.feasible && km ? km * (dieselKm - electricKm) : null;
  return { ...leg, km, ...route, diesel, dieselKm, electricKm, savedKg, savedInr, dieselKgKm, electricKgKm };
}
export type ElectricLane = ReturnType<typeof electricLane>;
export interface ElectricModel { plan: ElectricPlan; rows: ElectricLane[]; kmPerL: number }

/** Queue filter for the planner table (#1978): needs attention is a leg whose distance is unavailable, whose
 * charging plan is not feasible, or with no diesel price to compare against — the same facts each row states.
 * A leg saving exactly zero money or carbon is in neither savings queue. */
export type ElectricLaneQueue = 'attention' | 'feasible' | 'savesMoney' | 'savesCarbon' | 'all';
export function filterElectricLanes(rows: ElectricLane[], queue: ElectricLaneQueue): ElectricLane[] {
  if (queue === 'all') return rows;
  if (queue === 'attention') return rows.filter((r) => !r.km || !r.feasible || !r.diesel);
  if (queue === 'feasible') return rows.filter((r) => !!r.km && r.feasible);
  if (queue === 'savesMoney') return rows.filter((r) => r.savedInr != null && r.savedInr > 0);
  return rows.filter((r) => r.savedKg != null && r.savedKg > 0);
}

/** Match the pathway's directed road legs. Include book lanes without history and
 * delivered legs no longer in the book, but never invent a location or distance. */
export function electricModel(plan: ElectricPlan, cost: CostInputState, now: number, lanes: Lane[], clientId: string, ships: ShipmentState[], from: number): ElectricModel {
  const unique = new Map<string, CostLeg>();
  const add = (l: CostLeg) => unique.set(l.from + '|' + l.to, { from: l.from, to: l.to });
  for (const l of lanes) if (laneServes(l, clientId)) for (const leg of l.legs) if (leg.mode === 'road') add(leg);
  for (const s of ships) if (s.plan.clientId === clientId && s.actualDelivery && s.actualDelivery >= from && s.actualDelivery < now)
    for (const leg of s.legs) if (leg.mode === 'road') add(leg);
  const rows = [...unique.values()].map(l => electricLane(l, plan, cost, now));
  rows.sort((a, b) => Number(b.feasible) - Number(a.feasible) || (b.savedKg ?? 0) - (a.savedKg ?? 0) || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return { plan, rows, kmPerL: cost.inputs.trucks[plan.truck].kmPerL };
}
