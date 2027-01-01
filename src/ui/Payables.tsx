import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, PARTY } from '@/kernel/ref';
import { ageing, cashByWeek, DEFAULT_TERMS, duePayables, filterPayRuns, openPayables, openReceivables, projectPay, runItems, type Ageing, type PayRun, type PayRunQueue } from '@/kernel/payables';
import { accruedTotal, conv } from '@/kernel/audit';
import { gstPosition, type GstHeads } from '@/kernel/gst';
import { TdsPanel } from './Tds';
import { PayoutSteps } from './PayoutSteps';
import { EarlyPayPanel } from './EarlyPay';
import { DutyFinPanel } from './DutyFin';
import { Btn, cx, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';

const D = 864e5;
const inr = (v: number) => (v < 0 ? '−' : '') + `₹${Math.round(Math.abs(v)).toLocaleString('en-IN')}`;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const wk = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function AgeRow({ label, a }: { label: string; a: Ageing }) {
  return (
    <tr className="tnum border-b border-line2">
      <td className="py-1.5">{label}</td>
      <td className="text-right">{inr(a.notDue)}</td>
      <td className={cx('text-right', a.d30 > 0 && 'text-amber')}>{inr(a.d30)}</td>
      <td className={cx('text-right', a.d60 > 0 && 'text-amber')}>{inr(a.d60)}</td>
      <td className={cx('text-right', a.over > 0 && 'text-red')}>{inr(a.over)}</td>
      <td className="text-right font-medium">{inr(a.total)}</td>
    </tr>
  );
}

/** Paying carriers and cash (#124): payables, payment runs a person approves, receivables, ageing and cash by week. */
export function PayablesView() {
  const k = useKernel();
  const now = Date.now();
  const st = useMemo(() => projectPay(k.events, k.invoices, k.clientInvoices, now), [k.events, k.invoices, k.clientInvoices]); // eslint-disable-line react-hooks/exhaustive-deps
  const [days, setDays] = useState(7);
  const due = duePayables(st, now + days * D);
  const weeks = cashByWeek(st, now);
  const accrue = accruedTotal(k.accrualRows);
  const admin = k.can('PAYRUN_DECIDED');
  const approvedIds = useMemo(() => new Set(st.runs.filter((r) => r.status === 'approved').map((r) => r.id)), [st.runs]);
  const [recv, setRecv] = useState<Record<string, string>>({});
  const [runQueue, setRunQueue] = useState<PayRunQueue>('all');
  const draft = async () => {
    const t = Date.now();
    const d = new Date(t);
    const payOn = t + 2 * D;
    // each invoice's TDS is fixed now, at the run's pay date (#385)
    const run: PayRun = { id: `pr_${t.toString(36)}`, number: `PAY-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(st.runs.length + 1).padStart(3, '0')}`, payOn, items: runItems(st, due, payOn) };
    await k.record({ type: 'PAYRUN_DRAFTED', run }, 'pay', run.id);
  };
  const open = openPayables(st);
  const queueOptions: readonly QueueOption<PayRunQueue>[] = ([
    ['draft', 'Needs approval', 'Queue: payment runs needing approval'],
    ['approved', 'Approved', 'Queue: approved payment runs'],
    ['void', 'Voided', 'Queue: voided payment runs'],
    ['all', 'All runs', 'Queue: every payment run'],
  ] as const).map(([v, label, aria]) => [v, label, aria, filterPayRuns(st.runs, v).length]);
  const shownRuns = queueShown(st.runs, filterPayRuns(st.runs, runQueue), queueOptions.map((o) => o[3]));
  return (
    <div className="scroll-y h-full text-body" aria-label="Payables and cash">
      <PageHead
        title={open.length ? `${inr(open.reduce((a, p) => a + p.netInr, 0))} to pay carriers` : 'Nothing to pay carriers'}
        sub={
          <>
            <Intro className="" more={`An approved carrier invoice is payable on its date plus the carrier’s terms (${DEFAULT_TERMS.carrier} days unless set). Disputed invoices are held in full until a person approves them. A payment run is drafted from what is due.`}>
              An admin approves each payment run. Nothing is paid from here: an approved run is the instruction for your finance system or bank.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: these invoices are simulated.</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-1">
      <p className="mt-2" data-testid="pay-summary">
        {open.length} payable{open.length === 1 ? '' : 's'}, {inr(open.reduce((a, p) => a + p.amountInr, 0))} gross: {inr(open.reduce((a, p) => a + p.netInr, 0))} to the carriers and {inr(open.reduce((a, p) => a + p.tdsInr, 0))} TDS to deposit. Held in dispute: {st.held} invoice{st.held === 1 ? '' : 's'}, {inr(st.heldInr)}. {st.inReview} more still in review and not payable yet.
      </p>

      <h2 className="mt-6 text-section font-semibold">Ageing</h2>
      <table className="mt-1 w-full max-w-[820px]" aria-label="Ageing">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal" />
            <th className="text-right font-normal">Not yet due</th>
            <th className="text-right font-normal">1 to 30 days late</th>
            <th className="text-right font-normal">31 to 60</th>
            <th className="text-right font-normal">Over 60</th>
            <th className="text-right font-normal">Total</th>
          </tr>
        </thead>
        <tbody>
          <AgeRow label="Owed to carriers" a={ageing(open, now)} />
          <AgeRow label="Owed by clients" a={ageing(openReceivables(st), now)} />
        </tbody>
      </table>

      <h2 className="mt-6 text-section font-semibold">Cash by week</h2>
      <table className="mt-1 w-full max-w-[820px]" aria-label="Cash by week">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal">Week of</th>
            <th className="text-right font-normal">Due out to carriers (net)</th>
            <th className="text-right font-normal">TDS to deposit</th>
            <th className="text-right font-normal">Due in from clients</th>
            <th className="text-right font-normal">Net</th>
            <th className="text-right font-normal">Running net</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w, i) => (
            <tr key={w.week} className="tnum border-b border-line2">
              <td className="py-1.5">
                {wk(w.week)} {i === 0 && <span className="text-[11px] text-muted">and anything overdue</span>}
              </td>
              <td className="text-right">{w.outInr ? inr(w.outInr) : '—'}</td>
              <td className="text-right">{w.tdsInr ? inr(w.tdsInr) : '—'}</td>
              <td className="text-right">{w.inInr ? inr(w.inInr) : '—'}</td>
              <td className={cx('text-right', w.netInr < 0 && 'text-red')}>{w.netInr ? inr(w.netInr) : '—'}</td>
              <td className={cx('text-right font-medium', w.cumulativeInr < 0 && 'text-red')}>{inr(w.cumulativeInr)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 max-w-[820px] text-[12px] text-muted">
        Measured from approved invoices on both sides. Carriers are paid the net of TDS, and the TDS is deposited by the 7th of the following month. Apart from these weeks: about {inr(accrue)} of freight has no approved invoice yet, counting every leg that has started, those still on their way and bills in review (an estimate from contract rates, the same figure as Accruals). It has no due date, so it is not in any week above.
      </p>

      <EarlyPayPanel st={st} />
      <DutyFinPanel />

      <h2 className="mt-6 text-section font-semibold">Payment runs</h2>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <span className="text-muted">Due within</span>
        <input type="number" min={0} max={90} aria-label="Days ahead" className={cx(input, 'w-[56px]')} value={days} onChange={(e) => setDays(Math.max(0, Number(e.target.value) || 0))} />
        <span className="text-muted">
          days and not in a run: {due.length} invoice{due.length === 1 ? '' : 's'}, {inr(due.reduce((a, p) => a + p.amountInr, 0))} gross, {inr(due.reduce((a, p) => a + p.netInr, 0))} net of TDS
        </span>
        <Btn kind="line" disabled={!due.length || !k.canWrite} onClick={draft}>
          Draft a payment run
        </Btn>
      </div>
      {st.runs.length > 0 && (
        <QueueFilter options={queueOptions} value={runQueue} onChange={setRunQueue} total={st.runs.length} shown={shownRuns.length} groupLabel="Show payment runs" countTestId="pay-run-queue-count" />
      )}
      {shownRuns.map((r) => (
        <div key={r.id} className="mt-2 rounded-[5px] border border-line" data-testid="pay-run">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
            <span className="mono font-medium">{r.number}</span>
            <span>
              {r.items.length} invoice{r.items.length === 1 ? '' : 's'}, {inr(r.totalInr)} gross, {inr(r.tdsInr)} TDS, <span className="font-medium">{inr(r.netInr)} to pay</span> on {day(r.payOn)}
            </span>
            <span className={r.status === 'approved' ? 'text-ok' : r.status === 'void' ? 'text-muted line-through' : 'text-amber'}>{r.status === 'draft' ? 'Draft: needs approval' : r.status === 'approved' ? `Approved by ${k.nameOf(r.decidedBy ?? '')}` : 'Void'}</span>
            <span className="text-muted">drafted by {k.nameOf(r.draftedBy)}</span>
            {r.status === 'draft' && (
              <span className="ml-auto flex gap-2">
                <Btn kind="solid" disabled={!admin} title={admin ? undefined : 'Approving a payment run needs admin access'} onClick={() => k.record({ type: 'PAYRUN_DECIDED', runId: r.id, decision: 'approved' }, 'pay', `${r.id}:decided`)}>
                  Approve the run
                </Btn>
                <Btn disabled={!admin} onClick={() => k.record({ type: 'PAYRUN_DECIDED', runId: r.id, decision: 'void' }, 'pay', `${r.id}:decided`)}>
                  Void
                </Btn>
              </span>
            )}
          </div>
          <div className="border-t border-line2 px-3 py-1.5 text-[12px] text-muted">
            {r.items
              .slice(0, 12)
              .map((x) => {
                const p = st.payables.find((y) => y.invoiceId === x.invoiceId);
                return `${PARTY[p?.partyId ?? '']?.name ?? p?.partyId ?? ''} ${p?.number ?? x.invoiceId} ${inr(x.amountInr)}${x.tdsInr ? ` less ${inr(x.tdsInr)} TDS (${x.tdsPct}%)` : ''}`;
              })
              .join(' · ')}
            {r.items.length > 12 ? ` · and ${r.items.length - 12} more` : ''}
          </div>
          {r.status === 'approved' && <PayoutSteps run={r} approvedIds={approvedIds} />}
        </div>
      ))}
      {!st.runs.length && <p className="mt-1 text-muted">No payment run yet.</p>}
      {st.runs.length > 0 && !shownRuns.length && <p className="mt-1 text-muted">No payment run in this queue.</p>}

      <TdsPanel st={st} />

      <h2 className="mt-6 text-section font-semibold">Owed by clients</h2>
      {st.receivables.length === 0 ? (
        <p className="mt-1 text-muted">No approved client invoice yet. Approve one in Client billing.</p>
      ) : (
        <table className="mt-1 w-full max-w-[980px]" aria-label="Receivables">
          <tbody>
            {st.receivables.map((r) => (
              <tr key={r.invoiceId} className="tnum border-b border-line2">
                <td className="mono py-1.5">{r.number}</td>
                <td>{CLIENT[r.clientId]?.name ?? r.clientId}</td>
                <td className="text-right">{inr(r.amountInr)}</td>
                <td className={cx('pl-3', r.outstandingInr > 0 && r.dueAt < now ? 'text-red' : 'text-muted')}>due {day(r.dueAt)}</td>
                <td className="text-right">{r.outstandingInr > 0.005 ? `${inr(r.outstandingInr)} outstanding` : <span className="text-ok">received</span>}</td>
                <td className="pl-3 text-right">
                  {r.outstandingInr > 0.005 && (
                    <span className="inline-flex items-center gap-1">
                      <input className={cx(input, 'w-[110px] text-right')} aria-label={`Amount received on ${r.number}`} placeholder="Received ₹" value={recv[r.invoiceId] ?? ''} onChange={(e) => setRecv({ ...recv, [r.invoiceId]: e.target.value })} />
                      <Btn
                        kind="line"
                        disabled={!k.canWrite || !(Number(recv[r.invoiceId]) > 0)}
                        onClick={async () => {
                          await k.record({ type: 'RECEIPT_RECORDED', invoiceId: r.invoiceId, amountInr: Math.min(r.outstandingInr, Number(recv[r.invoiceId])) }, 'pay', `rc:${r.invoiceId}:${Date.now()}`);
                          setRecv({ ...recv, [r.invoiceId]: '' });
                        }}
                      >
                        Record receipt
                      </Btn>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <GstPosition />
      </div>
    </div>
  );
}

/** GST on approved invoices both ways (#384): output tax on client invoices less their credit notes, and input tax on carrier invoices as billed. */
function GstPosition() {
  const k = useKernel();
  const rows = useMemo(() => {
    const p = gstPosition(k.clientInvoices, k.invoices, (id) => PARTY[id], k.gst, (v, c) => conv(v, c, 'INR'));
    return { out: p.output, inp: p.input };
  }, [k.clientInvoices, k.invoices, k.gst]);
  if (!rows.out.n && !rows.inp.n) return null;
  const Row = ({ label, a, rcm }: { label: string; a: GstHeads; rcm: string }) => (
    <tr className="tnum border-b border-line2">
      <td className="py-1.5">
        {label} <span className="text-[11.5px] text-muted">({a.n})</span>
      </td>
      <td className="text-right">{inr(a.cgstInr)}</td>
      <td className="text-right">{inr(a.sgstInr)}</td>
      <td className="text-right">{inr(a.igstInr)}</td>
      <td className="text-right">{a.unsplitInr ? inr(a.unsplitInr) : '—'}</td>
      <td className="text-right" title={rcm}>
        {a.rcmInr ? inr(a.rcmInr) : '—'}
      </td>
    </tr>
  );
  return (
    <>
      <h2 className="mt-6 text-section font-semibold">GST on approved invoices</h2>
      <table className="mt-1 w-full max-w-[820px]" aria-label="GST on approved invoices">
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">
            <th className="py-1 font-normal" />
            <th className="text-right font-normal">CGST</th>
            <th className="text-right font-normal">SGST or UTGST</th>
            <th className="text-right font-normal">IGST</th>
            <th className="text-right font-normal">Not split</th>
            <th className="text-right font-normal">Reverse charge</th>
          </tr>
        </thead>
        <tbody>
          <Row label="Output tax, client invoices less credit notes" a={rows.out} rcm="Payable by clients under reverse charge; not collected" />
          <Row label="Input tax, carrier invoices as billed" a={rows.inp} rcm="Owed by the team on carriers that bill no GST, at the reverse-charge rate" />
        </tbody>
      </table>
      <p className="mt-1 max-w-[820px] text-[12px] text-muted">
        Split by state: the same state as the team gives CGST and SGST, another state IGST. Not split: invoices drafted before the split, or a carrier or the team with no state yet (set them in Master data and Client billing). Reverse charge amounts are owed, not collected or billed, and are not added to the other columns. Nothing is filed from here.
      </p>
    </>
  );
}
