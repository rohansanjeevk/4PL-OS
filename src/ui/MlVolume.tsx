// The ML bench's second question, shipment volume (#938): the 4 weeks after this one, on a lane, for a client or into a
// site. Counting and scoring are kernel/mlvolume.ts; the forecast is made behind the seam in kernel/mlengine.ts.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { WEEK } from '@/kernel/allocation';
import { mlEngine } from '@/kernel/mlengine';
import { rateText, VOLUME_MISS } from '@/kernel/metrics';
import { AHEAD_W, judgeVolume, METHOD_TEXT, volumeFacts, volumeSeries, type VolumeCheck, type VolumeKind, type VolumeSeries } from '@/kernel/mlvolume';
import { MIN_WEEKS, YEAR_WEEKS } from '@/kernel/work/mlets';
import type { ShipmentState } from '@/kernel/types';
import { volumeRun } from '@/kernel/mlwatch';
import { Btn, cx, Intro, PageHead, SectionHead, Stat } from './bits';
import { Def } from './Explore';
import { day } from './format';
import { KeepWatch } from './MlWatches';
import { cap, DIFFERENCE, FIELD, Foot, MissBars, Questions, seriesName, Steps, usePractice, WeekChart, type Asked } from './mlbits';

const STEPS = ['Question', 'Your data', 'Forecast', 'Result', 'Past check'] as const;
const KIND: Record<VolumeKind, { label: string; pick: string; counts: string }> = {
  lane: { label: 'A lane', pick: 'Which lane', counts: 'Shipments leaving on the lane in each week, Monday to Sunday.' },
  client: { label: 'A client', pick: 'Which client', counts: 'The client’s shipments, by the week the first leg leaves.' },
  site: { label: 'A site', pick: 'Which site', counts: 'Shipments on their way to the site, by the week they leave for it.' },
};
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const n1 = VOLUME_MISS.format;
const CHART = { label: 'Shipments a week', format: n0, unit: ' shipments' };

interface Made {
  series: VolumeSeries;
  check: VolumeCheck;
}

export function MlVolume({ ships, watches, start, ...asked }: { ships: Map<string, ShipmentState> } & Asked) {
  const k = useKernel();
  const sandbox = k.workspace === 'sandbox';
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<VolumeKind>(start?.q === 'volume' ? start.kind : 'lane');
  const [key, setKey] = useState(start?.q === 'volume' ? start.of : '');
  const [table, setTable] = useState<VolumeSeries | null>(null);
  const [out, setOut] = useState<Made | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // the week only changes on Mondays; k.now ticks every few seconds
  const today = Math.floor(k.now / 864e5) * 864e5;
  const all = useMemo(() => volumeSeries(ships.values(), kind, today), [ships, kind, today]);
  const chosen = all.find((s) => s.key === key) ?? all[0];
  const name = chosen ? seriesName(kind, chosen.key) : '';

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

  const best = out?.check.used;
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
            {watches}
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
                        {seriesName(kind, s.key)}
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
            {table.y.length > 1 && <WeekChart y={table.y} thisWeek={table.thisWeek} {...CHART} />}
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
              The bench tries a trained model beside the plain average of the last 8 weeks{table.y.length >= YEAR_WEEKS ? ' and the same week last year' : ''}, and uses the average unless another way was clearly closer on past weeks.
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
        {step >= 3 && out && <KeepWatch recipe={{ q: 'volume', kind, of: out.series.key }} run={volumeRun(out.series, out.check)} />}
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
  return 'On past weeks the trained model and the average of the last 8 weeks were about equally close, so the forecast uses the plain average.';
}

function Result({ out: { series, check }, onCheck }: { out: Made; onCheck: () => void }) {
  const f = volumeFacts(series.y);
  const best = check.used;
  const move = f.last4 - f.before4;
  return (
    <>
      <p className={cx(check.change.verdict !== 'better' && 'text-amber')}>
        {verdict(check)}{' '}
        <button type="button" className="font-medium text-ai hover:underline" onClick={onCheck}>
          See the past check
        </button>
      </p>
      <WeekChart y={series.y} thisWeek={series.thisWeek} ahead={best.ahead} {...CHART} />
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
      <MissBars rows={c.scores.map((x) => ({ label: METHOD_TEXT[x.method].label, used: x === c.used, model: x.method === 'ets', miss: x.miss }))} format={n1} />
      <p className="mt-3" data-testid="ml-verdict">
        <b>{DIFFERENCE[c.change.verdict]}.</b> {verdict(c)}
      </p>
      <h2 className="mt-5 text-section font-semibold">Did the range hold?</h2>
      <p className="mt-0.5">
        {rateText(c.used.inside, c.used.tests)} of past weeks fell inside it. It is meant to hold about 80%.{' '}
        {c.used.inside / c.used.tests < 0.7 ? 'It held less often than that, so allow for more swing than it shows.' : c.used.inside / c.used.tests > 0.9 ? 'It held more often than that, so it is on the wide side.' : ''}
      </p>
      <p className="mt-2 text-small text-muted">The plain average is used unless another way was clearly closer. The range is as wide as the misses before each date.</p>
    </>
  );
}
