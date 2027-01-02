// Analytics → Freight budget (#496): a budget per month for the book, a client (a shipper's plant), a lane or a mode,
// against what approved invoices show (measured), what is accrued (an estimate) and the forecast to year end (an
// estimate with its range), never added together; the month's variance split into volume, mix and rate.
// Internal in a 4PL team (its own carrier spend).
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, MODE_LABEL } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { hash } from '@/kernel/ids';
import { SCOPES, budgetErrors, budgetFor, filterBudgetMonths, forecastRest, fyMonths, monthFigures, projectBudget, readBudget, variance, type BudgetLine, type BudgetMonthQueue, type BudgetScope, type ScopeFilter } from '@/kernel/budget';
import { readError, readFileRows } from './xlsx';
import { Btn, cx, Intro, PageHead, rowOpen } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Def } from './Explore';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${inr(Math.abs(v))}`;
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const laneName = (k: string) => k.split('>').map((id) => LOC[id]?.name ?? id).join(' → ');
const SCOPE_LABEL: Record<BudgetScope, string> = { book: 'Whole book', client: 'Client or plant', lane: 'Lane', mode: 'Mode' };

export function FreightBudgetView() {
  const k = useKernel();
  const nowMonth = new Date(k.now).toISOString().slice(0, 7);
  const [scope, setScope] = useState<BudgetScope>('book');
  const [key, setKey] = useState('');
  const [month, setMonth] = useState(nowMonth);
  const [form, setForm] = useState<{ month: string; inr: string; shipments: string } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState<BudgetMonthQueue>('all');
  const canSet = k.can('FREIGHT_BUDGET_SET') && k.canWrite;

  const ships = useMemo(() => new Map(k.list.map((s) => [s.id, s])), [k.list]);
  const keys = useMemo(() => {
    if (scope === 'client') return [...new Set(k.list.map((s) => s.plan.clientId))].sort().map((id) => [id, CLIENT[id]?.short ?? id] as const);
    if (scope === 'lane') return [...new Set(k.list.map((s) => `${s.plan.origin}>${s.plan.destination}`))].sort().map((id) => [id, laneName(id)] as const);
    if (scope === 'mode') return [...new Set(k.list.flatMap((s) => s.plan.legs.map((l) => l.mode)))].sort().map((id) => [id, MODE_LABEL[id] ?? id] as const);
    return [] as (readonly [string, string])[];
  }, [scope, k.list]);
  const f: ScopeFilter = { scope, key: scope === 'book' ? '' : key || keys[0]?.[0] || '' };
  const budget = useMemo(() => [...projectBudget(k.events).values()], [k.events]);
  const figs = useMemo(() => monthFigures(k.accrualRows, ships, f), [k.accrualRows, ships, f.scope, f.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const fy = fyMonths(month);
  const fc = forecastRest(figs, nowMonth);
  const restBudget = fc ? fc.months.reduce((a, m) => a + (budgetFor(budget, f, m, ships)?.inr ?? 0), 0) : 0;
  const cur = figs.get(month);
  const b = budgetFor(budget, f, month, ships);
  const v = b && cur && cur.invoicedShipments ? variance(b, { inr: [...cur.lanes.values()].reduce((a, x) => a + x.inr, 0), shipments: cur.invoicedShipments, lanes: cur.lanes }) : null;
  const monthRows = fy.map((m) => {
    const x = figs.get(m);
    const bm = budgetFor(budget, f, m, ships);
    const vm = bm && x && x.invoicedShipments ? variance(bm, { inr: [...x.lanes.values()].reduce((a, y) => a + y.inr, 0), shipments: x.invoicedShipments, lanes: x.lanes }) : null;
    return { m, x, bm, vm, budgetInr: bm ? bm.inr : null, varianceTotal: vm ? vm.total : null };
  });
  const queueOptions: readonly QueueOption<BudgetMonthQueue>[] = [
    ['attention', 'Needs attention', 'Queue: budget months needing attention', filterBudgetMonths(monthRows, 'attention').length],
    ['over', 'Over budget', 'Queue: budget months over budget', filterBudgetMonths(monthRows, 'over').length],
    ['under', 'Under or on budget', 'Queue: budget months under or on budget', filterBudgetMonths(monthRows, 'under').length],
    ['waiting', 'Nothing invoiced yet', 'Queue: budget months with nothing invoiced yet', filterBudgetMonths(monthRows, 'waiting').length],
    ['no budget', 'No budget', 'Queue: budget months with no budget', filterBudgetMonths(monthRows, 'no budget').length],
    ['all', 'All months', 'Queue: every budget month', filterBudgetMonths(monthRows, 'all').length],
  ];
  const shownMonths = queueShown(monthRows, filterBudgetMonths(monthRows, queue), queueOptions.map(([, , , count]) => count));

  const save = async (lines: BudgetLine[], label: string) => {
    setBusy(true);
    setMsg(null);
    try {
      for (let i = 0; i < lines.length; i += 500) {
        const part = lines.slice(i, i + 500);
        await k.record({ type: 'FREIGHT_BUDGET_SET', lines: part, label }, 'budget', `b:${hash(JSON.stringify(part))}:${Date.now()}`);
      }
      setMsg({ ok: true, t: `${lines.length} budget line${lines.length === 1 ? '' : 's'} saved.` });
      setForm(null);
    } catch (x) {
      setMsg({ ok: false, t: `That didn't work: ${(x as { message?: string })?.message ?? String(x)}` });
    } finally {
      setBusy(false);
    }
  };
  const saveOne = () => {
    if (!form) return;
    const l: BudgetLine = { month: form.month, scope: f.scope, key: f.key, inr: Number(form.inr.replace(/[₹,\s]/g, '')), ...(form.shipments.trim() ? { shipments: Number(form.shipments) } : {}) };
    const e = budgetErrors(l);
    if (e.length) return setMsg({ ok: false, t: e.join('; ') });
    void save([l], 'Typed in');
  };
  const importFile = async (file: File) => {
    const rows = await readFileRows(file).catch((e: unknown) => setMsg({ ok: false, t: readError(e) }));
    if (!rows) return;
    const { lines, errors } = readBudget(rows);
    if (errors.length) return setMsg({ ok: false, t: `${errors.length} row${errors.length === 1 ? '' : 's'} not read: ${errors.slice(0, 3).map((e) => `row ${e.row}: ${e.msg}`).join('; ')}` });
    if (!lines.length) return setMsg({ ok: false, t: 'No budget lines in that file. Columns: Month (YYYY-MM), Scope (book, client, lane or mode), Key, Budget INR, Shipments.' });
    await save(lines, `Spreadsheet: ${file.name}`.slice(0, 120));
  };

  return (
    <div className="scroll-y h-full text-body" aria-label="Freight budget" data-testid="freight-budget">
      <PageHead
        eyebrow="Internal: never shown to a client"
        title="Freight budget against actual"
        sub={
          <>
            <Intro className="" more="Accrued is the contract cost of legs with no approved invoice yet, in the month they were or should be delivered. The forecast runs the year out at the recent rate.">
              Actual is approved carrier invoices (measured). Accrued and forecast are estimates, shown beside the actual and never added to it.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the shipments and invoices are simulated.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className={input} value={scope} onChange={(e) => (setScope(e.target.value as BudgetScope), setKey(''))} aria-label="Budget for">
          {SCOPES.map((s) => (
            <option key={s} value={s}>
              {SCOPE_LABEL[s]}
            </option>
          ))}
        </select>
        {scope !== 'book' && (
          <select className={input} value={f.key} onChange={(e) => setKey(e.target.value)} aria-label={SCOPE_LABEL[scope]}>
            {keys.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        )}
        <input type="month" className={input} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Month" />
        {canSet && !form && (
          <Btn kind="line" onClick={() => setForm({ month, inr: b && budget.some((l) => l.month === month && l.scope === f.scope && l.key === f.key) ? String(b.inr) : '', shipments: b?.shipments != null ? String(b.shipments) : '' })}>
            Set the budget for {monthName(month)}
          </Btn>
        )}
        {canSet && (
          <label className="cursor-pointer text-[12px] text-ai hover:underline">
            Import a budget from Excel or CSV
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" aria-label="Budget file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
          </label>
        )}
      </div>
      {form && (
        <div className="mt-2 flex flex-wrap items-center gap-2" aria-label="Budget line">
          <input type="month" className={input} value={form.month} onChange={(e) => setForm({ ...form, month: e.target.value })} aria-label="Budget month" />
          <input className={cx(input, 'w-[140px]')} inputMode="decimal" placeholder="Budget (₹)" aria-label="Budget in rupees" value={form.inr} onChange={(e) => setForm({ ...form, inr: e.target.value })} />
          <input className={cx(input, 'w-[110px]')} inputMode="numeric" placeholder="Shipments" aria-label="Budgeted shipments" value={form.shipments} onChange={(e) => setForm({ ...form, shipments: e.target.value })} />
          <Btn kind="solid" disabled={busy} onClick={saveOne}>
            Save
          </Btn>
          <Btn kind="line" disabled={busy} onClick={() => setForm(null)}>
            Cancel
          </Btn>
        </div>
      )}
      {!canSet && <p className="mt-2 text-[12px] text-muted">Only an admin sets the budget.</p>}
      {msg && <p className={cx('mt-2 text-[12.5px]', !msg.ok && 'text-red')}>{msg.t}</p>}

      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={monthRows.length} shown={shownMonths.length} groupLabel="Freight budget months queue" countTestId="freight-budget-queue-count" className="mt-4" />
      {!shownMonths.length && <p className="mt-2 text-[12.5px] text-muted">No months in this queue.</p>}
      <div className="max-lg:overflow-x-auto">
      <table className="mt-2 w-full max-w-[1000px]" data-testid="budget-table">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-1 font-medium">Month</th>
            <th className="text-right font-medium">Budget</th>
            <th className="text-right font-medium">
              Actual
              <Def name={OTHER_DEFINITIONS.freightActual.name} text={OTHER_DEFINITIONS.freightActual.definition} />
            </th>
            <th className="text-right font-medium">
              Accrued (estimate)
              <Def name={OTHER_DEFINITIONS.freightAccrued.name} text={OTHER_DEFINITIONS.freightAccrued.definition} />
            </th>
            <th className="text-right font-medium">Shipments (invoiced)</th>
            <th className="text-right font-medium">
              Variance on invoiced
              <Def name={OTHER_DEFINITIONS.budgetVariance.name} text={OTHER_DEFINITIONS.budgetVariance.definition} />
            </th>
          </tr>
        </thead>
        <tbody>
          {shownMonths.map(({ m, x, bm, vm }) => {
            return (
              <tr key={m} className={cx('tnum border-b border-line2', m === month && 'bg-raise')} {...rowOpen(() => setMonth(m))}>
                <td className="py-1">{monthName(m)}</td>
                <td className="text-right">{bm ? inr(bm.inr) : <span className="text-muted">—</span>}</td>
                <td className="text-right">{x ? inr(x.actualInr) : '—'}</td>
                <td className="text-right text-muted">{x ? inr(x.accruedInr) : '—'}</td>
                <td className="text-right text-muted">{x ? `${x.shipments} (${x.invoicedShipments})` : '—'}</td>
                <td className={cx('text-right', vm && vm.total > 0 && 'text-red')}>{vm ? signed(vm.total) : <span className="text-muted">—</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>

      <div className="mt-4 grid max-w-[1000px] gap-4 md:grid-cols-2">
        <div data-testid="budget-variance">
          <h2 className="text-section font-semibold">{monthName(month)}: where the variance comes from</h2>
          {!b ? (
            <p className="mt-1 text-muted">No budget for this month and scope.</p>
          ) : !v ? (
            <p className="mt-1 text-muted">Nothing fully invoiced yet this month{cur ? `; ${inr(cur.accruedInr)} is accrued (an estimate)` : ''}.</p>
          ) : !v.split ? (
            <p className="mt-1">
              {signed(v.total)} against the budget. Give the budget its shipments to split this into volume, rate and mix.
            </p>
          ) : (
            <>
              <table className="mt-1 w-full">
                <tbody className="tnum">
                  <tr><td className="py-0.5">Volume</td><td className="text-right">{signed(v.volume)}</td></tr>
                  <tr><td className="py-0.5">Mix of lanes</td><td className="text-right">{signed(v.mix)}</td></tr>
                  <tr><td className="py-0.5">Rate</td><td className="text-right">{signed(v.rate)}</td></tr>
                  <tr className="border-t border-line font-semibold"><td className="py-0.5">Against budget</td><td className="text-right">{signed(v.total)}</td></tr>
                </tbody>
              </table>
              {v.lanes.length > 0 && (
                <p className="mt-1 text-[12px] text-muted">
                  Most of it: {v.lanes.slice(0, 3).map((l) => `${laneName(l.lane)} (rate ${signed(l.rate)}, mix ${signed(l.mix)})`).join('; ')}.
                </p>
              )}
              <p className="mt-1 text-[12px] text-muted">On shipments fully on approved invoices only.{cur && cur.accruedInr ? ` ${inr(cur.accruedInr)} more is accrued, an estimate, not added.` : ''}</p>
            </>
          )}
        </div>
        <div data-testid="budget-forecast">
          <h2 className="text-section font-semibold">
            Rest of the financial year (estimate)
            <Def name={OTHER_DEFINITIONS.freightForecast.name} text={OTHER_DEFINITIONS.freightForecast.definition} />
          </h2>
          {!fc ? (
            <p className="mt-1 text-muted">Too little history: a forecast needs three complete months.</p>
          ) : !fc.months.length ? (
            <p className="mt-1 text-muted">The financial year ends this month.</p>
          ) : (
            <p className="mt-1">
              {fc.months.length} month{fc.months.length === 1 ? '' : 's'} left: about {inr(fc.inr)} ({inr(fc.lo)} to {inr(fc.hi)}), against {restBudget ? `a budget of ${inr(restBudget)}` : 'no budget set'}. At the run rate of {fc.basis.slice(-3).map(monthName).join(', ')}.
            </p>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
