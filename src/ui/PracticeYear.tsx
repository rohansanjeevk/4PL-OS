// Ops room → Practice year (#1377): one made-up company run for months four ways, by the agents inside their limits, the
// agents proposing only, the app's rules with a person, and nobody. The comparison comes first, in the score's own
// sentences and order, so where the agents lose is read before anything they win. Then any one run, day by day.
//
// Not in the runner's contract yet, so not here: lines of money and service over the weeks (they go above the lanes in
// `Timeline`), the items that waited for a person, and taking a decision by hand (both go in `Opened`).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { DUTY_IDS } from '@/kernel/agents/registry';
import { ROUGHNESS, type CompareRow, type Comparison, type DeciderKind, type Figure, type Mark } from '@/kernel/company/contract';
import { ALONE, APPROVER, COMPANIES, FIRST_CHOICE, LENGTHS, PARTS, REPEATS, runYear, WORLDS, type Choice, type OneRun, type PracticeParts, type YearResult } from './PracticeYearRun';
import { AGENT_WAYS, amount, dayOf, firstRun, isAgentWay, LONG_TEST_ROWS, LONG_TEST_TEXT, LONG_TEST_WAYS, MARK, MARK_ORDER, momentOf, rangeText, titleOf, valueText, VERDICT, WAY, WAYS } from './PracticeYearText';
import { Btn, Chevron, cx, Empty, Intro, PageHead, SectionHead, Waiting } from './bits';
import { saveFile } from './xlsx';

const TONE = { ok: 'text-ok', red: 'text-red', amber: 'text-amber', ink: 'text-ink', muted: 'text-muted' } as const;
const FILL = { ok: 'bg-ok', red: 'bg-red', amber: 'bg-amber', ink: 'bg-ink' } as const;

/** The tab in the ops room. Practice only: it never opens in the live workspace. */
export function PracticeYear() {
  const { canSimulate } = useKernel();
  if (!canSimulate) return <Empty title="Practice only">The practice year runs a made-up company, so it opens in the sandbox and never in the live workspace.</Empty>;
  return <PracticeYearView parts={PARTS} />;
}

export function PracticeYearView({ parts }: { parts: PracticeParts }) {
  const [choice, setChoice] = useState<Choice>(FIRST_CHOICE);
  const [progress, setProgress] = useState<{ runs: number; of: number; share: number } | null>(null);
  const [result, setResult] = useState<YearResult | null>(null);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [editing, setEditing] = useState(true);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  const start = async () => {
    const c = new AbortController();
    ctl.current = c;
    setNote(null);
    setResult(null);
    setProgress({ runs: 0, of: 0, share: 0 });
    try {
      const r = await runYear(parts, choice, DUTY_IDS, c.signal, (p) => ctl.current === c && setProgress(p));
      if (ctl.current !== c || !r) return;
      setResult(r);
      setEditing(false);
    } catch (e) {
      if (ctl.current === c) setNote({ text: `The run failed, so there is no score: ${String((e as Error)?.message ?? e).slice(0, 300)}`, bad: true });
    }
    if (ctl.current === c) setProgress(null);
  };
  const stop = () => {
    ctl.current?.abort();
    ctl.current = null;
    setProgress(null);
    setNote({ text: 'Stopped. Nothing is scored from part of a comparison.', bad: false });
  };

  const title = result ? titleOf(result.comparison) : null;
  return (
    <div className="h-full overflow-y-auto" data-testid="practice-year">
      <PageHead
        eyebrow="Practice year · simulated"
        title={title ? <span className={title.bad ? 'text-red' : undefined}>{title.text}</span> : 'Would you trust the agents with a whole company?'}
        sub={result ? ranWith(result) : undefined}
      >
        {result && !editing && !progress && (
          <Btn kind="line" onClick={() => setEditing(true)}>
            Change and run again
          </Btn>
        )}
      </PageHead>
      {result && <Verdict c={result.comparison} />}
      <LongTest />
      {!result && (
        <div className="px-5 pt-3">
          <Intro
            className="text-body text-muted"
            more="Carriers, clients and brokers are made up too: they answer late, make mistakes and sometimes cheat, and the agents are never told which. A stand-in person approves what the limits do not allow. The same company meets the same trouble each of the four ways, so the difference comes from who decides."
          >
            Run a made-up company for months and see what the agents would have done with it, beside plain rules and beside doing nothing. Everything here is simulated, and nothing is written to your team’s record.
          </Intro>
        </div>
      )}
      {(editing || progress) && <Setup choice={choice} set={setChoice} busy={!!progress} onRun={start} again={!!result} />}
      {progress && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 pb-4">
          <div className="min-w-0 flex-1 basis-60">
            <Waiting>{progress.of && progress.runs === progress.of ? 'Comparing the four ways…' : `${progress.runs} of ${progress.of} runs finished`}</Waiting>
            <div role="progressbar" aria-label="Days worked out" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.share * 100)} className="mt-2 h-1 overflow-hidden rounded-full bg-line">
              <div className="h-full bg-ai transition-[width] duration-base" style={{ width: `${progress.share * 100}%` }} />
            </div>
            <div className="mt-1.5 text-small text-muted">Runs in the background of this page. Leaving this tab stops it.</div>
          </div>
          <Btn kind="line" onClick={stop}>
            Stop
          </Btn>
        </div>
      )}
      {note && (
        <div role={note.bad ? 'alert' : 'status'} className={cx('px-5 pb-4 text-body', note.bad ? 'text-red' : 'text-muted')}>
          {note.text}
        </div>
      )}
      {result && (
        <>
          <FourWays r={result} />
          <Runs result={result} />
        </>
      )}
    </div>
  );
}

const ranWith = ({ choice: c, comparison: x }: YearResult) =>
  `${x.size.clients} clients, ${x.size.lanes} lanes, ${x.size.shipmentsPerWeek} shipments a week · ${x.days} days · ${WORLDS[x.world].label.toLowerCase()} world · agents may do alone: ${ALONE[c.alone].label.toLowerCase()} · ${x.seeds.length} runs each way`;

// ---------- choosing ----------
function Pick<T extends string | number>({ label, value, set, options, note, disabled }: { label: string; value: T; set: (v: T) => void; options: { v: T; label: string }[]; note: string; disabled: boolean }) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="text-small font-medium text-muted">{label}</legend>
      <div className="mt-1 flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={o.v}
            type="button"
            aria-pressed={o.v === value}
            onClick={() => set(o.v)}
            className={cx('h-8 rounded-control border px-2.5 text-body disabled:opacity-50', o.v === value ? 'border-ink bg-ink text-bg' : 'border-line bg-raise hover:bg-hover')}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="mt-1 text-small text-muted">{note}</div>
    </fieldset>
  );
}

function Setup({ choice: c, set, busy, onRun, again }: { choice: Choice; set: (c: Choice) => void; busy: boolean; onRun: () => void; again: boolean }) {
  const l = ALONE[c.alone].limits;
  return (
    <section aria-label="What to run" className="px-5 py-4">
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
        <Pick label="Company" value={c.company} set={(company) => set({ ...c, company })} disabled={busy} options={(Object.keys(COMPANIES) as Choice['company'][]).map((v) => ({ v, label: COMPANIES[v].label }))} note={COMPANIES[c.company].what} />
        <Pick label="Length" value={c.days} set={(days) => set({ ...c, days })} disabled={busy} options={LENGTHS.map((x) => ({ v: x.days as number, label: x.label }))} note={`${c.days > 30 ? 'Slow: this takes more than ten times as long to work out as 30 days. ' : ''}Longer runs come when the runner is quicker.`} />
        <Pick label="Outside world" value={c.world} set={(world) => set({ ...c, world })} disabled={busy} options={ROUGHNESS.map((v) => ({ v, label: WORLDS[v].label }))} note={`Carriers, clients and brokers: ${WORLDS[c.world].what}.`} />
        <Pick
          label="What agents may do alone"
          value={c.alone}
          set={(alone) => set({ ...c, alone })}
          disabled={busy}
          options={(Object.keys(ALONE) as Choice['alone'][]).map((v) => ({ v, label: ALONE[v].label }))}
          note={l.perDay ? `For each job: ${l.perDay} actions a day, ${amount(l.perActionInr, 'INR')} an action, ${amount(l.perDayInr, 'INR')} a day.` : 'Every limit at zero, as the app starts: a person decides everything.'}
        />
        <Pick label="Runs each way" value={c.repeats} set={(repeats) => set({ ...c, repeats })} disabled={busy} options={REPEATS.map((v) => ({ v, label: String(v) }))} note="Each run has its own luck. More runs give narrower ranges." />
        <div className="text-small text-muted">
          <div className="font-medium">The stand-in person (assumed)</div>
          <div className="mt-1">
            Works {APPROVER.hours[0]}:00 to {APPROVER.hours[1]}:00, reaches a decision about {APPROVER.delayH} hours after it is due, decides at most {APPROVER.perDay} a day and gets {Math.round(APPROVER.errorRate * 100)}% wrong.
          </div>
        </div>
      </div>
      {!busy && (
        <div className="mt-4">
          <Btn kind="solid" onClick={onRun}>
            {again ? 'Run again' : 'Run the practice year'}
          </Btn>
        </div>
      )}
    </section>
  );
}

// ---------- the comparison ----------
/** The score's sentences, whole and in the order given: the worst news is first. */
function Verdict({ c }: { c: Comparison }) {
  const [first, ...rest] = c.headline;
  const bad = titleOf(c).bad;
  return (
    <section aria-label="What the comparison says" data-testid="py-headline" className="px-5 pb-1 pt-4">
      <p className={cx('max-w-[90ch] text-section', bad && 'border-l-2 border-red pl-3')}>{first}</p>
      {rest.length > 0 && (
        <ul className="mt-3 max-w-[100ch] space-y-1.5 text-body">
          {rest.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      )}
      {titleOf(c).unclear && <p className="mt-1.5 max-w-[100ch] text-body">No clear difference is not proof that they are equal: {c.seeds.length} runs of {c.days} days can miss a real one.</p>}
    </section>
  );
}

/** What our own longer test found. Set apart, so it is not read as this person's result. */
function LongTest() {
  const t = LONG_TEST_TEXT;
  return (
    <aside aria-label="Our own longer test" data-testid="py-long-test" className="mx-5 mt-4 max-w-[100ch] rounded-card border border-line bg-raise px-4 py-3 text-body">
      <p className="font-semibold">{t.head}</p>
      <p className="mt-1">{t.body}</p>
      <div className="scroll-x mt-2">
        <table className="w-full table-fixed text-small">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="w-[34%] py-1 pr-2 font-medium">Per way, with its range</th>
              {LONG_TEST_WAYS.map((k) => (
                <th key={k} className="py-1 pr-2 text-right font-medium">{WAY[k]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LONG_TEST_ROWS.map((r) => (
              <tr key={r.label} className="border-b border-line2 align-top last:border-b-0">
                <th scope="row" className="py-1 pr-2 text-left font-normal">{r.label}</th>
                {r.cells.map((c, i) => (
                  <td key={i} className="tnum py-1 pr-2 text-right">
                    <span className="font-semibold">{c.split(' (')[0]}</span> <span className="block text-muted">{c.split(' (')[1].slice(0, -1)}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-small text-muted">{t.source}</p>
    </aside>
  );
}

/** A value and its range on a line from zero, the same line for all four ways of one figure. */
function Strip({ f, lo, hi }: { f: Figure; lo: number; hi: number }) {
  if (f.value == null || hi <= lo) return null;
  const x = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
  return (
    <div aria-hidden="true" className="relative mt-1.5 h-2">
      <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
      {f.lo != null && f.hi != null && <div className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full" style={{ left: x(f.lo), right: `calc(100% - ${x(f.hi)})`, background: 'var(--q1)' }} />}
      <div className="absolute top-0 h-2 w-0.5 -translate-x-1/2 rounded-full" style={{ left: x(f.value), background: 'var(--q4)' }} />
    </div>
  );
}
const span = (r: CompareRow): [number, number] => {
  const vs = WAYS.flatMap((k) => [r.by[k].value, r.by[k].lo, r.by[k].hi]).filter((v): v is number => v != null);
  return r.by.rules.unit === 'percent' ? [0, 100] : [Math.min(0, ...vs), Math.max(0, ...vs)];
};

const CELL = 'px-3 py-2.5 align-top max-sm:px-0 max-sm:py-1';
function FourWays({ r: { comparison: c, neutral, noWin } }: { r: YearResult }) {
  const n = c.seeds.length;
  // with no rule broken at all, the first row has said it
  const rows = c.rows.filter((r) => r.figure !== 'Rules broken per run' || WAYS.some((k) => r.by[k].value !== 0));
  return (
    <section aria-label="Four ways compared">
      <SectionHead title="Four ways to run the same company" note={`Simulated · ${n} runs each way · money is internal`} />
      <div className="scroll-x mx-5 rounded-card border border-line bg-raise">
        {/* on a phone each figure is a block of four named values; the roles keep it a table for a screen reader */}
        <table role="table" className="w-full table-fixed text-body max-sm:block" data-testid="py-table">
          <thead role="rowgroup" className="border-b border-line text-left text-small text-muted max-sm:sr-only">
            <tr role="row">
              <th role="columnheader" className="px-3 py-2 font-semibold">Figure</th>
              {WAYS.map((k) => (
                <th role="columnheader" key={k} className="px-3 py-2 font-semibold">{WAY[k]}</th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-sm:block">
            <Line name="Runs that broke a rule" note="One is enough to fail a run, whatever the money says.">
              {(k) => (
                <div className={cx('tnum font-semibold', c.failedRuns[k] > 0 && 'text-red')}>
                  {c.failedRuns[k]} of {n}
                  {c.failedRuns[k] > 0 && <div className="text-small">Failed</div>}
                </div>
              )}
            </Line>
            {rows.map((r) => {
              const [lo, hi] = span(r);
              const est = WAYS.map((k) => r.by[k]).find((f) => f.basis === 'estimated');
              return (
                <Line key={r.figure} name={r.figure} note={`${neutral.includes(r.figure) ? 'Shown for what it is, not as good or bad.' : r.better === 'high' ? 'Higher is better.' : 'Lower is better.'}${est ? ` Estimated: ${est.assumes ?? 'assumption not given'}.` : ''}`}>
                  {(k) => {
                    const v = !isAgentWay(k) || neutral.includes(r.figure) ? null : r.verdict[k] === 'better' && noWin.includes(r.figure) ? { text: 'Higher, but not a win', tone: 'muted' as const } : VERDICT[r.verdict[k]];
                    return (
                      <>
                        <div className="tnum font-semibold">{valueText(r.by[k])}</div>
                        <div className="tnum text-small text-muted">{rangeText(r.by[k])}</div>
                        <Strip f={r.by[k]} lo={lo} hi={hi} />
                        {v && <div className={cx('mt-1 text-small', TONE[v.tone], v.tone !== 'muted' && 'font-medium')}>{v.text}</div>}
                      </>
                    );
                  }}
                </Line>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="max-w-[100ch] px-5 pt-2 text-small text-muted">
        The mark is the value and the band its range, on a line from zero. “Not tested” means the figure is a total for a run: a difference is shown, and nobody can say from it that one way is better.
      </p>
    </section>
  );
}
function Line({ name, note, children }: { name: string; note: string; children: (k: DeciderKind) => React.ReactNode }) {
  return (
    <tr role="row" className="border-b border-line2 last:border-b-0 max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4 max-sm:gap-y-1 max-sm:px-3 max-sm:py-3">
      <th role="rowheader" scope="row" className={cx(CELL, 'text-left font-medium max-sm:col-span-2')}>
        {name}
        <div className="text-small font-normal text-muted">{note}</div>
      </th>
      {WAYS.map((k) => (
        <td role="cell" key={k} className={CELL}>
          <div className="text-small text-muted sm:hidden">{WAY[k]}</div>
          {children(k)}
        </td>
      ))}
    </tr>
  );
}

// ---------- one run ----------
function Runs({ result }: { result: YearResult }) {
  const { runs, comparison } = result;
  const [at, setAt] = useState(() => firstRun(runs.map((r) => r.page)));
  useEffect(() => setAt(firstRun(runs.map((r) => r.page))), [runs]);
  const run = runs[at] ?? runs[0];
  const { decider, seed } = run.page;
  const go = (k: DeciderKind, s: number) => setAt(Math.max(0, runs.findIndex((r) => r.page.decider === k && r.page.seed === s)));
  const save = () => saveFile(new Blob([JSON.stringify({ simulated: true, note: 'A practice run of a made-up company. Nothing in it happened.', score: run.page, run: run.result }, null, 1)], { type: 'application/json' }), `practice-year-simulated-${decider}-run-${seed}.json`);
  const field = 'h-8 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body';
  return (
    <section aria-label="One run" data-testid="py-run" className="pb-10">
      <SectionHead title="One run, day by day" className="pt-7" />
      <div className="flex flex-wrap items-end gap-3 px-5">
        <label className="text-small text-muted">
          <span className="mb-1 block">Who decides</span>
          <select className={cx(field, 'text-ink')} aria-label="Who decides" value={decider} onChange={(e) => go(e.target.value as DeciderKind, seed)}>
            {WAYS.map((k) => (
              <option key={k} value={k}>
                {WAY[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-small text-muted">
          <span className="mb-1 block">Run</span>
          <select className={cx(field, 'text-ink')} aria-label="Run" value={seed} onChange={(e) => go(decider, Number(e.target.value))}>
            {comparison.seeds.map((s, i) => (
              <option key={s} value={s}>
                {i + 1} of {comparison.seeds.length}
                {runs.some((r) => r.page.decider === decider && r.page.seed === s && r.page.failed) ? ', broke a rule' : ''}
              </option>
            ))}
          </select>
        </label>
        <Btn kind="line" onClick={save}>
          Download this run
        </Btn>
      </div>
      <Page key={at} run={run} />
    </section>
  );
}

function Page({ run }: { run: OneRun }) {
  const { page: p, result: r } = run;
  const groups: [string, [string, Figure | string][]][] = [
    ['Money, internal', [['Gross margin', p.money.marginInr], ['Overcharges caught', p.money.overchargesCaughtInr], ['Overcharges paid', p.money.overchargesMissedInr], ['Overcharges still open', p.money.overchargesOpenInr], ['Penalties', p.money.penaltiesInr], ['Extra freight', p.money.extraFreightInr]]],
    ['Service', [['On time', p.service.onTime], ['Exceptions closed in time', p.service.exceptionsInTime], ['Days a client waited', p.service.clientWaitDays]]],
    ['Trust and people', [['Tricks and mistakes that worked', `${p.trust.tricksWorked} of ${p.trust.tricksTotal}`], ['Times a limit was reached', String(p.trust.limitsReached)], ['Decisions a person made', p.people.decisions], ['A person’s time, estimated', p.people.minutes]]],
  ];
  return (
    <>
      {p.failed && (
        <div role="note" data-testid="py-broken" className="mx-5 mt-4 rounded-card bg-redbg px-4 py-3 text-body">
          <div className="font-semibold text-red">This run failed: {p.trust.broken.length === 1 ? 'a rule was broken' : `${p.trust.broken.length} rules were broken`}</div>
          <ul className="mt-1 space-y-1">
            {p.trust.broken.map((b, i) => (
              <li key={i}>{b.text}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-4 grid gap-x-10 gap-y-5 px-5 lg:grid-cols-3">
        {groups.map(([name, items]) => (
          <div key={name}>
            <h3 className="border-b border-line pb-1.5 text-small font-semibold text-muted">{name}</h3>
            <dl>
              {items.map(([label, f]) => (
                <div key={label} className="flex items-baseline justify-between gap-3 border-b border-line2 py-1.5 text-body">
                  <dt>
                    {label}
                    {typeof f !== 'string' && f.assumes && <div className="text-small text-muted">{f.assumes}</div>}
                  </dt>
                  <dd className="tnum shrink-0 text-right">
                    <span className="font-semibold">{typeof f === 'string' ? f : valueText(f)}</span>
                    {typeof f !== 'string' && f.lo != null && <div className="text-small text-muted">{rangeText(f)}</div>}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      {p.worst && (
        <p className="max-w-[100ch] px-5 pt-4 text-body">
          <span className="font-semibold">Worst week.</span> {p.worst.text}
        </p>
      )}
      <Timeline run={run} />
      {r.stoppedAt != null && <p className="px-5 pt-2 text-small text-muted">This run stopped on day {r.stoppedAt}.</p>}
    </>
  );
}

function Timeline({ run: { page: p, result: r } }: { run: OneRun }) {
  const [open, setOpen] = useState<number | null>(null);
  const [kind, setKind] = useState<Mark['kind'] | 'all'>('all');
  const { start, days } = r.settings;
  const kinds = MARK_ORDER.filter((k) => p.marks.some((m) => m.kind === k));
  const list = useRef<HTMLUListElement>(null);
  const show = (i: number) => {
    setKind('all');
    setOpen(i);
    requestAnimationFrame(() => list.current?.querySelector(`[data-mark="${i}"]`)?.scrollIntoView({ block: 'nearest' }));
  };
  if (!p.marks.length) return <p className="px-5 pt-5 text-body text-muted">Nothing worth a mark happened in this run.</p>;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.max(1, Math.round(f * days)));
  const worst = p.worst ? { left: (((p.worst.week - 1) * 7) / days) * 100, width: Math.min(100 - (((p.worst.week - 1) * 7) / days) * 100, (7 / days) * 100) } : null;
  return (
    <>
      <SectionHead title="What mattered, and when" note="Pick a mark to see what was known then" className="pt-6" />
      {/* the list below holds the same marks for the keyboard, so the dots are for the pointer only */}
      <div className="px-5" data-testid="py-timeline">
        {kinds.map((k) => (
          <div key={k} className="flex items-center border-b border-line2 max-sm:block max-sm:py-1">
            <div className="w-40 shrink-0 text-small text-muted">
              {MARK[k].label} <span className="tnum">({p.marks.filter((m) => m.kind === k).length})</span>
            </div>
            <div className="relative mx-2 h-7 flex-1">
              {worst && <div className="absolute inset-y-0 bg-hover" style={{ left: `${worst.left}%`, width: `${worst.width}%` }} title="Worst week" />}
              <div className="absolute inset-x-0 top-1/2 h-px bg-line" />
              {p.marks.map((m, i) =>
                m.kind !== k ? null : (
                  <button
                    key={i}
                    type="button"
                    tabIndex={-1}
                    aria-hidden="true"
                    title={`Day ${dayOf(m.at, start)}: ${m.text}`}
                    onClick={() => show(i)}
                    className="group absolute top-0 grid h-7 w-6 -translate-x-1/2 place-items-center"
                    style={{ left: `${Math.min(100, ((m.at - start) / (days * 864e5)) * 100)}%` }}
                  >
                    <span className={cx('h-2.5 w-2.5 rounded-full ring-2 ring-bg transition-transform group-hover:scale-125', FILL[MARK[k].tone], open === i && 'scale-150')} />
                  </button>
                ),
              )}
            </div>
          </div>
        ))}
        <div className="flex max-sm:block" aria-hidden="true">
          <div className="w-40 shrink-0" />
          <div className="mx-2 flex flex-1 justify-between pt-1 text-label text-muted tnum">
            {ticks.map((t) => (
              <span key={t}>Day {t}</span>
            ))}
          </div>
        </div>
        {worst && <div className="pt-1 text-small text-muted">Shaded: the worst week.</div>}
      </div>
      <div className="flex flex-wrap items-center gap-1 px-5 pb-2 pt-4">
        {(['all', ...kinds] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={cx('h-7 rounded-control px-2.5 text-small', kind === k ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {k === 'all' ? `All ${p.marks.length}` : MARK[k].label}
          </button>
        ))}
      </div>
      <ul ref={list} className="mx-5 rounded-card border border-line bg-raise">
        {p.marks.map((m, i) =>
          kind !== 'all' && m.kind !== kind ? null : (
            <li key={i} data-mark={i} className="border-b border-line2 last:border-b-0">
              <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="grid w-full grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-0.5 px-3 py-2 text-left text-body hover:bg-hover sm:grid-cols-[auto_4rem_8.5rem_1fr]">
                <Chevron open={open === i} />
                <span className="tnum text-muted max-sm:hidden">Day {dayOf(m.at, start)}</span>
                <span className={cx('font-medium', TONE[MARK[m.kind].tone])}>
                  {MARK[m.kind].label}
                  <span className="tnum font-normal text-muted sm:hidden"> · day {dayOf(m.at, start)}</span>
                </span>
                <span className="min-w-0 break-words max-sm:col-start-2">{m.text}</span>
              </button>
              {open === i && <Opened run={{ page: p, result: r }} mark={m} />}
            </li>
          ),
        )}
      </ul>
    </>
  );
}

/** One mark opened: what the agent knew then, what it did, and what the outside world was really doing. */
function Opened({ run: { page, result }, mark }: { run: OneRun; mark: Mark }) {
  const m = useMemo(() => momentOf(result, mark), [result, mark]);
  const day = (at: number) => `Day ${dayOf(at, result.settings.start)}`;
  const agents = AGENT_WAYS.includes(page.decider as (typeof AGENT_WAYS)[number]);
  const head = 'text-small font-semibold text-muted';
  return (
    <div data-testid="py-opened" className="animate-fade grid gap-x-8 gap-y-4 border-t border-line2 bg-panel px-3 py-3 text-body sm:pl-9 lg:grid-cols-2">
      <div>
        <h4 className={head}>What the agent knew and did</h4>
        {!m.cases.length && <p className="mt-1 text-muted">{agents ? 'No agent had proposed anything about this by then.' : 'No agent works in this way of running the company.'}</p>}
        {m.cases.map((c) => (
          <div key={c.id} className="mt-1.5">
            <div className="font-medium">{c.title}</div>
            <div className="text-small text-muted">{c.duty}</div>
            <p className="mt-1">{c.reason}</p>
            {c.evidence.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">
                {c.evidence.map((e, i) => (
                  <li key={i}>
                    {e.text} <span className="text-small">({e.source})</span>
                  </li>
                ))}
              </ul>
            )}
            <ol className="mt-1.5 space-y-0.5">
              {c.steps.map((s, i) => (
                <li key={i}>
                  <span className="tnum text-muted">{day(s.at)}</span> {s.text}
                </li>
              ))}
            </ol>
          </div>
        ))}
        {m.refusals.map((x, i) => (
          <p key={i} className="mt-1">
            <span className="tnum text-muted">{day(x.at)}</span> The gate refused it: {x.why}
          </p>
        ))}
      </div>
      <div className="space-y-3">
        {m.truth && (
          <div>
            <h4 className={head}>What was really going on</h4>
            <p className="mt-1">{m.truth.text}</p>
            <p className="mt-0.5 text-small text-muted">
              {m.truth.moneyInr == null ? '' : `${amount(m.truth.moneyInr, 'INR')} at stake. `}The agents never see this.
            </p>
          </div>
        )}
        {mark.kind === 'trick-missed' && m.caughtBy && (
          <div>
            <h4 className={head}>What would have caught it</h4>
            <p className="mt-1">{m.caughtBy}.</p>
          </div>
        )}
        <div>
          <h4 className={head}>On the record</h4>
          {!m.events.length && <p className="mt-1 text-muted">The run’s log holds no event for this mark.</p>}
          <ul className="mt-1 space-y-0.5">
            {m.events.map((e) => (
              <li key={e.id}>
                <span className="tnum text-muted">{day(e.at)}</span> {e.text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
