import { PassThrough } from './PassThrough';
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT } from '@/kernel/ref';
import { MODE_SLA, CLIENT_PROFILES } from '@/kernel/sla';
import { AiError, createClaudeDoc } from '@/kernel/ai';
import { readClientContractWithClaude } from '@/kernel/aitasks';
import { buildRows } from '@/kernel/metrics';
import { ruleName } from '@/kernel/rules';
import { targetFor } from '@/kernel/slabudget';
import { DEFAULT_TERMS, projectPay } from '@/kernel/payables';
import { CLOCK_KEYS, clockParts, TERM_KEYS, cleanTerms, creditTarget, overridden, penalties, penaltyCredits, penaltyReason, quarterOf, renewalText, renewals, sumInr, type ClientTerms, type TermKey } from '@/kernel/clientcontract';
import { SAMPLE_CLIENT_CONTRACT, readClientContract, termValue, termsFrom, verifyClient, type CReading } from '@/kernel/clientcontractread';
import { quarterReview } from '@/kernel/clientreview';
import type { Mode } from '@/kernel/types';
import { Btn, cx, Empty, Intro } from './bits';
import { ShareClientReport } from './ClientReportShare';
import { day } from './format';

/** A contract date, with its year. */
const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
import { useUi } from './Shell';
import { ReportPreview } from './Analytics';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const input = 'h-7 w-[120px] rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const ymd = (t?: number) => (t == null ? '' : new Date(t).toISOString().slice(0, 10));
const hours = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1).replace(/\.0$/, '')} days` : `${h} hours`);

// The credit limit (#2332) is not a TermKey: the contract reader can never return it.
// It is entered by an admin only, on this form, and never shown to the client.
type FormKey = TermKey | 'creditLimitInr';
type Form = Partial<Record<FormKey, string>>;
const FIELDS: { key: FormKey; label: string; unit: string; kind: 'text' | 'date' | 'num' }[] = [
  { key: 'ref', label: 'Contract number', unit: '', kind: 'text' },
  { key: 'startAt', label: 'Starts', unit: '', kind: 'date' },
  { key: 'renewalAt', label: 'Ends unless renewed', unit: '', kind: 'date' },
  { key: 'noticeDays', label: 'Notice before the end', unit: 'days', kind: 'num' },
  { key: 'paymentDays', label: 'Payment terms', unit: 'days from invoice', kind: 'num' },
  { key: 'creditLimitInr', label: 'Credit limit (internal)', unit: '₹, admin only; never shown to the client', kind: 'num' },
  { key: 'onTimeTarget', label: 'On-time target', unit: '%', kind: 'num' },
  { key: 'late.ocean', label: 'Late by ocean after', unit: 'hours past plan', kind: 'num' },
  { key: 'late.air', label: 'Late by air after', unit: 'hours past plan', kind: 'num' },
  { key: 'late.road', label: 'Late by road after', unit: 'hours past plan', kind: 'num' },
  { key: 'podH', label: 'Proof of delivery within', unit: 'hours', kind: 'num' },
  ...CLOCK_KEYS.map(key => {
    const [action, severity] = clockParts(key)!;
    return { key, label: `${action === 'ackH' ? 'Acknowledge' : 'Resolve'} ${severity} exceptions`, unit: 'hours from opening', kind: 'num' as const };
  }),
  { key: 'penalty.perLate', label: 'Penalty per late delivery', unit: '₹', kind: 'num' },
  { key: 'penalty.perDay', label: 'Penalty per day late', unit: '₹ per day beyond the allowance', kind: 'num' },
  { key: 'penalty.cap', label: 'Penalty cap', unit: '₹ per shipment', kind: 'num' },
];
const toForm = (t: ClientTerms): Form => {
  const f: Form = {};
  for (const k of TERM_KEYS) {
    const v = termValue(t, k);
    if (v == null) continue;
    f[k] = k === 'startAt' || k === 'renewalAt' ? ymd(Number(v)) : k === 'onTimeTarget' ? String(Math.round(Number(v) * 1000) / 10) : String(v);
  }
  if (t.creditLimitInr != null) f.creditLimitInr = String(t.creditLimitInr);
  return f;
};
const fromForm = (f: Form): ClientTerms => {
  const n = (k: FormKey) => (f[k]?.trim() ? Number(f[k]) : undefined);
  const d = (k: TermKey) => (f[k] && /^\d{4}-\d{2}-\d{2}$/.test(f[k]!) ? Date.parse(`${f[k]}T00:00:00Z`) : undefined);
  const late: Partial<Record<Mode, number>> = {};
  for (const m of ['ocean', 'air', 'road'] as Mode[]) if (n(`late.${m}` as TermKey) != null) late[m] = n(`late.${m}` as TermKey);
  const clocks: ClientTerms = {};
  for (const key of CLOCK_KEYS) {
    const [action, severity] = clockParts(key)!;
    const hours = n(key);
    if (hours != null) (clocks[action] ??= {})[severity] = hours;
  }
  const target = n('onTimeTarget');
  return cleanTerms({ ...clocks, ref: f.ref, startAt: d('startAt'), renewalAt: d('renewalAt'), noticeDays: n('noticeDays'), paymentDays: n('paymentDays'), creditLimitInr: n('creditLimitInr'), onTimeTarget: target != null ? target / 100 : undefined, late, podH: n('podH'), penalty: { perLate: n('penalty.perLate'), perDay: n('penalty.perDay'), cap: n('penalty.cap') } });
};

/** The contract that holds for a client, read as its own: after a contract merge it can be saved under another client (#744). */
function useContract(clientId: string) {
  const held = useKernel().clientContracts.get(clientId);
  return useMemo(() => (held && held.clientId !== clientId ? { ...held, clientId } : held), [held, clientId]);
}

/** Client updates → Contract: the terms agreed with one client, read from its contract or entered, and what follows from them. */
export function ContractTab({ clientId }: { clientId: string }) {
  const k = useKernel();
  const ui = useUi();
  const now = Date.now();
  const c = useContract(clientId);
  const admin = k.can('CLIENT_CONTRACT_SET');
  const sim = k.workspace === 'sandbox';
  const [form, setForm] = useState<Form | null>(null);
  const [ev, setEv] = useState<Record<string, string>>({});
  const [text, setText] = useState('');
  const [reading, setReading] = useState<CReading | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [back, setBack] = useState(0);
  const q = quarterOf(now, back);
  const all = useMemo(() => (k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()]), [k.archived, k.shipments]);
  const pen = useMemo(() => (c ? penalties(all, c, q.from, q.to) : []), [all, c, q.from, q.to]);
  const credited = penaltyCredits(k.clientInvoices, clientId, q);
  const due = sumInr(pen);
  const left = Math.max(0, Math.round((due - credited.approvedInr - credited.draftInr) * 100) / 100);
  const target = creditTarget(k.clientInvoices, clientId);
  const payDays = useMemo(() => projectPay(k.events, [], [], now).terms.client[clientId], [k.events, clientId]); // eslint-disable-line react-hooks/exhaustive-deps
  const notes = c ? overridden(c, k.targets, k.lateness, payDays) : [];
  const due60 = renewals(k.clientContracts, now).filter((r) => r.state !== 'ok');
  const tier = CLIENT[clientId]?.sla ?? 'standard';
  const standard = (key: FormKey): string => {
    const clock = clockParts(key);
    if (clock) return `${tier} tier ${hours((CLIENT_PROFILES[tier] ?? CLIENT_PROFILES.standard)[clock[0]][clock[1]])}`;
    if (key.startsWith('late.')) return `standard ${hours(MODE_SLA[key.slice(5) as Mode].etaDriftH)}`;
    if (key === 'podH') return `${tier} tier ${hours((CLIENT_PROFILES[tier] ?? CLIENT_PROFILES.standard).podH)}`;
    if (key === 'paymentDays') return `${DEFAULT_TERMS.client} days unless set`;
    if (key === 'creditLimitInr') return 'set by an admin only, never read from the contract; blank means no limit on record and exposure is not checked';
    if (key === 'onTimeTarget') return `${Math.round(targetFor(clientId, new Map()).value * 100)}% for the ${tier} tier unless agreed`;
    return '';
  };
  const save = async (terms0: ClientTerms | null) => {
    // the charges passed through (#387) are set below, not in this form: keep them
    const terms1 = terms0 && c?.terms.passThrough && !terms0.passThrough ? { ...terms0, passThrough: c.terms.passThrough } : terms0;
    // so is the opt-out from shared loads (#420), set on Orders → Shared loads
    const terms2 = terms1 && c?.terms.sharedLoads != null && terms1.sharedLoads == null ? { ...terms1, sharedLoads: c.terms.sharedLoads } : terms1;
    // only an admin may set the credit limit (#2332): anyone else's save keeps the one on record
    const terms = terms2 && !admin ? { ...terms2, ...(c?.terms.creditLimitInr != null ? { creditLimitInr: c.terms.creditLimitInr } : { creditLimitInr: undefined }) } : terms2;
    const evidence: Record<string, string> = {};
    if (terms) for (const key of TERM_KEYS) if (ev[key] && termValue(terms, key) != null) evidence[key] = ev[key];
    await k.record({ type: 'CLIENT_CONTRACT_SET', clientId, terms, ...(terms && Object.keys(evidence).length ? { evidence } : {}) }, 'clientcontract', `${clientId}:${Date.now()}`);
    setForm(null);
    setReading(null);
    setMsg({ ok: true, t: terms ? 'Contract saved. Its terms are now in force.' : 'Contract removed. The standard values apply again.' });
  };
  const read = async (how: 'claude' | 'rules') => {
    setMsg(null);
    setBusy(true);
    try {
      const r = how === 'claude' ? await readClientContractWithClaude(text) : verifyClient(text, readClientContract(text));
      setReading(r);
      setPicked(new Set(r.terms.map((t) => t.key)));
    } catch (e) {
      const r = verifyClient(text, readClientContract(text));
      setReading(r);
      setPicked(new Set(r.terms.map((t) => t.key)));
      setMsg({ ok: false, t: `${e instanceof AiError ? e.message : 'Claude could not read it.'} Read by rules instead.` });
    } finally {
      setBusy(false);
    }
  };
  const useTicked = () => {
    if (!reading) return;
    const got = termsFrom(reading.terms.filter((t) => picked.has(t.key)));
    setForm({ ...(form ?? (c ? toForm(c.terms) : {})), ...toForm(got.terms) });
    setEv({ ...(c?.evidence ?? {}), ...ev, ...got.evidence });
    setMsg({ ok: true, t: 'The ticked terms are in the form below. Nothing is in force until you save.' });
  };
  const editing = form != null;
  const shown = editing ? fromForm(form!) : c?.terms;
  const invalidClock = (key: FormKey) => key !== 'creditLimitInr' && !!(form?.[key]?.trim() && clockParts(key) && shown && termValue(shown, key) == null);
  return (
    <div className="px-5 py-4 text-body" aria-label="Client contract">
      <Intro className="text-muted" more="A contract’s late allowances and proof-of-delivery hours replace the standard ones for this client’s shipments everywhere. Its target, penalty and payment terms feed the SLA budget, the cost of lateness and receivables.">
        What was agreed with {CLIENT[clientId]?.short ?? clientId}. Only an admin can save or remove a contract.
      </Intro>
      {sim && <p className="mt-1 text-[12px] text-amber">Practice data: the shipments are simulated, and the sample agreement is made up.</p>}
      {due60.length > 0 && (
        <div className="mt-3 max-w-[960px] rounded-[4px] border border-amber/40 bg-amber/10 px-3 py-2" aria-label="Renewal reminders">
          <div className="font-medium">Renewals needing attention</div>
          <ul className="mt-1 space-y-0.5">
            {due60.map((r) => (
              <li key={r.clientId}>
                {CLIENT[r.clientId]?.short ?? r.clientId}: {renewalText(r).toLowerCase()} (ends {date(r.renewalAt)}, notice by {date(r.noticeBy)}).
              </li>
            ))}
          </ul>
        </div>
      )}
      {msg && <div className={cx('mt-2', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}

      <div className="mt-4 flex flex-wrap items-baseline gap-3">
        <h2 className="text-section font-semibold">Terms {editing ? 'being edited' : 'in force'}</h2>
        {c && !editing && (
          <span className="text-muted">
            Saved by {k.nameOf(c.by)} on {day(c.at)}
          </span>
        )}
        <div className="ml-auto flex gap-2">
          {!editing && (
            <Btn kind="line" disabled={!admin} onClick={() => (setForm(c ? toForm(c.terms) : {}), setEv(c?.evidence ?? {}))}>
              {c ? 'Edit the terms' : 'Enter terms by hand'}
            </Btn>
          )}
          {editing && (
            <>
              <Btn kind="solid" disabled={!admin || CLOCK_KEYS.some(invalidClock) || !Object.keys(fromForm(form!)).length} onClick={() => save(fromForm(form!))}>
                Save the contract
              </Btn>
              <Btn kind="line" onClick={() => setForm(null)}>
                Cancel
              </Btn>
            </>
          )}
          {c && !editing && (
            <Btn kind="line" disabled={!admin} onClick={() => save(null)}>
              Remove the contract
            </Btn>
          )}
        </div>
      </div>
      {!shown && !editing ? (
        <Empty title="No contract on record">The standard allowances, the {tier} tier’s target and {DEFAULT_TERMS.client}-day payment terms apply. Read the agreement below, or enter its terms by hand.</Empty>
      ) : (
        <table className="mt-1 w-full max-w-[960px]" aria-label="Contract terms">
          <tbody>
            {FIELDS.filter((f) => editing || (f.key === 'creditLimitInr' ? shown!.creditLimitInr != null : termValue(shown!, f.key as TermKey) != null)).map((f) => {
              const v = shown ? (f.key === 'creditLimitInr' ? shown.creditLimitInr : termValue(shown, f.key as TermKey)) : undefined;
              return (
                <tr key={f.key} className="border-b border-line2 align-top">
                  <td className="w-[210px] py-1.5">{f.label}</td>
                  <td className="tnum w-[300px] py-1.5">
                    {editing ? (
                      <span className="flex items-center gap-1.5">
                        <input className={input} type={f.kind === 'date' ? 'date' : 'text'} inputMode={f.kind === 'num' ? 'decimal' : undefined} value={form![f.key] ?? ''} disabled={f.key === 'creditLimitInr' && !admin} aria-invalid={invalidClock(f.key)} onChange={(e) => {
                          setForm({ ...form!, [f.key]: e.target.value });
                          if (f.key !== 'creditLimitInr' && clockParts(f.key as TermKey)) setEv(previous => ({ ...previous, [f.key]: '' }));
                        }} aria-label={f.label} />
                        <span className="text-muted">{f.unit}</span>
                      </span>
                    ) : f.kind === 'date' ? (
                      date(Number(v))
                    ) : f.key === 'onTimeTarget' ? (
                      `${Math.round(Number(v) * 1000) / 10}%`
                    ) : f.key === 'creditLimitInr' ? (
                      inr(Number(v))
                    ) : f.key.startsWith('penalty') ? (
                      `${inr(Number(v))}${f.key === 'penalty.perDay' ? ' per day beyond the allowance' : f.key === 'penalty.cap' ? ' per shipment' : ''}`
                    ) : f.kind === 'num' ? (
                      `${v} ${f.unit}`
                    ) : (
                      String(v)
                    )}
                    {f.key === 'creditLimitInr' && editing && !admin && <div className="text-muted">Only an admin may set the credit limit.</div>}
                    {invalidClock(f.key) && <div className="text-red">Enter 0.01 to 2160 hours or leave blank for the tier.</div>}
                    {standard(f.key) && <div className="text-[11.5px] text-muted">{standard(f.key)}</div>}
                  </td>
                  <td className="py-1.5 text-muted">{(editing ? ev[f.key] : c?.evidence[f.key]) ? <span title="The passage this term was read from">“{(editing ? ev[f.key] : c!.evidence[f.key]).slice(0, 220)}”</span> : editing ? '' : 'entered by hand'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {notes.length > 0 && !editing && (
        <ul className="mt-2 max-w-[960px] list-disc pl-5 text-amber">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {c && !editing && <p className="mt-2 max-w-[960px] text-[12px] text-muted">Each exception deadline left blank follows the client’s tier in Settings → SLA.</p>}

      {c && !editing && <PassThrough clientId={clientId} />}

      <h2 className="mt-6 text-section font-semibold">Read the agreement</h2>
      <p className="mt-1 max-w-[960px] text-muted">Paste the text. Each term is shown with the passage it came from and is checked against the text; a clause that leaves an amount open is listed as unclear and never turned into a number. Nothing is in force until an admin saves it.</p>
      <textarea className="mt-2 h-[140px] w-full max-w-[960px] rounded-[4px] border border-line bg-raise p-2 font-mono text-[16px] sm:text-[12px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the agreement text here" aria-label="Agreement text" />
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn busy={!!busy} kind="ai" disabled={busy || !text.trim()} onClick={() => read('claude')}>
          {busy ? 'Reading…' : 'Read with Claude'}
        </Btn>
        <Btn kind="line" disabled={busy || !text.trim()} onClick={() => read('rules')}>
          Read with rules
        </Btn>
        {k.canSimulate && (
          <Btn kind="line" onClick={() => setText(SAMPLE_CLIENT_CONTRACT)}>
            Use the sample agreement
          </Btn>
        )}
      </div>
      {reading && (
        <div className="mt-3 max-w-[960px]" aria-label="Terms read">
          <div className="font-medium">
            {reading.terms.length} term{reading.terms.length === 1 ? '' : 's'} read by {reading.by === 'claude' ? 'Claude' : 'rules'}
            {reading.unclear.length ? `, ${reading.unclear.length} unclear` : ''}
          </div>
          {reading.injection && <div className="mt-1 text-red">The document contains text addressed to an automated reader, which was not followed: “{reading.injection.slice(0, 160)}”</div>}
          <table className="mt-1 w-full">
            <tbody>
              {reading.terms.map((t) => (
                <tr key={t.key} className="border-b border-line2 align-top">
                  <td className="w-6 py-1.5">
                    <input type="checkbox" checked={picked.has(t.key)} onChange={() => setPicked((p) => (p.has(t.key) ? new Set([...p].filter((x) => x !== t.key)) : new Set([...p, t.key])))} aria-label={`Use: ${t.label}`} />
                  </td>
                  <td className="w-[300px] py-1.5">{t.label}</td>
                  <td className="py-1.5 text-muted">“{t.evidence.slice(0, 220)}”</td>
                </tr>
              ))}
              {reading.unclear.map((u, i) => (
                <tr key={`u${i}`} className="border-b border-line2 align-top">
                  <td className="py-1.5 text-amber">?</td>
                  <td className="py-1.5 text-amber">Unclear: {u.why}</td>
                  <td className="py-1.5 text-muted">“{u.passage.slice(0, 220)}”</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2">
            <Btn kind="solid" disabled={!admin || !picked.size} onClick={useTicked}>
              Put the ticked terms in the form
            </Btn>
            {!admin && <span className="ml-2 text-muted">Saving a contract needs admin access.</span>}
          </div>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <h2 className="text-section font-semibold">Late-delivery penalties</h2>
        <select className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" value={back} onChange={(e) => setBack(Number(e.target.value))} aria-label="Quarter">
          {[0, 1, 2].map((b) => (
            <option key={b} value={b}>
              {quarterOf(now, b).label}
              {b === 0 ? ' (to date)' : ''}
            </option>
          ))}
        </select>
      </div>
      {!c?.terms.penalty ? (
        <p className="mt-1 text-muted">{c ? 'This contract has no penalty clause.' : 'No contract on record, so no penalty is worked out.'}</p>
      ) : (
        <>
          <p className="mt-1 max-w-[960px] text-muted">
            Worked out from recorded deliveries{sim ? ' (simulated here)' : ''}: the amount per late delivery once, plus the amount per day beyond the allowance, up to the cap. A penalty reaches the client only as a credit note an admin approves in Audit → Client billing.
          </p>
          <div className="tnum mt-2 flex flex-wrap gap-x-8 gap-y-1" aria-label="Penalty totals">
            <span>
              Due under the contract: <b>{inr(due)}</b> on {pen.length} late deliver{pen.length === 1 ? 'y' : 'ies'}
            </span>
            <span>Credited: {inr(credited.approvedInr)}</span>
            <span>Credit notes awaiting approval: {inr(credited.draftInr)}</span>
            <span className={cx(left > 0 && 'text-amber')}>Not yet credited: {inr(left)}</span>
          </div>
          {left > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Btn
                kind="solid"
                disabled={!k.canWrite || !target}
                onClick={async () => {
                  if (!target) return;
                  const amt = Math.min(left, target.roomInr);
                  const err = await k.raiseCreditNote(target.invoice.id, amt, penaltyReason(q, pen.length, c.terms.ref));
                  setMsg(err.length ? { ok: false, t: err.join(' ') } : { ok: true, t: `Credit note for ${inr(amt)} drafted against ${target.invoice.number}. It is final only when an admin approves it in Client billing.` });
                }}
              >
                Draft a credit note for {inr(target ? Math.min(left, target.roomInr) : left)}
              </Btn>
              <span className="text-muted">{target ? `Against ${target.invoice.number}, which has ${inr(target.roomInr)} left to credit.` : 'A credit note needs an approved invoice for this client with room left on it (Audit → Client billing).'}</span>
            </div>
          )}
          {pen.length > 0 && (
            <table className="mt-2 w-full max-w-[960px]" aria-label="Penalties by delivery">
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th className="py-1 font-medium">Shipment</th>
                  <th className="font-medium">Delivered</th>
                  <th className="text-right font-medium">Late by</th>
                  <th className="text-right font-medium">Allowance</th>
                  <th className="text-right font-medium">Days beyond</th>
                  <th className="text-right font-medium">Penalty</th>
                </tr>
              </thead>
              <tbody>
                {pen.slice(0, 40).map((r) => (
                  <tr key={r.sid} className="tnum border-b border-line2">
                    <td className="py-1">
                      <button className="mono hover:underline" onClick={() => ui.select(r.sid)}>
                        {all.find((s) => s.id === r.sid)?.plan.ref ?? r.sid}
                      </button>
                    </td>
                    <td>{day(r.deliveredAt)}</td>
                    <td className="text-right">{hours(Math.round(r.lateH * 10) / 10)}</td>
                    <td className="text-right">{hours(r.allowanceH)}</td>
                    <td className="text-right">{r.daysBeyond.toFixed(1)}</td>
                    <td className="text-right">
                      {inr(r.amountInr)}
                      {r.capped ? ' (capped)' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

/** Client updates → Quarterly review: one client's quarter against its own contract, as a pack a person shares. */
export function ReviewTab({ clientId }: { clientId: string }) {
  const k = useKernel();
  const now = Date.now();
  const [back, setBack] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; t: string; url?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const q = quarterOf(now, back);
  const c = useContract(clientId);
  const md = useMemo(() => {
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    const prev = quarterOf(q.from - 1);
    const rows = buildRows({ from: q.from, to: q.to, client: clientId }, all, k.exceptions, k.contractFor, k.orders, k.loads);
    const before = buildRows({ from: prev.from, to: prev.to, client: clientId }, all, k.exceptions, k.contractFor, k.orders, k.loads);
    const mine = new Set(all.filter((s) => s.plan.clientId === clientId).map((s) => s.id));
    const byRule = new Map<string, number>();
    for (const x of k.exceptions) if (mine.has(x.shipmentId) && x.openedAt >= q.from && x.openedAt < q.to) byRule.set(x.rule, (byRule.get(x.rule) ?? 0) + 1);
    const ref = new Map(all.map((s) => [s.id, s.plan.ref]));
    return quarterReview({
      clientId,
      q,
      now,
      rows,
      before,
      target: targetFor(clientId, k.targets),
      contract: c,
      pen: c ? penalties(all, c, q.from, q.to) : [],
      credited: penaltyCredits(k.clientInvoices, clientId, q),
      exceptions: [...byRule].map(([rule, n]) => ({ type: ruleName(rule), n })).sort((a, b) => b.n - a.n),
      refOf: (id) => ref.get(id) ?? id,
      simulated: k.workspace === 'sandbox',
    });
  }, [k.archived, k.shipments, k.exceptions, k.contractFor, k.orders, k.loads, k.targets, k.clientInvoices, k.workspace, c, clientId, q.from, q.to]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="h-full min-h-0 max-xl:overflow-y-auto xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:grid-rows-[minmax(0,1fr)]" aria-label="Quarterly review">
      <div className="scroll-y min-h-0 bg-raise">
        <article className="mx-auto max-w-[760px] px-6 py-6">
          <ReportPreview md={md} />
        </article>
      </div>
      <aside className="min-h-0 space-y-3 border-line bg-panel px-5 py-4 text-[12.5px] max-xl:border-t xl:overflow-y-auto xl:border-l">
        <h2 className="text-section font-semibold">Quarterly review for {CLIENT[clientId]?.short ?? clientId}</h2>
        <select className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" value={back} onChange={(e) => setBack(Number(e.target.value))} aria-label="Review quarter">
          {[0, 1, 2].map((b) => (
            <option key={b} value={b}>
              {quarterOf(now, b).label}
              {b === 0 ? ' (to date)' : ''}
            </option>
          ))}
        </select>
        <p className="text-muted">The client’s own results against its own contract, from the same measures as the dashboard. No cost, revenue or margin is in it. Copying or creating a doc sends nothing; an admin can share the pack with the client portal below.</p>
        <div className="flex flex-wrap gap-2">
          <Btn
            kind="solid"
            disabled={busy || md.length > 30000}
            onClick={async () => {
              setBusy(true);
              setMsg(null);
              try {
                const r = await createClaudeDoc(`${CLIENT[clientId]?.short ?? clientId} quarterly review ${q.label}`, md);
                setMsg({ ok: true, t: 'Created in Claude Docs.', url: r.url });
              } catch (e) {
                setMsg({ ok: false, t: e instanceof AiError ? e.message : 'Creating the doc failed.' });
              } finally {
                setBusy(false);
              }
            }}
          >
            Create as a Claude Doc
          </Btn>
          <Btn kind="line" onClick={() => navigator.clipboard?.writeText(md).then(() => setMsg({ ok: true, t: 'Copied as Markdown.' })).catch(() => setMsg({ ok: false, t: 'Copy was blocked here.' }))}>
            Copy Markdown
          </Btn>
        </div>
        {msg && (
          <div className={cx(msg.ok ? 'text-ok' : 'text-red')}>
            {msg.t}{' '}
            {msg.url && (
              <a href={msg.url} target="_blank" rel="noreferrer" className="underline">
                Open it
              </a>
            )}
          </div>
        )}
        <ShareClientReport clientId={clientId} pack={{ quarter: q.label, from: q.from, md }} />
      </aside>
    </div>
  );
}
