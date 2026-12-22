// Continuous re-planning (#696): the fingerprint of an open trip changes only with the facts its plan is made from; a
// slipped pickup on an approved trip raises a proposal that re-orders the stops with fewer late stops; proposals clear
// the admin's thresholds or are not raised; a proposal is raised once per set of facts and, turned down, not again until
// they change; approving records the new trip on the load, after which the plan holds.
import { ok, done } from './_ok';
import { projectOrders, type OrderState } from '../../src/kernel/orders';
import { evalTrips, planTrips } from '../../src/kernel/trips';
import { DEFAULT_ROAD_TIMING, type NoEntry, type RoadTimeSettings } from '../../src/kernel/roadtime';
import type { WeatherWarning } from '../../src/kernel/weather';
import { approvalSteps, buildProposal, DEFAULT_REPLAN_THRESHOLDS, judge, planGroups, projectReplan, thresholdErrors, toCheck, tripApproved, truckSet, type PlanGroup, type ReplanThresholds } from '../../src/kernel/replan';
import { ADMIN_ONLY, ADMIN_ONLY_AWAITING_DB } from '../../src/kernel/roles';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import { roadReplan } from '../../src/kernel/lessons/opscases';

const H = 36e5;
const D = 24 * H;
const now = Date.UTC(2026, 11, 20, 4, 30); // 10:00 in India
const depart = Date.UTC(2026, 11, 21, 0, 30); // 06:00 in India tomorrow
let k = 1;
const E = (x: Record<string, unknown>, agg = 'x') => ({ id: `e${k}`, aggregateId: agg, shipmentId: agg, occurredAt: now - 3 * H + k, recordedAt: now - 3 * H + k++, source: 'manual', actor: 'u', ...x }) as any;
const order = (id: string, destination: string, readyH: number, dueH: number, kg = 800, clientId = 'KES') =>
  E({ type: 'ORDER_CREATED', order: { id, ref: `PO-${id}`, clientId, origin: 'BHW', destination, readyAt: depart + readyH * H, requiredAt: depart + dueH * H, incoterm: 'DAP', lines: [], weightKg: kg, volumeCbm: kg / 220 } });
const road: RoadTimeSettings = { timing: DEFAULT_ROAD_TIMING, assumed: true, windows: [] };
const roadOk = () => true;
const groupsOf = (events: any[], r = road, warnings: WeatherWarning[] = [], at = now) => {
  const st = projectOrders(events, new Map(), at);
  return { st, groups: planGroups({ loads: st.loads, orders: st.orders, road: r, warnings, now: at, roadOk }) };
};
/** What the background check computes, on the main thread with straight-line km (the worker adds road km). */
const check = (g: PlanGroup, orders: Map<string, OrderState>, th: ReplanThresholds = DEFAULT_REPLAN_THRESHOLDS) =>
  buildProposal(g, { current: evalTrips(g.origin, g.current, g.orders, g.points, g.settings), proposed: planTrips(g.origin, g.orders, g.points, g.settings) }, th, orders);

// ---------- an approved two-stop trip: Nhava Sheva first, then Pune, as the planner chose it ----------
const base = [
  order('A', 'INNSA', 0, 17 * 24), // Nhava Sheva: needed within the week
  order('B', 'PNQ', 0, 9), // Pune: needed by 15:00
  order('X', 'GGN', 0, 72, 900, 'NWA'), // another client's order: not part of the plan
];
{
  const st = projectOrders(base, new Map(), now);
  const os = ['A', 'B'].map((id) => st.orders.get(id)!);
  const pts = ['BHW', 'INNSA', 'PNQ'].map((id) => ({ id, lat: ({ BHW: 19.3, INNSA: 18.95, PNQ: 18.62 } as any)[id], lon: ({ BHW: 73.06, INNSA: 72.95, PNQ: 73.8 } as any)[id] }));
  const p = planTrips('BHW', os.map((o) => ({ id: o.id, ref: o.ref, destination: o.destination, weightKg: o.weightKg, volumeCbm: o.volumeCbm, readyAt: o.readyAt, requiredAt: o.requiredAt })), pts, { departAt: depart, speedKmh: 40, serviceMin: 45, timing: DEFAULT_ROAD_TIMING, timingAssumed: true });
  ok('the planner puts both stops on one truck, Nhava Sheva first, none late', p.trips.length === 1 && p.trips[0].stops.map((s) => s.destination).join() === 'INNSA,PNQ' && p.lateStops === 0, JSON.stringify(p.trips.map((t) => t.stops.map((s) => [s.destination, new Date(s.arriveAt).toISOString()]))));
}
const planned = E({ type: 'LOAD_PLANNED', load: { id: 'L1', ref: 'LD-1', clientId: 'KES', orderIds: ['A', 'B'], laneId: 'DOM_FTL_N', equipment: { mode: 'road', type: 'Tata 407 (2.5 t)', count: 1, utilVol: 0.5, utilWt: 0.6, label: '1 × Tata 407 (2.5 t)' }, startAt: depart, simulated: true, autopilot: false } }, 'L1');
const approved = E({ type: 'TRIP_APPROVED', loadId: 'L1', origin: 'BHW', stops: [{ destination: 'INNSA', orderIds: ['A'] }, { destination: 'PNQ', orderIds: ['B'] }], truck: 'Tata 407 (2.5 t)', km: 180, departAt: depart, serviceMin: 45 }, 'L1');
const day = [...base, planned, approved];
const g0 = groupsOf(day);
ok('the approved trip is one open plan for its site, client and day', g0.groups.length === 1 && g0.groups[0].key === 'BHW|KES|2026-12-21' && g0.groups[0].loads[0].id === 'L1');
ok('the approved trip keeps its departure and minutes a stop', g0.st.loads.get('L1')!.trip?.departAt === depart && g0.st.loads.get('L1')!.trip?.serviceMin === 45);
ok('on the facts it was planned from, no change is proposed', check(g0.groups[0], g0.st.orders) === null);
const fp0 = g0.groups[0].fingerprint;

// ---------- the fingerprint changes only on relevant facts ----------
const fpOf = (events: any[], r = road, w: WeatherWarning[] = []) => groupsOf(events, r, w).groups[0]?.fingerprint;
const win = (id: string, lat: number, lon: number): NoEntry => ({ id, city: id, lat, lon, km: 20, days: [1, 2, 3, 4, 5, 6, 7], from: '07:00', to: '23:00', vehicles: ['medium', 'heavy'], source: 'test', checkedAt: now });
const warn = (id: string, places: string[]): WeatherWarning => ({ id, region: id, places, kind: 'rain', level: 'orange', from: depart - 6 * H, to: depart + 2 * D, source: 'test', issuedAt: now });
ok('the same facts give the same fingerprint', fpOf(day) === fp0);
ok("another client's new order does not change it", fpOf([...day, order('Y', 'PNQ', 0, 9, 500, 'NWA')]) === fp0);
ok('a no-entry window in another city does not change it', fpOf(day, { ...road, windows: [win('Bengaluru', 12.97, 77.59)] }) === fp0);
ok('a no-entry window over Pune changes it', fpOf(day, { ...road, windows: [win('Pune', 18.62, 73.8)] }) !== fp0);
ok('a weather warning elsewhere does not change it', fpOf(day, road, [warn('south', ['BLR'])]) === fp0);
ok('a weather warning on one of its places changes it', fpOf(day, road, [warn('pune', ['PNQ'])]) !== fp0);
ok('new road speeds change it', fpOf(day, { ...road, timing: { ...DEFAULT_ROAD_TIMING, driveH: 3 } }) !== fp0);
ok("a moved pickup on one of its orders changes it", fpOf([...day, E({ type: 'ORDER_PICKUP_MOVED', orderId: 'A', readyAt: depart + 2 * H, was: depart })]) !== fp0);
ok("a moved pickup on another client's order does not", fpOf([...day, E({ type: 'ORDER_PICKUP_MOVED', orderId: 'X', readyAt: depart + 2 * H, was: depart })]) === fp0);
ok('a cancelled order on the trip changes it', fpOf([...day, E({ type: 'ORDER_CANCELLED', orderId: 'B' })]) !== fp0);
ok('a trip out to tender is not watched', groupsOf([...day, E({ type: 'TENDER_SENT', tender: { id: 'T1', loadId: 'L1', legSeq: 1, partyId: 'P', rank: 1, rate: 1, ccy: 'INR', rateInr: 1, expiresAt: now + D } })]).groups.length === 0);
ok('a trip whose departure has passed is not watched', groupsOf(day, road, [], depart + H).groups.length === 0);

// ---------- a slipped pickup raises a proposal that re-orders the stops ----------
const slipped = [...day, E({ type: 'ORDER_PICKUP_MOVED', orderId: 'A', readyAt: depart + 2 * H, was: depart, reason: 'goods not packed' })];
const g1 = groupsOf(slipped);
ok('the moved pickup is on the order', g1.st.orders.get('A')!.readyAt === depart + 2 * H && g1.st.orders.get('A')!.pickupMoved?.was === depart);
const p1 = check(g1.groups[0], g1.st.orders)!;
ok('a proposal is raised', !!p1, 'no proposal');
ok('as approved, Pune is now late', p1.current.lateStops === 1, JSON.stringify(p1.current));
ok('the proposal re-orders the stops: Pune first, nothing late', p1.proposed.trips.length === 1 && p1.proposed.trips[0].stops.map((s) => s.destination).join() === 'PNQ,INNSA' && p1.proposed.lateStops === 0, JSON.stringify(p1.proposed.trips.map((t) => t.stops.map((s) => s.destination))));
ok('it says why: the pickup moved and a stop would be late', p1.why.some((w) => /pickup of order PO-A moved/.test(w)) && p1.why.some((w) => /1 stop would now arrive after/.test(w)), p1.why.join(' | '));
ok('the gain is fewer late stops', /1 fewer late stop/.test(p1.gain), p1.gain);
ok('the costs are said to be estimates and internal', p1.notes.some((n) => /estimates/.test(n) && /Internal/.test(n)));
ok('a higher late-stop threshold holds it back (the cost rises)', check(g1.groups[0], g1.st.orders, { ...DEFAULT_REPLAN_THRESHOLDS, lateStops: 2 }) === null);

// ---------- thresholds ----------
const c = { trucks: 2, km: 300, costInr: 20000, lateStops: 1 };
const th = DEFAULT_REPLAN_THRESHOLDS;
ok('more late stops is never proposed', !judge(c, { ...c, lateStops: 2, costInr: 1000 }, th).propose);
ok('fewer late stops by the threshold is proposed even at a higher cost', judge(c, { ...c, lateStops: 0, costInr: 30000 }, th).propose);
ok('a truck fewer is proposed', judge(c, { ...c, trucks: 1 }, th).propose);
ok('a small km gain is not', !judge(c, { ...c, km: 290 }, th).propose);
ok('a km gain at the threshold is', judge(c, { ...c, km: 275 }, th).propose);
ok('a small saving is not', !judge(c, { ...c, costInr: 19000 }, th).propose);
ok('a saving at the threshold is', judge(c, { ...c, costInr: 18000 }, th).propose);
ok('fewer km at a higher cost is not', !judge(c, { ...c, km: 100, costInr: 20500 }, th).propose);
ok('no gain is never proposed', !judge(c, c, th).propose);
ok('thresholds must be whole numbers of at least 1', thresholdErrors({ lateStops: 0, trucks: 1, km: 1.5, costInr: 1 }).length === 2 && thresholdErrors(th).length === 0);
ok('the thresholds are admin only, enforced by the database too (#703)', ADMIN_ONLY.has('REPLAN_THRESHOLDS_SET') && !ADMIN_ONLY_AWAITING_DB.has('REPLAN_THRESHOLDS_SET'));
ok('every re-planning event has its security-pack family', ['REPLAN_THRESHOLDS_SET', 'REPLAN_RAISED', 'REPLAN_APPROVED', 'REPLAN_TURNED_DOWN', 'ORDER_PICKUP_MOVED'].every((t) => !!(EVENT_FAMILY as Record<string, string>)[t]));

// ---------- the no-repeat rule ----------
const R = (x: Record<string, unknown>, at: number, actor = 'system') => ({ id: `r${k++}`, aggregateId: '_replan', shipmentId: '_replan', occurredAt: at, recordedAt: at, source: 'manual', actor, ...x }) as any;
const raised = R({ type: 'REPLAN_RAISED', proposal: p1 }, now);
let rs = projectReplan([raised, R({ type: 'REPLAN_RAISED', proposal: p1 }, now + 1)]);
ok('a proposal raised twice is one proposal', rs.proposals.length === 1 && rs.proposals[0].status === 'open');
ok('a raised fingerprint is not checked again', toCheck(g1.groups, rs).length === 0);
rs = projectReplan([raised, R({ type: 'REPLAN_TURNED_DOWN', proposalId: p1.id, groupKey: p1.groupKey, fingerprint: p1.fingerprint, reason: 'driver prefers the port first' }, now + 2, 'u')]);
ok('turned down is recorded with its reason', rs.proposals[0].status === 'turned down' && rs.proposals[0].reason === 'driver prefers the port first' && rs.proposals[0].decidedBy === 'u');
ok('turned down, it is not raised again on the same facts', toCheck(g1.groups, rs).length === 0);
const later = groupsOf([...slipped, E({ type: 'ORDER_PICKUP_MOVED', orderId: 'A', readyAt: depart + 3 * H, was: depart + 2 * H })]);
ok('when the facts change again it is checked again', toCheck(later.groups, rs).length === 1);
const p1again = check(later.groups[0], later.st.orders)!;
ok('… and a new proposal has a new id', !!p1again && p1again.id !== p1.id);
rs = projectReplan([raised, R({ type: 'REPLAN_TURNED_DOWN', proposalId: p1.id, groupKey: p1.groupKey, fingerprint: p1.fingerprint }, now + 2, 'u'), R({ type: 'REPLAN_APPROVED', proposalId: p1.id, groupKey: p1.groupKey, fingerprint: p1.fingerprint, loadIds: [] }, now + 3, 'v')]);
ok('a decided proposal cannot be decided again', rs.proposals[0].status === 'turned down');
const ths = projectReplan([R({ type: 'REPLAN_THRESHOLDS_SET', thresholds: { lateStops: 2, trucks: 1, km: 50, costInr: 5000 } }, now, 'admin'), R({ type: 'REPLAN_THRESHOLDS_SET', thresholds: { lateStops: 0, trucks: 1, km: 50, costInr: 5000 } }, now + 1, 'admin')]);
ok('the latest valid thresholds hold', ths.thresholds.lateStops === 2 && ths.thresholds.km === 50 && ths.thresholdsSet?.by === 'admin');

// ---------- approving records the new trip on the load ----------
const steps = approvalSteps(p1, g1.st.loads, g1.st.orders, now);
ok('approving re-orders the same load, no new load and none cancelled', !steps.error && steps.steps.length === 1 && steps.steps[0].kind === 'reorder' && (steps.steps[0] as any).loadId === 'L1' && !(steps.steps[0] as any).truckChanged, JSON.stringify(steps));
const tripEv = E({ ...tripApproved(p1, 'L1', p1.proposed.trips[0]) }, 'L1');
const after = [...slipped, tripEv];
const g2 = groupsOf(after);
ok('the load now carries the new stop order', g2.st.loads.get('L1')!.trip?.stops.map((s) => s.destination).join() === 'PNQ,INNSA' && g2.st.loads.get('L1')!.trip?.departAt === depart);
ok('the facts are new after approval', g2.groups[0].fingerprint !== p1.fingerprint);
ok('… and on them the plan holds: nothing more is proposed', check(g2.groups[0], g2.st.orders) === null);
ok('a load tendered since cannot be changed by the proposal', !!approvalSteps(p1, groupsOf([...slipped, E({ type: 'TENDER_SENT', tender: { id: 'T1', loadId: 'L1', legSeq: 1, partyId: 'P', rank: 1, rate: 1, ccy: 'INR', rateInr: 1, expiresAt: now + D } })]).st.loads, g1.st.orders, now).error);

// ---------- a cancelled order: a smaller truck carries the rest ----------
const big = [order('C', 'GGN', 0, 96, 1500), order('E', 'GGN', 0, 96, 1400)];
const bigLoad = E({ type: 'LOAD_PLANNED', load: { id: 'L2', ref: 'LD-2', clientId: 'KES', orderIds: ['C', 'E'], laneId: 'DOM_FTL_N', equipment: { mode: 'road', type: '20 ft SXL (7 t)', count: 1, utilVol: 0.4, utilWt: 0.4, label: '1 × 20 ft SXL (7 t)' }, startAt: depart, simulated: true, autopilot: false } }, 'L2');
const bigTrip = E({ type: 'TRIP_APPROVED', loadId: 'L2', origin: 'BHW', stops: [{ destination: 'GGN', orderIds: ['C', 'E'] }], truck: '20 ft SXL (7 t)', km: 1700, departAt: depart, serviceMin: 45 }, 'L2');
const cancelled = groupsOf([...big, bigLoad, bigTrip, E({ type: 'ORDER_CANCELLED', orderId: 'E' })]);
const p2 = check(cancelled.groups[0], cancelled.st.orders)!;
ok('a cancelled order raises a proposal for a smaller truck', !!p2 && p2.proposed.trips[0].truck === 'Tata 407 (2.5 t)' && p2.proposed.costInr < p2.current.costInr && p2.cancelledOrderIds.join() === 'E', JSON.stringify(p2?.proposed));
const s2 = approvalSteps(p2, cancelled.st.loads, cancelled.st.orders, now);
ok('approving it keeps the load and changes its truck', s2.steps.length === 1 && s2.steps[0].kind === 'reorder' && (s2.steps[0] as any).truckChanged);
const eq = truckSet('L2', p2.proposed.trips[0], '1 × 20 ft SXL (7 t)');
const done2 = projectOrders([...big, bigLoad, bigTrip, E({ type: 'ORDER_CANCELLED', orderId: 'E' }), E({ ...eq }, 'L2'), E({ ...tripApproved(p2, 'L2', p2.proposed.trips[0]) }, 'L2')], new Map(), now);
ok('the load records the smaller truck and the trip without the cancelled order', done2.loads.get('L2')!.equipment.type === 'Tata 407 (2.5 t)' && done2.loads.get('L2')!.trip?.stops[0].orderIds.join() === 'C');

// ---------- an order added for the same site, client and day ----------
const addedAt = E({ type: 'ORDER_CREATED', order: { id: 'F', ref: 'PO-F', clientId: 'KES', origin: 'BHW', destination: 'GGN', readyAt: depart, requiredAt: depart + 96 * H, incoterm: 'DAP', lines: [], weightKg: 600, volumeCbm: 2.5 } });
const added = groupsOf([...big, bigLoad, bigTrip, addedAt]);
ok('a new order for the same site, client and day joins the plan', added.groups[0].addedOrderIds.join() === 'F');
const p3 = check(added.groups[0], added.st.orders)!;
ok('it is proposed on the approved truck rather than a truck of its own', !!p3 && p3.proposed.trucks === 1 && p3.current.trucks === 2 && /1 truck fewer/.test(p3.gain), JSON.stringify(p3 && [p3.current, p3.gain]));
const s3 = approvalSteps(p3, added.st.loads, added.st.orders, now);
ok('approving it makes a new load and cancels the old one', s3.steps.map((s) => s.kind).sort().join() === 'cancel,new');
const before = groupsOf([...base.slice(0, 2), addedAt]).groups;
ok('an open order alone is not a plan to watch', before.length === 0);

// ---------- the Academy's practice case ----------
const lc = roadReplan({ learner: 'me', lessonId: 'rd-replan', attempt: 1, now });
const lg = groupsOf(lc.events as any[]);
const lp = lg.groups[0] && check(lg.groups[0], lg.st.orders);
ok('the practice case is an open trip with a cancelled order', lg.groups.length === 1 && lg.groups[0].cancelledOrderIds.length === 1 && lg.groups[0].loads[0].id === lc.facts.loadId);
ok('… and raises a proposal for a smaller truck', !!lp && lp.proposed.trips[0].truck === 'Tata 407 (2.5 t)' && lp.why.some((w) => /was cancelled/.test(w)), JSON.stringify(lp?.why));
ok('the practice case is dated before the lesson starts', lc.events.every((e) => e.recordedAt < now));

done();
