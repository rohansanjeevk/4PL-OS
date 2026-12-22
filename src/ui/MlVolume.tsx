// The ML bench's second question, shipment volume (#938): the 4 weeks after this one, on a lane, for a client or into a
// site. Counting and scoring are kernel/mlvolume.ts; the forecast is made behind the seam in kernel/mlengine.ts.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { WEEK } from '@/kernel/allocation';
import { mlEngine } from '@/kernel/mlengine';
import { rateText, VOLUME_MISS } from '@/kernel/metrics';
import { AHEAD_W, judgeVolume, METHOD_TEXT, volumeFacts, volumeSeries, type VolumeCheck, type VolumeKind, type VolumeSeries } from '@/kernel/mlvolume';
import { MIN_WEEKS, YEAR_WEEKS } from '@/kernel/work/mlets';
import type { Mode, ShipmentState } from '@/kernel/types';
import { CLIENT, LOC, MODE_LABEL } from '@/kernel/ref';
import { Btn, cx, Intro, PageHead, SectionHead, Stat } from './bits';
import { Def } from './Explore';
import { day } from './format';
import { BAR_MODEL, BAR_SIMPLE, cap, DIFFERENCE, FIELD, Foot, Questions, Steps, usePractice, type Asked } from './mlbits';

const STEPS = ['Question', 'Your data', 'Forecast', 'Result', 'Past check'] as const;
const KIND: Record<VolumeKind, { label: string; pick: string; counts: string }> = {
  lane: { label: 'A lane', pick: 'Which lane', counts: 'Shipments leaving on the lane in each week, Monday to Sunday.' },
  client: { label: 'A client', pick: 'Which client', counts: 'The client’s shipments, by the week the first leg leaves.' },
  site: { label: 'A site', pick: 'Which site', counts: 'Shipments on their way to the site, by the week they leave for it.' },
};
const place = (id: string) => LOC[id]?.name ?? id;
const nameOf = (kind: VolumeKind, key: string) => {
  if (kind === 'client') return CLIENT[key]?.short ?? key;
  if (kind === 'site') return place(key);
  const [m, from, to] = key.split('|');
  return `${place(from)} → ${place(to)}, ${(MODE_LABEL[m as Mode] ?? m).toLowerCase()}`;
};
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const n1 = VOLUME_MISS.format;

interface Made {
  series: VolumeSeries;
  check: VolumeCheck;
}

export function MlVolume({ ships, ...asked }: { ships: Map<string, ShipmentState> } & Asked) {
  const k = useKernel();
  const sandbox = k.workspace === 'sandbox';
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<VolumeKind>('lane');
  const [key, setKey] = useState('');
  const [table, setTable] = useState<VolumeSeries | null>(null);
  const [out, setOut] = useState<Made | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // the week only changes on Mondays; k.now ticks every few seconds
  const today = Math.floor(k.now / 864e5) * 864e5;
  const all = useMemo(() => volumeSeries(ships.values(), kind, today), [ships, kind, today]);
  const chosen = all.find((s) => s.key === key) ?? all[0];
  const name = chosen ? nameOf(kind, chosen.key) : '';

  const change = (f: () => void) => {
    f();
    setTable(null);
    setOut(null);
    setNote(null);
  };
  const practice = usePractice(k, setNote, () => setTable(null));
  const look = () => {
    setTable(chosen ?? null);
    setOut(null);
    setNote(null);
    setStep(1);
  };
  const run = async () => {
    if (!table) return;
    setBusy(true);
    setNote(null);
    try {
      setOut({ series: table, check: judgeVolume(await mlEngine().volume(table.y)) });
      setStep(3);
    } catch (e) {
      setNote(`The forecast stopped: ${e instanceof Error ? e.message : 'unknown error'}. Nothing was changed.`);
    } finally {
      setBusy(false);
    }
  };

  const best = out?.check.best;
  const mid = best ? best.ahead.reduce((a, w) => a + w.mid, 0) / best.ahead.length : 0;
  const headline =
    step < 3 || !out || !best
      ? 'How many shipments should we expect?'
      : step === 3
        ? `Expect about ${n0(mid)} shipment${Math.round(mid) === 1 ? '' : 's'} a week: ${name}`
        : `Past forecasts were off by ${n1(best.miss.value!)} shipments a week on average`;
  const reach = out ? 4 : table && !table.short ? 2 : table ? 1 : 0;

  return (
    <div data-testid="ml-bench" aria-label="ML bench">
      <PageHead title={headline} eyebrow="ML bench" sub={sandbox ? <span className="text-amber">Practice data: these shipments are simulated.</span> : 'Made from this team’s own shipments. A forecast is an estimate.'} />
      <Steps steps={STEPS} at={step} reach={reach} go={setStep} />
      <div className="max-w-[1100px] px-5 py-4 text-body">
        {step === 0 && (
          <>
            <Intro more={<>The bench counts past shipments week by week and carries the pattern forward. It also makes the same forecast from past dates, so you can see how far off it would have been. It changes no other figure in the app and contacts nobody.</>}>
              Make a forecast from your own history in five short steps. The settings are already chosen; change them only if you want to. The date, client and mode filters above do not apply here.
            </Intro>
            <Questions {...asked} />
            {chosen ? (
              <div className="mt-4 grid max-w-[760px] gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
                <label className="grid gap-1">
                  <span className="font-medium">Volume for</span>
                  <select className={FIELD} value={kind} onChange={(e) => change(() => (setKind(e.target.value as VolumeKind), setKey('')))}>
                    {(Object.keys(KIND) as VolumeKind[]).map((x) => (
                      <option key={x} value={x}>
                        {KIND[x].label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid min-w-0 gap-1">
                  <span className="font-medium">{KIND[kind].pick}</span>
                  <select className={cx(FIELD, 'w-full min-w-0')} value={chosen.key} onChange={(e) => change(() => setKey(e.target.value))}>
                    {all.map((s) => (
                      <option key={s.key} value={s.key}>
                        {nameOf(kind, s.key)}
                        {s.short ? ' (short history)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : (
              <p className="mt-4 text-muted">There are no shipments to count yet.</p>
            )}
            <Foot>
              <Btn kind="solid" disabled={!chosen} onClick={look}>
                Look at the data
              </Btn>
            </Foot>
          </>
        )}

        {step === 1 && !table && (
          <Foot>
            <Btn kind="solid" onClick={look}>
              Look at the data again
            </Btn>
          </Foot>
        )}
        {step === 1 && table && (
          <>
            {table.short ? (
              <div className="rounded-card border border-line bg-raise p-4" role="status">
                <div className="text-section font-semibold">Not enough history yet</div>
                <p className="mt-1 text-muted">
                  {cap(table.short)} {k.canSimulate ? 'Add practice history to try the bench now.' : 'It fills in week by week. A busier lane, client or site may already have enough.'}
                </p>
              </div>
            ) : (
              <p>There is enough to forecast from: at least {MIN_WEEKS} complete weeks.</p>
            )}
            <div className="stat-row mt-4 overflow-hidden rounded-card border border-line bg-raise">
              <Stat label="Complete weeks" value={table.y.length} sub={table.y.length ? `${day(table.from)} to ${day(table.thisWeek - 864e5)}` : 'none yet'} />
              <Stat label="Shipments in them" value={table.total.toLocaleString('en-IN')} sub={name} />
              <Stat label="Last 8 weeks" value={table.y.length ? n1(volumeFacts(table.y).level) : '—'} sub="shipments a week on average" />
              <Stat label="Weeks with none" value={table.y.filter((v) => !v).length} sub={`of ${table.y.length}`} />
            </div>
            <p className="mt-3 text-muted">{KIND[kind].counts} This week is not finished, so it is left out, and so is the week of the first shipment.</p>
            {table.y.length > 1 && <Weeks series={table} />}
            <Foot>
              {!table.short && (
                <Btn kind="solid" onClick={() => setStep(2)}>
                  Use this data
                </Btn>
              )}
              {practice.button(!!table.short, busy)}
            </Foot>
          </>
        )}

        {step === 2 && table && (
          <>
            <p>
              The bench tries a trained model beside the plain average of the last 8 weeks{table.y.length >= YEAR_WEEKS ? ' and the same week last year' : ''}, and uses whichever was closest on past weeks.
            </p>
            <Intro className="mt-2 text-muted" more={<>{mlEngine().volumeLabel}. It chooses how much weight recent weeks get and whether to follow a trend. Each past forecast sees only the weeks before its date. The same data gives the same answer each time.</>}>
              It runs in the background on this computer and takes a moment.
            </Intro>
            <Foot>
              <Btn kind="solid" disabled={busy} onClick={run}>
                {busy ? 'Working…' : 'Make the forecast'}
              </Btn>
            </Foot>
          </>
        )}

        {step === 3 && out && <Result out={out} onCheck={() => setStep(4)} />}
        {step === 4 && out && <PastCheck c={out.check} />}
        {note && (
          <p role="status" className="mt-4 text-muted">
            {note}
          </p>
        )}
      </div>
    </div>
  );
}

/** One line on whether the trained model earned its place, the same on the result and the past check. */
function verdict(c: VolumeCheck): string {
  const v = c.change.verdict;
  if (!c.scores.some((s) => s.method === 'ets')) return 'The trained model could not follow this history, so the forecast is a simpler one.';
  if (v === 'better') return 'On past weeks the trained model was clearly closer than the average of the last 8 weeks.';
  if (v === 'worse') return 'On past weeks the average of the last 8 weeks was clearly closer than the trained model.';
  if (v === 'few') return 'There are too few past dates to say whether the trained model beats the average of the last 8 weeks.';
  return 'On past weeks the trained model and the average of the last 8 weeks were about equally close, so the plain average is just as good here.';
}

function Result({ out: { series, check }, onCheck }: { out: Made; onCheck: () => void }) {
  const f = volumeFacts(series.y);
  const best = check.best;
  const move = f.last4 - f.before4;
  return (
    <>
      <p className={cx(check.change.verdict !== 'better' && 'text-amber')}>
        {verdict(check)}{' '}
        <button type="button" className="font-medium text-ai hover:underline" onClick={onCheck}>
          See the past check
        </button>
      </p>
      <Weeks series={series} ahead={best.ahead} />
      <div className="scroll-x mt-3">
        <table className="w-full max-w-[760px]" aria-label="Forecast by week">
          <thead>
            <tr className="border-b border-line text-left text-small text-muted">
              <th className="py-1.5 font-medium">Week of</th>
              <th className="text-right font-medium">Expected</th>
              <th className="text-right font-medium">Likely range</th>
              <th className="text-right font-medium">Already booked</th>
            </tr>
          </thead>
          <tbody>
            {best.ahead.map((w, i) => (
              <tr key={i} className="tnum border-b border-line2">
                <td className="py-1.5">{day(series.thisWeek + (i + 1) * WEEK)}</td>
                <td className="text-right font-medium">{n0(w.mid)}</td>
                <td className="text-right">
                  {n0(w.lo)} to {n0(w.hi)}
                </td>
                <td className="text-right">{series.booked[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-small text-muted">
        Expected is an estimate from {METHOD_TEXT[best.method].plain}. The range is meant to hold 8 weeks in 10; in the past check it held {best.inside} of {best.tests}. Booked shipments are part of the expected number, not on top of it.
      </p>
      <SectionHead className="mt-3 !px-0" title="What it rests on" />
      <ul className="grid gap-1" aria-label="What the forecast rests on">
        <li>
          <b>Recent level.</b> {n1(f.level)} shipments a week over the last 8 weeks.
        </li>
        <li>
          <b>Direction.</b> {Math.abs(move) < 0.05 ? `The last 4 weeks were level with the 4 before (${n1(f.last4)} a week).` : `The last 4 weeks averaged ${n1(f.last4)}, ${move > 0 ? 'up' : 'down'} from ${n1(f.before4)} in the 4 before. With so few weeks this can be chance.`}
        </li>
        <li>
          <b>Swing.</b> Single weeks ran from {f.low} to {f.high}, which is why the range is as wide as it is.
        </li>
      </ul>
    </>
  );
}

function PastCheck({ c }: { c: VolumeCheck }) {
  const top = Math.max(...c.scores.map((s) => s.miss.value!), 0.1);
  return (
    <>
      <p>
        The same forecast was made again from {c.made} past dates, one a week, seeing only the weeks before each. Every one looked {AHEAD_W} weeks ahead, as today’s does.
      </p>
      <h2 className="mt-4 text-section font-semibold">
        How far off it was
        <Def name={VOLUME_MISS.name} text={VOLUME_MISS.definition} />
      </h2>
      <p className="text-small text-muted">Average miss, shipments a week. Shorter is better.</p>
      <div className="mt-2 grid max-w-[860px] gap-2" role="list" aria-label="Average miss of each way of forecasting">
        {c.scores.map((s) => (
          <div key={s.method} role="listitem" className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-[210px_minmax(0,1fr)_190px] sm:items-center">
            <span>
              {METHOD_TEXT[s.method].label}
              {s === c.best && <span className="text-muted"> (used)</span>}
            </span>
            <span className="h-3.5 rounded-label bg-sel">
              <span className="block h-full rounded-label" style={{ width: `${(s.miss.value! / top) * 100}%`, background: s.method === 'ets' ? BAR_MODEL : BAR_SIMPLE }} />
            </span>
            <span className="tnum sm:text-right">
              <b>{n1(s.miss.value!)}</b> (likely {n1(s.miss.lo!)} to {n1(s.miss.hi!)})
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3" data-testid="ml-verdict">
        <b>{DIFFERENCE[c.change.verdict]}.</b> {verdict(c)}
      </p>
      <h2 className="mt-5 text-section font-semibold">Did the range hold?</h2>
      <p className="mt-0.5">
        {rateText(c.best.inside, c.best.tests)} of past weeks fell inside it. It is meant to hold about 80%.{' '}
        {c.best.inside / c.best.tests < 0.7 ? 'It held less often than that, so allow for more swing than it shows.' : c.best.inside / c.best.tests > 0.9 ? 'It held more often than that, so it is on the wide side.' : ''}
      </p>
      <p className="mt-2 text-small text-muted">The way used is the one that did best on these same weeks, so expect the next miss to be a little larger.</p>
    </>
  );
}

/** Past weeks, and the weeks ahead with their range. This week is under way, so there is a gap for it. */
function Weeks({ series, ahead }: { series: VolumeSeries; ahead?: VolumeCheck['best']['ahead'] }) {
  const y0 = series.y.slice(-52);
  const from = series.thisWeek - y0.length * WEEK;
  const W = 760,
    H = 190,
    L = 34,
    R = 10,
    T = 12,
    B = 24;
  const n = y0.length + (ahead ? 1 + ahead.length : 0);
  const max = Math.max(1, ...y0, ...(ahead ?? []).map((w) => w.hi));
  const x = (i: number) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const at = y0.length + 1; // where the weeks ahead start
  const line = (p: [number, number][]) => p.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join('');
  const ticks = [0, Math.floor(y0.length / 2), ...(ahead ? [at] : []), n - 1].filter((v, i, a) => a.indexOf(v) === i);
  const wk = (i: number) => day(from + i * WEEK);
  return (
    <figure className="mt-3 max-w-[760px]">
      {/* on a phone the chart is wider than the screen: open it at the newest weeks */}
      <div className="scroll-x" ref={(el) => void (el && (el.scrollLeft = el.scrollWidth))}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-sm:min-w-[600px]" role="img" aria-label={ahead ? 'Shipments a week: past weeks and the forecast' : 'Shipments a week'}>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(f * max)} y2={y(f * max)} stroke="currentColor" strokeOpacity={f ? 0.08 : 0.2} />
              <text x={L - 6} y={y(f * max) + 4} textAnchor="end" fontSize={11} fill="currentColor" fillOpacity={0.6}>
                {f * max >= 10 || f * max === Math.round(f * max) ? Math.round(f * max) : (f * max).toFixed(1)}
              </text>
            </g>
          ))}
          {ticks.map((i) => (
            <text key={i} x={x(i)} y={H - 6} textAnchor={i === n - 1 ? 'end' : i ? 'middle' : 'start'} fontSize={11} fill="currentColor" fillOpacity={0.6}>
              {wk(i)}
            </text>
          ))}
          {ahead && <path d={`${line([...ahead.map((w, i) => [x(at + i), y(w.hi)] as [number, number]), ...ahead.map((w, i) => [x(at + i), y(w.lo)] as [number, number]).reverse()])}Z`} fill={BAR_SIMPLE} fillOpacity={0.15} />}
          <path d={line(y0.map((v, i) => [x(i), y(v)]))} fill="none" stroke={BAR_MODEL} strokeWidth={2} />
          {ahead && <path d={line(ahead.map((w, i) => [x(at + i), y(w.mid)]))} fill="none" stroke={BAR_SIMPLE} strokeWidth={2} />}
          {y0.map((v, i) => (
            <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={BAR_MODEL} fillOpacity={0.01}>
              <title>{`Week of ${wk(i)}: ${v} shipments`}</title>
            </circle>
          ))}
          {ahead?.map((w, i) => (
            <circle key={`a${i}`} cx={x(at + i)} cy={y(w.mid)} r={4} fill={BAR_SIMPLE}>
              <title>{`Week of ${wk(at + i)}: about ${n0(w.mid)}, likely ${n0(w.lo)} to ${n0(w.hi)}`}</title>
            </circle>
          ))}
        </svg>
      </div>
      {ahead && (
        <figcaption className="flex flex-wrap gap-x-4 text-small text-muted">
          <span>
            <span className="mr-1.5 inline-block h-[2px] w-4 align-middle" style={{ background: BAR_MODEL }} />
            Past weeks
          </span>
          <span>
            <span className="mr-1.5 inline-block h-[2px] w-4 align-middle" style={{ background: BAR_SIMPLE }} />
            Forecast, with its likely range
          </span>
        </figcaption>
      )}
    </figure>
  );
}
