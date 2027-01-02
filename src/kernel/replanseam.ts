// Continuous re-planning seam (#2123): the thresholds, the proposal projection and the
// open-plan groups with their fingerprints, read by the kernel on every screen. Judging a
// check, building a proposal and approving one stay in kernel/replan.ts, which loads with
// the Re-planning screen and on demand in the kernel's check. Moved word for word from
// replan.ts; replan.ts re-exports these.
import { hash } from './ids';
import { LOC } from './ref';
import type { FamilyId } from './eventfamily';
import type { LoadState, OrderState } from './orders';
import { DEFAULT_TRIP_SETTINGS } from './triptrucks';
import type { FixedTrip, TripOrder, TripPoint, TripSettings } from './trips';
import { windowsAt, type RoadTimeSettings, type TruckSize } from './roadtime';
import { coveredPlaces, WEATHER_KIND_LABEL, WEATHER_ROAD_SHARE, type WeatherWarning } from './weatherseam';

const H = 36e5;
const D = 24 * H;
const IST = 5.5 * H;

// ---------- thresholds ----------
export interface ReplanThresholds {
  /** fewer late stops by at least this many */
  lateStops: number;
  /** or, with no more late stops and no higher cost, fewer trucks by at least this many */
  trucks: number;
  /** … or fewer road km by at least this many */
  km: number;
  /** … or a lower cost by at least this many rupees */
  costInr: number;
}
/** Starting thresholds: assumptions an admin changes, not measured. */
export const DEFAULT_REPLAN_THRESHOLDS: ReplanThresholds = { lateStops: 1, trucks: 1, km: 25, costInr: 2000 };
const whole = (x: unknown, lo: number, hi: number) => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;
export function thresholdErrors(t: ReplanThresholds): string[] {
  const out: string[] = [];
  if (!whole(t.lateStops, 1, 50)) out.push('Late stops: a whole number from 1 to 50');
  if (!whole(t.trucks, 1, 50)) out.push('Trucks: a whole number from 1 to 50');
  if (!whole(t.km, 1, 5000)) out.push('Km: a whole number from 1 to 5,000');
  if (!whole(t.costInr, 1, 10_000_000)) out.push('Cost: a whole number of rupees from 1 to 1,00,00,000');
  return out;
}

// ---------- proposals ----------
export interface PlanTotals {
  trucks: number;
  km: number;
  costInr: number;
  lateStops: number;
}
export interface ProposedTrip {
  truck: string;
  km: number;
  costInr: number;
  lateStops: number;
  leaveAt: number;
  fillKg: number;
  fillCbm: number;
  stops: { destination: string; orderIds: string[]; arriveAt: number; dueAt: number; late: boolean }[];
  /** the load this trip is now (current plan only) */
  loadId?: string;
}
export interface Proposal {
  id: string;
  groupKey: string;
  fingerprint: string;
  origin: string;
  clientId: string;
  departAt: number;
  serviceMin: number;
  loadIds: string[];
  addedOrderIds: string[];
  cancelledOrderIds: string[];
  current: PlanTotals & { trips: ProposedTrip[] };
  proposed: PlanTotals & { trips: ProposedTrip[] };
  /** what changed, in plain words */
  why: string[];
  /** the gain that passed the thresholds, in plain words */
  gain: string;
  /** the assumptions behind the figures */
  notes: string[];
}

export type ReplanEvent =
  | { type: 'REPLAN_THRESHOLDS_SET'; thresholds: ReplanThresholds }
  | { type: 'REPLAN_RAISED'; proposal: Proposal }
  | { type: 'REPLAN_APPROVED'; proposalId: string; groupKey: string; fingerprint: string; loadIds: string[] }
  | { type: 'REPLAN_TURNED_DOWN'; proposalId: string; groupKey: string; fingerprint: string; reason?: string };

/** Security-pack family of each ReplanEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const REPLAN_EVENT_FAMILY: Record<ReplanEvent['type'], FamilyId> = {
  REPLAN_THRESHOLDS_SET: 'automation',
  REPLAN_RAISED: 'automation',
  REPLAN_APPROVED: 'automation',
  REPLAN_TURNED_DOWN: 'automation',
};
export const REPLAN_EVENT_TYPES = Object.keys(REPLAN_EVENT_FAMILY) as ReplanEvent['type'][];

// ---------- projection ----------
export type ProposalStatus = 'open' | 'approved' | 'turned down';
export interface ProposalState extends Proposal {
  raisedAt: number;
  status: ProposalStatus;
  decidedBy?: string;
  decidedAt?: number;
  reason?: string;
}
export interface ReplanState {
  thresholds: ReplanThresholds;
  /** who last set the thresholds; absent while the defaults stand */
  thresholdsSet?: { by: string; at: number };
  /** newest first */
  proposals: ProposalState[];
  /** group|fingerprint pairs already raised: none is raised twice (the no-repeat rule) */
  seen: Set<string>;
}
export const seenKey = (groupKey: string, fingerprint: string) => `${groupKey}|${fingerprint}`;
type Ev = { type: string; actor?: string; recordedAt?: number };
export function projectReplan(events: Iterable<Ev>): ReplanState {
  let thresholds = DEFAULT_REPLAN_THRESHOLDS;
  let thresholdsSet: ReplanState['thresholdsSet'];
  const byId = new Map<string, ProposalState>();
  const seen = new Set<string>();
  const list = [...events].filter((e) => (REPLAN_EVENT_TYPES as string[]).includes(e.type)).sort((a, b) => (a.recordedAt ?? 0) - (b.recordedAt ?? 0));
  for (const e of list) {
    const x = e as Ev & Record<string, unknown>;
    if (x.type === 'REPLAN_THRESHOLDS_SET') {
      const t = x.thresholds as ReplanThresholds;
      if (t && !thresholdErrors(t).length) {
        thresholds = { lateStops: t.lateStops, trucks: t.trucks, km: t.km, costInr: t.costInr };
        thresholdsSet = { by: e.actor ?? '', at: e.recordedAt ?? 0 };
      }
    } else if (x.type === 'REPLAN_RAISED') {
      const p = x.proposal as Proposal;
      if (!p?.id || byId.has(p.id) || seen.has(seenKey(p.groupKey, p.fingerprint))) continue;
      seen.add(seenKey(p.groupKey, p.fingerprint));
      byId.set(p.id, { ...p, raisedAt: e.recordedAt ?? 0, status: 'open' });
    } else {
      const p = byId.get(String(x.proposalId));
      if (!p || p.status !== 'open') continue;
      p.status = x.type === 'REPLAN_APPROVED' ? 'approved' : 'turned down';
      p.decidedBy = e.actor;
      p.decidedAt = e.recordedAt;
      if (typeof x.reason === 'string' && x.reason.trim()) p.reason = x.reason.trim().slice(0, 300);
    }
  }
  return { thresholds, thresholdsSet, proposals: [...byId.values()].sort((a, b) => b.raisedAt - a.raisedAt), seen };
}

/** The queues the Re-planning decided list can be filtered to (#1924): one decided
 *  status each, in the same status meanings each row already states. Filtering
 *  changes only what is shown. */
export type DecidedQueue = 'approved' | 'turned down' | 'all';
export function filterDecided<T extends Pick<ProposalState, 'status'>>(rows: readonly T[], queue: DecidedQueue): T[] {
  return queue === 'all' ? [...rows] : rows.filter((x) => x.status === queue);
}

// ---------- open plans and their fingerprints ----------
export interface PlanGroup {
  key: string;
  origin: string;
  clientId: string;
  departAt: number;
  serviceMin: number;
  /** when the earliest of its trips was approved */
  approvedAt: number;
  loads: { id: string; ref: string; truck: string; stops: { destination: string; orderIds: string[] }[] }[];
  /** the orders still to go: those on its loads not cancelled, then road orders added since */
  orders: TripOrder[];
  addedOrderIds: string[];
  cancelledOrderIds: string[];
  /** the trips as approved, then each added order on a truck of its own: the plan to beat */
  current: FixedTrip[];
  points: TripPoint[];
  settings: TripSettings;
  /** weather warnings on one of its places around the day */
  warnings: { id: string; text: string }[];
  fingerprint: string;
}
export interface GroupInputs {
  loads: Map<string, LoadState>;
  orders: Map<string, OrderState>;
  road: RoadTimeSettings;
  warnings: readonly WeatherWarning[];
  now: number;
  /** whether an order can go by road from its origin (a road-only lane in the lane book for its client) */
  roadOk: (o: OrderState) => boolean;
}
const dayOf = (t: number) => new Date(t + IST).toISOString().slice(0, 10);
const SIZES: TruckSize[] = ['light', 'medium', 'heavy'];
/** When an approved trip's trucks leave: as recorded with the trip, else the load's start. */
export const departOf = (l: LoadState) => l.trip?.departAt ?? l.startAt;
/** Whether a load is an open plan re-planning watches. */
export const watched = (l: LoadState, now: number) => l.status === 'Planning' && !!l.trip && l.legs.every((g) => g.tenders.length === 0) && departOf(l) > now;

const tripOrder = (o: OrderState): TripOrder => ({ id: o.id, ref: o.ref, destination: o.destination, weightKg: o.weightKg, volumeCbm: o.volumeCbm, readyAt: o.readyAt, requiredAt: o.requiredAt });

/** The open plans, each with the facts it is made from and their fingerprint. Pure and cheap: no planning here. */
export function planGroups(x: GroupInputs): PlanGroup[] {
  const by = new Map<string, LoadState[]>();
  for (const l of x.loads.values()) {
    if (!watched(l, x.now)) continue;
    const key = `${l.trip!.origin}|${l.clientId}|${dayOf(departOf(l))}`;
    by.set(key, [...(by.get(key) ?? []), l]);
  }
  const out: PlanGroup[] = [];
  for (const [key, ls0] of [...by.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const ls = [...ls0].sort((a, b) => departOf(a) - departOf(b) || a.id.localeCompare(b.id));
    const origin = ls[0].trip!.origin;
    const clientId = ls[0].clientId;
    const departAt = Math.min(...ls.map(departOf));
    const serviceMin = ls[0].trip!.serviceMin ?? DEFAULT_TRIP_SETTINGS.serviceMin;
    const approvedAt = Math.min(...ls.map((l) => l.trip!.at));
    const onLoads = new Set<string>();
    const orders: TripOrder[] = [];
    const cancelled: string[] = [];
    const loads = ls.map((l) => {
      for (const s of l.trip!.stops)
        for (const id of s.orderIds) {
          if (onLoads.has(id)) continue;
          onLoads.add(id);
          const o = x.orders.get(id);
          if (!o) continue;
          if (o.status === 'Cancelled') cancelled.push(id);
          else orders.push(tripOrder(o));
        }
      return { id: l.id, ref: l.ref, truck: l.trip!.truck, stops: l.trip!.stops.map((s) => ({ destination: s.destination, orderIds: [...s.orderIds] })) };
    });
    const dayEnd = Math.floor((departAt + IST) / D) * D - IST + D;
    const added = [...x.orders.values()]
      .filter((o) => o.status === 'Open' && !onLoads.has(o.id) && o.origin === origin && o.clientId === clientId && o.createdAt > approvedAt && o.readyAt < dayEnd && LOC[o.destination] && x.roadOk(o))
      .sort((a, b) => a.id.localeCompare(b.id));
    for (const o of added) orders.push(tripOrder(o));
    if (!orders.length) continue;
    const places = [...new Set([origin, ...orders.map((o) => o.destination)])].filter((id) => LOC[id]);
    const points = places.map((id) => ({ id, lat: LOC[id].lat, lon: LOC[id].lon }));
    // no-entry windows that cover one of its places, for any truck size
    const wins = new Map<string, unknown>();
    for (const p of points) for (const sz of SIZES) for (const w of windowsAt(x.road.windows, p, sz)) wins.set(w.id, w);
    // weather warnings on one of its places from the day before departure to three days after
    const slow: Record<string, number> = {};
    const warnings: PlanGroup['warnings'] = [];
    for (const w of [...x.warnings].sort((a, b) => a.id.localeCompare(b.id))) {
      if (w.to <= departAt - D || w.from >= departAt + 3 * D) continue;
      const cov = coveredPlaces(w);
      const hit = places.filter((p) => cov.has(p));
      if (!hit.length) continue;
      const share = WEATHER_ROAD_SHARE[w.kind]?.[w.level] ?? 0;
      for (const p of hit) slow[p] = Math.max(slow[p] ?? 0, share);
      warnings.push({ id: w.id, text: `${WEATHER_KIND_LABEL[w.kind]} warning (${w.level}) at ${hit.map((p) => LOC[p]?.name ?? p).join(', ')}: driving there assumed ${Math.round(share * 100)}% slower` });
    }
    const settings: TripSettings = { departAt, speedKmh: DEFAULT_TRIP_SETTINGS.speedKmh, serviceMin, timing: x.road.timing, timingAssumed: x.road.assumed, noEntry: x.road.windows, ...(Object.keys(slow).length ? { slow } : {}) };
    const current: FixedTrip[] = [...loads.map((l) => ({ truck: l.truck, stops: l.stops })), ...added.map((o) => ({ truck: '', stops: [{ destination: o.destination, orderIds: [o.id] }] }))];
    const facts = {
      loads: loads.map((l) => [l.id, l.truck, l.stops.map((s) => [s.destination, ...s.orderIds])]),
      orders: [...orders].sort((a, b) => a.id.localeCompare(b.id)).map((o) => [o.id, o.destination, o.readyAt, o.requiredAt, Math.round(o.weightKg * 1000), Math.round(o.volumeCbm * 1000)]),
      cancelled: [...cancelled].sort(),
      departAt,
      serviceMin,
      timing: x.road.timing,
      windows: [...wins.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, w]) => w),
      slow: Object.entries(slow).sort((a, b) => a[0].localeCompare(b[0])),
    };
    out.push({ key, origin, clientId, departAt, serviceMin, approvedAt, loads, orders, addedOrderIds: added.map((o) => o.id), cancelledOrderIds: cancelled, current, points, settings, warnings, fingerprint: hash(JSON.stringify(facts)) });
  }
  return out;
}
/** Groups whose facts have not been checked yet (the no-repeat rule): none raised or turned down for this fingerprint. */
export const toCheck = (groups: PlanGroup[], st: ReplanState, checked: Set<string> = new Set()) => groups.filter((g) => !st.seen.has(seenKey(g.key, g.fingerprint)) && !checked.has(seenKey(g.key, g.fingerprint)));
export { seenKey as replanKey };
