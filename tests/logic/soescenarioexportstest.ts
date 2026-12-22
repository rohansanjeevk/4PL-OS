// Direct tests for the stable soe/scenario exports the existing asserting tests do not import
// (#1141): week/cycle helpers, thresholds and actual-row validation, action/dimension catalogues,
// event families, decision/week selectors, and the scenario kind/size/limit catalogues with the
// place, carrier, country and client lookups. soetest/scenariotest cover the bridge, the reading
// and the twin run; none of that is repeated here.
import { ok, done } from './_ok';
import {
  ACTION_KINDS, ACTION_LABEL, DEFAULT_THRESHOLDS, DIMENSIONS, MIN_JUDGED, SOE_EVENT_FAMILY,
  actualRowErrors, cycleOfWeek, decisionsFor, isoDay, plannedWeeks, projectSoe, thresholdErrors,
  weekStart,
  type ActionKind, type Bridge, type BridgeCell, type Dimension, type Gap, type Measure,
  type SoeAction, type SoeActualRow, type SoeDecision, type SoeEvent, type SoePlanLine,
  type SoeReview, type SoeState, type SoeThresholds, type WeekPlan,
} from '../../src/kernel/soe';
import {
  DEFAULT_SIZE, KIND_LABEL, LIMITS, MOVE_SHIPS, SCENARIO_EVENT_FAMILY, SCENARIO_KINDS,
  carriersFor, clientShort, countryName, placesFor, usesHours,
  type Reading, type SavedScenario, type ScenarioEvent, type ScenarioKind, type ScenarioMove,
  type ScenarioSettings, type ScenarioSummary,
} from '../../src/kernel/scenario';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5;
const now = Date.UTC(2026, 11, 22, 10); // Tuesday 22 Dec 2026

// ---------- soe: week and cycle helpers ----------
ok('isoDay is the UTC calendar day', isoDay(now) === '2026-12-22' && isoDay(Date.UTC(2026, 0, 1)) === '2026-01-01');
ok('weekStart is Monday midnight UTC and round-trips through isoDay',
  weekStart('2026-12-21') === Date.UTC(2026, 11, 21) && isoDay(weekStart('2026-12-21')) === '2026-12-21' &&
  weekStart('2026-12-28') - weekStart('2026-12-21') === 7 * D);
ok('a week belongs to the IBP cycle of its Monday, even across a year end',
  cycleOfWeek('2026-12-21') === '2026-12' && cycleOfWeek('2026-12-28') === '2026-12' && cycleOfWeek('2027-01-04') === '2027-01');

// ---------- soe: thresholds, catalogue and families ----------
const thresholds: SoeThresholds = { ...DEFAULT_THRESHOLDS };
ok('the default thresholds are 10% volume, 5 service points and 10% cost',
  thresholds.volumePct === 10 && thresholds.servicePts === 5 && thresholds.costPct === 10);
ok('cells planned under five shipments are the ones never judged', MIN_JUDGED === 5);
ok('the defaults pass their own validation', thresholdErrors(DEFAULT_THRESHOLDS).length === 0);
ok('a zero or missing threshold is refused, one error per measure',
  thresholdErrors({ volumePct: 0, servicePts: 5, costPct: 10 }).length === 1 &&
  thresholdErrors({}).length === 3 &&
  thresholdErrors({ volumePct: 101, servicePts: 101, costPct: 501 }).length === 3);
ok('the cost threshold may run to 500% while volume and service stop at 100',
  thresholdErrors({ volumePct: 100, servicePts: 100, costPct: 500 }).length === 0);
ok('every action kind has a plain label and no label is orphaned',
  ACTION_KINDS.join() === 'replan,ops-room,spot,expedite,other' &&
  ACTION_KINDS.every((k: ActionKind) => ACTION_LABEL[k].length > 0) &&
  Object.keys(ACTION_LABEL).length === ACTION_KINDS.length &&
  ACTION_LABEL['ops-room'] === 'Ops room');
ok('the bridge is read by client, lane and site, in that order',
  DIMENSIONS.join() === 'client,lane,site');
ok('every S&OE event type is mapped to the automation family',
  Object.keys(SOE_EVENT_FAMILY).sort().join() ===
    'SOE_ACTION_SET,SOE_ACTUALS_SET,SOE_DECISION_SET,SOE_REVIEW_HELD,SOE_WEEK_PLAN_SET' &&
  Object.values(SOE_EVENT_FAMILY).every((f) => f === 'automation'));

// ---------- soe: actual-row validation ----------
const row: SoeActualRow = { clientId: 'KES', lane: 'DEL→BOM', site: 'DEL', volume: 10, onTime: 9, costInr: 120_000 };
ok('a sound actual row passes, priced or left unpriced',
  actualRowErrors(row).length === 0 && actualRowErrors({ ...row, costInr: null, unpriced: 2 }).length === 0);
ok('an actual row must name its client, lane and site',
  actualRowErrors({ ...row, clientId: ' ' }).length === 1 && actualRowErrors({}).length >= 2);
ok('on time cannot be more than delivered',
  actualRowErrors({ ...row, onTime: 11 }).some((e) => e.includes('On time')));
ok('negative counts and a negative cost are refused',
  actualRowErrors({ ...row, volume: -1 }).length >= 1 && actualRowErrors({ ...row, costInr: -1 }).length === 1);

// ---------- soe: selectors over a projected state ----------
const line: SoePlanLine = { clientId: 'KES', lane: 'DEL→BOM', site: 'DEL', volume: 40, servicePct: 95, costInr: 480_000 };
const action: SoeAction = { id: 'a1', week: '2026-12-14', kind: 'spot', title: 'Find spot capacity', owner: 'Transport desk', dueAt: now, status: 'open' };
const decision = (id: string, week: string): SoeDecision =>
  ({ id, week, title: `Decision ${id}`, detail: 'Why it was taken.', owner: 'Planning', status: 'decided' });
const review: SoeReview = { week: '2026-12-14', heldAt: now, chair: 'Planning' };
const planEvent = (week: string, cycle: string): SoeEvent =>
  ({ type: 'SOE_WEEK_PLAN_SET', week, cycle, lines: [line], thresholds: DEFAULT_THRESHOLDS });
let seq = 0;
const ev = (body: object, at: number): KernelEvent =>
  ({ id: `e${seq++}`, aggregateId: '_soe', shipmentId: '_soe', occurredAt: at, recordedAt: at, source: 'manual', actor: 'alice', ...body } as KernelEvent);
const state: SoeState = projectSoe([
  ev(planEvent('2026-12-07', '2026-12'), now - 14 * D),
  ev(planEvent('2026-12-14', '2026-12'), now - 7 * D),
  ev({ type: 'SOE_DECISION_SET', decision: decision('d2', '2026-12-14') }, now - 2 * D),
  ev({ type: 'SOE_DECISION_SET', decision: decision('d1', '2026-12-14') }, now - 3 * D),
  ev({ type: 'SOE_DECISION_SET', decision: decision('d3', '2026-12-07') }, now - 9 * D),
  ev({ type: 'SOE_ACTION_SET', action }, now - D),
  ev({ type: 'SOE_REVIEW_HELD', review }, now),
]);
ok('planned weeks come back newest first', plannedWeeks(state).join() === '2026-12-14,2026-12-07');
ok('decisions for a week come back in the order they were recorded, and only that week',
  decisionsFor(state, '2026-12-14').map((d) => d.id).join() === 'd1,d2' &&
  decisionsFor(state, '2026-12-21').length === 0);
const weekPlan: WeekPlan = state.plans.get('2026-12-14')!;
ok('a projected week plan keeps its cycle, lines and thresholds',
  weekPlan.cycle === cycleOfWeek(weekPlan.week) && weekPlan.lines[0].clientId === 'KES' &&
  weekPlan.thresholds.volumePct === DEFAULT_THRESHOLDS.volumePct && !weekPlan.simulated);

// the bridge shapes the monthly cycle reads, as types
const dimension: Dimension = DIMENSIONS[0];
const measure: Measure = 'volume';
const cell: BridgeCell = {
  dimension, key: 'KES', planVolume: 40, actualVolume: 52, volumeVarPct: 30, planServicePct: 95,
  actualServicePct: 90, planCostInr: 480_000, actualCostInr: 640_000, unpriced: 0, costVarPct: 33.3,
  gaps: [measure], judged: cellJudged(40),
};
function cellJudged(planVolume: number) { return planVolume >= MIN_JUDGED; }
const gap: Gap = { id: 'client:KES:volume', dimension, key: 'KES', measure, text: 'KES volume 30% over plan', over: 20 };
const bridgeShape: Bridge = {
  week: '2026-12-14', cycle: '2026-12', thresholds, actualsVia: 'test', simulated: false,
  cells: { client: [cell], lane: [], site: [] }, gaps: [gap],
  totals: { planVolume: 40, actualVolume: 52, planCostInr: 480_000, actualCostInr: 640_000, actualServicePct: 90 },
};
ok('a bridge cell is judged once its plan reaches the minimum, and its gap names the cell',
  cell.judged && !cellJudged(MIN_JUDGED - 1) && gap.id === `${gap.dimension}:${gap.key}:${gap.measure}` &&
  bridgeShape.cells.client[0] === cell && bridgeShape.cycle === cycleOfWeek(bridgeShape.week));

// ---------- scenario: kinds, labels, sizes and limits ----------
ok('the six scenario kinds are listed once each, every one labelled',
  SCENARIO_KINDS.join() === 'port,customs,aircap,road,carrier,canal' &&
  SCENARIO_KINDS.every((k: ScenarioKind) => KIND_LABEL[k].length > 0) &&
  Object.keys(KIND_LABEL).length === SCENARIO_KINDS.length &&
  KIND_LABEL.canal === 'The Red Sea closes');
ok('every kind has a default size, and the canal default is the long one',
  SCENARIO_KINDS.every((k) => DEFAULT_SIZE[k].days > 0 && DEFAULT_SIZE[k].factor > 0) &&
  DEFAULT_SIZE.canal.days === 28 && DEFAULT_SIZE.canal.hours === 288 &&
  DEFAULT_SIZE.aircap.hours === 0 && DEFAULT_SIZE.road.hours === 0);
ok('the limits bound the window, the delay, the road factor and the start',
  LIMITS.maxDays === 60 && LIMITS.minHours === 6 && LIMITS.maxHours === 480 &&
  LIMITS.minFactor === 0.05 && LIMITS.maxFactor === 1 && LIMITS.pastDays === 7 && LIMITS.aheadDays === 365);
ok('the default sizes sit inside the limits a person may enter',
  SCENARIO_KINDS.every((k) => DEFAULT_SIZE[k].days <= LIMITS.maxDays &&
    (!usesHours(k) || (DEFAULT_SIZE[k].hours >= LIMITS.minHours && DEFAULT_SIZE[k].hours <= LIMITS.maxHours))));
ok('hours size a port, customs, carrier and canal scenario; a factor sizes roads and air capacity',
  (['port', 'customs', 'carrier', 'canal'] as ScenarioKind[]).every(usesHours) &&
  !usesHours('road') && !usesHours('aircap'));
ok('moves are priced for at most the sixteen hardest-hit shipments', MOVE_SHIPS === 16);
ok('both saved-scenario event types are mapped to the automation family',
  Object.keys(SCENARIO_EVENT_FAMILY).sort().join() === 'SCENARIO_REMOVED,SCENARIO_SAVED' &&
  Object.values(SCENARIO_EVENT_FAMILY).every((f) => f === 'automation'));

// ---------- scenario: place, carrier, country and client lookups ----------
const ports = placesFor('port');
const airports = placesFor('aircap');
const customs = placesFor('customs');
ok('a port scenario offers ports only, an air-capacity one airports only',
  ports.length > 0 && ports.every((l) => l.kind === 'port') && ports.some((l) => l.id === 'INNSA') &&
  airports.length > 0 && airports.every((l) => l.kind === 'airport') && airports.some((l) => l.id === 'BOM') &&
  !ports.some((l) => l.id === 'BOM'));
ok('customs offers ports and airports together, and no warehouse or plant anywhere',
  customs.length === ports.length + airports.length &&
  [...ports, ...airports, ...customs].every((l) => l.kind === 'port' || l.kind === 'airport'));
ok('road, carrier and canal scenarios offer no places to pick',
  placesFor('road').length === 0 && placesFor('carrier').length === 0 && placesFor('canal').length === 0);
const carriers = carriersFor();
ok('the carriers that may stop exclude the warehouse',
  carriers.length > 0 && carriers.every((p) => p.kind !== 'warehouse') &&
  carriers.some((p) => p.id === 'MAEU') && !carriers.some((p) => p.id === 'W3PL') &&
  new Set(carriers.map((p) => p.kind)).size === 3);
ok('a country code is named in plain words, and an unknown code is echoed, not guessed',
  countryName('IN') === 'India' && countryName('AE') === 'the UAE' && countryName('US') === 'the United States' &&
  countryName('XX') === 'XX' && countryName('') === '');
ok('a client is named by its short name, and an unknown id is echoed',
  clientShort('KES') === 'Kestrel' && clientShort('AUR') === 'Aurum' && clientShort('NOPE') === 'NOPE');

// the reading and saved-scenario shapes, as types
const settings: ScenarioSettings = { kind: 'port', locs: ['INNSA'], start: now, days: DEFAULT_SIZE.port.days, hours: DEFAULT_SIZE.port.hours, factor: DEFAULT_SIZE.port.factor };
const reading: Reading = { settings, read: ['a port stoppage'], notes: [], complete: true };
const move: ScenarioMove = {
  id: 'm1', sid: 's1', ref: 'REF-1', clientId: 'KES', kind: 'HOT_BOX', label: 'Priority discharge',
  where: 'Nhava Sheva (JNPT)', costInr: 10_000, avoidedInr: 40_000, pBase: 0.8, pPlan: 0.3, savedH: 24,
};
const summary: ScenarioSummary = {
  ranAt: now, n: 10, hit: 4, extraLate: 1.5, extraLateRange: [0.5, 2.5], extraDays: 3,
  exposureInr: 100_000, exposureRange: [50_000, 150_000], extraFreightInr: 0, co2ExtraKg: 0,
  resilience: null, clients: [{ clientId: 'KES', extraLate: 1.5 }], weakest: [], moves: [move],
  movesCostInr: move.costInr, movesAvoidedInr: move.avoidedInr, budgetInr: 500_000,
  considered: Math.min(MOVE_SHIPS, 10), provenBest: true, runs: 250,
};
const savedEvent: ScenarioEvent = { type: 'SCENARIO_SAVED', scenarioId: 'sc1', name: 'JNPT 5 days', text: 'Nhava Sheva closed', settings, summary };
const saved: SavedScenario = { scenarioId: 'sc1', name: 'JNPT 5 days', text: 'Nhava Sheva closed', settings, summary, at: now, by: 'alice' };
ok('a saved scenario keeps the settings and summary it was run with, freight apart from lateness',
  savedEvent.type === 'SCENARIO_SAVED' && saved.settings === reading.settings && saved.summary === summary &&
  summary.extraFreightInr === 0 && summary.exposureRange[0] <= summary.exposureInr &&
  summary.exposureInr <= summary.exposureRange[1] && summary.considered <= MOVE_SHIPS &&
  clientShort(summary.clients[0].clientId) === 'Kestrel');

done();
