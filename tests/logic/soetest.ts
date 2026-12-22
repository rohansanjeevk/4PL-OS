// S&OE weekly bridge (#719): plan against actual by client, lane and site, gaps past threshold,
// short-term actions with owners, the decisions log, and the carry into the next IBP cycle.
// Sandbox done-when: a practice week shows plan against actual, three actions with owners, and
// the items carried into the monthly cycle.
import { ok, done } from './_ok';
import {
  actionErrors, actionsFor, actualsFromShipments, bridge, carryIntoIbp, decisionErrors,
  isWeek, planLineErrors, practiceWeek, projectSoe, soeCard, suggestedAction, weekKey,
} from '../../src/kernel/soe';
import { TRACKS } from '../../src/kernel/lessons/index';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 10); // Tuesday 22 Dec 2026
let seq = 0;
const ev = (body: object, at = now, actor = 'alice'): KernelEvent =>
  ({ id: `e${seq++}`, aggregateId: '_soe', shipmentId: '_soe', occurredAt: at, recordedAt: at, source: 'manual', actor, ...body } as KernelEvent);

// validation
ok('a week is its Monday', isWeek('2026-12-14') && !isWeek('2026-12-15') && !isWeek('2026-13-01') && weekKey(now) === '2026-12-21');
ok('a plan line needs client, lane, site and sane figures',
  planLineErrors({ clientId: 'KES' }).length >= 4 &&
  planLineErrors({ clientId: 'KES', lane: 'DEL→BOM', site: 'DEL', volume: 10, servicePct: 101, costInr: 1 }).length === 1);
ok('every action needs an owner', actionErrors({ id: 'a', week: '2026-12-14', kind: 'spot', title: 'T', dueAt: now }).some((e) => e.includes('owner')));
ok('a decision carry cycle is a month', decisionErrors({ id: 'd', week: '2026-12-14', title: 'T', detail: 'x', owner: 'o', carryToCycle: 'Jan' }).length === 1);

// the sandbox done-when
const p = practiceWeek(now);
const state = projectSoe([
  ev({ type: 'SOE_WEEK_PLAN_SET', week: p.week, cycle: p.cycle, lines: p.lines, thresholds: p.thresholds, simulated: true }),
  ev({ type: 'SOE_ACTUALS_SET', week: p.week, rows: p.rows, via: 'practice actuals (simulated)', simulated: true }),
  ...p.actions.map((action) => ev({ type: 'SOE_ACTION_SET', action })),
  ...p.decisions.map((decision) => ev({ type: 'SOE_DECISION_SET', decision })),
  ev({ type: 'SOE_REVIEW_HELD', review: p.review }),
]);
const b = bridge(state, p.week)!;
ok('the practice week is the last complete week and is marked simulated', p.week === '2026-12-14' && b.simulated && b.actualsVia.includes('practice'));
ok('plan against actual by client, lane and site',
  b.cells.client.length === 3 && b.cells.lane.length === 4 && b.cells.site.length === 3 &&
  b.totals.planVolume === 115 && b.totals.actualVolume === 118);
const kes = b.cells.client.find((c) => c.key === 'KES')!;
ok('KES volume and cost are over plan past threshold', kes.gaps.includes('volume') && kes.gaps.includes('cost'), JSON.stringify(kes));
const aur = b.cells.client.find((c) => c.key === 'AUR')!;
ok('AUR service is under its target past threshold', aur.gaps.includes('service') && Math.round(aur.actualServicePct!) === 86);
const nwaLane = b.cells.lane.find((c) => c.key === 'BLR→MAA')!;
ok('NWA lane volume is under plan past threshold, cost under plan is not a gap',
  nwaLane.gaps.includes('volume') && !nwaLane.gaps.includes('cost'));
ok('the on-plan lane has no gaps', b.cells.lane.find((c) => c.key === 'DEL→BLR')!.gaps.length === 0);
const acts = actionsFor(state, p.week);
ok('three actions with owners', acts.length === 3 && acts.every((a) => a.owner.length > 0) &&
  new Set(acts.map((a) => a.kind)).size === 3);
ok('the review is recorded', state.reviews.get(p.week)?.chair === 'Planning');
const next = p.decisions[0].carryToCycle!;
const carry = carryIntoIbp(state, next, [b]);
ok('decisions carry into the next IBP cycle', carry.decisions.length === 2 && carry.decisions.every((d) => d.carryToCycle === next));
ok('gaps an action answers are not carried as open; unanswered ones are',
  !carry.openGaps.some((g) => g.id === 'lane:DEL→BOM:volume') && carry.openGaps.length > 0,
  carry.openGaps.map((g) => g.id).join(','));

// recorded actuals replace the shipments, never add to them
const shipmentRows = [{ clientId: 'KES', lane: 'DEL→BOM', site: 'DEL', volume: 999, onTime: 999, costInr: 1 }];
ok('recorded actuals replace shipment actuals for the week', bridge(state, p.week, shipmentRows)!.totals.actualVolume === 118);

// actuals from shipments: delivered in the week only, unpriced said not zeroed
const ship = (id: string, delivered: number, clientId = 'KES'): ShipmentState =>
  ({
    id, actualDelivery: delivered, plannedEta: delivered,
    plan: { ref: id, clientId, origin: 'DEL', destination: 'BOM', incoterm: '', refs: {}, legs: [], weightKg: 10, pieces: 1 },
    legs: [], status: 'Delivered', currentLeg: 0, predictedEta: delivered, driftH: 0, lastEventAt: delivered,
    modes: ['road'], events: [], disruptions: [], podUploaded: true, createdAt: delivered - D,
  } as ShipmentState);
const from = Date.parse(`${p.week}T00:00:00Z`);
const rows = actualsFromShipments(
  [ship('s1', from + D), ship('s2', from + 2 * D), ship('s3', from - D), ship('s4', from + 3 * D, 'AUR')],
  p.week, (s) => (s.id === 's2' ? null : 1000), (s) => s.id !== 's4',
);
ok('shipment actuals count the week delivered, with unpriced kept apart',
  rows.length === 2 && rows.find((r) => r.clientId === 'KES')!.volume === 2 && rows.find((r) => r.clientId === 'KES')!.costInr === 1000 && rows.find((r) => r.clientId === 'KES')!.unpriced === 1 && rows.find((r) => r.clientId === 'AUR')!.onTime === 0);

// small cells are shown, not judged; thresholds are the week's own
const small = projectSoe([
  ev({ type: 'SOE_WEEK_PLAN_SET', week: p.week, cycle: p.cycle, thresholds: { volumePct: 50, servicePts: 20, costPct: 50 },
    lines: [
      { clientId: 'KES', lane: 'DEL→BOM', site: 'DEL', volume: 3, servicePct: 95, costInr: 100 },
      { clientId: 'AUR', lane: 'HYD→BOM', site: 'HYD', volume: 40, servicePct: 98, costInr: 1000 },
    ] }),
  ev({ type: 'SOE_ACTUALS_SET', week: p.week, via: 'test', rows: [
    { clientId: 'KES', lane: 'DEL→BOM', site: 'DEL', volume: 9, onTime: 0, costInr: 900 },
    { clientId: 'AUR', lane: 'HYD→BOM', site: 'HYD', volume: 52, onTime: 39, costInr: 1200 },
  ] }),
]);
const sb = bridge(small, p.week)!;
ok('a cell planned under five shipments is never a gap', sb.cells.client.find((c) => c.key === 'KES')!.gaps.length === 0);
ok('the week’s own thresholds decide: 30% over volume is inside a 50% threshold',
  !sb.cells.client.find((c) => c.key === 'AUR')!.gaps.includes('volume'));

// suggestions by rule, and bad events are refused by the projection
ok('a service gap suggests an expedite, a cost gap spot capacity',
  suggestedAction({ id: 'client:AUR:service', dimension: 'client', key: 'AUR', measure: 'service', text: '', over: 1 }, p.week).kind === 'expedite' &&
  suggestedAction({ id: 'lane:X:cost', dimension: 'lane', key: 'X', measure: 'cost', text: '', over: 1 }, p.week).kind === 'spot');
const bad = projectSoe([
  ev({ type: 'SOE_WEEK_PLAN_SET', week: '2026-12-15', cycle: '2026-12', lines: p.lines, thresholds: p.thresholds }),
  ev({ type: 'SOE_ACTION_SET', action: { id: 'x', week: p.week, kind: 'spot', title: 'T', owner: '', dueAt: now, status: 'open' } }),
]);
ok('a non-Monday plan and an ownerless action are refused', bad.plans.size === 0 && bad.actions.size === 0);

// process card and lessons ship with the module
const card = soeCard('health', true);
ok('the processes hub card names its route, tab and track',
  card.issue === 719 && card.route === 'analytics' && card.click?.[0] === 'S&OE weekly' && card.academyTrack === 'analytics-planning');
const track = TRACKS.find((t) => t.id === 'analytics-planning')!;
ok('two Academy lessons ship with the module',
  ['an-soe-bridge', 'an-soe-actions'].every((id) => track.lessons.some((l) => l.id === id)));

done();
