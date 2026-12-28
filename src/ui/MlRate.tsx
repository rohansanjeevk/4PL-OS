// The ML bench's fourth question, carrier rates (#941): what a lane is likely to cost per unit over the 4 weeks after
// this one. The weekly prices and the scoring are kernel/mlrate.ts; the forecast is made behind the seam in
// kernel/mlengine.ts. Internal only, like everything else about what carriers charge.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { WEEK } from '@/kernel/allocation';
import { aboutRate } from '@/kernel/intl';
import { mlEngine } from '@/kernel/mlengine';
import { RATE_MISS } from '@/kernel/metrics';
import { judgeRate, MIN_PRICED, rateJob, rateSeries, RATE_WAY, type RateCheck, type RateSeries } from '@/kernel/mlrate';
import { collectPrices, SERIES_LABEL, unitText } from '@/kernel/ownindex';
import type { ShipmentState } from '@/kernel/types';
import { rateRun } from '@/kernel/mlwatch';
import { Btn, cx, Intro, PageHead, Stat } from './bits';
import { Def } from './Explore';
import { day } from './format';
import { KeepWatch } from './MlWatches';
import { DIFFERENCE, FIELD, Foot, MissBars, Questions, rateName, Steps, WeekChart, type Asked } from './mlbits';

const STEPS = ['Question', 'Your data', 'Forecast', 'Result', 'Past check'] as const;
const inr = (v: number) => aboutRate(v, 'INR'); // every figure here is a price per unit
const CHART = { label: 'Middle price a week', format: inr, zero: false };

export function MlRate({ ships, watches, start, ...asked }: { ships: Map<string, ShipmentState> } & Asked) {
  const k = useKernel();
  const [step, setStep] = useState(0);
  const [key, setKey] = useState(start?.q === 'rate' ? start.of : '');
  const [table, setTable] = useState<RateSeries | null>(null);
  const [out, setOut] = useState<{ series: RateSeries; check: RateCheck } | null>(null);
  const [busy, setBusy] = useState<'prices' | 'run' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // the week only changes on Mondays; k.now ticks every few seconds
  const today = Math.floor(k.now / 864e5) * 864e5;
  const all = useMemo(() => rateSeries(collectPrices({ rfqs: k.rfqs.values(), loads: k.loads.values(), invoices: k.invoices, shipments: ships }), today), [k.rfqs, k.loads, k.invoices, ships, today]);
  const chosen = all.find((s) => s.key === key) ?? all[0];

  const clear = () => {
    setTable(null);
    setOut(null);
    setNote(null);
  };
  const look = () => {
    clear();
    setTable(chosen ?? null);
    setStep(1);
  };
  const addPrices = async () => {
    setBusy('prices');
    clear();
    try {
      await k.addPracticePrices();
      setNote('Practice prices added: 28 weeks of simulated bids on two road lanes. One was made to rise steadily, the other to stay level.');
      setKey('');
      setStep(0);
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The practice prices could not be added.');
    } finally {
      setBusy(null);
    }
  };
  const run = async () => {
    if (!table) return;
    setBusy('run');
    setNote(null);
    try {
      const [fit] = await mlEngine().series([rateJob(table)]);
      setOut({ series: table, check: judgeRate(table, fit) });
      setStep(3);
    } catch (e) {
      setNote(`The forecast stopped: ${e instanceof Error ? e.message : 'unknown error'}. Nothing was changed.`);
    } finally {
      setBusy(null);
    }
  };

  const mid = out ? out.check.ahead.reduce((a, w) => a + w.mid, 0) / out.check.ahead.length : 0;
  const headline = step < 3 || !out ? 'What will this lane cost?' : step === 3 ? `Expect about ${inr(mid)} per ${unitText(out.series.unit)}` : `Past forecasts were off by ${RATE_MISS.format(out.check.used.miss.value!)} of the price on average`;
  const reach = out ? 4 : table && !table.short ? 2 : table ? 1 : 0;
  const practice = k.canSimulate ? (
    <Btn kind={table?.short || !chosen ? 'solid' : 'line'} disabled={busy !== null || !k.canWrite} onClick={addPrices}>
      {busy === 'prices' ? 'Adding practice prices…' : 'Add practice prices'}
    </Btn>
  ) : null;

  return (
    <div data-testid="ml-bench" aria-label="ML bench">
      <PageHead title={headline} eyebrow="ML bench" sub={k.workspace === 'sandbox' ? <span className="text-amber">Practice data: these prices are simulated.</span> : 'From this team’s own prices. Internal: never shown to a client.'} />
      <Steps steps={STEPS} at={step} reach={reach} go={setStep} />
      <div className="max-w-[1100px] px-5 py-4 text-body">
        {step === 0 && (
          <>
            {watches}
            <Intro more={<>The bench takes the middle price of each week on a lane, as Own index shows it, and carries the pattern forward. It also makes the same forecast from past dates, so you can see how far off it would have been. It sends no tender and changes no rate card.</>}>
              Forecast a lane’s price in five short steps. The settings are already chosen. The date, client and mode filters above do not apply here.
            </Intro>
            <Questions {...asked} />
            {chosen ? (
              <label className="mt-4 grid max-w-[760px] gap-1">
                <span className="font-medium">Which lane and price</span>
                <select className={cx(FIELD, 'w-full min-w-0')} value={chosen.key} onChange={(e) => (clear(), setKey(e.target.value))}>
                  {all.map((s) => (
                    <option key={s.key} value={s.key}>
                      {rateName(s.key)}
                      {s.short ? ' (too few prices)' : ''}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="mt-4 text-muted">There are no prices yet. They come from lane tender bids, load tenders a carrier accepted, and carrier invoices approved in Freight audit.</p>
            )}
            <Foot>
              {chosen && (
                <Btn kind="solid" onClick={look}>
                  Look at the data
                </Btn>
              )}
              {(!chosen || chosen.short) && practice}
            </Foot>
          </>
        )}

        {step === 1 && table && (
          <>
            {table.short ? (
              <div className="rounded-card border border-line bg-raise p-4" role="status">
                <div className="text-section font-semibold">Not enough prices yet</div>
                <p className="mt-1 text-muted">
                  {table.short} {k.canSimulate ? 'Add practice prices to try the bench now.' : 'It fills in as bids, accepted tenders and approved invoices arrive. A busier lane may already have enough.'}
                </p>
              </div>
            ) : (
              <p>There is enough to forecast from: at least {MIN_PRICED} weeks with enough prices.</p>
            )}
            <div className="stat-row mt-4 overflow-hidden rounded-card border border-line bg-raise">
              <Stat label="Weeks with enough prices" value={table.priced} sub={`of ${table.y.length} complete week${table.y.length === 1 ? '' : 's'}`} />
              <Stat label="Prices" value={table.prices.toLocaleString('en-IN')} sub={SERIES_LABEL[table.series].toLowerCase()} />
              <Stat label="Latest week’s price" value={table.priced ? inr([...table.y].reverse().find((v) => v != null)!) : '—'} sub={`per ${unitText(table.unit)}`} />
            </div>
            <p className="mt-3 text-muted">{rateName(table.key)}. Each week is the middle price, and counts when it has 3 prices from 2 carriers. A week without is a gap: it is not filled in and not scored. This week is not finished, so it is left out.</p>
            {table.priced > 1 && <WeekChart y={table.y} thisWeek={table.thisWeek} {...CHART} />}
            <Foot>
              {!table.short && (
                <Btn kind="solid" onClick={() => setStep(2)}>
                  Use this data
                </Btn>
              )}
              {table.short && practice}
            </Foot>
          </>
        )}

        {step === 2 && table && (
          <>
            <p>The bench tries a trained model beside two simple ways: the latest week’s price, and the average of the last 8 weeks with a price. It uses the model only if it was clearly closer on past weeks.</p>
            <Intro className="mt-2 text-muted" more={<>{mlEngine().volumeLabel}. It chooses how much weight recent weeks get and whether to follow a trend. Each past forecast sees only the weeks before its date. For the model only, a week without a price keeps the one before.</>}>
              It runs in the background on this computer and takes a moment.
            </Intro>
            <Foot>
              <Btn kind="solid" disabled={busy !== null} onClick={run}>
                {busy === 'run' ? 'Working…' : 'Make the forecast'}
              </Btn>
            </Foot>
          </>
        )}

        {step === 3 && out && <Result {...out} onCheck={() => setStep(4)} />}
        {step === 4 && out && <PastCheck c={out.check} />}
        {step >= 3 && out && <KeepWatch recipe={{ q: 'rate', of: out.series.key }} run={rateRun(out.series, out.check)} />}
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
function verdict(c: RateCheck): string {
  const v = c.change.verdict;
  const than = RATE_WAY[c.simple.way].plain;
  if (!c.scores.some((s) => s.way === 'ets')) return `The trained model could not follow these prices, so the forecast is ${than}.`;
  if (v === 'better') return `On past weeks the trained model was clearly closer than ${than}, so the forecast uses the model.`;
  if (v === 'worse') return `On past weeks ${than} was clearly closer than the trained model, so the forecast uses that.`;
  if (v === 'few') return `There are too few past dates to say whether the trained model beats ${than}, so the forecast uses the simpler way.`;
  return `On past weeks the trained model was no better than ${than}: the gap is too small to be sure of. The forecast uses the simpler way.`;
}

function Result({ series, check, onCheck }: { series: RateSeries; check: RateCheck; onCheck: () => void }) {
  return (
    <>
      <p className={cx(check.change.verdict !== 'better' && 'text-amber')}>
        {verdict(check)}{' '}
        <button type="button" className="font-medium text-ai hover:underline" onClick={onCheck}>
          See the past check
        </button>
      </p>
      <WeekChart y={series.y} thisWeek={series.thisWeek} ahead={check.ahead} {...CHART} />
      <div className="scroll-x mt-3">
        <table className="w-full max-w-[640px]" aria-label="Rate forecast by week">
          <thead>
            <tr className="border-b border-line text-left text-small text-muted">
              <th className="py-1.5 font-medium">Week of</th>
              <th className="text-right font-medium">Expected</th>
              <th className="text-right font-medium">Likely range</th>
            </tr>
          </thead>
          <tbody>
            {check.ahead.map((w, i) => (
              <tr key={i} className="tnum border-b border-line2">
                <td className="py-1.5">{day(series.thisWeek + (i + 1) * WEEK)}</td>
                <td className="text-right font-medium">{inr(w.mid)}</td>
                <td className="text-right">
                  {inr(w.lo)} to {inr(w.hi)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-small text-muted">
        {rateName(series.key)}. An estimate from {RATE_WAY[check.used.way].plain}, not a quote. The range is how far prices landed from past forecasts, 8 times in 10. A sudden change, such as fuel or a shortage of trucks, is not in it.
      </p>
    </>
  );
}

function PastCheck({ c }: { c: RateCheck }) {
  return (
    <>
      <p>The same forecast was made again from {c.made} past dates, one a week, seeing only the weeks before each. Every one looked 4 weeks ahead, as today’s does.</p>
      <h2 className="mt-4 text-section font-semibold">
        How far off it was
        <Def name={RATE_MISS.name} text={RATE_MISS.definition} />
      </h2>
      <p className="text-small text-muted">Average miss, as a share of the price. Shorter is better.</p>
      <MissBars rows={c.scores.map((s) => ({ label: RATE_WAY[s.way].label, used: s.way === c.used.way, model: s.way === 'ets', miss: s.miss }))} format={RATE_MISS.format} />
      <p className="mt-3" data-testid="ml-verdict">
        <b>{DIFFERENCE[c.change.verdict]}.</b> {verdict(c)}
      </p>
      <p className="mt-2 text-small text-muted">The way used was chosen on these same weeks, so expect the next miss to be a little larger.</p>
    </>
  );
}
