import { useMemo, useState } from 'react';
import { measureShown, revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import type { ShipmentState } from '@/kernel/types';
import { MEASURE, OTHER_DEFINITIONS, buildRows, type Row } from '@/kernel/metrics';
import { FC_DIMS, FC_MEASURES, HISTORY_W, bySlice, filterForecastSlices, forecast, leanText, rangeOff, type Forecast, type ForecastSliceQueue } from '@/kernel/mforecast';
import { sources } from '@/kernel/sources';
import { bestPyJobForecasts, type PyJobRunView } from '@/kernel/pyjobs';
import { cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';

const D = 864e5;
const PAST = '#257de0';
const AHEAD = '#f47230';
const DIM_WORD: Record<string, string> = { client: 'Client', lane: 'Lane', carrier: 'Carrier' };
const wk = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Past weeks and the 8 ahead with their range; one axis, two series and a legend, values on hover. */
function Chart({ fc }: { fc: Forecast }) {
  const m = MEASURE[fc.measure];
  const W = 720,
    Hh = 190,
    L = 56,
    R = 10,
    T = 12,
    B = 26;
  const pts = [...fc.history.map((p) => ({ week: p.week, v: p.value })), ...fc.ahead.map((a) => ({ week: a.week, v: a.mid }))];
  const vals = [...fc.history.map((p) => p.value).filter((v): v is number => v != null), ...fc.ahead.flatMap((a) => [a.lo, a.hi])];
  if (!vals.length) return null;
  let lo = Math.min(...vals),
    hi = Math.max(...vals);
  if (hi === lo) (lo -= 1), (hi += 1);
  const pad = (hi - lo) * 0.08;
  lo -= pad;
  hi += pad;
  if (m.kind === 'rate') (lo = Math.max(0, lo)), (hi = Math.min(1, hi)); // a share stays between 0% and 100%
  const x = (i: number) => L + (i / Math.max(1, pts.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (Hh - T - B);
  const n = fc.history.length;
  const past = fc.history.map((p, i) => (p.value == null ? null : `${x(i)},${y(p.value)}`));
  const pathOf = (a: (string | null)[]) => a.reduce<string>((d, p, i) => (p == null ? d : `${d}${d && a[i - 1] != null ? 'L' : 'M'}${p}`), '');
  const band = fc.ahead.length ? `M${fc.ahead.map((a, i) => `${x(n + i)},${y(a.hi)}`).join('L')}L${[...fc.ahead].reverse().map((a, i) => `${x(n + fc.ahead.length - 1 - i)},${y(a.lo)}`).join('L')}Z` : '';
  const last = [...fc.history].reverse().find((p) => p.value != null);
  const aheadLine = fc.ahead.length ? `M${last ? `${x(n - 1 - [...fc.history].reverse().indexOf(last))},${y(last.value!)}L` : ''}${fc.ahead.map((a, i) => `${x(n + i)},${y(a.mid)}`).join('L')}` : '';
  return (
    <div>
      <div className="scroll-x">
      <svg width="100%" viewBox={`0 0 ${W} ${Hh}`} className="max-w-[760px] max-sm:min-w-[600px]" role="img" aria-label={`${m.name}: past weeks and forecast`}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - R} y1={y(lo + f * (hi - lo))} y2={y(lo + f * (hi - lo))} stroke="currentColor" strokeOpacity={0.08} />
            <text x={L - 6} y={y(lo + f * (hi - lo)) + 4} textAnchor="end" fontSize={10.5} fill="currentColor" fillOpacity={0.55}>
              {m.format(lo + f * (hi - lo))}
            </text>
          </g>
        ))}
        {[0, Math.floor(n / 2), n, pts.length - 1].map((i) => (
          <text key={i} x={x(i)} y={Hh - 8} textAnchor={i === pts.length - 1 ? 'end' : 'middle'} fontSize={10.5} fill="currentColor" fillOpacity={0.55}>
            {wk(pts[i].week)}
          </text>
        ))}
        <line x1={x(n - 0.5)} x2={x(n - 0.5)} y1={T} y2={Hh - B} stroke="currentColor" strokeOpacity={0.2} strokeDasharray="2 3" />
        {band ? <path d={band} fill={AHEAD} fillOpacity={0.14} /> : null}
        <path d={pathOf(past)} fill="none" stroke={PAST} strokeWidth={2} />
        {aheadLine ? <path d={aheadLine} fill="none" stroke={AHEAD} strokeWidth={2} strokeDasharray="5 3" /> : null}
        {fc.history.map((p, i) =>
          p.value == null ? null : (
            <circle key={`p${i}`} cx={x(i)} cy={y(p.value)} r={3} fill={PAST}>
              <title>
                Week of {wk(p.week)}: {m.format(p.value)} on {p.n} shipments
              </title>
            </circle>
          ),
        )}
        {fc.ahead.map((a, i) => (
          <circle key={`a${i}`} cx={x(n + i)} cy={y(a.mid)} r={3} fill={AHEAD}>
            <title>
              Week of {wk(a.week)}: {m.format(a.mid)} ({m.format(a.lo)} to {m.format(a.hi)})
            </title>
          </circle>
        ))}
      </svg>
      </div>
      <div className="flex flex-wrap gap-x-4 text-[11.5px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[2px] w-4" style={{ background: PAST }} /> Past weeks
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[2px] w-4" style={{ background: AHEAD }} /> Forecast, with its 10% to 90% range
        </span>
      </div>
    </div>
  );
}


const num1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString('en-GB');
const seriesLabel = (key: string) => (key.startsWith('lane:') ? key.slice(5).replaceAll('>', ' to ') : key.startsWith('client:') ? `Client ${key.slice(7)}` : key);

/** The nightly Python jobs beside the built-in forecast (#448): simulated, sandbox only, never replacing it. */
function PyJobsPanel({ run, builtIn }: { run: PyJobRunView | null; builtIn: Map<string, Forecast> }) {
  return (
    <div className="mt-6" data-testid="pyjobs-panel">
      <h2 className="text-section font-semibold">
        Python model, beside the built-in forecast <Def name={OTHER_DEFINITIONS.pyjobForecast.name} text={OTHER_DEFINITIONS.pyjobForecast.definition} />
      </h2>
      <p className="text-small text-amber">Simulated, sandbox only: the nightly Python jobs run on practice data. Estimates with an 80% range; the Python model does not replace the built-in forecast.</p>
      {!run ? (
        <div className="mt-2">
          <Empty title="No Python run has arrived yet">When the nightly jobs write their results into the sandbox, each lane and client will show its best Python model here, with its backtest score and range, beside the built-in forecast.</Empty>
        </div>
      ) : (
        <>
          <p className="mt-1 text-muted">
            Latest run {new Date(run.ranAt).toLocaleString('en-GB')} · engines: {run.engines.forecast.join(', ') || 'built-in'} · {run.forecasts.length} model forecasts. Backtest score is the mean absolute error on held-out weeks, in shipments a week; lower is better.
          </p>
          <table className="mt-1 w-full max-w-[1100px]" aria-label="Python volume forecasts">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Series</th>
                <th className="font-medium">Best Python model</th>
                <th className="text-right font-medium">Next week (80% range)</th>
                <th className="text-right font-medium">In 8 weeks (80% range)</th>
                <th className="text-right font-medium">Backtest score</th>
                <th className="pl-4 text-right font-medium">Built-in next week</th>
              </tr>
            </thead>
            <tbody>
              {bestPyJobForecasts(run).map((f) => {
                const b = builtIn.get(f.series);
                const last = f.point.length - 1;
                return (
                  <tr key={f.series} className="tnum border-b border-line2">
                    <td className="py-1.5">{seriesLabel(f.series)}</td>
                    <td>{f.model}</td>
                    <td className="text-right">{num1(f.point[0])} ({num1(f.lo80[0])} to {num1(f.hi80[0])})</td>
                    <td className="text-right">{num1(f.point[last])} ({num1(f.lo80[last])} to {num1(f.hi80[last])})</td>
                    <td className="text-right">{num1(f.backtestMae)} over {f.holdoutWeeks} held-out weeks</td>
                    <td className="pl-4 text-right">{b?.ahead.length ? `${num1(b.ahead[0].mid)} (${num1(b.ahead[0].lo)} to ${num1(b.ahead[0].hi)})` : 'not enough weeks'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <h3 className="mt-4 font-semibold">
            Process-mining report <Def name={OTHER_DEFINITIONS.pyjobProcessMining.name} text={OTHER_DEFINITIONS.pyjobProcessMining.definition} />
          </h3>
          <p className="mt-1">
            Simulated: {run.conformance.cases} shipments, mean fitness {Math.round(run.conformance.meanFitness * 100)}% of planned milestones in planned order, {run.conformance.exact} followed their plan exactly · engine {run.conformance.engine}
            {run.conformance.discovered ? ` · discovered model fitness ${Math.round(run.conformance.discovered.fitness * 100)}%, precision ${Math.round(run.conformance.discovered.precision * 100)}%` : ''}
          </p>
          {run.conformance.deviations.length > 0 && (
            <p className="text-muted">Commonest deviations: {run.conformance.deviations.slice(0, 5).map((d) => `${d.activity} ${d.kind.replace('_', ' ')} (${d.cases})`).join(' · ')}</p>
          )}
          {run.conformance.waits.length > 0 && (
            <p className="text-muted">Longest waits: {run.conformance.waits.slice(0, 5).map((w) => `${w.from} to ${w.to}: median ${num1(w.medianH)}h, p90 ${num1(w.p90H)}h (${w.cases})`).join(' · ')}</p>
          )}
        </>
      )}
    </div>
  );
}

/** Analytics → Forecasts (#204): the next 8 weeks of every measure, for the book and each slice. */
export function ForecastsView({ f, ships }: { f: Filter; ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const now = k.now;
  const [measure, setMeasure] = useState<string>('onTime');
  const [dim, setDim] = useState<(typeof FC_DIMS)[number]>('carrier');
  const [pick, setPick] = useState<string | null>(null);
  const [queue, setQueue] = useState<ForecastSliceQueue>('all');
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const rows: Row[] = useMemo(() => buildRows({ ...f, from: now - (HISTORY_W + 1) * 7 * D, to: now }, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), [f, now, ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  const whole = useMemo(() => forecast(rows, measure, now)!, [rows, measure, now]);
  const slices = useMemo(() => bySlice(rows, measure, dim, now), [rows, measure, dim, now]);
  const shown = pick ? (slices.find((s) => s.key === pick)?.fc ?? whole) : whole;
  const shownSlices = filterForecastSlices(slices, queue);
  const m = MEASURE[measure];
  const sim = k.workspace === 'sandbox';
  const pyRun = useMemo(() => sources.pyjobs.read(k.events, k.workspace), [k.events, k.workspace]);
  const pyBuiltIn = useMemo(() => {
    const m = new Map<string, Forecast>();
    for (const d of ['lane', 'client'] as const) for (const s of bySlice(rows, 'shipments', d, now)) m.set(`${d}:${s.key}`, s.fc);
    return m;
  }, [rows, now]);
  const covText = (fc: Forecast) => (fc.coverage && fc.coverage.n >= 5 ? `${Math.round(fc.coverage.share * 100)}% of ${fc.coverage.n} past weeks inside their range` : 'too few past weeks to check the range');
  return (
    <div className="scroll-y h-full text-body" aria-label="Forecasts">
      <PageHead
        title={<>Forecasts, next 8 weeks <Def name={OTHER_DEFINITIONS.measureForecast.name} text={OTHER_DEFINITIONS.measureForecast.definition} /></>}
        sub={
          <>
            <Intro className="" more="Coverage says how often past weeks fell inside their range: about 80% means the range can be believed.">
              The average of the last 6 weeks carried forward, with a range from how wrong the same method has been before. {f.client || f.mode ? 'The client and mode filters above apply; the date range does not.' : 'The date range above does not apply.'}
            </Intro>
            {sim && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" value={measure} onChange={(e) => (setMeasure(e.target.value), setPick(null))} aria-label="Measure">
          {FC_MEASURES.filter((id) => measureShown(k.teamKind, id)).map((id) => (
            <option key={id} value={id}>
              {MEASURE[id].name}
              {MEASURE[id].internal ? ' (internal)' : MEASURE[id].estimate ? ' (an estimate)' : ''}
            </option>
          ))}
        </select>
        <span className="text-muted">{pick ? slices.find((s) => s.key === pick)?.label : 'All shipments'}</span>
        {pick && (
          <button className="text-ai hover:underline" onClick={() => setPick(null)}>
            Show all shipments
          </button>
        )}
      </div>
      {!shown.ahead.length ? (
        <div className="mt-3">
          <Empty title="Not enough weeks to forecast">Only {shown.weeksWithValue} of the last {HISTORY_W} weeks have a value; a forecast needs 8.</Empty>
        </div>
      ) : (
        <div className="mt-3" data-testid="fc-main">
          <div className="tnum mb-1">
            Next week: <b>{m.format(shown.ahead[0].mid)}</b> ({m.format(shown.ahead[0].lo)} to {m.format(shown.ahead[0].hi)}) · in 8 weeks {m.format(shown.ahead[7].mid)} ({m.format(shown.ahead[7].lo)} to {m.format(shown.ahead[7].hi)}) · <span className={cx(rangeOff(shown) && 'text-amber')}>{covText(shown)}</span>
          </div>
          {leanText(shown) && <p className="mb-1 text-amber" data-testid="fc-lean">{leanText(shown)}</p>}
          <Chart fc={shown} />
        </div>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <h2 className="text-section font-semibold">By</h2>
        {FC_DIMS.map((d) => (
          <button key={d} onClick={() => (setDim(d), setPick(null))} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', dim === d ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {DIM_WORD[d]}
          </button>
        ))}
      </div>
      {slices.length === 0 ? (
        <p className="mt-1 text-muted">No {DIM_WORD[dim].toLowerCase()} has 8 weeks with a value yet.</p>
      ) : (
        <>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(
            [
              ['attention', 'Needs attention', 'Queue: forecast slices needing a look'],
              ['off', 'Range off', 'Queue: forecast slices whose range is off'],
              ['leaning', 'Leaning one way', 'Queue: forecast slices leaning one way'],
              ['unchecked', 'Too few to check', 'Queue: forecast slices with too few past weeks to check'],
              ['steady', 'Checked and steady', 'Queue: forecast slices checked and steady'],
              ['all', 'All slices', 'Queue: every forecast slice'],
            ] as const
          ).map(([v, label, aria]) => (
            <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted" data-testid="fc-slice-queue-count">
            {shownSlices.length} of {slices.length} shown
          </span>
        </div>
        {!shownSlices.length && <p className="mt-2 text-[12.5px] text-muted">No slices in this queue.</p>}
        <div className="overflow-x-auto">
        <table className="mt-1 w-full max-w-[1100px] max-sm:min-w-[640px]" aria-label="Forecasts by slice">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1 font-medium">{DIM_WORD[dim]}</th>
              <th className="text-right font-medium">Last 6 weeks</th>
              <th className="text-right font-medium">Next week</th>
              <th className="text-right font-medium">In 8 weeks</th>
              <th className="pl-4 font-medium">Coverage</th>
            </tr>
          </thead>
          <tbody>
            {shownSlices.slice(0, 40).map((s) => (
              <tr key={s.key} className={cx('tnum border-b border-line2', pick === s.key && 'bg-sel/40')}>
                <td className="py-1.5">
                  <button className="hover:underline" onClick={() => setPick(s.key)}>
                    {s.label}
                  </button>
                </td>
                <td className="text-right">{m.format(s.fc.ahead[0].mid)}</td>
                <td className="text-right">
                  {m.format(s.fc.ahead[0].lo)} to {m.format(s.fc.ahead[0].hi)}
                </td>
                <td className="text-right">
                  {m.format(s.fc.ahead[7].lo)} to {m.format(s.fc.ahead[7].hi)}
                </td>
                <td className={cx('pl-4', rangeOff(s.fc) && 'text-amber')}>
                  {covText(s.fc)}
                  {leanText(s.fc) && <div className="text-small text-amber">{leanText(s.fc)}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        </>
      )}
      <PyJobsPanel run={pyRun} builtIn={pyBuiltIn} />
      </div>
    </div>
  );
}
