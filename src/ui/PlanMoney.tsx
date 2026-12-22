// Analytics → Plan in money (#716, IBP part 5): the consensus demand plan, the supply plan and its chosen gap options
// and the adopted target stock turned into revenue, cost and margin by period, client and lane family, against the
// freight budget (#496) with the gap split by volume, mix and rate. Every plan figure is an estimate with its range;
// last year's measured freight is shown beside, never added. Internal only: margin never reaches a client (rule 11).
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { cycleMoneyScenario, projectIbpCycles } from '@/kernel/ibpcycle';
import { PERIOD_LABEL, type Grain } from '@/kernel/demand';
import { projectTdabc, serveRows, tdabcRows, DEFAULT_ASSUMPTIONS } from '@/kernel/costserve';
import { projectBudget, monthFigures, type BudgetLine } from '@/kernel/budget';
import { productMaster } from '@/kernel/product';
import { adoptedTargetStock, projectStockPolicy } from '@/kernel/stockpolicy';
import { assumptionsFor, projectAssumptions } from '@/kernel/lanecost';
import {
  clientOfSku, clientRates, planAgainstBudget, planMoney, practiceBudget, MONEY_ASSUMPTIONS, PLAN_MONEY_WINDOW_D, UNASSIGNED,
  type MoneyScenario, type Range3,
} from '@/kernel/planmoney';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { hash } from '@/kernel/ids';
import { CLIENT, LOC } from '@/kernel/ref';
import { useSupplyPlan } from './SupplyPlanning';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';

const D = 864e5;
const inr = (v: number) => (v < 0 ? '−' : '') + (Math.abs(v) >= 1e7 ? `₹${(Math.abs(v) / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(Math.abs(v) / 1e5).toFixed(1)} lakh` : `₹${Math.round(Math.abs(v)).toLocaleString('en-IN')}`);
const signed = (v: number) => `${v > 0 ? '+' : ''}${inr(v)}`;
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const rng = (r: Range3 | null) => (r ? `${inr(r.mid)} (${inr(r.lo)} to ${inr(r.hi)})` : 'not priced');
const clientName = (id: string) => (id === UNASSIGNED ? 'Not assigned to a client' : (CLIENT[id]?.short ?? id));
const siteName = (id: string) => LOC[id]?.name ?? id;
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const Def2 = ({ id }: { id: string }) => <Def name={OTHER_DEFINITIONS[id].name} text={OTHER_DEFINITIONS[id].definition} />;
const th = 'px-2 py-1 font-medium text-muted';
const td = 'px-2 py-0.5';

export function PlanMoney() {
  const k = useKernel();
  const now = k.now;
  const [grain, setGrain] = useState<Grain>('month');
  const [whatIf, setWhatIf] = useState('0');
  const [cycleScenarioId, setCycleScenarioId] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const { plan, sp } = useSupplyPlan(grain);

  // rates per client from priced delivered shipments in the window (cost-to-serve rows and their activity estimates)
  const tdabc = useMemo(() => projectTdabc(k.events), [k.events]);
  const rates = useMemo(() => {
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    const ships = all.filter((s) => s.actualDelivery != null && s.actualDelivery >= now - PLAN_MONEY_WINDOW_D * D && s.actualDelivery < now);
    const ids = new Set(ships.map((s) => s.id));
    const dnd = new Map<string, number>();
    for (const b of k.dnd) if (ids.has(b.shipmentId)) dnd.set(b.shipmentId, (dnd.get(b.shipmentId) ?? 0) + b.accruedInr);
    const exc = tdabc.rates.find((r) => r.activity === 'exceptions');
    const assume = { ...DEFAULT_ASSUMPTIONS, minutesPerException: exc?.minutesPerUnit ?? DEFAULT_ASSUMPTIONS.minutesPerException, costPerHourInr: exc?.costPerHourInr ?? DEFAULT_ASSUMPTIONS.costPerHourInr };
    const { rows } = serveRows({ rows: ships.map(k.billRow), dndByShipment: dnd, exceptions: k.exceptions.filter((x) => ids.has(x.shipmentId)), lateCost: (s) => k.lateCost.of!(s), assume });
    return clientRates(rows, tdabcRows(rows, tdabc.rates));
  }, [k.archived, k.shipments, k.dnd, k.exceptions, k.billRow, k.lateCost, tdabc.rates, now]);

  const master = useMemo(() => productMaster(k.events, k.canSimulate).items, [k.events, k.canSimulate]);
  const stockPolicy = useMemo(() => projectStockPolicy(k.events), [k.events]);
  const values = useMemo(() => projectAssumptions(k.events), [k.events]);
  const pctNum = Number(whatIf);
  const typedScenario: MoneyScenario | null = Number.isFinite(pctNum) && pctNum !== 0 && pctNum >= -50 && pctNum <= 100 ? { id: `whatif:${pctNum}`, label: `Volume ${pctNum > 0 ? '+' : ''}${pctNum}%`, volumePct: pctNum, source: 'a what-if typed on this screen' } : null;
  const cycleScenarios = useMemo(() => [...projectIbpCycles(k.events).values()].filter(c => grain === 'month' && c.month === plan?.cycle).flatMap(c => c.scenarios.map(s => cycleMoneyScenario(c, s)).filter((s): s is MoneyScenario => !!s)), [k.events, grain, plan?.cycle]);
  const scenario = cycleScenarioId ? cycleScenarios.find(s => s.id === cycleScenarioId) ?? null : typedScenario;
  const args = useMemo(
    () =>
      plan
        ? {
            plan, supply: sp, rates, clientOf: (sku: string) => clientOfSku(sku, master),
            targetStock: adoptedTargetStock(stockPolicy),
            stockValue: (c: string, sku: string) => { const a = assumptionsFor(values, c, sku).a; return { unitValueInr: a.unitValueInr, holdingRatePct: a.holdingRatePct }; },
          }
        : null,
    [plan, sp, rates, master, stockPolicy, values],
  );
  const base = useMemo(() => (args ? planMoney(args) : null), [args]);
  const mp = useMemo(() => (args && scenario ? planMoney({ ...args, scenario }) : base), [args, base, scenario]);

  const budgetLines = useMemo(() => [...projectBudget(k.events).values()] as BudgetLine[], [k.events]);
  const ships = useMemo(() => new Map(k.list.map((s) => [s.id, s])), [k.list]);
  const lastYear = useMemo(() => monthFigures(k.accrualRows, ships, { scope: 'book', key: '' }), [k.accrualRows, ships]);
  const months = useMemo(() => (mp ? planAgainstBudget(mp, budgetLines, (m) => lastYear.get(m)?.actualInr ?? null) : []), [mp, budgetLines, lastYear]);

  const sandbox = k.workspace === 'sandbox';
  const simulated = sandbox || !!mp?.simulated;
  const canBudget = k.canWrite && k.can('FREIGHT_BUDGET_SET');
  const P = (p: string) => PERIOD_LABEL(p, grain);

  const addPracticeBudget = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = practiceBudget({ canSimulate: k.canSimulate, mp: base });
      if (!r.ok) return setMsg(r.reason);
      await k.record({ type: 'FREIGHT_BUDGET_SET', lines: r.lines, label: 'Practice budget (simulated)' }, 'budget', `b:${hash(JSON.stringify(r.lines))}:${Date.now()}`);
      setMsg(`Added a practice freight budget (simulated): ${r.lines.length} client lines. One client is budgeted with more shipments and another at a lower rate, so the variance shows volume, mix and rate.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // by client and lane family over the horizon
  const families = useMemo(() => {
    if (!mp) return [];
    const m = new Map<string, { clientId: string; site: string; family: string; units: number; revenue: Range3 | null; cost: Range3 | null; margin: Range3 | null }>();
    const addR = (a: Range3 | null, b: Range3 | null): Range3 | null => (a && b ? { mid: a.mid + b.mid, lo: a.lo + b.lo, hi: a.hi + b.hi } : (a ?? b));
    for (const r of mp.rows) {
      const key = `${r.clientId}|${r.family}|${r.site}`;
      const x = m.get(key) ?? { clientId: r.clientId, site: r.site, family: r.family, units: 0, revenue: null, cost: null, margin: null };
      x.units += r.units.mid;
      x.revenue = addR(x.revenue, r.revenue);
      x.cost = addR(x.cost, r.freight && r.activity ? { mid: r.freight.mid + r.activity.mid, lo: r.freight.lo + r.activity.lo, hi: r.freight.hi + r.activity.hi } : null);
      x.margin = addR(x.margin, r.margin);
      m.set(key, x);
    }
    return [...m.values()].sort((a, b) => a.clientId.localeCompare(b.clientId) || a.family.localeCompare(b.family) || a.site.localeCompare(b.site));
  }, [mp]);

  return (
    <div className="scroll-y h-full text-body" aria-label="Plan in money">
      <PageHead
        eyebrow="Internal: never shown to a client"
        title={<>Plan in money <Def2 id="planRevenue" /> <Def2 id="planCost" /> <Def2 id="planMargin" /> <Def2 id="planBudgetVariance" /></>}
        sub={
          <>
            <Intro className="" more="Revenue, freight and activity cost are by period, client and lane family. The cost of the gap options chosen in supply planning and of holding the target stock is included. The gap to the freight budget is split into volume, mix and rate.">
              The agreed plan as revenue, cost and margin, and its freight against the freight budget. Every plan figure is an estimate with its range.
            </Intro>
            {mp && (
              <div data-testid="money-basis">
                From the {mp.status} consensus demand plan for {mp.cycle}, the supply plan and its chosen options, {mp.periods.length} {grain}s
              </div>
            )}
            {(simulated || sandbox) && (
              <div className="text-small text-amber">
                {simulated && <span data-testid="money-simulated">Simulated</span>}
                {simulated && sandbox && ' · '}
                {sandbox && 'Practice workspace: everything here is made up.'}
              </div>
            )}
          </>
        }
      >
        <div className="flex overflow-hidden rounded-[4px] border border-line" role="group" aria-label="Grain">
          {(['week', 'month'] as Grain[]).map((g) => (
            <button key={g} onClick={() => setGrain(g)} aria-pressed={grain === g} className={cx('h-[26px] px-2.5 text-[12px]', grain === g ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              By {g}
            </button>
          ))}
        </div>
      </PageHead>
      <div className="px-5 py-4">
      {msg && (
        <p className="mt-2" role="status" data-testid="money-msg">
          {msg}
        </p>
      )}

      {!plan || !mp ? (
        <Empty title="No demand plan yet">
          The plan in money starts from the consensus demand plan. Open Analytics → Demand planning, {k.canSimulate ? 'add practice sales history, ' : 'import sales history, '}and run the statistical forecast.
        </Empty>
      ) : (
        <>
          <section className="mt-3 rounded-[4px] border border-line bg-panel p-3" aria-label="The plan in money">
            <div className="flex flex-wrap items-end gap-4">
              <div data-testid="money-total">
                <div className="text-muted">Over the plan&rsquo;s {mp.periods.length} {grain}s{mp.scenario ? `, ${mp.scenario.label} (${mp.scenario.source})` : ''}</div>
                <div className="tnum mt-0.5">
                  Revenue <b>{rng(mp.total.revenue)}</b> · Cost <b>{rng(mp.total.cost)}</b> · Margin <b>{rng(mp.total.margin)}</b> <span className="text-muted">est.</span>
                </div>
                {mp.scenario && base && (
                  <div className="tnum text-muted" data-testid="money-scenario">
                    Base estimate: revenue {rng(base.total.revenue)} · cost {rng(base.total.cost)} · margin {rng(base.total.margin)}. Against the consensus: margin {signed(mp.total.margin.mid - base.total.margin.mid)}, revenue {signed(mp.total.revenue.mid - base.total.revenue.mid)}
                  </div>
                )}
              </div>
              {cycleScenarios.length > 0 && <label>Saved cycle scenario <select aria-label="Saved cycle scenario" value={cycleScenarioId} onChange={e => setCycleScenarioId(e.target.value)}><option value="">Typed what-if or base</option>{cycleScenarios.map(s => <option key={s.id} value={s.id}>{s.label} · {s.clientId} · {s.volumePct}%</option>)}</select></label>}
              <label className="flex items-center gap-1.5 text-muted">
                What if volume moves by
                <input className="h-7 w-16 rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]" type="number" min={-50} max={100} step={5} disabled={!!cycleScenarioId} value={whatIf} onChange={(e) => setWhatIf(e.target.value)} aria-label="Volume change, percent" />%
              </label>
            </div>
            <p className="mt-1 text-muted" data-testid="money-notes">
              {mp.unpriced.length > 0 && `Not priced (no delivered shipment in ${PLAN_MONEY_WINDOW_D} days with both client rates and a rate card; see Audit → Client billing and Rate cards): ${mp.unpriced.map(clientName).join(', ')}. `}
              {mp.unowned.length > 0 && `${mp.unowned.length} SKU${mp.unowned.length === 1 ? '' : 's'} with no client on record. `}
              {mp.total.unmetUnits > 0 && `${n0(mp.total.unmetUnits)} units of demand the supply plan cannot meet after the chosen options: ${inr(mp.total.revenueAtRisk)} of revenue not in the plan (est.). `}
              {mp.stock.length > 0
                ? `Target stock at the end of the plan is worth ${inr(mp.workingCapitalInr)} in working capital (est., beside the costs, not in them)${mp.stockUnvalued > 0 ? `; ${n0(mp.stockUnvalued)} unit-periods have no unit value entered (Orders → Lane cost), so their holding cost is not counted` : ''}.`
                : 'No target stock is adopted yet (Analytics → Inventory policy), so no holding cost is counted.'}
            </p>
          </section>

          <section className="mt-3" aria-label="By period">
            <h2 className="text-section font-semibold">By {grain}</h2>
            <table className="tnum mt-1 w-full text-left" aria-label="Plan in money by period">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>{grain === 'week' ? 'Week' : 'Month'}</th>
                  <th className={th}>Revenue</th>
                  <th className={th}>Freight</th>
                  <th className={th}>Activity</th>
                  <th className={th}>Chosen options</th>
                  <th className={th}>Holding target stock</th>
                  <th className={th}>Margin</th>
                  <th className={th}>Revenue not met</th>
                </tr>
              </thead>
              <tbody>
                {mp.byPeriod.map((p) => (
                  <tr key={p.period} className="border-b border-line2">
                    <td className={td}>{P(p.period)}</td>
                    <td className={td}>{rng(p.revenue)}</td>
                    <td className={td}>{rng(p.freight)}</td>
                    <td className={td}>{inr(p.activity.mid)}</td>
                    <td className={td}>{p.options.mid ? rng(p.options) : '—'}</td>
                    <td className={td}>{p.holding ? inr(p.holding) : '—'}</td>
                    <td className={cx(td, p.margin.mid < 0 && 'text-red')}>{rng(p.margin)}</td>
                    <td className={td}>{p.revenueAtRisk ? inr(p.revenueAtRisk) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-muted">All estimates (est.), in rupees, with the plan&rsquo;s range in brackets.</p>
          </section>

          <section className="mt-3" aria-label="By client and lane family">
            <h2 className="text-section font-semibold">By client and lane family</h2>
            <table className="tnum mt-1 w-full text-left" aria-label="Plan in money by client and lane family">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>Client</th>
                  <th className={th}>Lane family</th>
                  <th className={th}>Units</th>
                  <th className={th}>Revenue</th>
                  <th className={th}>Freight and activity</th>
                  <th className={th}>Margin before options and stock</th>
                </tr>
              </thead>
              <tbody>
                {families.map((x) => (
                  <tr key={`${x.clientId}|${x.family}|${x.site}`} className="border-b border-line2">
                    <td className={td}>{clientName(x.clientId)}</td>
                    <td className={td}>{x.family === 'outbound' ? `Outbound from ${siteName(x.site)}` : `Inbound to ${siteName(x.site)}`}</td>
                    <td className={td}>{n0(x.units)}</td>
                    <td className={td}>{rng(x.revenue)}</td>
                    <td className={td}>{rng(x.cost)}</td>
                    <td className={td}>{rng(x.margin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {mp.options.length > 0 && (
              <p className="mt-1 text-muted" data-testid="money-options">
                Chosen gap options: {mp.options.map((o) => `${o.label} at ${siteName(o.site)}, ${P(o.period)}: ${rng(o.cost)}`).join('; ')} (est.).
              </p>
            )}
          </section>

          <section className="mt-4" aria-label="Against the freight budget">
            <h2 className="text-section font-semibold">Against the freight budget</h2>
            <p className="mt-1 max-w-[980px] text-muted">
              The plan&rsquo;s freight by month against the freight budget (Analytics → Freight budget). The plan is an estimate; last year&rsquo;s actual is measured from approved invoices and shown
              beside it, never added. Revenue and margin have no budget in the OS.
            </p>
            {canBudget && k.canSimulate && (
              <div className="mt-2">
                <Btn kind="line" disabled={busy} onClick={() => void addPracticeBudget()}>
                  Add a practice budget
                </Btn>
              </div>
            )}
            <table className="tnum mt-2 w-full text-left" aria-label="Plan against budget">
              <thead>
                <tr className="border-b border-line">
                  <th className={th}>Month</th>
                  <th className={th}>Plan freight (est.)</th>
                  <th className={th}>Budget</th>
                  <th className={th}>Plan − budget</th>
                  <th className={th}>Volume</th>
                  <th className={th}>Mix</th>
                  <th className={th}>Rate</th>
                  <th className={th}>Last year, actual</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month} className="border-b border-line2">
                    <td className={td}>
                      {monthName(m.month)}
                      {m.partial && <span className="text-muted"> (part)</span>}
                    </td>
                    <td className={td}>{rng(m.plan)}</td>
                    <td className={td}>{m.budgetInr == null ? 'No budget' : inr(m.budgetInr)}</td>
                    <td className={cx(td, m.variance && m.variance.total > 0 && 'text-red')}>{m.variance ? `${signed(m.variance.total)} (${signed(m.varianceLo!)} to ${signed(m.varianceHi!)})` : '—'}</td>
                    <td className={td}>{m.variance?.split ? signed(m.variance.volume) : m.variance ? 'needs budget shipments' : '—'}</td>
                    <td className={td}>{m.variance?.split ? signed(m.variance.mix) : '—'}</td>
                    <td className={td}>{m.variance?.split ? signed(m.variance.rate) : '—'}</td>
                    <td className={td}>{m.lastYearActualInr ? inr(m.lastYearActualInr) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-muted" data-testid="money-budget-summary">
              {months.filter((m) => m.budgetInr != null).length} of {months.length} months with a freight budget; {months.filter((m) => m.variance?.split).length} split into volume, mix and rate.
            </p>
          </section>

          <section className="mt-4 max-w-[980px] text-muted" aria-label="Assumptions">
            <h2 className="text-section font-semibold text-ink">Assumptions and where the rates come from</h2>
            <ul className="mt-1 list-disc pl-5">
              {MONEY_ASSUMPTIONS.map((a) => (
                <li key={a}>{a}</li>
              ))}
              {[...rates.values()].map((r) => (
                <li key={r.clientId}>
                  {clientName(r.clientId)}: {r.source}.
                </li>
              ))}
              <li>{tdabc.setByAdmin ? 'Activity times and rates are set by an admin.' : 'Activity times and rates are the stated assumptions until an admin sets them (Analytics → Cost to serve).'}</li>
            </ul>
            <p className="mt-1">Scenarios saved by the monthly cycle will be priced here the same way as the what-if above.</p>
          </section>
        </>
      )}
      </div>
    </div>
  );
}
