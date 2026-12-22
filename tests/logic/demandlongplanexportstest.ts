// Uncovered stable exports of demand.ts and longplan.ts, tested directly: the worked-example tests
// (demandtest, longplantest) exercise the projections and plans but never import these helpers/constants.
import { ok, done } from './_ok';
import {
  DEMAND_EVENT_FAMILY, OVERRIDE_REASONS, OVERRIDE_TEAMS, PERIOD_LABEL, PRACTICE_SERIES, PRACTICE_WEEKS, SALES_FIELDS,
  cycleOf, horizonOf, latestRun, methodLabel, periodDays, periodStart, planSource, rowErrors, seriesKey, splitKey,
  type DemandState, type Run,
} from '../../src/kernel/demand';
import {
  DEFAULT_ASSUMPTIONS, INVEST_KINDS, LONG_STAGES, RESOURCES, RESOURCE_LABEL, SCENARIOS, SCENARIO_LABEL,
  assumptionText, horizonFigures, monthOk, monthsBetween, projectLongPlan, quarterOfMonth, versionProblem,
  type LongPlanState, type PlanVersion,
} from '../../src/kernel/longplan';

const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---------- demand: constants ----------
ok('override teams are the five named teams, client included', eq(OVERRIDE_TEAMS, ['sales', 'marketing', 'demand planning', 'operations', 'client']));
ok('override reasons are unique and include promotion and other', new Set(OVERRIDE_REASONS).size === OVERRIDE_REASONS.length && OVERRIDE_REASONS.includes('promotion') && OVERRIDE_REASONS.includes('other'));
ok('demand event family maps history/proposals to orders, sharing to exceptions, the rest to automation', eq(DEMAND_EVENT_FAMILY, {
  DEMAND_HISTORY_IMPORTED: 'orders', DEMAND_FORECAST_RUN: 'automation', DEMAND_OVERRIDE_SET: 'automation',
  DEMAND_CLIENT_PROPOSAL_SET: 'orders', DEMAND_CLIENT_PROPOSAL_DECIDED: 'automation',
  DEMAND_FORECAST_SHARED: 'exceptions', DEMAND_PLAN_FINALISED: 'automation',
}));
ok('sales fields are the five required columns in order', eq(SALES_FIELDS.map((f) => f.key), ['sku', 'customer', 'site', 'date', 'qty']) && SALES_FIELDS.every((f) => f.required));
ok('every sales field has aliases including its own key, with no alias repeated within a field',
  SALES_FIELDS.every((f) => f.aliases.includes(f.key) && new Set(f.aliases).size === f.aliases.length));
ok('only the date sales field carries a hint, naming YYYY-MM', SALES_FIELDS.filter((f) => 'hint' in f).length === 1
  && typeof SALES_FIELDS[3].hint === 'string' && SALES_FIELDS[3].hint.includes('YYYY-MM'));

// ---------- demand: periods, keys, labels ----------
ok('periodStart: a week period starts at its Monday, a month at its first', periodStart('2026-12-21', 'week') === Date.UTC(2026, 11, 21) && periodStart('2026-12', 'month') === Date.UTC(2026, 11, 1));
ok('periodDays: a week is 7, months keep their calendar length', periodDays('2026-12-21', 'week') === 7 && periodDays('2026-12', 'month') === 31 && periodDays('2026-04', 'month') === 30);
ok('periodDays: February follows the leap year', periodDays('2024-02', 'month') === 29 && periodDays('2026-02', 'month') === 28);
ok('cycleOf is the calendar month holding the period start', cycleOf('2026-12-21', 'week') === '2026-12' && cycleOf('2027-01', 'month') === '2027-01');
ok('seriesKey and splitKey round-trip', eq(splitKey(seriesKey('KES-AC-15', 'Modern trade', 'BHW')), { sku: 'KES-AC-15', customer: 'Modern trade', site: 'BHW' }));
ok('PERIOD_LABEL names a week by its Monday and a month by name', PERIOD_LABEL('2026-12-21', 'week') === 'w/c 21 Dec 26' && PERIOD_LABEL('2026-12', 'month') === 'Dec 2026');
ok('methodLabel names every method', methodLabel('average') === 'Recent average' && methodLabel('seasonal-naive') === 'Seasonal naive'
  && methodLabel('ets') === 'Exponential smoothing' && methodLabel('croston') === 'Croston (intermittent)');
ok('horizonOf: 13 weeks or 12 months ahead', horizonOf('week') === 13 && horizonOf('month') === 12);
ok('planSource states status, cycle, grain and simulation', planSource({ cycle: '2026-12', grain: 'week', status: 'final', simulated: false })
  === 'the final consensus demand plan for 2026-12 (weekly)'
  && planSource({ cycle: '2026-12', grain: 'month', status: 'draft', simulated: true })
  === 'the draft consensus demand plan for 2026-12 (monthly, simulated)');

// ---------- demand: row validation ----------
const goodRow = { sku: 'KES-AC-15', customer: 'Modern trade', site: 'BHW', date: '2026-12-01', qty: 0 };
ok('rowErrors: a complete row with zero quantity passes', eq(rowErrors(goodRow), []));
ok('rowErrors: an empty row reports all five problems', rowErrors({}).length === 5);
ok('rowErrors: blank text and an impossible date are refused', eq(rowErrors({ ...goodRow, sku: '  ', date: '2026-02-30' }), ['The SKU is missing.', 'The date is not a date.']));
ok('rowErrors: negative, non-finite and oversized quantities are refused',
  [-1, Number.NaN, Number.POSITIVE_INFINITY, 1e9 + 1].every((qty) => eq(rowErrors({ ...goodRow, qty }), ['The quantity must be zero or more.'])));
ok('rowErrors: the quantity ceiling itself passes', eq(rowErrors({ ...goodRow, qty: 1e9 }), []));

// ---------- demand: latest run and practice constants ----------
const run = (runId: string, cycle: string, grain: Run['grain'], at: number, complete = true): Run =>
  ({ runId, cycle, grain, asOf: cycle, at, by: 'u1', series: new Map(), tooShort: [], simulated: false, complete });
const demandState: DemandState = {
  rows: new Map(), simulated: false, batches: 0, overrides: new Map(), finals: new Map(), proposals: new Map(),
  runs: new Map([run('old', '2026-11', 'week', 300), run('early', '2026-12', 'week', 100), run('late', '2026-12', 'week', 200),
    run('partial', '2027-01', 'week', 400, false), run('monthly', '2027-02', 'month', 500)].map((r) => [r.runId, r])),
};
ok('latestRun picks the newest complete run of the grain, by cycle then time', latestRun(demandState, 'week')?.runId === 'late');
ok('latestRun honours a named cycle and ignores incomplete runs', latestRun(demandState, 'week', '2026-11')?.runId === 'old' && latestRun(demandState, 'week', '2027-01') === null);
ok('latestRun is null when no run matches the grain', latestRun({ ...demandState, runs: new Map() }, 'month') === null);
ok('practice history spans 104 weeks of distinct series', PRACTICE_WEEKS === 104
  && new Set(PRACTICE_SERIES.map((s) => seriesKey(s.sku, s.customer, s.site))).size === PRACTICE_SERIES.length);
ok('every practice series has a positive base, a peak week in the year and non-negative noise',
  PRACTICE_SERIES.every((s) => s.base > 0 && s.peak >= 1 && s.peak <= 52 && s.noise >= 0));
ok('practice intermittency, where present, is a share between 0 and 1',
  PRACTICE_SERIES.every((s) => s.intermittent === undefined || (typeof s.intermittent === 'number' && s.intermittent > 0 && s.intermittent < 1)));

// ---------- longplan: constants and labels ----------
ok('long stages run design to implementation', eq(LONG_STAGES, ['design', 'proposal', 'contract', 'implementation']));
ok('resources and investment kinds are the named sets', eq(RESOURCES, ['site', 'fleet', 'docks']) && eq(INVEST_KINDS, ['site', 'fleet', 'automation']));
ok('every resource and scenario has a non-empty label', RESOURCES.every((r) => typeof RESOURCE_LABEL[r] === 'string' && RESOURCE_LABEL[r].length > 0)
  && SCENARIOS.every((s) => typeof SCENARIO_LABEL[s] === 'string' && SCENARIO_LABEL[s].length > 0));
ok('scenarios are base plus the three named alternatives', eq(SCENARIOS, ['base', 'no new business', 'no investments', 'network design'])
  && typeof SCENARIO_LABEL.base === 'string' && SCENARIO_LABEL.base.startsWith('Base:'));

// ---------- longplan: assumption text ----------
const defaultText = assumptionText(DEFAULT_ASSUMPTIONS);
ok('assumptionText states five assumptions', defaultText.length === 5 && defaultText.every((line) => typeof line === 'string' && line.endsWith('.')));
ok('assumptionText carries the stage chances, risk rule and trend spread',
  defaultText[0].includes('design 10%') && defaultText[0].includes('implementation 90%')
  && defaultText[1].includes('below 60') && defaultText[1].includes('30%')
  && defaultText[2].includes('± 10 points'));
ok('assumptionText renders measured shares as measured, not as a percent',
  defaultText[4].includes('sites 100%') && defaultText[4].includes('fleet measured (shipments with a road leg)') && defaultText[4].includes('docks 100%'));
const customText = assumptionText({ ...DEFAULT_ASSUMPTIONS, workingDays: 22, through: { site: null, fleet: 50, docks: null } });
ok('assumptionText follows custom working days and measured/fixed shares',
  customText[3].includes('22 working days') && customText[4].includes('sites measured,') && customText[4].includes('fleet 50%') && customText[4].endsWith('docks measured.'));

// ---------- longplan: months and quarters ----------
ok('monthOk accepts YYYY-MM and refuses other shapes and types',
  monthOk('2026-01') && monthOk('2026-12') && !monthOk('2026-00') && !monthOk('2026-13') && !monthOk('2026-1') && !monthOk(202601) && !monthOk(null) && !monthOk(undefined));
ok('monthsBetween counts signed whole months', monthsBetween('2026-12', '2026-12') === 0 && monthsBetween('2026-12', '2028-12') === 24 && monthsBetween('2028-12', '2026-12') === -24);
ok('monthsBetween crosses the year boundary by one', monthsBetween('2026-12', '2027-01') === 1 && monthsBetween('2027-01', '2026-12') === -1);
ok('quarterOfMonth maps each quarter boundary', quarterOfMonth('2026-01') === '2026 Q1' && quarterOfMonth('2026-03') === '2026 Q1'
  && quarterOfMonth('2026-04') === '2026 Q2' && quarterOfMonth('2026-09') === '2026 Q3' && quarterOfMonth('2026-12') === '2026 Q4');

// ---------- longplan: version validation and horizon figures ----------
const quarter = { quarter: '2027 Q1', net: { lo: -5, mid: 10, hi: 20 }, baseline: { lo: 0, mid: 10, hi: 20 }, added: { lo: 0, mid: 0, hi: 0 }, lost: { lo: 0, mid: 0, hi: 0 }, gaps: {}, investInr: { lo: 0, mid: 1, hi: 2 } };
const version: PlanVersion = {
  versionId: 'v1', label: 'Base 24', startMonth: '2027-01', months: 24, scenario: 'base', approver: 'u1',
  quarters: [quarter], assumptions: defaultText, simulated: false,
};
ok('versionProblem accepts a complete version, negative net low included', versionProblem(version) === null);
ok('versionProblem refuses a horizon that is not 24 or 36 months', typeof versionProblem({ ...version, months: 12 as PlanVersion['months'] }) === 'string');
ok('versionProblem refuses an unknown scenario, bad start month and blank approver',
  typeof versionProblem({ ...version, scenario: 'wild' as PlanVersion['scenario'] }) === 'string'
  && typeof versionProblem({ ...version, startMonth: '2027-13' }) === 'string'
  && typeof versionProblem({ ...version, approver: '  ' }) === 'string');
ok('versionProblem refuses missing quarters and unordered or negative investment ranges',
  typeof versionProblem({ ...version, quarters: [] }) === 'string'
  && typeof versionProblem({ ...version, quarters: [{ ...quarter, net: { lo: 30, mid: 10, hi: 20 } }] }) === 'string'
  && typeof versionProblem({ ...version, quarters: [{ ...quarter, investInr: { lo: -1, mid: 1, hi: 2 } }] }) === 'string');
ok('horizonFigures on an empty plan: not done, no versions, none waiting', eq(horizonFigures(projectLongPlan([])),
  { done: false, count: 0, unit: 'plan versions', waiting: 0, note: undefined }));
const longState: LongPlanState = {
  assumptions: DEFAULT_ASSUMPTIONS, deals: new Map(), capacity: new Map(), investments: new Map(), simulated: true,
  versions: new Map([
    ['v1', { ...version, by: 'u1', at: 100, signedBy: 'u1', signedAt: 200 }],
    ['v2', { ...version, versionId: 'v2', label: 'Base 36', months: 36, by: 'u1', at: 300 }],
  ]),
};
ok('horizonFigures counts versions, waiting sign-offs and names the signed one', eq(horizonFigures(longState),
  { done: true, count: 2, unit: 'plan versions (simulated)', waiting: 1, note: 'signed Base 24' }));

done();
