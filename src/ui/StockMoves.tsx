// Stock moves weighed by cost (#421): the comparison behind each suggestion on Stock by site, the settings (an
// admin's) and the cost assumptions entered per client or item. The engine is kernel/transfercost.ts.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { conv, legContract } from '@/kernel/audit';
import { dutyTable } from '@/kernel/sources';
import { assumptionsFor, projectAssumptions } from '@/kernel/lanecost';
import { laneBook } from '@/kernel/lanes';
import { suggest, type Inventory, type StockAction } from '@/kernel/inventory';
import { DEFAULT_COSTS, ROUTE_WINDOW_D, costErrors, costsFor, filterItemPlans, planErrors, projectTransferSetup, routeCosts, weighTransfers, type ItemPlan, type ItemPlanQueue, type OptionCost, type Spread, type StockCostAssumptions, type TransferSetup } from '@/kernel/transfercost';
import type { ShipmentState } from '@/kernel/types';
import { Btn, cx } from './bits';
import { Def } from './Explore';

const D = 864e5;
const place = (id?: string) => (id ? (LOC[id]?.name ?? id) : '');
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const range = (s: Spread) => (Math.round(s.lo) === Math.round(s.hi) ? inr(s.mean) : `${inr(s.mean)} (${inr(s.lo)} to ${inr(s.hi)})`);
const input = 'h-7 w-[110px] rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const KIND: Record<OptionCost['kind'], string> = { nothing: 'Do nothing', expedite: 'Expedited replenishment', transfer: 'Transfer' };

/** The suggestions for Stock by site: weighed by cost (the default) or by the fixed rule, as the settings say. */
export function useStockMoves(inv: Inventory, now: number) {
  const k = useKernel();
  const setup = useMemo(() => projectTransferSetup(k.events), [k.events]);
  const ships = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  // a leg's price is remembered per shipment while the cards and loads stand (#1472): route costs
  // are worked out again as the clock moves, and repricing every delivered leg each time was the
  // Stock tab's long task at 10,000 shipments. A changed shipment is a new object, so it reprices.
  const legCost = useMemo(() => {
    const kept = new WeakMap<ShipmentState, Map<number, number | null>>();
    return (s: ShipmentState, seq: number) => {
      let bySeq = kept.get(s);
      if (bySeq?.has(seq)) return bySeq.get(seq)!;
      const lc = legContract(s, seq, k.rateCards, k.loads);
      const cost = lc.source === 'none' ? null : lc.expected.reduce((t, x) => t + conv(x.amount, x.ccy, 'INR'), 0);
      if (!bySeq) kept.set(s, (bySeq = new Map()));
      bySeq.set(seq, cost);
      return cost;
    };
  }, [k.rateCards, k.loads]);
  const routes = useMemo(() => (setup.plan.method === 'cost' ? routeCosts(ships, now - ROUTE_WINDOW_D * D, now, legCost) : new Map()), [setup.plan.method, ships, now, legCost]);
  const owner = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of ships) for (const l of s.plan.lines ?? []) if (!m.has(l.sku)) m.set(l.sku, s.plan.clientId);
    for (const o of k.orders.values()) for (const l of o.lines) if (!m.has(l.sku)) m.set(l.sku, o.clientId);
    return m;
  }, [ships, k.orders]);
  const values = useMemo(() => projectAssumptions(k.events), [k.events]);
  const live = k.workspace === 'live';
  const plans = useMemo(() => {
    if (setup.plan.method !== 'cost') return [];
    return weighTransfers(inv, now, {
      setup,
      routes,
      clientOf: (sku) => owner.get(sku),
      unitValueInr: (client, sku) => (client ? assumptionsFor(values, client, sku).a.unitValueInr : null),
      dutyRate: (hs, into) => {
        const table = dutyTable({ events: k.events, live });
        if (live && table.simulated) return 'no duty table is connected for live stock';
        const r = table.rate(hs, into);
        return r ?? `the duty table has no rate for HS ${hs} into ${into}`;
      },
      laneLabel: (from, to) => laneBook.between(from, to)[0]?.label,
    });
  }, [inv, now, setup, routes, owner, values, live, k.events]);
  const ideas: StockAction[] = useMemo(() => (setup.plan.method === 'cost' ? plans.flatMap((p) => (p.action ? [p.action] : [])) : suggest(inv, now, setup.plan)), [setup.plan, plans, inv, now]);
  return { setup, plans, ideas, owner };
}

/** How each item at risk was weighed: every option with its expected cost, its range and what it rests on. */
export function StockComparison({ plans, windowD }: { plans: ItemPlan[]; windowD: number }) {
  const k = useKernel();
  const [queue, setQueue] = useState<ItemPlanQueue>('all');
  if (!plans.length) return null;
  const shown = filterItemPlans(plans, queue);
  const unpriced = k.rateCards.size === 0 && plans.some((p) => p.options.some((o) => o.kind === 'transfer' && o.notCosted));
  const moves = plans.filter((p) => p.action).length;
  return (
    <details className="mt-3 max-w-[1100px]" data-testid="inv-weighed">
      <summary className="cursor-pointer text-[12.5px]">
        <b>{plans.length}</b> item{plans.length === 1 ? '' : 's'} at risk of running short in the next {windowD} days weighed by cost: {moves} move{moves === 1 ? '' : 's'} cost{moves === 1 ? 's' : ''} less than doing nothing <span className="text-muted">(estimates)</span>
      </summary>
      <div className="mt-1 flex items-center gap-2 text-[12px] text-muted">
        <Def name={OTHER_DEFINITIONS.transferCost.name} text={OTHER_DEFINITIONS.transferCost.definition} />
        <span>Every cost here is an estimate on the stated assumptions; the measured cost of one shipment on a route is shown apart and never added in.</span>
      </div>
      {unpriced && <p className="mt-1 text-[12px] text-amber">No rate cards are published, so no shipment between sites is priced and transfers cannot be costed. {k.canSimulate ? 'Publish the sample rate cards in Freight audit to cost them.' : 'Add your contracted rates in Freight audit.'}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {(
          [
            ['attention', 'Needs attention', 'Queue: items at risk needing a look'],
            ['move', 'Move suggested', 'Queue: items at risk with a move suggested'],
            ['notcosted', 'An option not costed', 'Queue: items at risk with an option that could not be costed'],
            ['nothing', 'Doing nothing cheapest', 'Queue: items at risk where doing nothing is cheapest'],
            ['all', 'All items at risk', 'Queue: every item at risk weighed by cost'],
          ] as [ItemPlanQueue, string, string][]
        ).map(([q, label, aria]) => (
          <button key={q} aria-label={aria} aria-pressed={queue === q} onClick={() => setQueue(q)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === q ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="text-[12px] text-muted">
          {shown.length} of {plans.length} shown
        </span>
      </div>
      {!shown.length && <p className="mt-2 text-[12.5px] text-muted">No items at risk in this queue.</p>}
      {shown.map((p) => (
        <div key={p.p.key} className="mt-2 border-t border-line2 pt-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <span className="mono">{p.p.sku}</span>
            <span>at {place(p.p.site)}</span>
            {p.clientId && <span className="text-muted">{CLIENT[p.clientId]?.name ?? p.clientId}</span>}
            <span className={cx(p.action ? 'text-ok' : 'text-muted')}>{p.action ? `Cheapest: ${KIND[p.best.kind].toLowerCase()}${p.best.from ? ` from ${place(p.best.from)}` : ''}` : 'Doing nothing is cheapest: no move suggested'}</span>
          </div>
          <div className="overflow-x-auto"><table className="mt-1 w-full min-w-[640px]" aria-label={`Options for ${p.p.sku} at ${p.p.site}`}>
            <thead>
              <tr className="text-left text-[11.5px] text-muted">
                <th className="py-1 font-normal">Option</th>
                <th className="py-1 text-right font-normal">Units</th>
                <th className="py-1 text-right font-normal">Lands in</th>
                <th className="py-1 text-right font-normal">Chance of running short</th>
                <th className="py-1 text-right font-normal">Units short</th>
                <th className="py-1 text-right font-normal">Moving it</th>
                <th className="py-1 text-right font-normal">Running short</th>
                <th className="py-1 text-right font-normal">Expected cost (range)</th>
              </tr>
            </thead>
            <tbody>
              {p.options.map((o, i) => (
                <tr key={i} className={cx('align-top', o === p.best && 'font-medium')}>
                  <td className="py-1 pr-2">
                    {KIND[o.kind]}
                    {o.from ? ` from ${place(o.from)}` : ''}
                    <div className="text-[11.5px] font-normal text-muted">{o.notCosted ? `Not costed: ${o.notCosted}.` : `Rests on ${o.restsOn.join('; ')}.`}</div>
                  </td>
                  {o.notCosted ? (
                    <td colSpan={7} className="py-1 text-right text-muted">
                      {o.qty} units, not compared
                    </td>
                  ) : (
                    <>
                      <td className="tnum py-1 text-right">{o.qty}</td>
                      <td className="tnum py-1 text-right">{o.arriveD ? `${o.arriveD[0].toFixed(1)} to ${o.arriveD[2].toFixed(1)} days` : '–'}</td>
                      <td className="tnum py-1 text-right">{Math.round(o.chanceShort * 100)}%</td>
                      <td className="tnum py-1 text-right">
                        {Math.round(o.shortUnits.mean)} ({Math.round(o.shortUnits.lo)} to {Math.round(o.shortUnits.hi)})
                      </td>
                      <td className="tnum py-1 text-right">
                        {o.transportInr ? range(o.transportInr) : '–'}
                        {o.shipmentCostInr != null && <div className="text-[11.5px] font-normal text-muted">measured: {inr(o.shipmentCostInr)} a shipment</div>}
                      </td>
                      <td className="tnum py-1 text-right">{range(o.shortCostInr)}</td>
                      <td className="tnum py-1 text-right">{o.totalInr ? range(o.totalInr) : '–'}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      ))}
    </details>
  );
}

type CostForm = Record<keyof StockCostAssumptions, string>;
const toForm = (a: Partial<StockCostAssumptions>): CostForm => Object.fromEntries((Object.keys(DEFAULT_COSTS) as (keyof StockCostAssumptions)[]).map((f) => [f, a[f] == null ? '' : String(a[f])])) as CostForm;

/** How stock moves are weighed (an admin's choice) and the costs entered per client or item. */
export function StockMoveSettings({ setup, owner }: { setup: TransferSetup; owner: Map<string, string> }) {
  const k = useKernel();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [plan, setPlan] = useState<{ minCoverD: string; targetCoverD: string } | null>(null);
  const p = setup.plan;
  const pf = plan ?? { minCoverD: String(p.minCoverD), targetCoverD: String(p.targetCoverD) };
  const clients = useMemo(() => [...new Set(owner.values())].sort(), [owner]);
  const [client, setClient] = useState('');
  const [sku, setSku] = useState('');
  const c = client || clients[0] || '';
  const skus = useMemo(() => [...owner].filter(([, cl]) => cl === c).map(([s]) => s).sort(), [owner, c]);
  const key = `${c}|${sku}`;
  const [form, setForm] = useState<{ key: string; f: CostForm } | null>(null);
  const stored = setup.costs.get(key) ?? {};
  const f = form && form.key === key ? form.f : toForm(stored);
  const applied = costsFor(setup.costs, c || undefined, sku || '');
  const savePlan = async (change: Partial<typeof p>) => {
    const next = { ...p, ...change };
    const err = planErrors(next);
    if (err.length) return setMsg({ ok: false, t: err.join(' ') });
    await k.record({ type: 'STOCK_PLAN_SET', ...change }, 'inv', `plan:${Date.now()}`);
    setPlan(null);
    setMsg({ ok: true, t: 'Saved.' });
  };
  const saveCosts = async () => {
    const num = (v: string) => (v.trim() === '' ? null : Number(v));
    const x = { lostMarginPerUnitInr: num(f.lostMarginPerUnitInr), penaltyPerDayInr: num(f.penaltyPerDayInr), expediteCostPerUnitInr: num(f.expediteCostPerUnitInr), expediteLeadLoD: num(f.expediteLeadLoD), expediteLeadHiD: num(f.expediteLeadHiD), hs: f.hs.trim() === '' ? null : f.hs.trim() };
    const err = costErrors(x);
    if (!c) err.push('Choose a client.');
    if (err.length) return setMsg({ ok: false, t: err.join(' ') });
    await k.record({ type: 'STOCK_COST_SET', clientId: c, ...(sku ? { sku } : {}), ...x }, 'inv', `costs:${key}:${Date.now()}`);
    setForm(null);
    setMsg({ ok: true, t: 'Saved. Blank fields use the client’s figure, or the default.' });
  };
  const field = (name: keyof StockCostAssumptions, label: string, hint: string) => (
    <label className="flex flex-col gap-0.5">
      <span className="text-[11.5px] text-muted">{label}</span>
      <input className={input} aria-label={label} value={f[name]} placeholder={`${applied.a[name] ?? ''}`} onChange={(e) => setForm({ key, f: { ...f, [name]: e.target.value } })} />
      <span className="text-[11px] text-muted">{hint}</span>
    </label>
  );
  const from = (name: keyof StockCostAssumptions) => (applied.from[name] === 'default' ? 'assumed default' : `entered for the ${applied.from[name]}`);
  return (
    <details className="mt-3 max-w-[1100px]" data-testid="inv-move-settings">
      <summary className="cursor-pointer text-[12.5px]">How moves are weighed and what running short costs</summary>
      {msg && <div className={cx('mt-1', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-0.5">
          <span className="text-[11.5px] text-muted">Suggest moves</span>
          <select className="h-7 rounded-[4px] border border-line bg-raise px-1 text-[12.5px]" aria-label="Suggest moves" value={p.method} disabled={!k.isAdmin || !k.canWrite} onChange={(e) => savePlan({ method: e.target.value === 'rule' ? 'rule' : 'cost' })}>
            <option value="cost">Weighed by cost</option>
            <option value="rule">By the fixed rule</option>
          </select>
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="text-[11.5px] text-muted">Risk window, days</span>
          <input className={input} aria-label="Risk window, days" value={pf.minCoverD} disabled={!k.isAdmin || !k.canWrite} onChange={(e) => setPlan({ ...pf, minCoverD: e.target.value })} />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="text-[11.5px] text-muted">Target cover, days</span>
          <input className={input} aria-label="Target cover, days" value={pf.targetCoverD} disabled={!k.isAdmin || !k.canWrite} onChange={(e) => setPlan({ ...pf, targetCoverD: e.target.value })} />
        </label>
        <Btn kind="line" disabled={!k.isAdmin || !k.canWrite || !plan} onClick={() => savePlan({ minCoverD: Number(pf.minCoverD), targetCoverD: Number(pf.targetCoverD) })}>
          Save days
        </Btn>
        <label className="flex items-center gap-1.5 pb-1">
          <input type="checkbox" checked={p.crossBorder} disabled={!k.isAdmin || !k.canWrite} onChange={(e) => savePlan({ crossBorder: e.target.checked })} />
          <span>Allow transfers between countries (duty from the duty table)</span>
        </label>
      </div>
      <p className="mt-1 text-[12px] text-muted">
        {p.method === 'cost'
          ? `Weighed by cost: an item that may run short within ${p.minCoverD} days is weighed; a sending site keeps ${p.targetCoverD} days of its own use.`
          : `The fixed rule: under ${p.minCoverD} days of cover, move what a site in the same country holds beyond ${p.targetCoverD} days of its own use, and order the rest, to reach ${p.targetCoverD} days.`}{' '}
        {k.isAdmin ? 'Only an admin changes these.' : 'Only an admin can change these.'}
        {setup.planBy ? ` Last changed by ${k.nameOf(setup.planBy.by)}.` : ''}
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-0.5">
          <span className="text-[11.5px] text-muted">Client</span>
          <select className="h-7 rounded-[4px] border border-line bg-raise px-1 text-[12.5px]" aria-label="Client for costs" value={c} onChange={(e) => (setClient(e.target.value), setSku(''))}>
            {clients.map((x) => (
              <option key={x} value={x}>
                {CLIENT[x]?.name ?? x}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="text-[11.5px] text-muted">Item</span>
          <select className="h-7 rounded-[4px] border border-line bg-raise px-1 text-[12.5px]" aria-label="Item for costs" value={sku} onChange={(e) => setSku(e.target.value)}>
            <option value="">Every item</option>
            {skus.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        {field('lostMarginPerUnitInr', 'Margin lost a unit short, ₹', from('lostMarginPerUnitInr'))}
        {field('penaltyPerDayInr', 'Penalty a day short, ₹', from('penaltyPerDayInr'))}
        {field('expediteCostPerUnitInr', 'Expedite extra a unit, ₹', from('expediteCostPerUnitInr'))}
        {field('expediteLeadLoD', 'Expedite lands, shortest days', from('expediteLeadLoD'))}
        {field('expediteLeadHiD', 'Expedite lands, longest days', from('expediteLeadHiD'))}
        {field('hs', 'HS code (cross-border duty)', from('hs'))}
        <Btn kind="solid" disabled={!k.canWrite || !c} onClick={saveCosts}>
          Save costs
        </Btn>
      </div>
      <p className="mt-1 text-[12px] text-muted">Assumptions, not measured: blank figures fall back to the client’s, then to the default shown greyed. Internal only; clients never see them.</p>
    </details>
  );
}
