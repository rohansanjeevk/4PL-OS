// Freight audit → Recoveries (#566): the recovery ledger, ageing and chases, the gainshare statement per client and
// month with the share invoice, and the value view. Loads when its tab is opened.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, PARTIES, PARTY } from '@/kernel/ref';
import { conv } from '@/kernel/audit';
import type { Ccy } from '@/kernel/orders';
import { projectPay } from '@/kernel/payables';
import {
  AGE_BUCKETS,
  HOW_LABEL,
  STATUS_LABEL,
  CARRIER_RIGHT,
  NO_CREDIT_REF,
  ageDays,
  ageing,
  candidates,
  caseErrors,
  caseFromClaim,
  casesFromInvoice,
  chaseDraft,
  chaseDue,
  clientStatement,
  filterRecoveries,
  gainshareStatement,
  isOpen,
  monthKey,
  monthBounds,
  prevention,
  projectRecoveries,
  realiseErrors,
  recoveryTypes,
  shareInvoiceLines,
  termsAt,
  termsEvent,
  typeLabel,
  type GainshareTerms,
  type RealiseHow,
  type RecoveryCase,
  type RecoveryQueue,
  type RecoveryState,
  shareStatementEvent,
  shareStatementKey,
  sharedStatements,
} from '@/kernel/recovery';
import { OTHER_DEFINITIONS, recoveryRate, recoveryRealised, recoveryTime } from '@/kernel/metrics';
import { hash } from '@/kernel/ids';
import { projectTaxMarkets, taxLabelFor } from '@/kernel/taxmarkets';
import { Btn, cx, Empty, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';
import { Findings } from './RecoveryFindings';
import { RecoveryFlow } from './RecoveryFlow';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct = (v: number | null, d = 1) => (v == null ? '—' : `${(v * 100).toFixed(d)}%`);
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const TONE: Record<string, string> = { raised: 'text-ink', acknowledged: 'text-ai', agreed: 'text-ai', realised: 'text-ok', rejected: 'text-red', 'written-off': 'text-faint' };
type Tab = 'ledger' | 'flow' | 'findings' | 'chase' | 'statement' | 'value';

function useRecoveries() {
  const k = useKernel();
  const ledger = useMemo(() => projectRecoveries(k.events, k.now), [k.events, k.now]);
  const ships = useMemo(() => new Map([...k.archived, ...k.shipments]), [k.archived, k.shipments]);
  const prev = useMemo(() => prevention(k.invoices, ships, ledger), [k.invoices, ships, ledger]);
  return { k, ledger, ships, prev };
}

/** The recovery ledger and gainshare: what was asked back from carriers, what came back, and the share billed. */
export function Recoveries() {
  const { k, ledger } = useRecoveries();
  const [tab, setTab] = useState<Tab>('ledger');
  const [wanted, setWanted] = useState<string | null>(null);
  const open = ledger.cases.filter(isOpen);
  const due = open.filter((c) => chaseDue(c, k.now)).length;
  const sim = k.workspace === 'sandbox';
  return (
    <div className="flex h-full flex-col" data-testid="recoveries">
      <PageHead title={open.length ? `${inr(ageing(ledger.cases, k.now).reduce((a, r) => a + r.total, 0))} asked back from carriers` : 'Nothing asked back from carriers'} sub={`${open.length} open case${open.length === 1 ? '' : 's'}${due ? `, ${due} due a chase` : ''}. Only money that comes back counts as recovered.`}>
        {k.canSimulate && (
          <Btn kind="line" onClick={() => k.addPracticeRecoveries().catch(() => {})} disabled={!k.canWrite}>
            Add practice recoveries
          </Btn>
        )}
      </PageHead>
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-5 py-2">
        {(
          [
            ['ledger', `Ledger (${open.length} open)`],
            ['flow', 'Where it went'],
            ['findings', 'Findings'],
            ['chase', `Ageing and chases${due ? ` (${due} due)` : ''}`],
            ['statement', 'Gainshare statement'],
            ['value', 'Value'],
          ] as [Tab, string][]
        ).map(([t, l]) => (
          <button key={t} aria-pressed={tab === t} onClick={() => (setTab(t), setWanted(null))} className={cx('h-[26px] rounded-[4px] px-2.5 text-[12px]', tab === t ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {l}
          </button>
        ))}
      </div>
      {sim && <p className="border-b border-line bg-amberbg px-5 py-1.5 text-[12px] text-amber">Sandbox: these recoveries, invoices and claims are simulated. Practice cases are marked as such.</p>}
      <div className="scroll-y min-h-0 flex-1">
        {tab === 'ledger' && <Ledger start={wanted} />}
        {tab === 'flow' && <RecoveryFlow cases={ledger.cases} onOpen={(id) => (setWanted(id), setTab('ledger'))} />}
        {tab === 'findings' && <Findings />}
        {tab === 'chase' && <Chase />}
        {tab === 'statement' && <Statement />}
        {tab === 'value' && <Value />}
      </div>
    </div>
  );
}

function Ledger({ start }: { start: string | null }) {
  const { k, ledger, ships } = useRecoveries();
  const [sel, setSel] = useState<string | null>(start);
  const [show, setShow] = useState<RecoveryQueue>(start ? 'all' : 'open');
  const [msg, setMsg] = useState('');
  const cand = useMemo(() => candidates(k.invoices, k.claims, ships, ledger), [k.invoices, k.claims, ships, ledger]);
  const queueOptions: readonly QueueOption<RecoveryQueue>[] = ([
    ['open', 'Open', 'Queue: open recovery cases'],
    ['due', 'Due a chase', 'Queue: recovery cases due a chase'],
    ['finished', 'Finished', 'Queue: finished recovery cases'],
    ['all', 'All', 'Queue: every recovery case'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterRecoveries(ledger.cases, v, k.now).length]);
  const list = queueShown(ledger.cases, filterRecoveries(ledger.cases, show, k.now), queueOptions.map((o) => o[3]));
  const c = ledger.byId.get(sel ?? '') ?? list[0];
  const raise = async (cs: RecoveryCase[]) => {
    for (const x of cs) await k.record({ type: 'RECOVERY_RAISED', case: x }, 'recovery', `${x.id}:raise`);
    setMsg(`${cs.length} case${cs.length === 1 ? '' : 's'} raised.`);
  };
  return (
    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <div className="border-r border-line">
        {(cand.invoices.length > 0 || cand.claims.length > 0) && (
          <div className="border-b border-line px-5 py-2 text-[12.5px]">
            <div className="mb-1 font-medium">Ready to open</div>
            <ul className="space-y-1">
              {cand.invoices.slice(0, 6).map((i) => {
                const cs = casesFromInvoice(i, ships, ledger);
                return (
                  <li key={i.id} className="flex items-center justify-between gap-3">
                    <span>
                      Invoice {i.number}, {PARTY[i.partyId]?.name ?? i.partyId}: {cs.map((x) => `${typeLabel(x.type).toLowerCase()} ${inr(x.amountInr)}`).join(', ')}
                      {i.status === 'Disputed' ? ' (disputed)' : ''}
                    </span>
                    <Btn kind="line" className="shrink-0" disabled={!k.can('RECOVERY_RAISED')} onClick={() => raise(cs)}>
                      Open case
                    </Btn>
                  </li>
                );
              })}
              {cand.claims.slice(0, 6).map((cl) => {
                const x = caseFromClaim(cl, ledger);
                return (
                  x && (
                    <li key={cl.id} className="flex items-center justify-between gap-3">
                      <span>
                        Claim on {cl.ref}, {PARTY[cl.partyId]?.name ?? cl.partyId}: {inr(cl.amountInr)}
                      </span>
                      <Btn kind="line" disabled={!k.can('RECOVERY_RAISED')} onClick={() => raise([x])}>
                        Open case
                      </Btn>
                    </li>
                  )
                );
              })}
            </ul>
          </div>
        )}
        <ByHand onRaise={(x) => raise([x])} />
        {msg && <p className="px-5 py-1 text-small text-ok">{msg}</p>}
        <div className="border-b border-line px-5 py-2">
          <QueueFilter options={queueOptions} value={show} onChange={setShow} total={ledger.cases.length} shown={list.length} groupLabel="Show recovery cases" className="" />
        </div>
        {!list.length ? (
          <Empty title={ledger.cases.length ? 'Nothing in this queue' : 'No recovery cases'}>
            <p>Open a case from a flagged carrier invoice or a claim above, or by hand. Only money that actually comes back (a credit note, a deduction from a payment run, or a refund) counts as recovered.</p>
          </Empty>
        ) : (
          <ul>
            {list.map((x) => (
              <li key={x.id}>
                <button onClick={() => setSel(x.id)} className={cx('w-full border-b border-line2 px-5 py-2 text-left hover:bg-hover', c?.id === x.id && 'bg-sel')}>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-medium">{typeLabel(x.type)}</span>
                    <span className="mono text-[12px] text-muted">{x.ref ?? x.id}</span>
                    {x.simulated && <span className="text-[11px] text-amber">practice</span>}
                    <span className={cx('ml-auto text-[12px]', TONE[x.status])}>{statusOf(x)}</span>
                  </div>
                  <div className="flex gap-2 text-[12px] text-muted">
                    <span>{PARTY[x.partyId]?.name ?? x.partyId}</span>
                    <span>{x.clientId ? (CLIENT[x.clientId]?.short ?? x.clientId) : 'no client'}</span>
                    <span className="tnum ml-auto">
                      {inr(x.amountInr)} asked{x.status === 'realised' ? `, ${inr(x.realisedInr)} back` : ''}
                    </span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="px-5 py-3">{c ? <CaseDetail c={c} /> : null}</div>
    </div>
  );
}

function ByHand({ onRaise }: { onRaise: (c: RecoveryCase) => void }) {
  const k = useKernel();
  const [openForm, setOpen] = useState(false);
  const [f, setF] = useState({ type: 'service-failure', partyId: PARTIES[0]?.id ?? '', clientId: CLIENTS[0]?.id ?? '', ccy: 'INR' as Ccy, amount: '', description: '', evidence: '' });
  const [err, setErr] = useState<string[]>([]);
  if (!openForm)
    return (
      <div className="border-b border-line px-5 py-2">
        <Btn kind="line" disabled={!k.can('RECOVERY_RAISED')} onClick={() => setOpen(true)}>
          Raise a case by hand
        </Btn>
      </div>
    );
  const submit = () => {
    const amount = Number(f.amount);
    const c: RecoveryCase = {
      id: `RC${hash(`hand:${k.me}:${Date.now()}`).slice(0, 9).toUpperCase()}`,
      type: f.type,
      partyId: f.partyId,
      ...(f.clientId ? { clientId: f.clientId } : {}),
      ccy: f.ccy,
      amount,
      amountInr: Math.round(conv(amount, f.ccy, 'INR') * 100) / 100,
      description: f.description.trim(),
      evidence: f.evidence.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 20),
      source: { kind: 'manual' },
    };
    const e = caseErrors(c);
    setErr(e);
    if (e.length) return;
    onRaise(c);
    setOpen(false);
  };
  return (
    <div className="space-y-1.5 border-b border-line px-5 py-2 text-[12.5px]">
      <div className="flex flex-wrap gap-1.5">
        <select aria-label="Type" className={field} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          {recoveryTypes().map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <select aria-label="Carrier" className={field} value={f.partyId} onChange={(e) => setF({ ...f, partyId: e.target.value })}>
          {PARTIES.filter((p) => p.kind !== 'warehouse').map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select aria-label="Client" className={field} value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}>
          <option value="">No client</option>
          {CLIENTS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <input aria-label="Amount asked" className={cx(field, 'w-28')} placeholder="Amount" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <select aria-label="Currency" className={field} value={f.ccy} onChange={(e) => setF({ ...f, ccy: e.target.value as Ccy })}>
          {(['INR', 'USD', 'EUR'] as Ccy[]).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <input aria-label="What is asked back" className={cx(field, 'w-full')} placeholder="What is asked back" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <textarea aria-label="Evidence" className="w-full rounded-[4px] border border-line bg-raise p-2 text-[12.5px]" rows={3} placeholder="Evidence, one line each" value={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.value })} />
      {err.map((e) => (
        <p key={e} className="text-[12px] text-red">
          {e}
        </p>
      ))}
      <div className="flex gap-1">
        <Btn kind="solid" onClick={submit}>
          Raise case
        </Btn>
        <Btn onClick={() => setOpen(false)}>Cancel</Btn>
      </div>
    </div>
  );
}

const statusOf = (c: RecoveryState) => (c.settled && !c.settled.credit ? CARRIER_RIGHT : STATUS_LABEL[c.status]);
const num = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });

function CaseDetail({ c }: { c: RecoveryState }) {
  const k = useKernel();
  const pay = useMemo(() => projectPay(k.events, k.invoices, k.clientInvoices, k.now), [k.events, k.invoices, k.clientInvoices, k.now]);
  const runs = pay.runs.filter((r) => r.status === 'approved' && r.items.some((it) => k.invoices.find((i) => i.id === it.invoiceId)?.partyId === c.partyId));
  const [ref, setRef] = useState('');
  const [how, setHow] = useState<RealiseHow>('credit-note');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string[]>([]);
  const rec = (type: string, extra: Record<string, unknown>, key: string) => k.record({ type, caseId: c.id, ...extra }, 'recovery', `${c.id}:${key}`);
  const fx = c.amount > 0 ? c.amountInr / c.amount : 1;
  const realise = async () => {
    const amt = Number(amount || c.agreedAmount || c.amount);
    const e = realiseErrors(c, how, ref, amt);
    setErr(e);
    if (e.length) return;
    const run = how === 'deduction' ? runs.find((r) => r.number === ref.trim() || r.id === ref.trim()) : undefined;
    await rec('RECOVERY_REALISED', { how, ref: ref.trim(), amount: amt, amountInr: Math.round(conv(amt, c.ccy, 'INR') * 100) / 100, ...(run ? { runId: run.id } : {}) }, 'realise');
  };
  const open = isOpen(c);
  return (
    <div className="space-y-3 text-[12.5px]" data-testid="recovery-case">
      <div>
        <div className="text-[14px] font-semibold">
          {typeLabel(c.type)} · {PARTY[c.partyId]?.name ?? c.partyId}
        </div>
        <div className="text-muted">{c.description}</div>
        <div className="mt-1 text-muted">
          Asked {c.amount.toLocaleString('en-IN', { maximumFractionDigits: 2 })} {c.ccy} ({inr(c.amountInr)}) · raised {day(c.raisedAt)} · {ageDays(c, k.now)} days{c.carrierRef ? ` · carrier reference ${c.carrierRef}` : ''}
        </div>
        <div className={cx('mt-1 font-medium', TONE[c.status])}>
          {statusOf(c)}
          {c.status === 'agreed' && ` at ${c.agreedAmount?.toLocaleString('en-IN')} ${c.ccy}`}
          {c.status === 'realised' && `: ${inr(c.realisedInr)}, ${HOW_LABEL[c.how!].toLowerCase()}, ${c.realisedRef ? `reference ${c.realisedRef}` : NO_CREDIT_REF}, ${day(c.realisedAt!)}`}
          {c.note && c.note !== CARRIER_RIGHT && ` · ${c.note}`}
        </div>
        {c.settled && (
          <div className="text-muted" data-testid="case-settled">
            {c.settled.credit
              ? `Dispute settled by ${k.nameOf(c.settled.by)}, ${day(c.settled.at)}: ${num(c.settled.credit)} ${c.ccy} credited of ${num(c.settled.of)} asked${open ? `, ${c.settled.ref ? `credit note ${c.settled.ref}` : NO_CREDIT_REF}. This case is for the rest.` : '.'}`
              : `Dispute settled by ${k.nameOf(c.settled.by)}, ${day(c.settled.at)}: no credit, the bill was approved in full.`}
          </div>
        )}
        {c.nextChase != null && <div className={cx('text-[12px]', chaseDue(c, k.now) ? 'text-red' : 'text-muted')}>Next chase {day(c.nextChase)}</div>}
      </div>
      <div>
        <div className="font-medium">Evidence</div>
        <ul className="list-disc pl-5 text-muted">
          {c.evidence.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </div>
      {open && (
        <div className="space-y-2 border-t border-line pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <input aria-label="Carrier reference or note" className={cx(field, 'w-48')} placeholder="Carrier reference or note" value={note} onChange={(e) => setNote(e.target.value)} />
            {c.status === 'raised' && (
              <Btn kind="line" onClick={() => rec('RECOVERY_ACKNOWLEDGED', note.trim() ? { ref: note.trim() } : {}, 'ack')}>
                Acknowledged
              </Btn>
            )}
            {c.status !== 'agreed' && (
              <Btn kind="line" onClick={() => { const amt = Number(amount || c.amount); if (amt > 0 && amt <= c.amount) rec('RECOVERY_AGREED', { amount: amt, amountInr: Math.round(amt * fx * 100) / 100, ...(note.trim() ? { ref: note.trim() } : {}) }, 'agree'); }}>
                Agreed
              </Btn>
            )}
            <Btn kind="line" disabled={!note.trim()} onClick={() => rec('RECOVERY_REJECTED', { note: note.trim() }, 'reject')}>
              Rejected
            </Btn>
            <Btn kind="line" disabled={!note.trim()} onClick={() => rec('RECOVERY_WRITTEN_OFF', { note: note.trim() }, 'writeoff')}>
              Write off
            </Btn>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <select aria-label="How it came back" className={field} value={how} onChange={(e) => setHow(e.target.value as RealiseHow)}>
              {(Object.keys(HOW_LABEL) as RealiseHow[]).map((h) => (
                <option key={h} value={h}>
                  {HOW_LABEL[h]}
                </option>
              ))}
            </select>
            {how === 'deduction' && runs.length > 0 ? (
              <select aria-label="Payment run" className={field} value={ref} onChange={(e) => setRef(e.target.value)}>
                <option value="">Payment run…</option>
                {runs.map((r) => (
                  <option key={r.id} value={r.number}>
                    {r.number}, {day(r.payOn)}
                  </option>
                ))}
              </select>
            ) : (
              <input aria-label="Money back reference" className={cx(field, 'w-40')} placeholder={how === 'credit-note' ? 'Credit note number' : how === 'deduction' ? 'Payment run' : 'Refund reference'} value={ref} onChange={(e) => setRef(e.target.value)} />
            )}
            <input aria-label="Amount back" className={cx(field, 'w-28')} placeholder={String(c.agreedAmount ?? c.amount)} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <Btn kind="solid" onClick={realise}>
              Record money back
            </Btn>
          </div>
          {how === 'deduction' && <p className="text-[12px] text-muted">Recording a deduction does not change the payment run: the run is the record of what was paid.</p>}
          {err.map((e) => (
            <p key={e} className="text-[12px] text-red">
              {e}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function Chase() {
  const { k, ledger } = useRecoveries();
  const rows = useMemo(() => ageing(ledger.cases, k.now), [ledger, k.now]);
  const due = ledger.cases.filter((c) => isOpen(c) && chaseDue(c, k.now)).sort((a, b) => (a.nextChase ?? 0) - (b.nextChase ?? 0));
  const [sel, setSel] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const c = due.find((x) => x.id === sel) ?? due[0];
  const draft = c ? chaseDraft(c, k.now) : null;
  return (
    <div className="space-y-4 px-5 py-3 text-[12.5px]">
      <section>
        <h2 className="mb-1 text-section font-semibold">Open cases by carrier and age (amount asked)</h2>
        {!rows.length ? (
          <p className="text-muted">No open cases.</p>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1">Carrier</th>
                <th>Cases</th>
                {AGE_BUCKETS.map((b) => (
                  <th key={b} className="text-right">
                    {b}
                  </th>
                ))}
                <th className="text-right">Total</th>
                <th className="text-right">Chase due</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.partyId} className="border-t border-line2">
                  <td className="py-1">{PARTY[r.partyId]?.name ?? r.partyId}</td>
                  <td className="tnum">{r.n}</td>
                  {r.askedInr.map((v, i) => (
                    <td key={i} className="tnum text-right">
                      {v ? inr(v) : '—'}
                    </td>
                  ))}
                  <td className="tnum text-right font-medium">{inr(r.total)}</td>
                  <td className={cx('tnum text-right', r.chaseDue > 0 && 'text-red')}>{r.chaseDue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section>
        <h2 className="mb-1 text-section font-semibold">Chases due ({due.length})</h2>
        <p className="mb-2 text-muted">A draft by rules for you to read, change and send yourself. Nothing is sent from here; mark it sent once you have, and the next chase date moves.</p>
        {c && draft && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <ul>
              {due.map((x) => (
                <li key={x.id}>
                  <button onClick={() => setSel(x.id)} className={cx('w-full border-b border-line2 px-2 py-1.5 text-left hover:bg-hover', c.id === x.id && 'bg-sel')}>
                    {typeLabel(x.type)} · {PARTY[x.partyId]?.name ?? x.partyId} · {inr(x.amountInr)} · due {day(x.nextChase!)}
                  </button>
                </li>
              ))}
            </ul>
            <div data-testid="chase-draft">
              <div className="font-medium">{draft.subject}</div>
              <pre className="mt-1 whitespace-pre-wrap rounded-[4px] border border-line bg-raise p-2 font-sans text-[12.5px]">{draft.body}</pre>
              <div className="mt-2 flex gap-1">
                <Btn kind="line" onClick={() => navigator.clipboard?.writeText(`${draft.subject}\n\n${draft.body}`).then(() => setCopied('Copied.')).catch(() => setCopied('Copy was blocked here.'))}>
                  Copy
                </Btn>
                <Btn kind="solid" disabled={!k.can('RECOVERY_CHASED')} onClick={() => k.record({ type: 'RECOVERY_CHASED', caseId: c.id }, 'recovery', `${c.id}:chase:${c.chases.length + 1}`)}>
                  I sent it
                </Btn>
                {copied && <span className="text-muted">{copied}</span>}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

const lastMonths = (now: number, n: number) => {
  const out: string[] = [];
  const d = new Date(now);
  for (let i = 0; i < n; i++) out.push(monthKey(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)));
  return out;
};

function Statement() {
  const { k, ledger, prev } = useRecoveries();
  const [clientId, setClient] = useState(CLIENTS[0]?.id ?? '');
  const months = lastMonths(k.now, 12);
  const [month, setMonth] = useState(months[0]);
  const [view, setView] = useState<'team' | 'client'>('team');
  const [msg, setMsg] = useState('');
  const st = useMemo(() => gainshareStatement({ ledger, prevention: prev }, clientId, month), [ledger, prev, clientId, month]);
  const billedLines = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of k.clientInvoices) if (i.status !== 'void') for (const l of i.lines) m.set(l.shipmentId, i.id);
    return m;
  }, [k.clientInvoices]);
  const lines = shareInvoiceLines(st, billedLines);
  const billedOn = k.clientInvoices.find((i) => i.status !== 'void' && i.lines.some((l) => l.shipmentId.startsWith(`gainshare:${clientId}:${month}:`)));
  const cs = clientStatement(st);
  return (
    <div className="space-y-3 px-5 py-3 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <select aria-label="Client" className={field} value={clientId} onChange={(e) => setClient(e.target.value)}>
          {CLIENTS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select aria-label="Month" className={field} value={month} onChange={(e) => setMonth(e.target.value)}>
          {months.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <div className="ml-2 flex gap-1">
          {(['team', 'client'] as const).map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => setView(v)} className={cx('h-[26px] rounded-[4px] px-2.5 text-[12px]', view === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
              {v === 'team' ? 'Team view' : "Client's copy"}
            </button>
          ))}
        </div>
      </div>
      <Terms clientId={clientId} month={month} />
      {st.simulated && <p className="text-amber">Simulated: this statement rests on practice cases or sample terms. Do not send it to a client.</p>}
      <table className="w-full text-[12.5px]" data-testid="gainshare-statement">
        <thead>
          <tr className="text-left text-muted">
            <th className="py-1">Recovery</th>
            <th>Carrier</th>
            <th>Came back</th>
            <th className="text-right">Recovered</th>
            <th className="text-right">Share</th>
            <th className="text-right">Fee</th>
          </tr>
        </thead>
        <tbody>
          {cs.lines.map((l, i) => (
            <tr key={i} className="border-t border-line2 align-top">
              <td className="py-1">
                {l.type}
                {l.ref ? ` · ${l.ref}` : ''}
                <div className="text-[11.5px] text-muted">{l.evidence.slice(0, 2).join(' · ')}</div>
              </td>
              <td>{l.carrier}</td>
              <td>
                {l.how}, {l.reference}, {l.realisedOn}
              </td>
              <td className="tnum text-right">{inr(l.recoveredInr)}</td>
              <td className="tnum text-right">{l.sharePct}%</td>
              <td className="tnum text-right">{inr(l.feeInr)}</td>
            </tr>
          ))}
          {!cs.lines.length && (
            <tr>
              <td colSpan={6} className="py-2 text-muted">
                No recoveries realised for this client in {month}.
              </td>
            </tr>
          )}
          <tr className="border-t border-line font-medium">
            <td className="py-1" colSpan={3}>
              Recovered from carriers
            </td>
            <td className="tnum text-right">{inr(cs.recoveredInr)}</td>
            <td />
            <td className="tnum text-right">{inr(st.feeOnRecoveriesInr)}</td>
          </tr>
          {cs.prevention && (
            <tr className="border-t border-line2">
              <td className="py-1" colSpan={3}>
                Prevention: overbilling stopped before payment (not a recovery, not added to it)
              </td>
              <td className="tnum text-right">{inr(cs.prevention.inr)}</td>
              <td className="tnum text-right">{cs.prevention.charged ? `${cs.prevention.sharePct}%` : 'reported'}</td>
              <td className="tnum text-right">{cs.prevention.charged ? inr(cs.prevention.feeInr) : '—'}</td>
            </tr>
          )}
          {cs.capCutInr > 0 && (
            <tr className="border-t border-line2">
              <td className="py-1" colSpan={5}>
                Cap
              </td>
              <td className="tnum text-right">−{inr(cs.capCutInr)}</td>
            </tr>
          )}
          {cs.minimumTopUpInr > 0 && (
            <tr className="border-t border-line2">
              <td className="py-1" colSpan={5}>
                Top-up to the minimum
              </td>
              <td className="tnum text-right">{inr(cs.minimumTopUpInr)}</td>
            </tr>
          )}
          <tr className="border-t border-line text-[13px] font-semibold">
            <td className="py-1" colSpan={5}>
              Fee for {month}, before {taxLabelFor(projectTaxMarkets(k.events), clientId, CLIENT[clientId])}
            </td>
            <td className="tnum text-right" data-testid="gainshare-fee">
              {inr(cs.feeInr)}
            </td>
          </tr>
        </tbody>
      </table>
      {view === 'team' && st.notes.map((n) => <p key={n} className="text-muted">{n}</p>)}
      {view === 'team' && st.earlierInPeriodInr > 0 && <p className="text-muted">Fees earlier in this {st.terms?.period}: {inr(st.earlierInPeriodInr)}.</p>}
      {view === 'client' && <ShareStatement st={st} />}
      {view === 'team' && (
        <div className="flex flex-wrap items-center gap-2">
          {billedOn ? (
            <span className="text-ok">Billed on {billedOn.number} ({billedOn.status}).</span>
          ) : (
            <Btn
              kind="solid"
              disabled={!lines.length || !k.can('CLIENT_INVOICE_DRAFTED')}
              onClick={async () => {
                const id = await k.draftGainshareInvoice(clientId, month, lines);
                setMsg(id ? 'Share invoice drafted in Client billing, for a person to approve.' : 'Nothing to bill.');
              }}
            >
              Draft the share invoice
            </Btn>
          )}
          {msg && <span className="text-muted">{msg}</span>}
        </div>
      )}
    </div>
  );
}

/** Share the client's copy with the client portal (#569): an admin's decision, live workspace only, never simulated. */
function ShareStatement({ st }: { st: ReturnType<typeof gainshareStatement> }) {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const shared = useMemo(() => sharedStatements(k.events, st.clientId), [k.events, st.clientId]);
  const versions = useMemo(() => k.events.filter((e) => e.type === 'GAINSHARE_STATEMENT_SHARED' && (e as { clientId?: string; month?: string }).clientId === st.clientId && (e as { month?: string }).month === st.month).length, [k.events, st.clientId, st.month]);
  const last = shared.find((x) => x.month === st.month);
  const same = !!last && JSON.stringify(last.statement) === JSON.stringify(shareableOrNull(st));
  const why =
    k.workspace !== 'live'
      ? 'Statements are shared from the live workspace only: the sandbox never reaches a client.'
      : k.role !== 'admin'
        ? 'Only an admin can share a statement with the client.'
        : st.simulated
          ? 'This statement rests on practice cases or sample terms: it cannot be shared.'
          : !st.terms
            ? 'No gainshare terms are in force this month: there is nothing to share.'
            : '';
  return (
    <div className="space-y-1.5" data-testid="share-statement">
      <p className="text-muted">The client&apos;s copy shows its recoveries and the fee only, nothing internal.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Btn
          kind="solid"
          disabled={!!why || same}
          onClick={async () => {
            try {
              await k.record(shareStatementEvent(st, k.role === 'admin') as unknown as { type: string } & Record<string, unknown>, 'recovery', shareStatementKey(st.clientId, st.month, versions + 1));
              setMsg('Shared. The client sees it in their portal.');
            } catch (x) {
              setMsg((x as Error).message);
            }
          }}
        >
          {last ? 'Share this version with the client' : 'Share with the client portal'}
        </Btn>
        {last && <span className="text-muted">{same ? `Shared ${new Date(last.at).toISOString().slice(0, 10)}; the client sees this version.` : `A different version was shared ${new Date(last.at).toISOString().slice(0, 10)}.`}</span>}
        {why && <span className="text-muted">{why}</span>}
        {msg && <span className="text-muted">{msg}</span>}
      </div>
    </div>
  );
}
const shareableOrNull = (st: ReturnType<typeof gainshareStatement>) => {
  try {
    return shareStatementEvent(st, true).statement;
  } catch {
    return null;
  }
};

function Terms({ clientId, month }: { clientId: string; month: string }) {
  const k = useKernel();
  const ledger = useMemo(() => projectRecoveries(k.events, k.now), [k.events, k.now]);
  const cur = termsAt(ledger.terms.get(clientId), monthBounds(month).to);
  const latest = ledger.terms.get(clientId)?.slice(-1)[0]?.terms ?? null;
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ share: '', claim: '', cap: '', min: '', period: 'month', prevention: 'reported', ppct: '' });
  const [err, setErr] = useState('');
  const admin = k.role === 'admin';
  const words = (t: GainshareTerms) =>
    `${t.sharePct}% of realised recoveries${Object.entries(t.byType ?? {}).map(([ty, v]) => `, ${v}% on ${typeLabel(ty).toLowerCase()}`).join('')}${t.capInr ? `, capped at ${inr(t.capInr)}` : ''}${t.minimumInr ? `, minimum ${inr(t.minimumInr)}` : ''} per ${t.period}; prevention ${t.prevention === 'charged' ? `charged at ${t.preventionPct ?? t.sharePct}%` : t.prevention}`;
  const save = async (terms: GainshareTerms | null) => {
    try {
      const e = termsEvent(clientId, terms, admin);
      await k.record(e as unknown as { type: string } & Record<string, unknown>, 'recovery', `terms:${clientId}:${Date.now()}`);
      setEdit(false);
      setErr('');
    } catch (x) {
      setErr((x as Error).message);
    }
  };
  return (
    <div className="rounded-[4px] border border-line px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">Gainshare terms</span>
        <span className="text-muted" data-testid="gainshare-terms">
          {cur ? words(cur) : 'none in force this month'}
        </span>
        {admin && !edit && (
          <Btn kind="line" className="ml-auto" onClick={() => { const t = latest; setF({ share: String(t?.sharePct ?? 20), claim: t?.byType?.claim != null ? String(t.byType.claim) : '', cap: t?.capInr ? String(t.capInr) : '', min: t?.minimumInr ? String(t.minimumInr) : '', period: t?.period ?? 'month', prevention: t?.prevention ?? 'reported', ppct: t?.preventionPct != null ? String(t.preventionPct) : '' }); setEdit(true); }}>
            Change terms
          </Btn>
        )}
        {!admin && <span className="ml-auto text-[12px] text-faint">Only an admin changes terms.</span>}
      </div>
      {edit && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <label className="flex items-center gap-1">Share % <input aria-label="Share %" className={cx(field, 'w-16')} value={f.share} onChange={(e) => setF({ ...f, share: e.target.value })} /></label>
          <label className="flex items-center gap-1">On claims % <input aria-label="Share on claims %" className={cx(field, 'w-16')} placeholder="same" value={f.claim} onChange={(e) => setF({ ...f, claim: e.target.value })} /></label>
          <label className="flex items-center gap-1">Cap ₹ <input aria-label="Cap" className={cx(field, 'w-24')} value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} /></label>
          <label className="flex items-center gap-1">Minimum ₹ <input aria-label="Minimum" className={cx(field, 'w-24')} value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></label>
          <select aria-label="Period" className={field} value={f.period} onChange={(e) => setF({ ...f, period: e.target.value })}>
            <option value="month">per month</option>
            <option value="quarter">per quarter</option>
            <option value="year">per year</option>
          </select>
          <select aria-label="Prevention" className={field} value={f.prevention} onChange={(e) => setF({ ...f, prevention: e.target.value })}>
            <option value="hidden">Prevention hidden</option>
            <option value="reported">Prevention reported</option>
            <option value="charged">Prevention charged</option>
          </select>
          {f.prevention === 'charged' && <input aria-label="Prevention share %" className={cx(field, 'w-16')} placeholder="%" value={f.ppct} onChange={(e) => setF({ ...f, ppct: e.target.value })} />}
          <Btn
            kind="solid"
            onClick={() =>
              save({
                sharePct: Number(f.share),
                ...(f.claim ? { byType: { claim: Number(f.claim) } } : {}),
                ...(f.cap ? { capInr: Number(f.cap) } : {}),
                ...(f.min ? { minimumInr: Number(f.min) } : {}),
                period: f.period as GainshareTerms['period'],
                prevention: f.prevention as GainshareTerms['prevention'],
                ...(f.prevention === 'charged' && f.ppct ? { preventionPct: Number(f.ppct) } : {}),
                validFrom: monthBounds(month).from,
              })
            }
          >
            Save from {month}
          </Btn>
          <Btn onClick={() => save(null)}>End terms</Btn>
          <Btn onClick={() => setEdit(false)}>Cancel</Btn>
        </div>
      )}
      {err && <p className="mt-1 text-[12px] text-red">{err}</p>}
    </div>
  );
}

function Value() {
  const { k, ledger, prev } = useRecoveries();
  const [months, setMonths] = useState(3);
  const to = k.now + 1;
  const from = to - months * 30 * 864e5;
  const rate = recoveryRate(ledger.cases, k.invoices, from, to);
  const real = recoveryRealised(ledger.cases, from, to);
  const time = recoveryTime(ledger.cases, from, to);
  const prevInr = prev.filter((p) => p.at >= from && p.at < to).reduce((a, p) => a + p.inr, 0);
  const inWin = ledger.cases.filter((c) => c.status === 'realised' && c.realisedAt! >= from && c.realisedAt! < to);
  const group = (key: (c: RecoveryState) => string) => {
    const m = new Map<string, { n: number; inr: number }>();
    for (const c of inWin) {
      const g = m.get(key(c)) ?? { n: 0, inr: 0 };
      g.n++;
      g.inr += c.realisedInr;
      m.set(key(c), g);
    }
    return [...m.entries()].sort((a, b) => b[1].inr - a[1].inr);
  };
  const def = (id: string) => OTHER_DEFINITIONS[id]?.definition;
  return (
    <div className="space-y-4 px-5 py-3 text-[12.5px]">
      <div className="flex items-center gap-1.5">
        <span className="text-muted">Last</span>
        {[1, 3, 6, 12].map((m) => (
          <button key={m} aria-pressed={months === m} onClick={() => setMonths(m)} className={cx('h-[26px] rounded-[4px] px-2.5 text-[12px]', months === m ? 'bg-ink text-bg' : 'hover:bg-hover')}>
            {m} month{m > 1 ? 's' : ''}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4" data-testid="recovery-value">
        <div title={def('recoveryRate')}>
          <div className="text-[11.5px] text-muted">Recovered against freight spend</div>
          <div className="tnum text-[20px] font-semibold">{pct(rate.value, 2)}</div>
          <div className="text-[11.5px] text-muted">
            {inr(rate.recoveredInr)} of {inr(rate.spendInr)} approved spend{rate.lo != null ? `; likely range ${pct(rate.lo, 2)} to ${pct(rate.hi, 2)}` : ''}
          </div>
        </div>
        <div title={def('recoveryRealised')}>
          <div className="text-[11.5px] text-muted">Cases realised</div>
          <div className="tnum text-[20px] font-semibold">{pct(real.value, 0)}</div>
          <div className="text-[11.5px] text-muted">
            {real.k} of {real.n} closed{real.n ? `; likely range ${pct(real.lo, 0)} to ${pct(real.hi, 0)}` : ''}
          </div>
        </div>
        <div title={def('recoveryRealised')}>
          <div className="text-[11.5px] text-muted">Asked against realised</div>
          <div className="tnum text-[20px] font-semibold">{pct(real.byValue, 0)}</div>
          <div className="text-[11.5px] text-muted">
            {inr(real.realisedInr)} back of {inr(real.askedInr)} asked{real.byValueLo != null ? `; likely range ${pct(real.byValueLo, 0)} to ${pct(real.byValueHi, 0)}` : ''}
          </div>
        </div>
        <div title={def('recoveryTime')}>
          <div className="text-[11.5px] text-muted">Time to realise</div>
          <div className="tnum text-[20px] font-semibold">{time.median == null ? '—' : `${time.median.toFixed(0)} days`}</div>
          <div className="text-[11.5px] text-muted">
            median of {time.n}
            {time.range ? `; range ${time.range[0].toFixed(0)} to ${time.range[1].toFixed(0)} days` : ''}
          </div>
        </div>
      </div>
      <p className="text-muted" title={def('recoveryPrevention')}>
        Prevention, kept apart and never added to recoveries: {inr(prevInr)} of overbilling stopped before payment in the same period.
      </p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {(
          [
            ['By carrier', (c: RecoveryState) => PARTY[c.partyId]?.name ?? c.partyId],
            ['By type', (c: RecoveryState) => typeLabel(c.type)],
            ['By month', (c: RecoveryState) => monthKey(c.realisedAt!)],
          ] as [string, (c: RecoveryState) => string][]
        ).map(([title, key]) => (
          <div key={title}>
            <div className="mb-1 font-medium">{title} (realised)</div>
            <table className="w-full">
              <tbody>
                {group(key).map(([g, v]) => (
                  <tr key={g} className="border-t border-line2">
                    <td className="py-0.5">{g}</td>
                    <td className="tnum text-right text-muted">{v.n}</td>
                    <td className="tnum text-right">{inr(v.inr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}
