// The ML bench's fifth question, the carrier outlook (#941): the share of each carrier's legs to expect on time over the
// 4 weeks after this one. Counting and scoring are kernel/mlcarrier.ts; the model runs behind kernel/mlengine.ts.
// It changes no scorecard, booking or allocation.
import { useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { WEEK } from '@/kernel/allocation';
import { mlEngine } from '@/kernel/mlengine';
import { MIN_N, SHARE_MISS } from '@/kernel/metrics';
import { carrierJob, carrierSeries, CARRIER_WAY, judgeCarriers, MIN_CARRIER_WEEKS, MIN_LEGS, MIN_PERIOD_LEGS, periodsOf, type CarrierCheck, type CarrierSeries } from '@/kernel/mlcarrier';
import { MODE_LABEL, PARTY } from '@/kernel/ref';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx, Intro, PageHead, Stat } from './bits';
import { Def } from './Explore';
import { day } from './format';
import { DIFFERENCE, Foot, MissBars, Questions, Steps, usePractice, type Asked } from './mlbits';

const STEPS = ['Question', 'Your data', 'Outlook', 'Result', 'Past check'] as const;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const carrier = (id: string) => PARTY[id]?.name ?? id;
const carriers_ = (n: number) => `${n} carrier${n === 1 ? '' : 's'}`;

interface Table {
  use: CarrierSeries[];
  left: CarrierSeries[];
  periods: number;
}

export function MlCarrier({ ships, watches, start: _, ...asked }: { ships: Map<string, ShipmentState> } & Asked) {
  const k = useKernel();
  const [step, setStep] = useState(0);
  const [table, setTable] = useState<Table | null>(null);
  const [out, setOut] = useState<{ use: CarrierSeries[]; check: CarrierCheck } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const practice = usePractice(k, setNote, () => setTable(null));

  const look = () => {
    const all = carrierSeries(ships.values(), k.now);
    const use = all.filter((s) => !s.short);
    setTable({ use, left: all.filter((s) => s.short), periods: periodsOf(use) });
    setOut(null);
    setNote(null);
    setStep(1);
  };
  const enough = !!table && table.periods >= MIN_N;
  const run = async () => {
    if (!table) return;
    setBusy(true);
    setNote(null);
    try {
      const check = judgeCarriers(table.use, await mlEngine().series(table.use.map(carrierJob)));
      if (!check) throw new Error('no past period had enough finished legs');
      setOut({ use: table.use, check });
      setStep(3);
    } catch (e) {
      setNote(`The outlook stopped: ${e instanceof Error ? e.message : 'unknown error'}. Nothing was changed.`);
    } finally {
      setBusy(false);
    }
  };

  const headline = step < 3 || !out ? 'Which carriers will be on time?' : step === 3 ? `On-time outlook for ${carriers_(out.use.length)}` : `Past outlooks were off by ${SHARE_MISS.format(out.check.used.miss.value!)} on average`;
  const reach = out ? 4 : enough ? 2 : table ? 1 : 0;

  return (
    <div data-testid="ml-bench" aria-label="ML bench">
      <PageHead title={headline} eyebrow="ML bench" sub={k.workspace === 'sandbox' ? <span className="text-amber">Practice data: these shipments are simulated.</span> : 'Made from this team’s own shipments. An outlook is an estimate.'} />
      <Steps steps={STEPS} at={step} reach={reach} go={setStep} />
      <div className="max-w-[1100px] px-5 py-4 text-body">
        {step === 0 && (
          <>
            {watches}
            <Intro more={<>The bench takes the share of each carrier’s legs that were on time, week by week, by the same rule as the carrier scorecard, and carries it forward. It also makes the same outlook from past dates, so you can see how far off it would have been. It changes no score, booking or allocation.</>}>
              See what to expect from each carrier in five short steps. The settings are already chosen. The date, client and mode filters above do not apply here.
            </Intro>
            <Questions {...asked} />
            <Foot>
              <Btn kind="solid" onClick={look}>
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
            {enough ? (
              <p>
                There is enough for {carriers_(table.use.length)}: at least {MIN_LEGS} finished legs each, over at least {MIN_CARRIER_WEEKS} complete weeks.
              </p>
            ) : (
              <div className="rounded-card border border-line bg-raise p-4" role="status">
                <div className="text-section font-semibold">Not enough history yet</div>
                <p className="mt-1 text-muted">
                  {table.use.length ? `Only ${table.periods} past period${table.periods === 1 ? '' : 's'} can be checked; this needs at least ${MIN_N}.` : `No carrier has ${MIN_LEGS} finished legs over ${MIN_CARRIER_WEEKS} complete weeks.`} {k.canSimulate ? 'Add practice history to try the bench now.' : 'It fills in as legs finish.'}
                </p>
              </div>
            )}
            <div className="stat-row mt-4 overflow-hidden rounded-card border border-line bg-raise">
              <Stat label="Carriers with enough" value={table.use.length} sub={`of ${table.use.length + table.left.length}`} />
              <Stat label="Finished legs" value={table.use.reduce((a, s) => a + s.legs, 0).toLocaleString('en-IN')} sub="for those carriers" />
              <Stat label="Past periods to check" value={table.periods} sub={`4 weeks each, ${MIN_PERIOD_LEGS} legs or more`} />
            </div>
            <p className="mt-3 text-muted">A leg is on time when its last step came within its mode’s or lane’s grace of plan, as on the carrier scorecard. This week is not finished, so it is left out, and so is each carrier’s first week.</p>
            {table.left.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer font-medium">Left out: {carriers_(table.left.length)}</summary>
                <ul className="mt-1 grid gap-0.5 text-muted">
                  {table.left.map((s) => (
                    <li key={s.partyId}>
                      {carrier(s.partyId)}: {s.short}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <Foot>
              {enough && (
                <Btn kind="solid" onClick={() => setStep(2)}>
                  Use this data
                </Btn>
              )}
              {practice.button(!enough, busy)}
            </Foot>
          </>
        )}

        {step === 2 && table && (
          <>
            <p>The bench tries a trained model beside two simple ways: the carrier’s last 8 weeks, and all its weeks so far. It uses the model only if it was clearly closer in past periods, over all carriers together.</p>
            <Intro className="mt-2 text-muted" more={<>{mlEngine().volumeLabel}, once for each carrier. Each past outlook sees only the weeks before its date. The simple ways weigh each week by its legs; for the model, a week with no finished leg keeps the share before it.</>}>
              It runs in the background on this computer and takes a moment.
            </Intro>
            <Foot>
              <Btn kind="solid" disabled={busy} onClick={run}>
                {busy ? 'Working…' : 'Make the outlook'}
              </Btn>
            </Foot>
          </>
        )}

        {step === 3 && out && <Result {...out} onCheck={() => setStep(4)} />}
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
function verdict(c: CarrierCheck): string {
  const v = c.change.verdict;
  const than = CARRIER_WAY[c.simple.way].plain;
  if (!c.scores.some((s) => s.way === 'ets')) return `The trained model could not follow these carriers, so the outlook is ${than}.`;
  if (v === 'better') return `In past periods the trained model was clearly closer than ${than}, so the outlook uses the model.`;
  if (v === 'worse') return `In past periods ${than} came clearly closer than the trained model, so the outlook uses that.`;
  if (v === 'few') return `There are too few past periods to say whether the trained model beats ${than}, so the outlook uses the simpler way.`;
  return `In past periods the trained model was no better than ${than}: the gap is too small to be sure of. The outlook uses the simpler way.`;
}

function Result({ use, check, onCheck }: { use: CarrierSeries[]; check: CarrierCheck; onCheck: () => void }) {
  const rows = use.map((s, i) => ({ s, a: check.ahead[i] })).sort((x, y) => x.a.mid - y.a.mid || (x.s.partyId < y.s.partyId ? -1 : 1));
  const first = use[0].thisWeek + WEEK;
  return (
    <>
      <p className={cx(check.change.verdict !== 'better' && 'text-amber')}>
        {verdict(check)}{' '}
        <button type="button" className="font-medium text-ai hover:underline" onClick={onCheck}>
          See the past check
        </button>
      </p>
      <div className="scroll-x mt-3">
        <table className="w-full max-w-[900px] max-sm:min-w-[520px]" aria-label="On-time outlook by carrier">
          <thead>
            <tr className="border-b border-line text-left text-small text-muted">
              <th className="py-1.5 font-medium">Carrier</th>
              <th className="text-right font-medium">Expected, estimate</th>
              <th className="text-right font-medium">Likely range</th>
              <th className="text-right font-medium">Last 8 weeks, measured</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ s, a }) => (
              <tr key={s.partyId} className="tnum border-b border-line2">
                <td className="py-1.5">
                  {carrier(s.partyId)} <span className="text-muted">{MODE_LABEL[s.mode].toLowerCase()}</span>
                </td>
                <td className="text-right font-medium">{pct(a.mid)}</td>
                <td className="text-right">
                  {pct(a.lo)} to {pct(a.hi)}
                </td>
                <td className="text-right" title={`Likely ${pct(s.recent.lo)} to ${pct(s.recent.hi)}`}>
                  {pct(s.recent.k / s.recent.n)} <span className="text-muted">({s.recent.k} of {s.recent.n})</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-small text-muted">
        Share of legs on time from {day(first)} to {day(first + 4 * WEEK - 864e5)}, lowest first, from {CARRIER_WAY[check.used.way].plain}. The range is how far carriers landed from past outlooks, 8 times in 10. Where two ranges overlap, do not choose between the carriers on this alone.
      </p>
    </>
  );
}

function PastCheck({ c }: { c: CarrierCheck }) {
  return (
    <>
      <p>
        The same outlook was made again from past dates 4 weeks apart, seeing only the weeks before each, and compared with what came: {c.made} periods over {carriers_(c.carriers)}.
      </p>
      <h2 className="mt-4 text-section font-semibold">
        How far off it was
        <Def name={SHARE_MISS.name} text={SHARE_MISS.definition} />
      </h2>
      <p className="text-small text-muted">Average miss, in percentage points. Shorter is better.</p>
      <MissBars rows={c.scores.map((s) => ({ label: CARRIER_WAY[s.way].label, used: s.way === c.used.way, model: s.way === 'ets', miss: s.miss }))} format={SHARE_MISS.format} />
      <p className="mt-3" data-testid="ml-verdict">
        <b>{DIFFERENCE[c.change.verdict]}.</b> {verdict(c)}
      </p>
      <p className="mt-2 text-small text-muted">Part of every miss is chance: with 10 legs in a period, one late leg moves the share by 10 points.</p>
    </>
  );
}
