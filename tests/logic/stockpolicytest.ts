// Inventory optimisation (#714, IBP part 3): safety-stock formulas on worked examples, ABC/XYZ
// classes and service levels, central against regional at the same service level, proposals a
// person adopts feeding the supply plan (#713). Sandbox done-when: practice inputs give targets
// for every SKU and site with inputs shown, a two-tier option compares total stock, and adopting
// a policy changes the supply plan.
import { ok, done } from './_ok';
import {
  DEFAULT_SERVICE_LEVELS, abcOf, adoptedPolicies, adoptedTargetStock, inputErrors, orderUpTo,
  policyFromTarget, policyInputs, practiceInputs, projectStockPolicy, reorderPoint, safetyStock,
  serviceLevelErrors, stockPolicyCard, targets, twoTierCompare, xyzOf, zForService,
  type PolicyInput,
} from '../../src/kernel/stockpolicy';
import { NO_CAPACITY, projectSupplyPlan, supplyPlan } from '../../src/kernel/supplyplan';
import type { Plan, PlanLine } from '../../src/kernel/demand';
import { TRACKS } from '../../src/kernel/lessons/index';
import type { KernelEvent } from '../../src/kernel/types';

const near = (a: number, b: number, tol = 0.5) => Math.abs(a - b) <= tol;
let seq = 0;
const ev = (body: object, at = 1000 + seq): KernelEvent =>
  ({ id: `e${seq++}`, aggregateId: '_stockpolicy', shipmentId: '_stockpolicy', occurredAt: at, recordedAt: at, source: 'manual', actor: 'alice', ...body } as KernelEvent);

// ---------- worked examples: the formulas ----------
ok('z for 95% is 1.645, for 98% 2.054, for 50% zero',
  near(zForService(95), 1.6449, 0.001) && near(zForService(98), 2.0537, 0.001) && near(zForService(50), 0, 0.001) &&
  near(zForService(85), 1.0364, 0.001));
// demand only: d=100/day, σd=20, L=9 days fixed, 95% → SS = 1.645·√(9·400) = 1.645·60 = 98.7
ok('safety stock, demand variability only: 1.645 × 60',
  near(safetyStock(100, 20, 9, 0, 95), 98.7, 0.2), String(safetyStock(100, 20, 9, 0, 95)));
// lead time only: d=100, σd=0, σL=2 → SS = 1.645·√(100²·2²) = 1.645·200 = 329
ok('safety stock, lead-time variability only: 1.645 × 200',
  near(safetyStock(100, 0, 9, 2, 95), 329.0, 0.2), String(safetyStock(100, 0, 9, 2, 95)));
// both: √(9·400 + 10000·4) = √43600 ≈ 208.8 → SS ≈ 343.5
ok('safety stock, both variabilities: variances add',
  near(safetyStock(100, 20, 9, 2, 95), 343.5, 0.5), String(safetyStock(100, 20, 9, 2, 95)));
const worked: PolicyInput = {
  sku: 'A', site: 'S1', dailyMean: 100, dailySd: 20, leadMeanD: 9, leadSdD: 2, transitSdD: 0,
  onHand: 0, onOrder: 0, demandSource: 'worked example', leadSource: 'worked example',
};
ok('reorder point is lead-time demand plus safety stock: 900 + 343.5',
  near(reorderPoint(worked, 95), 1243.5, 0.5), String(reorderPoint(worked, 95)));
// order-up-to over L+R = 16 days: 1600 + 1.645·√(16·400 + 40000) = 1600 + 1.645·215.4 ≈ 1954.3
ok('order-up-to covers lead time plus the weekly review',
  near(orderUpTo(worked, 95), 1954.3, 0.5), String(orderUpTo(worked, 95)));
ok('transit spread adds in quadrature to lead-time spread',
  near(reorderPoint({ ...worked, leadSdD: 0, transitSdD: 2 }, 95), 900 + 1.6449 * Math.sqrt(9 * 400 + 10000 * 4), 0.5));
ok('a higher service level holds more safety stock',
  safetyStock(100, 20, 9, 2, 98) > safetyStock(100, 20, 9, 2, 95) &&
  safetyStock(100, 20, 9, 2, 95) > safetyStock(100, 20, 9, 2, 85));

// ---------- classes ----------
ok('XYZ by coefficient of variation', xyzOf(100, 30) === 'X' && xyzOf(100, 70) === 'Y' && xyzOf(100, 130) === 'Z' && xyzOf(0, 5) === 'Z');
const mk = (sku: string, dailyMean: number): PolicyInput => ({ ...worked, sku, dailyMean });
const abc = abcOf([mk('big', 80), mk('mid', 15), mk('small', 5)]);
ok('ABC: first 80% of annual demand is A, next 15% B, rest C',
  abc.get('big') === 'A' && abc.get('mid') === 'B' && abc.get('small') === 'C');
ok('service levels must sit above 50 and under 100',
  serviceLevelErrors({ ...DEFAULT_SERVICE_LEVELS, AX: 100 }).length === 1 && serviceLevelErrors(DEFAULT_SERVICE_LEVELS).length === 0);
ok('an input names its SKU and site', inputErrors({ dailyMean: 1 }).length >= 2);

// ---------- the sandbox done-when ----------
const practice = practiceInputs();
const rows = targets(practice, DEFAULT_SERVICE_LEVELS);
ok('targets for every SKU and site, inputs shown',
  rows.length === 6 && rows.every((t) => t.input.demandSource.length > 0 && t.targetStock > t.safetyStock && t.reorderPoint > 0));
ok('classes and service levels are on every target',
  rows.every((t) => t.servicePct === DEFAULT_SERVICE_LEVELS[t.stockClass]));
const bom = rows.find((t) => t.input.sku === 'KES-TV55' && t.input.site === 'BOM')!;
const blr = rows.find((t) => t.input.sku === 'KES-TV55' && t.input.site === 'BLR')!;
ok('excess and shortfall against target are flagged', blr.flag === 'excess' && bom.flag === 'shortfall',
  `${blr.flag} ${Math.round(blr.excess)} / ${bom.flag} ${Math.round(bom.excess)}`);
ok('days of cover against target cover',
  bom.coverD != null && bom.targetCoverD != null && bom.coverD < bom.targetCoverD);

const compare = twoTierCompare(practice, 'KES-TV55', 'DEL', DEFAULT_SERVICE_LEVELS)!;
ok('a two-tier option compares total stock at the same service level',
  !!compare && compare.regional.bySite.length === 3 && compare.central.bySite.length === 3 &&
  compare.servicePct === DEFAULT_SERVICE_LEVELS.AX);
ok('pooling holds less safety stock than every site holding for the supplier',
  compare.central.totalSafety < compare.regional.totalSafety,
  `${Math.round(compare.central.totalSafety)} against ${Math.round(compare.regional.totalSafety)}`);
ok('the comparison states the total-stock difference', compare.savingPct != null && compare.savingPct < 0,
  String(compare.savingPct));

// ---------- proposals, adoption, the supply plan ----------
const policy = policyFromTarget(bom, 'policy-kes-bom');
const proposed = projectStockPolicy([
  ev({ type: 'STOCK_POLICY_INPUT_SET', inputs: practice, simulated: true }),
  ev({ type: 'STOCK_POLICY_PROPOSED', policy }),
]);
ok('a proposal alone feeds nothing to the supply plan',
  adoptedPolicies(proposed).size === 0 && adoptedTargetStock(proposed)('BOM', 'KES-TV55', '2027-01') === 0);
const adopted = projectStockPolicy([
  ev({ type: 'STOCK_POLICY_PROPOSED', policy }),
  ev({ type: 'STOCK_POLICY_DECIDED', policyId: policy.id, decision: 'adopted', note: 'Adopted in the weekly review' }),
]);
ok('adopting makes the target the supply plan reads',
  adoptedTargetStock(adopted)('BOM', 'KES-TV55', '2027-01') === policy.targetStock && policy.targetStock > 0);
const rejected = projectStockPolicy([
  ev({ type: 'STOCK_POLICY_PROPOSED', policy }),
  ev({ type: 'STOCK_POLICY_DECIDED', policyId: policy.id, decision: 'adopted', note: 'yes' }),
  ev({ type: 'STOCK_POLICY_DECIDED', policyId: policy.id, decision: 'rejected', note: 'withdrawn' }),
]);
ok('a later rejection withdraws the adoption', adoptedPolicies(rejected).size === 0);

// adopting changes the supply plan itself (#713 contract), on its worked-example shape
const P = ['2027-01-04', '2027-01-11'];
const line = (period: string): PlanLine => ({
  key: 'KES-TV55|c1|BOM', sku: 'KES-TV55', customer: 'c1', site: 'BOM', period,
  method: 'average', stat: 210, lo: 180, hi: 240, final: 210, finalLo: 180, finalHi: 240,
});
const plan: Plan = { cycle: '2027-01', grain: 'week', asOf: P[0], runId: 'r1', status: 'final', simulated: true, lines: P.map(line) };
const supplyEvents = [ev({ type: 'SUPPLY_SOURCE_SET', supplySource: { sku: 'KES-TV55', site: 'BOM', supplier: 'X', country: 'IN', leadTimeD: 7, leadSpreadD: 0, moq: 0, perWeek: 100000 } })];
const now = Date.parse('2026-12-01T00:00:00Z');
const before = supplyPlan(plan, projectSupplyPlan(supplyEvents), NO_CAPACITY, { now, targetStock: adoptedTargetStock(proposed) });
const after = supplyPlan(plan, projectSupplyPlan(supplyEvents), NO_CAPACITY, { now, targetStock: adoptedTargetStock(adopted) });
const inbound = (sp: ReturnType<typeof supplyPlan>) => sp.lines.filter((l) => l.site === 'BOM' && l.family === 'inbound').map((l) => l.required);
ok('adopting a policy changes what the supply plan must bring in',
  inbound(before).join() === '210,210' && inbound(after)[0] === 210 + policy.targetStock,
  `${inbound(before)} → ${inbound(after)} (target ${policy.targetStock})`);

// ---------- inputs from the plan ----------
const inputs = policyInputs({
  lines: [line(P[0]), line(P[1])], grain: 'week',
  history: [{ key: 'KES-TV55|c1|BOM', sku: 'KES-TV55', customer: 'c1', site: 'BOM', source: 'imported', periods: P, y: [180, 240, 210, 150] }],
  sources: [{ sku: 'KES-TV55', site: 'BOM', supplier: 'X', leadTimeD: 21, leadSpreadD: 5, moq: 0, perWeek: 1000 }],
  positions: [],
  transitSdBySite: new Map([['BOM', 1.5]]),
  recorded: new Map([['OTHER|DEL', { ...worked, sku: 'OTHER', site: 'DEL' }]]),
});
const cell = inputs.find((i) => i.sku === 'KES-TV55')!;
ok('inputs read demand mean, history spread, source lead time and transit spread',
  near(cell.dailyMean, 30, 0.01) && cell.dailySd > 0 && cell.leadMeanD === 21 && cell.transitSdD === 1.5 &&
  cell.demandSource.includes('sales history') && cell.leadSource.includes('X'));
ok('recorded inputs stand in for cells the plan does not cover', inputs.some((i) => i.sku === 'OTHER'));
const assumed = policyInputs({ lines: [line(P[0])], grain: 'week', sources: [], positions: [] })[0];
ok('with no source or history, assumptions are stated, not hidden',
  assumed.leadSource.includes('assumed') && assumed.demandSource.includes('80% range'));

// ---------- card and lessons ----------
const card = stockPolicyCard('health', false);
ok('the processes hub card names its route, tab and track',
  card.issue === 714 && card.route === 'analytics' && card.click?.[0] === 'Inventory policy' && card.academyTrack === 'analytics-planning');
const track = TRACKS.find((t) => t.id === 'analytics-planning')!;
ok('two Academy lessons ship with the module',
  ['an-stock-targets', 'an-stock-tiers'].every((id) => track.lessons.some((l) => l.id === id)));

done();
