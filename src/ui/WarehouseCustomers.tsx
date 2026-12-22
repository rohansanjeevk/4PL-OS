// Network → Warehouse for customers (#516, first slice): a 3PL warehouse receiving against advance notices, putting
// pallets away, keeping stock per customer per location, and drafting storage bills. Sandbox only for now, with
// practice customers; each customer's own view shows only its own stock, notices and bill.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { asnDifferences, atDock, customerView, projectWms, sampleWms, stockOf, suggestLocation, wmsBill, WMS_NOTE, type WmsAsn } from '@/kernel/wms';
import { Btn, cx, Intro, PageHead } from './bits';
import { day } from './format';

const D = 864e5;
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const STATUS: Record<WmsAsn['status'], string> = { expected: 'expected', received: 'received, at the dock', stored: 'put away' };

export function WarehouseCustomers() {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [as, setAs] = useState<string>('');
  const st = useMemo(() => projectWms(k.events), [k.events]);
  const now = Date.now();
  const from = now - 30 * D;
  const customers = [...st.customers.values()];
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try {
      await f();
    } catch (x) {
      setMsg((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const loadSample = () =>
    run(async () => {
      const evs = sampleWms({ canSimulate: k.canSimulate, now: Date.now() });
      for (const [i, e] of evs.entries()) await k.record(e, 'wms', `sample:${i}:${e.type}`);
    });
  const receive = (a: WmsAsn) => run(() => k.record({ type: 'WMS_RECEIVED', asnId: a.asnId, at: Date.now(), lines: a.lines }, 'wms', `${a.asnId}:received`));
  const putAway = (asnId: string, customerId: string, sku: string) =>
    run(async () => {
      const location = suggestLocation(st, customerId);
      if (!location) throw new Error('No empty location is left at the site.');
      await k.record({ type: 'WMS_PUTAWAY', asnId, sku, location, at: Date.now() }, 'wms', `${asnId}:${sku}:${location}`);
    });
  if (k.workspace !== 'sandbox')
    return (
      <div className="scroll-y h-full text-body" aria-label="Warehouse for customers">
        <PageHead title="Warehouse for customers" sub="Receiving, putaway, stock per customer and storage billing for a 3PL warehouse." />
        <p className="px-5 py-4 text-muted">This is a practice slice for now: switch to the sandbox to try it with made-up customers.</p>
      </div>
    );
  const view = as ? customerView(k.events, as, from, now) : null;
  return (
    <div className="scroll-y h-full text-body" aria-label="Warehouse for customers">
      <PageHead
        title={customers.length ? `${customers.length} warehouse customers, ${st.pallets.size} pallets stored` : 'Warehouse for customers'}
        sub={
          <>
            <Intro more="A notice says what a customer is sending. What is counted in at the dock is recorded against it, with any shortage or extra shown, never fixed up. Each received pallet is put away to an empty location, next to that customer's own pallets where there is room; a location holds one pallet of one customer. Storage is charged per pallet for each day it is in a location at the end of the day, and handling per pallet received, at each customer's own rates.">
              Receive against advance notices, put pallets away, keep stock per customer and draft storage bills.
            </Intro>
            <div className="text-small text-amber">{WMS_NOTE}</div>
          </>
        }
      />
      <div className="px-5 pb-6 pt-2">
        {msg && (
          <p className="text-[12px] text-red" role="alert">
            {msg}
          </p>
        )}
        {!customers.length ? (
          <div className="mt-2">
            <p className="text-muted">No warehouse customers yet.</p>
            <Btn kind="solid" disabled={busy || !k.canWrite} onClick={loadSample}>
              {busy ? 'Loading…' : 'Load the practice warehouse'}
            </Btn>
          </div>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-2" aria-label="View as">
              <span className="text-muted">See it as</span>
              {[['', 'the warehouse'], ...customers.map((c) => [c.id, c.name])].map(([id, label]) => (
                <button key={id} className={cx('h-7 rounded-[4px] px-2.5 text-[12.5px]', as === id ? 'bg-ink text-bg' : 'hover:bg-hover')} onClick={() => setAs(id)}>
                  {label}
                </button>
              ))}
            </div>
            {view ? (
              <section className="mt-4" aria-label="Customer view" data-testid="wms-customer-view">
                <h2 className="text-section font-semibold">{view.customer.name}: what this customer sees</h2>
                <p className="text-[12px] text-muted">Only its own stock, notices and bill.</p>
                <table className="tnum mt-2 w-full max-w-[720px]" aria-label="Customer stock">
                  <thead className="text-left text-[11.5px] text-muted">
                    <tr className="border-b border-line">
                      <th className="py-1 font-normal">Item</th>
                      <th className="font-normal">Location</th>
                      <th className="text-right font-normal">Units</th>
                      <th className="font-normal">Since</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.stock.map((p) => (
                      <tr key={p.location} className="border-b border-line2">
                        <td className="py-1">{p.sku}</td>
                        <td>{p.location}</td>
                        <td className="text-right">{p.units.toLocaleString('en-IN')}</td>
                        <td>{day(p.since)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="mt-2 text-[12.5px]">
                  {view.notices.map((n) => (
                    <li key={n.ref}>
                      {n.ref}: {STATUS[n.status]}
                      {n.differences.map((d) => ` · ${d.sku} expected ${d.expected} pallets, received ${d.received}`).join('')}
                    </li>
                  ))}
                </ul>
                <Bill bill={view.bill} />
              </section>
            ) : (
              <>
                <h2 className="mt-4 text-section font-semibold">Notices and receiving</h2>
                <table className="tnum mt-1 w-full max-w-[1000px]" aria-label="Notices">
                  <thead className="text-left text-[11.5px] text-muted">
                    <tr className="border-b border-line">
                      <th className="py-1 font-normal">Notice</th>
                      <th className="font-normal">Customer</th>
                      <th className="font-normal">Expected</th>
                      <th className="font-normal">Lines</th>
                      <th className="font-normal">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...st.asns.values()].sort((a, b) => b.expectedAt - a.expectedAt).map((a) => (
                      <tr key={a.asnId} className="border-b border-line2 align-top" data-testid="wms-asn">
                        <td className="py-1.5">{a.ref}</td>
                        <td>{st.customers.get(a.customerId)?.name}</td>
                        <td>{day(a.expectedAt)}</td>
                        <td>{a.lines.map((l) => `${l.sku} ${l.pallets} pallets`).join(', ')}</td>
                        <td>
                          {STATUS[a.status]}
                          {asnDifferences(a).map((d) => (
                            <div key={d.sku} className="text-[12px] text-amber">
                              {d.sku}: expected {d.expected} pallets, received {d.received}
                            </div>
                          ))}
                          {a.status === 'expected' && (
                            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => receive(a)}>
                              Receive as notified
                            </Btn>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <h2 className="mt-5 text-section font-semibold">At the dock, to put away</h2>
                {atDock(st).length ? (
                  <ul className="mt-1 text-[12.5px]" aria-label="At the dock">
                    {atDock(st).map((d) => (
                      <li key={`${d.asnId}:${d.sku}`} className="flex items-center gap-2 py-0.5" data-testid="wms-dock">
                        {st.customers.get(d.customerId)?.name}: {d.pallets} {d.pallets === 1 ? 'pallet' : 'pallets'} of {d.sku}
                        <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => putAway(d.asnId, d.customerId, d.sku)}>
                          Put one away to {suggestLocation(st, d.customerId) ?? 'no free location'}
                        </Btn>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-muted">Nothing waiting at the dock.</p>
                )}
                <h2 className="mt-5 text-section font-semibold">Stock and storage bills, last 30 days</h2>
                {customers.map((c) => (
                  <div key={c.id} className="mt-2" data-testid="wms-customer">
                    <div className="font-medium">
                      {c.name}: {stockOf(st, c.id).length} pallets in {new Set(stockOf(st, c.id).map((p) => p.sku)).size} items
                    </div>
                    <Bill bill={wmsBill(k.events, c.id, from, now)} />
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Bill({ bill }: { bill: ReturnType<typeof wmsBill> }) {
  return (
    <table className="tnum mt-2 w-full max-w-[720px]" aria-label="Draft storage bill">
      <thead className="text-left text-[11.5px] text-muted">
        <tr className="border-b border-line">
          <th className="py-1 font-normal">Draft bill, {day(bill.from)} to {day(bill.to)}{bill.simulated ? ' (practice)' : ''}</th>
          <th className="text-right font-normal">Quantity</th>
          <th className="text-right font-normal">Rate</th>
          <th className="text-right font-normal">Amount</th>
        </tr>
      </thead>
      <tbody>
        {bill.lines.map((l) => (
          <tr key={l.what} className="border-b border-line2">
            <td className="py-1">{l.label}</td>
            <td className="text-right">
              {l.qty.toLocaleString('en-IN')} {l.unit}
            </td>
            <td className="text-right">{inr(l.rateInr)}</td>
            <td className="text-right">{inr(l.amountInr)}</td>
          </tr>
        ))}
        <tr>
          <td className="py-1 font-medium">Total, before GST</td>
          <td />
          <td />
          <td className="text-right font-medium" data-testid="wms-bill-total">
            {inr(bill.totalInr)}
          </td>
        </tr>
      </tbody>
    </table>
  );
}
