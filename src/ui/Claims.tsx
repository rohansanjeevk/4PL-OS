import { claimAmount } from '@/kernel/claimamount';
import { claimsSummary } from '@/kernel/metrics';
import { SeeAsItWas } from './TimeMachine';
import { InsuranceLedger } from './CargoInsurance';
import { projectCounts } from '@/kernel/cartons';
import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, PARTY, MODE_LABEL } from '@/kernel/ref';
import { ClaimSensors } from './Sensors';
import { CLAIM_WARNING_HOURS, filterClaims, urgentClaims, KIND_LABEL, pendingClocks, evidenceFor, limitsForLeg, bookingNoticeDeadline, ROAD_ACT, ROAD_RULES, LIMITATION_ACT, shortages, type ClaimKind, type ClaimQueue, type ClaimState } from '@/kernel/claims';
import { NotesPanel, Unsaved } from './Notes';
import { useDraft, useHasDraft, useStay } from './drafts';
import { takeFocus } from './noteopen';
import type { Ccy } from '@/kernel/orders';
import type { ExceptionState, ShipmentState } from '@/kernel/types';
import { useUi } from './Shell';
import { Btn, cx, Empty, PageHead, Stat, useDialog } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { abs, day } from './format';

const money = (v: number, c: Ccy) => new Intl.NumberFormat(c === 'INR' ? 'en-IN' : 'en-GB', { style: 'currency', currency: c, maximumFractionDigits: 0 }).format(v);
const inr = (v: number) => money(Math.round(v), 'INR');
const left = (h: number) => (Math.abs(h) >= 48 ? `${Math.round(Math.abs(h) / 24)} days` : `${Math.round(Math.abs(h))} h`);
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const TONE: Record<string, string> = { Open: 'text-ink', 'Notice given': 'text-ai', Filed: 'text-ai', Settled: 'text-ok', Rejected: 'text-red', Withdrawn: 'text-faint' };

/** The claims desk in Audit: open claims with their clocks, the evidence, and what was recovered. */
export function Claims() {
  const k = useKernel();
  const ui = useUi();
  // opened from a mention in My work (#379): show that claim, whatever its status
  const [focus] = useState(() => takeFocus('claim'));
  const [sel, setSel] = useState<string | null>(focus);
  const [show, setShow] = useState<ClaimQueue>(focus ? 'all' : 'open');
  const open = useMemo(() => k.claims.filter((x) => x.status === 'Open' || x.status === 'Notice given' || x.status === 'Filed'), [k.claims]);
  const dueSoon = useMemo(() => urgentClaims(k.claims, k.now), [k.claims, k.now]);
  const queueOptions: readonly QueueOption<ClaimQueue>[] = ([
    ['open', 'Open', 'Queue: open claims'],
    ['urgent', `Urgent (${dueSoon.length})`, 'Queue: urgent claims'],
    ['finished', 'Finished', 'Queue: finished claims'],
    ['all', 'All', 'Queue: every claim'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterClaims(k.claims, v, k.now).length]);
  const list = queueShown(k.claims, filterClaims(k.claims, show, k.now), queueOptions.map((o) => o[3]));
  const listed = list.find((x) => x.id === sel);
  // a claim someone is writing about stays, whatever happens to the list; and the one shown is the one selected, so a
  // new claim at the top does not take its place (#1164)
  const stay = useStay(k, sel ? { kind: 'claim', id: sel } : null, !!listed);
  const c = listed ?? (stay ? k.claims.find((x) => x.id === sel) : undefined) ?? list[0];
  useEffect(() => {
    if (c && c.id !== sel) setSel(c.id);
  }, [c, sel]);
  const sum = claimsSummary(k.claims, dueSoon.length);
  if (!k.claims.length)
    return (
      <div className="scroll-y h-full">
        <Empty title="No claims yet">
          <p>Claims against carriers for damage, shortage or delay are opened from an exception (the button under it in Exceptions) or from a delivery whose count came up short (on the shipment, under its order lines). Each claim gathers its evidence from the event log and tracks notice and filing deadlines. For Indian domestic road claims, check the booking date and the applicable legal limits.</p>
        </Empty>
        {/* cargo insurance policies are listed even before any carrier claim exists (#514) */}
        <div className="px-5 pb-4">
          <InsuranceLedger />
        </div>
      </div>
    );
  return (
    <div className="flex h-full flex-col">
      <PageHead title={open.length ? `${open.length} claim${open.length === 1 ? '' : 's'} open with carriers` : 'No claim is open'} sub={dueSoon.length ? `${dueSoon.length} with a deadline within 3 days or missed.` : 'No deadline within 3 days.'} />
      <div className="stat-row border-b border-line bg-panel">
        {[
          ['Claims open', String(open.length)],
          ['Claimed', inr(sum.claimedInr)],
          ['Recovered', `${inr(sum.recoveredInr)}${sum.recoveredShare != null ? ` (${Math.round(sum.recoveredShare * 100)}% of settled claims)` : ''}`],
          ['Deadlines within 3 days or missed', String(dueSoon.length)],
        ].map(([l, v]) => (
          <Stat key={l} label={l} value={v} tone={l.startsWith('Deadlines') && dueSoon.length > 0 ? 'red' : undefined} />
        ))}
      </div>
      {sum.finished > 0 && (
        <p className="border-b border-line px-5 py-1.5 text-[12.5px] text-muted" data-testid="claims-summary">
          {sum.settled} of {sum.finished} finished claims settled ({Math.round((sum.settledShare ?? 0) * 100)}%)
          {sum.medianDaysToSettle != null ? ` · median ${Math.round(sum.medianDaysToSettle)} days from opening to settlement` : ''}
        </p>
      )}
      {k.workspace === 'sandbox' && <p className="border-b border-line bg-amberbg px-5 py-1.5 text-[12px] text-amber">Sandbox: the shipments behind these claims are simulated.</p>}
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="scroll-y border-r border-line">
          <div className="border-b border-line px-3 py-2">
            <QueueFilter options={queueOptions} value={show} onChange={setShow} total={k.claims.length} shown={list.length} groupLabel="Show claims" countTestId="claims-queue-count" className="" />
          </div>
          <ul>
            {list.map((x) => {
              const clocks = pendingClocks(x, k.now);
              return (
                <li key={x.id}>
                  <button onClick={() => setSel(x.id)} className={cx('w-full border-b border-line2 px-3 py-2 text-left hover:bg-hover', c?.id === x.id && 'bg-sel')}>
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-medium">{KIND_LABEL[x.kind]}</span>
                      <span className="mono text-[12px] text-muted">{x.ref}</span>
                      <span className={cx('ml-auto text-[12px]', TONE[x.status])}>{x.status}</span>
                    </div>
                    <div className="flex gap-2 text-[12px] text-muted">
                      <span>{PARTY[x.partyId]?.name ?? x.partyId}</span>
                      <span className="tnum">{money(x.amount, x.ccy)}</span>
                      {clocks.map((ck, index) => (index === 0 || ck.leftH < CLAIM_WARNING_HOURS) && <span key={ck.which} className={cx('ml-auto tnum', ck.missed ? 'font-medium text-red' : ck.leftH < CLAIM_WARNING_HOURS ? 'text-amber' : '')}>{ck.missed ? `${ck.which === 'notice' ? 'notice' : x.limits.indianRoad ? 'filing reminder' : 'time bar'} missed` : `${ck.which === 'notice' ? 'notice' : x.limits.indianRoad ? 'filing reminder' : 'time bar'} in ${left(ck.leftH)}`}</span>)}
                    </div>
                  </button>
                </li>
              );
            })}
            {!list.length && <li className="px-3 py-6 text-muted">{show === 'urgent' ? 'No missed deadlines or deadlines due in the next 3 days.' : show === 'finished' ? 'No finished claims yet.' : 'No open claims.'}</li>}
          </ul>
        </div>
        <div className="scroll-y">
          {c && <ClaimPanel key={c.id} c={c} left={!listed && stay} onClosed={() => { setSel(c.id); setShow('all'); }} onShip={(id) => ui.select(id)} />}
          <div className="px-5 pb-4">
            <InsuranceLedger />
          </div>
        </div>
      </div>
    </div>
  );
}

function ClaimPanel({ c, left: gone, onShip, onClosed }: { c: ClaimState; left: boolean; onClosed: () => void; onShip: (id: string) => void }) {
  const k = useKernel();
  const s = k.shipments.get(c.shipmentId) ?? k.archived.get(c.shipmentId);
  const x = c.exceptionId ? k.exceptions.find((e) => e.id === c.exceptionId) : undefined;
  const ev = useMemo(() => (s ? evidenceFor(s, c.legSeq, c.kind, x?.comments ?? [], projectCounts(k.events).get(s.id) ?? []) : []), [s, c.legSeq, c.kind, x, k.events]);
  const clocks = pendingClocks(c, k.now);
  const notice = clocks.find((x) => x.which === 'notice');
  const filing = clocks.find((x) => x.which === 'bar');
  const target = { kind: 'claim', id: c.id } as const;
  const draft = useDraft<{ ref: string; rec: string; note: string }>(k, target, 'step');
  const typed = draft.value ?? { ref: '', rec: '', note: '' };
  const { ref, rec, note } = typed;
  const type = (v: Partial<typeof typed>) => {
    const next = { ...typed, ...v };
    draft.set(next.ref || next.rec || next.note ? next : null);
  };
  const recovery = claimAmount(rec, true);
  const unsaved = useHasDraft(k, target);
  const [working, setBusy] = useState(false);
  const busy = working || draft.saving;
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    try {
      await draft.save(f);
    } finally {
      setBusy(false);
    }
  };
  const done = c.status === 'Settled' || c.status === 'Rejected' || c.status === 'Withdrawn';
  return (
    <div className="space-y-3 p-4" data-claim={c.id}>
      {gone && (
        <p role="status" className="rounded-[4px] border border-line bg-amberbg px-3 py-2 text-[12.5px] text-amber">
          This claim is no longer in the list shown. {unsaved ? 'It stays here because you have not finished writing about it. Your text is kept, and saves to this claim only.' : 'Pick another from the list to move on.'}
        </p>
      )}
      <div>
        <div className="text-[12px] text-muted">
          {c.id} · opened {abs(c.openedAt)} by {k.nameOf(c.openedBy)} · from {c.from === 'exception' ? 'an exception' : c.from === 'receipt' ? 'the count at delivery' : 'a person'} ·{' '}
          <SeeAsItWas at={c.openedAt} label="see it as it was when opened" />
        </div>
        <h2 className="mt-0.5 text-[17px] font-semibold">
          {KIND_LABEL[c.kind]} claim against {PARTY[c.partyId]?.name ?? c.partyId}: {money(c.amount, c.ccy)}
        </h2>
        <p className="mt-0.5 text-[12.5px]">{c.description}</p>
        {s && (
          <button className="mono mt-1 text-[12.5px] hover:underline" onClick={() => onShip(s.id)}>
            {c.ref} · leg {c.legSeq}, {LOC[s.legs.find((l) => l.seq === c.legSeq)?.from ?? '']?.name} → {LOC[s.legs.find((l) => l.seq === c.legSeq)?.to ?? '']?.name}
          </button>
        )}
      </div>
      <div className="rounded-[4px] border border-line bg-raise p-3 text-[12.5px]">
        <div className="font-medium">Deadlines</div>
        {c.startsAt == null && c.noticeDue == null ? (
          <p className="text-muted">No recorded date for these reminders yet. Check the source documents and notify the carrier promptly.</p>
        ) : (
          <dl className="mt-1 grid grid-cols-[140px_minmax(0,1fr)] gap-y-0.5">
            <dt className="text-muted">Delivered</dt>
            <dd className="tnum">{c.startsAt == null ? 'Not recorded' : abs(c.startsAt)}</dd>
            <dt className="text-muted">Notice to the carrier</dt>
            <dd className={cx('tnum', !c.noticeAt && notice?.which === 'notice' && (notice.missed ? 'font-medium text-red' : notice.leftH < CLAIM_WARNING_HOURS ? 'text-amber' : ''))}>
              {c.noticeDue == null ? 'Date unknown' : `by ${abs(c.noticeDue)}`} {!c.noticeAt && '· notice not recorded'} {c.noticeAt ? `· given ${day(c.noticeAt)}${c.noticeDue != null && c.noticeAt > c.noticeDue ? ', after the deadline' : ''}` : notice?.which === 'notice' ? (notice.missed ? '· missed' : `· ${left(notice.leftH)} left`) : ''}
            </dd>
            <dt className="text-muted">{c.limits.indianRoad ? 'Filing reminder' : 'Time bar'}</dt>
            <dd className={cx('tnum', filing?.which === 'bar' && (filing.missed ? 'font-medium text-red' : filing.leftH < CLAIM_WARNING_HOURS ? 'text-amber' : ''))}>
              {c.barDue == null ? 'Date unknown' : `by ${abs(c.barDue)}`} {c.filedAt ? `· filed ${day(c.filedAt)}` : filing?.which === 'bar' ? (filing.missed ? '· missed' : `· ${left(filing.leftH)} left`) : ''}
            </dd>
          </dl>
        )}
        <p className="mt-1 text-[11.5px] text-muted">
          {c.limits.source}. Usual limits, not legal advice; check the contract and legal deadlines.
          {c.limits.indianRoad && <RoadSources bookingDue={c.bookingNoticeDue} showBooking={c.kind !== 'delay'} />}
        </p>
      </div>
      <div>
        <div className="text-[12.5px] font-medium">Evidence from the event log</div>
        <ul className="mt-1 space-y-0.5 text-[12.5px]">
          {ev.map((e, i) => (
            <li key={i} className="flex gap-2">
              <span className="tnum w-[96px] shrink-0 text-muted">{day(e.at)}</span>
              <span>{e.what}</span>
            </li>
          ))}
          {!ev.length && <li className="text-muted">The shipment is no longer in the book.</li>}
        </ul>
      </div>
      {s && c.kind !== 'delay' && <ClaimSensors s={s} legSeq={c.legSeq} />}
      {!done && k.canWrite && (
        <div className="space-y-2 rounded-[4px] border border-line bg-raise p-3">
          <div className="text-[12.5px] font-medium">Next step</div>
          <div className="flex flex-wrap items-end gap-2">
            {(c.status === 'Open' || c.status === 'Notice given' || (c.status === 'Filed' && !c.noticeAt)) && (
              <input className={cx(field, 'w-56')} placeholder="Carrier's reference (optional)" value={ref} readOnly={busy} onChange={(e) => type({ ref: e.target.value })} aria-label="Carrier's reference" />
            )}
            {(c.status === 'Open' || (c.status === 'Filed' && !c.noticeAt)) && (
              <Btn kind="line" disabled={busy} onClick={() => run(() => k.claimStep(c.id, c.shipmentId, { type: 'CLAIM_NOTICE_SENT', ref: ref.trim() || undefined }))}>
                Record notice given
              </Btn>
            )}
            {(c.status === 'Open' || c.status === 'Notice given') && (
              <Btn kind="solid" disabled={busy} onClick={() => run(() => k.claimStep(c.id, c.shipmentId, { type: 'CLAIM_FILED', ref: ref.trim() || undefined }))}>
                Record claim filed
              </Btn>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-2 border-t border-line pt-2">
            <label className="text-[12px] text-muted">
              Recovered ({c.ccy})
              <input className={cx(field, 'tnum mt-0.5 block w-28')} inputMode="decimal" aria-invalid={!!rec && recovery === null} value={rec} readOnly={busy} onChange={(e) => type({ rec: e.target.value })} />
              {rec && recovery === null && <span role="alert">Enter zero or a positive amount with up to two decimal places.</span>}
            </label>
            <input className={cx(field, 'w-56')} placeholder="Note (optional)" value={note} readOnly={busy} onChange={(e) => type({ note: e.target.value })} aria-label="Settlement note" />
            <Btn kind="line" disabled={busy || recovery === null} onClick={() => run(() => k.claimStep(c.id, c.shipmentId, { type: 'CLAIM_SETTLED', recovered: recovery!, ccy: c.ccy, note: note.trim() || undefined }).then(onClosed))}>
              Record settlement
            </Btn>
            <Btn disabled={busy} onClick={() => run(() => k.claimStep(c.id, c.shipmentId, { type: 'CLAIM_CLOSED', outcome: 'rejected', note: note.trim() || undefined }).then(onClosed))}>
              Carrier rejected it
            </Btn>
            <Btn disabled={busy} onClick={() => run(() => k.claimStep(c.id, c.shipmentId, { type: 'CLAIM_CLOSED', outcome: 'withdrawn', note: note.trim() || undefined }).then(onClosed))}>
              Withdraw
            </Btn>
          </div>
          <p className="text-[11.5px] text-muted">Contacting the carrier happens outside the OS; these record that it was done. {k.teamKind === 'shipper' ? 'A recovered amount is money back from the carrier on this shipment.' : "A recovered amount counts towards the shipment's gross margin."}</p>
        </div>
      )}
      {done && (
        <p className={cx('text-[13px]', TONE[c.status])}>
          {c.status === 'Settled' ? `Settled ${day(c.settledAt!)}: ${money(c.recovered!, c.recoveredCcy!)} recovered (${inr(c.recoveredInr)}).` : `${c.status} ${day(c.closedAt!)}.`} {c.note}
        </p>
      )}
      {done && !busy && draft.value && (
        <Unsaved
          target={target}
          what="This claim was closed before your step was saved. What you had typed:"
          text={[ref && `Carrier's reference: ${ref}`, rec && `Recovered (${c.ccy}): ${rec}`, note].filter(Boolean).join('\n')}
          onDone={() => draft.set(null)}
        />
      )}
      <NotesPanel target={target} className="border-t border-line pt-3" />
    </div>
  );
}

/** Opening a claim, from an exception, from the count at delivery, or by hand. */
export function OpenClaim({ s, x, kind: kind0, onClose, onOpened }: { s: ShipmentState; x?: ExceptionState; kind?: ClaimKind; onClose: () => void; onOpened?: (id: string) => void }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  const k = useKernel();
  const short = shortages(s);
  const defaultLeg = x?.legSeq && s.legs.some((l) => l.seq === x.legSeq) ? x.legSeq : s.legs[s.legs.length - 1].seq;
  const [legSeq, setLegSeq] = useState(defaultLeg);
  const [kind, setKind] = useState<ClaimKind>(kind0 ?? (short.length && !x ? 'shortage' : x && /late|drift|overdue|delay/i.test(x.title) ? 'delay' : 'damage'));
  const [amount, setAmount] = useState('');
  const [ccy, setCcy] = useState<Ccy>('INR');
  const [desc, setDesc] = useState(kind0 === 'shortage' || (short.length && !x) ? short.map((v) => `${v.description}: ${v.short} of ${v.of} short`).join('; ') : x ? `${x.title}. ${x.detail}` : '');
  const [own, setOwn] = useState(false);
  const [nd, setNd] = useState('');
  const [bd, setBd] = useState('');
  const [busy, setBusy] = useState(false);
  const leg = s.legs.find((l) => l.seq === legSeq)!;
  const lim = limitsForLeg(leg, kind);
  const claimedAmount = claimAmount(amount);
  const valid = claimedAmount !== null && desc.trim().length > 3 && (!own || (Number(nd) > 0 && Number(bd) > 0));
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/35 p-4 md:p-10" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label="Open a claim" className="w-full max-w-[640px] rounded-[6px] border border-line bg-panel shadow-xl">
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-[15px] font-semibold">Open a claim · {s.plan.ref}</h2>
          <button onClick={onClose} className="rounded-[4px] px-2 py-1 text-muted hover:bg-hover" aria-label="Close">
            ✕
          </button>
        </div>
        <div className="space-y-3 px-5 py-3 text-[12.5px]">
          <div className="flex flex-wrap gap-3">
            <label className="text-[12px] text-muted">
              Kind
              <select className={cx(field, 'mt-0.5 block')} value={kind} onChange={(e) => setKind(e.target.value as ClaimKind)}>
                {(['damage', 'shortage', 'delay'] as const).map((v) => (
                  <option key={v} value={v}>
                    {KIND_LABEL[v]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[12px] text-muted">
              Against the carrier of
              <select className={cx(field, 'mt-0.5 block')} value={legSeq} onChange={(e) => setLegSeq(Number(e.target.value))}>
                {s.legs.map((l) => (
                  <option key={l.seq} value={l.seq}>
                    Leg {l.seq}: {PARTY[l.partyId]?.name} ({MODE_LABEL[l.mode]})
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[12px] text-muted">
              Amount claimed
              <span className="mt-0.5 flex gap-1">
                <select className={field} value={ccy} onChange={(e) => setCcy(e.target.value as Ccy)} aria-label="Currency">
                  {(['INR', 'USD', 'EUR'] as const).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
                <input className={cx(field, 'tnum w-28')} inputMode="decimal" aria-invalid={!!amount && claimedAmount === null} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount claimed" />
                {amount && claimedAmount === null && <span role="alert">Enter a positive amount with up to two decimal places.</span>}
              </span>
            </label>
          </div>
          <label className="block text-[12px] text-muted">
            What happened
            <textarea className="mt-0.5 block w-full rounded-[4px] border border-line bg-raise p-2 text-[16px] text-ink sm:text-[12.5px]" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} />
          </label>
          <div className="rounded-[4px] border border-line bg-raise p-2.5">
            <div>
              {!own && lim.indianRoad ? (
                <>Limits: notice reminder {lim.noticeDays === 0 ? 'at delivery' : `within ${lim.noticeDays} days of delivery`}. Filing reminder within {lim.barDays} days of delivery.</>
              ) : <>Limits: notice within <b>{own ? nd || '…' : lim.noticeDays} days</b> and claim within <b>{own ? bd || '…' : lim.barDays} days</b> of delivery.</>}
            </div>
            <div className="text-[11.5px] text-muted">{lim.source}. Usual limits, not legal advice. {lim.indianRoad && <RoadSources bookingDue={bookingNoticeDeadline(leg, lim)} showBooking={lim.bookingNoticeDays != null} />}</div>
            <label className="mt-1 flex items-center gap-2 text-[12px]">
              <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} className="h-4 w-4 accent-[var(--ink)]" /> The contract sets other limits
            </label>
            {own && (
              <div className="mt-1 flex gap-2">
                <input className={cx(field, 'tnum w-24')} placeholder="Notice days" value={nd} onChange={(e) => setNd(e.target.value)} aria-label="Notice days" />
                <input className={cx(field, 'tnum w-24')} placeholder="Claim days" value={bd} onChange={(e) => setBd(e.target.value)} aria-label="Claim days" />
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2 border-t border-line px-5 py-2.5">
          <Btn
            kind="solid"
            disabled={!valid || busy || !k.canWrite}
            onClick={async () => {
              setBusy(true);
              try {
                const id = await k.openClaim({ shipmentId: s.id, legSeq, partyId: leg.partyId, kind, amount: claimedAmount!, ccy, description: desc.trim(), exceptionId: x?.id, from: x ? 'exception' : kind === 'shortage' && short.length ? 'receipt' : 'manual', noticeDays: own ? Number(nd) : undefined, barDays: own ? Number(bd) : undefined });
                onOpened?.(id);
                onClose();
              } finally {
                setBusy(false);
              }
            }}
          >
            Open the claim
          </Btn>
          <Btn onClick={onClose}>Cancel</Btn>
        </div>
      </div>
    </div>
  );
}

function RoadSources({ bookingDue, showBooking }: { bookingDue?: number | null; showBooking?: boolean }) {
  return <span className="block">
    {showBooking && (bookingDue == null ? 'Actual booking date not confirmed. Check the goods receipt for the separate section 16 deadline. ' : `Section 16 booking-based notice by ${abs(bookingDue)}. `)}
    {showBooking && <>Rule 12(6): written notice at handover for apparent loss or damage, within 6 days if hidden. Section 16: written notice within 180 days of booking before instituting suit. Contract reminders do not remove statutory requirements. </>}No separate filing time bar was confirmed in the Carriage by Road Act. The Limitation Act 1963, Schedule articles 10 and 11, generally provides three years for suits against carriers, starting from loss or injury, or when delivery was due. Confirm the applicable date and law separately.{' '}
    <a className="underline" href={ROAD_ACT} target="_blank" rel="noreferrer">Act</a> · <a className="underline" href={ROAD_RULES} target="_blank" rel="noreferrer">Rules</a> · <a className="underline" href={LIMITATION_ACT} target="_blank" rel="noreferrer">Limitation Act</a>
  </span>;
}
