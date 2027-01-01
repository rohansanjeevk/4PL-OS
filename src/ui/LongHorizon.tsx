// Analytics → Long horizon (#718, IBP part 6): 24 to 36 months by quarter. Baseline volume per client and lane family,
// weighted new business from the client pipeline, renewals at risk, capacity needed against held with the gaps, and
// capacity investments; scenarios, including the site the network design opens. Each plan version and its sign-off is
// an event. Every plan figure is an estimate with its range; measured history stays beside it. Internal: costs here
// never reach a client.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS } from '@/kernel/ref';
import { buildRows, MEASURE, OTHER_DEFINITIONS } from '@/kernel/metrics';
import { targetFor } from '@/kernel/slabudget';
import { quarterOf } from '@/kernel/clientcontract';
import { clientLifeViews, projectClientLife, STAGE_LABEL } from '@/kernel/clientlife';
import { planFor, projectDemand } from '@/kernel/demand';
import { projectDocks } from '@/kernel/docks';
import { buildProblem, currentLayout, search } from '@/kernel/netdesign';
import {
  INVEST_KINDS, LONG_STAGES, RESOURCES, RESOURCE_LABEL, SCENARIOS, SCENARIO_LABEL, addMonths, assumptionsProblem, currentVersion, dealProblem,
  designCandidates, filterPlanQuarters, investmentProblem, longPlan, monthOf, practiceLongPlan, projectLongPlan, versionFrom, versionProblem,
  type Band, type InvestKind, type Investment, type LongAssumptions, type LongPlanEvent, type PlanQuarterQueue, type Resource, type Scenario,
} from '@/kernel/longplan';
import { Def } from './Explore';
import { Btn, cx, Intro, PageHead } from './bits';
import { saveFile } from './savefile';

const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const num = (v: number) => Math.round(v).toLocaleString('en-IN');
const band = (b: Band | null | undefined, unit = '') => (b ? `${num(b.mid)}${unit} (${num(b.lo)} to ${num(b.hi)})` : 'not judged');
const pctBand = (b: Band) => `${(b.mid * 100).toFixed(1)}% (${(b.lo * 100).toFixed(1)} to ${(b.hi * 100).toFixed(1)}%)`;
const inr = (v: number) => (Math.abs(v) >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : Math.abs(v) >= 1e5 ? `₹${(v / 1e5).toFixed(1)} lakh` : `₹${num(v)}`);
const inrBand = (b: Band) => (b.hi === 0 ? '—' : `${inr(b.mid)} (${inr(b.lo)} to ${inr(b.hi)})`);
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const STATUS_TONE: Record<string, string> = { short: 'text-red', 'at risk': 'text-amber', enough: 'text-ok', 'not judged': 'text-muted' };
type Payload = { type: string } & Record<string, unknown>;

export function LongHorizon() {
  const k = useKernel();
  const [months, setMonths] = useState<24 | 36>(36);
  const [scenario, setScenario] = useState<Scenario>('base');
  const [msg, setMsg] = useState('');
  const [design, setDesign] = useState<{ candidates: Investment[]; note: string } | null>(null);
  const [queue, setQueue] = useState<PlanQuarterQueue>('all');
  const st = useMemo(() => projectLongPlan(k.events), [k.events]);
  const life = useMemo(() => projectClientLife(k.events), [k.events]);
  const ships = useMemo(() => [...k.archived.values(), ...k.shipments.values()], [k.archived, k.shipments]);
  const q = quarterOf(k.now);
  // client health as Client lifecycle shows it: the same inputs to the same function
  const service = useMemo(() => {
    const m = new Map<string, { onTime: number | null; target: number }>();
    for (const c of CLIENTS) {
      const rows = buildRows({ from: q.from, to: q.to, client: c.id }, ships, k.exceptions, k.contractFor, k.orders, k.loads);
      m.set(c.id, { onTime: MEASURE.onTime.calc(rows).value, target: targetFor(c.id, k.targets).value });
    }
    return m;
  }, [ships, k.exceptions, k.contractFor, k.orders, k.loads, k.targets, q.from, q.to]);
  const views = useMemo(() => {
    const ids = [...new Set([...CLIENTS.map((c) => c.id), ...life.stage.keys()])];
    return clientLifeViews({ clientIds: ids, state: life, contracts: k.clientContracts, now: k.now, service });
  }, [life, k.clientContracts, k.now, service]);
  const clients = useMemo(() => views.map((v) => ({ clientId: v.clientId, name: v.name, stage: v.stageSource === 'not started' ? 'not started' : v.stage, health: v.health.score, renewalAt: k.clientContracts.get(v.clientId)?.terms.renewalAt })), [views, k.clientContracts]);
  const demandState = useMemo(() => projectDemand(k.events), [k.events]);
  const demand = useMemo(() => {
    const plan = planFor(demandState, 'month');
    return plan ? { lines: plan.lines, rows: [...demandState.rows.values()], cycle: plan.cycle, status: plan.status, simulated: plan.simulated || demandState.simulated } : undefined;
  }, [demandState]);
  const docks = useMemo(() => [...projectDocks(k.events, k.shipments, k.now, k.archived).setup.values()], [k.events, k.shipments, k.now, k.archived]);
  const plan = useMemo(() => longPlan({ now: k.now, months, ships, state: st, demand, clients, docks, scenario, designInvestments: design?.candidates }), [k.now, months, ships, st, demand, clients, docks, scenario, design]);
  const shownQuarters = filterPlanQuarters(plan.quarters, queue);
  const { signed, waiting } = currentVersion(st);
  const nameOf = (id: string) => clients.find((c) => c.clientId === id)?.name ?? id;
  const pipeline = clients.filter((c) => (LONG_STAGES as readonly string[]).includes(c.stage));
  const families = [...new Set(['Road domestic', ...plan.baseline.map((b) => b.laneFamily)])];
  const write = async (e: LongPlanEvent, key: string) => {
    try { await k.record(e as unknown as Payload, 'longplan', key); setMsg('Recorded.'); } catch (err) { setMsg(err instanceof Error ? err.message : String(err)); }
  };
  const sim = k.workspace === 'sandbox' ? { simulated: true } : {};

  const addPractice = async () => {
    const last = plan.history.slice(-4, -1).reduce((t, h) => t + h.shipments, 0) / 3 || plan.history.at(-1)!.shipments;
    const r = practiceLongPlan({ canSimulate: k.canSimulate, now: k.now, pipeline: pipeline.map((c) => c.clientId), level: last });
    if (!r.ok) { setMsg(r.reason); return; }
    try {
      for (const e of r.events) await k.record(e as unknown as Payload, 'longplan', `practice:${e.type}:${JSON.stringify(e).length}:${uid()}`);
    } catch (err) { setMsg(err instanceof Error ? err.message : String(err)); return; }
    setMsg(`Practice figures added (simulated): ${pipeline.length ? `volume for ${Math.min(3, pipeline.length)} pipeline client${pipeline.length === 1 ? '' : 's'}, ` : 'no pipeline clients yet (add one in Client lifecycle), '}site and fleet capacity, and two investments.`);
  };
  const readDesign = () => {
    const built = buildProblem(ships, k.now);
    if (!built.problem.flows.length) { setDesign({ candidates: [], note: 'No flows to design from yet: the network design needs shipments.' }); return; }
    const res = search(built.problem, 1);
    const c = designCandidates(built.problem, res.best[0], currentLayout(built.problem), plan.startMonth);
    setDesign({ candidates: c, note: c.length ? `The best layout opens ${c.length} site${c.length === 1 ? '' : 's'} not open today.` : 'The best layout opens no site that is not open today.' });
    setScenario('network design');
  };
  const exportPlan = () => {
    const lines = [
      `Long-horizon plan, ${plan.months.length} months from ${plan.startMonth}${plan.simulated ? ' · SIMULATED' : ''} · internal`,
      `Scenario: ${SCENARIO_LABEL[plan.scenario]}`, '', 'Assumptions:', ...plan.assumptions, '',
      'Measured shipments a month (history, not added to the plan):', ...plan.history.map((h) => `${h.month}: ${h.shipments}`), '',
      'Quarter, estimated shipments a month: net; baseline; new business weighted; lost; gaps (busiest month); investment cost',
      ...plan.quarters.map((x) => `${x.quarter}: ${band(x.net)}; ${band(x.baseline)}; ${band(x.added)}; ${band(x.lost)}; ${RESOURCES.map((r) => `${r} ${x.status[r]} ${band(x.gaps[r])}`).join(', ')}; ${inrBand(x.investInr)}`),
    ];
    saveFile(`long-horizon-${plan.startMonth}.txt`, lines.join('\n'), 'text/plain;charset=utf-8');
  };

  return (
    <section className="scroll-y h-full text-body" aria-label="Long horizon">
      <PageHead
        eyebrow="Internal: never shown to a client"
        title="Long horizon: 24 to 36 months"
        sub={
          <>
            <Intro className="" more="Volume is by client and lane family, with new business from the pipeline and renewals at risk. Capacity needed is set against what is held.">
              Volume, the capacity it needs, and the investments that close the gaps. Every plan figure is an estimate with its range; measured history is shown beside it, never added to it.
            </Intro>
            {plan.simulated && <div className="text-small text-amber">Some inputs are simulated (practice workspace): the plan is simulated, not a forecast of real business.</div>}
          </>
        }
      />
      <div className="space-y-4 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <label>Horizon <select className={field} aria-label="Horizon" value={months} onChange={(e) => setMonths(Number(e.target.value) as 24 | 36)}><option value={24}>24 months</option><option value={36}>36 months</option></select></label>
        <label>Scenario <select className={field} aria-label="Scenario" value={scenario} onChange={(e) => setScenario(e.target.value as Scenario)}>{SCENARIOS.map((s) => <option key={s} value={s}>{SCENARIO_LABEL[s]}</option>)}</select></label>
        <Btn kind="line" onClick={readDesign}>Read network design</Btn>
        {k.canSimulate && <Btn kind="line" disabled={!k.can('LONG_DEAL_SET')} onClick={() => void addPractice()}>Add practice long-horizon figures</Btn>}
        <Btn kind="line" onClick={exportPlan}>Download the plan</Btn>
      </div>
      {msg && <p role="status">{msg}</p>}
      {design && <p>{design.note}{scenario !== 'network design' && design.candidates.length ? ' Choose the network design scenario to include it.' : ''}</p>}

      <div>
        <h2 className="text-section font-semibold">Measured shipments a month</h2>
        <p className="tnum text-muted">{plan.history.map((h, i) => <span key={h.month} className="mr-3">{h.month}{i === plan.history.length - 1 ? ' (to date)' : ''}: {h.shipments}</span>)}</p>
      </div>

      <div>
        <h2 className="text-section font-semibold">Plan by quarter <span className="font-normal text-muted">(estimated shipments a month, average month; <Def name={OTHER_DEFINITIONS.longCapacityGap.name} text={OTHER_DEFINITIONS.longCapacityGap.definition} />)</span></h2>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(
            [
              ['attention', 'Needs attention', 'Queue: plan quarters needing a look'],
              ['short', 'Short somewhere', 'Queue: plan quarters short somewhere'],
              ['atrisk', 'At risk somewhere', 'Queue: plan quarters at risk somewhere'],
              ['notjudged', 'Not judged somewhere', 'Queue: plan quarters not judged somewhere'],
              ['enough', 'Enough everywhere', 'Queue: plan quarters with enough capacity everywhere'],
              ['all', 'All quarters', 'Queue: every plan quarter'],
            ] as const
          ).map(([val, label, aria]) => (
            <button key={val} aria-label={aria} aria-pressed={queue === val} onClick={() => setQueue(val)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === val ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-[12px] text-muted" data-testid="long-quarter-queue-count">
            {shownQuarters.length} of {plan.quarters.length} shown
          </span>
        </div>
        {!shownQuarters.length && <p className="mt-2 text-muted">No quarters in this queue.</p>}
        <div className="overflow-x-auto">
          <table className="tnum w-full text-left" aria-label="Plan by quarter">
            <thead className="text-muted"><tr><th>Quarter</th><th>Net plan</th><th>Baseline</th><th>New business (weighted)</th><th>Lost at renewal</th>{RESOURCES.map((r) => <th key={r}>{RESOURCE_LABEL[r]} gap</th>)}<th>Investment cost (internal)</th></tr></thead>
            <tbody>{shownQuarters.map((x) => (
              <tr key={x.quarter} className="border-t border-line">
                <td>{x.quarter}</td><td>{band(x.net)}</td><td>{band(x.baseline)}</td><td>{band(x.added)}</td><td>{band(x.lost)}</td>
                {RESOURCES.map((r) => <td key={r} className={STATUS_TONE[x.status[r] ?? 'not judged']}>{x.status[r]}{x.gaps[r] ? `: ${band(x.gaps[r])}` : ''}</td>)}
                <td>{inrBand(x.investInr)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>

      <details open>
        <summary className="font-semibold">Baseline by client and lane family ({plan.baseline.length})</summary>
        <p className="text-muted"><Def name={OTHER_DEFINITIONS.longBaseline.name} text={OTHER_DEFINITIONS.longBaseline.definition} /></p>
        {plan.baseline.length ? <table className="tnum w-full text-left"><thead className="text-muted"><tr><th>Client</th><th>Lane family</th><th>Shipments a month now</th><th>Yearly trend</th><th>Trend basis</th><th>Last month of plan</th></tr></thead>
          <tbody>{plan.baseline.map((b) => <tr key={`${b.clientId}|${b.laneFamily}`} className="border-t border-line"><td>{nameOf(b.clientId)}</td><td>{b.laneFamily}</td><td title={b.levelBasis}>{band(b.level)}</td><td>{pctBand(b.trend.rate)}</td><td className="text-muted">{b.trend.basis}</td><td>{band(b.byMonth.at(-1))}</td></tr>)}</tbody></table>
          : <p>No shipments in the last 12 months: no baseline. Figures are not invented.</p>}
      </details>

      <details open>
        <summary className="font-semibold">New business from the pipeline ({plan.newBusiness.length})</summary>
        <p className="text-muted"><Def name={OTHER_DEFINITIONS.longNewBusiness.name} text={OTHER_DEFINITIONS.longNewBusiness.definition} /></p>
        {plan.newBusiness.map((n) => <p key={n.dealId}>{nameOf(n.deal.clientId)} · {n.deal.laneFamily} · {STAGE_LABEL[n.stage as keyof typeof STAGE_LABEL] ?? n.stage} at {Math.round(n.prob * 100)}% · from {n.deal.startMonth}, ramp {n.deal.rampMonths} months · full volume {band(n.deal.perMonth)} a month, weighted {band(n.byMonth.at(-1))} · source {n.deal.source} <Btn kind="ghost" disabled={!k.can('LONG_DEAL_SET')} onClick={() => void write({ type: 'LONG_DEAL_SET', dealId: n.dealId, deal: null }, `deal:${n.dealId}:${uid()}`)}>Withdraw</Btn></p>)}
        {plan.pipelineWithoutVolume.length > 0 && <p className="text-amber">In the pipeline with no volume recorded, so adding nothing: {plan.pipelineWithoutVolume.map((c) => nameOf(c)).join(', ')}.</p>}
        {!pipeline.length && <p>No client is in the pipeline (design to implementation). Move one in Client lifecycle.</p>}
        {pipeline.length > 0 && <DealForm pipeline={pipeline} families={families} start={addMonths(monthOf(k.now), 3)} disabled={!k.can('LONG_DEAL_SET')} onSave={(deal) => { const p = dealProblem(deal); if (p) { setMsg(p); return; } void write({ type: 'LONG_DEAL_SET', dealId: `${deal.clientId}|${deal.laneFamily}`, deal, ...sim }, `deal:${deal.clientId}:${uid()}`); }} />}
      </details>

      <details open>
        <summary className="font-semibold">Renewals at risk ({plan.lost.length})</summary>
        <p className="text-muted"><Def name={OTHER_DEFINITIONS.longLost.name} text={OTHER_DEFINITIONS.longLost.definition} /></p>
        {plan.lost.length ? plan.lost.map((l) => <p key={`${l.clientId}|${l.laneFamily}`}>{nameOf(l.clientId)} · {l.laneFamily} · renewal {l.renewalMonth} · {l.reason} · {Math.round(l.prob * 100)}% chance of loss · {band(l.byMonth.at(-1))} shipments a month off by the end</p>) : <p>No renewal inside the horizon is at risk on the current health scores and contracts.</p>}
      </details>

      <details open>
        <summary className="font-semibold">Capacity held and needed</summary>
        {plan.capacity.map((c) => {
          const last = c.byMonth.at(-1)!;
          return <p key={c.resource}><strong>{RESOURCE_LABEL[c.resource]}</strong>: held today {c.heldToday == null ? 'not on record' : `${num(c.heldToday)} shipments a month`} ({c.heldBasis}); share of shipments through it {c.throughBasis}; needed by the end {band(last.needed)}, held then {band(last.held)} · <span className={STATUS_TONE[last.status]}>{last.status}</span></p>;
        })}
        <CapacityForm disabled={!k.can('LONG_CAPACITY_SET')} onSave={(resource, key, perMonth, source) => void write({ type: 'LONG_CAPACITY_SET', resource, key, perMonth, sourceRef: source, ...sim }, `cap:${resource}:${key}:${uid()}`)} onError={setMsg} />
      </details>

      <details open>
        <summary className="font-semibold">Capacity investments ({plan.investments.length} in this scenario)</summary>
        <p className="text-muted"><Def name={OTHER_DEFINITIONS.longInvestment.name} text={OTHER_DEFINITIONS.longInvestment.definition} /> Recording an investment plans it; it spends nothing.</p>
        {[...st.investments.values(), ...(design?.candidates ?? [])].map((v) => <p key={v.id}>{v.label} · {v.kind} · in service {v.inService} · adds {band(v.adds.perMonth)} {v.adds.resource} shipments a month · cost {inrBand(v.costInr)} · {v.assumption}{v.from ? ' · candidate, not recorded' : ''} {!v.from && <Btn kind="ghost" disabled={!k.can('LONG_INVESTMENT_SET')} onClick={() => void write({ type: 'LONG_INVESTMENT_SET', investmentId: v.id, investment: null }, `inv:${v.id}:${uid()}`)}>Withdraw</Btn>}{v.from && <Btn kind="ghost" disabled={!k.can('LONG_INVESTMENT_SET')} onClick={() => void write({ type: 'LONG_INVESTMENT_SET', investmentId: v.id, investment: { ...v, from: undefined }, ...sim }, `inv:${v.id}:${uid()}`)}>Record it</Btn>}</p>)}
        <InvestmentForm start={addMonths(monthOf(k.now), 12)} disabled={!k.can('LONG_INVESTMENT_SET')} onSave={(x) => { const p = investmentProblem(x); if (p) { setMsg(p); return; } void write({ type: 'LONG_INVESTMENT_SET', investmentId: x.id, investment: x, ...sim }, `inv:${x.id}:${uid()}`); }} />
      </details>

      <details>
        <summary className="font-semibold">Assumptions</summary>
        <ul className="list-disc pl-5">{plan.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        <p className="text-muted">{st.assumptionsBy ? `Set by ${k.nameOf(st.assumptionsBy.by)} on ${new Date(st.assumptionsBy.at).toISOString().slice(0, 10)}.` : 'Defaults: no admin has set them yet.'} Only an admin changes them.</p>
        <AssumptionsForm a={st.assumptions} disabled={!k.can('LONG_ASSUMPTIONS_SET')} onSave={(a) => { const p = assumptionsProblem(a); if (p) { setMsg(p); return; } void write({ type: 'LONG_ASSUMPTIONS_SET', assumptions: a }, `assume:${uid()}`); }} />
      </details>

      <details open>
        <summary className="font-semibold">Plan versions and sign-off ({st.versions.size})</summary>
        <p>{signed ? `In force: ${signed.label}, signed by ${k.nameOf(signed.signedBy)} on ${new Date(signed.signedAt!).toISOString().slice(0, 10)}.` : 'No signed version yet.'} {waiting.length ? `${waiting.length} waiting for sign-off.` : ''}</p>
        <VersionForm me={k.me} disabled={!k.can('LONG_PLAN_VERSION_SAVED')} onSave={(label, approver) => {
          const v = versionFrom(plan, { versionId: uid(), label, approver, months });
          const p = versionProblem(v); if (p) { setMsg(p); return; }
          void write({ type: 'LONG_PLAN_VERSION_SAVED', version: v }, `version:${v.versionId}`);
        }} />
        {[...st.versions.values()].sort((a, b) => b.at - a.at).map((v) => (
          <article key={v.versionId} className="my-1 rounded border border-line p-2">
            <strong>{v.label}</strong>{v.simulated && <span className="text-amber"> (simulated)</span>} · {v.months} months from {v.startMonth} · {SCENARIO_LABEL[v.scenario]} · saved by {k.nameOf(v.by)} · approver {k.nameOf(v.approver)} · {v.signedAt ? `signed by ${k.nameOf(v.signedBy)}` : 'awaiting sign-off'}
            {!v.signedAt && <> <Btn kind="line" disabled={k.me !== v.approver || !k.can('LONG_PLAN_SIGNED_OFF')} title={k.me !== v.approver ? 'Only the named approver signs' : ''} onClick={() => void write({ type: 'LONG_PLAN_SIGNED_OFF', versionId: v.versionId }, `signoff:${v.versionId}`)}>Sign off</Btn></>}
            <p className="tnum text-muted">{v.quarters.map((x) => `${x.quarter} ${band(x.net)}`).join(' · ')}</p>
          </article>
        ))}
      </details>
      </div>
    </section>
  );
}

const numIn = (v: string) => (v.trim() === '' ? NaN : Number(v));

function BandInputs({ label, v, set }: { label: string; v: [string, string, string]; set: (v: [string, string, string]) => void }) {
  return <>{(['low', 'middle', 'high'] as const).map((n, i) => <input key={n} className={cx(field, 'w-24')} type="number" aria-label={`${label} ${n}`} placeholder={n} value={v[i]} onChange={(e) => { const c = [...v] as [string, string, string]; c[i] = e.target.value; set(c); }} />)}</>;
}
const toBand = (v: [string, string, string]): Band => ({ lo: numIn(v[0]), mid: numIn(v[1]), hi: numIn(v[2]) });

function DealForm({ pipeline, families, start, disabled, onSave }: { pipeline: { clientId: string; name?: string; stage: string }[]; families: string[]; start: string; disabled: boolean; onSave: (d: import('@/kernel/longplan').Deal) => void }) {
  const [clientId, setClient] = useState(pipeline[0]?.clientId ?? ''), [family, setFamily] = useState(families[0]), [month, setMonth] = useState(start), [ramp, setRamp] = useState('6'), [vol, setVol] = useState<[string, string, string]>(['', '', '']), [source, setSource] = useState('');
  return <div className="flex flex-wrap items-center gap-1">
    <select className={field} aria-label="Pipeline client" value={clientId} onChange={(e) => setClient(e.target.value)}>{pipeline.map((c) => <option key={c.clientId} value={c.clientId}>{c.name ?? c.clientId} · {STAGE_LABEL[c.stage as keyof typeof STAGE_LABEL] ?? c.stage}</option>)}</select>
    <input className={field} aria-label="Lane family" list="long-families" value={family} onChange={(e) => setFamily(e.target.value)} /><datalist id="long-families">{families.map((f) => <option key={f} value={f} />)}</datalist>
    <input className={field} type="month" aria-label="First month" value={month} onChange={(e) => setMonth(e.target.value)} />
    <input className={cx(field, 'w-20')} type="number" aria-label="Ramp-up months" value={ramp} onChange={(e) => setRamp(e.target.value)} />
    <BandInputs label="Shipments a month" v={vol} set={setVol} />
    <input className={field} aria-label="Source of the volume" placeholder="Source of the volume" value={source} onChange={(e) => setSource(e.target.value)} />
    <Btn kind="line" disabled={disabled} onClick={() => onSave({ clientId, laneFamily: family.trim(), startMonth: month, rampMonths: numIn(ramp), perMonth: toBand(vol), source: source.trim() })}>Record volume</Btn>
  </div>;
}

function CapacityForm({ disabled, onSave, onError }: { disabled: boolean; onSave: (r: Resource, key: string, perMonth: number | null, source: string) => void; onError: (m: string) => void }) {
  const [resource, setResource] = useState<Resource>('site'), [key, setKey] = useState(''), [per, setPer] = useState(''), [source, setSource] = useState('');
  return <div className="flex flex-wrap items-center gap-1">
    <select className={field} aria-label="Resource" value={resource} onChange={(e) => setResource(e.target.value as Resource)}>{RESOURCES.map((r) => <option key={r} value={r}>{RESOURCE_LABEL[r]}</option>)}</select>
    <input className={field} aria-label={resource === 'docks' ? 'Site' : 'Site or fleet name'} placeholder={resource === 'docks' ? 'Site (replaces its dock setup)' : 'Site or fleet name'} value={key} onChange={(e) => setKey(e.target.value)} />
    <input className={cx(field, 'w-28')} type="number" placeholder="Shipments a month" aria-label="Capacity held" value={per} onChange={(e) => setPer(e.target.value)} />
    <input className={field} placeholder="Source" aria-label="Capacity source" value={source} onChange={(e) => setSource(e.target.value)} />
    <Btn kind="line" disabled={disabled} onClick={() => { const v = per.trim() === '' ? null : Number(per); if (!key.trim() || (v != null && (!Number.isFinite(v) || v < 0)) || (v != null && !source.trim())) { onError('Give the site or fleet, shipments a month and the source (leave the figure empty to remove one).'); return; } onSave(resource, key.trim(), v, source.trim() || 'removed'); }}>Record capacity</Btn>
  </div>;
}

function InvestmentForm({ start, disabled, onSave }: { start: string; disabled: boolean; onSave: (x: Investment) => void }) {
  const [kind, setKind] = useState<InvestKind>('site'), [label, setLabel] = useState(''), [month, setMonth] = useState(start), [cost, setCost] = useState<[string, string, string]>(['', '', '']), [resource, setResource] = useState<Resource>('site'), [adds, setAdds] = useState<[string, string, string]>(['', '', '']), [assumption, setAssumption] = useState('');
  return <div className="flex flex-wrap items-center gap-1">
    <select className={field} aria-label="Investment kind" value={kind} onChange={(e) => { const v = e.target.value as InvestKind; setKind(v); setResource(v === 'fleet' ? 'fleet' : 'site'); }}>{INVEST_KINDS.map((x) => <option key={x}>{x}</option>)}</select>
    <input className={field} aria-label="Investment name" placeholder="Investment name" value={label} onChange={(e) => setLabel(e.target.value)} />
    <input className={field} type="month" aria-label="In service" value={month} onChange={(e) => setMonth(e.target.value)} />
    <BandInputs label="Cost INR" v={cost} set={setCost} />
    <select className={field} aria-label="Capacity added to" value={resource} onChange={(e) => setResource(e.target.value as Resource)}>{RESOURCES.map((r) => <option key={r} value={r}>{RESOURCE_LABEL[r]}</option>)}</select>
    <BandInputs label="Adds shipments a month" v={adds} set={setAdds} />
    <input className={field} aria-label="Assumption behind cost and capacity" placeholder="Assumption behind cost and capacity" value={assumption} onChange={(e) => setAssumption(e.target.value)} />
    <Btn kind="line" disabled={disabled} onClick={() => onSave({ id: uid(), kind, label: label.trim(), inService: month, costInr: toBand(cost), adds: { resource, perMonth: toBand(adds) }, assumption: assumption.trim() })}>Record investment</Btn>
  </div>;
}

function AssumptionsForm({ a, disabled, onSave }: { a: LongAssumptions; disabled: boolean; onSave: (a: LongAssumptions) => void }) {
  const [v, setV] = useState(() => ({ ...a.stageProb, lossPct: a.lossPct, riskHealth: a.riskHealth, trendSpreadPct: a.trendSpreadPct, workingDays: a.workingDays }));
  const keys = [...LONG_STAGES, 'lossPct', 'riskHealth', 'trendSpreadPct', 'workingDays'] as const;
  const label: Record<string, string> = { design: 'Design %', proposal: 'Proposal %', contract: 'Contract %', implementation: 'Implementation %', lossPct: 'Loss at risky renewal %', riskHealth: 'At-risk health below', trendSpreadPct: 'Trend spread, points', workingDays: 'Dock days a month' };
  return <div className="flex flex-wrap items-center gap-2">
    {keys.map((key) => <label key={key}>{label[key]} <input className={cx(field, 'w-16')} type="number" value={v[key]} onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })} /></label>)}
    <Btn kind="line" disabled={disabled} title={disabled ? 'Only an admin sets the assumptions' : ''} onClick={() => onSave({ stageProb: { design: v.design, proposal: v.proposal, contract: v.contract, implementation: v.implementation }, lossPct: v.lossPct, riskHealth: v.riskHealth, trendSpreadPct: v.trendSpreadPct, workingDays: v.workingDays, through: a.through })}>Save assumptions</Btn>
  </div>;
}

function VersionForm({ me, disabled, onSave }: { me: string; disabled: boolean; onSave: (label: string, approver: string) => void }) {
  const [label, setLabel] = useState(''), [approver, setApprover] = useState(me);
  return <div className="flex flex-wrap items-center gap-1">
    <input className={field} aria-label="Version name" placeholder="Version name" value={label} onChange={(e) => setLabel(e.target.value)} />
    <input className={field} aria-label="Approver ID" value={approver} onChange={(e) => setApprover(e.target.value)} />
    <Btn kind="solid" disabled={disabled || !label.trim()} onClick={() => onSave(label.trim(), approver.trim())}>Save version</Btn>
  </div>;
}
