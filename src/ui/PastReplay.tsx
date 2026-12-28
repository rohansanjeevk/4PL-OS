// Late warnings on a company's own past (#1405): a tracking history file in, and what the app would have warned of, missed and
// got wrong, day by day, with only what was known each day (kernel/pastreplay.ts).
//
// The file stays in this page. It is read and replayed in a background worker, held only in memory, and never recorded as an
// event, written to the store or browser storage, or sent anywhere. Reloading or closing the page clears it, and the browser
// asks first. The page opens with the misses and the false alarms.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { runTask } from '@/kernel/workers';
import { aheadOf, fateOf, NOTICE_BANDS, PAST_FIELDS, pastHeadline, pastLeftOut, pastTable, REFUSED_LABEL, scorePast, type Fate, type Judged, type PastResult, type PastScore, type Share, type SideScore } from '@/kernel/pastreplay';
import { PAST_SAMPLE_NAME, samplePast } from '@/kernel/pastreplaysample';
import { MAX_FILE_MB } from '@/kernel/pastfile';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { ruleName } from '@/kernel/rules';
import { guessMapping, missingFields, type RowError, type SheetMapping, type SheetSpec } from '@/kernel/sheets';
import type { Mode } from '@/kernel/types';
import { Btn, cx, Intro, PageHead, Waiting } from './bits';
import { ExportXlsx } from './xlsx';
import { printEl } from './ProspectAudit';

interface Kept {
  who: string;
  name: string;
  rows: string[][] | null;
  map: SheetMapping;
  mode: Mode | '';
  /** a person has looked at the columns */
  checked: boolean;
  simulated: boolean;
  notice: number;
  result: PastResult | null;
}
const NOTHING: Kept = { who: '', name: '', rows: null, map: {}, mode: '', checked: false, simulated: false, notice: 1, result: null };
// held in this module, not in the store, so moving to another tab and back keeps the file; a reload clears it
let kept: Kept = NOTHING;

const n0 = (x: number) => x.toLocaleString('en-IN');
const pc = (x: number) => `${Math.round(x * 100)}%`;
const shareText = (s: Share) => (s.range ? `${n0(s.k)} of ${n0(s.n)}` : 'none');
const rangeText = (s: Share) => (s.range ? `${pc(s.k / s.n)}, range ${pc(s.range[0])} to ${pc(s.range[1])}` : '');
/** India time, as the file is read */
const at = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const days = (d: number) => `${d < 10 ? d.toFixed(1) : Math.round(d)} day${d.toFixed(1) === '1.0' ? '' : 's'}`;
const FATE: Record<Fate, string> = { caught: 'Warned of in time', withdrawn: 'Warned, then taken back', tooLate: 'Warned too late', never: 'Never warned' };
const sel = 'h-7 w-full rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px]';
const th = 'py-1 pr-3 text-left font-normal text-[11.5px] text-muted';
const td = 'py-1 pr-3 align-top';

export function PastReplay() {
  const k = useKernel();
  const [st, setSt] = useState<Kept>(kept);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const turn = useRef(0); // an answer for a file since cleared or changed is dropped
  const set = (next: Partial<Kept>) => {
    kept = { ...kept, ...next };
    setSt(kept);
  };
  const loaded = !!st.rows;
  useEffect(() => {
    if (!loaded) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [loaded]);
  useEffect(() => () => void turn.current++, []);

  const headers = useMemo(() => (st.rows ? pastTable(st.rows).headers.filter(Boolean) : []), [st.rows]);
  const missing = st.rows ? missingFields(st.map, PAST_FIELDS) : [];
  const take = (name: string, rows: string[][], simulated: boolean) => set({ name, rows, map: guessMapping(pastTable(rows).headers, PAST_FIELDS), mode: '', checked: simulated, simulated, result: null, ...(simulated ? { who: PAST_SAMPLE_NAME } : kept.simulated ? { who: '' } : {}) });

  const open = async (f: File) => {
    setErr(null);
    if (f.size > MAX_FILE_MB * 1024 * 1024) return setErr(`This file is ${Math.ceil(f.size / 1024 / 1024)} MB; the most is ${MAX_FILE_MB} MB. Split it by month and choose one part.`);
    const mine = ++turn.current;
    setBusy('Reading the file…');
    try {
      const rows = await runTask('pastRows', f.name, await f.arrayBuffer());
      if (mine === turn.current) take(f.name, rows, false);
    } catch {
      if (mine === turn.current) setErr('This file could not be read. Save it as an Excel (.xlsx) or CSV file, then choose it again.');
    } finally {
      if (mine === turn.current) setBusy(null);
    }
  };
  const run = async () => {
    if (!st.rows) return;
    setErr(null);
    const mine = ++turn.current;
    setBusy('Replaying the days…');
    try {
      const result = await runTask('pastReplay', st.rows, st.map, st.mode || undefined);
      if (mine === turn.current) set({ result });
    } catch {
      if (mine === turn.current) setErr('The replay could not finish. Check the columns and try again.');
    } finally {
      if (mine === turn.current) setBusy(null);
    }
  };
  const clear = () => {
    turn.current++;
    kept = NOTHING;
    setSt(NOTHING);
    setBusy(null);
    setErr(null);
  };
  const ready = loaded && !missing.length && (!!st.map.mode || !!st.mode) && st.checked;

  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Late warnings on a company’s own past"
        sub={
          <Intro
            className=""
            more="Each day of the file is replayed at 08:00 India time with only the updates received by then, at the settings the app came with. The outcome of each shipment is opened only after the last day. Warnings from the wider network and from code the app writes itself are not part of this. Reloading or closing the page clears the file. A report you save stays on your computer."
          >
            Load about six months of tracking history to see which late shipments the app would have warned of, and which it would have missed. The file stays in this browser: nothing is saved to your workspace or sent anywhere.
          </Intro>
        }
      />
      <section className="space-y-3 border-b border-line bg-bg px-5 py-4" aria-label="Tracking history">
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[12.5px]">
            <span className="mr-2 text-muted">Company</span>
            <input className="h-7 w-64 max-w-full rounded-[4px] border border-line bg-raise px-2 text-[12.5px]" value={st.who} placeholder="Their name, for the report" onChange={(e) => set({ who: e.target.value })} aria-label="Company name" />
          </label>
          <label className="inline-flex h-7 cursor-pointer items-center rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium focus-within:ring-2 focus-within:ring-ai hover:bg-hover">
            {loaded ? 'Choose another file' : 'Choose an Excel or CSV file'}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={!!busy}
              className="sr-only"
              aria-label="Tracking history file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void open(f);
              }}
            />
          </label>
          {k.canSimulate && (
            <Btn disabled={!!busy} onClick={() => (setErr(null), take('made-up-six-months.csv', samplePast().rows, true))}>
              Try a made-up six months
            </Btn>
          )}
          {loaded && (
            <Btn kind="line" onClick={clear}>
              Clear the file
            </Btn>
          )}
        </div>
        {!loaded && (
          <p className="max-w-[90ch] text-small text-muted">
            One row for each update: the shipment, the step, its planned date, the actual or expected date, and when your team received it. An expected date with no received time is not used, because it may have been written later.
          </p>
        )}
        {st.simulated && <p className="text-small text-amber">Made-up file: every shipment in it follows a story we wrote, for practice.</p>}
        {busy && (
          <Waiting inline className="text-small">
            {busy}
          </Waiting>
        )}
        {err && <p className="text-body text-red" role="alert">{err}</p>}
        {loaded && (
          <div className="space-y-2" data-testid="past-columns">
            <p className="text-body">
              {st.name}: {n0(st.rows!.length)} lines. {missing.length ? <span className="text-red">Choose a column for {missing.join(', ')}.</span> : 'Check that each column is the right one.'}
            </p>
            <div className="grid max-w-[900px] gap-x-3 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {PAST_FIELDS.map((f) => (
                <label key={f.key} className="text-[11.5px]">
                  <span className={cx(f.required && !st.map[f.key] && 'text-red')}>
                    {f.label}
                    {f.required ? '' : ' (optional)'}
                    {f.hint ? <span className="text-muted">: {f.hint}</span> : null}
                  </span>
                  <select className={sel} value={st.map[f.key] ?? ''} onChange={(e) => set({ map: { ...st.map, [f.key]: e.target.value }, checked: false, result: null })} aria-label={`Column for ${f.label}`}>
                    <option value="">Not in the file</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              {!st.map.mode && (
                <label className="text-[11.5px]">
                  <span className={cx(!st.mode && 'text-red')}>How everything in this file travels</span>
                  <select className={sel} value={st.mode} onChange={(e) => set({ mode: e.target.value as Mode | '', result: null })} aria-label="Mode for the whole file">
                    <option value="">Choose</option>
                    <option value="ocean">Ocean</option>
                    <option value="air">Air</option>
                    <option value="road">Road</option>
                  </select>
                </label>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-body">
                <input type="checkbox" checked={st.checked} onChange={(e) => set({ checked: e.target.checked })} /> I have checked the columns
              </label>
              <Btn kind="solid" disabled={!ready || !!busy} onClick={run}>
                {st.result ? 'Replay again' : 'Replay the days'}
              </Btn>
            </div>
          </div>
        )}
      </section>
      {st.result && <Report r={st.result} st={st} onNotice={(notice) => set({ notice })} />}
    </div>
  );
}

function Report({ r, st, onNotice }: { r: PastResult; st: Kept; onNotice: (d: number) => void }) {
  const page = useRef<HTMLDivElement>(null);
  const now = useMemo(() => scorePast(r.asRead, st.notice), [r, st.notice]);
  const later = useMemo(() => (r.dayLater ? scorePast(r.dayLater, st.notice) : null), [r, st.notice]);
  const lines = pastHeadline(now, later);
  const who = st.who.trim() || 'this company';
  const missed = r.asRead.filter((j) => j.late && fateOf(j.planned, j.app, st.notice) !== 'caught');
  const wolf = r.asRead.filter((j) => !j.late && j.app.length);
  return (
    <section className="bg-bg p-5" aria-label="What the replay found">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="text-body">
          <span className="mr-2 text-muted">Least notice that is of use</span>
          <select className="h-7 rounded-[4px] border border-line bg-raise px-1.5 text-body" value={st.notice} onChange={(e) => onNotice(Number(e.target.value))} aria-label="Least notice that is of use">
            {[0, 1, 2, 3, 5, 7].map((d) => (
              <option key={d} value={d}>
                {d === 0 ? 'any, before planned delivery' : `${d} day${d === 1 ? '' : 's'}`}
              </option>
            ))}
          </select>
        </label>
        <Btn kind="line" onClick={() => printEl(page.current)}>
          Print or save as PDF
        </Btn>
        <ExportXlsx label="Download Excel" spec={() => sheet(r, now, who, st.simulated)} />
      </div>
      <div ref={page} className="mx-auto max-w-[1000px] rounded-[4px] border border-line bg-panel p-6 max-sm:p-4 print:border-0 print:p-0" data-testid="past-report">
        <header className="border-b border-line pb-3">
          <p className="text-small text-muted">Late warnings on the past of {who}</p>
          {st.simulated && <p className="mt-1 text-body font-medium text-amber">Made-up file. These figures show that the arithmetic works, not how well the app does.</p>}
          <h2 className="mt-1 text-page font-semibold leading-snug" data-testid="past-headline">
            {lines.slice(0, now.against.verdict === 'better' ? 2 : 3).join(' ')}
          </h2>
          <p className="mt-1 text-body">{lines.slice(now.against.verdict === 'better' ? 2 : 3).join(' ')}</p>
          <p className="mt-1 text-body" data-testid="past-leftout">
            {pastLeftOut(r.read)}
            {now.undelivered > 0 && ` ${n0(now.undelivered)} of the late ones ${now.undelivered === 1 ? 'was' : 'were'} still not delivered when the file ends.`}
          </p>
          <ul className="mt-2 list-disc space-y-0.5 pl-4 text-small text-muted" data-testid="past-assumptions">
            {r.read.undated > 0 && (
              <li>
                {n0(r.read.undated)} of {n0(r.read.updates)} updates have no received time. They count from their own date, which is the earliest you could have known, so the second set of figures shows what a day’s delay would do.
              </li>
            )}
            {r.read.refusedExpected.length > 0 && <li>{n0(r.read.refusedExpected.length)} expected dates have no received time and were not used: they may have been written later.</li>}
            <li>The app looked once a day, at 08:00 India time. Times are read as India time unless the file gives a zone.</li>
            <li>The planned dates are taken as agreed before each shipment started.</li>
          </ul>
        </header>

        <Versus now={now} later={later} simulated={st.simulated} />
        <Notice now={now} />
        <Ships title="Late shipments it missed" label="Missed" rows={missed} notice={st.notice} empty="None: every late shipment was warned of in time." />
        <Ships title="False alarms" label="False alarms" rows={wolf} notice={st.notice} empty="None: every shipment it warned of came late." />
        <Problems r={r} />
      </div>
    </section>
  );
}

function Versus({ now, later, simulated }: { now: PastScore; later: PastScore | null; simulated: boolean }) {
  const rows: [string, (s: SideScore) => Share | number, string?][] = [
    ['Late shipments missed', (s) => s.missed, OTHER_DEFINITIONS.pastWarned.definition],
    ['Warned, then taken back', (s) => s.withdrawn],
    ['Warned too late', (s) => s.tooLate],
    ['Never warned', (s) => s.never],
    ['Warnings that were false alarms', (s) => s.falseAlarms, OTHER_DEFINITIONS.pastFalse.definition],
    ['Shipments judged right', (s) => s.right, OTHER_DEFINITIONS.pastRight.definition],
  ];
  const cell = (v: Share | number) =>
    typeof v === 'number' ? (
      n0(v)
    ) : (
      <>
        {shareText(v)}
        <span className="block text-small text-muted">{rangeText(v)}</span>
      </>
    );
  const a = now.against;
  const pts = (x: number) => `${x > 0 ? '+' : ''}${Math.round(x * 100)}`;
  const said = {
    better: 'On this file the app judged more shipments right than the plain rule',
    worse: 'On this file the plain rule judged more shipments right than the app',
    unclear: 'On this file there is no clear difference between the app and the plain rule',
    few: 'Too few shipments to say whether the app does better than the plain rule',
  }[a.verdict];
  return (
    <>
      <h3 className="mt-4 text-section font-semibold">Beside a plain rule</h3>
      <p className="text-small text-muted">The plain rule warns when a step is past its planned time and nothing is reported. It needs no app.</p>
      <div className="scroll-x">
        <table className="tnum mt-1 w-full text-body" aria-label="The app beside a plain rule">
          <thead>
            <tr className="border-b border-line">
              <th className={th}></th>
              <th className={th}>The app</th>
              <th className={th}>Plain rule</th>
              {later && <th className={th}>The app, if updates with no received time came a day later</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, f, def], i) => (
              <tr key={label} className="border-b border-line2">
                <th scope="row" className={cx(td, 'text-left font-normal', i > 0 && i < 4 && 'pl-4 text-muted')} title={def}>
                  {label}
                </th>
                <td className={td}>{cell(f(now.app))}</td>
                <td className={td}>{cell(f(now.plain))}</td>
                {later && <td className={td}>{cell(f(later.app))}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-body" data-testid="past-against">
        {said}
        {a.lo != null ? `: ${pts(a.gain)} in every 100, range ${pts(a.lo)} to ${pts(a.hi!)}.` : '.'}
        {simulated && <span className="font-medium text-amber"> This means nothing about the app: we chose the stories in this made-up file.</span>}
      </p>
      {now.silent > 0 && <p className="mt-1 text-small text-muted">The app would also have asked about {n0(now.silent)} truck{now.silent === 1 ? '' : 's'} that had gone silent. That is a question to the transporter, not a warning of lateness, so it is not counted here.</p>}
    </>
  );
}

const BAND = ['under 1 day', '1 to 3 days', '3 to 7 days', '7 days or more'];
/** How far ahead the warnings came: bars for the app and the plain rule, with their counts written out. */
function Notice({ now }: { now: PastScore }) {
  const most = Math.max(1, ...now.app.notice.bands, ...now.plain.notice.bands);
  const mid = (s: SideScore) => (s.notice.median == null ? 'none' : `${days(s.notice.median)}${s.notice.range ? `, range ${days(s.notice.range[0])} to ${days(s.notice.range[1])}` : ''}`);
  return (
    <>
      <h3 className="mt-5 text-section font-semibold">How many days ahead</h3>
      <p className="text-small text-muted">Late shipments with a warning standing, by the days from when it began to planned delivery. In the middle: the app {mid(now.app)}; the plain rule {mid(now.plain)}.</p>
      <div className="scroll-x">
        <table className="tnum mt-1 w-full text-body" aria-label="Days ahead">
          <thead>
            <tr className="border-b border-line">
              <th className={th}>Notice</th>
              <th className={th}>The app</th>
              <th className={th}>Plain rule</th>
            </tr>
          </thead>
          <tbody>
            {NOTICE_BANDS.map((_, i) => (
              <tr key={i} className="border-b border-line2">
                <th scope="row" className={cx(td, 'whitespace-nowrap text-left font-normal')}>{BAND[i]}</th>
                {[now.app, now.plain].map((s, c) => (
                  <td key={c} className={cx(td, 'w-[38%]')}>
                    <span className="flex items-center gap-2">
                      <span className="w-10 shrink-0 text-right">{n0(s.notice.bands[i])}</span>
                      <span className="h-2.5 flex-1" aria-hidden>
                        <span className="block h-full rounded-r-[3px]" style={{ width: `${(s.notice.bands[i] / most) * 100}%`, background: c ? 'var(--muted)' : 'var(--s1)' }} />
                      </span>
                    </span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const SHOW = 40;
function lateText(j: Judged) {
  return j.lateH == null ? 'Still not delivered when the file ends' : `${at(j.delivered!)}, ${Math.abs(j.lateH) >= 48 ? days(Math.abs(j.lateH) / 24) : `${Math.round(Math.abs(j.lateH))} h`} ${j.lateH > 0 ? 'late' : 'early'}`;
}
/** Every warning on a shipment, with the days it stood. */
const stoodText = (j: Judged) => j.app.map((w) => `${ruleName(w.rule)}: ${at(w.from)}${w.to ? ` until ${at(w.to)}` : ''}`).join('; ') || 'No warning';

function Ships({ title, label, rows, notice, empty }: { title: string; label: string; rows: Judged[]; notice: number; empty: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows.slice(0, 500) : rows.slice(0, SHOW);
  return (
    <>
      <h3 className="mt-5 text-section font-semibold">
        {title} <span className="tnum font-normal text-muted">{n0(rows.length)}</span>
      </h3>
      {!rows.length ? (
        <p className="text-body text-muted">{empty}</p>
      ) : (
        <div className="scroll-x">
          <table className="tnum mt-1 w-full text-body" aria-label={label}>
            <thead>
              <tr className="border-b border-line">
                <th className={th}>Shipment</th>
                <th className={th}>Promised</th>
                <th className={th}>Delivered</th>
                <th className={th}>What the app would have said</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((j) => (
                <tr key={j.id} className="border-b border-line2">
                  <td className={cx(td, 'mono whitespace-nowrap')}>{j.ref}</td>
                  <td className={td}>{at(j.planned)}</td>
                  <td className={td}>{lateText(j)}</td>
                  <td className={td}>
                    {j.late && <span className="block font-medium">{FATE[fateOf(j.planned, j.app, notice)]}</span>}
                    <span className="text-small text-muted">{stoodText(j)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > shown.length &&
        (all ? (
          <p className="mt-1 text-small text-muted">{n0(rows.length - shown.length)} more in the Excel file.</p>
        ) : (
          <button className="mt-1 text-small text-muted underline print:hidden" onClick={() => setAll(true)}>
            Show more
          </button>
        ))}
    </>
  );
}

function Problems({ r }: { r: PastResult }) {
  const list = (rows: RowError[], label: string) => (
    <details className="mt-1">
      <summary className="cursor-pointer text-body">
        {label}: {n0(rows.length)}
      </summary>
      <ul className="mt-1 max-h-48 overflow-auto text-small text-muted" aria-label={label}>
        {rows.slice(0, 200).map((e, i) => (
          <li key={i}>
            Row {n0(e.row)}: {e.msg}
          </li>
        ))}
        {rows.length > 200 && <li>and {n0(rows.length - 200)} more</li>}
      </ul>
    </details>
  );
  if (!r.read.unjudged.length && !r.read.errors.length && !r.read.refusedExpected.length) return null;
  return (
    <>
      <h3 className="mt-5 text-section font-semibold">What was not used, and why</h3>
      {r.read.unjudged.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer text-body">Shipments left out: {n0(r.read.unjudged.length)}</summary>
          <ul className="mt-1 max-h-48 overflow-auto text-small text-muted" aria-label="Shipments left out">
            {r.read.unjudged.slice(0, 200).map((u, i) => (
              <li key={i}>
                <span className="mono">{u.ref}</span>: {REFUSED_LABEL[u.why]}
              </li>
            ))}
            {r.read.unjudged.length > 200 && <li>and {n0(r.read.unjudged.length - 200)} more</li>}
          </ul>
        </details>
      )}
      {r.read.errors.length > 0 && list(r.read.errors, 'Rows with a problem, left out')}
      {r.read.refusedExpected.length > 0 && list(r.read.refusedExpected, 'Expected dates not used')}
    </>
  );
}

const sheet = (r: PastResult, s: PastScore, who: string, simulated: boolean): SheetSpec => ({
  title: `Late warnings on the past of ${who}`,
  audience: 'internal',
  simulated,
  dataLine: 'From the company’s own tracking history file. One look a day at 08:00 India time.',
  note: [...pastHeadline(s, null), pastLeftOut(r.read), simulated ? 'Made-up file: this says nothing about how well the app does.' : ''].filter(Boolean).join(' '),
  columns: [
    { key: 'ref', label: 'Shipment' },
    { key: 'planned', label: 'Promised', type: 'datetime' },
    { key: 'delivered', label: 'Delivered', type: 'datetime' },
    { key: 'lateH', label: 'Hours after promise', type: 'number', dp: 1 },
    { key: 'late', label: 'Late' },
    { key: 'app', label: 'The app' },
    { key: 'appDays', label: 'Days ahead', type: 'number', dp: 1 },
    { key: 'said', label: 'Its warnings' },
    { key: 'plain', label: 'Plain rule' },
    { key: 'plainDays', label: 'Plain rule, days ahead', type: 'number', dp: 1 },
  ],
  rows: r.asRead.map((j) => {
    const what = (w: Judged['app']) => (j.late ? FATE[fateOf(j.planned, w, s.noticeDays)] : w.length ? 'False alarm' : 'Quiet');
    return { ref: j.ref, planned: j.planned, delivered: j.delivered, lateH: j.lateH, late: j.late ? (j.delivered == null ? 'Yes, not delivered when the file ends' : 'Yes') : 'No', app: what(j.app), appDays: j.late ? aheadOf(j.planned, j.app, s.noticeDays) : null, said: j.app.length ? stoodText(j) : '', plain: what(j.plain), plainDays: j.late ? aheadOf(j.planned, j.plain, s.noticeDays) : null };
  }),
});
