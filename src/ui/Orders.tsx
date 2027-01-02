import { newBatchSeed } from '@/kernel/sim';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { shown } from '@/kernel/teamkind';
import { useProductMaster } from './usePacks';
import { useKernel } from '@/kernel/kernel';
import { practiceShipperPlanning } from '@/kernel/practiceshipper';
import { useUi } from './Shell';
import { QuotesView } from './Quotes';
import { InventoryView } from './Inventory';
import { LaneCostView } from './LaneCost';
import { RoadPracticeDocuments } from './RoadPracticeDocuments';
import { OrderPath } from './OrderPath';
import { orderPath } from '@/kernel/orderpath';
import { projectOrders } from '@/kernel/orders';
import { projectPay } from '@/kernel/payables';
import { LandedCompareView } from './LandedCompare';
import { ReturnsView } from './Returns';
import { BrandReturnsView } from './BrandReturns';
import { InstructionsView } from './Instructions';
import { AllocationsView } from './Allocations';
import { LoadingView } from './Loading';
import { SharedLoadsView } from './SharedLoads';
import { TripsView } from './Trips';
import { BidCompare } from './BidCompare';
import { judge, rowsFromLeg, type Limits } from '@/kernel/bidcompare';
import { acceptRecord, onTimeRecord, recordRange, recordText } from '@/kernel/carrierrecord';
import { Marketplace } from './Marketplace';
// Re-planning (#696) loads when its tab is opened
const ReplanView = lazy(async () => ({ default: (await import('./Replan')).ReplanView }));
// the one plan (#1386) loads when its tab is opened
const OnePlanView = lazy(async () => ({ default: (await import('./OnePlan')).OnePlanView }));
// the Carrier desk's bookings (#1173) load when its tab is opened
const BookingAgentView = lazy(async () => ({ default: (await import('./BookingAgent')).BookingAgentView }));
import { Btn, Chevron, cx, Empty, Intro, ModeIcon, PageHead, useDialog } from './bits';
import { TabNav, usePathTabs } from './paths';
import { CLIENTS, CLIENT, LOC, LOCATIONS, PARTY, PARTIES, MODE_LABEL } from '@/kernel/ref';
import { CARBON_PRICE_DEFAULT, fmtKg } from '@/kernel/carbon';
import { autopilotWaits } from '@/kernel/bookingagent';
import { legOffers, loadPrice, typedOffer, type NoRate } from '@/kernel/agreed';
import { useAgreed } from './useAgreed';
import { NumberBox } from './NumberBox';
import { exactMoney } from '@/kernel/intl';
import { activeWeights, buildEquipment, type Ccy, fmtMoney, nextToTender, ORDER_CSV_HEADERS, sampleOrders, TENDER_WINDOW_H, toInr, type LoadState, type Order, type OrderState, type Ranked, type TenderState, type Weights } from '@/kernel/orders';
import { allLanes, laneById, laneDuration, laneEnds, laneFrom, lanesFor, laneTo, profileLabel } from '@/kernel/lanes';
import { NoLanesNote } from './LaneSetup';
import { TenderLink } from './TenderLink';
import { parseCsv, parseWhen } from '@/kernel/intake';
import { guessMapping, orderSheet, orderTable, readOrders } from '@/kernel/sheets';
import { ExportXlsx } from './xlsx';
import { connectorsHere, GMAIL_ONLY_IN_CLAUDE, AiError, classifyTenderReply, gmailCreateDraft } from '@/kernel/ai';
import { ruleClassifyTenderReply } from '@/kernel/aitasks';
import { abs, day, dur, rel } from './format';
import { hash } from '@/kernel/ids';
import { REFERENCE_FILL, WINDOW_D, findConsolidations, type Candidate } from '@/kernel/consolidate';
import { combineFit } from '@/kernel/loading';
import { backhaulMatches } from '@/kernel/backhaul';
import { departureAdvice } from '@/kernel/departure';
import { streetTurnMatches } from '@/kernel/streetturn';
import { oversizeChecks } from '@/kernel/oversize';
import { roadTimeSettings } from '@/kernel/roadtime';

// Parcels (#698) load when the tab is opened
const ParcelsView = lazy(async () => ({ default: (await import('./Parcels')).ParcelsView }));

type Tab = 'orders' | 'loads' | 'oneplan' | 'booking' | 'shared' | 'trips' | 'replan' | 'parcels' | 'carriers' | 'quotes' | 'market' | 'space' | 'loading' | 'stock' | 'lanecost' | 'landed' | 'returns' | 'brandreturns' | 'instructions';
const inr = (v: number) => fmtMoney(Math.round(v), 'INR');

export function Orders() {
  const k = useKernel();
  const [tab, setTab] = useState<Tab>('orders');
  const [openLoad, setOpenLoad] = useState<string | null>(null);
  const active = [...k.loads.values()].filter((l) => l.status === 'Planning' || l.status === 'Tendering' || l.status === 'Covered').length;
  const openOrders = [...k.orders.values()].filter((o) => o.status === 'Open').length;
  const tabs: [Tab, string][] = [
    ['orders', `Orders${openOrders ? ` (${openOrders} open)` : ''}`],
    ['loads', `Loads & tenders${active ? ` (${active})` : ''}`],
    ['oneplan', 'One plan'],
    ['booking', 'Carrier desk'],
    ['shared', 'Shared loads'],
    ['trips', 'Trips'],
    ['replan', 'Re-planning'],
    ['parcels', 'Parcels'],
    ['carriers', 'Carrier scorecards'],
    ['quotes', 'Quotes'],
    ['market', 'Marketplace'],
    ['space', 'Forecast & space'],
    ['loading', 'Loading'],
    ['stock', 'Stock by site'],
    ['lanecost', 'Stock and transport cost'],
    ['landed', 'Compare landed cost'],
    ['returns', 'Returns'],
    ['brandreturns', 'Brand returns'],
    ['instructions', 'Handling instructions'],
  ].filter(([t]) => shown(k.teamKind, 'orders', t)) as [Tab, string][];
  // a tab this kind of team does not have (#494) falls back to the first one
  useEffect(() => {
    if (!shown(k.teamKind, 'orders', tab)) setTab('orders');
  }, [k.teamKind, tab]);
  // the path in view keeps its tabs in front and the rest behind "More" (#729)
  const split = usePathTabs('orders', tabs.map(([t]) => t), tab, setTab);
  return (
    <div className="flex h-full flex-col xl:flex-row">
      <TabNav app="orders" name="Orders views" front={split.front} more={split.more} open={tab} label={(t) => tabs.find((x) => x[0] === t)?.[1] ?? t} onTab={setTab} note={k.canSimulate ? 'Rates are sample figures where no rate is agreed; FX at sample rates (USD ₹84.5, EUR ₹91.2) until finance enters real ones (Audit, Exchange rates).' : 'Prices are agreed rates, or ones a person typed. FX at sample rates (USD ₹84.5, EUR ₹91.2) until finance enters real ones (Audit, Exchange rates).'} />
      <div className="scroll-y min-h-0 min-w-0 flex-1">
        {tab === 'orders' && (
          <OrderList
            onPlanned={(id) => {
              setOpenLoad(id);
              setTab('loads');
            }}
          />
        )}
        {tab === 'loads' && <Loads open={openLoad} setOpen={setOpenLoad} />}
        {tab === 'oneplan' && (
          <Suspense fallback={<p className="px-5 py-3 text-muted">Loading…</p>}>
            <OnePlanView
              onOpenLoad={(id) => {
                setOpenLoad(id);
                setTab('loads');
              }}
            />
          </Suspense>
        )}
        {tab === 'booking' && (
          <Suspense fallback={<p className="px-5 py-3 text-muted">Loading…</p>}>
            <BookingAgentView
              onOpenLoad={(id) => {
                setOpenLoad(id);
                setTab('loads');
              }}
            />
          </Suspense>
        )}
        {tab === 'shared' && <SharedLoadsView />}
        {tab === 'trips' && <TripsView />}
        {tab === 'replan' && (
          <Suspense fallback={<p className="px-4 py-3 text-muted">Loading…</p>}>
            <ReplanView />
          </Suspense>
        )}
        {tab === 'parcels' && (
          <Suspense fallback={<div className="p-6 text-muted">Loading…</div>}>
            <ParcelsView />
          </Suspense>
        )}
        {tab === 'carriers' && <Carriers />}
        {tab === 'quotes' && <QuotesView />}
        {tab === 'market' && <Marketplace />}
        {tab === 'space' && <AllocationsView />}
        {tab === 'loading' && <LoadingView />}
        {tab === 'stock' && <InventoryView />}
        {tab === 'lanecost' && <LaneCostView />}
        {tab === 'landed' && <LandedCompareView />}
        {tab === 'returns' && <ReturnsView />}
        {tab === 'brandreturns' && <BrandReturnsView />}
        {tab === 'instructions' && <InstructionsView />}
      </div>
    </div>
  );
}

// ---------------- orders ----------------
const ST_TONE: Record<string, string> = { Open: 'text-ink', Planned: 'text-ai', Tendering: 'text-amber', Covered: 'text-ok', Booked: 'text-ok', 'In transit': 'text-ink', Delivered: 'text-ok', Cancelled: 'text-faint' };

function OrderList({ onPlanned }: { onPlanned: (loadId: string) => void }) {
  const k = useKernel();
  const ui = useUi();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [show, setShow] = useState<'open' | 'all'>('open');
  const [planning, setPlanning] = useState<OrderState[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const allShips = useMemo(() => new Map([...k.archived, ...k.shipments]), [k.archived, k.shipments]);
  const orderNow = Math.floor(k.now / 300000) * 300000;
  const orderStates = useMemo(() => k.archived.size ? projectOrders(k.events, allShips, orderNow).orders : k.orders, [k.archived, k.orders, k.events, orderNow, allShips]);
  const list = useMemo(() => [...orderStates.values()].filter((o) => (show === 'open' ? o.status === 'Open' : true)).sort((a, b) => a.readyAt - b.readyAt), [orderStates, show]);
  const receivables = useMemo(() => projectPay(k.events, k.invoices, k.clientInvoices, k.now).receivables, [k.events, k.invoices, k.clientInvoices, k.now]);
  const waiting = [...orderStates.values()].filter((o) => o.status === 'Open').length;
  const chosen = [...sel].map((id) => orderStates.get(id)!).filter((o) => o && o.status === 'Open');
  const sameLane = chosen.length > 0 && chosen.every((o) => o.origin === chosen[0].origin && o.destination === chosen[0].destination && o.clientId === chosen[0].clientId);

  if (!k.orders.size && !creating && !importing)
    return (
      <Empty title="No orders yet">
        <p className="mb-3">Orders are client demand: a PO with goods ready at an origin and needed at a destination by a date. You plan them into loads, tender each leg to carriers, and booking turns the load into a tracked shipment.</p>
        {!allLanes().length && <NoLanesNote className="mb-3" />}
        <div className="flex flex-wrap gap-2">
          <Btn kind="solid" disabled={!k.canWrite || busy || !k.canSimulate} title={k.canSimulate ? undefined : 'Sample data is for the sandbox only'} onClick={async () => { setBusy(true); try { await k.createOrders(sampleOrders(12, Date.now(), newBatchSeed(k.orders.size, 12, 0), practiceShipperPlanning({ canSimulate: k.canSimulate, kind: k.teamKind })), 'sim'); } finally { setBusy(false); } }}>
            Generate 12 sample orders
          </Btn>
          <Btn kind="line" disabled={!k.canWrite} onClick={() => setCreating(true)}>New order</Btn>
          <Btn kind="line" disabled={!k.canWrite} onClick={() => setImporting(true)}>Import orders (CSV)</Btn>
        </div>
      </Empty>
    );

  return (
    <div className="flex h-full flex-col">
      {!allLanes().length && <NoLanesNote className="border-b border-line px-5 py-2" />}
      <PageHead title={waiting ? `${waiting} order${waiting === 1 ? '' : 's'} waiting for a load` : 'No order is waiting for a load'} sub="Tick orders for the same client and lane, then plan them as one load.">
        <Btn kind="line" disabled={!k.canWrite} onClick={() => setCreating(true)}>New order</Btn>
        <Btn kind="line" disabled={!k.canWrite} onClick={() => setImporting(true)}>Import CSV</Btn>
        <ExportXlsx spec={() => orderSheet(list, k.workspace === 'sandbox')} />
        <Btn disabled={!k.canWrite || busy || !k.canSimulate} title={k.canSimulate ? undefined : 'Sample data is for the sandbox only'} onClick={async () => { setBusy(true); try { await k.createOrders(sampleOrders(10, Date.now(), newBatchSeed(k.orders.size, 10, 0), practiceShipperPlanning({ canSimulate: k.canSimulate, kind: k.teamKind })), 'sim'); } finally { setBusy(false); } }}>
          + 10 sample orders
        </Btn>
      </PageHead>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-2">
        <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line">
          {(['open', 'all'] as const).map((v) => (
            <button key={v} onClick={() => setShow(v)} className={cx('h-[26px] px-2.5 text-[12px]', show === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
              {v === 'open' ? 'Open' : 'All'}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {chosen.length > 0 && (
            <span className={cx('text-[12px]', sameLane ? 'text-muted' : 'text-amber')}>
              {sameLane ? `${chosen.length} selected · ${Math.round(chosen.reduce((a, o) => a + o.weightKg, 0)).toLocaleString('en-IN')} kg · ${chosen.reduce((a, o) => a + o.volumeCbm, 0).toFixed(1)} cbm` : 'To plan together, orders need the same client, origin and destination'}
            </span>
          )}
          <Btn kind="solid" disabled={!sameLane || !k.canWrite} onClick={() => setPlanning(chosen)}>
            Plan load{chosen.length > 1 ? ` from ${chosen.length} orders` : ''}
          </Btn>
        </div>
      </div>
      <div className="scroll-y scroll-x min-h-0 flex-1">
        {show === 'open' && <BackhaulMatches orders={orderStates} now={orderNow} onOpenOrder={(id) => setSel(new Set([id]))} />}
        {show === 'open' && <WhenToLeave orders={orderStates} now={orderNow} onOpenOrder={(id) => setSel(new Set([id]))} />}
        {show === 'open' && <StreetTurns orders={orderStates} now={orderNow} onOpenOrder={(id) => setSel(new Set([id]))} />}
        {show === 'open' && <OversizeFlags orders={orderStates} onOpenOrder={(id) => setSel(new Set([id]))} />}
        {show === 'open' && <Consolidations onPlan={(os) => setPlanning(os)} />}
        <table className="w-full min-w-[960px] border-collapse">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              {['', 'PO', 'Client', 'Lane', 'Ready', 'Required by', 'Weight', 'Volume', 'Status', 'Delivery vs required'].map((h, i) => (
                <th key={i} className={cx('sticky top-0 z-10 border-b border-line bg-panel px-2 py-1.5 font-medium', i === 0 && 'w-8 pl-5', (h === 'Weight' || h === 'Volume') && 'text-right')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((o) => {
              const lane = lanesFor(o.origin, o.destination, o.clientId)[0];
              const slack = o.promisedAt ? o.requiredAt - o.promisedAt : null;
              return (
                <tr key={o.id} className={cx('h-7 border-b border-line2', sel.has(o.id) ? 'bg-sel' : 'hover:bg-hover')}>
                  <td className="px-2 pl-5">
                    <input
                      type="checkbox"
                      disabled={o.status !== 'Open'}
                      checked={sel.has(o.id)}
                      onChange={(e) => {
                        const n = new Set(sel);
                        if (e.target.checked) n.add(o.id);
                        else n.delete(o.id);
                        setSel(n);
                      }}
                      aria-label={`Select ${o.ref}`}
                      className="h-4 w-4 accent-[var(--ink)]"
                    />
                  </td>
                  <td className="mono whitespace-nowrap px-2">{o.ref}</td>
                  <td className="px-2">{CLIENT[o.clientId]?.short}</td>
                  <td className="whitespace-nowrap px-2">
                    <span className="inline-flex items-center gap-1">
                      {LOC[o.origin]?.name}
                      {lane?.legs.map((l, i) => <ModeIcon key={i} m={l.mode} className="text-faint" />)}
                      {LOC[o.destination]?.name}
                    </span>
                  </td>
                  <td className="tnum whitespace-nowrap px-2 text-muted">{abs(o.readyAt)}</td>
                  <td className="tnum whitespace-nowrap px-2">{day(o.requiredAt)}</td>
                  <td className="tnum whitespace-nowrap px-2 text-right">{o.weightKg.toLocaleString('en-IN')} kg</td>
                  <td className="tnum whitespace-nowrap px-2 text-right">{o.volumeCbm} cbm</td>
                  <td className={cx('whitespace-nowrap px-2', ST_TONE[o.status])}>
                    {o.shipmentId && k.shipments.has(o.shipmentId) ? (
                      <button className="underline decoration-dotted" onClick={() => ui.select(o.shipmentId!)}>
                        {o.status}
                      </button>
                    ) : o.poolId ? (
                      `${o.status}, shared load`
                    ) : (
                      o.status
                    )}
                    <OrderPath simulated={k.workspace === 'sandbox'} path={orderPath({ order: o, load: o.loadId ? k.loads.get(o.loadId) : undefined, shipment: o.shipmentId ? allShips.get(o.shipmentId) : undefined, bill: o.shipmentId && allShips.has(o.shipmentId) ? k.billRow(allShips.get(o.shipmentId)!) : undefined, invoices: k.clientInvoices, receivables, events: k.events })} />
                  </td>
                  <td className="tnum whitespace-nowrap px-2">{slack == null ? <span className="text-faint">—</span> : slack >= 0 ? <span className="text-ok">{dur(slack)} to spare</span> : <span className="font-semibold text-red">{dur(-slack)} late</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length && <div className="px-5 py-8 text-muted">No open orders. Switch to All to see planned and booked ones.</div>}
      </div>
      {planning && (
        <PlanDialog
          orders={planning}
          onClose={() => setPlanning(null)}
          onDone={(id) => {
            setPlanning(null);
            setSel(new Set());
            onPlanned(id);
          }}
        />
      )}
      {creating && <NewOrder onClose={() => setCreating(false)} />}
      {importing && <ImportOrders onClose={() => setImporting(false)} />}
    </div>
  );
}


// ---------------- backhaul matching (#2306) ----------------
// Suggestions only: a match never books, tenders or contacts anyone. The carrier has to confirm
// the truck is free after delivery, fits the goods and is willing before anything is planned.
function BackhaulMatches({ orders, now, onOpenOrder }: { orders: Map<string, OrderState>; now: number; onOpenOrder: (id: string) => void }) {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useState(true);
  const matches = useMemo(() => backhaulMatches(k.shipments.values(), orders.values(), now), [k.shipments, orders, now]);
  if (!matches.length) return null;
  const km = (v: number) => `${Math.round(v).toLocaleString('en-IN')} km`;
  return (
    <section className="border-b border-line bg-panel" aria-label="Return loads for arriving trucks">
      <button className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-2.5 text-left hover:bg-hover" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Chevron open={open} className="self-center" />
        <span className="text-section font-semibold">Return loads for arriving trucks</span>
        {k.workspace === 'sandbox' && <span className="rounded-[3px] bg-sel px-1.5 text-[11px] text-muted">simulated</span>}
        <span className="text-[12.5px] text-muted">
          {matches.length} suggestion{matches.length === 1 ? '' : 's'}: a truck arriving where an order waits, so it need not return empty. A match is a suggestion for a person, never a booking or a tender.
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-5 pb-4">
          <p className="max-w-[120ch] text-[12.5px] text-muted">
            The carrier has to confirm the truck is free after delivery, fits the goods and is willing to take the order before anything is planned. Nothing here is recorded, tendered, booked or contacted.
            {k.workspace === 'sandbox' ? ' Practice figures here are simulated.' : ''}
          </p>
          {matches.slice(0, 6).map((m) => {
            const order = orders.get(m.orderId);
            const shipment = k.shipments.get(m.shipmentId);
            if (!order) return null;
            return (
              <div key={`${m.shipmentId}-${m.legSeq}-${m.orderId}`} className="rounded-[5px] border border-line bg-raise p-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-semibold">{PARTY[m.partyId]?.name ?? m.partyId}</span>
                  <span className="text-muted">
                    arriving at {LOC[m.place]?.name ?? m.place} {abs(m.arriveAt)} · order <span className="mono">{order.ref}</span> for {CLIENT[order.clientId]?.short ?? order.clientId}, {LOC[order.origin]?.name ?? order.origin} → {LOC[order.destination]?.name ?? order.destination}
                    {m.returnsHome ? ' · back towards where the truck came from' : ''}
                  </span>
                  <span className="ml-auto flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Btn kind="line" onClick={() => onOpenOrder(order.id)}>Open order {order.ref}</Btn>
                    {shipment && (
                      <Btn kind="line" onClick={() => ui.select(shipment.id)}>
                        Open shipment {shipment.plan.ref}
                      </Btn>
                    )}
                  </span>
                </div>
                <p className="tnum mt-1 text-[12.5px] text-muted">
                  Wait {m.waitH < 0.5 ? 'none' : dur(m.waitH * 3600_000)} · depart {abs(m.departAt)} · {dur(m.slackH * 3600_000)} in hand at departure (not a delivery promise) · loaded {km(m.loadedKm)} (estimate) · empty km avoided about {km(m.emptyKmAvoided)} (estimate from place distance)
                </p>
              </div>
            );
          })}
          {matches.length > 6 && <p className="text-[12px] text-muted">The 6 best suggestions of {matches.length}, return-home first.</p>}
        </div>
      )}
    </section>
  );
}

// ---------------- when to leave (#2310) ----------------
// Advice only: nothing here plans, dispatches, books, tenders or contacts anyone. Every time is
// an estimate (place-distance km at the timing's off-network speed, rest stops, an optional
// night rest, and waiting at a city edge for its no-entry hours); the trip planner's routed
// times may differ, and the carrier has to confirm a truck is free and fits.
function WhenToLeave({ orders, now, onOpenOrder }: { orders: Map<string, OrderState>; now: number; onOpenOrder: (id: string) => void }) {
  const k = useKernel();
  const [open, setOpen] = useState(true);
  const road = roadTimeSettings(k.events, k.workspace === 'live');
  const waiting = useMemo(() => [...orders.values()].filter((o) => o.status === 'Open').sort((a, b) => a.requiredAt - b.requiredAt), [orders]);
  // the soonest-required orders are the ones a departure decision is urgent for; advising every
  // waiting order on a large book would slow the screen for rows nobody can act on today
  const considered = waiting.slice(0, 50);
  const advised = useMemo(
    () =>
      considered
        .map((order) => ({ order, advice: departureAdvice(order, now, road.timing, road.windows) }))
        .filter((x): x is { order: OrderState; advice: NonNullable<ReturnType<typeof departureAdvice>> } => x.advice != null)
        .sort((a, b) => {
          const late = Number(b.advice.latestOnTime == null) - Number(a.advice.latestOnTime == null);
          if (late) return late;
          return (a.advice.latestOnTime?.departAt ?? a.advice.earliest.departAt) - (b.advice.latestOnTime?.departAt ?? b.advice.earliest.departAt);
        }),
    [considered, now, road],
  );
  if (!advised.length) return null;
  const noOnTime = advised.filter((x) => x.advice.latestOnTime == null).length;
  const leaveLater = advised.filter((x) => x.advice.leaveLaterSameArrival != null).length;
  const mins = (m: number) => dur(m * 6e4);
  return (
    <section className="border-b border-line bg-panel" aria-label="When to leave">
      <button className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-2.5 text-left hover:bg-hover" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Chevron open={open} className="self-center" />
        <span className="text-section font-semibold">When to leave</span>
        {k.workspace === 'sandbox' && <span className="rounded-[3px] bg-sel px-1.5 text-[11px] text-muted">simulated</span>}
        <span className="text-[12.5px] text-muted">
          Departure times for {advised.length} waiting order{advised.length === 1 ? '' : 's'} moved by road, estimated against driving, rest stops and city no-entry hours
          {leaveLater ? `; for ${leaveLater} leaving later arrives at the same time` : ''}
          {noOnTime ? `; ${noOnTime} cannot arrive by the required date` : ''}. Advice for a person, never a plan or a dispatch.
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-5 pb-4">
          <p className="max-w-[120ch] text-[12.5px] text-muted">
            Every time is an estimate: place-distance km driven at the road timing’s off-network speed, with rest stops, an optional night rest, and waiting at the destination’s city edge for its no-entry hours. The trip planner’s routed times may differ.
            {road.assumed ? ' Road speeds and rests are the assumed defaults until an admin sets them in Orders → Trips.' : ''} Nothing here is planned, dispatched, booked, tendered or contacted, and the carrier has to confirm a truck is free, fits the goods and is willing before anything is planned.
            {k.workspace === 'sandbox' ? ' Practice figures here are simulated.' : ''}
          </p>
          {advised.slice(0, 6).map(({ order, advice }) => {
            const chosen = advice.latestOnTime ?? advice.earliest;
            const later = advice.leaveLaterSameArrival;
            return (
              <div key={order.id} className="rounded-[5px] border border-line bg-raise p-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="mono font-semibold">{order.ref}</span>
                  <span className="text-muted">
                    for {CLIENT[order.clientId]?.short ?? order.clientId}, {LOC[order.origin]?.name ?? order.origin} → {LOC[order.destination]?.name ?? order.destination} · required {day(order.requiredAt)} · about {Math.round(advice.km).toLocaleString('en-IN')} km (estimate)
                  </span>
                  <span className="ml-auto">
                    <Btn kind="line" onClick={() => onOpenOrder(order.id)}>Tick order {order.ref}</Btn>
                  </span>
                </div>
                <p className="tnum mt-1 text-[12.5px] text-muted">
                  {advice.latestOnTime ? (
                    <>
                      Leave by <span className="font-semibold text-ink">{abs(advice.latestOnTime.departAt)}</span> to arrive {abs(advice.latestOnTime.arriveAt)}, {mins(advice.latestOnTime.slackMin)} in hand (estimate)
                    </>
                  ) : (
                    <>
                      <span className="font-semibold text-red">No departure arrives by the required date</span>: leaving at once ({abs(advice.earliest.departAt)}) arrives {abs(advice.earliest.arriveAt)}, {mins(advice.earliest.lateMin)} late (estimate)
                    </>
                  )}
                  {' · '}leaving at once arrives {abs(advice.earliest.arriveAt)}
                  {later
                    ? ` · leaving ${abs(later.departAt)} arrives at the same time, so leaving earlier only ${advice.earliest.waitMin > 0 ? `waits ${mins(advice.earliest.waitMin)} at the ${advice.earliest.waitForCity ?? 'destination'} city edge` : 'rests on the way'}`
                    : ''}
                </p>
                <p className="tnum mt-0.5 text-[12px] text-faint">
                  On the {advice.latestOnTime ? 'leave-by' : 'earliest'} departure: driving {mins(chosen.driveMin)}
                  {chosen.stopMin ? ` · rest stops ${mins(chosen.stopMin)}` : ''}
                  {chosen.restMin ? ` · night rest ${mins(chosen.restMin)}` : ''}
                  {chosen.waitMin ? ` · waiting for ${chosen.waitForCity ?? 'the destination'} no-entry hours to end ${mins(chosen.waitMin)}` : ' · no city-edge wait'} (estimates)
                </p>
              </div>
            );
          })}
          {(advised.length > 6 || waiting.length > considered.length) && (
            <p className="text-[12px] text-muted">
              {advised.length > 6 ? `The 6 with the least time in hand of ${advised.length} advised. ` : ''}
              {waiting.length > considered.length ? `Only the ${considered.length} soonest-required of ${waiting.length} waiting orders are advised here.` : ''}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------- street turns (#2314) ----------------
// Suggestions only: a match never books, tenders or contacts anyone. A real street turn
// happens where the import is unloaded, and the shipping line must approve reusing its
// container; whether the box is empty, clean, undamaged and cleared is not in the log.
function StreetTurns({ orders, now, onOpenOrder }: { orders: Map<string, OrderState>; now: number; onOpenOrder: (id: string) => void }) {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useState(true);
  const matches = useMemo(() => streetTurnMatches(k.shipments.values(), orders.values(), now), [k.shipments, orders, now]);
  if (!matches.length) return null;
  return (
    <section className="border-b border-line bg-panel" aria-label="Street turns for arriving containers">
      <button className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-2.5 text-left hover:bg-hover" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Chevron open={open} className="self-center" />
        <span className="text-section font-semibold">Street turns for arriving containers</span>
        {k.workspace === 'sandbox' && <span className="rounded-[3px] bg-sel px-1.5 text-[11px] text-muted">simulated</span>}
        <span className="text-[12.5px] text-muted">
          {matches.length} suggestion{matches.length === 1 ? '' : 's'}: an import box arriving where an export order waits, so the empty need not return to a depot. A match is a suggestion for a person, never a booking.
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-5 pb-4">
          <p className="max-w-[120ch] text-[12.5px] text-muted">
            A real street turn happens where the import is unloaded, and the shipping line must approve reusing its container before anything is planned. Whether the box is empty, clean, undamaged and cleared is not in the log, so a person has to check. Nothing here is recorded, tendered, booked or contacted.
            {k.workspace === 'sandbox' ? ' Practice figures here are simulated.' : ''}
          </p>
          {matches.slice(0, 6).map((m) => {
            const order = orders.get(m.orderId);
            const shipment = k.shipments.get(m.shipmentId);
            if (!order) return null;
            return (
              <div key={`${m.shipmentId}-${m.legSeq}-${m.orderId}`} className="rounded-[5px] border border-line bg-raise p-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-semibold">{PARTY[m.partyId]?.name ?? m.partyId}</span>
                  <span className="text-muted">
                    {m.equipment} box arriving at {LOC[m.place]?.name ?? m.place} {abs(m.arriveAt)} · order <span className="mono">{order.ref}</span> for {CLIENT[order.clientId]?.short ?? order.clientId}, {LOC[order.origin]?.name ?? order.origin} → {LOC[order.destination]?.name ?? order.destination}
                  </span>
                  <span className="ml-auto flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Btn kind="line" onClick={() => onOpenOrder(order.id)}>Open order {order.ref}</Btn>
                    {shipment && (
                      <Btn kind="line" onClick={() => ui.select(shipment.id)}>
                        Open shipment {shipment.plan.ref}
                      </Btn>
                    )}
                  </span>
                </div>
                <p className="tnum mt-1 text-[12.5px] text-muted">
                  Goods ready {abs(m.readyAt)} · box waits {m.waitH < 0.5 ? 'not at all' : dur(m.waitH * 3600_000)} · {dur(m.slackH * 3600_000)} in hand against the required date (not a promise) · {m.emptyMovesAvoided} empty moves avoided (counted: the depot return and the empty release a reuse skips)
                </p>
              </div>
            );
          })}
          {matches.length > 6 && <p className="text-[12px] text-muted">The 6 with the shortest wait for the goods, of {matches.length}.</p>}
        </div>
      )}
    </section>
  );
}

// ---------------- oversize readiness (#2321) ----------------
// Suggestions only: a flag never books, tenders or contacts anyone, and grants no permit and
// approves no route. Only orders whose planned mode is road are checked, only a known package
// size can flag (a guessed size is listed as not checked), and a piece may turn on the floor.
function OversizeFlags({ orders, onOpenOrder }: { orders: Map<string, OrderState>; onOpenOrder: (id: string) => void }) {
  const k = useKernel();
  const master = useProductMaster();
  const [open, setOpen] = useState(true);
  const [showUnchecked, setShowUnchecked] = useState<boolean | null>(null);
  const checks = useMemo(() => oversizeChecks(orders.values(), master), [orders, master]);
  const flagged = checks.filter((c) => c.piece != null);
  const unchecked = checks.filter((c) => c.piece == null && c.uncheckedSkus.length > 0);
  // when most waiting road orders are unchecked, that list starts collapsed so it does not
  // crowd the Orders screen; the count stays in the header either way
  const uncheckedOpen = showUnchecked ?? unchecked.length * 2 <= checks.length;
  if (!flagged.length && !unchecked.length) return null;
  const m = (v: number) => `${v.toFixed(2)} m`;
  return (
    <section className="border-b border-line bg-panel" aria-label="Oversize readiness">
      <button className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-2.5 text-left hover:bg-hover" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Chevron open={open} className="self-center" />
        <span className="text-section font-semibold">Oversize readiness</span>
        {k.workspace === 'sandbox' && <span className="rounded-[3px] bg-sel px-1.5 text-[11px] text-muted">simulated</span>}
        <span className="text-[12.5px] text-muted">
          {flagged.length} waiting road order{flagged.length === 1 ? '' : 's'} whose largest known package will not fit a standard truck
          {unchecked.length ? `; ${unchecked.length} more not checked, because a package size is a guess` : ''}. A flag is a suggestion for a person, never a booking.
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-5 pb-4">
          <p className="max-w-[120ch] text-[12.5px] text-muted">
            Only orders whose planned mode is road are checked, against the standard truck the load builder would book, and a piece may turn on the floor before it is called too long or too wide. Only a known package size can flag an order; a guessed size is listed as not checked, so no flag beside an unchecked item does not show the order fits. A flag grants no permit and approves no route: the carrier and the relevant authorities have to confirm the vehicle, the route, and any permits and escort the route requires. Nothing here is recorded, tendered, booked or contacted.
            {k.workspace === 'sandbox' ? ' Practice figures here are simulated.' : ''}
          </p>
          {flagged.slice(0, 6).map((c) => {
            const order = orders.get(c.orderId);
            const piece = c.piece!;
            if (!order) return null;
            return (
              <div key={c.orderId} className="rounded-[5px] border border-line bg-raise p-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="mono font-semibold">{order.ref}</span>
                  <span className="text-muted">
                    for {CLIENT[order.clientId]?.short ?? order.clientId}, {LOC[order.origin]?.name ?? order.origin} → {LOC[order.destination]?.name ?? order.destination} · required {day(order.requiredAt)}
                  </span>
                  <span className="ml-auto">
                    <Btn kind="line" onClick={() => onOpenOrder(order.id)}>Select order {order.ref}</Btn>
                  </span>
                </div>
                <p className="tnum mt-1 text-[12.5px] text-muted">
                  Largest known package {piece.sku} ({piece.description}) is {m(piece.pack.l)} × {m(piece.pack.w)} × {m(piece.pack.h)}
                  {piece.grossKg != null ? `, ${piece.grossKg.toLocaleString('en-IN')} kg gross` : ''} ({piece.basis === 'sample' ? 'sample size' : 'size on file'}), too {piece.breaks.join(', too ')} for a {piece.envelope}
                  {c.uncheckedSkus.length ? ` · also not checked: ${c.uncheckedSkus.join(', ')}` : ''}
                </p>
              </div>
            );
          })}
          {flagged.length > 6 && <p className="text-[12px] text-muted">The 6 soonest-required of {flagged.length} flagged orders.</p>}
          {unchecked.length > 0 && (
            <div>
              <button className="flex items-baseline gap-x-2 text-left text-[12px] text-muted hover:text-ink" onClick={() => setShowUnchecked(!uncheckedOpen)} aria-expanded={uncheckedOpen}>
                <Chevron open={uncheckedOpen} className="self-center" />
                <span>Not checked, because a package size is a guess ({unchecked.length})</span>
              </button>
              {uncheckedOpen && (
                <p className="mt-1 text-[12px] text-muted">
                  {unchecked.slice(0, 6).map((c) => `${orders.get(c.orderId)?.ref ?? c.orderId} (${c.uncheckedSkus.join(', ')})`).join(' · ')}
                  {unchecked.length > 6 ? ` and ${unchecked.length - 6} more` : ''}. A guessed size is never guessed into a flag.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------- consolidation finder ----------------
function Consolidations({ onPlan }: { onPlan: (orders: OrderState[]) => void }) {
  const k = useKernel();
  const [open, setOpen] = useState(true);
  // recompute when orders change; the clock moving a few minutes does not change a grouping worth showing
  const agreed = useAgreed();
  const groups = useMemo(() => findConsolidations(k.orders.values(), k.cards, Date.now(), agreed), [k.orders, k.cards, agreed]);
  if (!groups.length) return null;
  const priced = groups.filter((g) => !g.noRate).length;
  const total = groups.reduce((a, g) => a + g.savingInr, 0);
  const co2 = groups.reduce((a, g) => a + g.co2SavedKg, 0);
  return (
    <section className="border-b border-line bg-panel" aria-label="Could travel together">
      <button className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-2.5 text-left hover:bg-hover" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Chevron open={open} className="self-center" />
        <span className="text-section font-semibold">Could travel together</span>
        <span className="text-[12.5px] text-muted">
          {groups.length} group{groups.length === 1 ? '' : 's'} of open orders, {priced ? `about ${inr(total)} cheaper` : 'fewer trucks or containers'}{co2 > 0 ? ` and ${fmtKg(co2)} CO2e less` : ''} than moving each on its own{priced ? (k.canSimulate ? ', at the best-ranked quotes' : ', at agreed rates') : ''}.{priced < groups.length ? ` For ${groups.length - priced} no saving is known, because an agreed rate is missing.` : ''} Nothing is merged until you plan it.
        </span>
      </button>
      {open && (
        <div className="space-y-2 px-5 pb-4">
          {groups.slice(0, 6).map((g) => (
            <Group key={g.key} g={g} onPlan={() => onPlan(g.members.map((m) => m.order))} />
          ))}
          {groups.length > 6 && <p className="text-[12px] text-muted">The 6 largest savings of {groups.length}.</p>}
          <p className="max-w-[120ch] text-[12px] text-muted">
            Orders for the same client on the same origin and destination, ready within {WINDOW_D} days of each other. The group starts when its last order is ready; an order that would then miss its required date is left out. CO2e saved assumes a truck or container emits about the same full or not, so a unit taken off a leg saves its whole trip (intensities taken at {Math.round(REFERENCE_FILL * 100)}% fill); a bigger unit replacing two small ones can save money without saving CO2e. {k.canSimulate && 'Rates here are sample figures.'}
          </p>
        </div>
      )}
    </section>
  );
}

function Group({ g, onPlan }: { g: Candidate; onPlan: () => void }) {
  const k = useKernel();
  // how the group sits in the box (#128): whether it fits the units the saving was priced on
  const master = useProductMaster();
  const fit = useMemo(() => (g.together.mode === 'air' ? null : combineFit(g, master)), [g, master]);
  const fill = (v: number) => (
    <div className="flex items-center gap-1.5">
      <div className="h-2 w-16 overflow-hidden rounded-[2px] bg-line2">
        <div className={cx('h-full', v > 0.95 ? 'bg-amber' : 'bg-ink/70')} style={{ width: `${Math.min(100, v * 100)}%` }} />
      </div>
      <span className="tnum">{Math.round(v * 100)}%</span>
    </div>
  );
  const sep = new Map<string, number>();
  for (const e of g.separately) sep.set(e.label.replace(/^\d+ × /, ''), (sep.get(e.label.replace(/^\d+ × /, '')) ?? 0) + (e.mode === 'air' ? 1 : e.count));
  return (
    <div className="rounded-[5px] border border-line bg-raise p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold">{CLIENT[g.clientId]?.short ?? g.clientId}</span>
        <span className="text-muted">
          {LOC[g.origin]?.name} → {LOC[g.destination]?.name} · {g.members.length} orders · {Math.round(g.weightKg).toLocaleString('en-IN')} kg · {g.volumeCbm.toFixed(1)} cbm
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          {g.noRate ? <span className="text-amber">saves {g.unitsSaved} {g.together.mode === 'ocean' ? 'container' : 'truck'}{g.unitsSaved === 1 ? '' : 's'}</span> : <span className="tnum font-semibold text-ok">saves {inr(g.savingInr)}</span>}
          {g.co2SavedKg > 0 && <span className="tnum text-[12.5px] text-muted">{fmtKg(g.co2SavedKg)} CO2e</span>}
          <Btn kind="solid" disabled={!k.canWrite} onClick={onPlan}>
            Plan as one load
          </Btn>
        </span>
      </div>
      <div className="mt-2 grid gap-x-6 gap-y-1 text-[12.5px] md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div>
          <div>
            Together: <span className="font-medium">{g.together.label}</span> <span className="text-muted">instead of {[...sep].map(([l, n]) => `${n} × ${l}`).join(' + ')}</span>
          </div>
          {g.together.mode !== 'air' && (
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
              <span className="flex items-center gap-1.5">Volume used {fill(g.together.utilVol)}</span>
              <span className="flex items-center gap-1.5">Weight used {fill(g.together.utilWt)}</span>
            </div>
          )}
          {fit && (
            <div className={cx('mt-1 text-[12px]', fit.fitsAsPriced ? 'text-muted' : 'text-amber')}>
              {fit.fitsAsPriced ? `Packs into the ${g.together.label}${g.noRate ? '' : ' as priced'}` : `Packs into ${fit.together.units.length} × ${g.together.type}, not the ${g.together.count} ${g.noRate ? 'planned, so fewer are saved' : 'priced, so the saving is overstated'}`}{g.noRate ? '' : ` · ${inr(fit.perPieceTogether)} a package together, ${inr(fit.perPieceSeparately)} separately`}
            </div>
          )}
          <div className="mt-1 text-[12px] text-muted">
            {g.noRate ? (g.costTogether ? `${inr(g.costTogether)} as one load at the agreed rate. Not every order has an agreed rate on its own, so the saving isn’t known` : 'No carrier has an agreed rate for the shared load, so no cost is shown') : `${inr(g.costTogether)} as one load, ${inr(g.costSeparately)} separately`} · pickup {abs(g.startAt)} · delivery {abs(g.delivery)}
          </div>
        </div>
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="text-muted">
              <th className="px-1.5 py-0.5 text-left font-medium">Order</th>
              <th className="px-1.5 py-0.5 text-right font-medium">Weight</th>
              <th className="px-1.5 py-0.5 text-right font-medium">Waits</th>
              <th className="px-1.5 py-0.5 text-right font-medium">Against required date</th>
            </tr>
          </thead>
          <tbody>
            {g.members.map((m) => (
              <tr key={m.order.id} className="border-t border-line2">
                <td className="mono px-1.5 py-0.5">{m.order.ref}</td>
                <td className="tnum px-1.5 py-0.5 text-right">{Math.round(m.order.weightKg).toLocaleString('en-IN')} kg</td>
                <td className="tnum px-1.5 py-0.5 text-right">{m.waitH < 0.5 ? '—' : dur(m.waitH * 3600_000)}</td>
                <td className={cx('tnum px-1.5 py-0.5 text-right', m.spareH < 12 && 'text-amber')}>{dur(m.spareH * 3600_000)} to spare</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {g.left.length > 0 && (
        <p className="mt-1.5 text-[12px] text-muted">
          Left out: {g.left.map((l) => `${l.order.ref} (would miss its required date by ${dur(l.lateH * 3600_000)} if it waited)`).join('; ')}.
        </p>
      )}
    </div>
  );
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const dialog = useDialog(onClose); // focus stays inside, Escape closes, focus returns (#347)
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/30 p-4 pt-[6vh]" onClick={onClose}>
      <div className={cx('rounded-[6px] border border-line bg-raise shadow-2xl', wide ? 'w-[min(820px,96vw)]' : 'w-[min(600px,96vw)]')} onClick={(e) => e.stopPropagation()} ref={dialog} tabIndex={-1} aria-modal="true" role="dialog" aria-label={title}>
        <div className="flex items-center border-b border-line px-4 py-3">
          <div className="flex-1 text-[14px] font-semibold">{title}</div>
          <button onClick={onClose} className="px-2 text-muted hover:text-ink" aria-label="Close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function PlanDialog({ orders, onClose, onDone }: { orders: OrderState[]; onClose: () => void; onDone: (id: string) => void }) {
  const k = useKernel();
  const lanes = lanesFor(orders[0].origin, orders[0].destination, orders[0].clientId);
  const [laneId, setLaneId] = useState(lanes[0]?.id ?? '');
  const [simulated, setSimulated] = useState(true);
  const [autopilot, setAutopilot] = useState(false);
  const [busy, setBusy] = useState(false);
  const wt = orders.reduce((a, o) => a + o.weightKg, 0);
  const vol = orders.reduce((a, o) => a + o.volumeCbm, 0);
  const eq = laneId ? buildEquipment(laneId, wt, vol) : null;
  const startAt = Math.max(Date.now() + 2 * 3600_000, ...orders.map((o) => o.readyAt));
  const delivery = laneId ? startAt + laneDuration(laneId) : 0;
  const required = Math.min(...orders.map((o) => o.requiredAt));
  const fake = (ids: OrderState[]): LoadState | null => {
    if (!laneId) return null;
    const w = ids.reduce((a, o) => a + o.weightKg, 0);
    const v = ids.reduce((a, o) => a + o.volumeCbm, 0);
    const lane = laneById(laneId);
    return { id: 'x', ref: '', clientId: ids[0].clientId, orderIds: ids.map((o) => o.id), laneId, equipment: buildEquipment(laneId, w, v), startAt, simulated, autopilot, createdAt: 0, createdBy: '', status: 'Planning', legs: (lane?.legs ?? []).map((l, i) => ({ seq: i + 1, mode: l.mode, from: l.from, to: l.to, tenders: [] })), weightKg: w, volumeCbm: v, plannedDelivery: delivery, requiredAt: required, costInr: 0 };
  };
  const together = fake(orders);
  const agreed = useAgreed();
  const price = together && loadPrice(together, k.cards, agreed);
  const cost = price?.inr ?? 0;
  const singles = orders.length > 1 && laneId ? orders.map((o) => loadPrice(fake([o])!, k.cards, agreed)) : [];
  // a saving is only shown when every load on both sides of it has a price
  const separate = singles.length && !price?.open.length && singles.every((x) => !x.open.length) ? singles.reduce((a, x) => a + x.inr, 0) : cost;

  return (
    <Modal title={`Plan a load · ${CLIENT[orders[0].clientId]?.short} · ${orders.length} order${orders.length > 1 ? 's' : ''}`} onClose={onClose}>
      <div className="space-y-3 p-4">
        {!lanes.length ? (
          <>
            <p className="text-red">No lane is set up for {LOC[orders[0].origin]?.name} → {LOC[orders[0].destination]?.name}.</p>
            <NoLanesNote />
          </>
        ) : (
          <>
            <label className="block text-[12.5px] text-muted">
              Route
              <select value={laneId} onChange={(e) => setLaneId(e.target.value)} className="mt-0.5 block h-8 w-full rounded-[4px] border border-line bg-raise px-1.5 text-[13px] text-ink">
                {lanes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label} · {l.legs.map((x) => MODE_LABEL[x.mode]).join(' + ')}
                  </option>
                ))}
              </select>
            </label>
            {eq && (
              <div className="rounded-[4px] border border-line bg-panel p-3">
                <div className="flex items-baseline justify-between">
                  <span className="font-semibold">{eq.label}</span>
                  <span className="tnum text-[12px] text-muted">
                    {Math.round(wt).toLocaleString('en-IN')} kg · {vol.toFixed(1)} cbm
                  </span>
                </div>
                {eq.mode !== 'air' && (
                  <div className="mt-2 space-y-1 text-[12px]">
                    {[
                      ['Volume used', eq.utilVol],
                      ['Weight used', eq.utilWt],
                    ].map(([l, v]) => (
                      <div key={l as string} className="grid grid-cols-[90px_minmax(0,1fr)_40px] items-center gap-2">
                        <span className="text-muted">{l}</span>
                        <div className="h-2 overflow-hidden rounded-[2px] bg-line2">
                          <div className={cx('h-full', (v as number) > 0.95 ? 'bg-amber' : 'bg-ink/70')} style={{ width: `${Math.min(100, (v as number) * 100)}%` }} />
                        </div>
                        <span className="tnum text-right">{Math.round((v as number) * 100)}%</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <dl className="grid grid-cols-[150px_minmax(0,1fr)] gap-y-1 text-[12.5px]">
              <dt className="text-muted">Pickup from</dt>
              <dd className="tnum">{abs(startAt)}</dd>
              <dt className="text-muted">Planned delivery</dt>
              <dd className="tnum">
                {abs(delivery)}{' '}
                {delivery > required ? <span className="font-semibold text-red">· {dur(delivery - required)} after the required date</span> : <span className="text-ok">· {dur(required - delivery)} to spare</span>}
              </dd>
              <dt className="text-muted">Estimated cost</dt>
              <dd className="tnum">
                {price?.open.length ? <span className="text-amber">No carrier has an agreed rate for {price.open.length === together!.legs.length ? 'this load' : `leg ${price.open.join(', ')}`} yet. You can enter one once the load is planned.</span> : `${inr(cost)} at ${k.canSimulate ? 'the best-ranked quotes' : 'agreed rates'}${price?.practice ? ', practice prices' : ''}`}
                {orders.length > 1 && separate > cost && <span className="text-ok"> · saves {inr(separate - cost)} versus moving them separately</span>}
              </dd>
            </dl>
            <label className="flex items-start gap-2 text-[12.5px]">
              <input type="checkbox" checked={simulated && k.canSimulate} disabled={!k.canSimulate} onChange={(e) => setSimulated(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--ink)]" />
              <span>
                Simulated carriers
                <span className="block text-muted">Carriers answer tenders by themselves, and once booked the shipment moves in the simulator. Turn off to record real carrier answers.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-[12.5px]">
              <input type="checkbox" checked={autopilot && k.canSimulate} disabled={!k.canSimulate} title={k.canSimulate ? undefined : 'In Live, a person sends each tender'} onChange={(e) => setAutopilot(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--ink)]" />
              <span>
                Autopilot
                <span className="block text-muted">Tenders the top-ranked carrier on each leg, moves to the next one on a rejection or expiry, and books once every leg is covered. It goes only as far as the limits for booking alone (Carrier desk) and its record allow; otherwise each step waits for a person. Runs while someone has the OS open.</span>
              </span>
            </label>
          </>
        )}
      </div>
      <div className="flex gap-2 border-t border-line px-4 py-2.5">
        <Btn
          kind="solid"
          disabled={!laneId || busy}
          onClick={async () => {
            setBusy(true);
            try {
              onDone(await k.planLoad(orders.map((o) => o.id), laneId, { simulated, autopilot }));
            } finally {
              setBusy(false);
            }
          }}
        >
          {autopilot && k.canSimulate ? 'Plan with autopilot' : 'Plan load'}
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </div>
    </Modal>
  );
}

function NewOrder({ onClose }: { onClose: () => void }) {
  const k = useKernel();
  // the places some lane starts or ends at, from the lane book of this workspace
  const ends = laneEnds();
  const endpoints = LOCATIONS.filter((l) => ends.has(l.id));
  const first = allLanes().find((l) => laneFrom(l) === 'CNSHA') ?? allLanes()[0];
  const [f, setF] = useState({ ref: '', clientId: CLIENTS[0]?.id ?? '', origin: first ? laneFrom(first) : '', destination: first ? laneTo(first) : '', ready: '', required: '', incoterm: 'FOB', desc: '', qty: '100', weight: '5000', volume: '20' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lane = lanesFor(f.origin, f.destination, f.clientId)[0];
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const field = 'mt-0.5 block h-8 w-full rounded-[4px] border border-line bg-raise px-2 text-[16px] text-ink sm:text-[13px]';
  return (
    <Modal title="New order" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!lane) return setErr('There is no lane for that origin and destination yet.');
          const readyAt = parseWhen(f.ready.replace('T', ' ').replace(' ', 'T'), LOC[f.origin].tz);
          const requiredAt = parseWhen(f.required, LOC[f.destination].tz);
          if (!f.ref.trim()) return setErr('Add the PO number.');
          if (!readyAt || !requiredAt) return setErr('Add both dates.');
          if (requiredAt <= readyAt) return setErr('Required date must be after the ready date.');
          const w = Number(f.weight), v = Number(f.volume), q = Number(f.qty);
          if (!(w > 0) || !(v > 0)) return setErr('Weight and volume must be positive numbers.');
          setBusy(true);
          try {
            const o: Order = { id: `O${hash(`${f.ref}:${Date.now()}`).slice(0, 9).toUpperCase()}`, ref: f.ref.trim(), clientId: f.clientId, origin: f.origin, destination: f.destination, readyAt, requiredAt: requiredAt + 18 * 3600_000, incoterm: f.incoterm, lines: [{ sku: '', description: f.desc || 'General cargo', qty: q || 1, weightKg: w, volumeCbm: v }], weightKg: w, volumeCbm: v };
            await k.createOrders([o], 'manual');
            onClose();
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid grid-cols-2 gap-3 p-4 text-[12.5px] text-muted">
          <label>PO number<input className={field} value={f.ref} onChange={(e) => set({ ref: e.target.value })} placeholder="PO-KES-123456" /></label>
          <label>Client<select className={field} value={f.clientId} onChange={(e) => set({ clientId: e.target.value })}>{CLIENTS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Origin<select className={field} value={f.origin} onChange={(e) => set({ origin: e.target.value })}>{endpoints.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <label>Destination<select className={field} value={f.destination} onChange={(e) => set({ destination: e.target.value })}>{endpoints.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
          <div className={cx('col-span-2 text-[12px]', lane ? 'text-muted' : 'text-amber')}>{lane ? `Lane: ${lane.label} (${lane.legs.map((x) => MODE_LABEL[x.mode]).join(' + ')})` : !allLanes().length ? <NoLanesNote /> : 'No lane between these two places for this client yet.'}</div>
          <label>Ready (origin local time)<input type="datetime-local" className={field} value={f.ready} onChange={(e) => set({ ready: e.target.value })} required /></label>
          <label>Required by (date)<input type="date" className={field} value={f.required} onChange={(e) => set({ required: e.target.value })} required /></label>
          <label className="col-span-2">Goods<input className={field} value={f.desc} onChange={(e) => set({ desc: e.target.value })} placeholder="Description" /></label>
          <label>Quantity<input className={field} inputMode="numeric" value={f.qty} onChange={(e) => set({ qty: e.target.value })} /></label>
          <label>Incoterm<select className={field} value={f.incoterm} onChange={(e) => set({ incoterm: e.target.value })}>{['EXW', 'FCA', 'FOB', 'CPT', 'CIF', 'DAP', 'DDP'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Weight (kg)<input className={field} inputMode="decimal" value={f.weight} onChange={(e) => set({ weight: e.target.value })} /></label>
          <label>Volume (cbm)<input className={field} inputMode="decimal" value={f.volume} onChange={(e) => set({ volume: e.target.value })} /></label>
        </div>
        {err && <div className="px-4 pb-2 text-red">{err}</div>}
        <div className="flex gap-2 border-t border-line px-4 py-2.5">
          <Btn kind="solid" type="submit" disabled={busy}>Create order</Btn>
          <Btn onClick={onClose}>Cancel</Btn>
        </div>
      </form>
    </Modal>
  );
}

function ImportOrders({ onClose }: { onClose: () => void }) {
  const k = useKernel();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => {
    if (!text.trim()) return null;
    const rows = parseCsv(text, true);
    const r = readOrders(rows, guessMapping(orderTable(rows).headers, 'orders'), k.orders);
    return { orders: r.orders, errors: r.errors.map((e) => (e.row > 1 ? `row ${e.row}: ${e.msg}` : e.msg)) };
  }, [text, k.orders]);

  const sample = () => {
    const os = sampleOrders(5, Date.now(), newBatchSeed(k.orders.size, 5, 0), practiceShipperPlanning({ canSimulate: k.canSimulate, kind: k.teamKind }));
    const iso = (t: number, tz: string) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value]));
      return `${p.day}-${p.month}-${p.year} ${p.hour}:${p.minute}`;
    };
    const lines = [ORDER_CSV_HEADERS];
    for (const o of os) for (const l of o.lines) lines.push([o.ref, CLIENT[o.clientId].short, LOC[o.origin].code, LOC[o.destination].code, iso(o.readyAt, LOC[o.origin].tz), iso(o.requiredAt, LOC[o.destination].tz).slice(0, 10), o.incoterm, l.sku, `"${l.description}"`, l.qty, l.weightKg, l.volumeCbm].join(','));
    setText(lines.join('\n'));
  };

  return (
    <Modal title="Import orders" onClose={onClose} wide>
      <div className="space-y-2 p-4">
        <p className="text-[12.5px] text-muted">
          Paste CSV, or choose a file. One row per order line; rows with the same PO become one order. Columns: <span className="mono text-[11.5px]">{ORDER_CSV_HEADERS}</span>
        </p>
        <div className="flex gap-2">
          <label className="inline-flex h-7 cursor-pointer items-center rounded-[4px] border border-line bg-raise px-2.5 text-[12.5px] font-medium hover:bg-hover">
            Choose file
            <input type="file" accept=".csv,.txt" className="sr-only" onChange={async (e) => e.target.files?.[0] && setText(await e.target.files[0].text())} />
          </label>
          <Btn onClick={sample}>Fill with a sample</Btn>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} className="mono w-full rounded-[4px] border border-line bg-raise p-2 text-[16px] sm:text-[11.5px]" aria-label="CSV" />
        {parsed && (
          <div className="text-[12.5px]">
            <span className="font-medium">{parsed.orders.length} orders ready.</span>
            {parsed.errors.length > 0 && <div className="mt-1 max-h-32 overflow-y-auto">{parsed.errors.map((e) => (
              <div key={e} className="text-red">{e}</div>
            ))}</div>}
          </div>
        )}
      </div>
      <div className="flex gap-2 border-t border-line px-4 py-2.5">
        <Btn kind="solid" disabled={!parsed?.orders.length || busy} onClick={async () => { setBusy(true); try { await k.createOrders(parsed!.orders, 'csv'); onClose(); } finally { setBusy(false); } }}>
          Create {parsed?.orders.length ?? 0} orders
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </div>
    </Modal>
  );
}

// ---------------- loads & tenders ----------------
const LOAD_TONE: Record<string, string> = { Planning: 'text-ai', Tendering: 'text-amber', Covered: 'text-ok', Booked: 'text-ok', Cancelled: 'text-faint' };

function Loads({ open, setOpen }: { open: string | null; setOpen: (id: string | null) => void }) {
  const k = useKernel();
  const [show, setShow] = useState<'active' | 'all'>('active');
  const moving = [...k.loads.values()].filter((l) => l.status !== 'Booked' && l.status !== 'Cancelled').length;
  const list = [...k.loads.values()].filter((l) => (show === 'active' ? l.status !== 'Booked' && l.status !== 'Cancelled' : true)).sort((a, b) => b.createdAt - a.createdAt);
  useEffect(() => {
    if ((!open || !k.loads.has(open)) && list.length) setOpen(list[0].id);
  }, [open, list, k.loads, setOpen]);
  const sel = open ? k.loads.get(open) : undefined;
  return (
    <div className="flex h-full min-h-0 flex-col max-lg:h-auto">
      <PageHead title={moving ? `${moving} load${moving === 1 ? '' : 's'} to tender and book` : 'No load to tender or book'} sub="Offer each leg to carriers, then book the load to make it a tracked shipment." />
    <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col border-r border-line">
        <div className="flex gap-1 border-b border-line px-5 py-1.5">
          {(['active', 'all'] as const).map((v) => (
            <button key={v} onClick={() => setShow(v)} className={cx('h-6 rounded-[3px] px-2 text-[12px]', show === v ? 'bg-sel font-medium' : 'text-muted hover:bg-hover')}>
              {v === 'active' ? 'Being planned' : 'All loads'}
            </button>
          ))}
        </div>
        <ul className="scroll-y min-h-0 flex-1">
          {list.map((l) => (
            <li key={l.id}>
              <button onClick={() => setOpen(l.id)} className={cx('w-full border-b border-line2 px-5 py-2 text-left', open === l.id ? 'bg-sel' : 'hover:bg-hover')}>
                <div className="flex items-center gap-2">
                  <span className="mono font-medium">{l.ref}</span>
                  <span className={cx('text-[12px]', LOAD_TONE[l.status])}>{l.status}</span>
                  {l.autopilot && l.status !== 'Booked' && l.status !== 'Cancelled' && <span className="rounded-[3px] bg-aibg px-1 text-[10.5px] text-ai">autopilot</span>}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
                  {CLIENT[l.clientId]?.short} · {profileLabel(l.laneId)}
                </div>
                <div className="mt-1 flex gap-1">
                  {l.legs.map((g) => (
                    <span key={g.seq} title={`Leg ${g.seq}: ${g.accepted ? `covered by ${PARTY[g.accepted.partyId]?.name}` : g.live ? `waiting on ${PARTY[g.live.partyId]?.name}` : 'not covered'}`} className={cx('flex h-5 items-center gap-1 rounded-[3px] px-1.5 text-[11px]', g.accepted ? 'bg-okbg text-ok' : g.live ? 'bg-amberbg text-amber' : 'bg-sel text-muted')}>
                      <ModeIcon m={g.mode} />
                    </span>
                  ))}
                </div>
              </button>
            </li>
          ))}
          {!list.length && <li className="px-5 py-6 text-muted">No loads being planned. Select open orders and plan a load.</li>}
        </ul>
      </div>
      <div className="min-h-0">{sel ? <LoadPanel key={sel.id} load={sel} /> : <Empty title="No load selected" />}</div>
    </div>
    </div>
  );
}

function LoadPanel({ load }: { load: LoadState }) {
  const k = useKernel();
  const ui = useUi();
  const [w, setW] = useState<Weights>(activeWeights());
  const [carbonPrice, setCarbonPriceState] = useState<number>(() => {
    try {
      return Math.max(0, Number(localStorage.getItem('fourpl.carbonPrice')) || 0);
    } catch {
      return 0;
    }
  });
  const setCarbonPrice = (v: number) => {
    setCarbonPriceState(v);
    try {
      localStorage.setItem('fourpl.carbonPrice', String(v));
    } catch {
      /* ignore */
    }
  };
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const live = load.status !== 'Booked' && load.status !== 'Cancelled';
  const os = load.orderIds.map((id) => k.orders.get(id)).filter(Boolean) as OrderState[];
  const agreed = useAgreed();
  const price = useMemo(() => loadPrice(load, k.cards, agreed), [load, k.cards, agreed]);
  const late = load.plannedDelivery > load.requiredAt;
  // the autopilot is held to the Carrier desk's limits and record (#1209)
  const holds = useMemo(() => {
    const open = load.autopilot && load.status !== 'Booked' && load.status !== 'Cancelled' ? load.legs.find((g) => !g.accepted && !g.live) : undefined;
    if (!open && load.status !== 'Covered') return [];
    if (!load.autopilot) return [];
    const r = open && nextToTender(load, open.seq, k.cards, k.blockedCarriers, legOffers(load, open.seq, k.cards, agreed).ranked);
    if (open && !r) return [`No carrier left to ask on leg ${open.seq} has an agreed rate.`];
    return autopilotWaits(load, r ? { legSeq: open!.seq, rateInr: r.rateInr, partyId: r.partyId } : null, { events: k.events, loads: k.loads, shipments: k.shipments, now: Date.now() });
  }, [load, k.events, k.loads, k.shipments, k.cards, k.blockedCarriers, agreed]);
  const run = async (f: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await f();
      if (done) setMsg(done);
    } catch (e) {
      setMsg((e as Error)?.message || 'That didn’t work.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scroll-y h-full">
      <div className="border-b border-line bg-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mono text-[15px] font-semibold">{load.ref}</h2>
          <span className={LOAD_TONE[load.status]}>{load.status}</span>
          {load.simulated && <span className="rounded-[3px] bg-sel px-1.5 text-[11px] text-muted">simulated carriers</span>}
          {load.autopilot && <span className="rounded-[3px] bg-aibg px-1.5 text-[11px] text-ai">autopilot</span>}
        </div>
        <div className="mt-0.5 text-muted">
          {CLIENT[load.clientId]?.name} · {profileLabel(load.laneId)} · {load.equipment.label} · {Math.round(load.weightKg).toLocaleString('en-IN')} kg · {load.volumeCbm.toFixed(1)} cbm
        </div>
        <div className="mt-0.5 text-[12.5px] text-muted">Orders: {os.map((o) => o.ref).join(', ')}</div>
      </div>
      {holds.length > 0 && (
        <p role="note" aria-label="Autopilot" className="border-b border-line bg-amberbg px-4 py-2 text-small text-amber">
          Autopilot is waiting for a person: {load.status === 'Covered' ? 'book this load below' : 'send the tender below'}. {holds.join(' ')}
        </p>
      )}
      <div className="grid grid-cols-3 border-b border-line">
        <div className="border-r border-line px-4 py-2">
          <div className="text-[11.5px] text-muted">Pickup</div>
          <div className="tnum font-medium">{abs(load.startAt)}</div>
        </div>
        <div className="border-r border-line px-4 py-2">
          <div className="text-[11.5px] text-muted">{load.shipmentId ? 'Predicted delivery' : 'Planned delivery'}</div>
          <div className={cx('tnum font-medium', late && 'text-red')}>{abs(load.plannedDelivery)}</div>
          <div className="text-[11.5px] text-muted">required {day(load.requiredAt)}</div>
        </div>
        <div className="px-4 py-2">
          <div className="text-[11.5px] text-muted">{price.formula.length ? 'Cost agreed so far' : load.legs.every((l) => l.accepted) ? 'Agreed cost' : load.live ? 'Cost at agreed rates' : 'Cost at best quotes'}</div>
          {price.open.length + price.formula.length < load.legs.length && <div className="tnum font-medium">{inr(price.inr)}</div>}
          {price.open.length > 0 && <div className="text-[11.5px] text-amber">{price.open.length === load.legs.length ? 'No agreed rate' : `without leg ${price.open.join(', ')}: no agreed rate`}</div>}
          {price.formula.length > 0 && <div className="text-[11.5px] text-amber">{`leg ${price.formula.join(', ')}: a formula price, not agreed`}</div>}
        </div>
      </div>

      {live && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-2 text-[12px]">
          <span className="text-muted">Ranking weights</span>
          {(
            [
              ['cost', 'Cost'],
              ['onTime', 'On-time'],
              ['accept', 'Acceptance'],
            ] as [keyof Weights, string][]
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-1.5">
              {label}
              <input type="range" min={0} max={1} step={0.05} value={w[key]} onChange={(e) => setW({ ...w, [key]: Number(e.target.value) })} className="w-20 accent-[var(--ink)]" />
              <span className="tnum w-8">{Math.round((w[key] / (w.cost + w.onTime + w.accept || 1)) * 100)}%</span>
            </label>
          ))}
          <label className="flex items-center gap-1.5" title="An internal carbon price: each carrier's emissions are costed at this rate and added to its rate when ranking">
            Carbon price ₹/t CO2e
            <input type="number" min={0} step={500} placeholder={String(CARBON_PRICE_DEFAULT)} value={carbonPrice || ''} onChange={(e) => setCarbonPrice(Math.max(0, Number(e.target.value) || 0))} className="h-6 w-[76px] rounded-[4px] border border-line bg-raise px-1.5 text-[12px]" />
            <span className="text-muted">{carbonPrice ? 'priced into cost' : 'shown, not priced'}</span>
          </label>
        </div>
      )}

      {k.canSimulate && k.workspace === 'sandbox' && load.simulated && load.status === 'Booked' && load.legs.some(l => l.mode === 'road') && <RoadPracticeDocuments key={load.id} load={load} />}

      {load.legs.map((leg) => (
        <LegTender key={leg.seq} load={load} legSeq={leg.seq} weights={w} carbonPrice={carbonPrice} disabled={busy || !live || !k.canWrite} run={run} />
      ))}

      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
        {load.status === 'Booked' && load.shipmentId ? (
          <>
            <span className="text-ok">Booked.</span>
            <Btn kind="line" onClick={() => ui.select(load.shipmentId!)}>
              Open shipment
            </Btn>
          </>
        ) : load.status === 'Cancelled' ? (
          <span className="text-muted">Cancelled. Its orders are open again.</span>
        ) : (
          <>
            <Btn kind="solid" disabled={busy || load.status !== 'Covered' || !k.canWrite} onClick={() => run(() => k.bookLoad(load), 'Booked: the shipment is now in the control tower.')} title={load.status !== 'Covered' ? 'Every leg needs an accepted tender first' : undefined}>
              Book shipment
            </Btn>
            <Btn disabled={busy || !k.canWrite} onClick={() => run(() => k.cancelLoad(load))}>
              Cancel load
            </Btn>
            <span className="text-[12px] text-muted">{load.status === 'Covered' ? 'Every leg is covered.' : `${load.legs.filter((l) => l.accepted).length} of ${load.legs.length} legs covered.`}</span>
          </>
        )}
        {msg && <span className="text-[12.5px]">{msg}</span>}
      </div>
    </div>
  );
}

function tenderText(load: LoadState, leg: { seq: number; mode: string; from: string; to: string }, t: TenderState, os: OrderState[]) {
  return {
    subject: `Freight tender ${load.ref} · leg ${leg.seq} · ${LOC[leg.from]?.name} to ${LOC[leg.to]?.name} · reply by ${abs(t.expiresAt)}`,
    body: `Dear ${PARTY[t.partyId]?.name} team,

We would like to offer you the following load.

Load: ${load.ref} (leg ${leg.seq})
Route: ${LOC[leg.from]?.name} (${LOC[leg.from]?.code}) to ${LOC[leg.to]?.name} (${LOC[leg.to]?.code})
Mode: ${leg.mode}
Equipment: ${load.equipment.label}
Cargo: ${Math.round(load.weightKg).toLocaleString('en-IN')} kg, ${load.volumeCbm.toFixed(1)} cbm, ${os.map((o) => o.lines.map((l) => l.description).join(', ')).join('; ')}
Ready for pickup: ${abs(load.startAt)}
${t.card ? `Agreed rate: ${exactMoney(t.rate, t.ccy)}, as in our rate card v${t.card.version}, excluding GST` : `Offered rate: ${exactMoney(t.rate, t.ccy)} all-in, excluding GST`}

Please confirm acceptance or decline by ${abs(t.expiresAt)}. After that time the offer lapses and the load moves to the next carrier.

Regards,
[Your name]`,
  };
}

function LegTender({ load, legSeq, weights, carbonPrice, disabled, run }: { load: LoadState; legSeq: number; weights: Weights; carbonPrice: number; disabled: boolean; run: (f: () => Promise<unknown>, done?: string) => Promise<void> }) {
  const k = useKernel();
  const leg = load.legs.find((l) => l.seq === legSeq)!;
  const agreed = useAgreed();
  const offers = useMemo(() => legOffers(load, legSeq, k.cards, agreed, weights, carbonPrice), [load, legSeq, k.cards, agreed, weights, carbonPrice]);
  const ranked = offers.ranked;
  const minCo2 = Math.min(...ranked.map((r) => r.co2Kg));
  // the comparison chart (#1078): open on the first leg that still needs a carrier, a button on the others
  const [compare, setCompare] = useState(() => !disabled && load.legs.find((l) => !l.accepted && !l.live)?.seq === legSeq);
  const [limits, setLimits] = useState<Limits>({});
  const compareRows = useMemo(() => rowsFromLeg(ranked, k.cards), [ranked, k.cards]);
  const out = new Set(compareRows.filter((r) => judge(r, limits).out.length).map((r) => r.id));
  const openCarrier = (id: string) => {
    const tr = document.getElementById(`carrier-row-${load.id}-${legSeq}-${id}`);
    tr?.scrollIntoView({ block: 'center' });
    (tr?.querySelector<HTMLElement>('button') ?? tr)?.focus({ preventScroll: true });
  };
  const byParty = new Map(leg.tenders.map((t) => [t.partyId, t]));
  // carriers asked at a typed rate, by a bid, or before a card changed: they stay in view with their answer
  const others = [...byParty.values()].filter((t) => !ranked.some((r) => r.partyId === t.partyId));
  const noRate = offers.noRate.filter((x) => !['sent', 'accepted'].includes(byParty.get(x.partyId)?.status ?? ''));
  const [replyFor, setReplyFor] = useState<TenderState | null>(null);
  const [mailFor, setMailFor] = useState<TenderState | null>(null);
  const live = leg.live;
  const tenderState = (t: TenderState) => (
    <div>
      <span className={cx(t.status === 'accepted' ? 'text-ok' : t.status === 'sent' ? 'text-amber' : 'text-red')}>
        {t.status === 'sent' ? `Sent · lapses ${rel(t.expiresAt, k.now)}` : t.status[0].toUpperCase() + t.status.slice(1)}
      </span>
      {t.reason && <div className="text-[11px] text-muted">{t.reason}</div>}
      {t.priced === 'typed' && <div className="text-[11px] text-muted">Price typed by {k.nameOf(t.sentBy)}, {abs(t.sentAt)}</div>}
      {t.settled && (
        <div className="text-[11px] text-muted">
          Price {t.settled.was.rate === t.rate && t.settled.was.ccy === t.ccy ? 'confirmed' : `replaced (it was ${fmtMoney(t.settled.was.rate, t.settled.was.ccy)}, from a formula)`} by {k.nameOf(t.settled.by)}, {abs(t.settled.at)}
        </div>
      )}
      {t.vehicle && (
        <div className="text-[11px] text-muted">
          Vehicle {t.vehicle}
          {t.driverPhone ? ` · driver ${t.driverPhone}` : ''}
          {t.via === 'link' ? ' · from the carrier link' : ''}
        </div>
      )}
      {t.status === 'sent' && !disabled && (
        <div className="mt-0.5 flex flex-wrap gap-1">
          <button className="rounded-[3px] px-1 text-[11.5px] text-ok hover:bg-okbg" onClick={() => run(() => k.respondTender(t, 'accepted', undefined, 'manual'))}>
            Accepted
          </button>
          <button className="rounded-[3px] px-1 text-[11.5px] text-red hover:bg-redbg" onClick={() => run(() => k.respondTender(t, 'rejected', 'Declined', 'manual'))}>
            Declined
          </button>
          <button className="rounded-[3px] px-1 text-[11.5px] text-ai hover:bg-aibg" onClick={() => setReplyFor(t)}>
            Paste reply
          </button>
          {!t.formula && (
            <button className="rounded-[3px] px-1 text-[11.5px] text-ai hover:bg-aibg" onClick={() => setMailFor(t)}>
              Email
            </button>
          )}
          <button className="rounded-[3px] px-1 text-[11.5px] text-muted hover:bg-hover" onClick={() => run(() => k.withdrawTender(t))}>
            Withdraw
          </button>
          {!t.formula && <TenderLink load={load} tender={t} orders={os} />}
        </div>
      )}
      {t.status === 'accepted' && !disabled && (
        <button className="mt-0.5 rounded-[3px] px-1 text-[11.5px] text-muted hover:bg-hover" onClick={() => run(() => k.withdrawTender(t))}>
          Release
        </button>
      )}
    </div>
  );
  const os = load.orderIds.map((id) => k.orders.get(id)).filter(Boolean) as OrderState[];
  const next = ranked.find((r) => !byParty.has(r.partyId) && !k.blockedCarriers.has(r.partyId));

  return (
    <section className="border-b border-line px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <ModeIcon m={leg.mode} />
        <span className="font-semibold">
          Leg {leg.seq} · {MODE_LABEL[leg.mode]} · {LOC[leg.from]?.name} → {LOC[leg.to]?.name}
        </span>
        {leg.accepted ? (
          <span className="rounded-[3px] bg-okbg px-1.5 text-[11.5px] text-ok">Covered by {PARTY[leg.accepted.partyId]?.name}</span>
        ) : live ? (
          <span className="rounded-[3px] bg-amberbg px-1.5 text-[11.5px] text-amber">
            Waiting on {PARTY[live.partyId]?.name} · lapses {rel(live.expiresAt, k.now)}
          </span>
        ) : (
          <span className="rounded-[3px] bg-sel px-1.5 text-[11.5px] text-muted">Not covered</span>
        )}
        <span className="text-[11.5px] text-faint">reply window {TENDER_WINDOW_H[leg.mode]}h</span>
        {ranked.length > 1 && (
          <span className="ml-auto">
            <Btn onClick={() => (setCompare(!compare), setLimits({}))}>{compare ? 'Hide the comparison' : 'Compare carriers'}</Btn>
          </span>
        )}
      </div>
      {compare && ranked.length > 1 && <BidCompare label={`Compare the carriers for leg ${leg.seq}`} rows={compareRows} limits={limits} setLimits={setLimits} onOpen={openCarrier} priceOf="for this leg" note={compareRows.some((r) => r.onTime) && 'The ranking pulls a short record towards an average (“ranked at” in the table), so its order can differ from the plain count here.'} />}
      {offers.basis === 'practice' && <p className="mt-1 text-[12px] text-amber">Practice prices, made up. No carrier has an agreed rate on this leg.</p>}
      {ranked.length > 0 && <table className="mt-2 w-full text-[12.5px]">
        <thead>
          <tr className="text-left text-[11px] text-muted">
            <th className="py-1 pr-2 font-medium">#</th>
            <th className="py-1 pr-2 font-medium">Carrier</th>
            <th className="py-1 pr-2 text-right font-medium">Rate</th>
            <th className="py-1 pr-2 text-right font-medium">₹</th>
            <th className="py-1 pr-2 text-right font-medium">Transit</th>
            <th className="py-1 pr-2 text-right font-medium">CO2e</th>
            <th className="py-1 pr-2 text-right font-medium">On-time</th>
            <th className="py-1 pr-2 text-right font-medium">Accepts</th>
            <th className="py-1 pr-2 text-right font-medium">Score</th>
            <th className="py-1 font-medium">Tender</th>
          </tr>
        </thead>
        <tbody>
          {ranked.map((r: Ranked) => {
            const t = byParty.get(r.partyId);
            return (
              <tr key={r.partyId} id={`carrier-row-${load.id}-${legSeq}-${r.partyId}`} tabIndex={-1} className={cx('border-t border-line2 align-top', out.has(r.partyId) && 'text-faint', t?.status === 'accepted' && 'bg-okbg')}>
                <td className="tnum py-1 pr-2 text-muted">{r.rank}</td>
                <td className="py-1 pr-2">
                  {PARTY[r.partyId]?.name}
                  <div className="text-[11px] text-faint">{r.basis}</div>
                  {k.blockedCarriers.has(r.partyId) && <div className="text-[11px] text-red">Blocked: {k.blockedCarriers.get(r.partyId)!.why}</div>}
                </td>
                <td className="tnum whitespace-nowrap py-1 pr-2 text-right">{fmtMoney(r.rate, r.ccy)}</td>
                <td className="tnum whitespace-nowrap py-1 pr-2 text-right text-muted">{inr(r.rateInr)}</td>
                <td className="tnum whitespace-nowrap py-1 pr-2 text-right">{dur(r.transitH * 3600_000)}</td>
                <td className="tnum whitespace-nowrap py-1 pr-2 text-right" title={r.carbonInr ? `Costed at ${inr(r.carbonInr)} and added to the rate for ranking` : 'Well-to-wheel, this leg with this carrier'}>
                  {fmtKg(r.co2Kg)}
                  {r.co2Kg === minCo2 && ranked.length > 1 && <span className="ml-1 text-ok">lowest</span>}
                  {r.carbonInr > 0 && <div className="text-[11px] text-faint">+{inr(r.carbonInr)}</div>}
                </td>
                <td className="tnum py-1 pr-2 text-right" title={`${r.legsSeen} completed legs seen`}>
                  {recordText(onTimeRecord(k.cards.get(r.partyId)))}
                  <div className="whitespace-nowrap text-[11px] text-faint">ranked at {Math.round(r.onTimePct * 100)}%</div>
                </td>
                <td className="tnum py-1 pr-2 text-right" title={`${acceptRecord(k.cards.get(r.partyId)).n} tenders answered or expired`}>
                  {recordText(acceptRecord(k.cards.get(r.partyId)))}
                  <div className="whitespace-nowrap text-[11px] text-faint">ranked at {Math.round(r.acceptPct * 100)}%</div>
                </td>
                <td className="tnum py-1 pr-2 text-right font-medium">{(r.score * 100).toFixed(0)}</td>
                <td className="py-1">
                  {t ? (
                    tenderState(t)
                  ) : !leg.accepted && !live && !disabled && r === next ? (
                    <Btn kind="line" onClick={() => run(() => k.sendTender(load, legSeq, r))}>
                      Send tender
                    </Btn>
                  ) : k.blockedCarriers.has(r.partyId) ? (
                    <span className="text-[11.5px] text-muted">Network → Partners</span>
                  ) : !leg.accepted && !live && !disabled ? (
                    <button className="text-[11.5px] text-muted hover:text-ink" onClick={() => run(() => k.sendTender(load, legSeq, r))}>
                      Tender out of order
                    </button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>}
      {leg.tenders.filter((t) => t.formula && (t.status === 'accepted' || t.status === 'sent')).map((t) => (
        <FormulaPrice key={t.id} t={t} disabled={!k.canWrite} run={run} />
      ))}
      {others.length > 0 && (
        <ul className="mt-2 space-y-1 text-[12.5px]" aria-label={`Asked at another price for leg ${leg.seq}`}>
          {others.map((t) => (
            <li key={t.id} className="flex flex-wrap items-start gap-x-3">
              <span>
                {PARTY[t.partyId]?.name} at <span className="tnum">{fmtMoney(t.rate, t.ccy)}</span>
              </span>
              {tenderState(t)}
            </li>
          ))}
        </ul>
      )}
      {(noRate.length > 0 || offers.basis === 'none') && !leg.accepted && <NoRateList load={load} legSeq={legSeq} none={offers.basis === 'none'} rows={noRate} disabled={disabled || !!live} run={run} />}
      {!leg.accepted && !live && !next && ranked.length > 0 && <p className="mt-1 text-[12.5px] text-red">Every carrier on this leg has been tried. Release an earlier rejection by re-tendering out of order, or change the route.</p>}
      {replyFor && <ReplyDialog t={replyFor} load={load} onClose={() => setReplyFor(null)} />}
      {mailFor && <TenderMail t={mailFor} {...tenderText(load, leg, mailFor, os)} onClose={() => setMailFor(null)} />}
    </section>
  );
}

/** Carriers on record with no agreed rate for a leg. No price is filled in: a person types the one the carrier gave (#1499). */
function NoRateList({ load, legSeq, none, rows, disabled, run }: { load: LoadState; legSeq: number; none: boolean; rows: NoRate[]; disabled: boolean; run: (f: () => Promise<unknown>, done?: string) => Promise<void> }) {
  const k = useKernel();
  const [rates, setRates] = useState<Record<string, number | undefined>>({});
  const [ccy, setCcy] = useState<Ccy>('INR');
  const listOf = (rows: NoRate[], label: string) => (
    <ul className="mt-1 space-y-1.5" aria-label={label}>
      {rows.map((x) => {
        const name = PARTY[x.partyId]?.name ?? x.partyId;
        const rate = rates[x.partyId] ?? 0;
        const blocked = k.blockedCarriers.get(x.partyId);
        return (
          <li key={x.partyId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="min-w-[180px] flex-1">
              {name}
              <span className="block text-[11.5px] text-muted">{blocked ? `Blocked: ${blocked.why}` : x.why}</span>
            </span>
            {!disabled && !blocked && (
              <span className="flex items-center gap-1.5">
                <NumberBox optional value={rates[x.partyId]} onValue={(v) => setRates({ ...rates, [x.partyId]: v })} placeholder="Rate" aria-label={`Rate from ${name}`} className="h-8 w-[112px] rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body" />
                <select value={ccy} onChange={(e) => setCcy(e.target.value as Ccy)} aria-label={`Currency for ${name}`} className="h-8 rounded-control border border-line bg-raise px-1">
                  {(['INR', 'USD', 'EUR'] as const).map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <Btn kind="line" disabled={!(rate > 0)} onClick={() => run(() => k.sendTender(load, legSeq, typedOffer(load, legSeq, x.partyId, rate, ccy, k.cards)))}>
                  Send tender
                </Btn>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
  // Live: the carriers that come with the app are not the team's, so they are kept apart and closed (#1513)
  const own = rows.filter((x) => !x.listed);
  const listed = rows.filter((x) => x.listed);
  const list = (
    <>
      {own.length > 0 && listOf(own, `No agreed rate for leg ${legSeq}`)}
      {listed.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-muted">
            {listed.length} well-known carrier{listed.length === 1 ? '' : 's'} your team has not added
          </summary>
          <p className="mt-1 text-[11.5px] text-muted">These names come with the app. Use one only if you work with it.</p>
          {listOf(listed, `Carriers your team has not added, leg ${legSeq}`)}
        </details>
      )}
    </>
  );
  if (!none)
    return (
      <details className="mt-2 text-[12.5px]">
        <summary className="cursor-pointer text-muted">
          {rows.length} other carrier{rows.length === 1 ? ' has' : 's have'} no agreed rate for this leg
        </summary>
        {list}
      </details>
    );
  return (
    <div className="mt-2 text-[12.5px]">
      <p className="text-amber">No carrier has an agreed rate for this leg, so no price is filled in. {own.length ? 'Type the rate a carrier gives you, or ask for bids in Analytics, under Tenders.' : `You have added no ${MODE_LABEL[load.legs.find((l) => l.seq === legSeq)!.mode].toLowerCase()} carrier yet. Add one in Network, Master data, or its rate card in Freight audit.`}</p>
      {rows.length > 0 && list}
    </div>
  );
}

/** A tender sent in Live before made-up prices were stopped (#1513). It stays on record; its price counts as agreed only once a person says so. */
function FormulaPrice({ t, disabled, run }: { t: TenderState; disabled: boolean; run: (f: () => Promise<unknown>, done?: string) => Promise<void> }) {
  const k = useKernel();
  const [rate, setRate] = useState<number | undefined>(undefined);
  const [ccy, setCcy] = useState<Ccy>(t.ccy);
  const name = PARTY[t.partyId]?.name ?? t.partyId;
  const settle = (r: number, c: Ccy) => run(() => k.record({ type: 'TENDER_PRICE_SET', tenderId: t.id, loadId: t.loadId, rate: r, ccy: c, rateInr: Math.round(toInr(r, c)) }, 'tenderprice', `${t.id}:${Date.now()}`), 'The agreed price is on record.');
  return (
    <div role="note" aria-label="Price from a formula" className="mt-2 rounded-card border border-amber/50 bg-amberbg px-3 py-2 text-[12.5px]">
      <p className="text-amber">
        {name} was offered {fmtMoney(t.rate, t.ccy)}. That price came from a formula in the app, not from an agreement. It is left out of the agreed cost, the invoice check and any new dispute letter.
      </p>
      {t.status === 'sent' ? (
        <p className="mt-1">Withdraw it, then offer the leg again at a price you type.</p>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Btn kind="line" disabled={disabled} onClick={() => settle(t.rate, t.ccy)}>
            {name} agreed to {fmtMoney(t.rate, t.ccy)}
          </Btn>
          <span className="text-muted">or the price agreed was</span>
          <NumberBox optional value={rate} onValue={setRate} aria-label="Price agreed" placeholder="Price" className="h-8 w-[112px] rounded-control border border-line bg-raise px-2 text-[16px] sm:text-body" />
          <select value={ccy} onChange={(e) => setCcy(e.target.value as Ccy)} aria-label="Currency of the price agreed" className="h-8 rounded-control border border-line bg-raise px-1.5">
            {(['INR', 'USD', 'EUR'] as const).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <Btn kind="line" disabled={disabled || !(rate != null && rate > 0)} onClick={() => settle(rate!, ccy)}>
            Use this price
          </Btn>
        </div>
      )}
    </div>
  );
}

function TenderMail({ t, subject: s0, body: b0, onClose }: { t: TenderState; subject: string; body: string; onClose: () => void }) {
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState(s0);
  const [body, setBody] = useState(b0);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; msg: string; url?: string } | null>(null);
  const recips = to.split(/[,;\s]+/).filter(Boolean);
  const valid = recips.length > 0 && recips.every((r) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r));
  const field = 'w-full rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[13px]';
  return (
    <Modal title={`Tender email to ${PARTY[t.partyId]?.name}`} onClose={onClose} wide>
      <div className="space-y-2 p-4">
        <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="To: carrier booking desk email" className={cx(field, 'h-8')} aria-label="To" />
        <input value={subject} onChange={(e) => setSubject(e.target.value)} className={cx(field, 'h-8 font-medium')} aria-label="Subject" />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={14} className={cx(field, 'py-2')} aria-label="Body" />
        {res && (
          <div className={res.ok ? 'text-ok' : 'text-red'}>
            {res.msg}{' '}
            {res.url && (
              <a href={res.url} target="_blank" rel="noreferrer" className="underline">
                Open draft
              </a>
            )}
          </div>
        )}
        <p className="text-[12px] text-muted">Saved to your Gmail drafts for you to send. When the carrier replies, use “Paste reply” to record the answer.</p>
      </div>
      <div className="flex gap-2 border-t border-line px-4 py-2.5">
        <Btn
          kind="solid"
          disabled={!valid || busy || !connectorsHere()}
          title={!connectorsHere() ? GMAIL_ONLY_IN_CLAUDE : undefined}
          onClick={async () => {
            setBusy(true);
            try {
              const d = await gmailCreateDraft(recips, subject, body);
              setRes({ ok: true, msg: 'Saved to your Gmail drafts.', url: d.viewUrl });
            } catch (e) {
              setRes({ ok: false, msg: e instanceof AiError ? e.message : 'Saving failed; check Gmail before trying again.' });
            } finally {
              setBusy(false);
            }
          }}
        >
          Save to Gmail drafts
        </Btn>
        <Btn kind="line" onClick={() => navigator.clipboard?.writeText(`Subject: ${subject}\n\n${body}`).then(() => setRes({ ok: true, msg: 'Copied.' })).catch(() => setRes({ ok: false, msg: 'Copy was blocked; select and copy the text.' }))}>
          Copy
        </Btn>
        <Btn onClick={onClose}>Close</Btn>
      </div>
    </Modal>
  );
}

function ReplyDialog({ t, load, onClose }: { t: TenderState; load: LoadState; onClose: () => void }) {
  const k = useKernel();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Awaited<ReturnType<typeof classifyTenderReply>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={`Reply from ${PARTY[t.partyId]?.name}`} onClose={onClose}>
      <div className="space-y-2 p-4">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder="Paste the carrier's reply (email, WhatsApp, anything)" className="w-full rounded-[4px] border border-line bg-raise p-2 text-[16px] sm:text-[13px]" aria-label="Reply" />
        <div className="flex gap-2">
          <Btn
            kind="ai"
            disabled={busy || text.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              setErr(null);
              try {
                setR(await classifyTenderReply(text, { carrier: PARTY[t.partyId]?.name ?? t.partyId, loadRef: load.ref, rate: exactMoney(t.rate, t.ccy) }));
              } catch (e) {
                setR(ruleClassifyTenderReply(text));
                setErr(`${e instanceof AiError ? e.message : 'Reading the reply failed.'} Rule-read instead, from the wording only.`);
              } finally {
                setBusy(false);
              }
            }}
          >
            Read with Claude
          </Btn>
          <Btn kind="line" disabled={busy || text.trim().length < 3} onClick={() => { setR(ruleClassifyTenderReply(text)); setErr(null); }}>
            Read without Claude
          </Btn>
        </div>
        {err && <div className="text-red">{err}</div>}
        {r && (
          <div className="rounded-[4px] border border-line bg-panel p-3 text-[12.5px]">
            <div>
              <span className={cx('font-semibold', r.response === 'accepted' ? 'text-ok' : r.response === 'rejected' ? 'text-red' : 'text-amber')}>{r.response === 'unclear' ? 'Unclear' : r.response === 'accepted' ? 'Accepts' : 'Declines'}</span> · {Math.round(r.confidence * 100)}% sure
            </div>
            {r.reason && <div className="text-muted">{r.reason}</div>}
            {r.counterRate && <div className="text-amber">Counter-offer: {r.counterRate}. Record it as declined, then re-tender at a new rate if you agree.</div>}
          </div>
        )}
      </div>
      <div className="flex gap-2 border-t border-line px-4 py-2.5">
        <Btn kind="solid" disabled={!r || r.response === 'unclear' || busy || !k.canWrite} onClick={async () => { await k.respondTender(t, r!.response as 'accepted' | 'rejected', r!.counterRate ? `${r!.reason} (counter ${r!.counterRate})` : r!.reason, 'email'); onClose(); }}>
          {r?.response === 'accepted' ? 'Record acceptance' : r?.response === 'rejected' ? 'Record decline' : 'Record'}
        </Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </div>
    </Modal>
  );
}

// ---------------- carriers ----------------
function Carriers() {
  const k = useKernel();
  const rows = PARTIES.map((p) => ({ p, s: k.cards.get(p.id)!, onTime: onTimeRecord(k.cards.get(p.id)), accepts: acceptRecord(k.cards.get(p.id)) })).sort((a, b) => a.p.kind.localeCompare(b.p.kind) || (b.onTime.value ?? -1) - (a.onTime.value ?? -1));
  return (
    <div className="scroll-y h-full">
      <PageHead
        title="Carrier scorecards"
        sub={
          <Intro className="" more="A leg is on time if its final milestone lands within the mode’s grace: ocean 24 hours, air 6, road 4. A tender that expires counts as declined. The range under a rate is where the true one likely lies. The tender ranking starts each carrier from an assumed 82% on time and 80% acceptance and moves as evidence builds, so one bad week doesn’t sink a carrier: its “ranked at” figures differ from these.">
            How each carrier has performed, from the event log. These records feed the tender ranking.
          </Intro>
        }
      />
      <div className="max-w-[1040px] px-5 pb-6 pt-1">
        <table className="mt-3 w-full text-[12.5px]">
          <thead>
            <tr className="text-left text-[11.5px] text-muted">
              {['Carrier', 'Mode', 'Data feed', 'Legs done', 'On time', 'Avg delay', 'Tenders', 'Acceptance'].map((h, i) => (
                <th key={h} className={cx('border-b border-line py-1.5 pr-3 font-medium', i >= 3 && 'text-right')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, s, onTime, accepts }) => (
              <tr key={p.id} className="border-b border-line2">
                <td className="py-1.5 pr-3 font-medium">{p.name}</td>
                <td className="py-1.5 pr-3">
                  <span className="inline-flex items-center gap-1 text-muted">
                    <ModeIcon m={p.kind} /> {MODE_LABEL[p.kind]}
                  </span>
                </td>
                <td className="py-1.5 pr-3 text-muted">{p.feed}</td>
                <td className="tnum py-1.5 pr-3 text-right">{s.legs}</td>
                <td className="py-1.5 pr-3 text-right">
                  <span className="inline-flex items-center gap-2">
                    {onTime.value != null && (
                      <span className="hidden h-1.5 w-16 overflow-hidden rounded-[2px] bg-line2 sm:inline-block">
                        <span className={cx('block h-full', onTime.value < 0.7 ? 'bg-red' : onTime.value < 0.85 ? 'bg-amber' : 'bg-ok')} style={{ width: `${onTime.value * 100}%` }} />
                      </span>
                    )}
                    <span className="tnum w-9">{recordText(onTime)}</span>
                  </span>
                  <div className="tnum whitespace-nowrap text-[11px] text-muted">{recordRange(onTime)}</div>
                </td>
                <td className="tnum py-1.5 pr-3 text-right">{s.legs ? dur(s.avgDelayH * 3600_000) : '—'}</td>
                <td className="tnum py-1.5 pr-3 text-right">{s.tenders}</td>
                <td className="tnum py-1.5 pr-3 text-right">
                  {recordText(accepts)}
                  <div className="whitespace-nowrap text-[11px] text-muted">{recordRange(accepts)}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
