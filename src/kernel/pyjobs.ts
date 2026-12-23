// Batch Python jobs (#448, the part without secrets): stronger volume forecasts and process mining, run outside the
// page on sandbox data only. This file is the contract between the app and the jobs in `jobs/python/`:
//
//   input     buildJobInput(): weekly shipment counts per lane (origin to destination) and per client over the last
//             26 complete weeks, and the milestone log (one row per actual milestone: shipment, milestone, leg, time)
//             with each shipment's planned milestone order. Built from the sandbox's simulated shipments and marked
//             simulated; it refuses the live workspace and any shipment with an event written there (rules 6, 8)
//   results   what the jobs write (jobs/python/run.py): for each series, one forecast per model for the next weeks
//             with an 80% range and the model's error on the last held-out weeks; and a process report: how closely
//             each shipment followed its planned milestone order, the commonest deviations, and where the waiting is
//   checks    checkJobResults(): what an ingest function must refuse before anything is written: a live or
//             unsimulated result, an unknown model or series, a week that is not ahead of the input, a range that
//             does not hold its forecast, a figure that is not finite, too many rows. The code session's ingest
//             function (with its own job secret) will run these checks and write the results as events; nothing
//             here writes anything
//
// Forecasts are estimates and say so (rule 10); a job's model replaces the built-in forecast (mforecast.ts) only once
// the gain is shown to be real on screen, through metrics.ts and change() (rule 9). That screen work comes with the
// ingest function.
import type { ShipmentState } from './types';
import type { Workspace } from './work';
import type { FamilyId } from './eventfamily';
import { D } from './ids';

export const JOB_VERSION = 1;
export const JOB_HISTORY_W = 26;
export const JOB_AHEAD_W = 8;
export const JOB_HOLDOUT_W = 8;
/** a series needs at least this many shipments over its history to be forecast */
export const JOB_MIN_SERIES_TOTAL = 20;
export const JOB_MAX_SERIES = 200;
export const JOB_MAX_LOG = 60_000;
/** the models the jobs may report: the built-in fallbacks first, then the optional libraries */
export const JOB_MODELS = ['seasonal_naive', 'mean6', 'holt_damped', 'AutoETS', 'AutoARIMA', 'SeasonalNaive'] as const;
export type JobModel = (typeof JOB_MODELS)[number];
export const JOB_MINING_ENGINES = ['builtin', 'pm4py'] as const;

const W = 7 * D;
/** Monday 00:00 UTC of the week holding `t` (the same weeks as mforecast.ts). */
export const jobWeekOf = (t: number) => {
  const d = Math.floor(t / D) * D;
  return d - ((new Date(d).getUTCDay() + 6) % 7) * D;
};

export interface JobSeries {
  key: string; // 'lane:INNSA>DEHAM' or 'client:KES'
  kind: 'lane' | 'client';
  label: string;
  /** Monday 00:00 UTC of each week, oldest first */
  weeks: number[];
  /** shipments that started that week */
  values: number[];
}
export interface JobLogRow {
  case: string;
  activity: string;
  leg: number;
  at: number;
}
export interface JobInput {
  version: number;
  workspace: 'sandbox';
  simulated: true;
  note: string;
  now: number;
  series: JobSeries[];
  log: JobLogRow[];
  /** each shipment's planned milestones, in planned order */
  planned: Record<string, string[]>;
}

export const JOB_NOTE = 'Simulated sandbox data from the 4PL OS simulator. Not real shipments; forecasts are estimates.';

const isLiveShipment = (s: ShipmentState) => s.events.some((e) => e.ws === 'live');

/** The jobs' input from the sandbox's shipments. Throws for the live workspace or a shipment written there. */
export function buildJobInput(ships: readonly ShipmentState[], o: { now: number; workspace: Workspace }): JobInput {
  if (o.workspace !== 'sandbox') throw new Error('The Python jobs run on sandbox data only for now.');
  if (ships.some(isLiveShipment)) throw new Error('A shipment from the live workspace cannot go into a sandbox job.');
  const end = jobWeekOf(o.now); // the current week is incomplete and left out
  const start = end - JOB_HISTORY_W * W;
  const weeks = Array.from({ length: JOB_HISTORY_W }, (_, i) => start + i * W);
  const counts = new Map<string, { kind: 'lane' | 'client'; label: string; values: number[] }>();
  const add = (key: string, kind: 'lane' | 'client', label: string, i: number) => {
    const c = counts.get(key) ?? counts.set(key, { kind, label, values: weeks.map(() => 0) }).get(key)!;
    c.values[i]++;
  };
  const log: JobLogRow[] = [];
  const planned: Record<string, string[]> = {};
  for (const s of ships) {
    const legs = s.plan.legs;
    const first = legs[0]?.milestones[0]?.plannedAt ?? s.createdAt;
    const w = jobWeekOf(first);
    if (w >= start && w < end) {
      const i = (w - start) / W;
      add(`lane:${s.plan.origin}>${s.plan.destination}`, 'lane', `${s.plan.origin} to ${s.plan.destination}`, i);
      add(`client:${s.plan.clientId}`, 'client', s.plan.clientId, i);
    }
    // only finished milestones before now, as the mining reads them
    const acts = s.events.filter((e) => e.type === 'MILESTONE' && e.classifier === 'ACT' && e.at < o.now);
    if (!acts.length) continue;
    planned[s.id] = legs.flatMap((l) => l.milestones.map((m) => `${m.code}@${l.seq}`));
    for (const e of acts) if (e.type === 'MILESTONE') log.push({ case: s.id, activity: `${e.code}@${e.legSeq}`, leg: e.legSeq, at: e.at });
  }
  const series = [...counts.entries()]
    .map(([key, c]) => ({ key, kind: c.kind, label: c.label, weeks, values: c.values }))
    .filter((x) => x.values.reduce((a, b) => a + b, 0) >= JOB_MIN_SERIES_TOTAL)
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(0, JOB_MAX_SERIES);
  log.sort((a, b) => a.case.localeCompare(b.case) || a.at - b.at || a.activity.localeCompare(b.activity));
  if (log.length > JOB_MAX_LOG) {
    // keep whole shipments, in case order, up to the cap
    const per = new Map<string, number>();
    for (const r of log) per.set(r.case, (per.get(r.case) ?? 0) + 1);
    const keep = new Set<string>();
    let n = 0;
    for (const [id, k] of per) if (n + k <= JOB_MAX_LOG) (keep.add(id), (n += k));
    for (const id of Object.keys(planned)) if (!keep.has(id)) delete planned[id];
    return { version: JOB_VERSION, workspace: 'sandbox', simulated: true, note: JOB_NOTE, now: o.now, series, log: log.filter((r) => keep.has(r.case)), planned };
  }
  return { version: JOB_VERSION, workspace: 'sandbox', simulated: true, note: JOB_NOTE, now: o.now, series, log, planned };
}

export interface JobForecast {
  series: string;
  model: JobModel;
  /** Monday 00:00 UTC of each week ahead, the first after the input's last week */
  weeks: number[];
  point: number[];
  lo80: number[];
  hi80: number[];
  /** mean absolute error over the held-out weeks, fitted without them */
  backtestMae: number;
  holdoutWeeks: number;
}
export interface JobConformance {
  cases: number;
  /** mean share of each shipment's planned milestones seen in planned order, 0 to 1 */
  meanFitness: number;
  /** shipments that followed their plan exactly (every planned milestone so far, in order, nothing else) */
  exact: number;
  deviations: { kind: 'missing' | 'out_of_order' | 'unplanned'; activity: string; cases: number }[];
  /** waiting between one milestone and the next, the longest first */
  waits: { from: string; to: string; cases: number; medianH: number; p90H: number }[];
  variants: { path: string[]; cases: number }[];
  engine: (typeof JOB_MINING_ENGINES)[number];
  /** from PM4Py's discovered model, where it ran */
  discovered?: { fitness: number; precision: number };
}
export interface JobResults {
  version: number;
  workspace: 'sandbox';
  simulated: true;
  inputNow: number;
  ranAt: number;
  engines: { forecast: string[]; mining: string };
  forecasts: JobForecast[];
  conformance: JobConformance;
  seconds: number;
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const shortStr = (x: unknown, max = 200): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;
const MAX_FORECASTS = JOB_MAX_SERIES * JOB_MODELS.length;

/**
 * The checks an ingest function runs before writing a job's results (none of it writes). `input` is the input the
 * job was given: every forecast must belong to one of its series and start the week after its last week.
 */
export function checkJobResults(raw: unknown, input: Pick<JobInput, 'now' | 'series' | 'workspace'>): { ok: boolean; problems: string[]; results?: JobResults } {
  const problems: string[] = [];
  const no = (p: string) => (problems.length < 50 && problems.push(p), false);
  if (!isObj(raw)) return { ok: false, problems: ['the results are not an object'] };
  if (raw.version !== JOB_VERSION) no(`version ${String(raw.version)} is not ${JOB_VERSION}`);
  if (raw.workspace !== 'sandbox' || input.workspace !== 'sandbox') no('only sandbox results are accepted for now');
  if (raw.simulated !== true) no('the results must say they are simulated');
  if (raw.inputNow !== input.now) no('the results are for another input');
  if (!finite(raw.ranAt) || !finite(raw.seconds) || (raw.seconds as number) < 0) no('the run time is missing');
  const series = new Map(input.series.map((s) => [s.key, s]));
  const fcs = Array.isArray(raw.forecasts) ? raw.forecasts : (no('forecasts is not a list'), []);
  if (fcs.length > MAX_FORECASTS) no(`${fcs.length} forecasts: at most ${MAX_FORECASTS}`);
  const seen = new Set<string>();
  for (const [i, f] of fcs.slice(0, MAX_FORECASTS).entries()) {
    const at = `forecast ${i + 1}`;
    if (!isObj(f)) { no(`${at} is not an object`); continue; }
    const s = typeof f.series === 'string' ? series.get(f.series) : undefined;
    if (!s) { no(`${at}: series ${String(f.series)} is not in the input`); continue; }
    if (!(JOB_MODELS as readonly unknown[]).includes(f.model)) no(`${at}: model ${String(f.model)} is not allowed`);
    const id = `${f.series}|${String(f.model)}`;
    if (seen.has(id)) no(`${at}: a second forecast for ${id}`);
    seen.add(id);
    const weeks = f.weeks, point = f.point, lo = f.lo80, hi = f.hi80;
    if (!Array.isArray(weeks) || !Array.isArray(point) || !Array.isArray(lo) || !Array.isArray(hi)) { no(`${at}: weeks, point, lo80 and hi80 must be lists`); continue; }
    const n = weeks.length;
    if (n < 1 || n > JOB_AHEAD_W) no(`${at}: ${n} weeks ahead, 1 to ${JOB_AHEAD_W} allowed`);
    if (point.length !== n || lo.length !== n || hi.length !== n) no(`${at}: the lists differ in length`);
    const last = s.weeks[s.weeks.length - 1];
    weeks.forEach((w, j) => { if (w !== last + (j + 1) * W) no(`${at}: week ${j + 1} is not the ${j + 1}${j ? 'th' : 'st'} week after the input`); });
    for (let j = 0; j < Math.min(n, point.length, lo.length, hi.length); j++) {
      const [p, l, h] = [point[j], lo[j], hi[j]];
      if (!finite(p) || !finite(l) || !finite(h)) { no(`${at}: week ${j + 1} has a figure that is not a number`); continue; }
      if (l < 0 || p < 0) no(`${at}: week ${j + 1} forecasts fewer than no shipments`);
      if (!(l <= p && p <= h)) no(`${at}: week ${j + 1}'s range does not hold its forecast`);
    }
    if (!finite(f.backtestMae) || (f.backtestMae as number) < 0) no(`${at}: the backtest error is missing`);
    if (!Number.isInteger(f.holdoutWeeks) || (f.holdoutWeeks as number) < 1 || (f.holdoutWeeks as number) > JOB_HOLDOUT_W) no(`${at}: held-out weeks must be 1 to ${JOB_HOLDOUT_W}`);
  }
  const c = raw.conformance;
  if (!isObj(c)) no('the process report is missing');
  else {
    if (!Number.isInteger(c.cases) || (c.cases as number) < 0) no('the process report has no case count');
    if (!finite(c.meanFitness) || (c.meanFitness as number) < 0 || (c.meanFitness as number) > 1) no('fitness must be between 0 and 1');
    if (!Number.isInteger(c.exact) || (c.exact as number) < 0 || (c.exact as number) > (c.cases as number)) no('exact cases must be between 0 and the case count');
    if (!(JOB_MINING_ENGINES as readonly unknown[]).includes(c.engine)) no(`mining engine ${String(c.engine)} is not allowed`);
    const list = (k: string, max: number) => (Array.isArray(c[k]) && (c[k] as unknown[]).length <= max ? (c[k] as unknown[]) : (no(`${k} must be a list of at most ${max}`), []));
    for (const d of list('deviations', 50)) if (!isObj(d) || !['missing', 'out_of_order', 'unplanned'].includes(d.kind as string) || !shortStr(d.activity, 60) || !Number.isInteger(d.cases)) no('a deviation is malformed');
    for (const w of list('waits', 50)) if (!isObj(w) || !shortStr(w.from, 60) || !shortStr(w.to, 60) || !Number.isInteger(w.cases) || !finite(w.medianH) || !finite(w.p90H) || (w.medianH as number) < 0 || (w.p90H as number) < (w.medianH as number)) no('a wait is malformed');
    for (const v of list('variants', 20)) if (!isObj(v) || !Array.isArray(v.path) || v.path.length > 60 || !v.path.every((a) => shortStr(a, 60)) || !Number.isInteger(v.cases)) no('a variant is malformed');
    if (c.discovered !== undefined) {
      const d = c.discovered;
      if (!isObj(d) || !finite(d.fitness) || !finite(d.precision) || d.fitness < 0 || d.fitness > 1 || d.precision < 0 || d.precision > 1) no('the discovered model scores must be between 0 and 1');
    }
  }
  const e = raw.engines;
  if (!isObj(e) || !Array.isArray(e.forecast) || !e.forecast.every((x) => shortStr(x, 40)) || !shortStr(e.mining, 40)) no('the engines are not named');
  return problems.length ? { ok: false, problems } : { ok: true, problems, results: raw as unknown as JobResults };
}

// ---- results as events (#448 part two: the ingest function, server/pyjobs) ----------------------------------
//
// A checked run becomes events in the sandbox workspace (no `ws`, rule 6), each marked simulated (rule 8): one
// PYJOB_FORECAST per series and model, and one PYJOB_RUN with the process report and what ran. Ids come from the run
// (its input's time and when it ran), so sending the same results twice writes nothing new.

export type PyJobEvent =
  | { type: 'PYJOB_FORECAST'; run: string; simulated: true; forecast: JobForecast }
  | { type: 'PYJOB_RUN'; run: string; simulated: true; note: string; inputNow: number; ranAt: number; seconds: number; engines: JobResults['engines']; forecasts: number; conformance: JobConformance };

/** Security-pack family of each PyJobEvent event: forecasts and process reports sit with the other planning work. */
export const PYJOB_EVENT_FAMILY: Record<PyJobEvent['type'], FamilyId> = {
  PYJOB_FORECAST: 'automation',
  PYJOB_RUN: 'automation',
};

export const PYJOB_AGG = '_pyjobs';

/** The id of one run of the jobs, from its input and when it ran. */
export const jobRunId = (r: Pick<JobResults, 'inputNow' | 'ranAt'>) => `pyj_${Math.round(r.inputNow)}_${Math.round(r.ranAt)}`;

/** The events for results that passed checkJobResults. `now` is when they were received. */
export function jobEvents(r: JobResults, now: number): (PyJobEvent & { id: string; aggregateId: string; shipmentId: string; occurredAt: number; recordedAt: number; source: 'system'; actor: string })[] {
  const run = jobRunId(r);
  const base = (id: string) => ({ id, aggregateId: PYJOB_AGG, shipmentId: PYJOB_AGG, occurredAt: r.ranAt, recordedAt: now, source: 'system' as const, actor: 'pyjobs' });
  const fcs = [...r.forecasts].sort((a, b) => a.series.localeCompare(b.series) || a.model.localeCompare(b.model));
  return [
    ...fcs.map((f, i) => ({ ...base(`${run}_f${i}`), type: 'PYJOB_FORECAST' as const, run, simulated: true as const, forecast: f })),
    { ...base(`${run}_run`), type: 'PYJOB_RUN' as const, run, simulated: true as const, note: JOB_NOTE, inputNow: r.inputNow, ranAt: r.ranAt, seconds: r.seconds, engines: r.engines, forecasts: fcs.length, conformance: r.conformance },
  ];
}

// ---- reading a run back for the Forecasts screen (#448, browser part) ------------------------------------------
//
// The latest PYJOB_RUN and its PYJOB_FORECAST events, or null when no run has arrived. Only events marked
// simulated are read, and a forecast whose figures are not finite, whose range does not hold its point, or whose
// model is unknown is dropped rather than shown (rule 7). This never replaces the built-in forecast (rule 9):
// the screen shows the two beside each other with their backtest scores.

export interface PyJobRunView {
  run: string;
  simulated: true;
  note: string;
  inputNow: number;
  ranAt: number;
  engines: JobResults['engines'];
  /** every model for every series in the run, series then backtest error (best first within a series) */
  forecasts: JobForecast[];
  conformance: JobConformance;
}

const okForecast = (f: unknown): f is JobForecast => {
  if (!isObj(f) || !shortStr(f.series) || !(JOB_MODELS as readonly string[]).includes(f.model as string)) return false;
  const arr = (x: unknown): x is number[] => Array.isArray(x) && x.length > 0 && x.every(finite);
  return (
    arr(f.weeks) && arr(f.point) && arr(f.lo80) && arr(f.hi80) &&
    f.point.length === f.weeks.length && f.lo80.length === f.weeks.length && f.hi80.length === f.weeks.length &&
    f.point.every((p, i) => (f.lo80 as number[])[i] <= p && p <= (f.hi80 as number[])[i]) &&
    finite(f.backtestMae) && f.backtestMae >= 0 && finite(f.holdoutWeeks) && f.holdoutWeeks > 0
  );
};

/** The newest simulated run in the log, with its forecasts; null when none has arrived. */
export function latestPyJobRun(events: readonly { type: string }[]): PyJobRunView | null {
  let best: Extract<PyJobEvent, { type: 'PYJOB_RUN' }> | null = null;
  for (const e of events) {
    const r = e as Extract<PyJobEvent, { type: 'PYJOB_RUN' }>;
    if (r.type !== 'PYJOB_RUN' || r.simulated !== true || !shortStr(r.run) || !finite(r.ranAt) || !isObj(r.conformance)) continue;
    if (!best || r.ranAt > best.ranAt) best = r;
  }
  if (!best) return null;
  const forecasts = events
    .map((e) => e as Extract<PyJobEvent, { type: 'PYJOB_FORECAST' }>)
    .filter((e) => e.type === 'PYJOB_FORECAST' && e.simulated === true && e.run === best!.run && okForecast(e.forecast))
    .map((e) => e.forecast)
    .sort((a, b) => a.series.localeCompare(b.series) || a.backtestMae - b.backtestMae || a.model.localeCompare(b.model));
  return { run: best.run, simulated: true, note: best.note, inputNow: best.inputNow, ranAt: best.ranAt, engines: best.engines, forecasts, conformance: best.conformance };
}

/** The best-scoring model per series (lowest held-out backtest error), series order kept. */
export function bestPyJobForecasts(run: PyJobRunView): JobForecast[] {
  const seen = new Set<string>();
  return run.forecasts.filter((f) => !seen.has(f.series) && (seen.add(f.series), true));
}
