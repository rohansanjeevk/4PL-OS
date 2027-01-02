// Continuous re-planning (#696): when the facts behind an approved truck trip change, run the same trip planner again
// and propose a better plan, for a person to approve. Nothing changes until a person approves.
//
//   open plans    approved trips (kernel/trips.ts, TRIP_APPROVED) whose load is still being planned, with no tender
//                 out and a departure still to come, grouped by site, client and day of departure (India time).
//                 A load with tenders out is left alone: changing it means talking to the carrier
//   fingerprint   a hash of the facts each group's plan is made from and nothing else: its loads' trucks and stops,
//                 their orders (destination, ready and needed times, weight, volume, cancelled or not), road orders
//                 for the same site, client and day added since the trip was approved, the departure time and minutes
//                 a stop, the road speeds and rests, the no-entry windows that cover one of its places, and weather
//                 warnings on one of its places around the day. Another client's order, a window in another city or a
//                 warning elsewhere does not change it
//   the check     for a fingerprint not seen before, the planner runs in a background worker (runTask
//                 'replanTrips') on the facts as they stand: the approved trips as they are (`evalTrips`, new orders
//                 one truck each), beside the planner's best plan for the same orders (`planTrips`)
//   thresholds    a change is proposed only when the gain is real: fewer late stops by at least the admin-set number,
//                 or (with no more late stops and no higher cost) fewer trucks, km or rupees by at least theirs
//                 (REPLAN_THRESHOLDS_SET, admin only; defaults below are assumptions)
//   no repeat     a proposal is raised once per group and fingerprint (REPLAN_RAISED). Turned down
//                 (REPLAN_TURNED_DOWN), it is not raised again until the facts change, which makes a new fingerprint
//   approval      REPLAN_APPROVED, after the new trips are recorded through the existing commands: TRIP_APPROVED (and
//                 the truck as LOAD_EQUIPMENT_SET) on a load that keeps the same orders; a new load for a new set of
//                 orders; loads left with no trip cancelled. Loads in planning have no tender out, so approving
//                 contacts no carrier and spends nothing: tendering stays a person's step in Loads & tenders
import { hash } from './ids';
import { LOC } from './ref';
import type { FamilyId } from './eventfamily';
import type { LoadState, OrderState } from './orders';
import { DEFAULT_TRIP_SETTINGS, TRIP_TRUCKS } from './triptrucks';
import type { FixedPlan, FixedTrip, Trip, TripOrder, TripPlan, TripPoint, TripSettings } from './trips';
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
const seenKey = (groupKey: string, fingerprint: string) => `${groupKey}|${fingerprint}`;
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

// ---------- judging a plan against the thresholds ----------
export interface Judgement {
  propose: boolean;
  /** current less proposed: positive is better */
  gains: PlanTotals;
  reason: string;
}
const n = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString('en-IN')} ${v === 1 ? one : many}`;
/** Whether a re-plan is worth a person's time: fewer late stops first, then trucks, km or cost, each above its threshold. */
export function judge(cur: PlanTotals, prop: PlanTotals, th: ReplanThresholds): Judgement {
  const gains = { lateStops: cur.lateStops - prop.lateStops, trucks: cur.trucks - prop.trucks, km: cur.km - prop.km, costInr: cur.costInr - prop.costInr };
  if (gains.lateStops < 0) return { propose: false, gains, reason: 'the new plan has more late stops' };
  if (gains.lateStops >= th.lateStops) return { propose: true, gains, reason: `${n(gains.lateStops, 'fewer late stop', 'fewer late stops')}` };
  if (gains.costInr < 0) return { propose: false, gains, reason: 'the new plan costs more without enough fewer late stops' };
  const why: string[] = [];
  if (gains.trucks >= th.trucks) why.push(n(gains.trucks, 'truck') + ' fewer');
  if (gains.km >= th.km) why.push(`${gains.km.toLocaleString('en-IN')} km less`);
  if (gains.costInr >= th.costInr) why.push(`₹${gains.costInr.toLocaleString('en-IN')} less`);
  return why.length ? { propose: true, gains, reason: why.join(', ') } : { propose: false, gains, reason: 'the gain is below the thresholds' };
}

const compact = (t: Trip, loadId?: string): ProposedTrip => ({
  truck: t.truck.type,
  km: t.km,
  costInr: t.costInr,
  lateStops: t.lateStops,
  leaveAt: t.leaveAt,
  fillKg: Math.round(t.fillKg * 1000) / 1000,
  fillCbm: Math.round(t.fillCbm * 1000) / 1000,
  stops: t.stops.map((s) => ({ destination: s.destination, orderIds: s.orderIds, arriveAt: s.arriveAt, dueAt: s.dueAt, late: s.late })),
  ...(loadId ? { loadId } : {}),
});
const totals = (trips: { km: number; costInr: number; lateStops: number }[]): PlanTotals => ({ trucks: trips.length, km: trips.reduce((a, t) => a + t.km, 0), costInr: trips.reduce((a, t) => a + t.costInr, 0), lateStops: trips.reduce((a, t) => a + t.lateStops, 0) });
const sameTrips = (a: ProposedTrip[], b: ProposedTrip[]) => {
  const k = (t: ProposedTrip) => `${t.truck}>${t.stops.map((s) => `${s.destination}:${[...s.orderIds].sort().join(',')}`).join('>')}`;
  const x = a.map(k).sort();
  const y = b.map(k).sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
};
const IST_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const when = (t: number) => IST_FMT.format(new Date(t));

/** The proposal from a check's result, or null when it does not pass the thresholds. */
export function buildProposal(g: PlanGroup, r: { current: FixedPlan; proposed: TripPlan }, th: ReplanThresholds, orders: Map<string, OrderState>): Proposal | null {
  if (r.proposed.unplaced.length) return null;
  // the current trips come back in the group's order: loads first, then the added orders
  const curTrips = r.current.trips.map((t) => {
    const ids = new Set(t.stops.flatMap((s) => s.orderIds));
    const l = g.loads.find((x) => x.stops.some((s) => s.orderIds.some((id) => ids.has(id))));
    return compact(t, l?.id);
  });
  const propTrips = r.proposed.trips.map((t) => compact(t));
  if (sameTrips(curTrips, propTrips)) return null;
  const cur = totals(curTrips);
  const prop = totals(propTrips);
  const j = judge(cur, prop, th);
  if (!j.propose) return null;
  const ref = (id: string) => orders.get(id)?.ref ?? id;
  const why: string[] = [];
  for (const id of g.cancelledOrderIds) why.push(`Order ${ref(id)} was cancelled`);
  for (const id of g.addedOrderIds) why.push(`Order ${ref(id)} was added for the same site, client and day`);
  for (const o of g.orders) {
    const m = orders.get(o.id)?.pickupMoved;
    if (m && m.at > g.approvedAt) why.push(`The pickup of order ${ref(o.id)} moved from ${when(m.was)} to ${when(o.readyAt)}`);
  }
  for (const w of g.warnings) why.push(w.text);
  if (cur.lateStops) why.push(`As approved, ${n(cur.lateStops, 'stop')} would now arrive after the goods are needed`);
  if (!why.length) why.push('The planner finds a better plan on the facts as they stand now (road times, no-entry hours or the trucks)');
  const notes = [
    'Costs are estimates at the sample truck rates per km to the last stop; the empty run home is not priced. Internal: never shown to a client.',
    r.proposed.timingNote ?? `Times assume ${r.proposed.settings.speedKmh} km/h`,
    r.proposed.distances.note,
  ];
  if (g.warnings.length) notes.push('The slower driving under a weather warning is an assumption by kind and level (the delay assumed from a weather warning), not measured.');
  const id = `rp-${hash(seenKey(g.key, g.fingerprint))}`;
  return {
    id,
    groupKey: g.key,
    fingerprint: g.fingerprint,
    origin: g.origin,
    clientId: g.clientId,
    departAt: g.departAt,
    serviceMin: g.serviceMin,
    loadIds: g.loads.map((l) => l.id),
    addedOrderIds: g.addedOrderIds,
    cancelledOrderIds: g.cancelledOrderIds,
    current: { ...cur, trips: curTrips },
    proposed: { ...prop, trips: propTrips },
    why,
    gain: j.reason,
    notes,
  };
}

/** Runs the check for one group in a background worker (#311) and returns the proposal, if any. */
export async function checkGroup(g: PlanGroup, th: ReplanThresholds, orders: Map<string, OrderState>): Promise<Proposal | null> {
  const { runTask } = await import('./workers');
  const r = await runTask('replanTrips', g.origin, g.orders, g.points, g.settings, g.current);
  return buildProposal(g, r, th, orders);
}

// ---------- approving ----------
export type ApprovalStep =
  | { kind: 'reorder'; loadId: string; trip: ProposedTrip; truckChanged: boolean }
  | { kind: 'new'; trip: ProposedTrip }
  | { kind: 'cancel'; loadId: string };
/** What approving a proposal records, or why it cannot be approved now. A proposed trip carrying the same orders as one
 *  of the loads (cancelled orders aside) becomes that load's trip; any other is a new load; a load left over is cancelled. */
export function approvalSteps(p: Proposal, loads: Map<string, LoadState>, orders: Map<string, OrderState>, now: number): { steps: ApprovalStep[]; error?: string } {
  const ls = p.loadIds.map((id) => loads.get(id));
  const gi = ls.findIndex((l) => !l || !watched(l, now));
  if (gi >= 0) return { steps: [], error: `${ls[gi]?.ref ?? 'A load'} is no longer an open trip (tendered, booked, cancelled or past its departure), so this proposal cannot be approved` };
  const live = (l: LoadState) => new Set(l.orderIds.filter((id) => orders.get(id) && orders.get(id)!.status !== 'Cancelled'));
  const used = new Set<string>();
  const steps: ApprovalStep[] = [];
  for (const t of p.proposed.trips) {
    const ids = t.stops.flatMap((s) => s.orderIds);
    const l = (ls as LoadState[]).find((x) => !used.has(x.id) && live(x).size === ids.length && ids.every((id) => live(x).has(id)));
    if (l) {
      used.add(l.id);
      steps.push({ kind: 'reorder', loadId: l.id, trip: t, truckChanged: l.trip?.truck !== t.truck });
    } else steps.push({ kind: 'new', trip: t });
  }
  for (const l of ls as LoadState[]) if (!used.has(l.id)) steps.push({ kind: 'cancel', loadId: l.id });
  return { steps };
}
/** The TRIP_APPROVED payload for a trip of an approved proposal. */
export const tripApproved = (p: Proposal, loadId: string, t: ProposedTrip) => ({
  type: 'TRIP_APPROVED' as const,
  loadId,
  origin: p.origin,
  stops: t.stops.map((s) => ({ destination: s.destination, orderIds: s.orderIds })),
  truck: t.truck,
  km: t.km,
  departAt: p.departAt,
  serviceMin: p.serviceMin,
});
/** The LOAD_EQUIPMENT_SET payload when a proposal changes a load's truck. */
export const truckSet = (loadId: string, t: ProposedTrip, was: string) => ({
  type: 'LOAD_EQUIPMENT_SET' as const,
  loadId,
  equipment: { mode: 'road' as const, type: t.truck, count: 1, utilVol: t.fillCbm, utilWt: t.fillKg, label: `1 × ${t.truck}` },
  was,
});
/** Whether a truck type is one the trip planner knows. */
export const knownTruck = (type: string) => TRIP_TRUCKS.some((t) => t.type === type);
