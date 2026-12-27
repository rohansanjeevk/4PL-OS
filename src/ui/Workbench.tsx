import { useEffect, useMemo, useRef, useState } from 'react';
import { revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import type { ShipmentState } from '@/kernel/types';
import { buildRows } from '@/kernel/metrics';
import { run, SqlError, type Result } from '@/kernel/sqlmini';
import { buildTables, projectQueries, resultView, visibleTables, type SavedQuery } from '@/kernel/sqltables';
import { Btn, cx, PageHead, Waiting } from './bits';
import { DUCK_MAX_FILE, openDuck, tableNameFor, type Duck, type DuckFile } from '@/kernel/duck';

type Engine = 'small' | 'duck';
const ENGINE_KEY = 'fpl.workbench.engine';
const savedEngine = (): Engine => {
  try {
    return localStorage.getItem(ENGINE_KEY) === 'duck' ? 'duck' : 'small';
  } catch {
    return 'small';
  }
};
import { ViewRender } from './Evolution';

const EXAMPLES: { name: string; sql: string }[] = [
  { name: 'On time by carrier', sql: "select carrier, count(*) as shipments, round(avg(case when on_time then 1 else 0 end) * 100, 1) as on_time_pct\nfrom shipments\nwhere delivered_at is not null\ngroup by carrier\norder by on_time_pct desc" },
  { name: 'Deliveries by week', sql: 'select week(delivered_at) as week, count(*) as delivered\nfrom shipments\nwhere delivered_at is not null\ngroup by week\norder by week' },
  { name: 'Open exceptions by rule', sql: "select rule, count(*) as open\nfrom exceptions\nwhere state in ('open', 'acknowledged')\ngroup by rule\norder by open desc" },
  { name: 'Events by type', sql: 'select type, count(*) as n\nfrom events\ngroup by type\norder by n desc\nlimit 20' },
];
const cell = (v: unknown) => (v == null ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(3).replace(/\.?0+$/, '')) : String(v));

/** Builds the workbench's tables from the kernel, for the person's role (shared with pinned queries on boards). */
export function useWorkbenchTables() {
  const k = useKernel();
  const ships = k.shipments as Map<string, ShipmentState>;
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const rows = useMemo(() => buildRows({ from: 0, to: 8.64e15 }, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf), [ships, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf]);
  return useMemo(() => buildTables({ ships, rows, exceptions: k.exceptions, invoices: k.invoices, events: k.events }, k.role, k.teamKind), [ships, rows, k.exceptions, k.invoices, k.events, k.role, k.teamKind]);
}
/** A saved query run for the board, as its pinned view. */
export function QueryPin({ refId, title }: { refId: string; title: string }) {
  const k = useKernel();
  const tables = useWorkbenchTables();
  const q = projectQueries(k.events, k.me).find((x) => x.ref === refId);
  if (!q) return <div className="text-[12.5px] text-red">The saved query is no longer there, or no longer shared.</div>;
  try {
    return <ViewRender spec={resultView(run(q.sql, tables, 2000), title)} />;
  } catch (e) {
    return <div className="text-[12.5px] text-red">{(e as Error).message}</div>;
  }
}

/** Analytics → Workbench (#209): read-only SQL over the log and the main projections. */
export function WorkbenchView() {
  const k = useKernel();
  const tables = useWorkbenchTables();
  const info = useMemo(() => visibleTables(k.role, k.teamKind), [k.role, k.teamKind]);
  const saved = useMemo(() => projectQueries(k.events, k.me), [k.events, k.me]);
  const [sql, setSql] = useState(EXAMPLES[0].sql);
  const [res, setRes] = useState<{ r?: Result; err?: string; ms?: number } | null>(null);
  const [view, setView] = useState<'table' | 'chart'>('table');
  const [name, setName] = useState('');
  const [current, setCurrent] = useState<SavedQuery | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // the engine: the small built-in one, or DuckDB (#312), built afresh when the tables or files have changed
  const [engine, setEngine] = useState<Engine>(savedEngine);
  const [files, setFiles] = useState<DuckFile[]>([]);
  const [duckNote, setDuckNote] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const duck = useRef<{ db: Duck; tables: unknown; files: DuckFile[] } | null>(null);
  useEffect(
    () => () => {
      duck.current?.db.close();
      duck.current = null;
    },
    [],
  );
  const choose = (e: Engine) => {
    setEngine(e);
    setRes(null);
    try {
      localStorage.setItem(ENGINE_KEY, e);
    } catch {
      /* the choice is not remembered in this browser */
    }
  };
  const duckFor = async (): Promise<Duck> => {
    const d = duck.current;
    if (d && d.tables === tables && d.files === files) return d.db;
    d?.db.close();
    duck.current = null;
    setDuckNote(d ? 'Loading the latest data into DuckDB…' : 'Loading DuckDB (about 8 MB, the first time)…');
    const db = await openDuck(tables, files);
    duck.current = { db, tables, files };
    setDuckNote(null);
    return db;
  };
  const exec = async (text = sql) => {
    const t0 = performance.now();
    if (engine === 'small') {
      try {
        const r = run(text, tables);
        setRes({ r, ms: performance.now() - t0 });
      } catch (e) {
        setRes({ err: e instanceof SqlError ? e.message : `The query could not run: ${(e as Error).message}` });
      }
      return;
    }
    setRunning(true);
    try {
      const db = await duckFor();
      const t1 = performance.now();
      const r = await db.run(text, 5000);
      setRes({ r, ms: performance.now() - t1 });
    } catch (e) {
      setDuckNote(null);
      const m = (e as Error).message.split('\n')[0];
      setRes({ err: duck.current ? m : `DuckDB could not start here (${m}). The built-in engine still works.` });
    } finally {
      setRunning(false);
    }
  };
  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const next = [...files];
    const notes: string[] = [];
    for (const f of [...list]) {
      if (!/\.(csv|tsv|txt)$/i.test(f.name)) {
        notes.push(`${f.name}: only CSV files for now`);
        continue;
      }
      if (f.size > DUCK_MAX_FILE) {
        notes.push(`${f.name}: over 50 MB`);
        continue;
      }
      next.push({ table: tableNameFor(f.name, [...Object.keys(tables), ...next.map((x) => x.table)]), name: f.name, text: await f.text() });
    }
    setFiles(next);
    if (engine !== 'duck') choose('duck');
    setMsg(notes.length ? notes.join('; ') : null);
  };
  const save = async (shared: boolean) => {
    const n = name.trim() || current?.name || 'Untitled query';
    const ref = current && current.owner === k.me ? current.ref : `q${Date.now().toString(36)}`;
    await k.record({ type: 'SQL_QUERY_SAVED', ref, name: n, sql, shared }, 'sql', `${ref}:${Date.now()}`);
    setCurrent({ ref, name: n, sql, shared, owner: k.me, at: Date.now() });
    setMsg(shared ? 'Saved and shared with the team.' : 'Saved for you.');
  };
  const pin = async () => {
    if (!current) return;
    await k.boardPin(current.name, { kind: 'query', ref: current.ref });
    setMsg('Pinned to your board.');
  };
  const spec = res?.r ? resultView(res.r, current?.name ?? 'Result') : null;
  const canChart = spec && spec.kind !== 'table';
  return (
    <div className="scroll-y h-full text-body" aria-label="Workbench">
      <PageHead
        title="Workbench"
        sub={
          <>
            <div className="max-w-[90ch]">Ask the data your own questions in SQL. It is read-only: nothing here can change the data.</div>
            {k.role === 'viewer' && <div className="text-small">As a viewer you see no cost, revenue, margin or invoice amounts.</div>}
            {k.teamKind === 'shipper' && k.role !== 'viewer' && <div className="text-small">A shipper team has no revenue or margin columns.</div>}
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-2" aria-label="Engine">
        <span className="text-muted">Engine</span>
        {(
          [
            ['small', 'Built in'],
            ['duck', 'DuckDB'],
          ] as const
        ).map(([e, l]) => (
          <button key={e} className={cx('h-7 rounded-[4px] px-2.5', engine === e ? 'bg-ink text-raise' : 'hover:bg-hover')} onClick={() => choose(e)}>
            {l}
          </button>
        ))}
        {duckNote && <Waiting inline className="text-[12.5px]">{duckNote}</Waiting>}
      </div>
      {engine === 'small' ? (
        <p className="mt-1 max-w-[980px] text-muted">Read-only SQL over shipments, legs, exceptions, carrier invoices and the event log. SELECT only, one table at a time: WHERE, GROUP BY, HAVING, ORDER BY and LIMIT, with COUNT, SUM, AVG, MIN, MAX, MEDIAN, and DATE, WEEK and MONTH for times. Nothing here can change the data.</p>
      ) : (
        <p className="mt-1 max-w-[980px] text-muted">
          Full SQL in DuckDB, in this browser: joins across tables, subqueries, WITH, window functions and DuckDB’s own functions, over the same tables (filtered for your role) and any CSV files you add. DATE, WEEK, MONTH, HOURS and DAYS work on our times in ms as in the built-in engine. It works on a copy in this page: nothing can change the data, and it cannot read anything else.
        </p>
      )}
      {engine === 'duck' && (
        <div className="mt-2 flex flex-wrap items-center gap-2" aria-label="Your files">
          <label className="inline-flex h-7 cursor-pointer items-center rounded-[4px] border border-line px-2.5 hover:bg-hover">
            Add a CSV file
            <input type="file" accept=".csv,.tsv,.txt,text/csv" multiple className="hidden" aria-label="Add a CSV file" onChange={(e) => addFiles(e.target.files)} />
          </label>
          {files.map((f) => (
            <span key={f.table} className="mono rounded-[4px] bg-hover px-1.5 py-0.5" title={f.name}>
              {f.table}
              <button className="ml-1 text-muted hover:text-ink" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x !== f))}>
                ×
              </button>
            </span>
          ))}
          <span className="text-[11.5px] text-muted">Files stay in this page: they are not saved or shared, and a saved query that uses one runs only where the file is added.</span>
        </div>
      )}
      <div className="mt-3 grid max-w-[1300px] gap-4 md:grid-cols-[1fr_280px]">
        <div className="min-w-0">
          <textarea
            className="mono h-[150px] w-full resize-y rounded-[4px] border border-line bg-raise p-2 text-[16px] sm:text-[12.5px]"
            value={sql}
            spellCheck={false}
            aria-label="Query"
            onChange={(e) => setSql(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') exec();
            }}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Btn busy={!!running} kind="solid" disabled={running} onClick={() => exec()}>
              {running ? 'Running…' : 'Run'}
            </Btn>
            <span className="text-muted">Ctrl or ⌘ + Enter</span>
            <input className="ml-4 h-7 w-[200px] rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" placeholder={current?.name ?? 'Name to save it under'} value={name} onChange={(e) => setName(e.target.value)} aria-label="Query name" />
            <Btn disabled={!k.canWrite} onClick={() => save(false)}>
              Save
            </Btn>
            <Btn disabled={!k.canWrite} onClick={() => save(true)}>
              Save and share
            </Btn>
            <Btn disabled={!k.canWrite || !current} title={current ? undefined : 'Save the query first'} onClick={pin}>
              Pin to my board
            </Btn>
          </div>
          {msg && <div className="mt-2 text-ok">{msg}</div>}
          {res?.err && (
            <div className="mt-3 rounded-[4px] border border-red/40 bg-red/5 p-2 text-red" role="alert">
              {res.err}
            </div>
          )}
          {res?.r && (
            <div className="mt-3" data-testid="wb-result">
              <div className="flex flex-wrap items-center gap-2 text-muted">
                <span>
                  {res.r.rows.length} rows{res.r.truncated ? ' (the first 5,000)' : ''} in {Math.max(1, Math.round(res.ms ?? 0))} ms
                </span>
                <span className="ml-3 flex gap-1">
                  {(['table', 'chart'] as const).map((v) => (
                    <button key={v} disabled={v === 'chart' && !canChart} className={cx('rounded-[4px] px-2 py-0.5 disabled:opacity-40', view === v ? 'bg-ink text-raise' : 'hover:bg-hover')} onClick={() => setView(v)} title={v === 'chart' && !canChart ? 'A chart needs a label or date column followed by a number' : undefined}>
                      {v === 'table' ? 'Table' : 'Chart'}
                    </button>
                  ))}
                </span>
              </div>
              {view === 'chart' && canChart ? (
                <div className="mt-2 max-w-[820px]">
                  <ViewRender spec={spec!} />
                </div>
              ) : (
                <div className="mt-2 max-h-[420px] overflow-auto rounded-[4px] border border-line">
                  <table className="w-full" aria-label="Query result">
                    <thead className="sticky top-0 bg-raise">
                      <tr className="border-b border-line text-left text-muted">
                        {res.r.columns.map((c, i) => (
                          <th key={i} className={cx('whitespace-nowrap px-2 py-1 font-medium', typeof res.r!.rows.find((r) => r[i] != null)?.[i] === 'number' && 'text-right')}>
                            {c}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {res.r.rows.slice(0, 500).map((r, i) => (
                        <tr key={i} className="tnum border-b border-line2">
                          {r.map((v, j) => (
                            <td key={j} className={cx('whitespace-nowrap px-2 py-1', typeof v === 'number' && 'text-right', v == null && 'text-muted')}>
                              {v == null ? 'null' : cell(v)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {res.r.rows.length > 500 && <div className="p-2 text-muted">Showing 500 of {res.r.rows.length} rows.</div>}
                </div>
              )}
            </div>
          )}
        </div>
        <aside className="min-w-0 space-y-4">
          <div>
            <div className="mb-1 font-semibold">Saved queries</div>
            {saved.length === 0 && <div className="text-muted">None yet.</div>}
            {saved.map((q) => (
              <div key={q.ref} className="flex items-center gap-2">
                <button className="truncate text-left text-ai hover:underline" onClick={() => (setSql(q.sql), setCurrent(q), setName(''), exec(q.sql))}>
                  {q.name}
                </button>
                <span className="shrink-0 text-[11px] text-muted">{q.owner === k.me ? (q.shared ? 'shared' : 'yours') : `by ${q.owner}`}</span>
                {q.owner === k.me && (
                  <button className="ml-auto shrink-0 text-[11px] text-muted hover:text-ink" onClick={() => k.record({ type: 'SQL_QUERY_REMOVED', ref: q.ref }, 'sql', `rm:${q.ref}:${Date.now()}`)}>
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
          <div>
            <div className="mb-1 font-semibold">Examples</div>
            {EXAMPLES.map((x) => (
              <button key={x.name} className="block text-left text-ai hover:underline" onClick={() => (setSql(x.sql), setCurrent(null), exec(x.sql))}>
                {x.name}
              </button>
            ))}
          </div>
          <div>
            <div className="mb-1 font-semibold">Tables</div>
            {info.map((t) => (
              <details key={t.name} className="mb-1">
                <summary className="mono cursor-pointer">
                  {t.name} <span className="font-sans text-muted">· {tables[t.name].rows.length} rows</span>
                </summary>
                <div className="mt-1 text-[11.5px] text-muted">{t.about}</div>
                <ul className="mt-1 space-y-0.5">
                  {t.columns.map((c) => (
                    <li key={c.name} title={c.about}>
                      <span className="mono">{c.name}</span>
                      {c.internal && <span className="text-[11px] text-muted"> internal</span>}
                      {c.estimate && <span className="text-[11px] text-muted"> an estimate</span>}
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </aside>
      </div>
      </div>
    </div>
  );
}
