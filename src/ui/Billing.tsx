import { lazy, Suspense, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOC, MODE_LABEL, canonicalRef } from '@/kernel/ref';
import { laneVolumes } from '@/kernel/rfq';
import { BASIS_LABEL, filterClientInvoices, sampleClientRates, type BillRow, type ClientInvoiceQueue, type ClientInvoiceState, type RateBasis } from '@/kernel/billing';
import type { Mode } from '@/kernel/types';
import type { Ccy } from '@/kernel/orders';
import { DEFAULT_GST, GST_STATES, SAC_LABEL, gstPartyErrors, gstSplit, partyState, stateName, type GstSplit } from '@/kernel/gst';
import { invoiceSheet } from '@/kernel/sheets';
import { unbilledDeliveries } from '@/kernel/orderpath';
import { creditExposure } from '@/kernel/creditexposure';
import { projectPay } from '@/kernel/payables';
import { firstRows } from '@/kernel/work';
import { marketHeads, marketNote, marketTaxRows, type InvoiceTax } from '@/kernel/taxmarkets';
import { useUi } from './Shell';
import { Btn, cx, Intro, PageHead, Stat } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';
import { ExportXlsx } from './xlsx';

const TaxMarkets = lazy(() => import('./TaxMarkets').then((m) => ({ default: m.TaxMarkets })));
const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const head = 'border-b border-line px-3 py-1.5 first:pl-5 last:pr-5 text-left text-[11.5px] font-medium text-muted';
const cell = 'border-b border-line2 px-3 py-1.5 first:pl-5 last:pr-5';
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pct = (m: number, r: number) => (r ? `${((m / r) * 100).toFixed(1)}%` : '—');
const monthStart = (t: number, back = 0) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth() - back, 1).getTime();
};

/** The sell side: client rates, what each delivered shipment earns, and client invoices. */
export function Billing() {
  const k = useKernel();
  const ui = useUi();
  const [busy, setBusy] = useState('');
  const [clientId, setClientId] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [gst, setGst] = useState('18');
  const [period, setPeriod] = useState<'this' | 'last' | 'all'>('all');
  const [msg, setMsg] = useState('');
  const [includeWithoutProof, setIncludeWithoutProof] = useState(false);
  const [allQueue, setAllQueue] = useState(false);
  const coarseNow = Math.floor(k.now / 300_000) * 300_000; // #1665: queue days and period move on the coarse clock

  const rows = useMemo(() => [...new Map([...k.archived, ...k.shipments]).values()].filter((s) => s.actualDelivery != null).map(k.billRow), [k.archived, k.shipments, k.billRow]);
  const queue = useMemo(() => unbilledDeliveries(rows, k.clientInvoices, coarseNow), [rows, k.clientInvoices, coarseNow]);
  // Client credit exposure (#2332): owed + draft + delivered-unbilled against a limit an
  // admin set in the contract terms. Internal advice only; no limit on record is not checked.
  const exposure = useMemo(() => {
    const unbilled = new Map<string, number>();
    for (const r of rows) if (!r.invoiceId && r.revenueInr != null && r.revenueInr > 0) {
      const id = canonicalRef('client', r.s.plan.clientId);
      unbilled.set(id, (unbilled.get(id) ?? 0) + r.revenueInr);
    }
    return creditExposure(projectPay(k.events, k.invoices, k.clientInvoices, coarseNow).receivables, k.clientInvoices, k.clientContracts, unbilled, coarseNow);
  }, [rows, k.events, k.invoices, k.clientInvoices, k.clientContracts, coarseNow]);
  const exposureView = (
    <section className="border-b border-line px-5 py-3" aria-label="Client credit exposure">
      <h2 className="text-section font-semibold">Client credit exposure{k.workspace === 'sandbox' ? ' (simulated)' : ''}</h2>
      <p className="max-w-[90ch] text-muted">
        What each client owes on approved invoices, on draft invoices and on delivered work not yet billed, each part named, against the credit limit an admin set in the client’s contract terms. A client with no limit on record is not checked, so no flag beside them does not show they are within any limit. Internal advice only: nothing is held, blocked, billed or contacted from here, and limits and headroom are never shown to a client or in the portal.
      </p>
      {exposure.length ? (
        <div className="max-lg:overflow-x-auto">
          <table className="phone-cards w-full border-collapse text-[12.5px]">
            <thead><tr><th className={head}>Client</th><th className={cx(head, 'text-right')}>Owed</th><th className={cx(head, 'text-right')}>Draft invoices</th><th className={cx(head, 'text-right')}>Delivered, not billed</th><th className={cx(head, 'text-right')}>Total</th><th className={cx(head, 'text-right')}>Limit on record</th><th className={cx(head, 'text-right')}>Headroom</th><th className={head}>State</th></tr></thead>
            <tbody>
              {exposure.slice(0, 12).map((x) => (
                <tr key={x.clientId}>
                  <td data-label="Client" className={cell}>{CLIENT[x.clientId]?.name ?? x.clientId}</td>
                  <td data-label="Owed" className={cx(cell, 'tnum text-right')}>{inr(x.owedInr)}{x.overdueInr > 0 ? <span className="text-red"> ({inr(x.overdueInr)} overdue)</span> : ''}</td>
                  <td data-label="Draft invoices" className={cx(cell, 'tnum text-right')}>{inr(x.draftInr)}</td>
                  <td data-label="Delivered, not billed" className={cx(cell, 'tnum text-right')}>{inr(x.unbilledInr)}</td>
                  <td data-label="Total" className={cx(cell, 'tnum text-right font-medium')}>{inr(x.totalInr)}</td>
                  <td data-label="Limit on record" className={cx(cell, 'tnum text-right')}>{x.limitInr == null ? 'none on record' : inr(x.limitInr)}</td>
                  <td data-label="Headroom" className={cx(cell, 'tnum text-right', x.headroomInr != null && x.headroomInr < 0 && 'text-red')}>{x.headroomInr == null ? '—' : inr(x.headroomInr)}</td>
                  <td data-label="State" className={cx(cell, x.state === 'over' ? 'text-red' : x.state === 'near' ? 'text-amber' : 'text-muted')}>{x.state === 'over' ? 'Over the limit' : x.state === 'near' ? `Near the limit (${Math.round((x.usedShare ?? 0) * 100)}% used)` : x.state === 'within' ? 'Within the limit' : 'Not checked'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {exposure.length > 12 && <p className="text-muted">Showing the 12 needing attention first, of {exposure.length} clients.</p>}
        </div>
      ) : (
        <p className="text-muted">No client owes anything, has a draft invoice or delivered work not yet billed, and no credit limit is on record.</p>
      )}
    </section>
  );
  const orderRefsByShipment = useMemo(() => {
    const result = new Map<string, string[]>();
    for (const load of k.loads.values()) if (load.shipmentId) result.set(load.shipmentId, load.orderIds.map(id => k.orders.get(id)?.ref).filter((v): v is string => !!v));
    for (const order of k.orders.values()) if (order.shipmentId) result.set(order.shipmentId, [...(result.get(order.shipmentId) ?? []), order.ref]);
    return result;
  }, [k.loads, k.orders]);
  const queueView = <section className="border-b border-line px-5 py-3" aria-label="Delivered, not yet billed">
    <h2 className="text-section font-semibold">Delivered, not yet billed ({queue.length})</h2>
    {k.workspace === 'sandbox' && <p className="text-muted">Simulated shipments</p>}
    <table className="phone-cards w-full border-collapse text-[12.5px]"><thead><tr><th className={head}>Shipment</th><th className={head}>Client order</th><th className={head}>Days since delivery</th><th className={head}>Amount (INR)</th><th className={head}>What needs attention</th><th className={head}>Next step</th></tr></thead><tbody>
      {firstRows(queue, 50, allQueue).map(({ row, gap, days }) => {
        const s = row.s;
        const orderRefs = [...new Set([...(orderRefsByShipment.get(s.id) ?? []), ...(s.plan.refs.PO ? [s.plan.refs.PO] : [])])];
        const proof = gap.screen === 'Shipment detail', price = gap.reason === 'The shipment has no complete client price.';
        return <tr key={s.id}><td data-label="Shipment" className={cell}>{s.plan.ref}</td><td data-label="Client order" className={cell}>{orderRefs.join(', ') || '—'}</td><td data-label="Days since delivery" className={cell}>{days} {days === 1 ? 'day' : 'days'}</td><td data-label="Amount (INR)" className={cell}>{row.revenueInr == null ? '—' : inr(row.revenueInr)}</td><td data-label="What needs attention" className={cell}>{gap.reason}</td><td data-label="Next step" className={cell}><Btn onClick={() => { if (proof) ui.select(s.id); else if (price) document.getElementById('client-rates')?.scrollIntoView(); else { setPeriod('all'); setClientId(canonicalRef('client', s.plan.clientId)); document.getElementById('client-billing-by-client')?.scrollIntoView(); } }}>{proof ? 'Open shipment' : price ? 'Open client rates' : 'Open client billing'}</Btn></td></tr>;
      })}
    </tbody></table>
    {queue.length > 50 && <button className="py-2 text-[12.5px] text-ai hover:underline" onClick={() => setAllQueue((v) => !v)}>{allQueue ? 'Show fewer' : `Show all ${queue.length}`}</button>}
    {!queue.length && <p className="text-muted">No delivered shipments are waiting for an invoice.</p>}
  </section>;
  const [from, to] = period === 'this' ? [monthStart(coarseNow), coarseNow + 300_000] : period === 'last' ? [monthStart(coarseNow, 1), monthStart(coarseNow)] : [0, coarseNow + 300_000];
  const inPeriod = useMemo(() => rows.filter((r) => r.s.actualDelivery! >= from && r.s.actualDelivery! < to), [rows, from, to]);
  const byClient = useMemo(() => {
    const m = new Map<string, { rows: BillRow[]; ready: BillRow[]; waitingProof: BillRow[]; unpriced: number; billed: number; revenue: number; cost: number; margin: number; marginRev: number }>();
    for (const r of inPeriod) {
      const client = canonicalRef('client', r.s.plan.clientId); // a merged client's shipments are billed to the one that stayed
      let a = m.get(client);
      if (!a) m.set(client, (a = { rows: [], ready: [], waitingProof: [], unpriced: 0, billed: 0, revenue: 0, cost: 0, margin: 0, marginRev: 0 }));
      a.rows.push(r);
      if (k.workspace === 'sandbox' && !r.invoiceId && !r.s.podUploaded) a.waitingProof.push(r);
      if (r.revenueInr == null) a.unpriced++;
      else {
        a.revenue += r.revenueInr;
        if (r.invoiceId) a.billed++;
        else if (k.workspace !== 'sandbox' || r.s.podUploaded) a.ready.push(r);
        if (r.marginInr != null) {
          a.margin += r.marginInr;
          a.marginRev += r.revenueInr;
          a.cost += r.costInr!;
        }
      }
    }
    return [...m.entries()].sort((a, b) => b[1].revenue - a[1].revenue);
  }, [inPeriod, k.workspace]);
  const tot = byClient.reduce((a, [, c]) => ({ revenue: a.revenue + c.revenue, margin: a.margin + c.margin, marginRev: a.marginRev + c.marginRev, ready: a.ready + c.ready.length, waitingProof: a.waitingProof + c.waitingProof.length, unpriced: a.unpriced + c.unpriced }), { revenue: 0, margin: 0, marginRev: 0, ready: 0, waitingProof: 0, unpriced: 0 });
  const drafts = k.clientInvoices.filter((i) => i.status === 'draft').length;
  const sel = clientId ? byClient.find(([id]) => id === clientId)?.[1] : null;
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setMsg('');
    try {
      await fn();
    } finally {
      setBusy('');
    }
  };

  if (!k.clientRates.length && !k.clientInvoices.length)
    return (
      <div data-testid="client-billing" className="h-full overflow-y-auto">
        <PageHead title="Client billing has no rates yet" />
        <div className="max-w-[80ch] px-5 py-4">
          <p className="text-body text-muted">
            Add what each client is charged: carrier cost plus a percentage, or agreed amounts per kg, TEU, km or shipment. Revenue and margin are then worked out for every delivered shipment, and client invoices can be drafted for a person to approve.
          </p>
          {k.canSimulate && (
            <Btn busy={!!(busy === 'sample')} kind="solid" className="mt-3" disabled={!k.canWrite || !!busy} onClick={() => run('sample', async () => void (await Promise.all(sampleClientRates(CLIENTS.map((c) => c.id), Date.now()).map((r) => k.saveClientRate(r)))))} title="A different commercial arrangement for each sample shipper">
              {busy === 'sample' ? 'Adding…' : 'Use sample client rates'}
            </Btn>
          )}
        </div>
        {queueView}
        {exposureView}
        <div id="client-rates"><Rates /></div>
      </div>
    );

  return (
    <div data-testid="client-billing" className="h-full overflow-y-auto">
      <PageHead title={drafts ? `${drafts} client invoice${drafts === 1 ? '' : 's'} to approve` : tot.ready ? `${tot.ready} shipment${tot.ready === 1 ? '' : 's'} ready to invoice` : 'Client billing is up to date'} sub="What each client is charged, what it cost, and the invoices a person approves. Internal: margin is never shown to a client." />
      <div className="stat-row border-b border-line bg-panel">
        <Stat label="Revenue, delivered" value={inr(tot.revenue)} sub="before GST, at client rates" />
        <Stat label="Gross margin" value={inr(tot.margin)} sub={`${pct(tot.margin, tot.marginRev)} of revenue, where cost is known`} />
        <Stat label="Ready to invoice" value={String(tot.ready)} sub="delivered, priced, not yet billed" />
        {k.workspace === 'sandbox' && <Stat label="Waiting for proof" value={String(tot.waitingProof)} sub="delivered and not billed; proof has not been received" tone={tot.waitingProof ? 'amber' : undefined} />}
        <Stat label="Not priced" value={String(tot.unpriced)} sub="a leg has no client rate or no cost" tone={tot.unpriced ? 'amber' : undefined} />
        <Stat label="Invoices awaiting approval" value={String(drafts)} sub="a person approves each one" />
      </div>
      {k.workspace === 'sandbox' && <p className="border-b border-line bg-amberbg px-5 py-1.5 text-[12px] text-amber">Sandbox: shipments, carrier costs and client rates here are simulated.</p>}

      {queueView}
      {exposureView}
      <section id="client-billing-by-client" className="border-b border-line">
        <div className="flex flex-wrap items-center gap-3 px-5 pb-1.5 pt-3">
          <h2 className="text-section font-semibold">By client</h2>
          <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line text-[12px]" role="group" aria-label="Period">
            {(
              [
                ['all', 'All delivered'],
                ['this', 'This month'],
                ['last', 'Last month'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} onClick={() => setPeriod(v)} className={cx('h-[26px] px-2', period === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
                {l}
              </button>
            ))}
          </div>
          {msg && <span className="text-[12px] text-muted">{msg}</span>}
        </div>
        <div className="max-lg:overflow-x-auto">
        <table className="phone-cards phone-cards-inset w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className={head}>Client</th>
              <th className={cx(head, 'text-right')}>Delivered</th>
              <th className={cx(head, 'text-right')}>Revenue</th>
              <th className={cx(head, 'text-right')}>Carrier cost</th>
              <th className={cx(head, 'text-right')}>Gross margin</th>
              <th className={cx(head, 'text-right')}>Margin rate</th>
              <th className={cx(head, 'text-right')}>Billed</th>
              <th className={cx(head, 'text-right')}>Not priced</th>
              {k.workspace === 'sandbox' && <th className={cx(head, 'text-right')}>Waiting for proof</th>}
              <th className={head} />
            </tr>
          </thead>
          <tbody>
            {byClient.map(([id, c]) => (
              <tr key={id} className={cx('hover:bg-raise', clientId === id && 'bg-aibg')}>
                <td data-label="Client" className={cell}>
                  <button className="font-medium hover:underline" onClick={() => setClientId(clientId === id ? '' : id)}>
                    {CLIENT[id]?.name ?? id}
                  </button>
                </td>
                <td data-label="Delivered" className={cx(cell, 'tnum text-right')}>{c.rows.length}</td>
                <td data-label="Revenue" className={cx(cell, 'tnum text-right')}>{inr(c.revenue)}</td>
                <td data-label="Carrier cost" className={cx(cell, 'tnum text-right')}>{c.marginRev ? inr(c.cost) : '—'}</td>
                <td data-label="Gross margin" className={cx(cell, 'tnum text-right font-medium')}>{c.marginRev ? inr(c.margin) : '—'}</td>
                <td data-label="Margin rate" className={cx(cell, 'tnum text-right')}>{pct(c.margin, c.marginRev)}</td>
                <td data-label="Billed" className={cx(cell, 'tnum text-right')}>
                  {c.billed} of {c.rows.length - c.unpriced}
                </td>
                <td data-label="Not priced" className={cx(cell, 'tnum text-right', c.unpriced > 0 && 'text-amber')}>{c.unpriced || ''}</td>
                {k.workspace === 'sandbox' && <td data-label="Waiting for proof" className={cx(cell, 'tnum text-right')}>{c.waitingProof.length || ''}</td>}
                <td data-label="Next step" className={cx(cell, 'whitespace-nowrap text-right')}>
                  <Btn
                    kind="line"
                    disabled={!k.canWrite || !(c.ready.length + (includeWithoutProof ? c.waitingProof.filter(r => r.revenueInr != null).length : 0)) || !!busy}
                    title={c.ready.length || (includeWithoutProof && c.waitingProof.some(r => r.revenueInr != null)) ? 'Draft the selected delivered shipments' : 'Nothing ready to invoice in this period'}
                    onClick={() =>
                      run(`inv:${id}`, async () => {
                        const g = Number(gst);
                        const made = await k.draftClientInvoice(id, from, to, Number.isFinite(g) && g >= 0 ? g : 0, k.workspace === 'sandbox' ? { requireProof: true, includeWithoutProof } : undefined);
                        if (made) setOpen(made);
                        else setMsg('Nothing to invoice for that client in this period.');
                      })
                    }
                  >
                    Draft invoice ({c.ready.length + (includeWithoutProof ? c.waitingProof.filter(r => r.revenueInr != null).length : 0)})
                  </Btn>
                </td>
              </tr>
            ))}
            {!byClient.length && (
              <tr>
                <td className={cx(cell, 'text-muted')} colSpan={k.workspace === 'sandbox' ? 10 : 9}>
                  Nothing delivered in this period.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
        {k.workspace === 'sandbox' && tot.waitingProof > 0 && <details className="px-5 py-2 text-small"><summary>Waiting for proof ({tot.waitingProof})</summary><ul className="list-disc pl-5 text-muted">{firstRows(byClient.flatMap(([id, c]) => c.waitingProof.map(r => ({ id, r }))), 50, false).map(({ id, r }) => <li key={r.s.id}>{r.s.plan.ref} · {CLIENT[id]?.short ?? id} · delivered {day(r.s.actualDelivery!)}</li>)}{tot.waitingProof > 50 && <li>and {tot.waitingProof - 50} more</li>}</ul></details>}
        <div className="flex flex-wrap items-center gap-2 px-5 py-2 text-[12px] text-muted">
          {k.workspace === 'sandbox' && <label className="flex items-center gap-1.5"><input type="checkbox" checked={includeWithoutProof} onChange={(e) => setIncludeWithoutProof(e.target.checked)} /> Include delivered shipments without proof of delivery</label>}
          <label className="flex items-center gap-1.5">
            GST on new invoices
            <input className={cx(field, 'tnum w-14')} value={gst} onChange={(e) => setGst(e.target.value)} inputMode="decimal" aria-label="GST percentage for new invoices" />%
          </label>
          <span>{partyState(k.gst) ? 'Used only for a client with no GSTIN or state: other invoices are split by SAC code and place of supply, at the rates under GST settings.' : 'GST is passed through and shown on its own line. Set the team’s GSTIN under GST settings to split it into CGST, SGST and IGST by SAC code.'}</span>
        </div>
      </section>

      {sel && (
        <section className="border-b border-line">
          <div className="flex items-baseline justify-between px-5 pb-1.5 pt-3">
            <h2 className="text-section font-semibold">
              {CLIENT[clientId]?.name}: delivered shipments <span className="font-normal text-muted">· least profitable first</span>
            </h2>
            <Btn onClick={() => setClientId('')}>Close</Btn>
          </div>
          <div className="max-h-[360px] overflow-auto">
            <table className="phone-cards phone-cards-inset w-full border-collapse text-[12.5px]">
              <thead className="sticky top-0 bg-panel">
                <tr>
                  <th className={head}>Shipment</th>
                  <th className={head}>Delivered</th>
                  <th className={cx(head, 'text-right')}>Revenue</th>
                  <th className={cx(head, 'text-right')}>Carrier cost</th>
                  <th className={cx(head, 'text-right')}>Margin</th>
                  <th className={head}>How the charge is made up</th>
                  <th className={head}>Invoice</th>
                </tr>
              </thead>
              <tbody>
                {[...sel.rows]
                  .sort((a, b) => (a.marginInr ?? Infinity) - (b.marginInr ?? Infinity))
                  .map((r) => (
                    <tr key={r.s.id} className="hover:bg-raise">
                      <td data-label="Shipment" className={cx(cell, 'mono')}>
                        <button className="hover:underline" onClick={() => ui.select(r.s.id)}>
                          {r.s.plan.ref}
                        </button>
                      </td>
                      <td data-label="Delivered" className={cx(cell, 'tnum whitespace-nowrap')}>{day(r.s.actualDelivery!)}</td>
                      <td data-label="Revenue" className={cx(cell, 'tnum text-right')}>{r.revenueInr == null ? '—' : inr(r.revenueInr)}</td>
                      <td data-label="Carrier cost" className={cx(cell, 'tnum text-right')}>{r.costInr == null ? '—' : inr(r.costInr)}</td>
                      <td data-label="Margin" className={cx(cell, 'tnum text-right font-medium', r.marginInr != null && r.marginInr < 0 && 'text-red')}>{r.marginInr == null ? '—' : inr(r.marginInr)}</td>
                      <td data-label="How the charge is made up" className={cx(cell, 'text-muted')}>{r.revenue ? (r.revenue.complete ? r.revenue.lines.map((l) => l.how).join('; ') : <span className="text-amber">Not priced: {r.revenue.missing.join('; ')}</span>) : <span className="text-amber">No client rates</span>}</td>
                      <td data-label="Invoice" className={cx(cell, 'mono whitespace-nowrap')}>{r.invoiceId ? (k.clientInvoices.find((i) => i.id === r.invoiceId)?.number ?? '') : ''}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Invoices open={open} setOpen={setOpen} />
      <GstSettingsPanel key={k.workspace} />
      <Suspense fallback={null}>
        <TaxMarkets key={`tm-${k.workspace}`} />
      </Suspense>
      <div id="client-rates"><Rates /></div>
    </div>
  );
}

function Invoices({ open, setOpen }: { open: string | null; setOpen: (id: string | null) => void }) {
  const k = useKernel();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const [queue, setQueue] = useState<ClientInvoiceQueue>('all');
  if (!k.clientInvoices.length) return null;
  const queueOptions: readonly QueueOption<ClientInvoiceQueue>[] = (
    [
      ['draft', 'Needs approval', 'Queue: client invoices needing approval'],
      ['approved', 'Approved', 'Queue: approved client invoices'],
      ['void', 'Void', 'Queue: void client invoices'],
      ['all', 'All', 'Queue: every client invoice'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterClientInvoices(k.clientInvoices, v).length]);
  const shown = queueShown(k.clientInvoices, filterClientInvoices(k.clientInvoices, queue), queueOptions.map((o) => o[3]));
  const inv = open ? k.clientInvoices.find((i) => i.id === open) : null;
  const tone = (s: ClientInvoiceState['status']) => (s === 'approved' ? 'text-ok' : s === 'void' ? 'text-muted line-through' : 'text-amber');
  const text = (i: ClientInvoiceState) =>
    [
      `${i.number}\t${CLIENT[i.clientId]?.name ?? i.clientId}`,
      `Period\t${day(i.from || i.lines[0].deliveredAt)} to ${day(i.to - 1)}`,
      '',
      'Shipment\tClient order\tDelivered\tAmount (INR)',
      ...i.lines.map((l) => `${l.ref}\t${l.orderRef ?? ''}\t${day(l.deliveredAt)}\t${l.amountInr.toFixed(2)}`),
      '',
      `Subtotal\t\t${i.subtotalInr.toFixed(2)}`,
      ...docRows(i).map(([l, v]) => `${l}\t\t${v.toFixed(2)}`),
      `Total\t\t${i.totalInr.toFixed(2)}`,
      ...(i.tax ? ['', marketNote(i.tax)] : gstSplit(i).kind === 'flat' ? [] : ['', gstSplit(i).note]),
    ].join('\n');
  const act = async (id: string, d: 'approved' | 'void') => {
    setBusy(true);
    try {
      await k.decideClientInvoice(id, d);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="border-b border-line">
      <h2 className="px-5 pb-1.5 pt-3 text-section font-semibold">Client invoices</h2>
      <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={k.clientInvoices.length} shown={shown.length} groupLabel="Filter client invoices by queue" className="px-5 pb-2" />
      <div className="max-lg:overflow-x-auto">
      <table className="phone-cards phone-cards-inset w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th className={head}>Invoice</th>
            <th className={head}>Client</th>
            <th className={cx(head, 'text-right')}>Shipments</th>
            <th className={cx(head, 'text-right')}>Subtotal</th>
            <th className={cx(head, 'text-right')}>{k.clientInvoices.some((i) => i.tax) ? 'Tax' : 'GST'}</th>
            <th className={cx(head, 'text-right')}>Total</th>
            <th className={head}>Status</th>
            <th className={head} />
          </tr>
        </thead>
        <tbody>
          {shown.map((i) => (
            <tr key={i.id} className={cx('hover:bg-raise', open === i.id && 'bg-aibg')}>
              <td data-label="Invoice" className={cx(cell, 'mono')}>
                <button className="hover:underline" onClick={() => setOpen(open === i.id ? null : i.id)}>
                  {i.number}
                </button>
              </td>
              <td data-label="Client" className={cell}>{CLIENT[i.clientId]?.short ?? i.clientId}</td>
              <td data-label="Shipments" className={cx(cell, 'tnum text-right')}>{i.lines.length}</td>
              <td data-label="Subtotal" className={cx(cell, 'tnum text-right')}>{inr(i.subtotalInr)}</td>
              <td data-label="Tax" className={cx(cell, 'tnum text-right')}>
                {inr(i.gstInr)} <span className="text-faint">· {docHeads(i, i.gstPct)}</span>
              </td>
              <td data-label="Total" className={cx(cell, 'tnum text-right font-medium')}>{inr(i.totalInr)}</td>
              <td data-label="Status" className={cx(cell, tone(i.status))}>
                {i.status === 'draft' ? 'Draft: needs approval' : i.status === 'approved' ? `Approved by ${k.nameOf(i.decidedBy ?? '')}` : 'Void'}
              </td>
              <td data-label="Decision" className={cx(cell, 'whitespace-nowrap text-right')}>
                {i.status === 'draft' && (
                  <>
                    <Btn kind="solid" disabled={!k.can('CLIENT_INVOICE_DECIDED') || busy || !!i.tax?.missingRate} onClick={() => act(i.id, 'approved')} title={i.tax?.missingRate ? 'A tax rate is missing: set it under Tax by country, then draft again' : k.can('CLIENT_INVOICE_DECIDED') ? undefined : 'Approving an invoice needs admin access'}>
                      Approve
                    </Btn>{' '}
                  </>
                )}
                {i.status !== 'void' && (
                  <Btn disabled={!k.can('CLIENT_INVOICE_DECIDED') || busy} onClick={() => act(i.id, 'void')} title="Voiding frees its shipments to be invoiced again">
                    Void
                  </Btn>
                )}
              </td>
            </tr>
          ))}
          {!shown.length && (
            <tr>
              <td className={cx(cell, 'text-muted')} colSpan={8}>
                Nothing in this queue.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
      {inv && (
        <div className="border-t border-line bg-raise px-5 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="mono text-[13px] font-semibold">{inv.number}</span>
            <span className="text-[12.5px] text-muted">
              {CLIENT[inv.clientId]?.name} · drafted by {k.nameOf(inv.draftedBy)} on {day(inv.draftedAt)}
            </span>
            <span className="ml-auto flex items-center gap-2">
              {copied === inv.id && <span className="text-[12px] text-muted">Copied. Paste into a spreadsheet.</span>}
              <Btn
                kind="line"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(text(inv))
                    .then(() => setCopied(inv.id))
                    .catch(() => setCopied(''))
                }
              >
                Copy invoice lines
              </Btn>
              <ExportXlsx spec={() => invoiceSheet(inv, k.workspace === 'sandbox')} />
            </span>
          </div>
          <table className="mt-2 w-full max-w-[1100px] border-collapse text-[12.5px]">
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.shipmentId}>
                  <td className={cx(cell, 'mono w-[130px]')}>{l.ref}{l.orderRef && <div className="text-muted">Order: {l.orderRef}</div>}</td>
                  <td className={cx(cell, 'tnum w-[90px] whitespace-nowrap')}>{day(l.deliveredAt)}</td>
                  <td className={cx(cell, 'mono w-[60px] text-muted')} title={l.sac ? SAC_LABEL[l.sac] : undefined}>
                    {l.sac ?? ''}
                  </td>
                  <td className={cx(cell, 'text-muted')}>{l.how}</td>
                  <td className={cx(cell, 'tnum w-[120px] text-right')}>{inr(l.amountInr)}</td>
                </tr>
              ))}
              <tr>
                <td className="px-3 py-1 text-right" colSpan={4}>
                  Subtotal
                </td>
                <td className="tnum px-3 py-1 text-right">{inr(inv.subtotalInr)}</td>
              </tr>
              {inv.tax ? (
                docRows(inv).map(([l, v]) => (
                  <tr key={l}>
                    <td className="px-3 py-1 text-right" colSpan={4}>
                      {l}
                    </td>
                    <td className="tnum px-3 py-1 text-right">{inr2(v)}</td>
                  </tr>
                ))
              ) : gstSplit(inv).kind === 'flat' ? (
                <tr>
                  <td className="px-3 py-1 text-right" colSpan={4}>
                    GST at {inv.gstPct}%, passed through
                  </td>
                  <td className="tnum px-3 py-1 text-right">{inr(inv.gstInr)}</td>
                </tr>
              ) : (
                taxLines(gstSplit(inv)).map(([l, v]) => (
                  <tr key={l}>
                    <td className="px-3 py-1 text-right" colSpan={4}>
                      {l}
                    </td>
                    <td className="tnum px-3 py-1 text-right">{inr2(v)}</td>
                  </tr>
                ))
              )}
              <tr className="font-semibold">
                <td className="px-3 py-1 text-right" colSpan={4}>
                  Total
                </td>
                <td className="tnum px-3 py-1 text-right">{inr(inv.totalInr)}</td>
              </tr>
            </tbody>
          </table>
          {inv.tax ? <MarketNote t={inv.tax} /> : <GstNote g={gstSplit(inv)} />}
          <p className="mt-1 text-[12px] text-muted">Nothing is sent from here. Approval records that a person has checked it; the lines can then be copied into your invoicing system.</p>
          <CreditNotes inv={inv} />
        </div>
      )}
    </section>
  );
}

const inr2 = (v: number) => `₹${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** A short label for how the tax is made up: "IGST", "CGST + SGST", or the flat rate of an older invoice. */
function heads(g: GstSplit, flatPct: number) {
  if (g.kind === 'flat') return flatPct ? `${flatPct}%` : 'GST';
  const h = g.kind === 'intra' ? `CGST + ${g.stateHead}` : 'IGST';
  return g.reverseCharge ? (g.taxInr ? `${h}, part reverse charge` : 'reverse charge') : h;
}
/** The tax rows of a split invoice, one per SAC code and head: CGST and SGST within a state, IGST across. */
function taxLines(g: GstSplit): [string, number][] {
  if (g.kind === 'flat') return [[`GST at ${g.lines[0]?.ratePct ?? 0}%`, g.taxInr]];
  const out: [string, number][] = [];
  for (const l of g.lines) {
    const sac = `SAC ${l.sac}`;
    if (l.reverseCharge) out.push([`${sac} on ${inr2(l.taxableInr)}: reverse charge, ${l.ratePct}% payable by the recipient (${inr2(l.rcmInr)}), not collected`, 0]);
    else if (g.kind === 'intra') out.push([`${sac} on ${inr2(l.taxableInr)}: CGST at ${l.ratePct / 2}%`, l.cgstInr], [`${sac} on ${inr2(l.taxableInr)}: ${g.stateHead} at ${l.ratePct / 2}%`, l.sgstInr]);
    else out.push([`${sac} on ${inr2(l.taxableInr)}: IGST at ${l.ratePct}%`, l.igstInr]);
  }
  return out;
}
/** Tax rows and labels for any client document: VAT or sales tax from an entity outside India (#559), else GST. */
function docRows(d: { tax?: InvoiceTax; gst?: ClientInvoiceState['gst']; gstInr: number; gstPct?: number; subtotalInr?: number; amountInr?: number }): [string, number][] {
  return d.tax ? marketTaxRows(d.tax, inr2) : taxLines(gstSplit(d));
}
function docHeads(d: { tax?: InvoiceTax; gst?: ClientInvoiceState['gst']; gstInr: number; gstPct?: number; subtotalInr?: number; amountInr?: number }, flatPct: number): string {
  return d.tax ? marketHeads(d.tax) : heads(gstSplit(d), flatPct);
}
function MarketNote({ t }: { t: InvoiceTax }) {
  return (
    <p className={cx('mt-1 text-[12px]', t.missingRate ? 'text-amber' : 'text-muted')} data-testid="tax-note">
      {marketNote(t)}
    </p>
  );
}
function GstNote({ g }: { g: GstSplit }) {
  if (g.kind === 'flat') return <p className="mt-1 text-[12px] text-muted">{g.note}</p>;
  return (
    <p className="mt-1 text-[12px] text-muted" data-testid="gst-note">
      {g.note} Supplier GSTIN <span className="mono">{g.supplierGstin ?? 'not set'}</span>; recipient GSTIN <span className="mono">{g.recipientGstin ?? 'not given'}</span>.
    </p>
  );
}

/** The team's GSTIN, state and rates per SAC code (#384). Admins change them; a new rate applies to invoices drafted after. */
function GstSettingsPanel() {
  const k = useKernel();
  const g = k.gst;
  const [f, setF] = useState({ gstin: g.gstin ?? '', state: g.state ?? '', rcm: String(g.rcmPct), rates: Object.fromEntries(Object.entries(g.sacRates).map(([a, b]) => [a, String(b)])) as Record<string, string> });
  const [saved, setSaved] = useState('');
  const err = gstPartyErrors({ gstin: f.gstin, state: f.state || undefined });
  const nums = [f.rcm, ...Object.values(f.rates)].map(Number);
  const numsOk = nums.every((v) => Number.isFinite(v) && v >= 0 && v <= 40);
  const admin = k.can('GST_SETTINGS_SET');
  return (
    <section className="border-b border-line" aria-label="GST settings">
      <h2 className="px-5 pb-1 pt-3 text-section font-semibold">GST settings</h2>
      <Intro className="max-w-[110ch] px-5 text-[12px] text-muted" more={<>A change applies to invoices drafted after it; drafted invoices keep their split. Each client’s GSTIN, state and reverse charge are set in Master data. {g.setBy && ` Last set by ${k.nameOf(g.setBy)} on ${day(g.setAt!)}.`}</>}>
        The team’s GSTIN and state decide the split: a client in the same state is charged CGST and SGST, a client in another state IGST, at the rate set for each SAC code. Starting rates are {Object.entries(DEFAULT_GST.sacRates).map(([a, b]) => `${a} at ${b}%`).join(', ')} and {DEFAULT_GST.rcmPct}% under reverse charge. They are defaults, not tax advice: set the rates your tax adviser confirms.
      </Intro>
      <form
        className="flex flex-wrap items-end gap-2 px-5 pb-3 pt-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (err.length || !numsOk) return;
          await k.saveGstSettings({ gstin: f.gstin.trim() || undefined, state: f.state || undefined, rcmPct: Number(f.rcm), sacRates: Object.fromEntries(Object.entries(f.rates).map(([a, b]) => [a, Number(b)])) });
          setSaved('Saved. New invoices use these settings.');
        }}
      >
        <label className="text-[12px] text-muted">
          Team GSTIN
          <input className={cx(field, 'mono mt-0.5 block w-44')} value={f.gstin} onChange={(e) => (setF({ ...f, gstin: e.target.value.toUpperCase() }), setSaved(''))} placeholder="15 characters" aria-label="Team GSTIN" />
        </label>
        <label className="text-[12px] text-muted">
          State
          <select className={cx(field, 'mt-0.5 block max-w-[200px]')} value={f.state} onChange={(e) => (setF({ ...f, state: e.target.value }), setSaved(''))} aria-label="Team state">
            <option value="">{f.gstin.length >= 2 && GST_STATES[f.gstin.slice(0, 2)] ? `From the GSTIN: ${stateName(f.gstin.slice(0, 2))}` : 'Not set'}</option>
            {Object.entries(GST_STATES).map(([c, n]) => (
              <option key={c} value={c}>
                {c} {n}
              </option>
            ))}
          </select>
        </label>
        {Object.keys(f.rates).map((sac) => (
          <label key={sac} className="text-[12px] text-muted" title={SAC_LABEL[sac]}>
            SAC {sac}
            <span className="mt-0.5 flex items-center gap-1">
              <input className={cx(field, 'tnum w-14')} value={f.rates[sac]} onChange={(e) => (setF({ ...f, rates: { ...f.rates, [sac]: e.target.value } }), setSaved(''))} inputMode="decimal" aria-label={`GST rate for SAC ${sac}`} />%
            </span>
          </label>
        ))}
        <label className="text-[12px] text-muted">
          Reverse charge
          <span className="mt-0.5 flex items-center gap-1">
            <input className={cx(field, 'tnum w-14')} value={f.rcm} onChange={(e) => (setF({ ...f, rcm: e.target.value }), setSaved(''))} inputMode="decimal" aria-label="Reverse charge rate" />%
          </span>
        </label>
        <Btn kind="solid" type="submit" disabled={!admin || !!err.length || !numsOk} title={admin ? undefined : 'Changing GST settings needs admin access'}>
          Save GST settings
        </Btn>
        {(err.length > 0 || !numsOk) && <span className="w-full text-[12px] text-red">{[...err, ...(numsOk ? [] : ['Rates are percentages from 0 to 40.'])].join(' ')}</span>}
        {saved && <span className="w-full text-[12px] text-ok">{saved}</span>}
      </form>
    </section>
  );
}

function Rates() {
  const k = useKernel();
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const [f, setF] = useState({ clientId: CLIENTS[0]?.id ?? '', mode: 'any' as Mode | 'any', lane: '', basis: 'markup' as RateBasis, value: '', ccy: 'INR' as Ccy, from: today() });
  const lanes = useMemo(() => {
    const now = Date.now();
    const all = k.archived.size ? [...k.archived.values(), ...k.shipments.values()] : [...k.shipments.values()];
    return laneVolumes(all.filter((s) => s.plan.clientId === f.clientId), now - 180 * 864e5, now + 60 * 864e5).filter((l) => f.mode === 'any' || l.mode === f.mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k.archived, k.shipments, f.clientId, f.mode]);
  const laneOf = lanes.find((l) => l.key === f.lane);
  const v = Number(f.value);
  const fromT = new Date(`${f.from}T00:00:00`).getTime();
  const ok = !!f.clientId && f.value !== '' && Number.isFinite(v) && v >= 0 && Number.isFinite(fromT);
  return (
    <section>
      <h2 className="px-5 pb-1.5 pt-3 text-section font-semibold">Client rates</h2>
      <form
        className="flex flex-wrap items-end gap-2 border-b border-line px-5 pb-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return;
          const t = Date.now();
          await k.saveClientRate({ id: `CR-${f.clientId}-${t.toString(36)}`, clientId: f.clientId, mode: laneOf ? laneOf.mode : f.mode, ...(laneOf ? { from: laneOf.from, to: laneOf.to } : {}), basis: f.basis, value: v, ccy: f.basis === 'markup' ? 'INR' : f.ccy, validFrom: fromT });
          setF({ ...f, value: '' });
        }}
      >
        <label className="text-[12px] text-muted">
          Client
          <select className={cx(field, 'mt-0.5 block')} value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}>
            {CLIENTS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.short}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[12px] text-muted">
          Applies to
          <select className={cx(field, 'mt-0.5 block')} value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value as Mode | 'any' })}>
            <option value="any">Every mode</option>
            {(['ocean', 'air', 'road', 'warehouse'] as Mode[]).map((m) => (
              <option key={m} value={m}>
                {MODE_LABEL[m]} legs
              </option>
            ))}
          </select>
        </label>
        <label className="text-[12px] text-muted">
          Lane
          <select className={cx(field, 'mt-0.5 block max-w-[260px]')} aria-label="Lane for the rate" value={f.lane} onChange={(e) => setF({ ...f, lane: e.target.value })}>
            <option value="">Every lane</option>
            {lanes.map((l) => (
              <option key={l.key} value={l.key}>
                {LOC[l.from]?.name ?? l.from} → {LOC[l.to]?.name ?? l.to} ({MODE_LABEL[l.mode].toLowerCase()})
              </option>
            ))}
          </select>
        </label>
        <label className="text-[12px] text-muted">
          Charged as
          <select className={cx(field, 'mt-0.5 block')} value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value as RateBasis })}>
            {(Object.keys(BASIS_LABEL) as RateBasis[]).map((b) => (
              <option key={b} value={b}>
                {BASIS_LABEL[b]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-[12px] text-muted">
          {f.basis === 'markup' ? 'Percentage' : 'Amount'}
          <input className={cx(field, 'tnum mt-0.5 block w-24')} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} inputMode="decimal" placeholder={f.basis === 'markup' ? '12' : '0'} />
        </label>
        {f.basis !== 'markup' && (
          <label className="text-[12px] text-muted">
            Currency
            <select className={cx(field, 'mt-0.5 block')} value={f.ccy} onChange={(e) => setF({ ...f, ccy: e.target.value as Ccy })}>
              {(['INR', 'USD', 'EUR'] as Ccy[]).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        )}
        <label className="text-[12px] text-muted">
          Valid from
          <input type="date" className={cx(field, 'mt-0.5 block')} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </label>
        <Btn kind="solid" type="submit" disabled={!ok || !k.can('CLIENT_RATE_SET')}>
          Add rate
        </Btn>
        <span className="self-center text-[12px] text-muted">A rate applies to shipments delivered on or after its start date. A lane’s own rate is used before the mode’s, and the mode’s before a client’s general one.</span>
      </form>
      {k.clientRates.length > 0 && (
        <div className="max-lg:overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className={head}>Client</th>
              <th className={head}>Applies to</th>
              <th className={head}>Charged as</th>
              <th className={cx(head, 'text-right')}>Rate</th>
              <th className={head}>Valid from</th>
              <th className={head} />
            </tr>
          </thead>
          <tbody>
            {k.clientRates.map((r) => (
              <tr key={r.id}>
                <td className={cell}>{CLIENT[r.clientId]?.short ?? r.clientId}</td>
                <td className={cell}>{r.from ? `${LOC[r.from]?.name ?? r.from} → ${LOC[r.to!]?.name ?? r.to}` : r.mode === 'any' ? 'Every mode' : `${MODE_LABEL[r.mode]} legs`}</td>
                <td className={cell}>{BASIS_LABEL[r.basis]}</td>
                <td className={cx(cell, 'tnum text-right')}>{r.basis === 'markup' ? `${r.value}%` : `${r.ccy} ${r.value.toLocaleString('en-IN')}`}</td>
                <td className={cx(cell, 'tnum')}>{day(r.validFrom)}</td>
                <td className={cx(cell, 'text-right')}>
                  <Btn disabled={!k.can('CLIENT_RATE_SET')} onClick={() => k.saveClientRate(r, true)}>
                    Remove
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}

/** Credit notes against an approved invoice (#99): raised with an amount and a reason, final once a person approves. */
function CreditNotes({ inv }: { inv: ClientInvoiceState }) {
  const k = useKernel();
  const [amt, setAmt] = useState('');
  const [why, setWhy] = useState('');
  const [err, setErr] = useState<string[]>([]);
  const used = inv.credits.filter((c) => c.status !== 'void').reduce((a, c) => a + c.amountInr, 0);
  if (inv.status !== 'approved' && !inv.credits.length) return null;
  return (
    <div className="mt-3 border-t border-line pt-2" aria-label="Credit notes">
      <h3 className="text-[13px] font-semibold">Credit notes</h3>
      {inv.credits.length > 0 && (
        <div className="max-lg:overflow-x-auto">
        <table className="mt-1 w-full max-w-[1100px] border-collapse text-[12.5px]">
          <tbody>
            {inv.credits.map((c) => (
              <tr key={c.id}>
                <td className={cx(cell, 'mono w-[170px]')}>{c.number}</td>
                <td className={cell}>{c.reason}</td>
                <td className={cx(cell, 'tnum w-[200px] text-right')}>
                  {inr(c.amountInr)} <span className="text-faint">+ {docHeads(c, 0)} {inr(c.gstInr)}</span>
                </td>
                <td className={cx(cell, 'w-[220px]', c.status === 'approved' ? 'text-ok' : c.status === 'void' ? 'text-muted line-through' : 'text-amber')}>
                  {c.status === 'draft' ? 'Draft: needs approval' : c.status === 'approved' ? `Approved by ${k.nameOf(c.decidedBy ?? '')}` : 'Void'}
                </td>
                <td className={cx(cell, 'whitespace-nowrap text-right')}>
                  {c.status === 'draft' && (
                    <>
                      <Btn kind="solid" disabled={!k.can('CLIENT_CREDIT_DECIDED')} onClick={() => k.decideCreditNote(c.id, 'approved')}>
                        Approve
                      </Btn>{' '}
                    </>
                  )}
                  {c.status !== 'void' && (
                    <Btn disabled={!k.can('CLIENT_CREDIT_DECIDED')} onClick={() => k.decideCreditNote(c.id, 'void')}>
                      Void
                    </Btn>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {inv.status === 'approved' && (
        <form
          className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await k.raiseCreditNote(inv.id, Number(amt), why);
            setErr(r);
            if (!r.length) (setAmt(''), setWhy(''));
          }}
        >
          <input className={cx(field, 'tnum w-28')} aria-label="Credit amount before GST" inputMode="decimal" placeholder="Amount ₹" value={amt} onChange={(e) => setAmt(e.target.value)} />
          <input className={cx(field, 'min-w-[260px] flex-1')} aria-label="Reason for the credit" placeholder="Reason, e.g. SLA penalty for late deliveries" value={why} onChange={(e) => setWhy(e.target.value)} />
          <Btn kind="line" type="submit" disabled={!k.canWrite}>
            Raise a credit note
          </Btn>
          <span className="text-muted">{inr(Math.max(0, inv.subtotalInr - used))} can still be credited.</span>
          {err.length > 0 && <span className="w-full text-red">{err.join(' ')}</span>}
        </form>
      )}
    </div>
  );
}
