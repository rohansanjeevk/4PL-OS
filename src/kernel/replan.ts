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
import type { LoadState, OrderState } from './orders';
import { TRIP_TRUCKS } from './triptrucks';
import type { FixedPlan, Trip, TripPlan } from './trips';
import { seenKey, watched, type PlanGroup, type PlanTotals, type Proposal, type ProposedTrip, type ReplanThresholds } from './replanseam';

export {
  DEFAULT_REPLAN_THRESHOLDS, departOf, filterDecided, planGroups, projectReplan, REPLAN_EVENT_FAMILY,
  REPLAN_EVENT_TYPES, replanKey, thresholdErrors, toCheck, watched,
  type DecidedQueue, type GroupInputs, type PlanGroup, type PlanTotals, type Proposal, type ProposalState,
  type ProposalStatus, type ProposedTrip, type ReplanEvent, type ReplanState, type ReplanThresholds,
} from './replanseam';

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
