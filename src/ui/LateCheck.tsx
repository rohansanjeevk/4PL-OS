// Which shipments came after the promised day (#1405): a company's own shipment list in, one row a shipment, and the answer out
// (kernel/pastlist.ts). One component for two places, as the invoice check is: the app, and the public page /late (src/late, #2160), so
// it takes no kernel and no store, and its words and the way on to the tracking updates are passed in.
//
// The file stays in this page. It is held only in memory, and never recorded as an event, written to the store or browser storage,
// or sent anywhere. Reloading or closing the page clears it, and the browser asks first when it is a person's own file.
//
// What a list can't show is said, not hinted at: it doesn't say what anybody knew on a day, so nothing here speaks of a warning.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { dayText, held, LEFT_OUT, LIST_FIELDS, LIST_MIN, listGuess, listHeadline, listSheet, listTable, NO_DATE, notList, overdueByDay, overdueOn, readList, readText, scoreList, type Group, type LeftOut, type ListAnswers, type Listed, type ListRead, type ListScore, type Question } from '@/kernel/pastlist';
import { LIST_SAMPLE_NAME, sampleList } from '@/kernel/pastlistsample';
import { PAST_PROMISED } from '@/kernel/metrics';
import { missingFields, type SheetMapping, type SheetSpec } from '@/kernel/sheets';
import { Btn, cx, Stat, Waiting } from './bits';
import { ColumnSelect } from './checkreads';
import { chooseColumn, type GaveWay } from './columnchoice';
import { printEl } from './InvoiceCheck';
import { OwnOpen } from './OwnOpen';
import { ExportXlsx, NoReader, readTables } from './xlsx';

const MAX_MB = 30;
interface Kept {
  who: string;
  name: string;
  rows: string[][] | null;
  map: SheetMapping;
  chosen?: string[];
  gave?: GaveWay[];
  answers: ListAnswers;
  simulated: boolean;
}
const NOTHING: Kept = { who: '', name: '', rows: null, map: {}, answers: {}, simulated: false };
// held in this module, not in the store, so moving to another tab and back keeps the file; a reload clears it
let kept: Kept = NOTHING;

const n0 = (x: number) => x.toLocaleString('en-IN');
const many = (x: number, one: string) => `${n0(x)} ${one}${x === 1 ? '' : 's'}`;
const short = (d: number) => new Date(d * 864e5).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const th = 'py-1 pr-3 text-left font-normal text-small text-muted';
const td = 'py-1.5 pr-3 align-top';

/** An answer stands while what it was about is the same; choosing a column also says it is a list of shipments. */
const keep = (a: ListAnswers, was: SheetMapping, now: SheetMapping): ListAnswers => {
  const same = (k: string) => was[k] === now[k];
  return { order: a.order, returns: a.returns, list: 'yes', ...(same('promised') ? { promise: a.promise, due: a.due } : {}), ...(same('delivered') ? { arrived: a.arrived } : {}), ...(same('promised') && same('ref') ? { rows: a.rows } : {}) };
};
export interface LateWords {
  /** the head of the page */
  head: ReactNode;
  who: { label: string; hint: string };
  sample: string;
  /** what the button to the tracking updates says; none where there is nothing to open */
  updates?: string;
  /** what a list can't show, in place of the app's own words about its warnings */
  cannot?: string;
  /** who the Excel file is for; the team's own use when not given */
  audience?: SheetSpec['audience'];
  /** what stands under the answer */
  after?: ReactNode;
}

export function LateCheck({ now, samples, words, runSample = 0, onUpdates }: { now: number; samples: boolean; words: LateWords; /** counted up to open the made-up list from outside */ runSample?: number; onUpdates?: () => void }) {
  const [st, setSt] = useState<Kept>(kept);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const turn = useRef(0); // an answer for a file since cleared or changed is dropped
  const set = (next: Kept) => {
    kept = next;
    setSt(next);
  };
  const loaded = !!st.rows;
  // the browser asks before the page closes or reloads while somebody's own file is open, and not for the made-up list, nor once
  // the report on the screen has been printed or downloaded
  const [saved, setSaved] = useState<Kept | null>(null);
  const atRisk = loaded && !st.simulated && saved !== st;
  useEffect(() => {
    if (!atRisk) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [atRisk]);
  useEffect(() => () => void turn.current++, []);

  // the day it is where the person is, as a day number
  // (the app's own clock may be a practice one, so a real file is held to the real day)
  const today = useMemo(() => {
    const t = st.simulated ? now : Date.now();
    return Math.floor((t - new Date(t).getTimezoneOffset() * 60_000) / 864e5);
  }, [now, st.simulated]);
  const headers = useMemo(() => (st.rows ? listTable(st.rows).headers.filter(Boolean) : []), [st.rows]);
  const missing = st.rows ? missingFields(st.map, LIST_FIELDS) : [];
  // what it looks like is advice: the person has the last word, and choosing a column is a way of saying it
  const other = useMemo(() => (st.rows && !st.answers.list ? notList(st.rows) : undefined), [st.rows, st.answers.list]);
  const read = useMemo(() => (st.rows && !other && !missingFields(st.map, LIST_FIELDS).length ? readList(st.rows, st.map, st.answers, today) : null), [st.rows, st.map, st.answers, today, other]);
  const waits = !!read && held(read);
  const broken = read && !read.shipments ? read.errors[0]?.msg : undefined;

  const open = async (f: File) => {
    setErr(null);
    setAsked(false);
    if (f.size > MAX_MB * 1024 * 1024) return setErr(`This file is ${Math.ceil(f.size / 1024 / 1024)} MB; the most is ${MAX_MB} MB. Split it by month and choose one part.`);
    const mine = ++turn.current;
    setBusy(true);
    try {
      const sheet = listSheet(await readTables(f, true));
      if (mine !== turn.current) return;
      if (!sheet) return setErr(`${f.name} has no rows under its headings. Choose the file with the list of shipments.`);
      // a person's own file never stands under the made-up company's name
      set({ ...NOTHING, who: kept.simulated ? '' : kept.who, name: f.name, rows: sheet.rows, map: listGuess(sheet.rows) });
    } catch (e) {
      if (mine === turn.current) setErr(e instanceof NoReader ? e.message : 'This file could not be read. Save it as an Excel (.xlsx) or CSV file, then choose it again.');
    } finally {
      if (mine === turn.current) setBusy(false);
    }
  };
  const sample = () => {
    turn.current++;
    setBusy(false);
    setErr(null);
    const rows = sampleList(now).rows;
    set({ ...NOTHING, who: LIST_SAMPLE_NAME, name: 'made-up-shipments.csv', rows, map: listGuess(rows), simulated: true });
  };
  const [asked, setAsked] = useState(false);
  const wanted = useRef(0);
  useEffect(() => {
    if (!runSample || wanted.current === runSample) return;
    wanted.current = runSample;
    // a person's own list, open or being read, is never replaced without asking
    if (busy || (kept.rows && !kept.simulated)) return setAsked(true);
    sample();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runSample]);
  const clear = () => {
    turn.current++;
    setAsked(false);
    set(NOTHING);
    setBusy(false);
    setErr(null);
  };

  // what needs an answer comes to the person, and then the answer does
  const need = useRef<HTMLDivElement>(null);
  const answer = useRef<HTMLDivElement>(null);
  const stage = !st.rows ? '' : other || missing.length || broken ? 'columns' : waits ? 'question' : 'answer';
  const sub = other ? 'other' : '';
  const was = useRef({ stage: stage + sub, rows: st.rows });
  useEffect(() => {
    const before = was.current;
    was.current = { stage: stage + sub, rows: st.rows };
    if (!stage || (before.stage === stage + sub && before.rows === st.rows)) return;
    const el = stage === 'answer' ? answer.current : need.current;
    if (!el) return;
    el.scrollIntoView({ block: stage === 'answer' || el.getBoundingClientRect().height > innerHeight - 80 ? 'start' : 'center' });
    el.focus({ preventScroll: true });
  }, [stage, sub, st.rows]);

  const onMap = (map: SheetMapping) => {
    const next = chooseColumn(st, map);
    set({ ...st, ...next, answers: keep(st.answers, st.map, next.map) });
  };
  const select = (key: string) => {
    const f = LIST_FIELDS.find((x) => x.key === key)!;
    const choice = <ColumnSelect key={key} field={f} headers={headers} map={st.map} wrong={f.required && !st.map[key]} onMap={onMap} />;
    return key !== 'delivered' ? choice : (
      <div key={key}>
        {choice}
        <p className="mt-0.5 text-small text-muted">{NO_DATE}</p>
      </div>
    );
  };
  const label = (key: string) => LIST_FIELDS.find((f) => f.key === key)!.label.toLowerCase();
  const need_ = LIST_FIELDS.filter((f) => f.required && !st.map[f.key]).map((f) => f.key);
  const asks = (qs: Question[]) => qs.map((q) => <Ask key={q.id} q={q} value={st.answers[q.id]} onAnswer={(v) => set({ ...st, answers: { ...st.answers, [q.id]: v } })} />);
  const used = (key: string) => <b className="font-semibold">{st.map[key]}</b>;

  return (
    <div className="scroll-y h-full">
      {words.head}
      <section className="space-y-3 border-b border-line bg-bg px-5 py-4" aria-label="Shipment list">
        {asked && <OwnOpen of={runSample} ask="Your own list is open. Open the made-up one instead?" keep="Keep my list" made="Open the made-up list" onKeep={() => setAsked(false)} onMade={() => (setAsked(false), sample())} />}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-9 cursor-pointer items-center rounded-control border border-line bg-raise px-3 text-body font-medium focus-within:ring-2 focus-within:ring-ai hover:bg-hover max-sm:min-h-11">
            {loaded ? 'Choose another file' : 'Choose an Excel or CSV file'}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={busy}
              className="sr-only"
              aria-label="Shipment list file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void open(f);
              }}
            />
          </label>
          {samples && !loaded && (
            <Btn className="max-sm:!min-h-11" disabled={busy} onClick={sample}>
              {words.sample}
            </Btn>
          )}
          {loaded && (
            <Btn kind="line" className="max-sm:!min-h-11" onClick={clear}>
              Clear the file
            </Btn>
          )}
        </div>
        {!loaded && <p className="max-w-[80ch] text-body text-muted">One row for each shipment, with its reference, the day it was promised and the day it was delivered. Carrier, from and to are used if they are there. Your own column names are fine.</p>}
        {busy && (
          <Waiting inline className="text-small">
            Reading the file…
          </Waiting>
        )}
        {err && (
          <p className="text-body text-red" role="alert">
            {err}
          </p>
        )}
        {loaded && !missing.length && read && !broken && (
          <div role="status" data-testid="list-read">
            <p className="text-body font-medium">{readText(read)}</p>
            <p className="mt-0.5 text-small text-muted">
              Read from {st.name}: promised from {used('promised')}, delivered from {used('delivered')}.{read.folded > 0 && ` ${many(read.folded, 'row')} ${read.folded === 1 ? 'is' : 'are'} more of a shipment already counted. Each shipment counts once, and has arrived when its last part has.`}
            </p>
            {st.gave?.map((g) => (
              <p key={g.key} className="mt-0.5 text-small">
                We had taken “{g.column}” as the {label(g.key)}. You chose it for the {label(g.to)}, so that is what it is now.
              </p>
            ))}
          </div>
        )}
        {loaded && other && (
          <div ref={need} tabIndex={-1} className="max-w-[70ch] space-y-2 outline-none" data-testid="list-other">
            <p className="text-body font-medium">{other.looksLike ? `This looks like ${other.looksLike}.` : 'This does not look like a list of shipments.'}</p>
            <p className="text-body">
              {other.why} {other.bring}
            </p>
            <Btn kind="line" className="max-sm:!min-h-11" onClick={() => set({ ...st, answers: { ...st.answers, list: 'yes' } })}>
              It is a list of shipments
            </Btn>
          </div>
        )}
        {loaded && !other && (missing.length > 0 || broken) && (
          <div ref={need} tabIndex={-1} className="space-y-3 outline-none" data-testid="list-columns">
            {missing.length > 0 ? (
              <p className="max-w-[70ch] text-body" role="status">
                We looked for {need_.map(label).join(need_.length > 2 ? ', ' : ' and ')} in the headings of {st.name} and did not find {need_.length === 1 ? 'it' : 'them'}. Choose the column that holds {need_.length === 1 ? 'it' : 'each'}, or choose another file.
              </p>
            ) : (
              <p className="text-body text-red" role="alert">
                No shipment could be read from {st.name}: {broken}
              </p>
            )}
            <div className="grid max-w-[640px] gap-x-3 gap-y-2 sm:grid-cols-2">{(need_.length ? need_ : ['ref', 'promised', 'delivered']).map(select)}</div>
          </div>
        )}
        {loaded && !other && (
          <details>
            <summary className="cursor-pointer text-small text-muted underline underline-offset-2">{missing.length ? 'More columns' : 'Change a column'}</summary>
            <div className="mt-2 grid max-w-[900px] gap-x-3 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">{LIST_FIELDS.filter((f) => !need_.includes(f.key)).map((f) => select(f.key))}</div>
          </details>
        )}
        {read && !broken && (read.trouble || waits) && (
          <div ref={need} tabIndex={-1} className="space-y-2 outline-none" data-testid="list-questions">
            {read.trouble && (
              <p className="max-w-[80ch] rounded-card border border-line bg-amberbg px-4 py-3 text-body" role="alert">
                {read.trouble} No figure is shown.
              </p>
            )}
            {!read.trouble && asks(read.questions)}
          </div>
        )}
      </section>
      {read && !waits && !broken && (
        <div ref={answer} tabIndex={-1} className="outline-none">
          <Answer key={`${st.name}|${read.judged.length}|${read.judged[0]?.promised}`} read={read} asks={asks(read.questions)} st={st} words={words} onWho={(who) => set({ ...st, who })} onSaved={() => setSaved(st)} onUpdates={onUpdates} />
          {words.after}
        </div>
      )}
    </div>
  );
}

function Ask({ q, value, onAnswer }: { q: Question; value?: string; onAnswer: (v: string) => void }) {
  return (
    <div role="group" aria-labelledby={`ask-${q.id}`} className="max-w-[80ch] rounded-card border border-line bg-raise px-4 py-3" data-testid={`ask-${q.id}`}>
      <p className="text-small text-muted">{q.why}</p>
      <p id={`ask-${q.id}`} className="mt-0.5 text-body font-medium print:hidden">
        {q.ask}
      </p>
      <div className="mt-2 flex flex-wrap gap-2 print:hidden">
        {q.answers.map(([v, text]) => (
          <button key={v} type="button" aria-pressed={value === v} onClick={() => onAnswer(v)} className={cx('min-h-9 rounded-control border px-3 text-body font-medium max-sm:min-h-11', value === v ? 'border-ink bg-ink text-bg' : 'border-line bg-panel hover:bg-hover')}>
            {text}
          </button>
        ))}
      </div>
      {q.list && <Refs rows={q.list} label="Shipments this is about" />}
      {q.stuck && (
        <p className="mt-2 text-body" role="status">
          {q.stuck}
        </p>
      )}
    </div>
  );
}

function Answer({ read, asks, st, words, onWho, onSaved, onUpdates }: { read: ListRead; /** questions that do not hold the figure: beside it */ asks: ReactNode; st: Kept; words: LateWords; onWho: (v: string) => void; onSaved: () => void; onUpdates?: () => void }) {
  const page = useRef<HTMLDivElement>(null);
  // paper can't be opened: every list is printed open, and closed again after
  useEffect(() => {
    let shut: HTMLDetailsElement[] = [];
    const before = () => {
      shut = [...(page.current?.querySelectorAll('details') ?? [])].filter((d) => !d.open);
      shut.forEach((d) => (d.open = true));
    };
    const after = () => shut.forEach((d) => (d.open = false));
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  const s = useMemo(() => scoreList(read.judged), [read]);
  const not = read.left.length + read.open.length + read.notDue;
  const late = useMemo(() => read.judged.filter((x) => x.after > 0).sort((a, b) => b.after - a.after || a.promised - b.promised), [read]);
  const who = st.who.trim();
  const range = s.cell.lo != null && s.cell.hi != null ? `${PAST_PROMISED.format(s.cell.value!)}, likely range ${PAST_PROMISED.format(s.cell.lo)} to ${PAST_PROMISED.format(s.cell.hi)}` : '';
  return (
    <section className="bg-bg p-5 max-sm:px-0 max-sm:pt-3" aria-label="What the list shows">
      <div ref={page} className="mx-auto max-w-[1000px] rounded-card border border-line bg-panel p-6 max-sm:rounded-none max-sm:border-x-0 max-sm:p-4 print:border-0 print:p-0" data-testid="list-report">
        <header>
          <p className="text-small text-muted">
            Deliveries against the promised day{who && ` for ${who}`}
          </p>
          {st.simulated && <p className="mt-1 text-body font-medium text-amber">Made-up list: every shipment and carrier in it is invented, for practice.</p>}
          <h2 className="mt-1 text-page font-semibold leading-snug" data-testid="list-headline">
            {listHeadline(s, read.left)}
          </h2>
          <p className="mt-1 max-w-[80ch] text-small text-muted" data-testid="list-rule">
            After the promised day means delivered on a later date than promised, by the dates in your file. Times are not used, and nothing is allowed for.
          </p>
        </header>
        {read.notes.length > 0 && (
          <div className="mt-2 max-w-[80ch] rounded-card border border-line bg-amberbg px-4 py-2 text-body" data-testid="list-notes">
            {read.notes.map((x) => (
              <p key={x}>{x}</p>
            ))}
          </div>
        )}
        <div className="my-3 max-sm:mt-2 grid grid-cols-2 rounded-card border border-line md:grid-cols-4 [&>div:nth-child(2)]:max-md:border-r-0 [&>div:nth-child(n+3)]:max-md:border-t [&>div:nth-child(n+3)]:max-md:border-line max-sm:[&>div]:px-3" data-testid="list-figures">
          <Stat label={PAST_PROMISED.name} value={n0(s.late)} sub={range || 'nothing to judge'} tone={s.late ? 'red' : undefined} />
          <Stat label="Judged" value={n0(s.judged)} sub="shipments with both dates" />
          <Stat label="Typical days late" value={s.middle == null ? 'None' : s.middle.toLocaleString('en-IN')} sub={s.middle == null ? 'none was late' : `the middle of the late ones; the longest was ${n0(s.worst)}`} />
          <Stat label="Not judged" value={n0(not)} sub={not ? 'the reasons are below' : 'every shipment was judged'} />
        </div>
        {read.questions.length > 0 && (
          <div className="mb-3 space-y-2" data-testid="list-questions">
            {asks}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-4 print:hidden">
          <Btn kind="solid" className="max-sm:!min-h-11" onClick={() => (printEl(page.current), onSaved())}>
            Print or save as PDF
          </Btn>
          <ExportXlsx label="Download Excel" spec={() => sheet(read, s, who, st.simulated, words.audience)} onDone={onSaved} />
          {!st.simulated && (
            <label className="text-small">
              <span className="mr-2 text-muted">{words.who.label}</span>
              <input className="h-9 w-56 max-w-full rounded-control border border-line bg-raise px-2 text-body max-sm:h-11" value={st.who} placeholder={words.who.hint} onChange={(e) => onWho(e.target.value)} aria-label={words.who.label} />
            </label>
          )}
        </div>

        {read.open.length > 0 && (
          <div className="mt-4 rounded-card border border-line bg-amberbg px-4 py-3" data-testid="list-open">
            <h3 className="text-body font-semibold">
              {many(read.open.length, 'shipment')} {read.open.length === 1 ? 'has' : 'have'} no delivery date, and the promised day has passed. Did {read.open.length === 1 ? 'it' : 'they'} arrive?
            </h3>
            <p className="mt-0.5 max-w-[80ch] text-body">
              {read.open.length === 1 ? 'It' : 'Each'} may be late, or the date may be missing from the list. {read.open.length === 1 ? 'It is' : 'They are'} not counted as late. The list runs to {dayText(read.end!)}.
            </p>
            <Refs rows={read.open.map((x) => ({ ref: x.ref, text: `promised ${short(x.promised)}${x.carrier ? `, ${x.carrier}` : ''}` }))} label="Shipments with no delivery date" />
          </div>
        )}

        {s.judged > 0 && <Days js={read.judged} open={read.open.length} />}
        <Groups title="By carrier" one="Carrier" rows={s.carriers} none="Choose the carrier column above to see this by carrier." />
        {s.routes.length > 0 && <Groups title="By route" one="Route" rows={s.routes} none="" />}
        <Late rows={late} />
        <Left read={read} />

        <div className="mt-6 rounded-card border border-line bg-bg px-4 py-3" data-testid="list-cannot">
          <h3 className="text-section font-semibold">What this can’t tell you</h3>
          <p className="mt-1 max-w-[80ch] text-body">{words.cannot ?? 'Your list does not show what you knew on each day, so we can’t say which of these shipments the app would have warned you about. It also doesn’t say why a shipment was late, or whose fault it was.'}</p>
          {words.updates && onUpdates && (
            <Btn className="mt-2 max-sm:!min-h-11 print:hidden" onClick={onUpdates}>
              {words.updates}
            </Btn>
          )}
        </div>
        <p className="mt-4 border-t border-line pt-2 text-small text-muted">Prepared with 4PL OS from {st.name}. The file was read in the browser and not stored.</p>
      </div>
    </section>
  );
}

/** Any past day: how many were past their promised day and had not arrived. Looking back, so it is worded as what happened. */
function Days({ js, open }: { js: Listed[]; open: number }) {
  const by = useMemo(() => overdueByDay(js), [js]);
  const most = by ? by.counts.reduce((a, n) => Math.max(a, n), 0) : 0;
  const [i, setI] = useState(() => (by ? by.counts.indexOf(most) : 0));
  if (!by) return null;
  if (!most) return <p className="mt-5 text-body text-muted">No shipment was past its promised day for longer than a day, so there is no day to look back at.</p>;
  const n = by.counts.length;
  const day = by.from + i;
  const there = overdueOn(js, day);
  const [W, HT] = [1000, 90];
  const x = (k: number) => (k / n) * W;
  const area = `M0 ${HT}${by.counts.map((c, k) => `L${x(k).toFixed(1)} ${(HT - (c / most) * (HT - 6)).toFixed(1)}L${x(k + 1).toFixed(1)} ${(HT - (c / most) * (HT - 6)).toFixed(1)}`).join('')}L${W} ${HT}Z`;
  return (
    <div className="mt-6" data-testid="list-days">
      <h3 className="text-section font-semibold">Look back at any day</h3>
      <p className="mt-1 max-w-[80ch] text-body" data-testid="list-day" aria-live="polite">
        On {dayText(day)}, {!there.length ? 'every shipment past its promised day had arrived.' : there.length === 1 ? '1 shipment was past its promised day and had not arrived.' : `${n0(there.length)} shipments were past their promised day and had not arrived.`}
      </p>
      <p className="max-w-[80ch] text-small text-muted">
        This is what happened, by the dates in your list. It does not say that anybody knew it on the day.{open > 0 && ` The ${many(open, 'shipment')} with no delivery date ${open === 1 ? 'is' : 'are'} not in it.`}
      </p>
      <svg viewBox={`0 0 ${W} ${HT}`} preserveAspectRatio="none" className="mt-2 block h-[90px] w-full border-b border-line" role="img" aria-label={`Shipments past their promised day and not arrived, for each day: the most was ${n0(most)}`}>
        <path d={area} fill="var(--s1)" fillOpacity={0.35} />
        <rect x={x(i)} width={Math.max(W / n, 3)} y={0} height={HT} fill="var(--s1)" />
      </svg>
      <input type="range" min={0} max={n - 1} step={1} value={i} onChange={(e) => setI(Number(e.target.value))} aria-label="Day" aria-valuetext={`${dayText(day)}: ${n0(there.length)}`} className="block h-9 w-full accent-[var(--s1)] max-sm:h-11 print:hidden" />
      <div className="flex justify-between text-small text-muted">
        <span>{short(by.from)}</span>
        <span>most on one day: {n0(most)}</span>
        <span>{short(by.from + n - 1)}</span>
      </div>
      {there.length > 0 && <Refs open rows={there.map((j) => ({ ref: j.ref, text: `promised ${short(j.promised)}, arrived ${short(j.delivered)}${j.carrier ? `, ${j.carrier}` : ''}` }))} label="Shipments past their promised day" />}
    </div>
  );
}

const SHOW = 8;
function Refs({ rows, label, open = false }: { rows: { ref: string; text: string }[]; label: string; open?: boolean }) {
  const [all, setAll] = useState(false);
  const list = (
    <>
      <ul className="tnum mt-1 text-body" aria-label={label}>
        {rows.slice(0, 300).map((r, i) => (
          <li key={`${r.ref}|${i}`} className={cx('border-b border-line2 py-1 last:border-b-0', i >= SHOW && !all && 'hidden print:list-item')}>
            <span className="mono">{r.ref}</span> <span className="text-muted">{r.text}</span>
          </li>
        ))}
      </ul>
      {rows.length > SHOW && !all && (
        <button className="mt-1 min-h-9 text-small underline underline-offset-2 max-sm:min-h-11 print:hidden" onClick={() => setAll(true)}>
          Show all {n0(rows.length)}
        </button>
      )}
      {all && rows.length > 300 && <p className="text-small text-muted">{n0(rows.length - 300)} more in the Excel file.</p>}
    </>
  );
  if (open) return list;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-body underline underline-offset-2 max-sm:py-2">Which ones</summary>
      {list}
    </details>
  );
}

const SAID: Record<Group['verdict'], string> = { worse: 'Late more often than the others', better: 'Late less often than the others', unclear: 'No clear difference', few: 'Too few to compare' };
function Groups({ title, one, rows, none }: { title: string; one: string; rows: Group[]; none: string }) {
  const [all, setAll] = useState(false);
  return (
    <div className="mt-6">
      <h3 className="text-section font-semibold">{title}</h3>
      {!rows.length ? (
        <p className="text-body text-muted">{none}</p>
      ) : (
        <>
          <p className="max-w-[80ch] text-small text-muted">Each is set against all the others. A difference is named only when it is more than chance, and only from {LIST_MIN} shipments.</p>
          <table className="tnum mt-1 w-full text-body" aria-label={title}>
            <thead>
              <tr className="border-b border-line">
                <th className={th}>{one}</th>
                <th className={cx(th, 'text-right')}>Late</th>
                <th className={cx(th, 'text-right')}>Shipments</th>
                <th className={cx(th, 'max-sm:hidden')}>Share late, likely range</th>
                <th className={cx(th, 'max-sm:hidden')}>Beside the others</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, all ? 200 : 10).map((g) => (
                <tr key={g.name} className="border-b border-line2">
                  <td className={td}>
                    {g.name}
                    <span className={cx('block text-small sm:hidden', g.verdict === 'worse' ? 'font-semibold text-red' : 'text-muted')}>{SAID[g.verdict]}</span>
                  </td>
                  <td className={cx(td, 'text-right')}>{n0(g.late)}</td>
                  <td className={cx(td, 'text-right')}>{n0(g.cell.n)}</td>
                  <td className={cx(td, 'text-muted max-sm:hidden')}>{g.verdict === 'few' ? '–' : `${PAST_PROMISED.format(g.cell.value!)}, ${PAST_PROMISED.format(g.cell.lo!)} to ${PAST_PROMISED.format(g.cell.hi!)}`}</td>
                  <td className={cx(td, 'max-sm:hidden', g.verdict === 'worse' ? 'font-semibold text-red' : g.verdict === 'better' ? '' : 'text-muted')}>{SAID[g.verdict]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 10 && !all && (
            <button className="mt-1 min-h-9 text-small underline underline-offset-2 max-sm:min-h-11 print:hidden" onClick={() => setAll(true)}>
              Show all {n0(rows.length)}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function Late({ rows }: { rows: Listed[] }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  return (
    <div className="mt-6">
      <h3 className="text-section font-semibold">Each late shipment, the longest first</h3>
      <table className="tnum mt-1 w-full text-body" aria-label="Late shipments">
        <thead>
          <tr className="border-b border-line">
            <th className={th}>Shipment</th>
            <th className={cx(th, 'max-sm:hidden')}>Carrier and route</th>
            <th className={th}>Promised</th>
            <th className={th}>Delivered</th>
            <th className={cx(th, 'text-right')}>Days late</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 300).map((x, i) => {
            const where = [x.carrier, x.origin && x.destination && `${x.origin} to ${x.destination}`].filter(Boolean).join(', ');
            return (
              <tr key={`${x.ref}|${x.rows[0]}`} className={cx('border-b border-line2', i >= 20 && !all && 'hidden print:table-row')}>
                <td className={td}>
                  <span className="mono">{x.ref}</span>
                  <span className="block text-small text-muted sm:hidden">{where}</span>
                  <span className="block text-small text-muted">row {x.rows[0]}</span>
                </td>
                <td className={cx(td, 'max-sm:hidden')}>{where}</td>
                <td className={td}>{short(x.promised)}</td>
                <td className={td}>{short(x.delivered)}</td>
                <td className={cx(td, 'text-right font-medium')}>{n0(x.after)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > 20 && !all && (
        <button className="mt-1 min-h-9 text-small underline underline-offset-2 max-sm:min-h-11 print:hidden" onClick={() => setAll(true)}>
          Show all {n0(rows.length)}
        </button>
      )}
      {all && rows.length > 300 && <p className="text-small text-muted">{n0(rows.length - 300)} more in the Excel file.</p>}
    </div>
  );
}

function Left({ read }: { read: ListRead }) {
  const by = (Object.keys(LEFT_OUT) as LeftOut[]).map((why) => [why, read.left.filter((x) => x.why === why)] as const).filter(([, xs]) => xs.length);
  const noRef = read.errors.filter((e) => e.msg === 'no shipment reference');
  if (!by.length && !read.open.length && !read.notDue && !noRef.length) return null;
  return (
    <div className="mt-6" data-testid="list-left">
      <h3 className="text-section font-semibold">What was not judged, and why</h3>
      <ul className="mt-1 text-body">
        {read.open.length > 0 && <li className="border-b border-line2 py-1.5">{n0(read.open.length)}: no delivery date, and the promised day has passed</li>}
        {read.notDue > 0 && <li className="border-b border-line2 py-1.5">{n0(read.notDue)}: no delivery date, and not due by the end of the list</li>}
        {by.map(([why, xs]) => (
          <li key={why} className="border-b border-line2 py-1.5">
            {n0(xs.length)}: {LEFT_OUT[why].replace(/^./, (c) => c.toLowerCase())}
            <Refs rows={xs.map((x) => ({ ref: x.ref, text: `row ${x.rows.slice(0, 4).join(', ')}${x.rows.length > 4 ? ' and more' : ''}` }))} label={LEFT_OUT[why]} />
          </li>
        ))}
        {noRef.length > 0 && <li className="py-1.5">{many(noRef.length, 'row')} with no shipment reference, left out: row {noRef.slice(0, 6).map((e) => e.row).join(', ')}{noRef.length > 6 ? ' and more' : ''}</li>}
      </ul>
    </div>
  );
}

const ms = (d: number) => d * 864e5;
const sheet = (r: ListRead, s: ListScore, who: string, simulated: boolean, audience: SheetSpec['audience'] = 'internal'): SheetSpec => ({
  title: `Deliveries against the promised day${who ? ` for ${who}` : ''}`,
  audience,
  simulated,
  dataLine: simulated ? 'From a made-up shipment list.' : 'From your own shipment list, read in the browser and not stored by 4PL OS.',
  note: [listHeadline(s, r.left), 'After the promised day means delivered on a later date than promised, by the dates in the file.', ...r.notes, r.open.length ? `${many(r.open.length, 'shipment')} with no delivery date and a promised day that has passed: not counted as late.` : '', simulated ? 'Made-up list, for practice.' : ''].filter(Boolean).join(' '),
  columns: [
    { key: 'ref', label: 'Shipment' },
    { key: 'carrier', label: 'Carrier' },
    { key: 'origin', label: 'From' },
    { key: 'destination', label: 'To' },
    { key: 'promised', label: 'Promised', type: 'date' },
    { key: 'delivered', label: 'Delivered', type: 'date' },
    { key: 'after', label: 'Days after the promised day', type: 'number' },
    { key: 'said', label: 'Result' },
    { key: 'row', label: 'Row in the file', type: 'number' },
  ],
  rows: [
    ...r.judged.map((x) => ({ ref: x.ref, carrier: x.carrier, origin: x.origin, destination: x.destination, promised: ms(x.promised), delivered: ms(x.delivered), after: Math.max(0, x.after), said: x.after > 0 ? 'After the promised day' : 'By the promised day', row: x.rows[0] })),
    ...r.open.map((x) => ({ ref: x.ref, carrier: x.carrier, promised: ms(x.promised), said: 'Not judged: no delivery date, and the promised day has passed', row: x.rows[0] })),
    ...r.left.map((x) => ({ ref: x.ref, said: `Not judged: ${LEFT_OUT[x.why].replace(/^./, (c) => c.toLowerCase())}`, row: x.rows[0] })),
  ],
});
