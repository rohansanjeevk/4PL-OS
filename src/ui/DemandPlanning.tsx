// Analytics → Demand planning (#712, IBP part 1): sales history by SKU, customer and site; the statistical
// forecast with its method and range; overrides with a reason and who; the consensus plan, draft then final; and
// accuracy (weighted MAPE, bias, forecast value added) once a period with a final plan has closed.
import { Fragment, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import {
  accuracyBy, accuracyPairs, buildHistory, decideProposal, shareForecastEvent, finaliseEvents, importEvents, overrideErrors, pendingProposals, planFor, practiceMonth, practiceSales, projectDemand, proposalErrors, readSales,
  runEvents, splitKey, OVERRIDE_REASONS, OVERRIDE_TEAMS, PERIOD_LABEL, SALES_FIELDS, type DemandState, type Grain, type History, type OverrideTeam, type PlanLine, type SalesRow,
} from '@/kernel/demand';
import { METHOD_LABEL } from '@/kernel/demandfc';
import { OTHER_DEFINITIONS, type DemandAccuracy, type DemandRatio } from '@/kernel/metrics';
import { guessMapping, missingFields, toRecords, type SheetMapping } from '@/kernel/sheets';
import { runTask } from '@/kernel/workers';
import { CLIENT, LOC } from '@/kernel/ref';
import type { KernelEvent } from '@/kernel/types';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';
import { readError, readFileRows } from './xlsx';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]';
const num = (v: number) => (v >= 100 ? Math.round(v).toLocaleString('en-IN') : v >= 10 ? v.toFixed(0) : v.toFixed(1));
const pct = (v: number | null) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`);
const rangeText = (r: DemandRatio) => (r.lo == null || r.hi == null ? 'no range' : `${pct(r.lo)} to ${pct(r.hi)}`);
const siteName = (id: string) => LOC[id]?.name ?? id;
const custName = (id: string) => CLIENT[id]?.short ?? id;
const Def2 = ({ id }: { id: string }) => <Def name={OTHER_DEFINITIONS[id].name} text={OTHER_DEFINITIONS[id].definition} />;

/** A state with extra rows, for running the forecast straight after an import, before the log refreshes. */
const withRows = (events: readonly KernelEvent[], rows: SalesRow[]): DemandState =>
  projectDemand([...events, { id: 'pending', type: 'DEMAND_HISTORY_IMPORTED', batchId: 'pending', rows, via: 'pending', actor: '', occurredAt: 0, recordedAt: 0, aggregateId: '_demand', shipmentId: '_demand', source: 'manual' } as unknown as KernelEvent]);

export function DemandPlanning() {
  const k = useKernel();
  const st = useMemo(() => projectDemand(k.events), [k.events]);
  const [grain, setGrain] = useState<Grain>('month');
  const [ordersOn, setOrdersOn] = useState<boolean | null>(null);
  const withOrders = ordersOn ?? st.rows.size === 0;
  const now = k.now;
  const h = useMemo(() => buildHistory(st, grain, now, withOrders ? k.orders.values() : undefined), [st, grain, now, withOrders, k.orders]);
  const plan = useMemo(() => (h.cycle ? planFor(st, grain, h.cycle) : null), [st, grain, h.cycle]);
  const pairs = useMemo(() => accuracyPairs(st, h), [st, h]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const canWrite = k.canWrite && k.can('DEMAND_OVERRIDE_SET');
  const sandbox = k.workspace === 'sandbox';
  const simulated = st.simulated || sandbox;

  const record = async (evs: { event: Record<string, unknown> & { type: string }; key: string }[]) => {
    for (const x of evs) await k.record(x.event, 'demand', x.key);
  };
  const runFor = async (g: Grain, state: DemandState) => {
    const hist = buildHistory(state, g, k.now, withOrders ? k.orders.values() : undefined);
    if (!hist.series.length) return 0;
    const res = await runTask('demandForecast', hist.series.map((s) => ({ key: s.key, y: s.y })), g);
    const evs = runEvents(hist, res, sandbox, Date.now());
    await record(evs);
    return res.filter((r) => r.fc).length;
  };
  const act = async (f: () => Promise<string>) => {
    setBusy(true);
    setMsg('');
    try {
      setMsg(await f());
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const addPractice = () =>
    act(async () => {
      const r = practiceSales({ canSimulate: k.canSimulate, now: k.now });
      if (!r.ok) return r.reason;
      await record(importEvents(r.rows, 'Practice sales history', true));
      const s2 = withRows(k.events, r.rows);
      const n = await runFor('month', s2);
      await runFor('week', s2);
      return `Added ${r.rows.length.toLocaleString('en-IN')} practice sales rows (simulated) and ran the statistical forecast for ${n} series by week and by month.`;
    });
  const closeMonth = () =>
    act(async () => {
      const r = practiceMonth({ canSimulate: k.canSimulate, now: k.now, st });
      if (!r.ok) return r.reason;
      await record(importEvents(r.rows, `Practice sales for ${r.month}`, true));
      const s2 = withRows(k.events, r.rows);
      await runFor('month', s2);
      await runFor('week', s2);
      return `${PERIOD_LABEL(r.month, 'month')} closed with its practice sales (simulated). Accuracy below compares it with the plan finalised for it; the forecast for the next cycle is drafted.`;
    });
  const runNow = () => act(async () => `Statistical forecast recorded for ${await runFor(grain, st)} series by ${grain}.`);
  const finalise = () =>
    act(async () => {
      if (!plan) return 'Run the statistical forecast first.';
      const evs = finaliseEvents(plan);
      if (!evs) return 'This plan is already final.';
      await record(evs);
      return `The consensus plan for ${plan.cycle} by ${grain} is final.`;
    });

  const series = useMemo(() => {
    if (!plan) return [];
    const by = new Map<string, PlanLine[]>();
    for (const l of plan.lines) (by.get(l.key) ?? by.set(l.key, []).get(l.key)!).push(l);
    const f = filter.trim().toLowerCase();
    return [...by.entries()]
      .map(([key, lines]) => ({ key, lines, ...splitKey(key) }))
      .filter((s) => !f || `${s.sku} ${s.customer} ${custName(s.customer)} ${s.site} ${siteName(s.site)}`.toLowerCase().includes(f));
  }, [plan, filter]);
  const methods = useMemo(() => {
    const c = new Map<string, number>();
    const run = plan ? st.runs.get(plan.runId) : null;
    for (const s of run?.series.values() ?? []) c.set(s.method, (c.get(s.method) ?? 0) + 1);
    return c;
  }, [plan, st]);
  const run = plan ? st.runs.get(plan.runId) : null;

  return (
    <div className="scroll-y h-full text-body" aria-label="Demand planning">
      <PageHead
        title="Demand planning"
        sub={
          <>
            <Intro className="" more="Each forecast shows its method and an 80% range. Sales and marketing give a reason for a change, and a client’s own comments on its forecast are decided by a planner.">
              A statistical forecast for each SKU, customer and site, the changes people make to it, and the consensus plan the labour plan reads. Forecasts are estimates.
            </Intro>
            {h.asOf && (
              <div>
                Forecast from {PERIOD_LABEL(h.asOf, grain)} · planning cycle {h.cycle}
              </div>
            )}
            {(simulated || sandbox) && (
              <div className="text-small text-amber">
                {simulated && <span data-testid="demand-simulated">Simulated</span>}
                {simulated && sandbox && ' · '}
                {sandbox && 'Practice workspace: everything here is made up.'}
              </div>
            )}
          </>
        }
      >
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Grain">
          {(['week', 'month'] as Grain[]).map((g) => (
            <button key={g} onClick={() => setGrain(g)} aria-pressed={grain === g} className={cx('h-[26px] px-2.5 text-[12px]', grain === g ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              By {g}
            </button>
          ))}
        </div>
      </PageHead>
      <div className="px-5 py-4">
      {msg && (
        <p className="mt-2" role="status" data-testid="demand-msg">
          {msg}
        </p>
      )}

      <History st={st} h={h} withOrders={withOrders} setOrdersOn={setOrdersOn} canWrite={canWrite} busy={busy} act={act} record={record} sandbox={sandbox} addPractice={addPractice} closeMonth={closeMonth} canSimulate={k.canSimulate} />

      <section className="mt-4">
        <h2 className="text-section font-semibold">
          Statistical forecast and consensus plan <Def2 id="demandForecast" />
          <Def2 id="demandConsensus" />
        </h2>
        {!h.series.length ? (
          <Empty title="No sales history yet">Import a sheet of sales by SKU, customer, site and date{k.canSimulate ? ', or add practice sales history' : ''}.</Empty>
        ) : (
          <>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Btn kind="line" disabled={!canWrite || busy} onClick={runNow}>
                Run the statistical forecast
              </Btn>
              <Btn kind="solid" disabled={!canWrite || busy || !plan || plan.status === 'final'} onClick={finalise}>
                Finalise the plan
              </Btn>
              <input className={field} placeholder="Find SKU, customer or site" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Find a series" />
              {plan && (
                <span data-testid="demand-plan-status" className={cx(plan.status === 'final' ? 'text-green' : 'text-muted')}>
                  {plan.status === 'final' ? `Final: ${k.nameOf(plan.finalisedBy)}, ${new Date(plan.finalisedAt!).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}` : 'Draft'}
                  {' · '}
                  {run ? `run by ${k.nameOf(run.by)}; ${[...methods.entries()].map(([m, n]) => `${METHOD_LABEL[m as keyof typeof METHOD_LABEL]} ${n}`).join(', ')}${run.tooShort.length ? `; ${run.tooShort.length} series too short to forecast` : ''}` : ''}
                </span>
              )}
            </div>
            {!plan ? (
              <p className="mt-2 text-muted">No forecast recorded for {h.cycle} by {grain} yet. Run the statistical forecast.</p>
            ) : (
              <PlanTable series={series} grain={grain} open={open} setOpen={setOpen} h={h} plan={plan} canWrite={canWrite && plan.status === 'draft'} record={record} st={st} />
            )}
          </>
        )}
      </section>

      {plan && <ClientProposals st={st} plan={plan} grain={grain} canWrite={canWrite} record={record} simulated={simulated} nameOf={k.nameOf} />}

      <Accuracy pairs={pairs} grain={grain} sandbox={sandbox} nameOf={k.nameOf} />

      <p className="mt-4 max-w-[980px] text-muted">
        Where this plan goes: the labour plan (Network → Warehouse twin → Labour plan) scales next week’s work at a site by this plan where it covers the site, and says so; the volume forecast
        (Orders → Allocations) shows it beside each lane from a planned site. Supply, inventory policy, the monthly cycle and the plan in money build on it next.
      </p>
      </div>
    </div>
  );
}

function History({
  st, h, withOrders, setOrdersOn, canWrite, busy, act, record, sandbox, addPractice, closeMonth, canSimulate,
}: {
  st: DemandState;
  h: History;
  withOrders: boolean;
  setOrdersOn: (v: boolean) => void;
  canWrite: boolean;
  busy: boolean;
  act: (f: () => Promise<string>) => Promise<void>;
  record: (evs: { event: Record<string, unknown> & { type: string }; key: string }[]) => Promise<void>;
  sandbox: boolean;
  addPractice: () => void;
  closeMonth: () => void;
  canSimulate: boolean;
}) {
  const [file, setFile] = useState<{ name: string; headers: string[]; records: { row: number; r: Record<string, string> }[]; mapping: SheetMapping } | null>(null);
  const read = useMemo(() => (file ? readSales(file.records, file.mapping) : null), [file]);
  const missing = file ? missingFields(file.mapping, SALES_FIELDS) : [];
  const fromOrders = h.series.filter((s) => s.source === 'orders').length;
  const [err, setErr] = useState('');
  const onFile = async (f: File) => {
    setErr('');
    try {
      const { headers, records } = toRecords(await readFileRows(f, true));
      setFile({ name: f.name, headers, records, mapping: guessMapping(headers, SALES_FIELDS) });
    } catch (e) {
      setFile(null);
      setErr(readError(e));
    }
  };
  return (
    <section className="mt-3 rounded-[4px] border border-line bg-panel p-3" aria-label="Sales history">
      <h2 className="text-section font-semibold">Sales history</h2>
      <p className="mt-1 text-muted" data-testid="demand-history">
        {st.rows.size.toLocaleString('en-IN')} imported rows{st.simulated ? ' (simulated)' : ''} · {h.series.length} series by SKU, customer and site
        {fromOrders ? `, ${fromOrders} from order lines in the OS` : ''}.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className={cx('inline-flex h-7 cursor-pointer items-center rounded-[4px] border border-line bg-raise px-2.5 font-medium hover:bg-hover', !canWrite && 'pointer-events-none opacity-40')}>
          Import sales history
          <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" aria-label="Sales history file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f); }} />
        </label>
        {canSimulate && (
          <>
            <Btn kind="line" disabled={!canWrite || busy} onClick={addPractice}>
              Add practice sales history
            </Btn>
            <Btn kind="line" disabled={!canWrite || busy || !st.simulated} onClick={closeMonth} title="Adds the next month of practice sales, so the plan finalised for it can be scored">
              Close a practice month
            </Btn>
          </>
        )}
        <label className="inline-flex items-center gap-1">
          <input type="checkbox" checked={withOrders} onChange={(e) => setOrdersOn(e.target.checked)} /> Count order lines in the OS where a series has no imported history
        </label>
      </div>
      {err && (
        <p role="alert" className="mt-2 text-red">
          {err}
        </p>
      )}
      {file && read && (
        <div className="mt-2 border-t border-line2 pt-2" data-testid="demand-import">
          <div className="font-medium">{file.name}</div>
          <div className="mt-1 flex flex-wrap gap-2">
            {SALES_FIELDS.map((f) => (
              <label key={f.key} className="flex items-center gap-1">
                {f.label}
                <select className={field} value={file.mapping[f.key] ?? ''} onChange={(e) => setFile({ ...file, mapping: { ...file.mapping, [f.key]: e.target.value } })}>
                  <option value="">—</option>
                  {file.headers.filter(Boolean).map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="mt-1">
            {missing.length ? `Map ${missing.join(', ')} first.` : `${read.rows.length} rows ready, ${read.errors.length} with problems.`}
            {read.errors.slice(0, 5).map((e) => (
              <span key={e.row} className="block text-red">
                Row {e.row}: {e.message}
              </span>
            ))}
          </p>
          <div className="mt-1 flex gap-2">
            <Btn
              kind="solid"
              disabled={!canWrite || busy || !!missing.length || !read.rows.length}
              onClick={() =>
                void act(async () => {
                  await record(importEvents(read.rows, `Spreadsheet: ${file.name}`, sandbox));
                  setFile(null);
                  return `Imported ${read.rows.length} sales rows${read.errors.length ? `; ${read.errors.length} rows with problems were left out` : ''}. Run the statistical forecast to use them.`;
                })
              }
            >
              Save {read.rows.length} rows
            </Btn>
            <Btn kind="line" onClick={() => setFile(null)}>
              Cancel
            </Btn>
          </div>
        </div>
      )}
    </section>
  );
}

function PlanTable({
  series, grain, open, setOpen, h, plan, canWrite, record, st,
}: {
  series: { key: string; sku: string; customer: string; site: string; lines: PlanLine[] }[];
  grain: Grain;
  open: string | null;
  setOpen: (k: string | null) => void;
  h: History;
  plan: NonNullable<ReturnType<typeof planFor>>;
  canWrite: boolean;
  record: (evs: { event: Record<string, unknown> & { type: string }; key: string }[]) => Promise<void>;
  st: DemandState;
}) {
  const shown = series.slice(0, 200);
  return (
    <div className="mt-2 overflow-x-auto">
      <table className="tnum w-full text-left" aria-label="Consensus plan">
        <thead>
          <tr className="border-b border-line text-muted">
            {['SKU', 'Customer', 'Site', 'Method', `Next ${grain}: statistical (80% range)`, 'Final', `Next ${plan.lines.length && series[0] ? series[0].lines.length : ''} ${grain}s, final`, ''].map((x, i) => (
              <th key={i} className="px-2 py-1 font-medium">
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((s) => {
            const first = s.lines[0];
            const overrides = s.lines.filter((l) => l.override).length;
            return (
              <Fragment key={s.key}>
                <tr className={cx('border-b border-line2', open === s.key && 'bg-hover')}>
                  <td className="px-2 py-1 font-medium">{s.sku}</td>
                  <td className="px-2 py-1">{custName(s.customer)}</td>
                  <td className="px-2 py-1">{siteName(s.site)}</td>
                  <td className="px-2 py-1">{METHOD_LABEL[first.method]}</td>
                  <td className="px-2 py-1">
                    {num(first.stat)} <span className="text-[11px] text-muted">({num(first.lo)}–{num(first.hi)})</span>
                  </td>
                  <td className="px-2 py-1">
                    {num(first.final)}
                    {first.override && <span className="ml-1 text-[11px] text-ai">changed</span>}
                  </td>
                  <td className="px-2 py-1">
                    {num(s.lines.reduce((a, l) => a + l.final, 0))}
                    {overrides > 0 && <span className="ml-1 text-[11px] text-muted">{overrides} changed</span>}
                  </td>
                  <td className="px-2 py-1">
                    <Btn kind="ghost" onClick={() => setOpen(open === s.key ? null : s.key)}>
                      {open === s.key ? 'Close' : 'Open'}
                    </Btn>
                  </td>
                </tr>
                {open === s.key && (
                  <tr>
                    <td colSpan={8} className="border-b border-line p-2">
                      <SeriesDetail k={s.key} lines={s.lines} grain={grain} h={h} plan={plan} canWrite={canWrite} record={record} st={st} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {series.length > shown.length && <p className="mt-1 text-muted">Showing 200 of {series.length} series: find one above.</p>}
    </div>
  );
}

function SeriesDetail({ k: key, lines, grain, h, plan, canWrite, record, st }: { k: string; lines: PlanLine[]; grain: Grain; h: History; plan: NonNullable<ReturnType<typeof planFor>>; canWrite: boolean; record: (evs: { event: Record<string, unknown> & { type: string }; key: string }[]) => Promise<void>; st: DemandState }) {
  const hist = h.series.find((s) => s.key === key);
  const { nameOf } = useKernel();
  const rs = st.runs.get(plan.runId)?.series.get(key);
  const [period, setPeriod] = useState(lines[0].period);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState<string>(OVERRIDE_REASONS[0]);
  const [note, setNote] = useState('');
  const [team, setTeam] = useState<OverrideTeam>('sales');
  const [err, setErr] = useState('');
  const save = async (clear = false) => {
    const why = `${reason}${note.trim() ? `: ${note.trim()}` : ''}`;
    const q = clear ? 0 : Number(qty);
    const e = clear ? [] : overrideErrors({ qty: qty.trim() === '' ? NaN : q, reason: why, team });
    if (e.length) return setErr(e.join(' '));
    setErr('');
    await record([{ event: { type: 'DEMAND_OVERRIDE_SET', cycle: plan.cycle, grain, key, period, qty: clear ? null : q, reason: clear ? 'removed' : why, team }, key: `ov:${plan.cycle}:${grain}:${key}:${period}:${Date.now()}` }]);
    setQty('');
    setNote('');
  };
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_340px]" data-testid="demand-detail">
      <div>
        {hist && <Chart hist={hist.y.slice(-(grain === 'week' ? 78 : 24))} periods={hist.periods.slice(-(grain === 'week' ? 78 : 24))} lines={lines} grain={grain} />}
        {rs && (
          <p className="mt-1 text-muted">
            {METHOD_LABEL[rs.method]}: {rs.form}.{' '}
            {rs.scores.length
              ? `Mean absolute error on the last ${grain === 'week' ? 13 : 6} ${grain}s held out: ${rs.scores.map((s) => `${METHOD_LABEL[s.method]} ${num(s.mae)}`).join(', ')}.`
              : 'Too short to compare methods on a holdout, so the recent average.'}
          </p>
        )}
        <table className="tnum mt-2 w-full text-left" aria-label="Plan by period">
          <thead>
            <tr className="border-b border-line text-muted">
              {['Period', 'Statistical', 'Range', 'Final', 'Change'].map((x) => (
                <th key={x} className="px-2 py-0.5 font-medium">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.period} className="border-b border-line2">
                <td className="px-2 py-0.5">{PERIOD_LABEL(l.period, grain)}</td>
                <td className="px-2 py-0.5">{num(l.stat)}</td>
                <td className="px-2 py-0.5 text-muted">
                  {num(l.finalLo)}–{num(l.finalHi)}
                </td>
                <td className="px-2 py-0.5 font-medium">{num(l.final)}</td>
                <td className="px-2 py-0.5">{l.override ? `${l.override.reason} (${l.override.sourceClient ?? l.override.team}, ${nameOf(l.override.by)})` : <span className="text-muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <h3 className="font-semibold">Change a figure</h3>
        {!canWrite ? (
          <p className="text-muted">{plan.status === 'final' ? 'This plan is final; changes go into the next cycle.' : 'Your role can read the plan but not change it.'}</p>
        ) : (
          <form
            className="mt-1 grid gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label className="grid">
              Period
              <select className={field} value={period} onChange={(e) => setPeriod(e.target.value)}>
                {lines.map((l) => (
                  <option key={l.period} value={l.period}>
                    {PERIOD_LABEL(l.period, grain)}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid">
              New figure (units)
              <input className={field} type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="New figure" />
            </label>
            <label className="grid">
              Reason
              <select className={field} value={reason} onChange={(e) => setReason(e.target.value)}>
                {OVERRIDE_REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <label className="grid">
              Note
              <input className={field} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="What is behind it" aria-label="Note" />
            </label>
            <label className="grid">
              From
              <select className={field} value={team} onChange={(e) => setTeam(e.target.value as OverrideTeam)} aria-label="Team">
                {OVERRIDE_TEAMS.filter((t) => t !== 'client').map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {err && <p className="text-red">{err}</p>}
            <div className="flex gap-2">
              <Btn kind="solid" type="submit">
                Save the change
              </Btn>
              {lines.find((l) => l.period === period)?.override && (
                <Btn kind="line" onClick={() => void save(true)}>
                  Back to statistical
                </Btn>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function Chart({ hist, periods, lines, grain }: { hist: number[]; periods: string[]; lines: PlanLine[]; grain: Grain }) {
  const W = 640,
    H = 170,
    P = 28;
  const all = [...hist, ...lines.map((l) => l.finalHi)];
  const max = Math.max(1, ...all);
  const n = hist.length + lines.length;
  const x = (i: number) => P + (i / Math.max(1, n - 1)) * (W - P - 8);
  const y = (v: number) => H - 18 - (v / max) * (H - 30);
  const path = (pts: [number, number][]) => pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join('');
  const off = hist.length;
  const band = [...lines.map((l, i) => [x(off + i), y(l.finalHi)] as [number, number]), ...lines.map((l, i) => [x(off + i), y(l.finalLo)] as [number, number]).reverse()];
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[640px]" role="img" aria-label="Sales and forecast">
        <line x1={P} x2={W - 8} y1={H - 18} y2={H - 18} stroke="currentColor" strokeOpacity={0.2} />
        <text x={2} y={y(max) + 4} fontSize={10} fill="currentColor" opacity={0.6}>
          {num(max)}
        </text>
        <text x={2} y={H - 15} fontSize={10} fill="currentColor" opacity={0.6}>
          0
        </text>
        <path d={`${path(band)}Z`} fill="#f47230" fillOpacity={0.15} />
        <path d={path(hist.map((v, i) => [x(i), y(v)]))} fill="none" stroke="#257de0" strokeWidth={1.5} />
        <path d={path(lines.map((l, i) => [x(off + i), y(l.final)]))} fill="none" stroke="#f47230" strokeWidth={1.5} />
        {hist.map((v, i) => (
          <circle key={`h${i}`} cx={x(i)} cy={y(v)} r={2.5} fill="#257de0" fillOpacity={0.01}>
            <title>{`${PERIOD_LABEL(periods[i], grain)}: ${num(v)} sold`}</title>
          </circle>
        ))}
        {lines.map((l, i) => (
          <circle key={`f${i}`} cx={x(off + i)} cy={y(l.final)} r={2.5} fill="#f47230">
            <title>{`${PERIOD_LABEL(l.period, grain)}: ${num(l.final)} planned (${num(l.finalLo)} to ${num(l.finalHi)})${l.override ? `, changed: ${l.override.reason}` : ''}`}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="flex gap-4 text-[11px] text-muted">
        <span>
          <span className="mr-1 inline-block h-[2px] w-3 bg-[#257de0] align-middle" />
          Sold
        </span>
        <span>
          <span className="mr-1 inline-block h-[2px] w-3 bg-[#f47230] align-middle" />
          Plan, with its 80% range (an estimate)
        </span>
      </figcaption>
    </figure>
  );
}

function Tile({ id, label, r, note }: { id: string; label: string; r: DemandRatio; note?: string }) {
  return (
    <div className="rounded-[4px] border border-line bg-raise p-2">
      <div className="text-muted">
        {label} <Def2 id={id} />
      </div>
      <div className="tnum text-[17px] font-semibold">{pct(r.value)}</div>
      <div className="tnum text-[11px] text-muted">{rangeText(r)}</div>
      {note && <div className="text-[11px] text-muted">{note}</div>}
    </div>
  );
}

/** Client comments on their own forecast (#733): recorded on the client's behalf until the portal write path lands; a planner accepts or declines, and only an acceptance changes the plan. */
function ClientProposals({
  st, plan, grain, canWrite, record, simulated, nameOf,
}: {
  st: DemandState;
  plan: NonNullable<ReturnType<typeof planFor>>;
  grain: Grain;
  canWrite: boolean;
  record: (evs: { event: Record<string, unknown> & { type: string }; key: string }[]) => Promise<void>;
  simulated: boolean;
  nameOf: (id: string) => string;
}) {
  const pending = pendingProposals(st, plan.cycle, grain);
  const decided = [...st.proposals.values()].filter((x) => x.cycle === plan.cycle && x.grain === grain && x.status !== 'pending').sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0));
  const seriesKeys = [...new Set(plan.lines.map((l) => l.key))];
  const [key, setKey] = useState(seriesKeys[0] ?? '');
  const periods = plan.lines.filter((l) => l.key === key).map((l) => l.period);
  const [period, setPeriod] = useState('');
  const [qty, setQty] = useState('');
  const [comment, setComment] = useState('');
  const [err, setErr] = useState('');
  const chosenPeriod = periods.includes(period) ? period : (periods[0] ?? '');
  const lineFor = (k2: string, p2: string) => plan.lines.find((l) => l.key === k2 && l.period === p2);
  const add = async () => {
    const client = splitKey(key).customer;
    const proposal = { cycle: plan.cycle, grain, key, period: chosenPeriod, qty: qty.trim() === '' ? NaN : Number(qty), comment: comment.trim(), client };
    const e = proposalErrors(proposal);
    if (e.length) return setErr(e.join(' '));
    setErr('');
    const proposalId = `cp_${Date.now()}`;
    await record([{ event: { type: 'DEMAND_CLIENT_PROPOSAL_SET', proposalId, ...proposal, ...(simulated ? { simulated: true } : {}) }, key: proposalId }]);
    setQty('');
    setComment('');
  };
  const customers = [...new Set(plan.lines.map((l) => l.customer))].sort();
  const [shareTo, setShareTo] = useState(customers[0] ?? '');
  const [shared, setShared] = useState('');
  const share = async () => {
    const r = shareForecastEvent(st, grain, shareTo, plan.cycle);
    if (!r.ok) return setErr(r.reason);
    setErr('');
    await record([{ event: r.event as unknown as Record<string, unknown> & { type: string }, key: r.key }]);
    setShared(`Shared ${r.event.lines.length} lines with ${custName(shareTo)}. They see them in their portal and can comment on each period.`);
  };
  const decide = async (proposalId: string, decision: 'accepted' | 'declined') => {
    const r = decideProposal(st, proposalId, decision, '');
    if (!r.ok) return setErr(r.reason);
    setErr('');
    await record(r.events.map((x) => ({ event: x.event as unknown as Record<string, unknown> & { type: string }, key: x.key })));
  };
  return (
    <section className="mt-4" aria-label="Client forecast proposals" data-testid="demand-proposals">
      <h2 className="text-section font-semibold">Client forecast proposals</h2>
      <p className="mt-1 max-w-[980px] text-muted">
        A client sees its own consensus forecast with its range and comments on a period. The comment is a proposal: it changes nothing until a planner accepts it, and an accepted
        proposal becomes a change with the client named as its source. Until the client portal write path lands, record a client’s comment here on its behalf.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="demand-share">
        <span className="text-muted">Share with a client portal:</span>
        <select aria-label="Client to share with" className="h-7 rounded-control border border-line px-1.5" value={shareTo} onChange={(e) => setShareTo(e.target.value)}>
          {customers.map((c) => (
            <option key={c} value={c}>
              {custName(c)}
            </option>
          ))}
        </select>
        <Btn kind="line" disabled={!canWrite || !shareTo || simulated} onClick={() => void share()}>
          Share this client’s forecast
        </Btn>
        <span className="text-muted">{simulated ? 'A plan from practice history is not shared.' : 'Only that client’s own lines, with their ranges; nothing else.'}</span>
      </div>
      {shared && <p className="mt-1 text-muted">{shared}</p>}
      {err && <p className="mt-1 text-red">{err}</p>}
      {pending.length ? (
        <table className="tnum mt-2 w-full text-left" aria-label="Proposals waiting">
          <thead>
            <tr className="border-b border-line text-muted">
              {['Client', 'SKU', 'Site', 'Period', 'Plan now', 'Client proposes', 'Comment', ''].map((x, i) => (
                <th key={i} className="px-2 py-1 font-medium">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pending.map((x) => {
              const { sku, site } = splitKey(x.key);
              const now = lineFor(x.key, x.period);
              return (
                <tr key={x.proposalId} className="border-b border-line2">
                  <td className="px-2 py-1 font-medium">{custName(x.client)}</td>
                  <td className="px-2 py-1">{sku}</td>
                  <td className="px-2 py-1">{siteName(site)}</td>
                  <td className="px-2 py-1">{PERIOD_LABEL(x.period, grain)}</td>
                  <td className="px-2 py-1">{now ? num(now.final) : '—'}</td>
                  <td className="px-2 py-1 font-medium">{num(x.qty)}</td>
                  <td className="px-2 py-1">{x.comment}</td>
                  <td className="px-2 py-1">
                    <span className="flex gap-1.5">
                      <Btn kind="solid" disabled={!canWrite || plan.status === 'final'} onClick={() => void decide(x.proposalId, 'accepted')}>
                        Accept
                      </Btn>
                      <Btn kind="line" disabled={!canWrite} onClick={() => void decide(x.proposalId, 'declined')}>
                        Decline
                      </Btn>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="mt-1 text-muted" data-testid="demand-proposals-empty">
          No client proposals waiting for this plan.
        </p>
      )}
      {decided.length > 0 && (
        <p className="mt-1 text-muted">
          {decided.map((x) => `${custName(x.client)} ${PERIOD_LABEL(x.period, grain)}: ${x.status} by ${nameOf(x.decidedBy ?? '')}`).join(' · ')}
        </p>
      )}
      {canWrite && plan.status === 'draft' && (
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <label className="grid">
            Series
            <select className={field} value={key} onChange={(e) => setKey(e.target.value)} aria-label="Proposal series">
              {seriesKeys.map((k2) => {
                const x = splitKey(k2);
                return (
                  <option key={k2} value={k2}>
                    {x.sku} · {custName(x.customer)} · {siteName(x.site)}
                  </option>
                );
              })}
            </select>
          </label>
          <label className="grid">
            Period
            <select className={field} value={chosenPeriod} onChange={(e) => setPeriod(e.target.value)} aria-label="Proposal period">
              {periods.map((p2) => (
                <option key={p2} value={p2}>
                  {PERIOD_LABEL(p2, grain)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid">
            Client’s figure (units)
            <input className={field} type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Proposed figure" />
          </label>
          <label className="grid">
            Client’s comment
            <input className={field} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={400} placeholder="What the client said" aria-label="Client comment" />
          </label>
          <Btn kind="line" type="submit">
            Record the client’s comment
          </Btn>
        </form>
      )}
    </section>
  );
}

function Accuracy({ pairs, grain, sandbox, nameOf }: { pairs: ReturnType<typeof accuracyPairs>; grain: Grain; sandbox: boolean; nameOf: (id?: string) => string }) {
  const all = useMemo(() => accuracyBy(pairs.map((p) => ({ ...p, sku: 'all' })), 'sku')[0]?.acc as DemandAccuracy | undefined, [pairs]);
  const bySku = useMemo(() => accuracyBy(pairs, 'sku'), [pairs]);
  const byPlanner = useMemo(() => accuracyBy(pairs, 'planner'), [pairs]);
  return (
    <section className="mt-5" aria-label="Forecast accuracy">
      <h2 className="text-section font-semibold">Forecast accuracy</h2>
      {!all || !pairs.length ? (
        <p className="mt-1 text-muted" data-testid="demand-accuracy-empty">
          No closed {grain} has a final plan yet. Accuracy shows once a {grain} with a final plan has closed{sandbox ? ': finalise the plan, then close a practice month' : ''}.
        </p>
      ) : (
        <div data-testid="demand-accuracy">
          <p className="mt-1 text-muted">
            {all.n} series-{grain}s closed with a final plan, {num(all.actual)} units sold. Each is measured against the plan finalised last before it began.
          </p>
          <div className="mt-2 grid max-w-[900px] grid-cols-2 gap-2 sm:grid-cols-4">
            <Tile id="demandWmape" label="Forecast error, final plan" r={all.wmape} />
            <Tile id="demandWmape" label="Forecast error, statistical" r={all.statWmape} />
            <Tile id="demandBias" label="Bias, final plan" r={all.bias} note={all.bias.value == null ? undefined : all.bias.value > 0 ? 'too high' : 'too low'} />
            <Tile id="demandFva" label="Value added by changes" r={all.fva} note={all.fva.lo != null && all.fva.hi != null && all.fva.lo < 0 && all.fva.hi > 0 ? 'not clear either way' : undefined} />
          </div>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <AccTable title="By SKU" rows={bySku} label={(g) => g} />
            <AccTable title="By planner (periods they changed)" rows={byPlanner} label={(g) => nameOf(g)} empty="Nobody changed a figure in a closed period." />
          </div>
        </div>
      )}
    </section>
  );
}
function AccTable({ title, rows, label, empty }: { title: string; rows: { group: string; acc: DemandAccuracy }[]; label: (g: string) => string; empty?: string }) {
  return (
    <div>
      <h3 className="font-medium">{title}</h3>
      {!rows.length ? (
        <p className="text-muted">{empty}</p>
      ) : (
        <table className="tnum w-full text-left" aria-label={title}>
          <thead>
            <tr className="border-b border-line text-muted">
              {['', 'Sold', 'Error (final)', 'Bias', 'Value added'].map((x) => (
                <th key={x} className="px-2 py-0.5 font-medium">
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.group} className="border-b border-line2">
                <td className="px-2 py-0.5">{label(r.group)}</td>
                <td className="px-2 py-0.5">{num(r.acc.actual)}</td>
                <td className="px-2 py-0.5">
                  {pct(r.acc.wmape.value)} <span className="text-[11px] text-muted">({rangeText(r.acc.wmape)})</span>
                </td>
                <td className="px-2 py-0.5">
                  {pct(r.acc.bias.value)} <span className="text-[11px] text-muted">({rangeText(r.acc.bias)})</span>
                </td>
                <td className="px-2 py-0.5">
                  {pct(r.acc.fva.value)} <span className="text-[11px] text-muted">({rangeText(r.acc.fva)})</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
