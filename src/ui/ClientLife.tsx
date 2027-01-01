import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENTS } from '@/kernel/ref';
import { buildRows, MEASURE } from '@/kernel/metrics';
import { targetFor } from '@/kernel/slabudget';
import { penalties, penaltyCredits, quarterOf } from '@/kernel/clientcontract';
import { quarterReview } from '@/kernel/clientreview';
import { valueDelivered } from '@/kernel/value';
import { carrierReview, projectCarrierActions, quarterOf as fyQuarterOf } from '@/kernel/carrierreview';
import { CONTROLS } from '@/kernel/securitypack';
import { ruleName } from '@/kernel/rules';
import { sources } from '@/kernel/sources';
import {
  CLIENT_STAGES, REVIEW_KINDS, REVIEW_LABEL, STAGE_LABEL, changeErrors, ciErrors, clientLifeViews,
  filterClients, handoverPack, practiceClientLife, projectClientLife, qbrPack, reviewErrors, stageMoveErrors,
  type ClientQueue, type ClientStage, type GoLiveItem, type ReviewKind,
} from '@/kernel/clientlife';
import { Btn, cx, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { useMarket } from './MarketBeside';
import { saveFile } from './savefile';

// Client lifecycle and governance (#720): stages design to run with gates, steering/operational/QBR
// cadences, change requests with impact and approval, improvement commitments, health with drivers,
// and the QBR pack assembled from the contract review (#489), value report, carrier reviews and
// security pack. Nothing is sent to a client from here: a person shares the pack.
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const day = (at?: number) => (at == null ? '—' : new Date(at).toISOString().slice(0, 10));
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

export function ClientLife() {
  const k = useKernel();
  const market = useMarket();
  const [msg, setMsg] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [pack, setPack] = useState('');
  const [queue, setQueue] = useState<ClientQueue>('all');
  const state = useMemo(() => projectClientLife(k.events), [k.events]);
  const ships = useMemo(() => [...k.archived.values(), ...k.shipments.values()], [k.archived, k.shipments]);
  const q = quarterOf(k.now);
  const service = useMemo(() => {
    const m = new Map<string, { onTime: number | null; target: number; agreed: boolean }>();
    for (const c of CLIENTS) {
      const rows = buildRows({ from: q.from, to: q.to, client: c.id }, ships, k.exceptions, k.contractFor, k.orders, k.loads);
      const target = targetFor(c.id, k.targets);
      m.set(c.id, { onTime: MEASURE.onTime.calc(rows).value, target: target.value, agreed: target.source !== 'default' });
    }
    return m;
  }, [ships, k.exceptions, k.contractFor, k.orders, k.loads, k.targets, q.from, q.to]);
  const views = useMemo(
    () => clientLifeViews({ clientIds: CLIENTS.map((c) => c.id), state, contracts: k.clientContracts, now: k.now, service }),
    [state, k.clientContracts, k.now, service],
  );
  const queueOptions: readonly QueueOption<ClientQueue>[] = [
    ['attention', 'Needs attention', 'Queue: clients needing attention', filterClients(views, 'attention').length],
    ['overdue', 'Overdue governance', 'Queue: clients with overdue governance', filterClients(views, 'overdue').length],
    ['waiting', 'Changes waiting', 'Queue: clients with changes waiting', filterClients(views, 'waiting').length],
    ['clear', 'Clear', 'Queue: clients clear', filterClients(views, 'clear').length],
    ['all', 'All clients', 'Queue: every client', views.length],
  ];
  const shownViews = queueShown(views, filterClients(views, queue), queueOptions.map((o) => o[3]));
  const chosen = views.find((v) => v.clientId === sel) ?? views[0];
  const canStage = k.canWrite && k.can('CLIENT_STAGE_SET');
  const canDecide = k.canWrite && k.can('CLIENT_CHANGE_DECIDED');
  const canWrite = k.canWrite && k.can('CLIENT_REVIEW_SET');
  const sim = k.workspace === 'sandbox' ? { simulated: true } : {};

  const addPractice = async () => {
    for (const e of practiceClientLife(k.now))
      await k.record(e as { type: string } & Record<string, unknown>, 'client-life', `practice:${e.type}:${JSON.stringify(e).length}:${Date.now()}`);
    setSel('VEL');
    setMsg('Practice client added in the sandbox: Velo moved design to run with its baseline and go-live checklist, hypercare and QBR held, an improvement commitment committed, and a change request waiting below for approval. Generate its QBR pack to finish the loop.');
  };

  const moveStage = async (form: HTMLFormElement) => {
    if (!chosen) return;
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const stage = get('stage') as ClientStage;
    const checklist = chosen.checklist.filter((x) => d.get(`check-${x.id}`)).map((x) => x.id) as GoLiveItem[];
    const design = get('requirements') || get('network')
      ? { requirements: get('requirements'), network: get('network'), costBaselineInr: get('costBaseline') ? Number(get('costBaseline')) : undefined }
      : undefined;
    const cur = state.stage.get(chosen.clientId);
    const errs = stageMoveErrors(cur, stage, { design, checklist });
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'CLIENT_STAGE_SET', clientId: chosen.clientId, stage, note: get('note') || undefined, design, checklist, ...sim },
      'client-life', `${chosen.clientId}:${stage}:${Date.now()}`);
    setMsg(`${chosen.name} is now in ${STAGE_LABEL[stage]}. The move is an event in the log.`);
  };

  const recordReview = async (form: HTMLFormElement) => {
    if (!chosen) return;
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const review = {
      id: `review-${Date.now().toString(36)}`, clientId: chosen.clientId, kind: get('kind') as ReviewKind,
      heldAt: Date.parse(`${get('heldAt')}T00:00:00Z`),
      decisions: get('decisions').split('\n').map((x) => x.trim()).filter(Boolean), ...sim,
    };
    const errs = reviewErrors(review);
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'CLIENT_REVIEW_SET', review }, 'client-life', review.id);
    setMsg(`${REVIEW_LABEL[review.kind]} recorded for ${chosen.name}, with its decisions.`);
    form.reset();
  };

  const proposeChange = async (form: HTMLFormElement) => {
    if (!chosen) return;
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const change = {
      id: `change-${Date.now().toString(36)}`, clientId: chosen.clientId, title: get('title'), impact: get('impact'),
      costInr: get('costInr') ? Number(get('costInr')) : undefined, slaImpact: get('slaImpact') || undefined, ...sim,
    };
    const errs = changeErrors(change);
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'CLIENT_CHANGE_SET', change }, 'client-life', change.id);
    setMsg(`Change request recorded for ${chosen.name}. An admin approves or rejects it below.`);
    form.reset();
  };

  const decideChange = async (changeId: string, decision: 'approved' | 'rejected') => {
    await k.record({ type: 'CLIENT_CHANGE_DECIDED', changeId, decision }, 'client-life', `${changeId}:${decision}`);
    setMsg(`Change request ${decision}. The decision is an event in the log.`);
  };

  const addCommitment = async (form: HTMLFormElement) => {
    if (!chosen) return;
    const d = new FormData(form);
    const get = (n: string) => String(d.get(n) ?? '').trim();
    const commitment = {
      id: `ci-${Date.now().toString(36)}`, clientId: chosen.clientId, title: get('title'),
      dueAt: Date.parse(`${get('dueAt')}T00:00:00Z`), source: get('source') || undefined, ...sim,
    };
    const errs = ciErrors(commitment);
    if (errs.length) { setMsg(errs.join(' ')); return; }
    await k.record({ type: 'CLIENT_CI_SET', commitment }, 'client-life', commitment.id);
    setMsg(`Improvement commitment tracked for ${chosen.name}, due ${day(commitment.dueAt)}.`);
    form.reset();
  };

  const generateQbr = async () => {
    if (!chosen) return;
    const clientId = chosen.clientId;
    const prev = quarterOf(q.from - 1);
    const rows = buildRows({ from: q.from, to: q.to, client: clientId }, ships, k.exceptions, k.contractFor, k.orders, k.loads);
    const before = buildRows({ from: prev.from, to: prev.to, client: clientId }, ships, k.exceptions, k.contractFor, k.orders, k.loads);
    const mine = new Set(ships.filter((s) => s.plan.clientId === clientId).map((s) => s.id));
    const byRule = new Map<string, number>();
    for (const x of k.exceptions) if (mine.has(x.shipmentId) && x.openedAt >= q.from && x.openedAt < q.to) byRule.set(x.rule, (byRule.get(x.rule) ?? 0) + 1);
    const ref = new Map(ships.map((s) => [s.id, s.plan.ref]));
    const contract = k.clientContracts.get(clientId);
    const serviceMd = quarterReview({
      clientId, q, now: k.now, rows, before, target: targetFor(clientId, k.targets), contract,
      pen: contract ? penalties(ships, contract, q.from, q.to) : [],
      credited: penaltyCredits(k.clientInvoices, clientId, q),
      exceptions: [...byRule].map(([rule, n]) => ({ type: ruleName(rule), n })).sort((a, b) => b.n - a.n),
      refOf: (id) => ref.get(id) ?? id, simulated: k.workspace === 'sandbox',
    });
    const value = valueDelivered({ from: q.from, to: q.to, client: clientId },
      { invoices: k.invoices, plans: k.plans, staging: k.staging, exceptions: k.exceptions, shipments: new Map(ships.map((s) => [s.id, s])) });
    const carriers = [...new Set(ships.filter((s) => s.plan.clientId === clientId).flatMap((s) => s.legs.map((l) => l.partyId)))].slice(0, 6);
    const actions = projectCarrierActions(k.events);
    const costInputs = (await sources.costInputs.load()).read(k.events);
    const carrierLines = carriers.map((partyId) => {
      const r = carrierReview({
        partyId, quarter: fyQuarterOf(k.now), ships, invoices: k.invoices, tenders: k.tenders,
        exceptions: k.exceptions, claims: k.claims, cards: k.rateCards,
        market: { series: market.series, settings: market.settings },
        costInputs, actions,
      });
      return `${r.name}: ${r.legs} legs delivered this quarter${r.onTime.value != null ? `, on time ${r.onTime.value.toFixed(0)}% (${r.onTime.k} of ${r.onTime.n})` : ', on-time not measured yet'} (carrier review pack).`;
    });
    const inPlace = CONTROLS.filter((c) => c.status === 'in place').length;
    const md = qbrPack({
      view: chosen, quarterLabel: q.label, serviceMd,
      valueLines: value.lines.map((l) => ({ title: l.title, headline: l.headline, basis: l.basis })),
      carrierLines,
      securityLines: [`Security pack available on request: ${inPlace} of ${CONTROLS.length} controls in place, the rest stated honestly with what they need.`],
      simulated: k.workspace === 'sandbox',
    });
    setPack(md);
    const latestQbr = chosen.reviews.find((r) => r.kind === 'qbr');
    const review = latestQbr
      ? { ...latestQbr, packAt: k.now }
      : { id: `qbr-${clientId}-${q.label}`, clientId, kind: 'qbr' as const, heldAt: k.now, decisions: [], packAt: k.now, ...sim };
    await k.record({ type: 'CLIENT_REVIEW_SET', review }, 'client-life', `${review.id}:pack:${Date.now()}`);
    setMsg(`QBR pack generated for ${chosen.name} (${q.label}) from the contract review, value report, carrier reviews and security pack. Nothing was sent: download it and share it yourself.`);
  };

  if (!chosen) return <div className="p-4 text-[12.5px]">No clients yet.</div>;
  const overdue = views.flatMap((v) => v.due.filter((d) => d.overdueDays > 0).map((d) => ({ v, d })));
  const pending = views.flatMap((v) => v.changes.filter((c) => c.status === 'proposed').map((c) => ({ v, c })));

  return (
    <div className="scroll-y h-full text-body">
      <PageHead
        title="Client lifecycle"
        sub={
          <>
            <Intro className="" more={<>Each client moves solution design → proposal and tender → contract → implementation (go-live checklist, data and connectors, hypercare with daily KPIs) → run → quarterly business reviews → renewal or exit. Steering, operational and QBR cadences flag overdue governance; change requests carry impact and approval; improvement commitments are tracked to delivery; health names its drivers.</>}>
              Each client from solution design to renewal or exit, with what is due next.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">You are in the sandbox: practice data only.</div>}
          </>
        }
      />
      <div className="px-5 py-4">
      {msg && <p role="status" className="mt-2 rounded-[4px] border border-line bg-raise px-2 py-1.5">{msg}</p>}
      {k.canSimulate && (
        <div className="mt-2">
          <Btn kind="line" disabled={!canStage} title={canStage ? undefined : 'Needs an admin'} onClick={addPractice}>
            Add a practice client, design to run (sandbox)
          </Btn>
        </div>
      )}

      <div className="mt-3 grid gap-2 md:grid-cols-3">
        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Overdue governance">
          <h2 className="text-section font-semibold">Overdue governance ({overdue.length})</h2>
          {overdue.length === 0 ? <p className="mt-1 text-muted">No review is overdue.</p> : (
            <ul className="mt-1 space-y-1">
              {overdue.slice(0, 8).map(({ v, d }) => (
                <li key={`${v.clientId}-${d.kind}`}>
                  <button className="hover:underline" onClick={() => setSel(v.clientId)}>{v.name}</button>
                  <span className="block text-muted">{REVIEW_LABEL[d.kind]} due {day(d.dueAt)}, {d.overdueDays} days overdue</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Changes waiting">
          <h2 className="text-section font-semibold">Change requests waiting ({pending.length})</h2>
          {pending.length === 0 ? <p className="mt-1 text-muted">None waiting for a decision.</p> : (
            <ul className="mt-1 space-y-1">
              {pending.slice(0, 8).map(({ v, c }) => (
                <li key={c.id}>
                  <button className="hover:underline" onClick={() => setSel(v.clientId)}>{c.title}</button>
                  <span className="block text-muted">{v.name}{c.costInr != null ? ` · priced impact ${inr(c.costInr)}` : ' · impact not priced'}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="rounded-[4px] border border-line bg-raise p-3" aria-label="Clients by health">
          <h2 className="text-section font-semibold">Clients by health</h2>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={views.length} shown={shownViews.length} groupLabel="Client health queue" countTestId="clientlife-queue-count" className="mt-1" />
          {!shownViews.length && <p className="mt-1 text-muted">No clients in this queue.</p>}
          <ul className="mt-1 space-y-1">
            {shownViews.map((v) => (
              <li key={v.clientId}>
                <button className={cx('hover:underline', v.clientId === chosen.clientId && 'font-semibold')} onClick={() => { setSel(v.clientId); setPack(''); }}>
                  {v.name}
                </button>
                <span className="block text-muted">{STAGE_LABEL[v.stage]}{v.stageSource === 'contract' ? ' (from contract on file)' : v.stageSource === 'not started' ? ' (not started)' : ''} · health {v.health.score} of 100</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="mt-3 rounded-[4px] border border-line bg-raise p-3" aria-label={`${chosen.name} lifecycle`}>
        <h2 className="text-section font-semibold">{chosen.name}: {STAGE_LABEL[chosen.stage]}{chosen.daysInStage != null ? ` for ${chosen.daysInStage} days` : ''} · health {chosen.health.score} of 100</h2>
        <ol className="mt-2 flex flex-wrap gap-1" aria-label="Lifecycle stages">
          {CLIENT_STAGES.map((s) => (
            <li key={s} className={cx('rounded-[4px] border px-2 py-1', s === chosen.stage ? 'border-ink font-semibold' : 'border-line text-muted')}>
              {STAGE_LABEL[s]}
            </li>
          ))}
        </ol>
        <ul className="mt-2 space-y-0.5 text-muted">
          {chosen.health.drivers.map((d, i) => <li key={i}>{d.label}{d.points && i > 0 ? ` (${d.points > 0 ? '+' : ''}${d.points})` : ''}</li>)}
        </ul>
        {chosen.design && (
          <p className="mt-2 text-muted">
            Design baseline: {chosen.design.requirements} Network: {chosen.design.network}
            {chosen.design.costBaselineInr != null && ` Cost baseline ${inr(chosen.design.costBaselineInr)} a year (the client's own).`}
          </p>
        )}
        {chosen.history.length > 0 && (
          <p className="mt-1 text-muted">Stage history: {chosen.history.map((h) => `${STAGE_LABEL[h.stage]} ${day(h.at)}`).join(' → ')}</p>
        )}
        {chosen.renewal && <p className="mt-1 text-muted">Renewal: {chosen.renewal.state}, notice by {day(chosen.renewal.noticeBy)}.</p>}

        <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void moveStage(e.currentTarget); }}>
          <label className="grid gap-1">Move to stage
            <select name="stage" className={field} defaultValue={chosen.stage} aria-label="Move to stage">
              {CLIENT_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </select>
          </label>
          <label className="grid gap-1">Note<input name="note" className={field} placeholder="Why, in words" /></label>
          <label className="grid gap-1">Requirements (design)<input name="requirements" className={field} placeholder="What the client needs" /></label>
          <label className="grid gap-1">Network (design)<input name="network" className={field} placeholder="Places, lanes, modes" /></label>
          <label className="grid gap-1">Cost baseline ₹/yr<input name="costBaseline" type="number" min="0" className={field} /></label>
          <fieldset className="grid gap-1">
            <legend>Go-live checklist</legend>
            <div className="flex flex-wrap gap-2">
              {chosen.checklist.map((x) => (
                <label key={x.id} className="flex items-center gap-1">
                  <input type="checkbox" name={`check-${x.id}`} defaultChecked={x.done} /> {x.label}
                </label>
              ))}
            </div>
          </fieldset>
          <Btn kind="solid" disabled={!canStage} title={canStage ? undefined : 'Needs an admin'}>Record stage</Btn>
        </form>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          <div>
            <h3 className="font-semibold">Governance</h3>
            {chosen.due.length === 0
              ? <p className="mt-1 text-muted">Cadences start at hypercare: daily KPI reviews, then operational monthly, steering and QBR quarterly in run.</p>
              : <ul className="mt-1 space-y-1">{chosen.due.map((d) => (
                  <li key={d.kind}>{REVIEW_LABEL[d.kind]}: {d.lastAt ? `last ${day(d.lastAt)}, ` : 'none recorded, '}next due {day(d.dueAt)}{d.overdueDays ? ` — ${d.overdueDays} days overdue` : ''}</li>
                ))}</ul>}
            {chosen.reviews.length > 0 && (
              <ul className="mt-2 space-y-1 text-muted">
                {chosen.reviews.slice(0, 6).map((r) => (
                  <li key={r.id}>{REVIEW_LABEL[r.kind]} {day(r.heldAt)}{r.packAt ? ` · pack generated ${day(r.packAt)}` : ''}{r.decisions.length ? `: ${r.decisions.join('; ')}` : ''}</li>
                ))}
              </ul>
            )}
            <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void recordReview(e.currentTarget); }}>
              <label className="grid gap-1">Review
                <select name="kind" className={field} aria-label="Review kind">
                  {REVIEW_KINDS.map((r) => <option key={r} value={r}>{REVIEW_LABEL[r]}</option>)}
                </select>
              </label>
              <label className="grid gap-1">Held on<input name="heldAt" type="date" required className={field} /></label>
              <label className="grid gap-1">Decisions, one a line<textarea name="decisions" className={field} rows={2} /></label>
              <Btn kind="line" disabled={!canWrite}>Record review</Btn>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              <Btn kind="solid" disabled={!canWrite} onClick={() => void generateQbr()}>Generate QBR pack</Btn>
              <Btn kind="line" onClick={() => void saveFile(`${chosen.clientId.toLowerCase()}-handover-pack.md`, handoverPack({ view: chosen, simulated: k.workspace === 'sandbox' }), 'text/markdown').then(setMsg)}>
                Download exit handover pack
              </Btn>
              {pack && (
                <Btn kind="line" onClick={() => void saveFile(`${chosen.clientId.toLowerCase()}-qbr-${q.label}.md`, pack, 'text/markdown').then(setMsg)}>
                  Download QBR pack
                </Btn>
              )}
            </div>
            {pack && <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-[4px] border border-line p-3 text-[12px]">{pack}</pre>}
          </div>

          <div>
            <h3 className="font-semibold">Change requests</h3>
            {chosen.changes.length === 0 ? <p className="mt-1 text-muted">None yet.</p> : (
              <ul className="mt-1 space-y-2">
                {chosen.changes.map((c) => (
                  <li key={c.id}>
                    <span className="font-medium">{c.title}</span> — {c.status}
                    <span className="block text-muted">Impact: {c.impact}{c.costInr != null ? ` Priced at ${inr(c.costInr)}.` : ' Not priced.'}{c.slaImpact ? ` SLA: ${c.slaImpact}` : ''}</span>
                    {c.status === 'proposed' && (
                      <span className="mt-1 flex gap-2">
                        <Btn kind="solid" disabled={!canDecide} title={canDecide ? undefined : 'Needs an admin'} onClick={() => void decideChange(c.id, 'approved')}>Approve change</Btn>
                        <Btn kind="line" disabled={!canDecide} title={canDecide ? undefined : 'Needs an admin'} onClick={() => void decideChange(c.id, 'rejected')}>Reject</Btn>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void proposeChange(e.currentTarget); }}>
              <label className="grid gap-1">Change asked for<input name="title" required className={field} /></label>
              <label className="grid gap-1">Impact<input name="impact" required className={field} placeholder="Scope, service, systems" /></label>
              <label className="grid gap-1">Priced impact ₹<input name="costInr" type="number" min="0" className={field} /></label>
              <label className="grid gap-1">SLA impact<input name="slaImpact" className={field} /></label>
              <Btn kind="line" disabled={!canWrite}>Propose change</Btn>
            </form>

            <h3 className="mt-4 font-semibold">Continuous-improvement commitments</h3>
            {chosen.commitments.length === 0 ? <p className="mt-1 text-muted">None committed.</p> : (
              <ul className="mt-1 space-y-1">
                {chosen.commitments.map((c) => (
                  <li key={c.id}>
                    {c.title} <span className="text-muted">({c.state}, due {day(c.dueAt)}{c.source ? `, committed at ${c.source}` : ''})</span>
                    {c.state !== 'done' && (
                      <Btn kind="line" disabled={!canWrite} onClick={() => void k.record(
                        { type: 'CLIENT_CI_SET', commitment: { id: c.id, clientId: c.clientId, title: c.title, dueAt: c.dueAt, source: c.source, simulated: c.simulated, doneAt: k.now } },
                        'client-life', `${c.id}:done:${Date.now()}`).then(() => setMsg(`Commitment delivered: ${c.title}.`))}>
                        Mark delivered
                      </Btn>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void addCommitment(e.currentTarget); }}>
              <label className="grid gap-1">Commitment<input name="title" required className={field} /></label>
              <label className="grid gap-1">Due<input name="dueAt" type="date" required className={field} /></label>
              <label className="grid gap-1">Committed at<input name="source" className={field} placeholder="the QBR, steering…" /></label>
              <Btn kind="line" disabled={!canWrite}>Track commitment</Btn>
            </form>
          </div>
        </div>
      </section>
      </div>
    </div>
  );
}
