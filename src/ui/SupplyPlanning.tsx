// Analytics → Supply planning (#713, IBP part 2): the consensus demand plan turned into what must arrive at and leave
// each site, unconstrained and within supplier, dock and carrier capacity; the gaps with their ranges and costed
// options for a person to choose; and the commitments asked of each supplier, with their replies recorded by the team.
import { Fragment, useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { planFor, projectDemand, PERIOD_LABEL, type Grain } from '@/kernel/demand';
import {
  commitLinkState, commitmentErrors, filterSupplyGaps, openAfterChoice, portalAsks, practiceSources, projectSupplyPlan, sourceErrors, sourceKey, supplyPlan, ASSUME_TEXT, TEAM_VIA,
  type CapacityInputs, type Commit, type CommitReply, type FlowLine, type Gap, type GapOption, type SupplyCommitLinkRow, type SupplyGapQueue, type SupplySource,
} from '@/kernel/supplyplan';
import { projectDocks } from '@/kernel/docks';
import { projectAllocations } from '@/kernel/allocation';
import { projectInventory } from '@/kernel/inventory';
import { adoptedTargetStock, projectStockPolicy } from '@/kernel/stockpolicy';
import { activeDisruptions } from '@/kernel/suppliers';
import { costsFor, projectTransferSetup } from '@/kernel/transfercost';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { LOC } from '@/kernel/ref';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { Def } from './Explore';
import { SupplyGapSurface } from './SupplyGapSurface';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-1.5 text-[16px] sm:text-[12.5px]';
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const siteName = (id: string) => LOC[id]?.name ?? id;
const Def2 = ({ id }: { id: string }) => <Def name={OTHER_DEFINITIONS[id].name} text={OTHER_DEFINITIONS[id].definition} />;
const KIND_LABEL: Record<GapOption['kind'], string> = { spot: 'Spot capacity', site: 'Another site', prebuild: 'Build ahead', later: 'A later date' };
type Rec = { event: Record<string, unknown> & { type: string }; key: string };

/** The consensus demand plan and the supply plan built from it, as this screen shows them; the plan in money (#716) reads the same. */
export function useSupplyPlan(grain: Grain) {
  const k = useKernel();
  const now = k.now;
  const demand = useMemo(() => projectDemand(k.events), [k.events]);
  const plan = useMemo(() => planFor(demand, grain), [demand, grain]);
  const st = useMemo(() => projectSupplyPlan(k.events), [k.events]);
  const cap: CapacityInputs = useMemo(() => {
    const docks = [...projectDocks(k.events, k.shipments, now, k.archived).setup.values()];
    const { allocations } = projectAllocations(k.events);
    const inv = projectInventory(k.events, k.shipments.values(), now);
    const siteUnits = new Map<string, number>();
    for (const s of inv.sites) if (s.units != null) siteUnits.set(s.site, s.units);
    const stock = new Map<string, number>();
    for (const p of inv.positions) stock.set(`${p.site}|${p.sku}`, Math.max(0, p.onHand));
    return { docks, allocations, siteUnits, stock, disruptions: activeDisruptions(k.supply, now) };
  }, [k.events, k.shipments, k.archived, k.supply, now]);
  const costs = useMemo(() => projectTransferSetup(k.events).costs, [k.events]);
  const stockPolicy = useMemo(() => projectStockPolicy(k.events), [k.events]);
  const sp = useMemo(() => (plan ? supplyPlan(plan, st, cap, { now, costs: (sku) => costsFor(costs, undefined, sku).a, targetStock: adoptedTargetStock(stockPolicy) }) : null), [plan, st, cap, now, costs, stockPolicy]);
  return { plan, st, cap, sp };
}

export function SupplyPlanning() {
  const k = useKernel();
  const [grain, setGrain] = useState<Grain>('month');
  const { plan, st, cap, sp } = useSupplyPlan(grain);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const canWrite = k.canWrite && k.can('SUPPLY_SOURCE_SET');
  const sandbox = k.workspace === 'sandbox';
  const simulated = sandbox || st.simulated || !!plan?.simulated;
  const record = async (evs: Rec[]) => {
    for (const x of evs) await k.record(x.event, 'supply', x.key);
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
      const r = practiceSources({ canSimulate: k.canSimulate, plan });
      if (!r.ok) return r.reason;
      const t = Date.now();
      await record(r.sources.map((s) => ({ event: { type: 'SUPPLY_SOURCE_SET', supplySource: s, simulated: true }, key: `src:${sourceKey(s)}:${t}` })));
      return `Added ${r.sources.length} practice supply sources (simulated). One supplier cannot keep up with the seasonal peak, so the plan shows gaps.`;
    });
  const P = (p: string) => PERIOD_LABEL(p, grain);

  return (
    <div className="scroll-y h-full text-body" aria-label="Supply planning">
      <PageHead
        title={<>Supply planning <Def2 id="supplyConstrained" /> <Def2 id="supplyGap" /></>}
        sub={
          <>
            <Intro className="" more="The plan is worked out first without limits, then within what suppliers, docks and carrier space allow. Each gap shows its size with the range from the demand range, its cause, and options to close it with an estimated cost. Suppliers confirm or propose changes to what is asked of them.">
              What must arrive at and leave each site to meet the demand plan, and where suppliers, docks or carrier space fall short. A person chooses how to close each gap.
            </Intro>
            {plan && (
              <div data-testid="supply-basis">
                From the {plan.status} consensus demand plan for {plan.cycle}, {sp?.periods.length ?? 0} {grain}s
              </div>
            )}
            {(simulated || sandbox) && (
              <div className="text-small text-amber">
                {simulated && <span data-testid="supply-simulated">Simulated</span>}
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
        <p className="mt-2" role="status" data-testid="supply-msg">
          {msg}
        </p>
      )}

      {!plan ? (
        <Empty title="No demand plan yet">
          Supply planning starts from the consensus demand plan. Open Analytics → Demand planning, {k.canSimulate ? 'add practice sales history, ' : 'import sales history, '}and run the statistical forecast.
        </Empty>
      ) : (
        <>
          <Sources st={[...st.sources.values()]} noSource={sp?.noSource ?? []} canWrite={canWrite} busy={busy} act={act} record={record} canSimulate={k.canSimulate} addPractice={addPractice} />
          {sp && (
            <>
              <section className="mt-3" aria-label="What limits each site">
                <h2 className="text-section font-semibold">What limits each site</h2>
                <table className="tnum mt-1 w-full text-left">
                  <tbody>
                    {sp.limits.map((l) => (
                      <tr key={l.site} className="border-b border-line2">
                        <td className="px-2 py-0.5 font-medium">{siteName(l.site)}</td>
                        <td className="px-2 py-0.5">{l.docks}</td>
                        <td className="px-2 py-0.5">{l.transport}</td>
                        <td className="px-2 py-0.5 text-muted">{l.storage}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {cap.disruptions.length > 0 && <p className="mt-1 text-muted">{cap.disruptions.length} disruption{cap.disruptions.length === 1 ? '' : 's'} on the supplier map running or to come: a supplier named in one, or in its country, loses those days to 14 days after it ends.</p>}
              </section>
              <PlanGrid lines={sp.lines} periods={sp.periods} sites={sp.sites} P={P} />
              <SupplyGapSurface sp={sp} P={P} simulated={simulated} />
              <Gaps gaps={sp.gaps} cycle={sp.cycle} grain={grain} canWrite={canWrite} record={record} P={P} simulated={simulated} nameOf={k.nameOf} unmet={sp.unmet.reduce((a, u) => a + u.units, 0)} />
              <Commitments commits={sp.commitments} cycle={sp.cycle} grain={grain} canWrite={canWrite} record={record} P={P} simulated={simulated} nameOf={k.nameOf} />
              <section className="mt-4 max-w-[980px] text-muted" aria-label="Assumptions">
                <h2 className="text-section font-semibold text-ink">Assumptions behind capacity and costs</h2>
                <p className="mt-1">
                  {(Object.keys(ASSUME_TEXT) as (keyof typeof ASSUME_TEXT)[]).map((x) => `${ASSUME_TEXT[x]}: ${sp.assume[x].toLocaleString('en-IN')}`).join(' · ')}. Expedite cost and margin lost a unit
                  come from the stock cost assumptions (Inventory), their defaults where nothing is entered. Demand not met in its period is not carried as a backlog. All costs here are estimates,
                  never added to measured figures. Inventory targets, the monthly cycle and the plan in money build on this plan next.
                </p>
              </section>
            </>
          )}
        </>
      )}
      </div>
    </div>
  );
}

function Sources({ st, noSource, canWrite, busy, act, record, canSimulate, addPractice }: { st: (SupplySource & { simulated: boolean })[]; noSource: { sku: string; site: string }[]; canWrite: boolean; busy: boolean; act: (f: () => Promise<string>) => Promise<void>; record: (e: Rec[]) => Promise<void>; canSimulate: boolean; addPractice: () => void }) {
  const blank = { sku: noSource[0]?.sku ?? '', site: noSource[0]?.site ?? '', supplier: '', country: 'IN', leadTimeD: '14', leadSpreadD: '3', moq: '0', perWeek: '' };
  const [f, setF] = useState<typeof blank | null>(null);
  const [err, setErr] = useState('');
  const save = () => {
    if (!f) return;
    const s: SupplySource = { sku: f.sku.trim(), site: f.site.trim(), supplier: f.supplier.trim(), ...(f.country.trim() ? { country: f.country.trim().toUpperCase() } : {}), leadTimeD: Number(f.leadTimeD), leadSpreadD: Number(f.leadSpreadD), moq: Number(f.moq), perWeek: Number(f.perWeek) };
    const e = sourceErrors(s);
    if (e.length) return setErr(e.join(' '));
    setErr('');
    void act(async () => {
      await record([{ event: { type: 'SUPPLY_SOURCE_SET', supplySource: s }, key: `src:${sourceKey(s)}:${Date.now()}` }]);
      setF(null);
      return `Saved ${s.supplier} for ${s.sku} at ${siteName(s.site)}.`;
    });
  };
  return (
    <section className="mt-3 rounded-[4px] border border-line bg-panel p-3" aria-label="Supply sources">
      <h2 className="text-section font-semibold">Supply sources</h2>
      <p className="mt-1 text-muted" data-testid="supply-sources">
        {st.length} source{st.length === 1 ? '' : 's'} on record{st.some((s) => s.simulated) ? ' (simulated)' : ''}.
        {noSource.length > 0 && ` ${noSource.length} SKU and site pair${noSource.length === 1 ? ' has' : 's have'} no source, so no supplier limits ${noSource.length === 1 ? 'it' : 'them'}.`}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn kind="line" disabled={!canWrite || busy} onClick={() => setF(f ? null : blank)}>
          Add a source
        </Btn>
        {canSimulate && (
          <Btn kind="line" disabled={!canWrite || busy} onClick={addPractice}>
            Add practice supply sources
          </Btn>
        )}
      </div>
      {f && (
        <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-line2 pt-2" data-testid="supply-source-form">
          {(
            [
              ['sku', 'SKU'],
              ['site', 'Site'],
              ['supplier', 'Supplier'],
              ['country', 'Country'],
              ['leadTimeD', 'Lead time, days'],
              ['leadSpreadD', 'Spread, days'],
              ['moq', 'Minimum order, units'],
              ['perWeek', 'Capacity a week, units'],
            ] as [keyof typeof blank, string][]
          ).map(([x, label]) => (
            <label key={x} className="flex flex-col gap-0.5">
              <span className="text-muted">{label}</span>
              <input className={cx(field, 'w-[120px]')} value={f[x]} onChange={(e) => setF({ ...f, [x]: e.target.value })} aria-label={label} />
            </label>
          ))}
          <Btn kind="solid" onClick={save} disabled={busy}>
            Save the source
          </Btn>
          {err && <span className="w-full text-red">{err}</span>}
        </div>
      )}
      {st.length > 0 && (
        <div className="mt-2 max-h-[260px] overflow-auto">
          <table className="tnum w-full text-left" aria-label="Sources">
            <thead>
              <tr className="border-b border-line text-muted">
                {['SKU', 'Site', 'Supplier', 'Lead time', 'Minimum order', 'Capacity a week', ''].map((x) => (
                  <th key={x} className="px-2 py-0.5 font-medium">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {st.map((s) => (
                <tr key={sourceKey(s)} className="border-b border-line2">
                  <td className="px-2 py-0.5 font-medium">{s.sku}</td>
                  <td className="px-2 py-0.5">{siteName(s.site)}</td>
                  <td className="px-2 py-0.5">
                    {s.supplier}
                    {s.country ? ` (${s.country})` : ''}
                  </td>
                  <td className="px-2 py-0.5">
                    {s.leadTimeD} days ± {s.leadSpreadD}
                  </td>
                  <td className="px-2 py-0.5">{n0(s.moq)} units</td>
                  <td className="px-2 py-0.5">{n0(s.perWeek)} units</td>
                  <td className="px-2 py-0.5">
                    <Btn kind="ghost" disabled={!canWrite || busy} onClick={() => void act(async () => (await record([{ event: { type: 'SUPPLY_SOURCE_SET', supplySource: { sku: s.sku, site: s.site, supplier: s.supplier, ...(s.country ? { country: s.country } : {}), leadTimeD: s.leadTimeD, leadSpreadD: s.leadSpreadD, moq: s.moq, perWeek: s.perWeek }, removed: true }, key: `src:${sourceKey(s)}:${Date.now()}` }]), `Removed ${s.supplier} for ${s.sku}.`))}>
                      Remove
                    </Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PlanGrid({ lines, periods, sites, P }: { lines: FlowLine[]; periods: string[]; sites: string[]; P: (p: string) => string }) {
  const by = new Map(lines.map((l) => [`${l.site}|${l.family}|${l.period}`, l]));
  return (
    <section className="mt-4" aria-label="Supply plan by site">
      <h2 className="text-section font-semibold">Supply plan by site and lane family</h2>
      <p className="text-muted">Each cell: constrained of required, in units, with the required range and the capacity on record. Red where the constrained plan falls short.</p>
      <div className="mt-1 overflow-x-auto">
        <table className="tnum w-full text-left" aria-label="Supply plan">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="px-2 py-1 font-medium">Site</th>
              <th className="px-2 py-1 font-medium">Lanes</th>
              {periods.map((p) => (
                <th key={p} className="whitespace-nowrap px-2 py-1 font-medium">
                  {P(p)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sites.flatMap((site) =>
              (['inbound', 'outbound'] as const).map((fam) => (
                <tr key={`${site}|${fam}`} className="border-b border-line2 align-top">
                  <td className="px-2 py-1 font-medium">{fam === 'inbound' ? siteName(site) : ''}</td>
                  <td className="px-2 py-1 text-muted">{fam === 'inbound' ? 'Inbound from suppliers' : 'Outbound to customers'}</td>
                  {periods.map((p) => {
                    const l = by.get(`${site}|${fam}|${p}`)!;
                    const short = l.constrained < l.required - 0.5;
                    return (
                      <td key={p} className="whitespace-nowrap px-2 py-1">
                        <span className={cx(short && 'font-medium text-red')}>
                          {n0(l.constrained)} of {n0(l.required)}
                        </span>
                        <span className="block text-[11px] text-muted">
                          {n0(l.requiredLo)}–{n0(l.requiredHi)}
                          {l.capacity != null ? ` · cap ${n0(l.capacity)}` : ''}
                          {fam === 'inbound' && l.insideLead ? ' · on order' : ''}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-[11px] text-muted">“On order”: inside the shortest lead time, so the plan assumes what is already ordered covers it.</p>
    </section>
  );
}

function Gaps({ gaps, cycle, grain, canWrite, record, P, simulated, nameOf, unmet }: { gaps: Gap[]; cycle: string; grain: Grain; canWrite: boolean; record: (e: Rec[]) => Promise<void>; P: (p: string) => string; simulated: boolean; nameOf: (id?: string) => string; unmet: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const [queue, setQueue] = useState<SupplyGapQueue>('all');
  const shown = filterSupplyGaps(gaps, queue);
  const real = gaps.filter((g) => g.size > 0);
  const lo = real.reduce((a, g) => a + g.lo, 0);
  const hi = gaps.reduce((a, g) => a + g.hi, 0);
  const chosen = gaps.filter((g) => g.chosen);
  const estCost = chosen.reduce((a, g) => a + g.chosen!.costInr, 0);
  const left = real.reduce((a, g) => a + openAfterChoice(g), 0);
  const label = (s: string) => s.replace(/\d{4}-\d{2}(-\d{2})?/g, (m) => P(m));
  const choose = (g: Gap, o: GapOption | null) =>
    record([{ event: { type: 'SUPPLY_OPTION_CHOSEN', cycle, grain, gapId: g.id, kind: o?.kind ?? null, covers: o?.covers ?? 0, costInr: o?.costInr ?? 0, note: o ? label(o.label) : 'withdrawn', ...(simulated ? { simulated: true } : {}) }, key: `opt:${cycle}:${grain}:${g.id}:${Date.now()}` }]);
  return (
    <section className="mt-4" aria-label="Gaps">
      <h2 className="text-section font-semibold">
        Gaps <Def2 id="supplyGap" />
      </h2>
      <p className="mt-1" data-testid="supply-gaps-summary">
        {real.length
          ? `${real.length} gap${real.length === 1 ? '' : 's'}: ${n0(real.reduce((a, g) => a + g.size, 0))} units short at the middle of the demand range (${n0(lo)}–${n0(hi)}); demand not met ${n0(unmet)} units. ${chosen.length} with an option chosen; ${n0(left)} units still open. Estimated cost of the options chosen: ${inr(estCost)} (estimate).`
          : gaps.length
            ? `No gap at the middle of the demand range; ${gaps.length} only at its high end.`
            : 'No gaps: the plan fits within the capacity on record.'}
      </p>
      {gaps.length > 0 && (
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {(
            [
              ['attention', 'Needs attention', 'Queue: supply gaps needing a look'],
              ['unchosen', 'No option chosen', 'Queue: supply gaps with no option chosen'],
              ['chosen', 'Option chosen', 'Queue: supply gaps with an option chosen'],
              ['high', 'Only at the high end', 'Queue: supply gaps only at the high end of the range'],
              ['all', 'All gaps', 'Queue: every supply gap'],
            ] as [SupplyGapQueue, string, string][]
          ).map(([q, label, aria]) => (
            <button key={q} aria-label={aria} aria-pressed={queue === q} onClick={() => setQueue(q)} className={cx('min-h-[44px] rounded-[4px] border px-2.5 py-1 text-[12px] sm:min-h-0', queue === q ? 'border-ink bg-ink text-bg' : 'border-line bg-raise text-muted hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto self-center text-[12px] text-muted">
            {Math.min(shown.length, 80)} of {gaps.length} shown
          </span>
        </div>
      )}
      {gaps.length > 0 && !shown.length && <p className="mt-1 text-muted">No gaps in this queue.</p>}
      {shown.length > 0 && (
        <div className="mt-1 overflow-x-auto">
          <table className="tnum w-full text-left" aria-label="Gaps by period">
            <thead>
              <tr className="border-b border-line text-muted">
                {['Period', 'Site', 'Constraint', 'What', 'Short, units (range)', 'Why', 'Chosen', ''].map((x) => (
                  <th key={x} className="px-2 py-1 font-medium">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 80).map((g) => (
                <Fragment key={g.id}>
                  <tr className={cx('border-b border-line2 align-top', open === g.id && 'bg-hover')}>
                    <td className="whitespace-nowrap px-2 py-1">{P(g.period)}</td>
                    <td className="px-2 py-1">{siteName(g.site)}</td>
                    <td className="px-2 py-1">{g.constraint}</td>
                    <td className="px-2 py-1">{g.sku ? `${g.sku}${g.suppliers?.length ? ` from ${g.suppliers.join(', ')}` : ''}` : 'all SKUs'}</td>
                    <td className="px-2 py-1 font-medium">
                      {n0(g.size)} <span className="text-[11px] font-normal text-muted">({n0(g.lo)}–{n0(g.hi)})</span>
                    </td>
                    <td className="max-w-[360px] px-2 py-1 text-muted">{g.cause}</td>
                    <td className="px-2 py-1">{g.chosen ? <span className="text-green">{KIND_LABEL[g.chosen.kind]}</span> : <span className="text-muted">—</span>}</td>
                    <td className="px-2 py-1">
                      <Btn kind="ghost" onClick={() => setOpen(open === g.id ? null : g.id)}>
                        {open === g.id ? 'Close' : 'Options'}
                      </Btn>
                    </td>
                  </tr>
                  {open === g.id && (
                    <tr>
                      <td colSpan={8} className="border-b border-line p-2" data-testid="supply-options">
                        <table className="tnum w-full text-left" aria-label="Options to close the gap">
                          <thead>
                            <tr className="border-b border-line text-muted">
                              {['Option', 'What', 'Covers, units', 'Estimated cost (range)', 'Assumption', ''].map((x) => (
                                <th key={x} className="px-2 py-0.5 font-medium">
                                  {x}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {g.options.map((o) => {
                              const isChosen = g.chosen?.kind === o.kind;
                              return (
                                <tr key={o.kind} className={cx('border-b border-line2', !o.feasible && 'text-muted')}>
                                  <td className="px-2 py-0.5 font-medium">{KIND_LABEL[o.kind]}</td>
                                  <td className="px-2 py-0.5">{label(o.label)}</td>
                                  <td className="px-2 py-0.5">{n0(o.covers)}</td>
                                  <td className="px-2 py-0.5">{o.feasible ? `${inr(o.costInr)} (${inr(o.costLo)}–${inr(o.costHi)}) est.` : '—'}</td>
                                  <td className="max-w-[320px] px-2 py-0.5 text-muted">{o.assumption}</td>
                                  <td className="px-2 py-0.5">
                                    {isChosen ? (
                                      <span className="flex items-center gap-1">
                                        <span className="text-green">Chosen by {nameOf(g.chosen!.by)}</span>
                                        <Btn kind="ghost" disabled={!canWrite} onClick={() => void choose(g, null)}>
                                          Withdraw
                                        </Btn>
                                      </span>
                                    ) : (
                                      <Btn kind="line" disabled={!canWrite || !o.feasible} onClick={() => void choose(g, o)} title={o.feasible ? 'Records the choice for the team to carry out; it orders and spends nothing by itself' : 'Nothing spare to do this with'}>
                                        Choose
                                      </Btn>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                        <p className="mt-1 text-[11px] text-muted">Choosing records the decision for the team to carry out. It books, orders and spends nothing by itself; an order or a spot booking is approved where it is made.</p>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {shown.length > 80 && <p className="mt-1 text-muted">Showing the first 80 of {shown.length} gaps in this queue.</p>}
        </div>
      )}
    </section>
  );
}

function Commitments({ commits, cycle, grain, canWrite, record, P, simulated, nameOf }: { commits: Commit[]; cycle: string; grain: Grain; canWrite: boolean; record: (e: Rec[]) => Promise<void>; P: (p: string) => string; simulated: boolean; nameOf: (id?: string) => string }) {
  const suppliers = [...new Set(commits.map((c) => c.supplier))];
  const [who, setWho] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const shown = commits.filter((c) => !who || c.supplier === who);
  const replied = commits.filter((c) => c.reply).length;
  const proposed = commits.filter((c) => c.reply?.reply === 'proposed').length;
  return (
    <section className="mt-4" aria-label="Supplier commitments">
      <h2 className="text-section font-semibold">Supplier commitments</h2>
      <p className="mt-1 max-w-[980px] text-muted" data-testid="supply-commit-summary">
        What the constrained plan asks of each supplier, by SKU, site and period: {commits.length} commitment{commits.length === 1 ? '' : 's'}, {replied} with a reply, {proposed} with a change proposed. A
        supplier confirms or proposes another quantity; the team records the reply on the supplier’s behalf, with how it came, or, with a team database, sends the supplier a link to reply itself. A proposal limits that supplier in that period, so the plan and
        its gaps move with it.
      </p>
      {commits.length > 0 && (
        <>
          <label className="mt-1 inline-flex items-center gap-1">
            Supplier
            <select className={field} value={who} onChange={(e) => setWho(e.target.value)} aria-label="Supplier">
              <option value="">All</option>
              {suppliers.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {who && <PortalLink key={`${who}|${cycle}|${grain}`} commits={commits} supplier={who} cycle={cycle} grain={grain} simulated={simulated} />}
          <div className="mt-1 max-h-[420px] overflow-auto">
            <table className="tnum w-full text-left" aria-label="Commitments">
              <thead>
                <tr className="border-b border-line text-muted">
                  {['Supplier', 'SKU', 'Site', 'Period', 'Asked, units', 'Reply', ''].map((x) => (
                    <th key={x} className="px-2 py-0.5 font-medium">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 200).map((c) => (
                  <Fragment key={c.key}>
                    <tr className="border-b border-line2">
                      <td className="px-2 py-0.5">{c.supplier}</td>
                      <td className="px-2 py-0.5 font-medium">{c.sku}</td>
                      <td className="px-2 py-0.5">{siteName(c.site)}</td>
                      <td className="whitespace-nowrap px-2 py-0.5">{P(c.period)}</td>
                      <td className="px-2 py-0.5">{n0(c.asked)}</td>
                      <td className="px-2 py-0.5">
                        {!c.reply ? (
                          <span className="text-muted">Awaiting a reply</span>
                        ) : (
                          <span className={cx(c.reply.reply === 'confirmed' && !c.askAgain ? 'text-green' : 'text-amber')}>
                            {c.reply.reply === 'confirmed' ? `Confirmed ${n0(c.reply.qty)}` : `Proposed ${n0(c.reply.qty)}: ${c.reply.note}`}
                            <span className="text-muted">
                              {' '}
                              ({c.reply.via === 'portal' ? `from ${c.supplier} through the supplier link` : `${c.reply.via}, recorded by ${nameOf(c.reply.by)}`})
                            </span>
                            {c.askAgain && <span className="block">The plan now asks {n0(c.asked)}: ask again.</span>}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-0.5">
                        <Btn kind="ghost" disabled={!canWrite} onClick={() => setOpen(open === c.key ? null : c.key)}>
                          {open === c.key ? 'Close' : 'Record reply'}
                        </Btn>
                      </td>
                    </tr>
                    {open === c.key && (
                      <tr>
                        <td colSpan={7} className="border-b border-line p-2">
                          <ReplyForm c={c} cycle={cycle} grain={grain} record={record} simulated={simulated} done={() => setOpen(null)} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

const day = (t?: number) => (t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '–');

/** A link for one supplier to confirm or propose the quantities asked of it itself (#760). Standalone with a team
 *  database only; the supplier sees its asks by SKU, site and period, and no customer, demand or cost. */
function PortalLink({ commits, supplier, cycle, grain, simulated }: { commits: Commit[]; supplier: string; cycle: string; grain: Grain; simulated: boolean }) {
  const k = useKernel();
  const live = k.workspace === 'live';
  const api = live && !simulated ? k.supplyCommitLinks : undefined;
  const [links, setLinks] = useState<SupplyCommitLinkRow[]>([]);
  const [made, setMade] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    api?.list().then((x) => alive && setLinks(x), () => undefined);
    return () => {
      alive = false;
    };
  }, [api, tick]);
  if (!live) return <p className="mt-1 text-muted">Supplier links are made in the live workspace, with a team database.</p>;
  if (!k.supplyCommitLinks) return <p className="mt-1 text-muted">A link for the supplier to reply itself needs the team database (standalone, signed in). Record its replies below.</p>;
  if (simulated) return <p className="mt-1 text-muted">This plan uses simulated figures, so no supplier link is made for it.</p>;
  const link = links.filter((l) => l.supplier === supplier && l.cycle === cycle && l.grain === grain).sort((a, b) => b.createdAt - a.createdAt)[0];
  const state = link ? commitLinkState(link, k.now) : undefined;
  const asks = portalAsks(commits, supplier);
  const make = async () => {
    if (!api) return;
    try {
      const url = api.url(await api.create({ supplier, cycle, grain, asks }));
      setMade(url);
      setTick((t) => t + 1);
      navigator.clipboard?.writeText(url).then(
        () => setMsg({ ok: true, t: `Link for ${supplier} copied. Send it yourself; it is shown once.` }),
        () => setMsg({ ok: true, t: 'Copy the link below and send it yourself; it is shown once.' }),
      );
    } catch (x) {
      setMsg({ ok: false, t: (x as Error).message });
    }
  };
  const revoke = async () => {
    if (!api) return;
    try {
      await api.revoke({ supplier, cycle, grain });
      setMade('');
      setTick((t) => t + 1);
      setMsg({ ok: true, t: `The link for ${supplier} no longer opens.` });
    } catch (x) {
      setMsg({ ok: false, t: (x as Error).message });
    }
  };
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2" data-testid="supply-portal-link">
      <span className="text-muted">
        {state === 'answered' ? `Supplier link answered ${link!.answers} time${link!.answers === 1 ? '' : 's'}, open until ${day(link!.expiresAt)}` : state === 'open' ? `Supplier link open until ${day(link!.expiresAt)}, no answer yet` : state === 'expired' ? 'Supplier link closed' : state === 'revoked' ? 'Supplier link withdrawn' : `${supplier} can reply itself through a link: ${asks.length} quantit${asks.length === 1 ? 'y' : 'ies'} asked, no customer, demand or cost shown.`}
      </span>
      {k.canWrite && asks.length > 0 && (
        <Btn kind="line" onClick={() => void make()}>
          {link ? 'Make a new supplier link' : 'Make supplier link'}
        </Btn>
      )}
      {k.canWrite && (state === 'open' || state === 'answered') && (
        <Btn kind="line" onClick={() => void revoke()}>
          Withdraw link
        </Btn>
      )}
      {made && <input readOnly className={cx(field, 'w-full max-w-[640px] font-mono')} value={made} aria-label="Supplier link" onFocus={(e) => e.target.select()} />}
      {msg && (
        <span className={cx('w-full', msg.ok ? 'text-green' : 'text-red')} role="status">
          {msg.t}
        </span>
      )}
    </div>
  );
}

function ReplyForm({ c, cycle, grain, record, simulated, done }: { c: Commit; cycle: string; grain: Grain; record: (e: Rec[]) => Promise<void>; simulated: boolean; done: () => void }) {
  const [reply, setReply] = useState<CommitReply>('confirmed');
  const [qty, setQty] = useState(String(c.asked));
  const [via, setVia] = useState<string>(TEAM_VIA[0]);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const save = async () => {
    const q = qty.trim() === '' ? NaN : Number(qty);
    const e = commitmentErrors({ reply, qty: q, via, note });
    if (e.length) return setErr(e.join(' '));
    setErr('');
    await record([{ event: { type: 'SUPPLY_COMMITMENT_SET', cycle, grain, sku: c.sku, site: c.site, supplier: c.supplier, period: c.period, asked: c.asked, reply, qty: q, via, note: note.trim(), ...(simulated ? { simulated: true } : {}) }, key: `cm:${c.key}:${Date.now()}` }]);
    done();
  };
  return (
    <div className="flex flex-wrap items-end gap-2" data-testid="supply-reply">
      <span className="w-full text-muted">Recorded by you on behalf of {c.supplier}.</span>
      <label className="flex flex-col gap-0.5">
        <span className="text-muted">Reply</span>
        <select className={field} value={reply} onChange={(e) => setReply(e.target.value as CommitReply)} aria-label="Reply">
          <option value="confirmed">Confirmed</option>
          <option value="proposed">Proposed a change</option>
        </select>
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="text-muted">Quantity, units</span>
        <input className={cx(field, 'w-[110px]')} value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Quantity" />
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="text-muted">How it came</span>
        <select className={field} value={via} onChange={(e) => setVia(e.target.value)} aria-label="How it came">
          {TEAM_VIA.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <label className="flex grow flex-col gap-0.5">
        <span className="text-muted">Note</span>
        <input className={field} value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" placeholder={reply === 'proposed' ? 'What they proposed and why' : 'Optional'} />
      </label>
      <Btn kind="solid" onClick={() => void save()}>
        Save the reply
      </Btn>
      {err && <span className="w-full text-red">{err}</span>}
    </div>
  );
}
