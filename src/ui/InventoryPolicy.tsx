import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { buildHistory, planFor, projectDemand, type Grain } from '@/kernel/demand';
import { projectSupplyPlan } from '@/kernel/supplyplan';
import { projectInventory } from '@/kernel/inventory';
import { legTransitDays } from '@/kernel/metrics';
import {
  CLASSES, adoptedPolicies, filterTargets, inputErrors, policyFromTarget, policyInputs, practiceInputs,
  projectStockPolicy, serviceLevelErrors, targets, twoTierCompare,
  type PolicyInput, type ServiceLevels, type Target, type TargetQueue,
} from '@/kernel/stockpolicy';
import { Btn, cx, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';

// Inventory optimisation (#714, IBP part 3): target stock by SKU and site from demand and
// lead-time variability at a service level per ABC/XYZ class, central against regional at the
// same service level, and policies a person adopts into the supply plan (#713).
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const n1 = (v: number | null) => (v == null ? '—' : (Math.round(v * 10) / 10).toLocaleString('en-IN'));

export function InventoryPolicy() {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const [grain, setGrain] = useState<Grain>('month');
  const [central, setCentral] = useState('');
  const [tierSku, setTierSku] = useState('');
  const state = useMemo(() => projectStockPolicy(k.events), [k.events]);
  const demand = useMemo(() => projectDemand(k.events), [k.events]);
  const plan = useMemo(() => planFor(demand, grain), [demand, grain]);
  const history = useMemo(() => buildHistory(demand, grain, k.now), [demand, grain, k.now]);
  const supply = useMemo(() => projectSupplyPlan(k.events), [k.events]);
  const transitSdBySite = useMemo(() => {
    const bySite = new Map<string, number[]>();
    for (const s of k.shipments.values()) {
      if (!s.actualDelivery) continue;
      for (const leg of s.legs) {
        const days = legTransitDays(leg);
        if (days == null || days <= 0) continue;
        const xs = bySite.get(leg.to) ?? [];
        xs.push(days);
        bySite.set(leg.to, xs);
      }
    }
    const out = new Map<string, number>();
    for (const [site, xs] of bySite) {
      if (xs.length < 5) continue;
      const m = xs.reduce((n, x) => n + x, 0) / xs.length;
      out.set(site, Math.sqrt(xs.reduce((n, x) => n + (x - m) * (x - m), 0) / (xs.length - 1)));
    }
    return out;
  }, [k.shipments]);
  const inputs = useMemo(() => {
    const inv = projectInventory(k.events, k.shipments.values(), k.now);
    return policyInputs({
      lines: plan?.lines ?? [], grain, history: history.series,
      sources: [...supply.sources.values()], positions: inv.positions,
      transitSdBySite, recorded: state.recordedInputs,
    });
  }, [plan, grain, history, supply, k.events, k.shipments, k.now, transitSdBySite, state.recordedInputs]);
  const rows = useMemo(() => targets(inputs, state.levels), [inputs, state.levels]);
  const [queue, setQueue] = useState<TargetQueue>('all');
  const queueOptions: readonly QueueOption<TargetQueue>[] = [
    ['attention', 'Needs attention', 'Queue: targets needing attention', filterTargets(rows, 'attention').length],
    ['shortfall', 'Shortfall', 'Queue: targets with a shortfall', filterTargets(rows, 'shortfall').length],
    ['excess', 'Excess', 'Queue: targets with excess', filterTargets(rows, 'excess').length],
    ['in range', 'In range', 'Queue: targets in range', filterTargets(rows, 'in range').length],
    ['all', 'All targets', 'Queue: every target', rows.length],
  ];
  const shownRows = queueShown(rows, filterTargets(rows, queue), queueOptions.map((o) => o[3]));
  const adopted = useMemo(() => adoptedPolicies(state), [state]);
  const sites = useMemo(() => [...new Set(inputs.map((i) => i.site))].sort(), [inputs]);
  const skus = useMemo(() => [...new Set(inputs.map((i) => i.sku))].sort(), [inputs]);
  const centralSite = central && sites.includes(central) ? central : sites[0] ?? '';
  const compareSku = tierSku && skus.includes(tierSku) ? tierSku : skus[0] ?? '';
  const compare = useMemo(
    () => (compareSku && centralSite ? twoTierCompare(inputs, compareSku, centralSite, state.levels) : null),
    [inputs, compareSku, centralSite, state.levels],
  );
  const proposals = [...state.proposals.values()].sort((a, b) => b.at - a.at);
  const canPropose = k.canWrite && k.can('STOCK_POLICY_PROPOSED');
  const canDecide = k.canWrite && k.can('STOCK_POLICY_DECIDED');
  const canLevels = k.canWrite && k.can('STOCK_SERVICE_LEVELS_SET');
  const simulated = state.simulated || !!plan?.simulated;

  const addPractice = async () => {
    const practice = practiceInputs();
    await k.record({ type: 'STOCK_POLICY_INPUT_SET', inputs: practice, simulated: true }, 'stockpolicy', `practice:${Date.now()}`);
    setMsg('Practice inputs added in the sandbox (simulated): two SKUs across DEL, BOM and BLR. Targets, classes and the central-versus-regional comparison are below; propose a policy and adopt it to see it feed the supply plan.');
  };
  const propose = async (t: Target) => {
    const policy = policyFromTarget(t, `policy-${t.input.sku}-${t.input.site}-${Date.now().toString(36)}`.toLowerCase());
    await k.record({ type: 'STOCK_POLICY_PROPOSED', policy }, 'stockpolicy', policy.id);
    setMsg(`Policy proposed for ${policy.sku} at ${policy.site}: target stock ${n0(policy.targetStock)} at ${policy.servicePct}% service (${policy.stockClass}). An admin adopts it below.`);
  };
  const proposeAll = async () => {
    for (const t of rows) {
      const policy = policyFromTarget(t, `policy-${t.input.sku}-${t.input.site}-${Date.now().toString(36)}`.toLowerCase());
      await k.record({ type: 'STOCK_POLICY_PROPOSED', policy }, 'stockpolicy', policy.id);
    }
    setMsg(`${rows.length} policies proposed, one per SKU and site. An admin adopts or rejects each below.`);
  };
  const decide = async (policyId: string, decision: 'adopted' | 'rejected') => {
    await k.record(
      { type: 'STOCK_POLICY_DECIDED', policyId, decision, note: decision === 'adopted' ? 'Adopted in the weekly review' : 'Not adopted: keep the current target' },
      'stockpolicy', `${policyId}:${decision}:${Date.now()}`,
    );
    setMsg(decision === 'adopted'
      ? 'Policy adopted. Its target stock now feeds the supply plan (Analytics → Supply planning), so what must arrive changes with it.'
      : 'Policy rejected. The supply plan keeps the target it had.');
  };
  const saveLevels = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const levels = Object.fromEntries(CLASSES.map((c) => [c, Number(d.get(c))])) as ServiceLevels;
    const errs = serviceLevelErrors(levels);
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'STOCK_SERVICE_LEVELS_SET', levels }, 'stockpolicy', `levels:${Date.now()}`);
    setMsg('Service levels set by class. Targets below are recomputed at the new levels; adopted policies keep the target they were adopted with until a new one is adopted.');
  };
  const saveInput = async (form: HTMLFormElement) => {
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const input: PolicyInput = {
      sku: get('sku'), site: get('site'),
      dailyMean: Number(get('dailyMean')), dailySd: Number(get('dailySd')),
      leadMeanD: Number(get('leadMeanD')), leadSdD: Number(get('leadSdD')), transitSdD: Number(get('transitSdD') || 0),
      onHand: Number(get('onHand') || 0), onOrder: Number(get('onOrder') || 0),
      demandSource: 'recorded by hand', leadSource: 'recorded by hand',
      ...(k.workspace === 'sandbox' ? { simulated: true } : {}),
    };
    const errs = inputErrors(input);
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'STOCK_POLICY_INPUT_SET', inputs: [input], ...(k.workspace === 'sandbox' ? { simulated: true } : {}) }, 'stockpolicy', `input:${input.sku}:${input.site}:${Date.now()}`);
    setMsg(`Inputs recorded for ${input.sku} at ${input.site}. Where the demand plan covers the cell, the plan's figures stand and these are the fallback.`);
    form.reset();
  };

  return (
    <div className="scroll-y h-full text-body">
      <PageHead
        title="Inventory policy"
        sub={
          <>
            <Intro className="" more={<>IBP part 3: target stock for every SKU and site from demand variability (the demand plan and its history) and supply variability (supplier lead-time spread plus transit spread measured on delivered legs), at a service level chosen per ABC/XYZ class. Safety stock is z·√(L·σd² + d²·σL²); the target is the order-up-to level over lead time plus a weekly review. Central against regional is compared at the same service level.</>}>
              Target stock for every SKU and site, at a service level chosen per class. A target is a proposal until a person adopts it; adopted targets feed the supply plan.
            </Intro>
            {(k.workspace === 'sandbox' || simulated) && (
              <div className="text-small text-amber">
                {k.workspace === 'sandbox' && 'You are in the sandbox: practice data only. '}
                {simulated && 'Figures here include simulated inputs, marked where they come from.'}
              </div>
            )}
          </>
        }
      />
      <div className="px-5 py-4">
      {msg && <p role="status" className="mt-2 rounded-[4px] border border-line bg-raise px-2 py-1.5">{msg}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {k.canSimulate && <Btn kind="line" disabled={!canPropose} onClick={addPractice}>Add practice inputs (sandbox)</Btn>}
        <label className="flex items-center gap-1">
          Demand grain
          <select aria-label="Demand grain" className={field} value={grain} onChange={(e) => setGrain(e.target.value as Grain)}>
            <option value="month">Month</option>
            <option value="week">Week</option>
          </select>
        </label>
        {rows.length > 0 && <Btn kind="line" disabled={!canPropose} onClick={proposeAll}>Propose every target as a policy</Btn>}
        <span className="text-muted">
          {plan ? `Demand plan: ${plan.cycle} (${plan.status})` : 'No demand plan yet: recorded inputs only'} ·
          {' '}{adopted.size} adopted polic{adopted.size === 1 ? 'y' : 'ies'} feeding the supply plan
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="mt-3 max-w-[80ch] text-muted">
          No SKU and site to compute yet. Make a demand plan (Demand planning), record supply sources
          (Supply planning), or record inputs below. In the sandbox, add the practice inputs to see targets,
          the two-tier comparison and adoption into the supply plan.
        </p>
      ) : (
        <section className="mt-3 rounded-[4px] border border-line bg-raise p-3" aria-label="Target stock by SKU and site">
          <h2 className="text-section font-semibold">Target stock by SKU and site</h2>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={rows.length} shown={shownRows.length} groupLabel="Target queue" countTestId="inventory-policy-queue-count" />
          {!shownRows.length && <p className="mt-2 text-muted">No targets in this queue.</p>}
          <div className="overflow-x-auto">
          <table className="mt-2 w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 pr-2 font-medium">SKU · site</th>
                <th className="py-1 pr-2 font-medium">Class · service</th>
                <th className="py-1 pr-2 font-medium">Demand a day (mean ± σ)</th>
                <th className="py-1 pr-2 font-medium">Lead time (mean ± σ, incl. transit)</th>
                <th className="py-1 pr-2 font-medium">Safety stock</th>
                <th className="py-1 pr-2 font-medium">Reorder point</th>
                <th className="py-1 pr-2 font-medium">Target (order-up-to)</th>
                <th className="py-1 pr-2 font-medium">Position · cover</th>
                <th className="py-1 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {shownRows.map((t) => (
                <tr key={`${t.input.sku}|${t.input.site}`} className="border-t border-line align-top">
                  <td className="py-1 pr-2">
                    <span className="font-medium">{t.input.sku} · {t.input.site}</span>
                    <div className="text-muted">{t.input.demandSource}; {t.input.leadSource}{t.input.simulated ? '; simulated' : ''}</div>
                  </td>
                  <td className="py-1 pr-2">{t.stockClass} · {t.servicePct}%</td>
                  <td className="py-1 pr-2">{n1(t.input.dailyMean)} ± {n1(t.input.dailySd)}</td>
                  <td className="py-1 pr-2">{n1(t.input.leadMeanD)} ± {n1(Math.hypot(t.input.leadSdD, t.input.transitSdD))} days</td>
                  <td className="py-1 pr-2">{n0(t.safetyStock)}</td>
                  <td className="py-1 pr-2">{n0(t.reorderPoint)}</td>
                  <td className="py-1 pr-2">{n0(t.targetStock)} <span className="text-muted">({n1(t.targetCoverD)} days)</span></td>
                  <td className={cx('py-1 pr-2', t.flag !== 'in range' && 'text-amber')}>
                    {n0(t.input.onHand + t.input.onOrder)} · {n1(t.coverD)} days
                    {t.flag === 'excess' && ` — excess ${n0(t.excess)} over target`}
                    {t.flag === 'shortfall' && ` — shortfall ${n0(-t.excess)} under target`}
                  </td>
                  <td className="py-1">
                    <Btn kind="line" disabled={!canPropose} onClick={() => propose(t)}>Propose policy</Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}

      {compare && (
        <section className="mt-3 rounded-[4px] border border-line bg-raise p-3" aria-label="Central against regional">
          <h2 className="text-section font-semibold">Central against regional, same service level</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">
              SKU
              <select aria-label="Comparison SKU" className={field} value={compareSku} onChange={(e) => setTierSku(e.target.value)}>
                {skus.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-1">
              Central site
              <select aria-label="Central site" className={field} value={centralSite} onChange={(e) => setCentral(e.target.value)}>
                {sites.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <span className="text-muted">
              {compare.servicePct}% service either way. Pooling assumes site demands are independent
              (pooled σ is the square root of the sum of variances); regional sites replenish from the
              centre in 3 ± 1 days; the centre's target is the pooled echelon level less the regional targets, which are an allocation of it. Neither choice is applied by itself.
            </span>
          </div>
          <table className="mt-2 w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 pr-2 font-medium">Choice</th>
                {compare.regional.bySite.map((x) => <th key={x.site} className="py-1 pr-2 font-medium">{x.site} target</th>)}
                <th className="py-1 pr-2 font-medium">Total target</th>
                <th className="py-1 font-medium">Total safety stock</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-line">
                <td className="py-1 pr-2">Regional: every site holds for the supplier lead time</td>
                {compare.regional.bySite.map((x) => <td key={x.site} className="py-1 pr-2">{n0(x.target)}</td>)}
                <td className="py-1 pr-2 font-medium">{n0(compare.regional.totalTarget)}</td>
                <td className="py-1">{n0(compare.regional.totalSafety)}</td>
              </tr>
              <tr className="border-t border-line">
                <td className="py-1 pr-2">Central at {compare.centralSite}: pooled demand, regional sites hold for the transfer</td>
                {compare.central.bySite.map((x) => <td key={x.site} className="py-1 pr-2">{n0(x.target)}</td>)}
                <td className="py-1 pr-2 font-medium">{n0(compare.central.totalTarget)}</td>
                <td className="py-1">{n0(compare.central.totalSafety)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-1">
            {compare.savingPct == null
              ? 'No total to compare yet.'
              : compare.savingPct < 0
                ? `Centralising holds ${n1(-compare.savingPct)}% less stock in total at the same ${compare.servicePct}% service.`
                : `Centralising holds ${n1(compare.savingPct)}% more stock in total at the same ${compare.servicePct}% service — the transfer cover outweighs the pooling here.`}
          </p>
        </section>
      )}

      <div className="mt-3 grid gap-2 lg:grid-cols-2">
        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Policy proposals">
          <h2 className="text-section font-semibold">Policy proposals</h2>
          {proposals.length === 0 ? (
            <p className="mt-1 text-muted">No proposals yet. Propose a target above; an admin adopts it, and the adopted target feeds the supply plan.</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {proposals.map((p) => {
                const decision = state.decisions.get(p.id);
                return (
                  <li key={p.id} className="flex flex-wrap items-baseline gap-2">
                    <span>
                      {p.sku} at {p.site}: target {n0(p.targetStock)} (safety {n0(p.safetyStock)}, reorder at {n0(p.reorderPoint)})
                      {' '}· {p.stockClass} at {p.servicePct}%{p.simulated ? ' · simulated' : ''}
                    </span>
                    <span className="text-muted">{decision ? `${decision.decision} by ${decision.by}` : 'waiting for a decision'}</span>
                    {!decision && (
                      <>
                        <Btn kind="solid" disabled={!canDecide} title={canDecide ? undefined : 'Needs an admin'} onClick={() => decide(p.id, 'adopted')}>Adopt</Btn>
                        <Btn kind="line" disabled={!canDecide} title={canDecide ? undefined : 'Needs an admin'} onClick={() => decide(p.id, 'rejected')}>Reject</Btn>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {adopted.size > 0 && (
            <p className="mt-2 text-muted">
              Adopted and feeding the supply plan: {[...adopted.values()].map((p) => `${p.sku} at ${p.site} target ${n0(p.targetStock)}`).join(' · ')}
            </p>
          )}
        </section>

        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Service levels by class">
          <h2 className="text-section font-semibold">Service level by ABC/XYZ class (admin)</h2>
          <p className="mt-1 text-muted">
            ABC by share of annual demand (A first 80%, B next 15%, C the rest); XYZ by demand variability
            (σ/mean under 0.5, under 1, else Z). {state.levelsSetByAdmin ? 'Set by an admin.' : 'Stated defaults until an admin sets them.'}
          </p>
          <form className="mt-2 flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); saveLevels(e.currentTarget); }}>
            {CLASSES.map((c) => (
              <label key={c} className="flex items-center gap-1">
                {c}
                <input name={c} aria-label={`${c} service level %`} type="number" min="51" max="99" step="0.5" className={cx(field, 'w-16')} defaultValue={state.levels[c]} required />
              </label>
            ))}
            <Btn kind="solid" type="submit" disabled={!canLevels} title={canLevels ? undefined : 'Needs an admin'}>Set service levels</Btn>
          </form>
        </section>
      </div>

      <section className="mt-3 rounded-[4px] border border-line bg-raise p-3" aria-label="Record inputs">
        <h2 className="text-section font-semibold">Record inputs for a SKU and site</h2>
        <p className="mt-1 text-muted">For a cell the demand plan does not cover yet. Where the plan covers it, the plan&apos;s figures stand.</p>
        <form className="mt-2 flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); saveInput(e.currentTarget); }}>
          <input name="sku" aria-label="SKU" className={field} placeholder="SKU" required />
          <input name="site" aria-label="Site" className={field} placeholder="Site (DEL)" required />
          <input name="dailyMean" aria-label="Demand a day, mean" type="number" min="0" step="any" className={field} placeholder="Demand/day mean" required />
          <input name="dailySd" aria-label="Demand a day, spread σ" type="number" min="0" step="any" className={field} placeholder="Demand/day σ" required />
          <input name="leadMeanD" aria-label="Lead time days, mean" type="number" min="0" step="any" className={field} placeholder="Lead days mean" required />
          <input name="leadSdD" aria-label="Lead time days, spread σ" type="number" min="0" step="any" className={field} placeholder="Lead days σ" required />
          <input name="transitSdD" aria-label="Transit spread σ days" type="number" min="0" step="any" className={field} placeholder="Transit σ days" />
          <input name="onHand" aria-label="On hand" type="number" min="0" step="any" className={field} placeholder="On hand" />
          <input name="onOrder" aria-label="On order" type="number" min="0" step="any" className={field} placeholder="On order" />
          <Btn kind="solid" type="submit" disabled={!canPropose}>Record inputs</Btn>
        </form>
      </section>
      </div>
    </div>
  );
}
