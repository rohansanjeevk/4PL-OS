// The Python jobs' contract (#448): the sandbox input, and the checks an ingest function runs before writing results.
import { ok, done } from './_ok';
import { creationEvent, makePlan, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { buildJobInput, checkJobResults, jobWeekOf, JOB_AHEAD_W, JOB_HISTORY_W, JOB_MIN_SERIES_TOTAL, type JobForecast, type JobResults } from '../../src/kernel/pyjobs';
import type { ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 21, 12);
const W = 7 * 864e5;
const world = new World(DEFAULT_WORLD);
const ships: ShipmentState[] = [];
for (let i = 0; i < 600; i++) {
  const { id, plan, createdAt } = makePlan(i, 448, now, 200);
  const s = project([creationEvent(id, plan, createdAt), ...script(id, plan, [], world)], now).get(id);
  if (s) ships.push(s);
}
const input = buildJobInput(ships, { now, workspace: 'sandbox' });
ok('the input says it is simulated sandbox data', input.workspace === 'sandbox' && input.simulated === true && /Simulated/.test(input.note));
ok('every series has 26 complete weeks ending before this week', input.series.length > 0 && input.series.every((s) => s.weeks.length === JOB_HISTORY_W && s.weeks[JOB_HISTORY_W - 1] === jobWeekOf(now) - W && s.values.length === JOB_HISTORY_W));
ok('lanes and clients are both forecast, each with enough shipments', input.series.some((s) => s.kind === 'lane') && input.series.some((s) => s.kind === 'client') && input.series.every((s) => s.values.reduce((a, b) => a + b, 0) >= JOB_MIN_SERIES_TOTAL));
ok('the log holds only actual milestones before now, each with its planned order', input.log.length > 0 && input.log.every((r) => r.at < now && /@\d+$/.test(r.activity) && input.planned[r.case]?.length > 0));
let refused = 0;
try { buildJobInput(ships, { now, workspace: 'live' }); } catch { refused++; }
const liveShip = { ...ships[0], events: ships[0].events.map((e) => ({ ...e, ws: 'live' as const })) };
try { buildJobInput([liveShip, ...ships.slice(1)], { now, workspace: 'sandbox' }); } catch { refused++; }
ok('the live workspace, and a shipment written there, are refused', refused === 2);

const s0 = input.series[0];
const last = s0.weeks[s0.weeks.length - 1];
const fc = (over: Partial<JobForecast> = {}): JobForecast => ({
  series: s0.key, model: 'holt_damped', weeks: Array.from({ length: JOB_AHEAD_W }, (_, i) => last + (i + 1) * W),
  point: Array(JOB_AHEAD_W).fill(5), lo80: Array(JOB_AHEAD_W).fill(3), hi80: Array(JOB_AHEAD_W).fill(8), backtestMae: 1.2, holdoutWeeks: 8, ...over,
});
const good: JobResults = {
  version: 1, workspace: 'sandbox', simulated: true, inputNow: now, ranAt: now + 1, seconds: 0.4,
  engines: { forecast: ['builtin'], mining: 'builtin' },
  forecasts: [fc(), fc({ model: 'seasonal_naive' })],
  conformance: { cases: 10, meanFitness: 0.9, exact: 8, deviations: [{ kind: 'missing', activity: 'DEPARTED@1', cases: 2 }], waits: [{ from: 'LOADED@1', to: 'DEPARTED@1', cases: 9, medianH: 20, p90H: 40 }], variants: [{ path: ['LOADED@1', 'DEPARTED@1'], cases: 8 }], engine: 'builtin' },
};
const check = (r: unknown) => checkJobResults(r, input);
ok('a well-formed sandbox result passes', check(good).ok, check(good).problems.join('; '));
const bad = (name: string, r: unknown, re: RegExp) => {
  const c = check(r);
  ok(name, !c.ok && c.problems.some((p) => re.test(p)), c.problems.join('; '));
};
bad('a live result is refused', { ...good, workspace: 'live' }, /only sandbox/);
bad('a result that does not say it is simulated is refused', { ...good, simulated: false }, /simulated/);
bad('a result for another input is refused', { ...good, inputNow: now - 1 }, /another input/);
bad('an unknown model is refused', { ...good, forecasts: [fc({ model: 'gpt' as never })] }, /not allowed/);
bad('an unknown series is refused', { ...good, forecasts: [fc({ series: 'lane:XX>YY' })] }, /not in the input/);
bad('the same series and model twice is refused', { ...good, forecasts: [fc(), fc()] }, /second forecast/);
bad('a week that does not follow the input is refused', { ...good, forecasts: [fc({ weeks: fc().weeks.map((w) => w + W) })] }, /week 1/);
bad('more than 8 weeks ahead is refused', { ...good, forecasts: [fc({ weeks: [...fc().weeks, last + 9 * W], point: [...fc().point, 5], lo80: [...fc().lo80, 3], hi80: [...fc().hi80, 8] })] }, /weeks ahead/);
bad('a range that does not hold its forecast is refused', { ...good, forecasts: [fc({ lo80: Array(JOB_AHEAD_W).fill(6) })] }, /range/);
bad('a figure that is not a number is refused', { ...good, forecasts: [fc({ point: [NaN, 5, 5, 5, 5, 5, 5, 5] })] }, /not a number/);
bad('a negative forecast is refused', { ...good, forecasts: [fc({ point: Array(JOB_AHEAD_W).fill(-1), lo80: Array(JOB_AHEAD_W).fill(-2) })] }, /fewer than no/);
bad('a missing backtest error is refused', { ...good, forecasts: [fc({ backtestMae: -1 })] }, /backtest/);
bad('fitness outside 0 to 1 is refused', { ...good, conformance: { ...good.conformance, meanFitness: 1.2 } }, /fitness/);
bad('more exact cases than cases is refused', { ...good, conformance: { ...good.conformance, exact: 11 } }, /exact/);
bad('a wait whose 90th percentile is below its median is refused', { ...good, conformance: { ...good.conformance, waits: [{ from: 'a', to: 'b', cases: 5, medianH: 9, p90H: 2 }] } }, /wait/);
bad('an unknown mining engine is refused', { ...good, conformance: { ...good.conformance, engine: 'other' } }, /engine/);
bad('not an object is refused', 'nope', /not an object/);
ok('the problem list is capped', checkJobResults({ ...good, forecasts: Array.from({ length: 80 }, () => fc({ series: 'nope' })) }, input).problems.length <= 50);
done();
