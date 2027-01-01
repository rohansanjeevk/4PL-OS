import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { planFor, projectDemand } from '@/kernel/demand';
import { projectSupplyPlan, supplyPlan, type CapacityInputs } from '@/kernel/supplyplan';
import { projectDocks } from '@/kernel/docks';
import { projectAllocations } from '@/kernel/allocation';
import { projectInventory } from '@/kernel/inventory';
import { productMaster } from '@/kernel/product';
import { clientOfSku } from '@/kernel/planmoney';
import { activeDisruptions } from '@/kernel/suppliers';
import { costsFor, projectTransferSetup } from '@/kernel/transfercost';
import { IBP_METRICS, IBP_STAGES, consensusScenario, cycleProblem, decisionProblem, filterCycles, optionScenario, previousCycle, projectIbpCycles, scenarioProblem, stageProblem, type IbpCycle, type IbpCycleEvent, type IbpCycleQueue, type IbpMetric, type IbpScenario, type StageAssignment } from '@/kernel/ibpcycle';
import { Btn, PageHead, cx } from './bits';
import { saveFile } from './savefile';

const field = 'rounded border border-line bg-raise px-2 py-1 text-[12px]';
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const monthNow = () => new Date().toISOString().slice(0, 7);
const asTime = (s: string) => Date.parse(`${s}T12:00:00Z`);
const METRIC_UNIT: Record<IbpMetric, string> = { service: '%', stock: 'units', cost: 'INR incremental', capacity: '%', carbon: 'kg CO2e' };
const format = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
type Payload = { type: string } & Record<string, unknown>;

export function IbpCycleView() {
  const k = useKernel();
  const cycles = useMemo(() => projectIbpCycles(k.events), [k.events]);
  const [id, setId] = useState(''), [month, setMonth] = useState(monthNow()), [scope, setScope] = useState('team'), [approver, setApprover] = useState(k.me);
  const [owners, setOwners] = useState<string[]>(IBP_STAGES.map(() => k.me));
  const [dates, setDates] = useState<string[]>(IBP_STAGES.map(() => day(Date.now() + 7 * 864e5)));
  const [message, setMessage] = useState('');
  const [queue, setQueue] = useState<IbpCycleQueue>('all');
  const sorted = [...cycles.values()].sort((a, b) => b.month.localeCompare(a.month));
  const shown = filterCycles(sorted, queue);
  const c = cycles.get(id) ?? sorted[0];
  const write = async (e: IbpCycleEvent) => { try { await k.record(e as unknown as Payload, 'ibp-cycle', `${e.cycleId}:${e.type}:${uid()}`); setMessage('Recorded.'); } catch (err) { setMessage(err instanceof Error ? err.message : String(err)); } };
  const create = () => {
    const stages: StageAssignment[] = IBP_STAGES.map((stage, i) => ({ stage, owner: owners[i], dueAt: asTime(dates[i]) }));
    const event: Extract<IbpCycleEvent, { type: 'IBP_CYCLE_OPENED' }> = { type: 'IBP_CYCLE_OPENED', cycleId: uid(), month, scope: scope.trim(), approver: approver.trim(), stages, simulated: k.workspace === 'sandbox' };
    const problem = cycleProblem(event) || ([...cycles.values()].some((x) => x.month === month && x.scope === event.scope) ? 'A cycle already exists for this month and scope.' : null);
    if (problem) { setMessage(problem); return; } setId(event.cycleId); void write(event);
  };
  return <section className="scroll-y h-full text-body" aria-label="IBP monthly cycle">
      <PageHead
        title="IBP monthly cycle"
        sub={
          <>
            <div className="max-w-[90ch]">Bring demand, supply, assumptions and decisions together. Estimates have their own basis; recorded actuals stay separate. Nothing is sent or spent from here.</div>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice workspace: cycles and figures here are simulated.</div>}
          </>
        }
      />
      <div className="space-y-3 px-5 py-4">
    <details><summary>Open a cycle</summary><div className="flex flex-wrap gap-2"><label>Month <input className={field} type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label><label>Team or client ID <input className={field} value={scope} onChange={(e) => setScope(e.target.value)} /></label><label>Approver ID <input className={field} value={approver} onChange={(e) => setApprover(e.target.value)} /></label></div>
      <p>Use member IDs for owners and the approver. Only the named owner can complete a stage; only the named approver can sign.</p>
      {IBP_STAGES.map((stage, i) => <div key={stage} className="flex flex-wrap items-center gap-2"><span className="w-32">{stage}</span><input className={field} aria-label={`${stage} owner`} value={owners[i]} onChange={(e) => setOwners(owners.map((v, n) => n === i ? e.target.value : v))} /><input className={field} aria-label={`${stage} due date`} type="date" value={dates[i]} onChange={(e) => setDates(dates.map((v, n) => n === i ? e.target.value : v))} /></div>)}
      <Btn kind="solid" disabled={!k.can('IBP_CYCLE_OPENED')} onClick={create}>Open cycle</Btn>
    </details>
    {sorted.length > 0 && (
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="IBP cycle queue">
        {(
          [
            ['attention', 'Needs attention', 'Queue: cycles not signed yet'],
            ['awaiting', 'Awaiting sign-off', 'Queue: cycles with an unsigned decision'],
            ['undecided', 'No decision yet', 'Queue: cycles still to decide'],
            ['signed', 'Signed', 'Queue: cycles already signed'],
            ['all', 'All cycles', 'Queue: every monthly cycle'],
          ] as [IbpCycleQueue, string, string][]
        ).map(([val, label, aria]) => (
          <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {label}
          </button>
        ))}
        <span className="ml-2 text-[12px] text-muted" data-testid="ibp-cycle-queue-count">
          {shown.length} of {sorted.length} shown
        </span>
      </div>
    )}
    {sorted.length > 0 && shown.length === 0 ? (
      <p className="text-[12px] text-muted">No cycles in this queue.</p>
    ) : (
      <label>Cycle <select className={field} value={c?.id ?? ''} onChange={(e) => setId(e.target.value)}><option value="">Choose a cycle</option>{shown.map((v) => <option key={v.id} value={v.id}>{v.month} · {v.scope}{v.simulated ? ' (simulated)' : ''}</option>)}</select></label>
    )}
    {message && <p role="status">{message}</p>}
    {c && <Cycle key={c.id} c={c} all={cycles} write={write} />}
      </div>
  </section>;
}

function Cycle({ c, all, write }: { c: IbpCycle; all: Map<string, IbpCycle>; write: (e: IbpCycleEvent) => Promise<void> }) {
  const k = useKernel();
  const demand = useMemo(() => projectDemand(k.events), [k.events]);
  const plan = useMemo(() => planFor(demand, 'month', c.month), [demand, c.month]);
  const supplyState = useMemo(() => projectSupplyPlan(k.events), [k.events]);
  const capacity = useMemo((): CapacityInputs => {
    const docks = [...projectDocks(k.events, k.shipments, k.now, k.archived).setup.values()];
    const { allocations } = projectAllocations(k.events), inv = projectInventory(k.events, k.shipments.values(), k.now);
    const siteUnits = new Map<string, number>(); for (const s of inv.sites) if (s.units != null) siteUnits.set(s.site, s.units);
    const stock = new Map<string, number>(); for (const p of inv.positions) stock.set(`${p.site}|${p.sku}`, Math.max(0, p.onHand));
    return { docks, allocations, siteUnits, stock, disruptions: activeDisruptions(k.supply, k.now) };
  }, [k.events, k.shipments, k.archived, k.supply, k.now]);
  const costs = useMemo(() => projectTransferSetup(k.events).costs, [k.events]);
  const supply = useMemo(() => plan ? supplyPlan(plan, supplyState, capacity, { now: k.now, costs: (sku) => costsFor(costs, undefined, sku).a }) : null, [plan, supplyState, capacity, k.now, costs]);
  const lines = (plan?.lines ?? []).filter((l) => c.scope === 'team' || l.customer === c.scope);
  const [lineId, setLineId] = useState(''), [assumption, setAssumption] = useState(''), [assSource, setAssSource] = useState(''), [affects, setAffects] = useState('');
  const [title, setTitle] = useState(''), [kind, setKind] = useState<'twin' | 'supply option'>('twin'), [ref, setRef] = useState(''), [basis, setBasis] = useState('');
  const [metric, setMetric] = useState<IbpMetric>('service'), [mid, setMid] = useState(''), [lo, setLo] = useState(''), [hi, setHi] = useState('');
  const [volumeClient, setVolumeClient] = useState(''), [volumePercent, setVolumePercent] = useState(''), [volumeAssumption, setVolumeAssumption] = useState('');
  const master = useMemo(() => productMaster(k.events, k.canSimulate).items, [k.events, k.canSimulate]);
  const volumeClients = [...new Set((plan?.lines ?? []).map(l => clientOfSku(l.sku, master)).filter((x): x is string => !!x && (c.scope === 'team' || x === c.scope)))].sort();
  const [scenario, setScenario] = useState(''), [owner, setOwner] = useState(k.me), [action, setAction] = useState(''), [due, setDue] = useState(day(Date.now() + 14 * 864e5));
  const [actual, setActual] = useState(''), [actualUnit, setActualUnit] = useState(''), [actualSource, setActualSource] = useState(''), [actualMetric, setActualMetric] = useState<IbpMetric>('service');
  const [message, setMessage] = useState('');
  const prior = previousCycle(all.values(), c), locked = !!c.decision?.signedAt;
  const line = lines.find((l) => `${l.key}|${l.period}` === lineId) ?? lines[0];
  const gaps = (supply?.gaps ?? []).filter((g) => !line || (g.site === line.site && g.period === line.period && (!g.sku || g.sku === line.sku)));
  const addScenario = (s: IbpScenario) => { const p = scenarioProblem(s); if (p) { setMessage(p); return; } const exists = c.scenarios.some((x) => x.id === s.id); if (!exists && ((s.kind === 'consensus' && c.scenarios.some((x) => x.kind === 'consensus')) || (s.kind !== 'consensus' && c.scenarios.filter((x) => x.kind !== 'consensus').length >= 3))) { setMessage('Keep one consensus and up to three alternatives.'); return; } void write({ type: 'IBP_SCENARIO_SAVED', cycleId: c.id, scenario: s }); };
  const manual = () => {
    if ([mid, lo, hi].some((x) => !x.trim())) { setMessage('Enter a middle, low and high value.'); return; }
    addScenario({ id: uid(), title, kind, sourceRef: ref, assumptions: basis, figures: { [metric]: { mid: Number(mid), lo: Number(lo), hi: Number(hi), unit: METRIC_UNIT[metric], basis } } });
  };
  const updateFigure = () => {
    const current = c.scenarios.find((s) => s.id === scenario);
    if (!current || [mid, lo, hi].some((x) => !x.trim()) || !basis.trim()) { setMessage('Choose a scenario and enter the range and its basis.'); return; }
    addScenario({ ...current, figures: { ...current.figures, [metric]: { mid: Number(mid), lo: Number(lo), hi: Number(hi), unit: METRIC_UNIT[metric], basis } } });
  };
  const saveVolume = () => {
    const current = c.scenarios.find(s => s.id === scenario);
    if (!current || !volumeClients.includes(volumeClient) || !volumePercent.trim() || !volumeAssumption.trim()) { setMessage('Choose a scenario and client and enter a volume change and its assumption.'); return; }
    addScenario({ ...current, volume: { clientId: volumeClient, percent: Number(volumePercent), assumption: volumeAssumption } });
  };
  const saveDecision = () => { const d = asTime(due), problem = decisionProblem(c, scenario, owner, action, d); if (problem) { setMessage(problem); return; } void write({ type: 'IBP_DECISION_RECORDED', cycleId: c.id, scenarioId: scenario, owner, action, dueAt: d, note: '' }); };
  const radar = (k.radar?.incidents ?? []).filter((x) => c.scope === 'team' || x.clients.includes(c.scope));
  const risks = k.supplyRisk.risks.filter((x) => c.scope === 'team' || x.clients.includes(c.scope));
  const report = () => {
    const data = [`IBP monthly cycle ${c.month} · ${c.scope}${c.simulated ? ' · SIMULATED' : ''}`, '', 'Stages:', ...c.stages.map((s) => `${s.stage}: ${c.done[s.stage] ? 'complete' : 'open'}; owner ${s.owner}; due ${day(s.dueAt)}`), '', 'Assumptions:', ...c.assumptions.map((a) => `${a.text} · owner ${a.owner} · source ${a.sourceRef} · affects ${a.affects}`), '', 'Scenarios (estimates):', ...c.scenarios.flatMap((s) => [`${s.title} · ${s.kind} · ${s.sourceRef}`, `Assumptions: ${s.assumptions}`, ...(s.volume ? [`Estimated volume ${s.volume.clientId}: ${s.volume.percent}% · ${s.volume.assumption}`] : []), ...Object.entries(s.figures).map(([name, b]) => `${name}: ${b.mid} (${b.lo} to ${b.hi}) ${b.unit} · ${b.basis}`)]), '', 'Supply gaps for selected plan line:', ...gaps.map((g) => `${g.site} ${g.period}: ${g.cause}; ${g.size} (${g.lo} to ${g.hi}) units`), '', 'Decision:', c.decision ? `${c.decision.scenarioId}; action ${c.decision.action}; owner ${c.decision.owner}; due ${day(c.decision.dueAt)}; ${c.decision.signedBy ? `signed by ${c.decision.signedBy}` : 'awaits sign-off'}` : 'None recorded', '', 'Radar risks:', ...(k.radar ? radar.map((x) => `${x.title} · ${x.place}`) : ['Radar unavailable']), '', 'Supplier disruptions:', ...risks.map((x) => `${x.d.kind} · ${x.d.source} · ${x.lines.length} lines at risk`), '', 'Prior decision and recorded actuals:', prior?.decision ? `${prior.month}: ${prior.decision.scenarioId} · ${prior.decision.action}` : 'No earlier signed decision', ...(prior?.outcomes.map((o) => `${o.metric}: ${o.value} ${o.unit} · source ${o.sourceRef} · ${o.note}`) ?? [])].join('\n');
    saveFile(`ibp-${c.month}.txt`, data, 'text/plain;charset=utf-8');
  };
  return <div className="space-y-3 rounded border border-line p-3">
    <h2 className="text-section font-semibold">{c.month} · {c.scope} {c.simulated && <span className="text-amber">(simulated)</span>}</h2>
    <p>Approver: {k.nameOf(c.approver)} ({c.approver}). Status is projected from recorded events.</p>
    {message && <p role="status">{message}</p>}
    <ol>{c.stages.map((s) => <li key={s.stage} className="my-1">{s.stage} · owner {k.nameOf(s.owner)} ({s.owner}) · due {day(s.dueAt)} · {c.done[s.stage] ? `complete by ${k.nameOf(c.done[s.stage]?.by)}` : <Btn kind="line" disabled={!!stageProblem(c, s.stage, k.me) || !k.can('IBP_STAGE_COMPLETED')} title={stageProblem(c, s.stage, k.me) ?? ''} onClick={() => void write({ type: 'IBP_STAGE_COMPLETED', cycleId: c.id, stage: s.stage })}>Complete</Btn>}</li>)}</ol>
    <details><summary>Assumptions ({c.assumptions.length})</summary>{c.assumptions.map((a) => <p key={a.id}>{a.text} · {a.owner} · source {a.sourceRef} · affects {a.affects}</p>)}<div className="flex flex-wrap gap-1"><input className={field} placeholder="Assumption" value={assumption} onChange={(e) => setAssumption(e.target.value)} /><input className={field} placeholder="Source" value={assSource} onChange={(e) => setAssSource(e.target.value)} /><input className={field} placeholder="Plan figures affected" value={affects} onChange={(e) => setAffects(e.target.value)} /><Btn kind="line" disabled={locked || !assumption.trim() || !assSource.trim() || !affects.trim() || !k.can('IBP_ASSUMPTION_ADDED')} onClick={() => void write({ type: 'IBP_ASSUMPTION_ADDED', cycleId: c.id, assumption: { id: uid(), text: assumption, owner: k.me, sourceRef: assSource, affects } })}>Add assumption</Btn></div></details>
    <details open><summary>Scenarios ({c.scenarios.length} of 4)</summary>
      <p>Each scenario is an estimate with its own source and range. Blank figures are unavailable, not zero. Use the same scope and units when comparing.</p>
      {plan ? <><label>Demand plan line <select className={field} value={line ? `${line.key}|${line.period}` : ''} onChange={(e) => setLineId(e.target.value)}>{lines.map((l) => <option key={`${l.key}|${l.period}`} value={`${l.key}|${l.period}`}>{l.sku} · {l.customer} · {l.site} · {l.period}</option>)}</select></label> {line && <Btn kind="line" disabled={locked || !k.can('IBP_SCENARIO_SAVED')} onClick={() => addScenario(consensusScenario(plan, line))}>Save consensus line</Btn>}</> : <p>No monthly demand plan for {c.month}. Create one in Demand planning; figures are not invented.</p>}
      {gaps.flatMap((g) => g.options.filter((o) => o.feasible).map((o) => <Btn key={`${g.id}:${o.kind}`} kind="line" disabled={locked || !k.can('IBP_SCENARIO_SAVED')} onClick={() => addScenario(optionScenario(g, o))}>Add {o.label} · {g.site} {g.period}</Btn>))}
      <p>For a twin or other supply scenario, copy the range and assumption from its source. Open Twin or Supply planning to make the run; it is not executed here.</p>
      <div className="flex flex-wrap gap-1"><input className={field} placeholder="Scenario name" value={title} onChange={(e) => setTitle(e.target.value)} /><select className={field} aria-label="Scenario source type" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="twin">Twin</option><option value="supply option">Supply option</option></select><input className={field} placeholder="Source reference" value={ref} onChange={(e) => setRef(e.target.value)} /><input className={field} placeholder="Assumption and scope" value={basis} onChange={(e) => setBasis(e.target.value)} /><select className={field} aria-label="Scenario figure" value={metric} onChange={(e) => setMetric(e.target.value as IbpMetric)}>{IBP_METRICS.map((x) => <option key={x}>{x}</option>)}</select>{([['Low', lo, setLo], ['Middle', mid, setMid], ['High', hi, setHi]] as const).map(([label, value, set]) => <input key={label} className={`${field} w-24`} aria-label={`Scenario ${label.toLowerCase()}`} type="number" placeholder={label} value={value} onChange={(e) => set(e.target.value)} />)}<span>{METRIC_UNIT[metric]}</span><Btn kind="line" disabled={locked || !k.can('IBP_SCENARIO_SAVED')} onClick={manual}>Save scenario</Btn></div>
      <p>Add further figures to a saved scenario using the same range and basis fields above: <select className={field} aria-label="Scenario to update" value={scenario} onChange={(e) => setScenario(e.target.value)}><option value="">Choose</option>{c.scenarios.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select> <Btn kind="line" disabled={locked || !k.can('IBP_SCENARIO_SAVED')} onClick={updateFigure}>Update figure</Btn></p>
      <div className="flex flex-wrap gap-1 items-center"><label>Client <select className={field} aria-label="Volume scenario client" value={volumeClient} onChange={e => setVolumeClient(e.target.value)}><option value="">Choose</option>{volumeClients.map(client => <option key={client} value={client}>{client}</option>)}</select></label><label>Volume change (%) <input className={`${field} w-24`} type="number" min={-50} max={100} aria-label="Cycle volume change percent" value={volumePercent} onChange={e => setVolumePercent(e.target.value)} /></label><input className={field} placeholder="Volume assumption" value={volumeAssumption} onChange={e => setVolumeAssumption(e.target.value)} /><Btn kind="line" disabled={locked || !k.can('IBP_SCENARIO_SAVED')} onClick={saveVolume}>Save volume assumption</Btn></div><p>Choose a saved scenario above, then record a client volume assumption. Select it in Plan in money to compare the estimated scenario with the base; shared inbound and unmet volume follow the site demand mix.</p>
      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">{c.scenarios.map((s) => <article key={s.id} className="rounded border border-line p-2"><strong>{s.title}</strong><p>{s.kind} · source {s.sourceRef}</p><p>{s.assumptions}</p>{s.volume && <p>Estimated volume for {s.volume.clientId}: {s.volume.percent}% · {s.volume.assumption}</p>}{IBP_METRICS.map((m) => { const b = s.figures[m]; return <p key={m}>{m}: {b ? `${format(b.mid)} (${format(b.lo)} to ${format(b.hi)}) ${b.unit}; ${b.basis}` : 'not available'}</p>; })}</article>)}</div>
    </details>
    <details><summary>Decision and sign-off</summary><label>Scenario <select aria-label="Decision scenario" className={field} value={scenario} onChange={(e) => setScenario(e.target.value)}><option value="">Choose</option>{c.scenarios.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select></label> <input className={field} placeholder="Action" value={action} onChange={(e) => setAction(e.target.value)} /> <input className={field} placeholder="Action owner ID" value={owner} onChange={(e) => setOwner(e.target.value)} /> <input className={field} aria-label="Action due date" type="date" value={due} onChange={(e) => setDue(e.target.value)} /> <Btn kind="line" disabled={locked || !k.can('IBP_DECISION_RECORDED')} onClick={saveDecision}>Record decision</Btn>
      {c.decision && <p>{c.scenarios.find((s) => s.id === c.decision?.scenarioId)?.title} · {c.decision.action} · {c.decision.owner} by {day(c.decision.dueAt)} · {c.decision.signedBy ? `signed by ${k.nameOf(c.decision.signedBy)}` : 'awaiting sign-off'} {!c.decision.signedBy && <Btn kind="line" disabled={k.me !== c.approver || !k.can('IBP_SIGNED_OFF')} onClick={() => void write({ type: 'IBP_SIGNED_OFF', cycleId: c.id })}>Sign off</Btn>}</p>}
    </details>
    <details><summary>Last cycle and actuals</summary>{prior?.decision ? <><p>{prior.month}: chose {prior.scenarios.find((s) => s.id === prior.decision?.scenarioId)?.title}; {prior.decision.action} · signed by {k.nameOf(prior.decision.signedBy)}.</p>{prior.outcomes.map((o, i) => { const b = prior.scenarios.find((s) => s.id === prior.decision?.scenarioId)?.figures[o.metric]; return <p key={i}>Actual {o.metric}: {format(o.value)} {o.unit} · source {o.sourceRef}. Earlier estimate: {b ? `${format(b.mid)} (${format(b.lo)} to ${format(b.hi)}) ${b.unit}, ${b.basis}` : 'not recorded'}. {b && b.unit !== o.unit ? 'Units differ; do not compare.' : ''}</p>; })}<p>Record an actual from its source. It remains separate from the earlier scenario estimate.</p><select className={field} aria-label="Actual metric" value={actualMetric} onChange={(e) => { const x = e.target.value as IbpMetric; setActualMetric(x); setActualUnit(METRIC_UNIT[x]); }}>{IBP_METRICS.map((x) => <option key={x}>{x}</option>)}</select> <input className={field} type="number" placeholder="Actual" value={actual} onChange={(e) => setActual(e.target.value)} /> <input className={field} placeholder="Unit" value={actualUnit} onChange={(e) => setActualUnit(e.target.value)} /> <input className={field} placeholder="Actual source" value={actualSource} onChange={(e) => setActualSource(e.target.value)} /> <Btn kind="line" disabled={!actual.trim() || !Number.isFinite(Number(actual)) || !actualUnit.trim() || !actualSource.trim() || !k.can('IBP_OUTCOME_RECORDED')} onClick={() => void write({ type: 'IBP_OUTCOME_RECORDED', cycleId: prior.id, metric: actualMetric, value: Number(actual), unit: actualUnit, sourceRef: actualSource, note: '' })}>Record actual</Btn></> : <p>No earlier signed decision for this scope.</p>}</details>
    <p>Current radar incidents: {k.radar ? radar.length : 'unavailable'} · supplier disruptions with affected lines: {risks.length}. Supply gap details and current risks appear in the executive pack.</p>
    <Btn kind="line" onClick={report}>Download executive pack</Btn>
  </div>;
}
