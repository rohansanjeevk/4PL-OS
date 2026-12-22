// Demand planning (#712): each method on worked examples, the choice by holdout, ranges, overrides and the
// consensus projection, and weighted MAPE, bias and forecast value added.
import { ok, done } from './_ok';
import { croston, ets, fit, fitEts, forecastAll, forecastSeries, predict, recentAverage, seasonalNaive, pastErrors } from '../../src/kernel/demandfc';
import {
  accuracyBy, accuracyPairs, addPeriods, buildHistory, clientForecastLines, decideProposal, finaliseEvents, importEvents, orderRows, overrideErrors, pendingProposals, periodOf, planFor, planLines, proposalErrors,
  practiceMonth, practiceSales, projectDemand, readDate, readSales, runEvents, siteIndex, type SalesRow,
} from '../../src/kernel/demand';
import { demandAccuracy, OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import type { KernelEvent } from '../../src/kernel/types';

const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
const same = (a: number[] | null, b: number[], tol = 1e-6) => !!a && a.length === b.length && a.every((v, i) => near(v, b[i], tol));

// ---------- the methods, by hand ----------
ok('recent average: mean of the last span, flat', same(recentAverage([1, 2, 3, 10, 20, 30], 3, 2), [20, 20]));
ok('seasonal naive: repeats the last season', same(seasonalNaive([1, 2, 3, 4, 5, 6], 3, 4), [4, 5, 6, 4]));
ok('seasonal naive: needs a full season', seasonalNaive([1, 2], 3, 2) === null);
// demand of 4 every third period: size 4, gap 3, so 4/3 a period, times (1 − 0.1/2)
ok('Croston: size over gap with the SBA correction', same(croston([0, 0, 4, 0, 0, 4, 0, 0, 4], 0.1, 2), [0.95 * 4 / 3, 0.95 * 4 / 3]));
ok('Croston: under 2 demands gives nothing', croston([0, 0, 5, 0], 0.1, 2) === null);
const line = Array.from({ length: 10 }, (_, t) => 10 + 2 * t);
ok('Holt: a straight line goes on straight', same(ets(line, { alpha: 0.5, beta: 0.1, gamma: 0, phi: 1, seasonal: false }, 52, 3), [30, 32, 34]));
ok('Holt damped: the trend fades by φ each period', same(ets(line, { alpha: 1, beta: 1, gamma: 0, phi: 0.5, seasonal: false }, 52, 2), [28 + 0.5 * 2, 28 + 0.75 * 2]));
const S = [10, -5, -10, 5];
const hw = Array.from({ length: 12 }, (_, t) => 100 + t + S[t % 4]);
ok('Holt-Winters: trend and season are carried exactly', same(ets(hw, { alpha: 0.3, beta: 0.1, gamma: 0.2, phi: 1, seasonal: true }, 4, 4), [112 + 10, 113 - 5, 114 - 10, 115 + 5]));
const p = fitEts(hw, 4);
ok('fitting finds the seasonal form when there is enough history', !!p?.seasonal);
ok('fitted weights forecast the clean series exactly', !!p && same(ets(hw, p, 4, 2), [122, 108], 1e-6));

// ---------- choosing by holdout ----------
const flat = Array.from({ length: 30 }, () => 50);
const fFlat = forecastSeries(flat, 'month')!;
ok('a flat series: every method ties and the simplest wins', fFlat.method === 'average' && fFlat.scores[0].mae === 0, fFlat.method);
const seasonal = Array.from({ length: 36 }, (_, t) => 200 + 80 * Math.sin((2 * Math.PI * t) / 12));
const fS = forecastSeries(seasonal, 'month')!;
ok('a seasonal series picks a seasonal method', fS.method === 'seasonal-naive' || fS.method === 'ets', fS.method);
ok('the chosen method has the smallest holdout error', fS.scores[0].method === fS.method && fS.scores.every((s) => s.mae >= fS.scores[0].mae));
ok('every candidate is scored on the same holdout', fS.holdout === 6 && fS.scores.length >= 3, String(fS.scores.length));
ok('seasonal forecast follows the season', near(fS.ahead[0].mid, seasonal[24], 1), `${fS.ahead[0].mid} vs ${seasonal[24]}`);
const trend = Array.from({ length: 40 }, (_, t) => 100 + 5 * t);
const fT = forecastSeries(trend, 'week')!;
ok('a trending series picks exponential smoothing', fT.method === 'ets' && fT.ahead[0].mid > 290, `${fT.method} ${fT.ahead[0].mid}`);
const inter = Array.from({ length: 52 }, (_, t) => (t % 4 === 0 ? 12 : 0));
const fI = forecastSeries(inter, 'week')!;
ok('an intermittent series has Croston among the candidates', fI.scores.some((s) => s.method === 'croston'));
ok('Croston is not offered for steady demand', fit('croston', trend, 'week') === null);
const short = forecastSeries([5, 6, 7, 8, 9, 10, 11, 12, 13, 14], 'week')!;
ok('a short series is not compared and uses the recent average', short.holdout === 0 && short.method === 'average' && short.scores.length === 0);
ok('under 8 periods: no forecast', forecastSeries([1, 2, 3], 'week') === null);
ok('forecastAll keeps the keys and marks the short ones', JSON.stringify(forecastAll([{ key: 'a', y: flat }, { key: 'b', y: [1] }], 'month').map((x) => [x.key, !!x.fc])) === '[["a",true],["b",false]]');

// ---------- ranges ----------
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noisy = Array.from({ length: 80 }, () => 100 + (rnd() + rnd() + rnd() - 1.5) * 20);
const fN = forecastSeries(noisy, 'week')!;
ok('ranges hold the middle and never go below zero', fN.ahead.every((a) => a.lo <= a.mid && a.mid <= a.hi && a.lo >= 0));
const w = fN.ahead[0].hi - fN.ahead[0].lo;
ok('the 80% range on noise of sd 10 is about 26 wide', w > 15 && w < 40, w.toFixed(1));
ok('the range rests on the method\'s own past errors', fN.errorsAt1 > 50 && pastErrors(fit('average', noisy, 'week')!, noisy, 2)[0].length === noisy.length - 3);
const zeroish = forecastSeries(inter, 'week')!;
ok('an intermittent range is floored at zero', zeroish.ahead.every((a) => a.lo >= 0));
ok('predict refits nothing: a prefix gives the method from that point', same(predict({ method: 'seasonal-naive', m: 3 }, [1, 2, 3, 4], 1), [2]));

// ---------- reading a sheet ----------
ok('dates: ISO, day first, month and Excel serial', readDate('2026-03-09') === '2026-03-09' && readDate('09/03/2026') === '2026-03-09' && readDate('2026-03') === '2026-03-01' && readDate('46090') === '2026-03-09' && readDate('31-02-2026') === null);
const read = readSales(
  [
    { row: 2, r: { Item: 'A1', Cust: 'Shop', WH: 'BHW', Day: '2026-03-02', Units: '1,200' } },
    { row: 3, r: { Item: '', Cust: 'Shop', WH: 'BHW', Day: '2026-03-02', Units: '5' } },
    { row: 4, r: { Item: 'A1', Cust: 'Shop', WH: 'BHW', Day: 'soon', Units: '-1' } },
  ],
  { sku: 'Item', customer: 'Cust', site: 'WH', date: 'Day', qty: 'Units' },
);
ok('rows are checked one by one, separators allowed', read.rows.length === 1 && read.rows[0].qty === 1200 && read.errors.map((e) => e.row).join() === '3,4');

// ---------- events and the consensus projection ----------
let n = 0;
const ev = (e: Record<string, unknown>, actor = 'ana'): KernelEvent => ({ id: `e${++n}`, aggregateId: '_demand', shipmentId: '_demand', occurredAt: 1e12 + n, recordedAt: 1e12 + n, source: 'manual', actor, ...e }) as unknown as KernelEvent;
const NOW = Date.parse('2026-12-15T10:00:00Z');
const rows: SalesRow[] = [];
for (let i = 0; i < 24; i++) {
  const m = addPeriods('2024-11', 'month', i);
  rows.push({ sku: 'A1', customer: 'Shop', site: 'BHW', date: `${m}-05`, qty: 100 + (i % 12 < 6 ? 20 : -20) });
  rows.push({ sku: 'B2', customer: 'Web', site: 'GGN', date: `${m}-10`, qty: 50 + i });
}
const imp = importEvents(rows, 'test.xlsx', false);
ok('an import is batched into events of up to 500 rows', imp.length === 1 && imp[0].event.rows.length === 48);
const events: KernelEvent[] = imp.map((x) => ev(x.event));
events.push(ev({ type: 'DEMAND_HISTORY_IMPORTED', batchId: 'fix', rows: [{ sku: 'A1', customer: 'Shop', site: 'BHW', date: '2026-10-05', qty: 999 }], via: 'fix.xlsx' }));
let st = projectDemand(events);
let h = buildHistory(st, 'month', NOW);
ok('a later row for the same series and date replaces the earlier', h.actual.get('A1|Shop|BHW|2026-10') === 999);
ok('as-of is the period after the last row', h.asOf === '2026-11' && h.cycle === '2026-11', String(h.asOf));
ok('series run from first sale to the as-of with zeros filled', h.series.length === 2 && h.series[0].y.length === 24);
const res = forecastAll(h.series.map((s) => ({ key: s.key, y: s.y })), 'month');
const run = runEvents(h, res, false, 1);
events.push(...run.map((x) => ev(x.event)));
st = projectDemand(events);
let plan = planFor(st, 'month')!;
ok('the draft plan has every series for the horizon', plan.status === 'draft' && plan.lines.length === 24 && plan.lines[0].period === '2026-11');
ok('a draft line starts as the statistical figure', plan.lines.every((l) => l.final === l.stat && !l.override));
ok('an override needs a reason and a team', overrideErrors({ qty: 10, reason: '', team: 'sales' }).length === 1 && overrideErrors({ qty: 10, reason: 'promo', team: 'finance' }).length === 1 && overrideErrors({ qty: 10, reason: 'promo', team: 'sales' }).length === 0);
const target = plan.lines.find((l) => l.key === 'A1|Shop|BHW' && l.period === '2026-11')!;
events.push(ev({ type: 'DEMAND_OVERRIDE_SET', cycle: '2026-11', grain: 'month', key: target.key, period: '2026-11', qty: target.stat + 50, reason: 'promotion', team: 'sales' }, 'raj'));
events.push(ev({ type: 'DEMAND_OVERRIDE_SET', cycle: '2026-11', grain: 'month', key: target.key, period: '2026-12', qty: 5, reason: 'promotion', team: 'sales' }, 'raj'));
events.push(ev({ type: 'DEMAND_OVERRIDE_SET', cycle: '2026-11', grain: 'month', key: target.key, period: '2026-12', qty: null, reason: 'withdrawn', team: 'sales' }, 'raj'));
events.push(ev({ type: 'DEMAND_OVERRIDE_SET', cycle: '2026-11', grain: 'month', key: target.key, period: '2027-01', qty: 5, reason: '', team: 'sales' }, 'raj'));
st = projectDemand(events);
plan = planFor(st, 'month')!;
const o = plan.lines.find((l) => l.key === target.key && l.period === '2026-11')!;
ok('an override changes the consensus with its reason and who', o.final === target.stat + 50 && o.override?.by === 'raj' && o.override.reason === 'promotion');
ok('the range moves with the override', near(o.finalLo, Math.max(0, o.lo + 50)) && near(o.finalHi, o.hi + 50));
ok('a removed override and one without a reason leave the statistical figure', plan.lines.filter((l) => l.override).length === 1);
const fin = finaliseEvents(plan)!;
events.push(...fin.map((x) => ev(x.event, 'lead')));
events.push(ev({ type: 'DEMAND_OVERRIDE_SET', cycle: '2026-11', grain: 'month', key: 'B2|Web|GGN', period: '2026-11', qty: 1, reason: 'late', team: 'sales' }, 'raj'));
st = projectDemand(events);
plan = planFor(st, 'month')!;
ok('a finalised plan records statistical, override and final', plan.status === 'final' && plan.finalisedBy === 'lead' && plan.lines.find((l) => l.override)?.final === target.stat + 50);
ok('an override after the final changes nothing', plan.lines.find((l) => l.key === 'B2|Web|GGN' && l.period === '2026-11')!.final !== 1);
ok('finalising twice is refused', finaliseEvents(plan) === null);
ok('planLines is the plan\'s lines', planLines(st, 'month').length === 24 && planLines(st, 'week').length === 0);

// ---------- accuracy after the month closes ----------
events.push(ev({ type: 'DEMAND_HISTORY_IMPORTED', batchId: 'nov', rows: [{ sku: 'A1', customer: 'Shop', site: 'BHW', date: '2026-11-05', qty: Math.round(target.stat + 40) }, { sku: 'B2', customer: 'Web', site: 'GGN', date: '2026-11-10', qty: 80 }], via: 'nov.xlsx' }));
st = projectDemand(events);
h = buildHistory(st, 'month', NOW);
const pairs = accuracyPairs(st, h);
ok('closed periods are measured against the final plan', h.asOf === '2026-12' && pairs.length === 2 && pairs.every((x) => x.period === '2026-11'));
const a1 = pairs.find((x) => x.sku === 'A1')!;
ok('the overridden pair carries its planner', a1.planner === 'raj' && a1.final === target.stat + 50);
const byPlanner = accuracyBy(pairs, 'planner');
ok('by planner, only what they overrode counts', byPlanner.length === 1 && byPlanner[0].group === 'raj' && byPlanner[0].acc.n === 1);
ok('the override that came closer adds value', (byPlanner[0].acc.fva.value ?? 0) > 0);
ok('by SKU, every SKU', accuracyBy(pairs, 'sku').length === 2);

// ---------- the definitions, by hand ----------
const acc = demandAccuracy([
  { key: 'x', sku: 'x', period: 'p1', actual: 100, stat: 80, final: 100 },
  { key: 'x', sku: 'x', period: 'p2', actual: 100, stat: 120, final: 110 },
]);
ok('weighted MAPE: sum of |actual − final| over sum sold', near(acc.wmape.value!, 0.05) && near(acc.statWmape.value!, 0.2));
ok('bias: sum of (final − actual) over sum sold', near(acc.bias.value!, 0.05));
ok('FVA: statistical less final', near(acc.fva.value!, 0.15));
ok('each figure carries its range', acc.wmape.lo != null && acc.wmape.lo <= acc.wmape.value! && acc.wmape.hi! >= acc.wmape.value!);
ok('nothing sold: no figure', demandAccuracy([{ key: 'x', sku: 'x', period: 'p', actual: 0, stat: 1, final: 1 }]).wmape.value === null);
ok('every figure is defined in the catalogue', ['demandForecast', 'demandConsensus', 'demandWmape', 'demandBias', 'demandFva'].every((k) => !!OTHER_DEFINITIONS[k]));

// ---------- order lines, practice and feeds ----------
const ord = orderRows([{ status: 'Open', clientId: 'KES', origin: 'BHW', requiredAt: Date.parse('2026-11-02'), lines: [{ sku: 'K1', qty: 5 }] }, { status: 'Cancelled', clientId: 'KES', origin: 'BHW', requiredAt: Date.parse('2026-11-02'), lines: [{ sku: 'K1', qty: 5 }] }], NOW);
ok('order lines count unless cancelled', ord.length === 1 && ord[0].customer === 'KES' && ord[0].site === 'BHW');
const withOrders = buildHistory(projectDemand([]), 'week', NOW, [{ status: 'Open', clientId: 'KES', origin: 'BHW', requiredAt: Date.parse('2026-11-02'), lines: [{ sku: 'K1', qty: 5 }] }]);
ok('with no imported history, order lines make the series', withOrders.series.length === 1 && withOrders.series[0].source === 'orders');
ok('practice history is refused outside the sandbox', !practiceSales({ canSimulate: false, now: NOW }).ok && !practiceMonth({ canSimulate: false, now: NOW, st }).ok);
const ps = practiceSales({ canSimulate: true, now: NOW });
ok('practice history: two years of weekly rows ending before last month', ps.ok && ps.rows.length > 1000 && ps.rows.every((r) => r.date < '2026-11-01'));
if (ps.ok) {
  const pev = importEvents(ps.rows, 'practice', true).map((x) => ev(x.event));
  let pst = projectDemand(pev);
  ok('practice rows are marked simulated', pst.simulated);
  const ph = buildHistory(pst, 'month', NOW);
  const pres = forecastAll(ph.series.map((s) => ({ key: s.key, y: s.y })), 'month');
  ok('a forecast with a range for every practice series', pres.every((r) => r.fc && r.fc.ahead.every((a) => a.hi >= a.lo)), String(pres.filter((r) => !r.fc).length));
  const methods = new Set(pres.map((r) => r.fc!.method));
  ok('practice series use more than one method', methods.size >= 2, [...methods].join());
  const wh = buildHistory(pst, 'week', NOW);
  const wres = forecastAll(wh.series.map((s) => ({ key: s.key, y: s.y })), 'week');
  pev.push(...runEvents(wh, wres, true, 5).map((x) => ev(x.event)));
  pst = projectDemand(pev);
  const ix = siteIndex(pst, 'BHW', Date.parse(`${wh.asOf}T00:00:00Z`), NOW);
  ok('the consensus plan gives a site an index for the labour plan', !!ix && ix.mid > 0.3 && ix.mid < 3 && ix.lo <= ix.mid && ix.hi >= ix.mid && ix.simulated, JSON.stringify(ix));
  const pm = practiceMonth({ canSimulate: true, now: NOW, st: pst });
  ok('closing a practice month adds that month', pm.ok && pm.month === '2026-11' && pm.rows.every((r) => periodOf(r.date, 'month') === '2026-11'));
}
// ---------- client forecast proposals (#733) ----------
{
  const pev: KernelEvent[] = imp.map((x) => ev(x.event));
  pev.push(...run.map((x) => ev(x.event)));
  let pst2 = projectDemand(pev);
  const line0 = planFor(pst2, 'month')!.lines.find((l) => l.key === 'A1|Shop|BHW' && l.period === '2026-11')!;
  // the client-safe view is that client's lines only, with ranges
  const mine = clientForecastLines(pst2, 'month', 'Shop');
  ok('a client sees only its own consensus lines, with ranges', mine.length === 12 && mine.every((l) => l.key.includes('|Shop|') && l.finalLo <= l.final && l.final <= l.finalHi && l.status === 'draft'));
  ok('another client sees none of them', clientForecastLines(pst2, 'month', 'Web').every((l) => l.key.includes('|Web|')));
  // a proposal naming another client's series is refused, in the checks and in the projection
  ok('a proposal must name the client’s own series', proposalErrors({ cycle: '2026-11', grain: 'month', key: 'B2|Web|GGN', period: '2026-11', qty: 10, comment: 'ours is bigger', client: 'Shop' }).length === 1);
  ok('a proposal needs a figure and a comment', proposalErrors({ cycle: '2026-11', grain: 'month', key: line0.key, period: '2026-11', qty: -1, comment: '', client: 'Shop' }).length === 2);
  pev.push(ev({ type: 'DEMAND_CLIENT_PROPOSAL_SET', proposalId: 'cp-bad', cycle: '2026-11', grain: 'month', key: 'B2|Web|GGN', period: '2026-11', qty: 10, comment: 'ours is bigger', client: 'Shop' }, 'shop-user'));
  pev.push(ev({ type: 'DEMAND_CLIENT_PROPOSAL_SET', proposalId: 'cp-1', cycle: '2026-11', grain: 'month', key: line0.key, period: '2026-11', qty: line0.stat + 80, comment: 'Festival listing confirmed', client: 'Shop' }, 'shop-user'));
  pev.push(ev({ type: 'DEMAND_CLIENT_PROPOSAL_SET', proposalId: 'cp-1', cycle: '2026-11', grain: 'month', key: line0.key, period: '2026-11', qty: 1, comment: 'changed my mind', client: 'Shop' }, 'shop-user'));
  pev.push(ev({ type: 'DEMAND_CLIENT_PROPOSAL_SET', proposalId: 'cp-2', cycle: '2026-11', grain: 'month', key: line0.key, period: '2026-12', qty: 10, comment: 'Store refit that month', client: 'Shop' }, 'shop-user'));
  pst2 = projectDemand(pev);
  ok('a proposal changes nothing by itself', planFor(pst2, 'month')!.lines.find((l) => l.key === line0.key && l.period === '2026-11')!.final === line0.stat);
  ok('pending proposals are the valid ones, first record standing', pendingProposals(pst2, '2026-11', 'month').map((x) => x.proposalId).join() === 'cp-1,cp-2' && pst2.proposals.get('cp-1')!.qty === line0.stat + 80);
  // declining changes no figure; accepting writes the override with the client as source
  const dec = decideProposal(pst2, 'cp-2', 'declined', 'Refit already in the history');
  ok('declining is one decision event', dec.ok && dec.events.length === 1);
  if (dec.ok) pev.push(...dec.events.map((x) => ev(x.event, 'planner')));
  const acc2 = decideProposal(projectDemand(pev), 'cp-1', 'accepted', '');
  ok('accepting writes the override and the decision', acc2.ok && acc2.events.length === 2 && acc2.events[0].event.type === 'DEMAND_OVERRIDE_SET');
  if (acc2.ok) pev.push(...acc2.events.map((x) => ev(x.event, 'planner')));
  pst2 = projectDemand(pev);
  const after = planFor(pst2, 'month')!.lines.find((l) => l.key === line0.key && l.period === '2026-11')!;
  ok('an accepted proposal moves the draft consensus, client named as source', after.final === line0.stat + 80 && after.override?.team === 'client' && after.override.sourceClient === 'Shop' && after.override.reason.includes('Festival listing confirmed'));
  ok('a declined proposal leaves its period alone', !planFor(pst2, 'month')!.lines.find((l) => l.key === line0.key && l.period === '2026-12')!.override);
  ok('nothing is pending after both decisions', pendingProposals(pst2).length === 0 && pst2.proposals.get('cp-2')!.decisionNote === 'Refit already in the history');
  ok('deciding twice is refused', !decideProposal(pst2, 'cp-1', 'declined', '').ok && !decideProposal(pst2, 'nope', 'accepted', '').ok);
  // into a final plan: acceptance refused, declining still works, and the source survives finalising
  pev.push(ev({ type: 'DEMAND_CLIENT_PROPOSAL_SET', proposalId: 'cp-3', cycle: '2026-11', grain: 'month', key: line0.key, period: '2027-01', qty: 10, comment: 'Late news', client: 'Shop' }, 'shop-user'));
  const fin2 = finaliseEvents(planFor(projectDemand(pev), 'month')!)!;
  pev.push(...fin2.map((x) => ev(x.event, 'lead')));
  pst2 = projectDemand(pev);
  ok('accepting into a final plan is refused', !decideProposal(pst2, 'cp-3', 'accepted', '').ok);
  ok('declining a stale proposal still works', decideProposal(pst2, 'cp-3', 'declined', 'Plan is final').ok);
  const finLine = planFor(pst2, 'month')!.lines.find((l) => l.key === line0.key && l.period === '2026-11')!;
  ok('the final record keeps the client as the override source', finLine.override?.sourceClient === 'Shop' && clientForecastLines(pst2, 'month', 'Shop')[0].status === 'final');
}
ok('every demand event has a security family', ['DEMAND_HISTORY_IMPORTED', 'DEMAND_FORECAST_RUN', 'DEMAND_OVERRIDE_SET', 'DEMAND_CLIENT_PROPOSAL_SET', 'DEMAND_CLIENT_PROPOSAL_DECIDED', 'DEMAND_PLAN_FINALISED'].every((t) => t in EVENT_FAMILY));
done();
