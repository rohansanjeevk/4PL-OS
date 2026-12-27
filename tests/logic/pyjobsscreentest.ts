// Showing the nightly Python jobs on Forecasts (#448, browser part): the latest simulated run is read back
// through sources.pyjobs, sandbox only, with an empty state (null) when no run has arrived.
import { ok, done } from './_ok';
import { bestPyJobForecasts, jobEvents, jobWeekOf, latestPyJobRun, type JobResults } from '../../src/kernel/pyjobs';
import { sources } from '../../src/kernel/sources';
import { SOURCE_MAP } from '../../src/kernel/sourcemap';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';

const W = 7 * 864e5;
const now = Date.UTC(2026, 11, 21, 12);
const end = jobWeekOf(now);
const ahead = Array.from({ length: 8 }, (_, j) => end + j * W);
const fc = (series: string, model: 'seasonal_naive' | 'AutoETS', mae: number) => ({
  series, model, weeks: ahead, point: ahead.map(() => 3), lo80: ahead.map(() => 1), hi80: ahead.map(() => 5), backtestMae: mae, holdoutWeeks: 8,
});
const run = (ranAt: number, mae: number): JobResults => ({
  version: 1, workspace: 'sandbox', simulated: true, inputNow: now, ranAt, seconds: 12,
  engines: { forecast: ['builtin'], mining: 'builtin' },
  forecasts: [fc('lane:INNSA>DEHAM', 'seasonal_naive', mae + 1), fc('lane:INNSA>DEHAM', 'AutoETS', mae), fc('client:KES', 'AutoETS', mae + 2)],
  conformance: { cases: 10, meanFitness: 0.9, exact: 7, deviations: [{ kind: 'missing', activity: 'POD@0', cases: 2 }], waits: [{ from: 'DEP@0', to: 'ARR@0', cases: 9, medianH: 100, p90H: 200 }], variants: [], engine: 'builtin' },
});
const evs = [...jobEvents(run(now, 2), now), ...jobEvents(run(now + W, 0.5), now + W)];

ok('no run yet reads as none (the empty state)', latestPyJobRun([]) === null && sources.pyjobs.read([], 'sandbox') === null);
ok('the latest run wins, with its process report', latestPyJobRun(evs)?.ranAt === now + W && latestPyJobRun(evs)?.conformance.cases === 10);
ok('best model per series is the lowest backtest error', bestPyJobForecasts(latestPyJobRun(evs)!).map((f) => `${f.series}:${f.model}:${f.backtestMae}`).join() === 'client:KES:AutoETS:2.5,lane:INNSA>DEHAM:AutoETS:0.5');
ok('sandbox only: the live workspace reads nothing', sources.pyjobs.read(evs, 'live') === null && sources.pyjobs.simulated === true);
const bad = jobEvents(run(now + 2 * W, 0.1), now).map((e) => (e.type === 'PYJOB_FORECAST' ? { ...e, forecast: { ...e.forecast, point: e.forecast.point.map(() => 99) } } : e));
ok('a forecast outside its range is dropped, not shown (rule 7)', latestPyJobRun(bad)?.forecasts.length === 0);
const unsim = evs.map((e) => ({ ...e, simulated: false }));
ok('unsimulated events are never read', latestPyJobRun(unsim as never) === null);
ok('defined in metrics and mapped in sources', 'pyjobForecast' in OTHER_DEFINITIONS && 'pyjobProcessMining' in OTHER_DEFINITIONS && SOURCE_MAP.some((r) => r.area === 'Python forecasts and process mining' && r.kind === 'simulated' && r.seam.includes('sources.pyjobs')));
ok('definitions say simulated, sandbox and beside-not-replacing', /simulated sandbox/i.test(OTHER_DEFINITIONS.pyjobForecast.definition) && /never replaces/i.test(OTHER_DEFINITIONS.pyjobForecast.definition) && /simulated sandbox/i.test(OTHER_DEFINITIONS.pyjobProcessMining.definition));
done();
