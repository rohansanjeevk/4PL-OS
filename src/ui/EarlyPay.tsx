// Payables → Early payment for carriers (#515, sandbox only): ask the simulated lender to pay a carrier now against an
// approved invoice, accept or decline its offer for the carrier, and see the payment run repay the lender on the due
// date. Made-up terms and no money moves; every line says so.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PARTY } from '@/kernel/ref';
import { sources } from '@/kernel/sources';
import { earlyPayBlock, earlyPayRequest, EARLYPAY_NOTE, paidInvoiceIds, requestFor, type EarlyPayState, type Lender } from '@/kernel/earlypay';
import type { PayState } from '@/kernel/payables';
import { earlyPayRows, filterEarlyPay, EARLYPAY_PAGE_SIZE, type EarlyPayQueue } from '@/kernel/earlypayqueue';
import { earlyPaySummary } from '@/kernel/metrics';
import { practiceEarlyPayAt, practiceExpiringOffers, practicePayablesAt } from '@/kernel/earlypaypractice';
import { viewNow } from '@/kernel/timemachine';
import { Btn } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { abs, day } from './format';

const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const STATUS: Record<EarlyPayState['status'], string> = {
  requested: 'asked',
  offered: 'offer waiting',
  refused: 'refused',
  expired: 'offer expired',
  declined: 'declined',
  accepted: 'accepted: the payment run repays the lender',
  settled: 'settled: the lender was repaid',
};

export function EarlyPayPanel({ st }: { st: PayState }) {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');
  const [visible, setVisible] = useState(EARLYPAY_PAGE_SIZE);
  const [queue, setQueue] = useState<EarlyPayQueue>('all');
  const { now, ep, expiring, payables } = useMemo(() => {
    const at = viewNow();
    const payables = practicePayablesAt(st.payables, at);
    const paid = paidInvoiceIds(payables, st.runs, at);
    return {
      now: at,
      payables,
      ep: practiceEarlyPayAt(k.events, at, k.workspace, k.canSimulate, paid),
      expiring: practiceExpiringOffers(payables, k.events, at, k.workspace, k.canSimulate),
    };
  }, [st.payables, st.runs, k.events, k.now, k.workspace, k.canSimulate]);
  if (k.workspace !== 'sandbox') return null;
  const admin = k.can('EARLYPAY_DECIDED');
  const eligible = earlyPayRows(payables, ep);
  const queueOptions: readonly QueueOption<EarlyPayQueue>[] = ([
    ['all', 'All invoices', 'Queue: every early-payment invoice'],
    ['waiting', 'Simulated offer waiting', 'Queue: invoices with a simulated offer waiting'],
    ['expiringSoon', 'Expiring within 24 hours', 'Queue: invoices whose simulated offer expires within 24 hours'],
    ['accepted', 'Accepted, awaiting repayment', 'Queue: accepted invoices awaiting repayment'],
    ['finished', 'Finished', 'Queue: finished early-payment requests'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterEarlyPay(eligible, ep, v, now).length]);
  const filtered = queueShown(eligible, filterEarlyPay(eligible, ep, queue, now), queueOptions.map((o) => o[3]));
  const rows = filtered.slice(0, visible);
  const hasMore = filtered.length > visible;
  const ask = async (invoiceId: string) => {
    setBusy(invoiceId);
    setMsg('');
    try {
      const [lender] = (await sources.lenders.load(k.workspace)) as Lender[];
      if (!lender) throw new Error('No lender is available here.');
      const p = payables.find((x) => x.invoiceId === invoiceId)!;
      const requestId = `ep_${invoiceId}_${now.toString(36)}`;
      for (const e of earlyPayRequest({ payable: p, lender, requestId, now, ws: k.workspace, st: ep })) await k.record(e, 'earlypay', `${requestId}:${e.type}`);
    } catch (x) {
      setMsg((x as Error).message);
    } finally {
      setBusy('');
    }
  };
  const decide = (r: EarlyPayState, decision: 'accepted' | 'declined') => k.record({ type: 'EARLYPAY_DECIDED', requestId: r.requestId, decision }, 'earlypay', `${r.requestId}:decided`).catch((x) => setMsg((x as Error).message));
  const statement = async (r: EarlyPayState) => {
    const [lender] = (await sources.lenders.load(k.workspace)) as Lender[];
    if (!lender || !r.offer) return;
    const s = lender.statement({ netInr: r.offer.netInr, feeInr: r.offer.feeInr });
    await k.record({ type: 'EARLYPAY_STATEMENT', requestId: r.requestId, lenderId: r.lenderId, repaidInr: s.repaidInr, ourFeeInr: s.ourFeeInr, simulated: true }, 'earlypay', `${r.requestId}:statement`).catch((x) => setMsg((x as Error).message));
  };
  return (
    <section className="mt-6" aria-label="Early payment for carriers" data-testid="earlypay">
      <h2 className="text-section font-semibold">Early payment for carriers</h2>
      <p className="mt-1 max-w-[820px] text-[12px] text-amber">{EARLYPAY_NOTE}</p>
      <p className="mt-1 max-w-[820px] text-[12px] text-muted">
        A carrier waiting on an approved invoice can be paid now by a lender, which the payment run then repays on the due date. With your consent the lender sees only that invoice, its audit result and your approval. Only a regulated lender may ever lend; here a simulated one answers at once. Accepting needs admin access, because it changes who the payment run pays.
      </p>
      {msg && (
        <p className="mt-1 text-[12px] text-red" role="alert">
          {msg}
        </p>
      )}
      {ep.size > 0 && (() => { const sum = earlyPaySummary(ep.values(), expiring.total); return (
        <p className="mt-2 text-[12.5px] text-muted" data-testid="earlypay-summary">
          {sum.waiting} simulated offer{sum.waiting === 1 ? '' : 's'} waiting{sum.expiringSoon ? ` · ${sum.expiringSoon} expiring within 24 hours` : ''}
          {sum.accepted ? ` · ${sum.accepted} accepted awaiting repayment (${inr(sum.acceptedAdvanceInr)} advanced, simulated)` : ''}
          {sum.finished ? ` · ${sum.settled} of ${sum.finished} finished requests settled (${Math.round((sum.settledShare ?? 0) * 100)}%)${sum.medianFeeShare != null ? `, median lender fee ${(sum.medianFeeShare * 100).toFixed(1)}% of the invoice net` : ''}` : ' · no finished requests yet'}
        </p> ); })()}
      {expiring.total > 0 && <section className="mt-2 text-[12px]" aria-label="Simulated offers nearing expiry">
        <p className="text-amber">Simulated offers expiring within 24 hours (practice):</p>
        <ul>{expiring.rows.map((r) => <li key={r.requestId}>Invoice {r.number} · stands until {abs(r.expiresAt)}</li>)}</ul>
        {expiring.total > expiring.rows.length && <p>And {expiring.total - expiring.rows.length} more simulated offers.</p>}
      </section>}
      {eligible.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={(q) => { setQueue(q); setVisible(EARLYPAY_PAGE_SIZE); }} total={eligible.length} shown={filtered.length} groupLabel="Early payment queue" countTestId="earlypay-queue-count" className="mt-3" />
      )}
      <table className="tnum mt-2 w-full max-w-[1000px]" aria-label="Early payment">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal">Invoice</th>
            <th className="font-normal">Carrier</th>
            <th className="text-right font-normal">Net due</th>
            <th className="font-normal">Due</th>
            <th className="font-normal">Early payment</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const r = requestFor(ep, p.invoiceId) ?? [...ep.values()].reverse().find((x) => x.invoiceId === p.invoiceId);
            const block = earlyPayBlock(p, ep, now, k.workspace);
            return (
              <tr key={p.invoiceId} className="border-b border-line2 align-top" data-testid="earlypay-row">
                <td className="py-1.5">{p.number}</td>
                <td>{PARTY[p.partyId]?.name ?? p.partyId}</td>
                <td className="text-right">{inr(p.netInr)}</td>
                <td>{day(p.dueAt)}</td>
                <td className="py-1.5">
                  {r && <div>{STATUS[r.status]}{r.refusal ? `: ${r.refusal}` : ''}</div>}
                  {r?.offer && r.status === 'offered' && (
                    <div className="text-[12px]">
                      The lender pays the carrier {inr(r.offer.advanceInr)} on {day(r.offer.payOn)} (fee {inr(r.offer.feeInr)} for {r.offer.days} days), and the payment run repays {inr(r.offer.netInr)} on {day(r.offer.repayOn)}. Stands until {abs(r.offer.expiresAt)}.
                      <div className="mt-1 flex gap-2">
                        <Btn kind="solid" disabled={!admin} title={admin ? undefined : 'Accepting needs admin access'} onClick={() => decide(r, 'accepted')}>
                          Accept for the carrier
                        </Btn>
                        <Btn onClick={() => decide(r, 'declined')}>Decline</Btn>
                      </div>
                    </div>
                  )}
                  {r?.offer && (r.status === 'accepted' || r.status === 'settled') && (
                    <div className="text-[12px] text-muted">
                      Carrier paid {inr(r.offer.advanceInr)} by the lender; the lender is repaid {inr(r.offer.netInr)} on {day(r.offer.repayOn)}.
                      {r.statement ? ` Lender’s statement: repaid ${inr(r.statement.repaidInr)}, our fee ${inr(r.statement.ourFeeInr)} (internal).` : ''}
                    </div>
                  )}
                  {r?.status === 'settled' && !r.statement && (
                    <Btn kind="line" onClick={() => void statement(r)}>
                      Record the lender’s statement
                    </Btn>
                  )}
                  {!block && (
                    <Btn kind="line" disabled={!k.canWrite || busy === p.invoiceId} onClick={() => void ask(p.invoiceId)}>
                      {busy === p.invoiceId ? 'Asking…' : 'Ask the simulated lender'}
                    </Btn>
                  )}
                  {block && !r && <span className="text-[12px] text-muted">{block}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {hasMore && <Btn kind="line" onClick={() => setVisible((n) => n + EARLYPAY_PAGE_SIZE)}>Show more invoices</Btn>}
      {eligible.length > 0 && !filtered.length && <p className="mt-1 text-[12.5px] text-muted">No invoices in this queue.</p>}
      {!eligible.length && <p className="mt-1 text-muted">No approved carrier invoice to pay yet.</p>}
    </section>
  );
}
