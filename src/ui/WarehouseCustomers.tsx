// Network → Warehouse for customers (#516): a 3PL warehouse receiving against advance notices, putting pallets
// away, keeping stock per customer per location, picking oldest first from order lines, dispatching against a
// shipment, booking receiving and dispatch dock slots (carriers by a practice link), showing the yard’s own
// trucks, and approving monthly storage bills into draft client invoice lines (SAC 996729, GST, never sent). In the
// sandbox it runs on practice customers. In the live workspace the customers are the team's own clients, and every
// figure and reference is entered or picked by a person (WarehouseForms.tsx) or scanned (WarehouseScan.tsx). Each
// customer's own view shows only its own stock, notices, pick lists, dock slots and bill.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { adjustmentFor, adjustmentNeedsSecondPerson, approveWmsBill, asnDifferences, atDock, bookWmsSlot, carrierLinkFor, carrierLinkUrl, customerView, liveSlotFor, nextPick, pickListFromOrder, pickShortfall, practicePickOrder, projectWms, sampleWms, stockOf, suggestLocation, wmsBill, wmsBillId, wmsInvoiceLine, wmsKey, wmsMonthlyBill, wmsRefusal, yardView, WMS_ADJUST_REASONS, WMS_TASK_KINDS, WMS_TASK_UNITS, WMS_NOTE, WMS_SAC, type WmsAdjustReason, type WmsAsn, type WmsCustomer, type WmsEvent, type WmsPick, type WmsTaskKind, type WmsTaskUnit, type WmsSlot, type WmsSlotKind } from '@/kernel/wms';
import { draftInvoice } from '@/kernel/billing';
import { practiceStockAge, practiceExpectedWithoutReceipt } from '@/kernel/wmsage';
import { practiceNoticesWithoutExpectedTime } from '@/kernel/wmsnoticepractice';
import { practiceReceiptUnitDifferences } from '@/kernel/wmsreceiptpractice';
import { practiceDispatchRequests, practiceRequestPastWanted } from '@/kernel/wmsrequests';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { Def } from './Explore';
import { WarehouseAgeing } from './WarehouseAgeing';
import { CLIENT, LOC } from '@/kernel/ref';
import { entityForClient, projectTaxMarkets } from '@/kernel/taxmarkets';
import { Btn, cx, Intro, PageHead } from './bits';
import { abs, day } from './format';
import { CancelSlot, CountForm, DispatchForm, FixPick, LocationLabels, NoticeForm, PickForm, Requests, SetupForms, SlotForm } from './WarehouseForms';
import { PracticePickContention } from './PracticePickContention';
import { WarehouseBill as Bill } from './WarehouseBill';
import { WarehouseScan } from './WarehouseScan';

const D = 864e5;
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const STATUS: Record<WmsAsn['status'], string> = { expected: 'expected', received: 'received, at the dock', stored: 'put away' };
const PICK_STATUS: Record<WmsPick['status'], string> = { open: 'to pick', picking: 'picking', picked: 'picked, to dispatch', dispatched: 'dispatched' };

export function WarehouseCustomers() {
  const k = useKernel();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [as, setAs] = useState<string>('');
  const [scanning, setScanning] = useState(false);
  const [countAt, setCountAt] = useState('');
  const [countedPallets, setCountedPallets] = useState('');
  const [countedUnits, setCountedUnits] = useState('');
  const [adjustReason, setAdjustReason] = useState<WmsAdjustReason>('lost');
  const [taskCustomer, setTaskCustomer] = useState('');
  const [taskKind, setTaskKind] = useState<WmsTaskKind>('kitting');
  const [taskUnit, setTaskUnit] = useState<WmsTaskUnit>('units');
  const [taskQty, setTaskQty] = useState('');
  const [siteAt, setSiteAt] = useState('');
  const live = k.workspace !== 'sandbox';
  const events = useMemo(() => k.events.filter((e) => e.type.startsWith('WMS_')), [k.events]);
  const st = useMemo(() => projectWms(events), [events]);
  const today = Math.floor(Date.now() / D);
  const now = Date.now();
  const customers = [...st.customers.values()];
  const bills = useMemo(() => new Map([...st.customers.keys()].map((id) => [id, wmsMonthlyBill(events, id, Date.now())])), [events, st, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setMsg('');
    try {
      await f();
      return true;
    } catch (x) {
      setMsg((x as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  // the warehouse rules are asked before anything is written, so a person hears why not instead of an event that changes nothing
  const write = async (e: WmsEvent) => {
    const at = Date.now();
    const why = wmsRefusal(events, e, at, k.me);
    if (why) throw new Error(`Not saved: ${why}.`);
    await k.record(e, 'wms', wmsKey(st, e, at));
  };
  const loadSample = () =>
    run(async () => {
      const evs = sampleWms({ canSimulate: k.canSimulate, now: Date.now() });
      for (const [i, e] of evs.entries()) await k.record(e, 'wms', `sample:${i}:${e.type}`);
    });
  const receive = (a: WmsAsn) => run(() => write({ type: 'WMS_RECEIVED', asnId: a.asnId, at: Date.now(), lines: a.lines }));
  const makePickList = (customerId: string) =>
    run(async () => {
      const order = practicePickOrder(st, customerId);
      await write(pickListFromOrder(order, customerId, st, true));
    });
  const pickNext = (pk: WmsPick) =>
    run(async () => {
      const next = nextPick(st, pk.pickId);
      if (!next) throw new Error('Nothing stored can fill the rest of that pick list.');
      await write({ type: 'WMS_PICKED', pickId: pk.pickId, sku: next.sku, location: next.location, at: Date.now() });
    });
  const dispatch = (pk: WmsPick) =>
    run(() => write({ type: 'WMS_DISPATCHED', pickId: pk.pickId, shipmentRef: `PRACTICE-SHP-${pk.orderRef.replace(/^PRACTICE-ORDER-/, '')}`, at: Date.now() }));
  const sites = [...st.sites.keys()];
  const site = st.sites.has(siteAt) ? siteAt : (customers[0]?.site ?? sites[0] ?? '');
  const nameOf = (id: string) => LOC[id]?.name ?? id;
  const yard = site ? yardView(st, site) : null;
  const bookSlot = (customerId: string, kind: WmsSlotKind, refId: string, from: number) =>
    run(async () => {
      await write(bookWmsSlot(st, { customerId, kind, refId, carrier: 'Practice Freight (practice)', from, simulated: true }));
    });
  const bookByLink = (customerId: string, kind: WmsSlotKind, refId: string, from: number) =>
    run(async () => {
      const carrier = 'Practice Freight (practice)';
      const link = carrierLinkFor(st, { customerId, kind, refId, carrier, expiresAt: Date.now() + 3 * D, simulated: true });
      if (link.type !== 'WMS_CARRIER_LINK_SET') return;
      if (!st.carrierLinks.has(link.linkId)) await k.record(link, 'wms', link.linkId);
      const ev = bookWmsSlot(st, { customerId, kind, refId, carrier, from, bookedBy: 'carrier-link', linkId: link.linkId, simulated: true });
      await k.record(ev, 'wms', wmsKey(st, ev, Date.now()));
    });
  const gate = (slot: WmsSlot) =>
    run(async () => {
      const stage = slot.status === 'booked' ? 'arrived' : slot.status === 'arrived' ? 'on dock' : 'released';
      await write({ type: 'WMS_TRUCK_GATE', slotId: slot.slotId, stage, at: Date.now() });
    });
  const putAway = (asnId: string, customerId: string, sku: string) =>
    run(async () => {
      const location = suggestLocation(st, customerId);
      if (!location) throw new Error('No empty location is left at the site.');
      await write({ type: 'WMS_PUTAWAY', asnId, sku, location, at: Date.now() });
    });
  const approveBill = (c: WmsCustomer) =>
    run(async () => {
      const bill = wmsMonthlyBill(events, c.id, Date.now());
      const billId = wmsBillId(c.id, bill.from, bill.to);
      if (!st.bills.has(billId)) await write(approveWmsBill(bill));
      const existing = k.clientInvoices.filter((i) => i.lines.some((l) => l.shipmentId === billId));
      if (existing.some((i) => i.status !== 'void')) {
        setMsg('That monthly bill is approved and its draft invoice is in Client billing. A person approves it there; it is never sent.');
        return;
      }
      // a client billed by an entity outside India is taxed by that market, as on its freight invoices (#559)
      const markets = projectTaxMarkets(k.events), client = CLIENT[c.id];
      const entity = entityForClient(markets, c.id, client);
      const inv = draftInvoice([], c.id, bill.from, bill.to, k.gst.sacRates[WMS_SAC] ?? 18, k.clientInvoices.filter((i) => i.clientId === c.id).length + 1, `CI-${billId}${existing.length ? `-${existing.length + 1}` : ''}`, [wmsInvoiceLine(bill, c.name)], { supplier: k.gst, recipient: { ...CLIENT[c.id], state: c.gstState ?? CLIENT[c.id]?.state }, settings: k.gst }, entity && { entity, recipient: { country: client?.country, taxId: client?.taxId, region: client?.region }, settings: markets, sampleOk: !live });
      if (!inv) throw new Error('That monthly bill comes to nothing, so there is no invoice line to draft.');
      await k.record({ type: 'CLIENT_INVOICE_DRAFTED', invoice: inv }, 'billing', billId);
      setMsg(`Monthly bill approved. Draft invoice ${inv.number} is in Client billing, SAC ${WMS_SAC} with ${entity ? 'its tax' : 'GST'}; a person approves it there and it is never sent.`);
    });
  const countItems = customers.flatMap((c) => [...new Set(stockOf(st, c.id).map((x) => x.sku))].map((sku) => ({ customerId: c.id, sku, label: `${c.name}: ${sku}` })));
  const countSel = countItems.find((x) => `${x.customerId}|${x.sku}` === countAt) ?? countItems[0];
  const recordCount = () =>
    run(async () => {
      if (!countSel) throw new Error('Nothing stored to count.');
      const at = Date.now();
      await write({ type: 'WMS_STOCK_COUNTED', countId: `count-${countSel.customerId}-${countSel.sku}-${at}`, customerId: countSel.customerId, sku: countSel.sku, countedPallets: Number(countedPallets), countedUnits: Number(countedUnits), at, ...(live ? {} : { simulated: true }) });
    });
  const recordTask = () =>
    run(async () => {
      const customerId = taskCustomer || customers[0]?.id;
      if (!customerId) throw new Error('No warehouse customer yet.');
      const at = Date.now();
      await write({ type: 'WMS_TASK_DONE', taskId: `task-${customerId}-${taskKind}-${at}`, customerId, kind: taskKind, quantity: Number(taskQty), unit: taskUnit, at, ...(live ? {} : { simulated: true }) });
      setTaskQty('');
    });
  const practiceRequests = as ? practiceDispatchRequests(st, as, k.canSimulate) : null;
  const age = as ? practiceStockAge(st, as, k.now, k.canSimulate) : null;
  const awaitingReceipt = as ? practiceExpectedWithoutReceipt(st, as, k.now, k.canSimulate) : null;
  const uncheckableNotices = as ? practiceNoticesWithoutExpectedTime(st, as, k.workspace === 'sandbox' && k.canSimulate) : null;
  const unitChecks = new Map(customers.flatMap((c) => practiceReceiptUnitDifferences(st, c.id, k.workspace === 'sandbox' && k.canSimulate) ?? []).map((n) => [n.asnId, n]));
  const customerUnitChecks = as ? practiceReceiptUnitDifferences(st, as, k.workspace === 'sandbox' && k.canSimulate) : null;
  const viewBill = (as && bills.get(as)) || null;
  const view = as && viewBill ? customerView(events, as, viewBill.from, viewBill.to) : null;
  const needSlot = [
    ...[...st.asns.values()].filter((a) => a.status === 'expected' && !liveSlotFor(st, 'receiving', a.asnId)).map((a) => ({ kind: 'receiving' as const, refId: a.asnId, customerId: a.customerId, label: a.ref })),
    ...[...st.picks.values()].filter((p) => p.status !== 'dispatched' && !liveSlotFor(st, 'dispatch', p.pickId)).map((p) => ({ kind: 'dispatch' as const, refId: p.pickId, customerId: p.customerId, label: p.orderRef })),
  ].filter((x) => st.dockSetup.has(st.customers.get(x.customerId)?.site ?? ''));
  const forms = { st, run, write, busy };
  return (
    <div className="scroll-y h-full text-body" aria-label="Warehouse for customers">
      <PageHead
        title={customers.length ? `${customers.length} warehouse ${customers.length === 1 ? 'customer' : 'customers'}, ${st.pallets.size} ${st.pallets.size === 1 ? 'pallet' : 'pallets'} stored` : 'Warehouse for customers'}
        sub={
          <>
            <Intro more="A notice says what a customer is sending. What is counted in at the dock is recorded against it, with any shortage or extra shown, never fixed up. Each received pallet is put away to an empty location, next to that customer's own pallets where there is room; a location holds one pallet of one customer. An order becomes a pick list in whole pallets, picked oldest putaway first, and dispatched against a shipment; storage is charged per pallet for each day it is stored or picked and waiting, and stops on dispatch. Handling is charged per pallet received and per pallet dispatched, at each customer’s own rates. The monthly bill runs to each customer’s cut-off day, at per-item storage rates where set and topped up to a minimum monthly charge; a person approves it and it becomes a draft client invoice line, SAC 996729 with GST, never sent.">
              Receive against advance notices, put pallets away, pick oldest first, dispatch, book dock slots, watch the yard, and approve monthly storage bills.
            </Intro>
            {!live && <div className="text-small text-amber">{WMS_NOTE}</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-2">
        {msg && (
          <p className="text-[12px] text-red" role="alert">
            {msg}
          </p>
        )}
        {live && !as && (
          <details className="mt-2" open={!customers.length}>
            <summary className="cursor-pointer text-section font-semibold">Set up: sites, docks and customers</summary>
            <SetupForms {...forms} />
          </details>
        )}
        {!customers.length && live ? (
          <p className="mt-3 text-muted">No warehouse customers yet. Set the site and its locations first, then the customer and its rates.</p>
        ) : !customers.length ? (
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
            {!as && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {sites.length > 1 && (
                  <select className="h-7 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" aria-label="Site" value={site} onChange={(e) => setSiteAt(e.target.value)}>
                    {sites.map((x) => <option key={x} value={x}>{nameOf(x)}</option>)}
                  </select>
                )}
                {!scanning && <Btn kind="line" disabled={!k.canWrite} onClick={() => setScanning(true)}>Open the handheld scanner</Btn>}
              </div>
            )}
            {!as && scanning && <WarehouseScan key={site} st={st} site={site} siteName={nameOf(site)} canWrite={k.canWrite} write={write} onClose={() => setScanning(false)} />}
            {!as && live && st.refused.length > 0 && (
              <details className="mt-2 text-[12.5px]" data-testid="wms-refused">
                <summary className="cursor-pointer text-amber">{st.refused.length} {st.refused.length === 1 ? 'entry was' : 'entries were'} not applied</summary>
                <ul>
                  {st.refused.slice(-10).reverse().map((x, i) => <li key={i}>{abs(x.at)}, {x.by}: {x.reason}</li>)}
                </ul>
              </details>
            )}
            {view ? (
              <section className="mt-4" aria-label="Customer view" data-testid="wms-customer-view">
                <h2 className="text-section font-semibold">{view.customer.name}: what this customer sees</h2>
                <p className="text-[12px] text-muted">Only its own stock, notices, pick lists, dock slots and bill.</p>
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
                {age && <WarehouseAgeing rows={age} />}
                {awaitingReceipt && <section className="mt-4" aria-label="Practice notices needing a receipt check" data-testid="wms-expected-check">
                  <h3 className="text-section font-semibold">{OTHER_DEFINITIONS.warehouseExpectedWithoutReceipt.name}: {awaitingReceipt.length} <Def name={OTHER_DEFINITIONS.warehouseExpectedWithoutReceipt.name} text={OTHER_DEFINITIONS.warehouseExpectedWithoutReceipt.definition} /></h3>
                  <p className="text-small text-muted">Practice only: expected time has passed and no receipt is recorded. This does not establish that goods or a truck are late.</p>
                  {awaitingReceipt.length ? <ul>{awaitingReceipt.map((n) => <li key={n.asnId}>{n.ref} · expected {abs(n.expectedAt)}</li>)}</ul> : <p className="text-small text-muted">No practice notices need a receipt check.</p>}
                </section>}
                {uncheckableNotices && uncheckableNotices.length > 0 && <section className="mt-2 text-small text-amber" aria-label="Practice notices without a usable expected time">
                  <p>Practice notices with no usable expected time: their timing cannot be checked. This does not say whether goods or a truck are late.</p>
                  <ul>{uncheckableNotices.map((n) => <li key={n.id}>{n.ref}</li>)}</ul>
                </section>}
                <ul className="mt-2 text-[12.5px]">
                  {view.notices.map((n) => (
                    <li key={n.ref}>
                      {n.ref}: {STATUS[n.status]}
                      {n.differences.map((d) => ` · ${d.sku} expected ${d.expected} pallets, received ${d.received}`).join('')}
                    </li>
                  ))}
                </ul>
                {customerUnitChecks && customerUnitChecks.length > 0 && <section className="mt-2 text-[12px] text-amber" aria-label="Practice receipt unit differences">
                  <p>Practice: recorded notice and receipt unit counts differ or cannot be compared.</p>
                  <ul>{customerUnitChecks.map((n) => <li key={n.asnId}>{n.ref}: {n.differences.map((d) => `${d.sku} expected ${d.expected ?? 'unavailable'} units, received ${d.received ?? 'unavailable'}`).join(' · ')}</li>)}</ul>
                </section>}
                {practiceRequests && <section className="mt-4" aria-label="Practice dispatch requests" data-testid="wms-practice-requests">
                  <h3 className="text-section font-semibold">Dispatch requests (practice)</h3>
                  <p className="text-small text-muted">Simulated requests and recorded warehouse status. A request is not a dispatch.</p>
                  {practiceRequests.length ? <ul>{practiceRequests.map((r) => <li key={r.id}>{r.orderRef} · wanted {day(r.wantedAt)} · {r.status}{practiceRequestPastWanted(st, r.id, as, k.now, k.workspace === 'sandbox' && k.canSimulate) ? ' · wanted time passed, no warehouse answer recorded (practice)' : ''}{r.reason ? ` · ${r.reason}` : ''}: {r.lines.map((line) => `${line.sku} ${line.units.toLocaleString('en-IN')} units`).join(', ')}</li>)}</ul> : <p className="text-small text-muted">No practice dispatch requests for this customer.</p>}
                </section>}
                <ul className="mt-2 text-[12.5px]" aria-label="Customer pick lists">
                  {view.pickLists.map((pk) => (
                    <li key={pk.orderRef}>
                      {pk.orderRef}: {PICK_STATUS[pk.status]}
                      {pk.shipmentRef ? ` against ${pk.shipmentRef}` : ''} · {pk.pickedPallets} {pk.pickedPallets === 1 ? 'pallet' : 'pallets'} picked
                    </li>
                  ))}
                </ul>
                <ul className="mt-2 text-[12.5px]" aria-label="Customer stock adjustments">
                  {view.adjustments.map((a, i) => (
                    <li key={i}>Stock adjustment {day(a.at ?? 0)}: {a.sku} {a.deltaPallets > 0 ? '+' : ''}{a.deltaPallets} pallets, {a.reason}</li>
                  ))}
                </ul>
                <ul className="mt-2 text-[12.5px]" aria-label="Customer value-added tasks">
                  {view.tasks.map((t, i) => (
                    <li key={i}>{t.kind}: {t.quantity.toLocaleString('en-IN')} {t.unit}, {day(t.at)}</li>
                  ))}
                </ul>
                <ul className="mt-2 text-[12.5px]" aria-label="Customer dock slots">
                  {view.dockSlots.map((x, i) => (
                    <li key={i}>
                      {x.kind} slot for {x.ref}: dock {x.dock}, {abs(x.start)} · {x.status} · {x.carrier}
                    </li>
                  ))}
                </ul>
                <Bill bill={view.bill} />
                {view.approvedBills.map((b) => (
                  <p key={b.from} className="mt-1 text-[12.5px]">Approved monthly bill {day(b.from)} to {day(b.to - D)}: {inr(b.totalInr)} before GST.</p>
                ))}
              </section>
            ) : (
              <>
                <h2 className="mt-4 text-section font-semibold">Notices and receiving</h2>
                {live && <NoticeForm {...forms} />}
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
                        <td className="py-1.5">{a.ref}{a.from === 'customer' && <div className="text-[11.5px] text-muted">sent by the customer</div>}</td>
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
                          {unitChecks.get(a.asnId)?.differences.map((d) => <div key={d.sku} className="text-[12px] text-amber">Practice: {d.sku} expected {d.expected ?? 'unavailable'} units, received {d.received ?? 'unavailable'}</div>)}
                          {a.status === 'expected' && (
                            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => receive(a)}>
                              Receive as notified
                            </Btn>
                          )}
                          {live && a.status === 'expected' && k.canWrite && <CountForm a={a} run={run} write={write} busy={busy} />}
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
                <h2 className="mt-5 text-section font-semibold">Outbound: pick lists and dispatch</h2>
                {!live && !as && <PracticePickContention state={st} />}
                <p className="mt-1 text-[12.5px] text-muted">
                  {live ? 'An' : 'A practice'} order becomes a pick list in whole pallets. Picks take the oldest putaway first; storage stops on dispatch, and handling is charged per pallet out.
                </p>
                {live ? <Requests {...forms} /> : k.canSimulate && <Requests {...forms} practice />}
                {live && <PickForm {...forms} />}
                {!live && <div className="mt-2 flex flex-wrap gap-2">
                  {customers.map((c) => (
                    <Btn key={c.id} kind="line" disabled={busy || !k.canWrite} onClick={() => makePickList(c.id)}>
                      Make a pick list from a practice order for {c.name}
                    </Btn>
                  ))}
                </div>}
                {st.picks.size ? (
                  <ul className="mt-2 text-[12.5px]" aria-label="Pick lists">
                    {[...st.picks.values()].map((pk) => {
                      const next = nextPick(st, pk.pickId);
                      return (
                        <li key={pk.pickId} className="flex flex-wrap items-center gap-2 py-0.5" data-testid="wms-pick">
                          <span>
                            {pk.orderRef} ({st.customers.get(pk.customerId)?.name}): {pk.lines.map((l) => `${l.sku} ${l.pallets} pallets`).join(', ')} · {pk.picked.length} picked · {PICK_STATUS[pk.status]}
                            {pk.dispatched ? ` against ${pk.dispatched.shipmentRef}` : ''}
                            {pickShortfall(st, pk).map((x) => (
                              <span key={x.sku} className="text-amber">
                                {' '}
                                · short: {x.sku} asked {x.asked} pallets, {x.picked + x.stored} picked or stored
                              </span>
                            ))}
                          </span>
                          {next && (
                            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => pickNext(pk)}>
                              Pick {next.sku} from {next.location} (oldest first)
                            </Btn>
                          )}
                          {live && k.canWrite && pk.status === 'picked' && <DispatchForm pk={pk} run={run} write={write} busy={busy} />}
                          {live && k.canWrite && pk.status !== 'dispatched' && pk.status !== 'picked' && <FixPick pk={pk} run={run} write={write} busy={busy} />}
                          {!live && pk.status === 'picked' && (
                            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => dispatch(pk)}>
                              Dispatch against practice shipment
                            </Btn>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="mt-1 text-muted">No pick lists yet.</p>
                )}
                <h2 className="mt-5 text-section font-semibold">{live ? 'Docks and yard' : 'Docks and yard (practice)'}</h2>
                {live ? <p className="mt-1 max-w-[980px] text-[12.5px] text-muted">
                  Receiving slots for notices and dispatch slots for pick lists, on the dock appointment rules: one truck per dock per slot, one live slot per notice or pick list. The warehouse books them; a carrier cannot book its own yet.
                </p> : <p className="mt-1 max-w-[980px] text-[12.5px] text-muted">
                  Receiving slots for notices and dispatch slots for pick lists, on the dock appointment rules: one truck per dock per slot, one live slot per notice or pick list. Carriers book by link
                  (the token after the #, as the driver and carrier links do); here the link is practice only — a real link needs a server route that mints and checks the token and a database rule
                  for its booking, which stays with the code session. Simulated, sandbox only.
                </p>}
                {yard && st.dockSetup.get(site) ? (
                  <>
                    <p className="mt-1 text-[12.5px]" data-testid="wms-yard">
                      Yard at {nameOf(site)}: {yard.waiting} waiting of {yard.yardSpots} yard spots · {yard.onDock} on a dock · {yard.booked} booked · {yard.released} released · {st.dockSetup.get(site)!.docks} docks,{' '}
                      {st.dockSetup.get(site)!.slotMin}-minute slots {st.dockSetup.get(site)!.openFrom}:00 to {st.dockSetup.get(site)!.openTo}:00
                    </p>
                    <ul className="mt-2 text-[12.5px]" aria-label="Dock slots">
                      {yard.trucks.map((x) => (
                        <li key={x.slotId} className="flex flex-wrap items-center gap-2 py-0.5" data-testid="wms-slot">
                          <span>
                            {x.kind} · {x.kind === 'receiving' ? st.asns.get(x.refId)?.ref : st.picks.get(x.refId)?.orderRef} ({st.customers.get(x.customerId)?.name}) · dock {x.dock}, {abs(x.start)} · {x.carrier}
                            {x.truckRef ? ` ${x.truckRef}` : ''} · {x.status} · booked by {x.bookedBy === 'carrier-link' ? 'carrier link (practice)' : 'the warehouse'}
                          </span>
                          {live && k.canWrite && x.status === 'booked' && <CancelSlot slotId={x.slotId} run={run} write={write} busy={busy} />}
                          {(x.status === 'booked' || x.status === 'arrived' || x.status === 'on dock') && (
                            <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => gate(x)}>
                              {x.status === 'booked' ? 'Truck arrived at the gate' : x.status === 'arrived' ? 'Truck on dock' : 'Release truck'}
                            </Btn>
                          )}
                        </li>
                      ))}
                    </ul>
                    {live && <SlotForm {...forms} open={needSlot.filter((x) => st.customers.get(x.customerId)?.site === site)} />}
                    {!live && <div className="mt-2 flex flex-wrap gap-2">
                      {[...st.asns.values()].filter((a) => a.status === 'expected' && !liveSlotFor(st, 'receiving', a.asnId)).map((a) => (
                        <span key={a.asnId} className="flex gap-2">
                          <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => bookSlot(a.customerId, 'receiving', a.asnId, Math.max(Date.now(), a.expectedAt))}>
                            Book a receiving slot for {a.ref}
                          </Btn>
                          <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => bookByLink(a.customerId, 'receiving', a.asnId, Math.max(Date.now(), a.expectedAt))}>
                            Carrier books {a.ref} by practice link
                          </Btn>
                        </span>
                      ))}
                      {[...st.picks.values()].filter((pk) => pk.status !== 'dispatched' && !liveSlotFor(st, 'dispatch', pk.pickId)).map((pk) => (
                        <span key={pk.pickId} className="flex gap-2">
                          <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => bookSlot(pk.customerId, 'dispatch', pk.pickId, Date.now())}>
                            Book a dispatch slot for {pk.orderRef}
                          </Btn>
                          <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => bookByLink(pk.customerId, 'dispatch', pk.pickId, Date.now())}>
                            Carrier books {pk.orderRef} by practice link
                          </Btn>
                        </span>
                      ))}
                    </div>}
                    {st.carrierLinks.size > 0 && (
                      <ul className="mt-2 text-[12px] text-muted" aria-label="Carrier booking links">
                        {[...st.carrierLinks.values()].map((l) => (
                          <li key={l.linkId}>
                            Practice carrier link for {l.carrier}: {carrierLinkUrl(window.location.origin, l.linkId)} · expires {day(l.expiresAt)}
                            {l.usedSlotId ? ' · used to book' : ''}
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : (
                  <p className="mt-1 text-muted">No dock setup at this site yet.</p>
                )}
                {site && <LocationLabels key={site} st={st} site={site} />}
                <h2 className="mt-5 text-section font-semibold">Cycle counts and stock adjustments</h2>
                <p className="mt-1 max-w-[980px] text-[12.5px] text-muted">
                  Count an item: counted pallets and units sit beside what the system holds. An adjustment needs a reason (damaged, found, miscounted or lost); a small one is applied by the
                  counter, and one over the threshold — more than 2 pallets, or more than 5% of the system stock of that item, whichever is larger — waits for a second person to approve it.
                  The counter cannot approve their own. Stock, the customer’s view and storage billing follow approved adjustments only.{live ? '' : ' Simulated, sandbox only.'}
                </p>
                {countItems.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
                    <select className="h-7 rounded-control border border-line bg-raise px-2" aria-label="Item to count" value={countSel ? `${countSel.customerId}|${countSel.sku}` : ''} onChange={(e) => setCountAt(e.target.value)}>
                      {countItems.map((x) => <option key={`${x.customerId}|${x.sku}`} value={`${x.customerId}|${x.sku}`}>{x.label}</option>)}
                    </select>
                    <input className="h-7 w-28 rounded-control border border-line bg-raise px-2" aria-label="Counted pallets" inputMode="numeric" placeholder="Counted pallets" value={countedPallets} onChange={(e) => setCountedPallets(e.target.value)} />
                    <input className="h-7 w-28 rounded-control border border-line bg-raise px-2" aria-label="Counted units" inputMode="numeric" placeholder="Counted units" value={countedUnits} onChange={(e) => setCountedUnits(e.target.value)} />
                    <Btn kind="line" disabled={busy || !k.canWrite || countedPallets === '' || countedUnits === ''} onClick={recordCount}>Record count</Btn>
                    <select className="h-7 rounded-control border border-line bg-raise px-2" aria-label="Adjustment reason" value={adjustReason} onChange={(e) => setAdjustReason(e.target.value as WmsAdjustReason)}>
                      {WMS_ADJUST_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                )}
                <ul className="mt-2 text-[12.5px]" aria-label="Stock counts">
                  {[...st.counts.values()].sort((a, b) => b.at - a.at).map((x) => {
                    const adj = [...st.adjustments.values()].find((a) => a.countId === x.countId);
                    return (
                      <li key={x.countId} className="flex flex-wrap items-center gap-2 py-0.5" data-testid="wms-count">
                        <span>
                          {st.customers.get(x.customerId)?.name}: {x.sku}{x.location ? ` at ${x.location}` : ''} counted {x.countedPallets} pallets / {x.countedUnits} units, system {x.systemPallets} / {x.systemUnits}
                          {x.countedPallets !== x.systemPallets ? ` · difference ${x.countedPallets - x.systemPallets > 0 ? '+' : ''}${x.countedPallets - x.systemPallets} pallets` : ''}
                          {adj ? ` · adjustment ${adj.reason}, ${adj.status === 'waiting' ? 'waiting for a second person' : 'approved'}` : adjustmentNeedsSecondPerson(x) ? ' · over the threshold: a second person must approve the adjustment' : ''}
                        </span>
                        {!adj && (x.countedPallets !== x.systemPallets || x.countedUnits !== x.systemUnits) && (
                          <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => run(() => write(adjustmentFor(x, adjustReason, Date.now())))}>Record adjustment ({adjustReason})</Btn>
                        )}
                        {adj?.status === 'waiting' && (
                          <Btn kind="line" disabled={busy || !k.canWrite || k.me === adj.by} onClick={() => run(() => write({ type: 'WMS_ADJUSTMENT_APPROVED', adjustmentId: adj.adjustmentId, at: Date.now() }))}>
                            {k.me === adj.by ? 'Waiting for a second person' : 'Approve adjustment as second person'}
                          </Btn>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <h2 className="mt-5 text-section font-semibold">Value-added tasks</h2>
                <p className="mt-1 max-w-[980px] text-[12.5px] text-muted">
                  Kitting, labelling and repacking beyond storage, recorded against a customer and billed per task on its monthly bill at its own task rates, which sit with its other
                  rates in the admin-only customer setting. A task with no rate set shows on the bill at zero, never priced by guesswork. The bill stays a draft a person approves and
                  nothing is sent.{live ? '' : ' Simulated, sandbox only.'}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
                  <select className="h-7 rounded-control border border-line bg-raise px-2" aria-label="Task customer" value={taskCustomer || customers[0]?.id || ''} onChange={(e) => setTaskCustomer(e.target.value)}>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <select className="h-7 rounded-control border border-line bg-raise px-2" aria-label="Task kind" value={taskKind} onChange={(e) => setTaskKind(e.target.value as WmsTaskKind)}>
                    {WMS_TASK_KINDS.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                  <input className="h-7 w-28 rounded-control border border-line bg-raise px-2" aria-label="Task quantity" inputMode="numeric" placeholder="Quantity" value={taskQty} onChange={(e) => setTaskQty(e.target.value)} />
                  <select className="h-7 rounded-control border border-line bg-raise px-2" aria-label="Task unit" value={taskUnit} onChange={(e) => setTaskUnit(e.target.value as WmsTaskUnit)}>
                    {WMS_TASK_UNITS.map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                  <Btn kind="line" disabled={busy || !k.canWrite || taskQty === ''} onClick={recordTask}>Record task</Btn>
                </div>
                <ul className="mt-2 text-[12.5px]" aria-label="Value-added tasks done">
                  {[...st.tasks.values()].sort((a, b) => b.at - a.at).map((t) => (
                    <li key={t.taskId} className="py-0.5" data-testid="wms-task">
                      {st.customers.get(t.customerId)?.name}: {t.kind} {t.quantity.toLocaleString('en-IN')} {t.unit}, {day(t.at)} by {t.by}
                      {t.pickId ? ` · for ${st.picks.get(t.pickId)?.orderRef ?? t.pickId}` : ''}
                    </li>
                  ))}
                </ul>
                <h2 className="mt-5 text-section font-semibold">Stock and monthly bills</h2>
                <p className="mt-1 max-w-[980px] text-[12.5px] text-muted">
                  Each monthly bill runs to the customer’s cut-off day: storage per pallet-day at its per-item rates where set, handling per pallet in and out, topped up to its minimum monthly
                  charge. Approve it and it becomes one draft client invoice line in Client billing, SAC {WMS_SAC} storage and warehousing with GST; a person approves that invoice there and it is
                  never sent.{live ? '' : ' Simulated, sandbox only.'}
                </p>
                {customers.map((c) => {
                  const bill = bills.get(c.id)!;
                  const billId = wmsBillId(c.id, bill.from, bill.to);
                  const approved = st.bills.get(billId);
                  const invoice = k.clientInvoices.find((i) => i.status !== 'void' && i.lines.some((l) => l.shipmentId === billId));
                  return (
                    <div key={c.id} className="mt-3" data-testid="wms-customer">
                      <div className="font-medium">
                        {c.name}: {stockOf(st, c.id).length} pallets in {new Set(stockOf(st, c.id).map((p) => p.sku)).size} items · cut-off day {c.cutoffDay} · minimum {inr(c.monthlyMinimumInr)} a month
                      </div>
                      {live && bill.to < now && <p className="text-[12.5px] text-muted">Since {day(bill.to)}, not yet billed: {inr(wmsBill(events, c.id, bill.to, now).totalInr)} before GST and any minimum.</p>}
                      <Bill bill={bill} />
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
                        {invoice ? (
                          <span data-testid="wms-invoice-draft">
                            Monthly bill approved; draft invoice {invoice.number} in Client billing ({invoice.status}), SAC {WMS_SAC} with GST. A person approves it there; it is never sent.
                          </span>
                        ) : (
                          <Btn kind="line" disabled={busy || !k.canWrite || bill.totalInr <= 0} onClick={() => approveBill(c)}>
                            {approved ? 'Draft the client invoice line' : 'Approve monthly bill and draft client invoice'}
                          </Btn>
                        )}
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
