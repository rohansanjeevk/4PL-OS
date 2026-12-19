// Stock transfers weighed by cost (#421): for an item at risk, a transfer from each site with spare stock, an
// expedited replenishment and doing nothing are costed against what running short costs; a move is suggested only
// when it beats doing nothing, every option shows its cost and range, and what each rests on is said.
import { ok, done } from './_ok';
import { projectInventory, suggest } from '../../src/kernel/inventory';
import { weighTransfers, lostSales, routeCosts, projectTransferSetup, costsFor, planErrors, costErrors, DEFAULT_COSTS, DEFAULT_PLAN, type RouteCost, type WeighContext } from '../../src/kernel/transfercost';
import { roleFor } from '../../src/kernel/roles';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';

const D = 864e5;
const now = Date.UTC(2026, 11, 17, 12);
let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: '_inv', shipmentId: '_inv', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as any;
const count = (site: string, sku: string, qty: number, daysAgo: number) => E({ type: 'STOCK_COUNTED', at: now - daysAgo * D, counts: [{ site, sku, qty }] });
const move = (site: string, sku: string, qty: number, daysAgo: number) => E({ type: 'STOCK_MOVED', kind: 'dispatch', moves: [{ site, sku, qty, at: now - daysAgo * D }] });
const stock = (site: string, sku: string, qty: number, perWeek: number[]) => [count(site, sku, 99999, 30), ...perWeek.map((q, i) => move(site, sku, q, i * 7 + 3)), count(site, sku, qty, 1)];

// Gurugram runs short of L (60 units at 10 a day); Bhiwandi holds 2,000 at 5 a day and can spare 1,850
const base = [...stock('GGN', 'L', 60, [56, 84, 70, 70]), ...stock('BHW', 'L', 2000, [35, 35, 35, 35])];
const inv = projectInventory(base, [], now);
const route = (costInr: number, transit = 2): RouteCost => ({ from: 'BHW', to: 'GGN', shipments: 8, priced: 8, transitD: [transit - 0.5, transit, transit + 1], costInr: [costInr * 0.8, costInr, costInr * 1.3], unitsPerShipment: 400 });
const ctx = (over: Partial<WeighContext> = {}, events: any[] = []): WeighContext => ({
  setup: projectTransferSetup(events),
  routes: new Map([['BHW>GGN', route(10000)]]),
  clientOf: () => 'KES',
  unitValueInr: () => null,
  dutyRate: () => 'no duty rate',
  ...over,
});
const planFor = (plans: ReturnType<typeof weighTransfers>, site: string, sku: string) => plans.find((x) => x.p.site === site && x.p.sku === sku)!;

// ---- running short, with lost sales ----
ok('with nothing coming, units short are what is used after the shelf empties', JSON.stringify(lostSales(50, 10, [], now, 14)) === JSON.stringify({ units: 90, days: 9 }));
ok('an arrival before it empties means nothing short', lostSales(50, 10, [{ at: now + 3 * D, qty: 100 }], now, 14).units === 0);
const late = lostSales(20, 10, [{ at: now + 5 * D, qty: 1000 }], now, 14);
ok('a sale that finds the shelf empty is lost, not carried over to the next arrival', late.units === 30 && late.days === 3);
ok('an arrival after the window does not help', lostSales(0, 10, [{ at: now + 20 * D, qty: 1000 }], now, 14).units === 140);

// ---- the comparison ----
let plans = weighTransfers(inv, now, ctx());
let g = planFor(plans, 'GGN', 'L');
ok('an item at risk gets a plan; a well-stocked one does not', !!g && !plans.some((x) => x.p.site === 'BHW'));
ok('the plan compares doing nothing, an expedited replenishment and a transfer from each site with spare stock', g.options.map((o) => o.kind).join(',') === 'nothing,expedite,transfer' && g.options[2].from === 'BHW');
ok('every costed option shows its expected cost with a range', g.options.every((o) => o.totalInr != null && o.totalInr.lo <= o.totalInr.mean + 1e-6 && o.totalInr.mean <= o.totalInr.hi + 1e-6));
ok('the quantity is enough to last the 14-day window at the fastest recent week (12 a day)', g.need === 12 * 14 - 60 && g.options[1].qty === 108 && g.options[2].qty === 108);
const nothing = g.options[0];
ok('doing nothing costs the expected units short times the margin lost a unit', Math.abs(nothing.totalInr!.mean - nothing.shortUnits.mean * DEFAULT_COSTS.lostMarginPerUnitInr) < 1e-6 && nothing.chanceShort === 1);
ok('use varies by week here, so running short has a range', nothing.shortUnits.lo < nothing.shortUnits.hi);
ok('each option says what it rests on, and that unentered costs are assumed', g.options.every((o) => o.restsOn.length > 0) && nothing.restsOn.some((r) => /assumed, nothing entered/.test(r)));
const tr = g.options[2];
ok('a transfer costs the trucks the quantity needs at the measured cost of a shipment, with its 10th to 90th percentile', tr.trucks === 1 && tr.transportInr!.mean === 10000 && tr.transportInr!.lo === 8000 && tr.transportInr!.hi === 13000 && tr.shipmentCostInr === 10000);
ok('a cheap transfer that lands in two days is suggested', g.best === tr && g.action?.kind === 'transfer' && g.action.from === 'BHW' && g.action.to === 'GGN' && g.action.qty === 108);
ok('the suggestion says its expected cost, its range and that it is an estimate', /Cheapest expected option: ₹[\d,]+ \(₹[\d,]+ to ₹[\d,]+\) against ₹[\d,]+ for doing nothing/.test(g.action!.why) && /an estimate on/.test(g.action!.why));

// the case the issue names: an expensive transfer loses to a cheap replenishment
const cheapExpedite = [E({ type: 'STOCK_COST_SET', clientId: 'KES', expediteCostPerUnitInr: 10, expediteLeadLoD: 1, expediteLeadHiD: 2 })];
plans = weighTransfers(inv, now, ctx({ routes: new Map([['BHW>GGN', route(500000)]]) }, cheapExpedite));
g = planFor(plans, 'GGN', 'L');
ok('an expensive transfer loses to a cheap replenishment', g.best.kind === 'expedite' && g.action?.kind === 'replenish' && g.action.qty === 108 && g.options[2].totalInr!.mean > g.options[1].totalInr!.mean && /^Expedited replenishment/.test(g.action.why));
ok('the replenishment rests on the entered cost, not the default', g.options[1].restsOn[0].includes('entered for the client') && g.costs.from.expediteCostPerUnitInr === 'client');

// a move is suggested only when it beats doing nothing
const free = [E({ type: 'STOCK_COST_SET', clientId: 'KES', sku: 'L', lostMarginPerUnitInr: 5 })];
plans = weighTransfers(inv, now, ctx({}, free));
g = planFor(plans, 'GGN', 'L');
ok('when running short costs little, doing nothing is cheapest and nothing is suggested', g.best.kind === 'nothing' && g.action === null && g.options[2].totalInr!.mean > g.options[0].totalInr!.mean);
ok('the comparison is still shown for each option', g.options.length === 3 && g.options.every((o) => o.totalInr != null));

// a transfer with no measured route is not costed and never suggested
plans = weighTransfers(inv, now, ctx({ routes: new Map(), laneLabel: () => 'DOM_FTL_N' }));
g = planFor(plans, 'GGN', 'L');
ok('with no deliveries between the sites a transfer is not costed and never suggested', g.options[2].totalInr === null && /no deliveries from BHW to GGN/.test(g.options[2].notCosted!) && /DOM_FTL_N/.test(g.options[2].notCosted!) && g.action?.kind !== 'transfer');
plans = weighTransfers(inv, now, ctx({ routes: new Map([['BHW>GGN', { ...route(100), priced: 2 }]]) }));
ok('nor with fewer than 3 priced deliveries', /only 2 priced deliveries/.test(planFor(plans, 'GGN', 'L').options[2].notCosted!));

// ---- cross-border ----
const xinv = projectInventory([...stock('GGN', 'L', 60, [56, 84, 70, 70]), ...stock('DUS', 'L', 2000, [35, 35, 35, 35])], [], now);
const xroutes = new Map([['DUS>GGN', { ...route(20000, 6), from: 'DUS' }]]);
ok('a site in another country is not a source unless an admin allows cross-border transfers', !planFor(weighTransfers(xinv, now, ctx({ routes: xroutes })), 'GGN', 'L').options.some((o) => o.kind === 'transfer'));
const on = [E({ type: 'STOCK_PLAN_SET', crossBorder: true })];
let x = planFor(weighTransfers(xinv, now, ctx({ routes: xroutes }, on)), 'GGN', 'L').options.find((o) => o.kind === 'transfer')!;
ok('allowed, a cross-border transfer with no HS code or value is not costed', x.totalInr === null && /cross-border/.test(x.notCosted!));
const withHs = [...on, E({ type: 'STOCK_COST_SET', clientId: 'KES', sku: 'L', hs: '84713010' })];
x = planFor(weighTransfers(xinv, now, ctx({ routes: xroutes, unitValueInr: () => 1000, dutyRate: (hs, into) => (into === 'IN' && hs.startsWith('84') ? { bcd: 0.1, sws: 0.1, igst: 0.18 } : 'none') }, withHs)), 'GGN', 'L').options.find((o) => o.kind === 'transfer')!;
const duty = 108 * 1000 * (0.1 + 0.01) + 108 * 1000 * 1.11 * 0.18;
ok('with an HS code, a value and a duty rate, the duty from landed cost is added to its cost', Math.abs(x.dutyInr! - duty) < 1e-6 && Math.abs(x.transportInr!.mean - (20000 + duty)) < 1e-6 && x.restsOn.some((r) => /duty of/.test(r)));
x = planFor(weighTransfers(xinv, now, ctx({ routes: xroutes, unitValueInr: () => 1000, dutyRate: () => 'no duty table is connected for live shipments' }, withHs)), 'GGN', 'L').options.find((o) => o.kind === 'transfer')!;
ok('where the duty table has no rate (or none is connected), it is not costed', x.totalInr === null && /no duty table is connected/.test(x.notCosted!));

// ---- what is already moving ----
const approved = [...base, E({ type: 'STOCK_ACTION_APPROVED', action: { id: 'a1', kind: 'replenish', sku: 'L', to: 'GGN', qty: 400, why: '' } })];
ok('an item with enough already on order gets no plan', !weighTransfers(projectInventory(approved, [], now), now, ctx()).some((p) => p.p.site === 'GGN'));

// ---- settings and assumptions ----
let setup = projectTransferSetup([]);
ok('weighing by cost is the default, with the 14 and 30 days kept as settings and cross-border off', setup.plan.method === 'cost' && setup.plan.minCoverD === 14 && setup.plan.targetCoverD === 30 && !setup.plan.crossBorder && DEFAULT_PLAN.method === 'cost');
setup = projectTransferSetup([E({ type: 'STOCK_PLAN_SET', method: 'rule', targetCoverD: 20 }), E({ type: 'STOCK_PLAN_SET', minCoverD: 40 })]);
ok('a setting that does not fit is ignored; a later one replaces an earlier one field by field', setup.plan.method === 'rule' && setup.plan.targetCoverD === 20 && setup.plan.minCoverD === 14 && setup.planBy?.by === 'u');
ok('the settings are checked', planErrors({ minCoverD: 0 }).length === 1 && planErrors({ minCoverD: 20, targetCoverD: 10 }).length === 1 && planErrors({ minCoverD: 14, targetCoverD: 30 }).length === 0);
ok('so are the cost assumptions', costErrors({ lostMarginPerUnitInr: -1 }).length === 1 && costErrors({ expediteLeadLoD: 5, expediteLeadHiD: 2 }).length === 1 && costErrors({ hs: '12' }).length === 1 && costErrors({ lostMarginPerUnitInr: 10, hs: '8471' }).length === 0);
const cs = projectTransferSetup([E({ type: 'STOCK_COST_SET', clientId: 'KES', lostMarginPerUnitInr: 900 }), E({ type: 'STOCK_COST_SET', clientId: 'KES', sku: 'L', penaltyPerDayInr: 5000 }), E({ type: 'STOCK_COST_SET', clientId: 'KES', sku: 'L', lostMarginPerUnitInr: -4 })]).costs;
const got = costsFor(cs, 'KES', 'L');
ok("the item's own figure over its client's over the default, each saying where it came from", got.a.lostMarginPerUnitInr === 900 && got.from.lostMarginPerUnitInr === 'client' && got.a.penaltyPerDayInr === 5000 && got.from.penaltyPerDayInr === 'item' && got.from.expediteCostPerUnitInr === 'default');
const cleared = projectTransferSetup([E({ type: 'STOCK_COST_SET', clientId: 'KES', lostMarginPerUnitInr: 900 }), E({ type: 'STOCK_COST_SET', clientId: 'KES', lostMarginPerUnitInr: null })]).costs;
ok('a figure set to nothing returns to the default', costsFor(cleared, 'KES', 'L').from.lostMarginPerUnitInr === 'default');
ok('a penalty a day adds to the cost of running short', (() => {
  const p = planFor(weighTransfers(inv, now, ctx({}, [E({ type: 'STOCK_COST_SET', clientId: 'KES', penaltyPerDayInr: 1000 })])), 'GGN', 'L').options[0];
  return Math.abs(p.totalInr!.mean - (p.shortUnits.mean * DEFAULT_COSTS.lostMarginPerUnitInr + p.shortDays.mean * 1000)) < 1e-6;
})());
ok('an admin sets how stock moves are weighed; a contributor enters the costs', roleFor('STOCK_PLAN_SET') === 'admin' && roleFor('STOCK_COST_SET') === 'contributor');
const rule20 = suggest(inv, now, { minCoverD: 14, targetCoverD: 20 }).find((a) => a.sku === 'L')!;
ok('the fixed rule takes the cover settings too', rule20.qty === 200 - 60 && suggest(inv, now).find((a) => a.sku === 'L')!.qty === 240);

// ---- routes, measured ----
const H = 36e5;
const ship = (id: string, origin: string, destination: string, days: number, units: number, deliveredDaysAgo = 10): any => {
  const end = now - deliveredDaysAgo * D;
  return { id, plan: { origin, destination, lines: [{ sku: 'L', qty: units }] }, actualDelivery: end, legs: [{ seq: 1, mode: 'road', milestones: [{ plannedAt: end - days * D, act: end - days * D }, { plannedAt: end, act: end }] }], modes: ['road'] };
};
const ships = [ship('a', 'BHW', 'GGN', 2, 400), ship('b', 'BHW', 'GGN', 3, 300), ship('c', 'BHW', 'GGN', 4, 500), ship('d', 'BHW', 'GGN', 2, 400, 400), ship('e', 'CHN', 'BLR', 1, 100)];
const r = routeCosts(ships, now - 180 * D, now, (s) => (s.id === 'c' ? null : 30000));
const bg = r.get('BHW>GGN')!;
ok('a route is measured from deliveries between the two sites in the window', bg.shipments === 3 && bg.transitD[1] === 3 && Math.abs(bg.transitD[0] - 2.2) < 1e-9 && bg.unitsPerShipment === 400);
ok('only shipments with every leg priced count toward its cost', bg.priced === 2 && bg.costInr![1] === 30000 && r.get('CHN>BLR')!.priced === 1);
const wh = ship('w', 'BHW', 'GGN', 2, 400);
wh.legs = [{ seq: 0, mode: 'warehouse', milestones: [{ plannedAt: wh.actualDelivery - 6 * D, act: wh.actualDelivery - 6 * D }, { plannedAt: wh.actualDelivery - 2 * D, act: wh.actualDelivery - 2 * D }] }, ...wh.legs];
ok('a warehouse stay before the first leg that moves is not counted as transit', routeCosts([wh], now - 180 * D, now, () => 1).get('BHW>GGN')!.transitD[1] === 2);
ok('hours become days', Math.abs(routeCosts([ship('f', 'BHW', 'GGN', 0.5, 10)], now - 180 * D, now, () => 1).get('BHW>GGN')!.transitD[1] - 12 * H / D) < 1e-9);
ok('the figure is defined once, in metrics', /weighed by cost/i.test(OTHER_DEFINITIONS.transferCost.name) && /never added in/.test(OTHER_DEFINITIONS.transferCost.definition));
done();
