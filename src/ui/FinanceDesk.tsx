// Freight audit → Finance desk (#1183): what the ops room's Finance desk proposes for each carrier invoice, and every
// dispute followed to its credit note. The judgement is kernel/financeaudit.ts, the modes, limits and record are the
// agents' own (kernel/agents). A shadow answer is never shown before a person has decided. Loads when its tab is opened.
import { useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PARTY } from '@/kernel/ref';
import { CHARGE_LABEL, DEFAULT_TOLERANCES, TOL_CODES, money, projectTolerances, toleranceEvent, withArchived, type ChargeCode, type InvoiceState, type Tolerances } from '@/kernel/audit';
import { projectRecoveries } from '@/kernel/recovery';
import { projectEua } from '@/kernel/eucarbon';
import { STEP_LABEL, STEP_ORDER, filterFinanceSteps, financeProposals, followed, projectThreads, replyEvent, simulatedReply, type FinanceState, type FinanceStep, type FinanceStepQueue, type Letter, type Thread } from '@/kernel/financeaudit';
import { aloneToday, comparedCases, isStopped, limitsOf, modeOf, projectAgents, waitingFor, type BookedProposal } from '@/kernel/agents/book';
import { DUTIES } from '@/kernel/agents/registry';
import { MODE_LABEL } from '@/kernel/agents/contract';
import { Btn, cx, Empty, Intro, PageHead, SectionHead, Stat } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day, rel } from './format';

const DUTY = 'finance.audit' as const;
const inr = (v: number) => money(Math.round(v), 'INR');
const nameOf = (id: string) => PARTY[id]?.name ?? id;
const stepOf = (p: BookedProposal) => (p.params?.step ?? 'escalate') as FinanceStep;

export function FinanceDesk() {
  const k = useKernel();
  const book = useMemo(() => projectAgents(k.events), [k.events]);
  const st = useMemo<FinanceState>(
    () => ({ invoices: k.invoices, ledger: projectRecoveries(k.events, 0), threads: projectThreads(k.events), ships: withArchived(k.shipments, k.archived), cards: k.rateCards, contractFor: k.contractFor, gates: k.dockGates, euaPrices: projectEua(k.events), sandbox: k.workspace !== 'live' }),
    [k.events, k.invoices, k.shipments, k.archived, k.rateCards, k.contractFor, k.dockGates, k.workspace],
  );
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [queue, setQueue] = useState<FinanceStepQueue>('all');
  const mode = modeOf(book, DUTY);
  const stopped = isStopped(book, DUTY);
  const waiting = waitingFor(book, DUTY).sort((a, b) => STEP_ORDER.indexOf(stepOf(a)) - STEP_ORDER.indexOf(stepOf(b)) || (b.moneyInr ?? 0) - (a.moneyInr ?? 0) || a.id.localeCompare(b.id));
  const detail = useRef<HTMLDivElement>(null);
  const pick = (id: string) => {
    setSel(id);
    // on a phone the detail sits below the list
    if (window.innerWidth < 768) requestAnimationFrame(() => detail.current?.scrollIntoView({ block: 'start' }));
  };
  const partyOf = (p: BookedProposal) => nameOf(k.invoices.find((i) => i.id === p.target.id)?.partyId ?? '');
  const queueOptions: readonly QueueOption<FinanceStepQueue>[] = [
    ['attention', 'Needs attention', 'Queue: finance steps needing a look', filterFinanceSteps(waiting.map((p) => ({ id: p.id, step: stepOf(p) })), 'attention').length],
    ['judgement', 'Needs judgement', 'Queue: finance steps needing judgement', filterFinanceSteps(waiting.map((p) => ({ id: p.id, step: stepOf(p) })), 'judgement').length],
    ['credit', 'Credit coming back', 'Queue: finance steps following a credit back', filterFinanceSteps(waiting.map((p) => ({ id: p.id, step: stepOf(p) })), 'credit').length],
    ['asking', 'Asking the carrier', 'Queue: finance steps asking or chasing the carrier', filterFinanceSteps(waiting.map((p) => ({ id: p.id, step: stepOf(p) })), 'asking').length],
    ['approve', 'Approve to pay', 'Queue: finance steps approving an invoice to pay', filterFinanceSteps(waiting.map((p) => ({ id: p.id, step: stepOf(p) })), 'approve').length],
    ['all', 'All steps', 'Queue: every finance step waiting', filterFinanceSteps(waiting.map((p) => ({ id: p.id, step: stepOf(p) })), 'all').length],
  ];
  const shownIds = new Set(filterFinanceSteps(waiting.map((p) => ({ id: p.id, step: stepOf(p) })), queue).map((x) => x.id));
  const shown = queueShown(waiting, waiting.filter((p) => shownIds.has(p.id)), queueOptions.map((o) => o[3]));
  const cur = shown.find((p) => p.id === sel) ?? shown[0];
  const followedInvoices = k.invoices.filter((i) => i.dispute || st.threads.get(i.id)?.asked.length).sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || (b.dispute?.at ?? 0) - (a.dispute?.at ?? 0));
  const open = followedInvoices.filter((i) => !isDone(i)).length;
  const lim = limitsOf(book, DUTY);
  const today = aloneToday(book, DUTY, k.now);
  const seen = comparedCases(book, DUTY);
  const act = async (fn: () => Promise<string>) => {
    setBusy(true);
    setMsg(null);
    try {
      setMsg({ ok: true, t: await fn() });
    } catch (e) {
      setMsg({ ok: false, t: e instanceof Error ? e.message : 'That did not work.' });
    } finally {
      setBusy(false);
    }
  };
  const look = () =>
    act(async () => {
      const r = await k.runAgents([DUTY]);
      if (mode === 'shadow') return 'Finance has looked. Its answers stay hidden until you have decided.';
      return `${r.waiting} waiting for a person${r.alone ? `, ${r.alone} approved inside the limit` : ''}.`;
    });
  const watching = mode === 'shadow' || mode === 'off' || stopped;
  const title = stopped ? 'Finance is stopped' : mode === 'off' ? 'Finance is off' : mode === 'shadow' ? 'Finance is watching how you decide' : waiting.length ? `${waiting.length} invoice step${waiting.length === 1 ? '' : 's'} for you to decide` : 'Nothing from Finance waits for you';
  return (
    <div data-testid="finance-desk">
      <PageHead title={title} sub="Finance checks each carrier invoice against its contract, and follows a dispute until the credit note is matched.">
        {mode === 'shadow' && !stopped && k.can('AGENT_MODE_SET') && (
          <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => act(async () => { await k.setAgentMode(DUTY, 'propose'); await k.runAgents([DUTY]); return 'Finance now proposes. A person decides each step.'; })}>
            Let it propose
          </Btn>
        )}
        <Btn kind={watching ? 'line' : 'solid'} busy={busy} disabled={busy || !k.canWrite || mode === 'off' || stopped} onClick={look}>
          Check the invoices now
        </Btn>
      </PageHead>
      <div className="stat-row border-b border-line bg-panel">
        <Stat label="Waiting for a person" value={watching ? '—' : waiting.length} sub={`Mode: ${stopped ? 'stopped' : MODE_LABEL[mode].toLowerCase()}`} />
        <Stat label="Disputes and questions open" value={open} sub={`${followedInvoices.length - open} finished`} />
        <Stat label="Approved alone, last 24 hours" value={today.n} sub={lim.perDay ? `${inr(today.inr)} of ${inr(lim.perDayInr)} a day, up to ${inr(lim.perActionInr)} each` : 'No limit is set, so none'} />
      </div>
      <div className="px-5 pt-2">
        <Intro more={<p>It approves only an invoice whose every line matches. It disputes a line above the contract with the contract’s own words, asks about a line it cannot prove, and hands you anything unclear. It approves alone only inside a limit an admin sets, and only after a good record. Limits start at zero. How close a line must be to match is set by an admin, at the foot of this screen.</p>}>
          Nothing is sent to a carrier from here: you copy the message and send it.{k.workspace !== 'live' && <b className="font-medium text-amber"> Sandbox: invoices and replies are simulated.</b>}
        </Intro>
        {msg && <p role="status" className={cx('mt-1 text-body', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</p>}
      </div>

      {watching ? (
        <section>
          <SectionHead title="How it compares with your decisions" note={seen.length ? `Agreed on ${seen.filter((p) => p.compared!.agreed).length} of ${seen.length}` : undefined} />
          {seen.length ? (
            <ul className="border-t border-line">
              {seen.slice(-8).reverse().map((p) => (
                <li key={p.id} className="flex flex-wrap gap-x-4 gap-y-0.5 border-b border-line2 px-5 py-2 text-body">
                  <span className={cx('w-20 font-medium', p.compared!.agreed ? 'text-ok' : 'text-amber')}>{p.compared!.agreed ? 'Agreed' : 'Differed'}</span>
                  <span className="min-w-0 flex-1 basis-60">{p.title}</span>
                  <span className="text-muted">You: {p.compared!.did}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 pb-3 text-body text-muted">Decide invoices as usual. Once you have, Finance’s own answer to each appears here beside yours.</p>
          )}
        </section>
      ) : waiting.length ? (
        <>
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={waiting.length} shown={shown.length} groupLabel="Finance steps queue" countTestId="finance-queue-count" className="px-5 pt-3" />
        {!shown.length && <p className="px-5 py-2 text-[12.5px] text-muted">No steps in this queue.</p>}
        <section className="mt-3 grid grid-cols-1 border-t border-line md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
          <ul className="scroll-y max-h-[320px] border-b border-line md:max-h-[560px] md:border-b-0 md:border-r" aria-label="Steps waiting">
            {shown.map((p) => (
              <li key={p.id}>
                <button onClick={() => pick(p.id)} aria-pressed={p.id === cur?.id} className={cx('w-full border-b border-line2 px-5 py-2 text-left hover:bg-hover', p.id === cur?.id && 'bg-sel')}>
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-body">
                    <span className="font-medium">{STEP_LABEL[stepOf(p)]}</span>
                    <span className="mono text-small text-muted">{p.target.ref}</span>
                  </span>
                  <span className="flex justify-between gap-x-3 text-small text-muted">
                    <span className="min-w-0 truncate">{partyOf(p)}</span>
                    <span className="tnum shrink-0">{p.moneyInr ? `${inr(p.moneyInr)} to pay` : Number(p.params?.creditAsked) > 0 ? `${money(Number(p.params!.creditAsked), (p.params!.ccy ?? 'INR') as InvoiceState['ccy'])} asked back` : ''}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div ref={detail} className="min-w-0">{cur && <Decide key={cur.id} p={cur} letter={financeProposals(st, k.now).find((x) => x.id === cur.key)?.letter} busy={busy} act={act} />}</div>
        </section>
        </>
      ) : (
        <p className="px-5 py-3 text-body text-muted">Every invoice is decided, held for its delivery proof, or waiting on the carrier.</p>
      )}

      <section className="pb-6">
        <SectionHead title="Followed until the money is back" note={followedInvoices.length ? `${followedInvoices.length} invoice${followedInvoices.length === 1 ? '' : 's'}` : undefined} />
        {followedInvoices.length ? (
          <ul className="border-t border-line">
            {followedInvoices.slice(0, 30).map((i) => (
              <Followed key={i.id} inv={i} st={st} />
            ))}
          </ul>
        ) : (
          <Empty title="No dispute to follow yet">
            <p>Dispute a line on the Invoices tab, or approve a dispute Finance proposes. It appears here with each stage up to the credit note.</p>
          </Empty>
        )}
      </section>
      <Tolerance act={act} busy={busy} />
    </div>
  );
}
const isDone = (i: InvoiceState) => i.status === 'Approved' || i.status === 'Exported';

function Decide({ p, letter, busy, act }: { p: BookedProposal; letter?: Letter; busy: boolean; act: (fn: () => Promise<string>) => Promise<void> }) {
  const k = useKernel();
  const [why, setWhy] = useState('');
  const step = stepOf(p);
  const asked = Number(p.params?.creditAsked ?? 0);
  const ccy = (p.params?.ccy ?? 'INR') as InvoiceState['ccy'];
  const effects = DUTIES[DUTY].actions[p.action]?.effects ?? [];
  const mayApprove = effects.length > 0 && effects.every((t) => k.can(t));
  return (
    <div className="min-w-0 px-5 py-3 text-body" data-testid="finance-proposal">
      <h3 className="text-section font-semibold">{p.title}</h3>
      <p className="mt-0.5 text-muted">{p.words ?? p.reason}</p>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
        {!!p.moneyInr && <span>To pay <b className="tnum font-semibold">{inr(p.moneyInr)}</b></span>}
        {asked > 0 && <span>{step === 'settle' ? 'Credit' : 'Asked back'} <b className="tnum font-semibold">{money(asked, ccy)}</b></span>}
      </div>
      <h4 className="mt-3 font-medium">What it rests on</h4>
      <ul className="list-disc space-y-0.5 pl-5 text-muted">
        {p.evidence.map((e, i) => (
          <li key={i} className="break-words">{e.text}</li>
        ))}
      </ul>
      {letter && <Message letter={letter} label="Message to the carrier" />}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {effects.length > 0 ? (
          <Btn kind="solid" disabled={busy || !mayApprove || !k.canWrite} title={mayApprove ? undefined : 'Approving a payment needs an admin'} onClick={() => act(async () => { await k.decideAgent(p.id, 'approved'); return letter ? 'Recorded. Copy the message below and send it to the carrier.' : 'Done and recorded.'; })}>
            {STEP_LABEL[step]}
          </Btn>
        ) : (
          <span className="text-muted">Decide this one on the invoice, or on its case under Recoveries.</span>
        )}
        <label className="flex min-w-0 flex-1 basis-52 items-center gap-2">
          <span className="sr-only">Reason for turning it down</span>
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Reason, if you turn it down" className="h-8 w-full rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body" />
        </label>
        <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => act(async () => { await k.decideAgent(p.id, effects.length ? 'refused' : 'changed', why || undefined); return effects.length ? 'Turned down.' : 'Marked as handled by you.'; })}>
          {effects.length ? 'Turn down' : 'I have handled it'}
        </Btn>
      </div>
    </div>
  );
}

function Message({ letter, label }: { letter: Letter; label: string }) {
  const [copied, setCopied] = useState('');
  return (
    <details className="mt-3 rounded-card border border-line bg-raise">
      <summary className="cursor-pointer px-3 py-2 text-body font-medium">{label}</summary>
      <div className="border-t border-line px-3 py-2">
        <div className="font-medium">{letter.subject}</div>
        <pre className="scroll-y mt-1 max-h-72 whitespace-pre-wrap break-words font-sans text-body text-muted">{letter.body}</pre>
        <div className="mt-2 flex items-center gap-2">
          <Btn kind="line" onClick={async () => { try { await navigator.clipboard.writeText(`${letter.subject}\n\n${letter.body}`); setCopied('Copied'); } catch { setCopied('Copying is blocked here: select the text instead.'); } }}>
            Copy
          </Btn>
          <span role="status" className="text-small text-muted">{copied}</span>
        </div>
      </div>
    </details>
  );
}

function Followed({ inv, st }: { inv: InvoiceState; st: FinanceState }) {
  const k = useKernel();
  const t: Thread | undefined = st.threads.get(inv.id);
  const stages = inv.dispute ? followed(inv, st.ledger, t) : [{ label: 'Received', at: inv.receivedAt }, { label: 'Asked', at: t?.asked[0]?.at }, { label: 'Carrier replied', at: t?.replies[0]?.at }];
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const last = t?.replies[t.replies.length - 1];
  const letter = t?.counters[t.counters.length - 1]?.letter ?? inv.dispute?.letter ?? t?.asked[t.asked.length - 1]?.letter;
  const next = k.canSimulate ? simulatedReply(inv, st) : null;
  const sim = next && !t?.replies.some((r) => r.text === next.trim()) ? next : null; // it has said that already
  const save = async (body: string, simulated = false) => {
    setErr('');
    try {
      await k.writeRaw(replyEvent(inv, body, k.me, Date.now(), simulated));
      setText('');
      setOpen(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'That did not work.');
    }
  };
  return (
    <li className="border-b border-line2 px-5 py-3 text-body" data-testid="finance-followed">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span>
          <span className="font-medium">{nameOf(inv.partyId)}</span> <span className="mono text-small text-muted">{inv.number}</span>
        </span>
        <span className="text-small text-muted">{isDone(inv) ? `Approved for ${money(inv.approvedAmount ?? 0, inv.ccy)}${inv.credit ? ` after a credit of ${money(inv.credit, inv.ccy)}` : ''}` : inv.dispute ? `${money(inv.dispute.amount, inv.ccy)} in dispute` : 'Question asked'}</span>
      </div>
      <ol className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5" aria-label={`Stages of ${inv.number}`}>
        {stages.map((s) => (
          <li key={s.label} className={cx('text-small', s.at == null ? 'text-faint' : 'text-ink')}>
            <span className="flex items-center gap-1.5">
              <i aria-hidden="true" className={cx('h-2 w-2 shrink-0 rounded-full border', s.at == null ? 'border-current' : 'border-ok bg-ok')} />
              {s.label}
            </span>
            <span className="block pl-3.5 text-muted">{s.at == null ? 'not yet' : `${day(s.at)}${'detail' in s && s.detail ? `, ${s.detail}` : ''}`}</span>
          </li>
        ))}
      </ol>
      {last && <p className="mt-2 whitespace-pre-line break-words border-l-2 border-line pl-3 text-muted">{last.text.slice(0, 400)}<span className="block text-small">Received {rel(last.at, k.now)}{last.simulated ? ', simulated' : ''}</span></p>}
      {letter && <Message letter={letter} label="Our last message" />}
      {!isDone(inv) && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Btn kind="line" disabled={!k.canWrite} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Add the carrier’s reply'}</Btn>
          {sim && <Btn disabled={!k.canWrite} onClick={() => save(sim, true)}>Simulate a reply</Btn>}
        </div>
      )}
      {open && (
        <form className="mt-2" onSubmit={(e) => { e.preventDefault(); void save(text); }}>
          <label className="block text-small text-muted" htmlFor={`reply-${inv.id}`}>Paste what the carrier wrote. It is kept with the invoice, and read by rules.</label>
          <textarea id={`reply-${inv.id}`} rows={4} value={text} onChange={(e) => setText(e.target.value)} className="mt-1 w-full rounded-control border border-line bg-raise px-2 py-1.5 text-[16px] sm:text-body" />
          <Btn kind="solid" type="submit" disabled={text.trim().length < 3}>Save the reply</Btn>
        </form>
      )}
      {err && <p role="alert" className="mt-1 text-small text-red">{err}</p>}
    </li>
  );
}

/** How far a billed line may sit from the contract (#1219): who set it, and an admin's form. */
function Tolerance({ act, busy }: { act: (fn: () => Promise<string>) => Promise<void>; busy: boolean }) {
  const k = useKernel();
  const set = useMemo(() => projectTolerances(k.events), [k.events]);
  const last = set[set.length - 1];
  const now = (c: ChargeCode) => last?.tolerances[c] ?? DEFAULT_TOLERANCES[c];
  const [form, setForm] = useState<Record<string, { pct: string; abs: string }> | null>(null);
  const admin = k.can('AUDIT_TOLERANCE_SET') && k.canWrite;
  const edit = () => setForm(Object.fromEntries(TOL_CODES().map((c) => [c, { pct: String(+(now(c).pct * 100).toFixed(2)), abs: String(now(c).absInr) }])));
  const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
  const save = () =>
    act(async () => {
      const t: Tolerances = Object.fromEntries(TOL_CODES().map((c) => [c, { pct: +(num(form![c].pct) / 100).toFixed(6), absInr: num(form![c].abs) }]));
      await k.record({ ...toleranceEvent(t, k.can('AUDIT_TOLERANCE_SET')) }, 'audit', `tolerance:${Date.now()}`);
      setForm(null);
      return 'Tolerances saved. Open invoices are judged on them now; decided ones keep the ones they were decided on.';
    });
  const field = 'h-8 w-20 rounded-control border border-line bg-raise px-2 text-right text-[16px] tnum sm:text-body';
  return (
    <section className="border-t border-line pb-6" data-testid="audit-tolerance">
      <SectionHead title="How close a line must be to match" note={last ? `Set by ${k.nameOf(last.by)}, ${day(last.at)}` : 'As built in: nobody has changed them'} />
      <p className="px-5 text-body text-muted">A billed line matches when it is within the percentage or the fixed amount, whichever is larger. The fixed amount never passes 5% of a line.</p>
      <div className="scroll-x mt-2 px-5">
        <table className="w-full max-w-[560px] text-body">
          <thead>
            <tr className="border-b border-line text-left text-small text-muted">
              <th className="py-1.5 font-medium">Charge</th>
              <th className="py-1.5 text-right font-medium">Within, %</th>
              <th className="py-1.5 text-right font-medium">Or within, ₹</th>
            </tr>
          </thead>
          <tbody>
            {TOL_CODES().map((c) => (
              <tr key={c} className="border-b border-line2">
                <td className="py-1.5 pr-3">{CHARGE_LABEL[c]}</td>
                {form ? (
                  <>
                    <td className="py-1 text-right"><input aria-label={`${CHARGE_LABEL[c]}, percent`} inputMode="decimal" className={field} value={form[c].pct} onChange={(e) => setForm({ ...form, [c]: { ...form[c], pct: e.target.value } })} /></td>
                    <td className="py-1 text-right"><input aria-label={`${CHARGE_LABEL[c]}, rupees`} inputMode="decimal" className={field} value={form[c].abs} onChange={(e) => setForm({ ...form, [c]: { ...form[c], abs: e.target.value } })} /></td>
                  </>
                ) : (
                  <>
                    <td className="tnum py-1.5 text-right">{+(now(c).pct * 100).toFixed(2)}</td>
                    <td className="tnum py-1.5 text-right">{now(c).absInr.toLocaleString('en-IN')}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 px-5">
        {form ? (
          <>
            <Btn kind="solid" disabled={busy} onClick={save}>Save the tolerances</Btn>
            <Btn onClick={() => setForm(null)}>Cancel</Btn>
          </>
        ) : (
          <Btn kind="line" disabled={!admin} title={admin ? undefined : 'Only an admin can change these'} onClick={edit}>Change</Btn>
        )}
      </div>
    </section>
  );
}
