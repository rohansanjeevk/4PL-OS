import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTY } from '@/kernel/ref';
import { projectInventory } from '@/kernel/inventory';
import { ordersByShipment } from '@/kernel/stock';
import { stakes } from '@/kernel/suppliers';
import { DEFAULT_WEIGHTS, scoreCarriers } from '@/kernel/carrierscore';
import {
  ON_TIME_FLOOR, RISK_SCOPES, RISK_SCOPE_LABEL, SUGGESTION_SOURCE_LABEL, filterRiskEntries, playbookErrors, practiceRisk, projectRisk, registerFlags, resilienceNodes,
  resilienceStress, riskBand, riskEntryErrors, riskScore, suggestRisks, type Playbook, type RiskEntry, type RiskQueue, type RiskScope, type RiskSuggestion,
} from '@/kernel/risk';
import { twinTtrTts, type TwinTtrTts } from '@/kernel/stress';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { RiskCascade } from './RiskCascade';
import { useTwinModel } from './twinModel';

const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const bandCls = { low: 'text-ok', medium: 'text-amber', high: 'text-red', extreme: 'font-semibold text-red' } as const;
const subjectName = (scope: RiskScope, subject: string) =>
  scope === 'site' ? (LOC[subject]?.name ?? subject) : scope === 'carrier' ? (PARTY[subject]?.name ?? subject) : subject;
const day = (t?: number) => (t ? new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

/** Risk and resilience (#723): register, continuity playbooks, TTR/TTS stress tests. */
export function RiskResilience() {
  const k = useKernel();
  const state = useMemo(() => projectRisk(k.events), [k.events]);
  const flags = useMemo(() => registerFlags(state, k.now), [state, k.now]);
  const positions = useMemo(() => projectInventory(k.events, k.shipments.values(), k.now).positions, [k.events, k.shipments, k.now]);
  const nodes = useMemo(() => resilienceNodes(k.shipments.values(), positions), [k.shipments, positions]);
  const supply = useMemo(
    () => ({ map: k.supply, held: stakes(k.shipments.values(), k.orders.values(), ordersByShipment(k.orders)), positions, named: k.onboarding.names, now: k.now }),
    [k.supply, k.shipments, k.orders, positions, k.onboarding.names, k.now],
  );
  const scores = useMemo(
    () => scoreCarriers({ ships: [...k.archived.values(), ...k.shipments.values()], invoices: k.invoices, tenders: k.tenders, from: k.now - 90 * 864e5, to: k.now, weights: DEFAULT_WEIGHTS }),
    [k.archived, k.shipments, k.invoices, k.tenders, k.now],
  );
  const suggestions = useMemo(
    () => suggestRisks({ state, radar: k.radar, supply: k.supply, scores, nodes, nameOf: subjectName }),
    [state, k.radar, k.supply, scores, nodes],
  );
  const [shockDays, setShockDays] = useState(14);
  const [recoveryDays, setRecoveryDays] = useState(3);
  const [assumedCover, setAssumedCover] = useState(10);
  const [onlyAtRisk, setOnlyAtRisk] = useState(true);
  const results = useMemo(
    () => resilienceStress(nodes, state, { shockDays, recoveryDays, assumedCoverDays: assumedCover }),
    [nodes, state, shockDays, recoveryDays, assumedCover],
  );
  const atRisk = results.filter((r) => r.atRisk);
  // Twin TTR/TTS (#751): the same loss run through the twin’s simulated futures, on request because
  // each node is its own run. Results are keyed to the assumptions they were run under; changing an
  // assumption hides them rather than leaving a stale simulated figure beside a fresh cover estimate.
  const model = useTwinModel();
  const [twin, setTwin] = useState<{ key: string; byNode: Record<string, TwinTtrTts | null> }>({ key: '', byNode: {} });
  const [twinBusy, setTwinBusy] = useState<string | null>(null);
  const assumptionsKey = `${shockDays}|${recoveryDays}|${assumedCover}`;
  const shown = (onlyAtRisk ? atRisk : results).slice(0, 40);
  const twinTargets = shown.filter((r) => r.node.scope === 'site' || r.node.scope === 'carrier').slice(0, 12);
  const runTwin = () => {
    if (!model || twinBusy || !twinTargets.length) return;
    const key = assumptionsKey;
    const queue = [...twinTargets];
    setTwin({ key, byNode: {} });
    const step = () => {
      const r = queue.shift();
      if (!r) return setTwinBusy(null);
      setTwinBusy(r.node.key);
      setTimeout(() => {
        try {
          const out = twinTtrTts(model, [...k.shipments.values()], Date.now(), r.node, { shockDays, recoveryDays, assumedCoverDays: assumedCover }, r.ttsDays, k.radar?.incidents ?? [], 200);
          setTwin((x) => (x.key === key ? { key, byNode: { ...x.byNode, [r.node.key]: out } } : x));
        } finally {
          step();
        }
      }, 20);
    };
    step();
  };
  const [queue, setQueue] = useState<RiskQueue>('all');
  const queueOptions: readonly QueueOption<RiskQueue>[] = [
    ['attention', 'Needs attention', 'Queue: risks needing attention', filterRiskEntries(state.entries, state.playbooks, 'attention', k.now).length],
    ['high', 'High or extreme', 'Queue: high or extreme risks', filterRiskEntries(state.entries, state.playbooks, 'high', k.now).length],
    ['overdue', 'Review overdue', 'Queue: risks with review overdue', filterRiskEntries(state.entries, state.playbooks, 'overdue', k.now).length],
    ['uncovered', 'High, no playbook', 'Queue: high risks with no playbook', filterRiskEntries(state.entries, state.playbooks, 'uncovered', k.now).length],
    ['open', 'Open', 'Queue: open risks', filterRiskEntries(state.entries, state.playbooks, 'open', k.now).length],
    ['all', 'All risks', 'Queue: every risk on the register', state.entries.length],
  ];
  const registerShown = queueShown(state.entries, filterRiskEntries(state.entries, state.playbooks, queue, k.now), queueOptions.map((o) => o[3]));
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ scope: 'site' as RiskScope, subject: '', title: '', likelihood: 3, impact: 3, owner: '', mitigation: '' });
  const [pb, setPb] = useState({ scenario: '', title: '', trigger: '', steps: '', owner: '', node: '' });

  const applySuggestion = (x: RiskSuggestion) => {
    setForm({ ...form, scope: x.scope, subject: x.subject, title: x.title, likelihood: x.likelihood, impact: x.impact, mitigation: form.mitigation || 'None yet' });
    setMsg('Suggestion copied into the form below. Change what you disagree with, name an owner, then add it.');
  };
  const addEntry = async () => {
    const entry: RiskEntry = {
      id: `risk-${Date.now()}`, ...form, status: 'open', reviewAt: k.now + 90 * 864e5,
    };
    const errs = riskEntryErrors(entry);
    if (errs.length) { setMsg(errs[0]); return; }
    await k.record({ type: 'RISK_ENTRY_SET', entry }, 'risk', entry.id);
    setForm({ ...form, subject: '', title: '', mitigation: '' });
    setMsg('Risk added to the register, review in 90 days.');
  };
  const addPlaybook = async () => {
    const playbook: Playbook = {
      id: `playbook-${Date.now()}`, scenario: pb.scenario, title: pb.title, trigger: pb.trigger,
      steps: pb.steps.split('\n').map((s) => s.trim()).filter(Boolean), owner: pb.owner,
      riskIds: [], nodes: pb.node ? [pb.node] : [],
    };
    const errs = playbookErrors(playbook);
    if (errs.length) { setMsg(errs[0]); return; }
    await k.record({ type: 'RISK_PLAYBOOK_SET', playbook }, 'risk', playbook.id);
    setPb({ scenario: '', title: '', trigger: '', steps: '', owner: '', node: '' });
    setMsg('Playbook saved.');
  };
  const seedPractice = async () => {
    for (const e of practiceRisk(k.now)) await k.record(e as { type: string } & Record<string, unknown>, 'risk', `practice:${Date.now()}:${e.type}`);
    setMsg('Practice register and the lose-a-port playbook added, marked simulated.');
  };

  const openRisks = state.entries.filter((r) => r.status !== 'closed').length;
  return (
    <div className="scroll-y h-full text-body" aria-label="Risk and resilience">
      <PageHead
        title={openRisks ? `${openRisks} open risk${openRisks === 1 ? '' : 's'}${flags.byBand.extreme + flags.byBand.high ? `, ${flags.byBand.extreme + flags.byBand.high} high or extreme` : ''}` : 'No open risk on the register'}
        sub={
          <>
            <Intro className="" more={"The register covers suppliers, lanes, carriers, sites and IT, each with its likelihood, impact, owner and mitigation. Stress tests compare TTR with TTS for each node, and the same loss can be run through the twin’s simulated futures beside the cover estimate."}>
              What could stop the network, the playbook for each, and whether each site would last until it recovers. Time to recover (TTR) and time to survive (TTS) are assumptions and cover estimates, not measurements; the twin column is simulated.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: risks, playbooks and shipments here are simulated.</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-1">
      <p className="mt-2" data-testid="risk-summary">
        {openRisks} open risk{openRisks === 1 ? '' : 's'} ({flags.byBand.extreme} extreme, {flags.byBand.high} high), {flags.overdueReviews.length} review{flags.overdueReviews.length === 1 ? '' : 's'} overdue, {flags.uncovered.length} high risk{flags.uncovered.length === 1 ? '' : 's'} with no playbook. {atRisk.length} of {results.length} nodes run out before they recover in the stress test below.
      </p>
      {k.canSimulate && !state.entries.some((r) => r.simulated) && (
        <div className="mt-2">
          <Btn kind="line" disabled={!k.canWrite} onClick={seedPractice}>Add the practice register and lose-a-port playbook</Btn>
        </div>
      )}
      {msg && <p className="mt-2 text-muted">{msg}</p>}

      <h2 className="mt-6 text-section font-semibold">Risk register</h2>
      {!state.entries.length ? (
        <Empty title="No risks on the register yet">Add the first below, or the practice set in the sandbox.</Empty>
      ) : (
        <>
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={state.entries.length} shown={registerShown.length} groupLabel="Risk queue" countTestId="risk-queue-count" />
        {!registerShown.length && <p className="mt-2 text-muted">No risks in this queue.</p>}
        <div className="overflow-x-auto">
        <table className="mt-2 w-full" aria-label="Risk register">
          <thead className="text-left text-[11.5px] text-muted">
            <tr className="border-b border-line">
              <th className="py-1 font-normal">Risk</th><th className="font-normal">Scope</th>
              <th className="text-right font-normal">Likelihood × impact</th><th className="text-right font-normal">Score</th>
              <th className="pl-3 font-normal">Owner</th><th className="pl-3 font-normal">Mitigation</th>
              <th className="pl-3 font-normal">Review</th><th className="pl-3 font-normal">Status</th>
            </tr>
          </thead>
          <tbody>
            {registerShown.map((r) => (
              <tr key={r.id} className="border-b border-line2 align-top">
                <td className="py-1.5">{r.title}{r.simulated && <span className="ml-1 text-[11px] text-amber">simulated</span>}<div className="text-muted">{subjectName(r.scope, r.subject)}</div></td>
                <td>{RISK_SCOPE_LABEL[r.scope]}</td>
                <td className="tnum text-right">{r.likelihood} × {r.impact}</td>
                <td className={cx('tnum text-right', bandCls[riskBand(riskScore(r))])}>{riskScore(r)} {riskBand(riskScore(r))}</td>
                <td className="pl-3">{r.owner}</td>
                <td className="max-w-[360px] pl-3 text-muted">{r.mitigation}</td>
                <td className={cx('pl-3', r.reviewAt != null && r.reviewAt < k.now && r.status !== 'closed' && 'text-red')}>{day(r.reviewAt)}</td>
                <td className="pl-3 capitalize">{r.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        </>
      )}
      {suggestions.length > 0 && (
        <section className="mt-4" aria-label="Suggested risks">
          <h3 className="text-[13px] font-semibold">Suggested from what the system sees ({suggestions.length})</h3>
          <p className="mt-0.5 max-w-[980px] text-muted">
            From the disruption radar, single sources in the supplier map and carriers whose on-time rate is clearly under {ON_TIME_FLOOR}%. Likelihood and impact are a starting point; nothing goes on the register until a person adds it.
          </p>
          <ul className="mt-1.5 grid gap-1.5" data-testid="risk-suggestions">
            {suggestions.slice(0, 12).map((x) => (
              <li key={x.id} className="flex flex-wrap items-start gap-2 rounded-[4px] border border-line2 px-2.5 py-1.5">
                <div className="min-w-[280px] flex-1">
                  <div>{x.title} <span className="tnum text-muted">· {x.likelihood} × {x.impact}</span></div>
                  <div className="text-[12px] text-muted">{SUGGESTION_SOURCE_LABEL[x.source]}: {x.reason}</div>
                </div>
                <Btn kind="line" onClick={() => applySuggestion(x)}>Use in the form</Btn>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select aria-label="Risk scope" className={input} value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value as RiskScope })}>
          {RISK_SCOPES.map((s) => <option key={s} value={s}>{RISK_SCOPE_LABEL[s]}</option>)}
        </select>
        <input aria-label="Risk subject" className={cx(input, 'w-[160px]')} placeholder="Subject (site code, carrier, lane…)" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
        <input aria-label="Risk title" className={cx(input, 'w-[240px]')} placeholder="What could happen" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <label className="flex items-center gap-1 text-muted">Likelihood <input type="number" min={1} max={5} aria-label="Likelihood" className={cx(input, 'w-[52px]')} value={form.likelihood} onChange={(e) => setForm({ ...form, likelihood: Number(e.target.value) || 1 })} /></label>
        <label className="flex items-center gap-1 text-muted">Impact <input type="number" min={1} max={5} aria-label="Impact" className={cx(input, 'w-[52px]')} value={form.impact} onChange={(e) => setForm({ ...form, impact: Number(e.target.value) || 1 })} /></label>
        <input aria-label="Risk owner" className={cx(input, 'w-[140px]')} placeholder="Owner" value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} />
        <input aria-label="Mitigation" className={cx(input, 'w-[240px]')} placeholder="Mitigation in place" value={form.mitigation} onChange={(e) => setForm({ ...form, mitigation: e.target.value })} />
        <Btn kind="solid" disabled={!k.can('RISK_ENTRY_SET')} title={k.can('RISK_ENTRY_SET') ? undefined : 'Only an admin can change the risk register'} onClick={addEntry}>Add risk (admin)</Btn>
      </div>

      <h2 className="mt-6 text-section font-semibold">Continuity playbooks</h2>
      {!state.playbooks.length ? (
        <p className="mt-1 text-muted">No playbooks yet. A playbook names its scenario, trigger, steps in order and owner.</p>
      ) : (
        <div className="mt-2 grid gap-2 md:grid-cols-2">
          {state.playbooks.map((p) => (
            <article key={p.id} className="rounded-[4px] border border-line bg-raise p-3">
              <div className="font-semibold">{p.scenario}{p.simulated && <span className="ml-1 text-[11px] font-normal text-amber">simulated</span>}</div>
              <p className="mt-1">{p.title} · owner {p.owner}</p>
              <p className="mt-1 text-muted">Trigger: {p.trigger}</p>
              <ol className="mt-1 list-decimal pl-5 text-muted">{p.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
              {p.nodes.length > 0 && <p className="mt-1 text-muted">Covers: {p.nodes.join(', ')}</p>}
            </article>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-start gap-2">
        <input aria-label="Playbook scenario" className={cx(input, 'w-[200px]')} placeholder="Scenario" value={pb.scenario} onChange={(e) => setPb({ ...pb, scenario: e.target.value })} />
        <input aria-label="Playbook title" className={cx(input, 'w-[180px]')} placeholder="Title" value={pb.title} onChange={(e) => setPb({ ...pb, title: e.target.value })} />
        <input aria-label="Playbook trigger" className={cx(input, 'w-[220px]')} placeholder="Trigger" value={pb.trigger} onChange={(e) => setPb({ ...pb, trigger: e.target.value })} />
        <textarea aria-label="Playbook steps" className="h-16 w-[260px] rounded-[4px] border border-line bg-raise px-2 py-1 text-[12.5px]" placeholder={'Steps, one per line'} value={pb.steps} onChange={(e) => setPb({ ...pb, steps: e.target.value })} />
        <input aria-label="Playbook owner" className={cx(input, 'w-[140px]')} placeholder="Owner" value={pb.owner} onChange={(e) => setPb({ ...pb, owner: e.target.value })} />
        <select aria-label="Playbook node" className={input} value={pb.node} onChange={(e) => setPb({ ...pb, node: e.target.value })}>
          <option value="">Covers node…</option>
          {nodes.slice(0, 60).map((n) => <option key={n.key} value={n.key}>{RISK_SCOPE_LABEL[n.scope]}: {subjectName(n.scope, n.subject)}</option>)}
        </select>
        <Btn kind="solid" disabled={!k.canWrite} onClick={addPlaybook}>Add playbook</Btn>
      </div>

      <h2 className="mt-6 text-section font-semibold">Stress test: time to recover against time to survive</h2>
      <p className="mt-1 max-w-[980px] text-muted">
        Lose each node in turn. TTR is the shock plus the ramp back to normal; TTS is counted stock cover where a site holds stock, otherwise the assumed cover below. A node where TTR exceeds TTS runs out before it recovers. Try the practice case: lose a port for two weeks (14 days). The twin column runs the same loss through 200 simulated futures per node: the median recovery time across the shipment-futures the loss actually delays, with its range, and the share of all shipments still to pass through the node that run out before recovering. Shipments due after the node reopens are not delayed and count in that share; TTS stays the cover estimate. Simulated, never measured.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-muted">Node lost for <input type="number" min={0} max={90} aria-label="Shock days" className={cx(input, 'w-[60px]')} value={shockDays} onChange={(e) => setShockDays(Math.max(0, Number(e.target.value) || 0))} /> days</label>
        <label className="flex items-center gap-1.5 text-muted">then <input type="number" min={0} max={60} aria-label="Recovery days" className={cx(input, 'w-[60px]')} value={recoveryDays} onChange={(e) => setRecoveryDays(Math.max(0, Number(e.target.value) || 0))} /> days to recover</label>
        <label className="flex items-center gap-1.5 text-muted">Assumed cover where none is counted <input type="number" min={0} max={90} aria-label="Assumed cover days" className={cx(input, 'w-[60px]')} value={assumedCover} onChange={(e) => setAssumedCover(Math.max(0, Number(e.target.value) || 0))} /> days</label>
        <label className="flex items-center gap-1.5 text-muted"><input type="checkbox" checked={onlyAtRisk} onChange={(e) => setOnlyAtRisk(e.target.checked)} /> Only nodes at risk</label>
        <Btn kind="line" busy={!!twinBusy} disabled={!model || !!twinBusy || !twinTargets.length} title={model ? 'Run the first 12 shown site and carrier nodes through the twin, 200 simulated futures each' : 'The twin needs at least 20 shipments in the log to learn from'} onClick={runTwin}>
          Run in the twin (simulated)
        </Btn>
        {!model && <span className="text-muted">The twin needs at least 20 shipments in the log to learn from.</span>}
        {twin.key && twin.key !== assumptionsKey && !twinBusy && <span className="text-muted">Assumptions changed since the twin run; run it again for fresh simulated figures.</span>}
      </div>
      <table className="mt-2 w-full" aria-label="TTR against TTS by node">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal">Node lost</th><th className="text-right font-normal">Shipments through it</th>
            <th className="text-right font-normal">TTR (days)</th><th className="text-right font-normal">TTS (days)</th>
            <th className="text-right font-normal">Shortfall</th><th className="text-right font-normal">Twin TTR, simulated (days)</th><th className="pl-3 font-normal">Playbook</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => { const tw = twin.key === assumptionsKey ? twin.byNode[r.node.key] : undefined; return (
            <tr key={r.node.key} className="tnum border-b border-line2">
              <td className="py-1.5">{RISK_SCOPE_LABEL[r.node.scope]}: {subjectName(r.node.scope, r.node.subject)}{r.risks.length > 0 && <span className="ml-1 text-[11px] text-amber">on the register</span>}</td>
              <td className="text-right">{r.node.shipments} ({r.node.clients} clients)</td>
              <td className="text-right">{r.ttrDays.toFixed(0)}</td>
              <td className="text-right">{r.ttsDays.toFixed(1)} <span className="text-[11px] text-muted">({r.node.coverBasis})</span></td>
              <td className={cx('text-right', r.atRisk ? 'font-medium text-red' : 'text-ok')}>{r.atRisk ? `${r.shortfallDays.toFixed(1)} days short` : 'survives'}</td>
              <td className="text-right" title={tw?.basis}>
                {r.node.scope !== 'site' && r.node.scope !== 'carrier' ? <span className="text-muted">not simulated</span>
                  : twinBusy === r.node.key ? <span className="text-muted">running…</span>
                  : tw === undefined ? <span className="text-muted">not run</span>
                  : !tw || tw.runsOutShare == null ? <span className="text-muted">no shipments to simulate</span>
                  : !tw.ttrDays ? <span className="text-muted">none delayed in the futures</span>
                  : <>{tw.ttrDays.median.toFixed(1)} <span className="text-[11px] text-muted">({tw.ttrDays.lo.toFixed(1)}–{tw.ttrDays.hi.toFixed(1)})</span><div className={cx('text-[11px]', tw.runsOutShare > 0 ? 'text-red' : 'text-ok')}>{Math.round(tw.runsOutShare * 100)}% of futures run out</div></>}
              </td>
              <td className="pl-3">{r.playbooks.length ? r.playbooks.map((p) => p.scenario).join('; ') : <span className="text-muted">none linked</span>}</td>
            </tr>
          ); })}
        </tbody>
      </table>
      {onlyAtRisk && !atRisk.length && <p className="mt-2 text-muted">Every node survives this shock on these assumptions. Lengthen the shock or shorten the assumed cover to find the breaking point.</p>}
      <RiskCascade results={results} ships={() => k.shipments.values()} shockDays={shockDays} recoveryDays={recoveryDays} nameOf={subjectName} supply={supply} />
      </div>
    </div>
  );
}
