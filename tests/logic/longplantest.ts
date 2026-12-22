// The long horizon, IBP part 6 (#718): baseline with trend and range, weighted new business, renewals at risk,
// capacity gaps against held plus investments, scenarios, versions signed only by their approver.
import { ok, done } from './_ok';
import {
  DEFAULT_ASSUMPTIONS, addMonths, assumptionsProblem, currentVersion, dealProblem, demandGrowth, designCandidates, historyTrend, investmentProblem,
  laneFamilyOf, longPlan, minus, monthOf, practiceLongPlan, projectLongPlan, versionFrom, type LongInputs, type LongPlanEvent, type ShipLike,
} from '../../src/kernel/longplan';
import { LONG_PLAN_EVENT_FAMILY } from '../../src/kernel/longplan';
import { EVENT_FAMILY } from '../../src/kernel/securitypack';
import { roleFor } from '../../src/kernel/roles';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { Problem, Layout } from '../../src/kernel/netdesign';

const NOW = Date.UTC(2026, 11, 22, 8, 0);
const D = 864e5;
let n = 0;
const ev = (e: LongPlanEvent, at = NOW - D, actor = 'u1') => ({ ...e, id: `e${n++}`, actor, recordedAt: at });
// 20 domestic road shipments a month for KES over the last 12 months, growing 2% a month
const ships: ShipLike[] = [];
for (let i = 12; i >= 1; i--) {
  const m = addMonths(monthOf(NOW), -i);
  const count = Math.round(20 * Math.pow(1.02, 12 - i));
  for (let j = 0; j < count; j++) ships.push({ createdAt: Date.parse(`${m}-10T00:00:00Z`) + j * 1000, plan: { clientId: 'KES', origin: 'BHW', destination: 'GGN' }, modes: ['road'] });
}
ships.push({ createdAt: NOW - D, plan: { clientId: 'AUR', origin: 'CNSHA', destination: 'INNSA' }, modes: ['ocean', 'road'] });

ok('lane families name mode and direction', laneFamilyOf(ships[0]) === 'Road domestic' && laneFamilyOf(ships.at(-1)!) === 'Ocean import');
ok('a history trend needs six months and carries an 80% range', historyTrend([1, 2, 3]) === null && (() => { const t = historyTrend([20, 20, 21, 21, 22, 22, 23, 23, 24, 25, 25, 26])!; return t.rate.lo < t.rate.mid && t.rate.mid < t.rate.hi && t.rate.mid > 0.2 && t.rate.mid < 0.35; })());
ok('a band difference spans low less high to high less low', JSON.stringify(minus({ lo: 10, mid: 12, hi: 15 }, { lo: 5, mid: 6, hi: 8 })) === JSON.stringify({ lo: 2, mid: 6, hi: 10 }));

const base: LongInputs = { now: NOW, months: 36, ships, state: projectLongPlan([]), clients: [], docks: [], scenario: 'base' };
const p0 = longPlan(base);
ok('36 months from next month, in 12 quarters', p0.months.length === 36 && p0.months[0] === '2027-01' && p0.quarters.length === 12 && p0.quarters[0].quarter === '2027 Q1');
const kes = p0.baseline.find((b) => b.clientId === 'KES')!;
ok('baseline level is the measured mean of the last six months with its range', kes.level.mid >= 23 && kes.level.mid <= 25 && kes.level.lo < kes.level.mid && /measured/.test(kes.levelBasis));
ok('baseline trend from shipment history, growing, every month a range', /shipment history/.test(kes.trend.basis) && kes.byMonth.at(-1)!.mid > kes.level.mid && kes.byMonth.every((b) => b.lo <= b.mid && b.mid <= b.hi));
const aur = p0.baseline.find((b) => b.clientId === 'AUR')!;
ok('a client with only this month is scaled, with the admin-set spread as its trend', /to date/.test(aur.levelBasis) && /assumption/.test(aur.trend.basis) && aur.trend.rate.hi === 0.1);
ok('measured history is kept apart and not added to the plan', p0.history.length === 13 && p0.totals[0].baseline.mid < p0.history.slice(0, 12).reduce((t, h) => t + h.shipments, 0));
ok('without capacity on record, gaps are not judged', p0.capacity.every((c) => c.byMonth.every((m) => m.status === 'not judged' && m.gap === null)));
ok('fleet share is measured from road legs', Math.abs(p0.capacity.find((c) => c.resource === 'fleet')!.through - 1) < 1e-9 && /measured/.test(p0.capacity.find((c) => c.resource === 'fleet')!.throughBasis));

// demand plan growth: plan months against the same months a year before
const rows = [] as { sku: string; customer: string; site: string; date: string; qty: number }[];
for (const d of ['2026-01-05', '2026-01-12', '2026-01-19', '2026-01-26', '2026-02-02', '2026-02-09', '2026-02-16', '2026-02-23', '2026-03-02', '2026-03-09', '2026-03-16', '2026-03-23', '2026-03-30']) rows.push({ sku: 'KES-AC', customer: 'Modern trade', site: 'BHW', date: d, qty: 70 });
const lines = ['2027-01', '2027-02', '2027-03'].map((period) => ({ sku: 'KES-AC', customer: 'Modern trade', site: 'BHW', key: 'KES-AC|Modern trade|BHW', period, final: 11 * 31, finalLo: 9 * 31, finalHi: 13 * 31 }));
const g = demandGrowth({ lines, rows, cycle: '2026-12', status: 'final', simulated: true }, ['KES']).get('KES');
ok('demand plan growth: the plan per day against a year before, with its range and source', !!g && Math.abs(g.rate.mid - 0.1) < 0.05 && g.rate.lo < g.rate.mid && g.rate.hi > g.rate.mid && /demand plan 2026-12/.test(g.basis) && /simulated/.test(g.basis));
const pD = longPlan({ ...base, demand: { lines, rows, cycle: '2026-12', status: 'final', simulated: true } });
ok('the baseline prefers the demand plan trend, and the plan says it is simulated', /demand plan/.test(pD.baseline.find((b) => b.clientId === 'KES')!.trend.basis) && pD.simulated);

// pipeline, renewals, capacity, investments
const deal = { clientId: 'NEW', laneFamily: 'Road domestic', startMonth: '2027-03', rampMonths: 4, perMonth: { lo: 60, mid: 100, hi: 140 }, source: 'design baseline' };
ok('a deal needs its source and an ordered range', !dealProblem(deal) && !!dealProblem({ ...deal, source: '' }) && !!dealProblem({ ...deal, perMonth: { lo: 5, mid: 2, hi: 9 } }));
const inv = { id: 'auto', kind: 'automation' as const, label: 'Sorter', inService: '2027-07', costInr: { lo: 1e7, mid: 1.2e7, hi: 1.5e7 }, adds: { resource: 'site' as const, perMonth: { lo: 10, mid: 15, hi: 20 } }, assumption: 'vendor range' };
ok('an investment needs cost and capacity ranges and an assumption', !investmentProblem(inv) && !!investmentProblem({ ...inv, assumption: '' }) && !!investmentProblem({ ...inv, costInr: { lo: 3, mid: 2, hi: 1 } }));
const st = projectLongPlan([
  ev({ type: 'LONG_DEAL_SET', dealId: 'NEW|Road domestic', deal, simulated: true }),
  ev({ type: 'LONG_DEAL_SET', dealId: 'bad', deal: { ...deal, source: '' } }),
  ev({ type: 'LONG_CAPACITY_SET', resource: 'site', key: 'All sites', perMonth: 30, sourceRef: 'site survey' }),
  ev({ type: 'LONG_INVESTMENT_SET', investmentId: 'auto', investment: inv }),
]);
ok('invalid records never land; practice records mark the state simulated', st.deals.size === 1 && st.capacity.size === 1 && st.investments.size === 1 && st.simulated);
const clients = [
  { clientId: 'NEW', stage: 'proposal', health: 50 },
  { clientId: 'IDLE', stage: 'design', health: 50 },
  { clientId: 'KES', stage: 'run', health: 40, renewalAt: Date.parse('2027-09-30T00:00:00Z') },
];
const p1 = longPlan({ ...base, state: st, clients });
const nb = p1.newBusiness[0];
ok('new business is weighted by its stage chance and ramps up', nb.prob === 0.25 && p1.totals[p1.months.indexOf('2027-02')].added.mid === 0 && Math.abs(p1.totals[p1.months.indexOf('2027-03')].added.mid - 6.25) < 1e-9 && Math.abs(p1.totals[p1.months.indexOf('2027-06')].added.mid - 25) < 1e-9 && p1.totals[p1.months.indexOf('2027-06')].added.hi === 35);
ok('a pipeline client without recorded volume adds nothing and is listed', p1.pipelineWithoutVolume.join() === 'IDLE');
const lost = p1.lost.find((l) => l.clientId === 'KES')!;
ok('a renewal inside the horizon with low health loses its share from the renewal month', !!lost && lost.renewalMonth === '2027-09' && p1.totals[p1.months.indexOf('2027-08')].lost.mid === 0 && Math.abs(p1.totals[p1.months.indexOf('2027-09')].lost.mid - 0.3 * kes.byMonth[p1.months.indexOf('2027-09')].mid) < 1e-6);
const site = p1.capacity.find((c) => c.resource === 'site')!;
const jun = site.byMonth[p1.months.indexOf('2027-06')], jul = site.byMonth[p1.months.indexOf('2027-07')];
ok('capacity held plus investments from the month in service; gaps with ranges', jun.held!.mid === 30 && jul.held!.mid === 45 && jul.held!.lo === 40 && jun.status === 'short' && jun.gap!.lo <= jun.gap!.mid && jun.gap!.mid <= jun.gap!.hi);
ok('investment cost falls in its in-service quarter', p1.quarters.find((x) => x.quarter === '2027 Q3')!.investInr.mid === 1.2e7 && p1.quarters.find((x) => x.quarter === '2027 Q2')!.investInr.mid === 0);
const noInv = longPlan({ ...base, state: st, clients, scenario: 'no investments' });
const noNew = longPlan({ ...base, state: st, clients, scenario: 'no new business' });
ok('scenarios: no investments keeps today’s capacity; no new business drops the pipeline', noInv.capacity.find((c) => c.resource === 'site')!.byMonth.at(-1)!.held!.mid === 30 && noNew.newBusiness.length === 0 && noNew.totals.at(-1)!.added.mid === 0);
const docks = longPlan({ ...base, docks: [{ site: 'BHW', docks: 2, slotMin: 60, openFrom: 8, openTo: 18 }] });
ok('dock capacity from the dock setup: doors × slots a day × working days', docks.capacity.find((c) => c.resource === 'docks')!.heldToday === 2 * 10 * 26);

// network design candidates
const prob = { facilities: [{ id: 'BLR', name: 'Bengaluru DC', kind: 'dc', fixedInr: 24e6 }, { id: 'BHW', name: 'Bhiwandi DC', kind: 'dc', fixedInr: 24e6 }], flows: [{ id: 'f1', label: 'x', perYear: 1200, perYearLo: 960, perYearHi: 1440, targetDays: 5, current: 'r0', routes: [{ id: 'r0', label: '', uses: ['BHW'], legs: [], costInr: 1, co2Kg: 1, p10: 1, p50: 2, p90: 3 }, { id: 'r1', label: '', uses: ['BLR'], legs: [], costInr: 1, co2Kg: 1, p10: 1, p50: 2, p90: 3 }] }], limits: { minOnTime: 0.8, co2Cap: null } } as unknown as Problem;
const cands = designCandidates(prob, { open: ['BLR'], choice: { f1: 'r1' } } as unknown as Layout, { open: ['BHW'] } as unknown as Layout, '2027-01');
ok('network design: a site the best layout opens becomes a candidate with its flows’ volume and sample cost', cands.length === 1 && cands[0].adds.perMonth.mid === 100 && cands[0].adds.perMonth.lo === 80 && cands[0].costInr.mid === 24e6 && /not a quote/.test(cands[0].assumption));
const withDesign = longPlan({ ...base, state: st, clients, scenario: 'network design', designInvestments: cands });
ok('the network design scenario adds the candidate; base does not', withDesign.investments.length === 2 && longPlan({ ...base, state: st, clients, designInvestments: cands }).investments.length === 1);

// versions and sign-off
const v = versionFrom(p1, { versionId: 'v1', label: 'Plan 2027', approver: 'boss', months: 36 });
ok('a version keeps every quarter with its ranges and the assumptions', v.quarters.length === 12 && v.assumptions.some((a) => /Chance a pipeline client starts/.test(a)) && v.simulated);
const sv = (extra: ReturnType<typeof ev>[]) => projectLongPlan([ev({ type: 'LONG_PLAN_VERSION_SAVED', version: v }, NOW - 10), ...extra]);
ok('only the named approver signs a version', !sv([ev({ type: 'LONG_PLAN_SIGNED_OFF', versionId: 'v1' }, NOW, 'u1')]).versions.get('v1')!.signedAt && sv([ev({ type: 'LONG_PLAN_SIGNED_OFF', versionId: 'v1' }, NOW, 'boss')]).versions.get('v1')!.signedBy === 'boss');
const two = projectLongPlan([ev({ type: 'LONG_PLAN_VERSION_SAVED', version: v }, NOW - 10), ev({ type: 'LONG_PLAN_SIGNED_OFF', versionId: 'v1' }, NOW - 5, 'boss'), ev({ type: 'LONG_PLAN_VERSION_SAVED', version: { ...v, versionId: 'v2', label: 'Plan 2027 b' } }, NOW)]);
ok('a newer version waits while the signed one stays in force', currentVersion(two).signed?.versionId === 'v1' && currentVersion(two).waiting.map((x) => x.versionId).join() === 'v2');
ok('a version id is written once', projectLongPlan([ev({ type: 'LONG_PLAN_VERSION_SAVED', version: v }, NOW - 10), ev({ type: 'LONG_PLAN_VERSION_SAVED', version: { ...v, label: 'rewritten' } }, NOW)]).versions.get('v1')!.label === 'Plan 2027');

// assumptions, roles, practice, definitions
ok('assumptions are checked; only an admin sets them', !assumptionsProblem(DEFAULT_ASSUMPTIONS) && !!assumptionsProblem({ ...DEFAULT_ASSUMPTIONS, lossPct: 120 }) && roleFor('LONG_ASSUMPTIONS_SET') === 'admin' && roleFor('LONG_DEAL_SET') === 'contributor');
const changed = projectLongPlan([ev({ type: 'LONG_ASSUMPTIONS_SET', assumptions: { ...DEFAULT_ASSUMPTIONS, stageProb: { ...DEFAULT_ASSUMPTIONS.stageProb, proposal: 50 } } })]);
ok('admin-set stage chances change the weighting', longPlan({ ...base, state: projectLongPlan([...[ev({ type: 'LONG_ASSUMPTIONS_SET', assumptions: changed.assumptions })], ev({ type: 'LONG_DEAL_SET', dealId: 'd', deal })]), clients }).newBusiness[0].prob === 0.5);
ok('practice figures are refused outside the sandbox and simulated inside', !practiceLongPlan({ canSimulate: false, now: NOW, pipeline: ['NEW'], level: 100 }).ok && (() => { const r = practiceLongPlan({ canSimulate: true, now: NOW, pipeline: ['NEW'], level: 100 }); return r.ok && r.events.every((e) => 'simulated' in e && e.simulated === true) && projectLongPlan(r.events.map((e) => ev(e))).investments.size === 2; })());
ok('every event type is mapped in the security pack', Object.keys(LONG_PLAN_EVENT_FAMILY).every((t) => !!EVENT_FAMILY[t as keyof typeof EVENT_FAMILY]));
ok('each figure has one definition', ['longBaseline', 'longNewBusiness', 'longLost', 'longCapacityGap', 'longInvestment'].every((k) => !!OTHER_DEFINITIONS[k]?.definition));
done();
