// Orders → Trips (#388): multi-drop road trips for one client's open orders leaving one site on a day. The plan
// runs in a background worker (kernel/trips.ts); a person approves each trip, which becomes a load (LOAD_PLANNED,
// the truck as its equipment, and TRIP_APPROVED with the stop order), and its 3D loading plan puts the last stop's
// goods in first. Each trip prints as a trip sheet for the driver.
import { lazy, Suspense, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import { laneById, lanesFor } from '@/kernel/lanes';
import { PRACTICE_PLANTS, practiceShipperPlanning } from '@/kernel/practiceshipper';
import { practiceTrips } from '@/kernel/practicetrips';
import { runTask } from '@/kernel/workers';
import { DEFAULT_TRIP_SETTINGS, type Trip, type TripPlan } from '@/kernel/trips';
import type { OrderState } from '@/kernel/orders';
import { Btn, cx, Intro, PageHead } from './bits';
import { TripTimeline } from './TripTimeline';
import { abs } from './format';
import { DEFAULT_ROAD_TIMING, filterWindows, noEntryErrors, partsText, roadTimeSettings, sampleNoEntry, SIZE_LABEL, timingErrors, timingNote, type NoEntry, type RoadTiming, type TruckSize, type WindowQueue } from '@/kernel/roadtime';
import { CLASS_NAMES } from '@/kernel/roads';

// the trip's route on a map (#705): MapLibre and the basemap load only when it is opened
const TripMap = lazy(() => import('./TripMap'));

const IST = 5.5 * 36e5;
const D = 864e5;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px]';
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const pctOf = (x: number) => `${Math.round(x * 100)}%`;
/** a date input's value for a moment, by the date in India */
const dateValue = (t: number) => new Date(t + IST).toISOString().slice(0, 10);
const dayStart = (v: string) => Date.parse(`${v}T00:00:00Z`) - IST;
/** a road-only lane from the site to a destination, for this client */
const roadLane = (from: string, to: string, clientId: string) => lanesFor(from, to, clientId).find((l) => l.legs.every((g) => g.mode === 'road'));

function print(el: HTMLElement | null) {
  if (!el) return;
  el.setAttribute('data-print-sheet', '');
  document.body.classList.add('print-sheet');
  const done = () => {
    document.body.classList.remove('print-sheet');
    el.removeAttribute('data-print-sheet');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  try {
    window.print();
  } catch {
    done();
  }
}

function TripCard({ t, n, plan, orders, clientId, onApproved, showMap, setShowMap }: { showMap: boolean; setShowMap: (v: boolean) => void; t: Trip; n: number; plan: TripPlan; orders: Map<string, OrderState>; clientId: string; onApproved: (loadId: string) => void }) {
  const k = useKernel();
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState('');
  const [el, setEl] = useState<HTMLElement | null>(null);
  const last = t.stops[t.stops.length - 1].destination;
  const lane = roadLane(plan.origin, last, clientId);
  const orderIds = t.stops.flatMap((s) => s.orderIds);
  const approve = async () => {
    if (!lane) return;
    setBusy('Approving…');
    try {
      const loadId = await k.planLoad(orderIds, lane.id, { simulated: k.workspace === 'sandbox', autopilot: false });
      const equipment = { mode: 'road' as const, type: t.truck.type, count: 1, utilVol: t.fillCbm, utilWt: t.fillKg, label: `1 × ${t.truck.type}` };
      await k.record({ type: 'LOAD_EQUIPMENT_SET', loadId, equipment, was: 'trip plan' }, 'orders', `${loadId}:trip-eq`);
      await k.record({ type: 'TRIP_APPROVED', loadId, origin: plan.origin, stops: t.stops.map((s) => ({ destination: s.destination, orderIds: s.orderIds })), truck: t.truck.type, km: t.km, departAt: plan.settings.departAt, serviceMin: plan.settings.serviceMin }, 'orders', `${loadId}:trip`);
      setDone(loadId);
      onApproved(loadId);
    } catch (e) {
      setBusy(String((e as Error)?.message ?? e));
      return;
    }
    setBusy('');
  };
  return (
    <div ref={setEl} id={`trip-card-${n}`} tabIndex={-1} className="mt-3 scroll-mt-3 rounded-card border border-line" data-testid="trip">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line2 px-3 py-1.5">
        <span className="font-semibold">Trip {n}</span>
        <span>{t.truck.type}</span>
        <span className="tnum text-muted">
          {Math.round(t.kg).toLocaleString('en-IN')} kg ({pctOf(t.fillKg)}) · {t.cbm} cbm ({pctOf(t.fillCbm)}) · {t.km.toLocaleString('en-IN')} km · {inr(t.costInr)}
        </span>
        <span className="text-muted">leaves {LOC[plan.origin]?.name ?? plan.origin} {abs(t.leaveAt)}</span>
        {t.parts && <span className="text-muted">{partsText(t.parts)}</span>}
        {t.lateStops > 0 && <span className="text-red">{t.lateStops} late stop{t.lateStops === 1 ? '' : 's'}</span>}
        <span className="ml-auto flex gap-2 print:hidden">
          <Btn kind="line" onClick={() => setShowMap(!showMap)}>
            {showMap ? 'Hide the map' : 'Show on a map'}
          </Btn>
          <Btn kind="line" onClick={() => print(el)}>
            Print trip sheet
          </Btn>
          <Btn kind="solid" disabled={!lane || !!busy || !!done || !k.canWrite} title={lane ? undefined : `No road lane from ${LOC[plan.origin]?.name} to ${LOC[last]?.name} in the lane book: add one in Network → Master data → Lanes to book this trip`} onClick={approve}>
            {done ? `Approved as ${k.loads.get(done)?.ref ?? 'a load'}` : 'Approve as a load'}
          </Btn>
        </span>
      </div>
      <div className="hidden px-3 pt-2 text-[13px] print:block">
        Trip sheet · {CLIENT[clientId]?.name ?? clientId} · {t.truck.type} · leaves {LOC[plan.origin]?.name} {abs(t.leaveAt)}
        {k.workspace === 'sandbox' && ' · practice data, simulated'}
      </div>
      <table className="w-full text-[12.5px]" aria-label={`Trip ${n} stops`}>
        <thead className="text-left text-[11.5px] text-muted">
          <tr>
            <th className="px-3 py-1 font-normal">Stop</th>
            <th className="font-normal">Place</th>
            <th className="font-normal">Orders</th>
            <th className="text-right font-normal">Drive</th>
            <th className="pl-3 font-normal">Arrives</th>
            <th className="font-normal">Needed by</th>
            {t.parts && <th className="font-normal print:hidden">How the time is made up (estimate)</th>}
            <th className="font-normal print:table-cell hidden">Signature</th>
          </tr>
        </thead>
        <tbody>
          {t.stops.map((s, i) => (
            <tr key={`${s.destination}${i}`} className="tnum border-t border-line2">
              <td className="px-3 py-1">{i + 1}</td>
              <td>{LOC[s.destination]?.name ?? s.destination}</td>
              <td>{s.orderIds.map((id) => orders.get(id)?.ref ?? id).join(', ')}</td>
              <td className="text-right">{s.kmFromPrev.toLocaleString('en-IN')} km</td>
              <td className={cx('pl-3', s.late && 'text-red')}>
                {abs(s.arriveAt)}
                {s.late ? ' (late)' : ''}
              </td>
              <td>{abs(s.dueAt)}</td>
              {s.parts && (
                <td className="print:hidden" data-testid="stop-parts">
                  {partsText(s.parts)}
                  {s.parts.waitFor && <span className="text-amber"> (reaches the city {abs(s.parts.reachAt)}, may enter from {abs(s.parts.waitFor.until)})</span>}
                </td>
              )}
              <td className="hidden print:table-cell">______________</td>
            </tr>
          ))}
        </tbody>
      </table>
      {showMap && (
        <div className="px-3 pt-2 print:hidden">
          <Suspense fallback={<div className="text-[12px] text-muted">Loading the map…</div>}>
            <TripMap stops={[plan.origin, ...t.stops.map((s) => s.destination)]} leaveAt={t.leaveAt} arrive={t.stops.map((s) => s.arriveAt)} serviceMin={plan.settings.serviceMin} />
          </Suspense>
        </div>
      )}
      <div className="px-3 py-1.5 text-[12px] text-muted print:hidden">
        Load last stop first: {[...t.stops].reverse().map((s) => LOC[s.destination]?.name ?? s.destination).join(', then ')}.{busy && <span className={busy.endsWith('…') ? '' : ' text-red'}> {busy}</span>}
      </div>
    </div>
  );
}

/** Multi-drop road trips for one client's open orders from one site on a day (#388). */
export function TripsView() {
  const k = useKernel();
  const now = Date.now();
  // open orders that can go by road from their origin: only these can be put on a truck trip
  const roadOrders = useMemo(() => [...k.orders.values()].filter((o) => o.status === 'Open' && roadLane(o.origin, o.destination, o.clientId)), [k.orders]);
  const sites = useMemo(() => [...new Set(roadOrders.map((o) => o.origin))].sort((a, b) => (LOC[a]?.name ?? a).localeCompare(LOC[b]?.name ?? b)), [roadOrders]);
  const [site, setSite] = useState('');
  const origin = site && sites.includes(site) ? site : (sites[0] ?? '');
  const clients = useMemo(() => [...new Set(roadOrders.filter((o) => o.origin === origin).map((o) => o.clientId))].sort(), [roadOrders, origin]);
  const [client, setClient] = useState('');
  const clientId = client && clients.includes(client) ? client : (clients[0] ?? '');
  const first = useMemo(() => Math.min(...roadOrders.filter((o) => o.origin === origin && o.clientId === clientId).map((o) => o.readyAt), Infinity), [roadOrders, origin, clientId]);
  const [date, setDate] = useState('');
  const dayValue = date || dateValue(Number.isFinite(first) ? Math.max(first, now) : now);
  const [departs, setDeparts] = useState('06:00');
  const road = roadTimeSettings(k.events, k.workspace === 'live');
  const [service, setService] = useState(String(DEFAULT_TRIP_SETTINGS.serviceMin));
  const dayEnd = dayStart(dayValue) + D;
  const picked = roadOrders.filter((o) => o.origin === origin && o.clientId === clientId && o.readyAt < dayEnd);
  const [plan, setPlan] = useState<TripPlan | null>(null);
  // the client the plan was made for: approving trips plans its orders, which can change the lists above
  const [planClient, setPlanClient] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [approved, setApproved] = useState<string[]>([]);
  // the trips whose map is open: a card's own button, or a truck or stop picked on the timeline
  const [maps, setMaps] = useState<ReadonlySet<number>>(new Set());
  const showMap = (i: number, v: boolean) => setMaps((m) => new Set(v ? [...m, i] : [...m].filter((x) => x !== i)));
  const openTrip = (i: number) => {
    showMap(i, true);
    const card = document.getElementById(`trip-card-${i + 1}`);
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  // a day of made-up orders with several drops, for practice (#1153): nothing is added until it is asked for
  const practise = async () => {
    const t = Date.now();
    const shipper = practiceShipperPlanning({ canSimulate: k.canSimulate, kind: k.teamKind });
    const p = practiceTrips(k.canSimulate, t, shipper ? PRACTICE_PLANTS[0].id : 'AUR', shipper ? `PO-${shipper.refPrefix}` : undefined);
    if (!p) return;
    setBusy(true);
    setErr('');
    try {
      const locations = p.locations.filter((l) => !LOC[l.id]);
      const lanes = p.lanes.filter((l) => !laneById(l.id));
      if (locations.length || lanes.length) await k.importReference({ locations, lanes }, 'Practice stores and lanes (made up)');
      if (!road.windows.some((w) => w.id === p.noEntry.id)) await k.record({ type: 'NO_ENTRY_SET', window: p.noEntry }, 'roadtime', `ne:${p.noEntry.id}:${t}`);
      const fresh = p.orders.filter((o) => !k.orders.has(o.id));
      if (fresh.length) await k.createOrders(fresh, 'sim');
      setSite(p.site);
      setClient(p.orders[0].clientId);
      setDate(dateValue(p.day));
      setPlan(null);
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  const canPractise = k.canWrite && k.can('REF_LOCATION_SET') && k.can('REF_LANE_SET') && k.can('NO_ENTRY_SET');
  const run = async () => {
    setBusy(true);
    setErr('');
    setApproved([]);
    setMaps(new Set());
    try {
      const [hh, mm] = departs.split(':').map(Number);
      const departAt = dayStart(dayValue) + ((hh || 0) * 60 + (mm || 0)) * 6e4;
      const ids = [origin, ...new Set(picked.map((o) => o.destination))];
      const points = ids.filter((id) => LOC[id]).map((id) => ({ id, lat: LOC[id].lat, lon: LOC[id].lon }));
      const trip = picked.map((o) => ({ id: o.id, ref: o.ref, destination: o.destination, weightKg: o.weightKg, volumeCbm: o.volumeCbm, readyAt: o.readyAt, requiredAt: o.requiredAt }));
      setPlanClient(clientId);
      setPlan(await runTask('planTrips', origin, trip, points, { departAt, speedKmh: DEFAULT_TRIP_SETTINGS.speedKmh, serviceMin: Math.max(0, Number(service) || 0), timing: road.timing, timingAssumed: road.assumed, noEntry: road.windows }));
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="scroll-y h-full text-body" aria-label="Trip planning">
      <PageHead
        title="Plan truck trips"
        sub={
          <>
            <Intro
              className=""
              more={
                <>
                  Trips are priced at the sample truck rates per km to the last stop (the empty run home is not priced), with {service} minutes at each stop. Arrival times come from the km on each class of road, rest stops, the night rest if set, and the waits for city no-entry hours (below). A stop is late when the truck reaches it after its orders are needed. Road km come from the road network shipped with the app (main roads from OpenStreetMap) where both ends are within 25 km of one; otherwise they are the straight line × 1.3, and the plan says which.
                </>
              }
            >
              Which of a client’s open road orders share a truck, in what stop order. Prices use sample rates and arrival times are estimates. Nothing is booked until a person approves a trip, which makes it a load.
            </Intro>
            {k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: these orders are simulated.</div>}
          </>
        }
      >
        {k.canSimulate && (
          <Btn kind="line" disabled={busy || !canPractise} title={canPractise ? 'Nine made-up orders from Pune for eight practice stores tomorrow, with made-up no-entry hours in Mumbai' : 'Practice stores and lanes need admin access'} onClick={() => void practise()}>
            Add a practice delivery day
          </Btn>
        )}
      </PageHead>
      <div className="px-5 pb-6 pt-1">
      {!sites.length ? (
        <p className="mt-3 text-muted">No open orders can go by road from their site. Orders on a lane with only road legs show here.</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-[12px] text-muted">
            From
            <select className={cx(input, 'mt-0.5 block')} value={origin} onChange={(e) => (setSite(e.target.value), setPlan(null))}>
              {sites.map((s) => (
                <option key={s} value={s}>
                  {LOC[s]?.name ?? s}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[12px] text-muted">
            Client
            <select className={cx(input, 'mt-0.5 block')} value={clientId} onChange={(e) => (setClient(e.target.value), setPlan(null))}>
              {clients.map((c) => (
                <option key={c} value={c}>
                  {CLIENT[c]?.short ?? c}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[12px] text-muted">
            Day
            <input type="date" className={cx(input, 'mt-0.5 block')} value={dayValue} onChange={(e) => (setDate(e.target.value), setPlan(null))} />
          </label>
          <label className="text-[12px] text-muted">
            Trucks leave
            <input type="time" className={cx(input, 'mt-0.5 block')} value={departs} onChange={(e) => setDeparts(e.target.value)} />
          </label>
          <label className="text-[12px] text-muted">
            Minutes a stop
            <input className={cx(input, 'tnum mt-0.5 block w-16')} inputMode="numeric" value={service} onChange={(e) => setService(e.target.value)} />
          </label>
          <Btn busy={!!busy} kind="solid" disabled={!picked.length || busy} onClick={run}>
            {busy ? 'Planning…' : `Plan trips for ${picked.length} order${picked.length === 1 ? '' : 's'}`}
          </Btn>
          <span className="self-center text-[12px] text-muted">Orders ready by the end of the day, times in India.</span>
        </div>
      )}
      <RoadTimePanel />
      {err && <p className="mt-2 text-red">{err}</p>}
      {plan && (
        <div className="mt-3">
          <p data-testid="trip-summary">
            <span className="font-medium">
              {plan.trips.length} truck{plan.trips.length === 1 ? '' : 's'} instead of {plan.baseline.trucks}
            </span>{' '}
            (one per order): {inr(plan.costInr)} against {inr(plan.baseline.costInr)}, {plan.km.toLocaleString('en-IN')} km against {plan.baseline.km.toLocaleString('en-IN')}, {plan.lateStops} late stop{plan.lateStops === 1 ? '' : 's'} against {plan.baseline.lateStops}.{' '}
            <span className="text-muted">{plan.method === 'exact' ? 'The best split of these orders into trips, found exactly.' : 'Found by joining trips where it saves money and then improving them; not proven the best.'}</span>
          </p>
          <p className="text-[12px] text-muted" data-testid="trip-distances">
            {plan.distances.note}.
          </p>
          {plan.timingNote && (
            <p className="text-[12px] text-muted" data-testid="trip-timing">
              {plan.timingNote}.
            </p>
          )}
          {plan.unplaced.length > 0 && (
            <ul className="mt-1 text-amber">
              {plan.unplaced.map((u) => (
                <li key={u.orderId}>
                  {k.orders.get(u.orderId)?.ref ?? u.orderId}: {u.why}
                </li>
              ))}
            </ul>
          )}
          {approved.length > 0 && <p className="mt-1 text-ok">Approved as loads: {approved.map((id) => k.loads.get(id)?.ref ?? 'saving…').join(', ')}. Tender them in Loads & tenders.</p>}
          {plan.trips.length > 0 && <TripTimeline plan={plan} onOpen={openTrip} />}
          {plan.trips.map((t, i) => (
            <TripCard key={i} showMap={maps.has(i)} setShowMap={(v) => showMap(i, v)} t={t} n={i + 1} plan={plan} orders={k.orders} clientId={planClient} onApproved={(id) => setApproved((a) => [...a, id])} />
          ))}
        </div>
      )}
      </div>
    </div>
  );
}

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const daysText = (d: number[]) => (d.length === 7 ? 'every day' : d.map((x) => DAY_NAMES[x - 1]).join(', '));
const CLASS_LABEL: Record<string, string> = { motorway: 'Motorways', trunk: 'Trunk roads', primary: 'Primary roads', secondary: 'Secondary roads', estimated: 'Off the main roads' };

/** Road speeds, rests and city no-entry hours (#459): admin-set figures behind the arrival times, each an event. */
function RoadTimePanel() {
  const k = useKernel();
  const live = k.workspace === 'live';
  const road = roadTimeSettings(k.events, live);
  const [t, setT] = useState<RoadTiming | null>(null);
  const cur = t ?? road.timing;
  const tErr = timingErrors(cur);
  const [msg, setMsg] = useState('');
  const [queue, setQueue] = useState<WindowQueue>('all');
  const shown = filterWindows(road.windows, queue);
  const canT = k.canWrite && k.can('ROAD_TIMING_SET');
  const canW = k.canWrite && k.can('NO_ENTRY_SET');
  const saveTiming = async (x: RoadTiming) => {
    try {
      await k.record({ type: 'ROAD_TIMING_SET', timing: x }, 'roadtime', `timing:${Date.now()}`);
      setT(null);
      setMsg('Road speeds and rests saved. New trip plans use them.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Nothing was written.');
    }
  };
  const writeWindow = async (w: NoEntry, removed?: boolean) => {
    await k.record({ type: 'NO_ENTRY_SET', window: w, ...(removed ? { removed: true } : {}) }, 'roadtime', `ne:${w.id}:${Date.now()}`);
  };
  const addSamples = async () => {
    try {
      for (const w of sampleNoEntry(Date.now())) await writeWindow(w);
      setMsg('Sample no-entry hours added. They are made up for practice and exist in the sandbox only.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Nothing was written.');
    }
  };
  const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
  return (
    <details className="mt-3 max-w-[1100px] rounded-[5px] border border-line" data-testid="road-time">
      <summary className="cursor-pointer px-3 py-1.5 font-medium">Road speeds, rests and city no-entry hours</summary>
      <div className="space-y-3 border-t border-line2 px-3 py-2">
        <p className="text-muted">{timingNote(road.timing, road.assumed, road.windows.length)}. Only an admin changes these.</p>
        <section aria-label="Road speeds and rests">
          <div className="flex flex-wrap items-end gap-2 text-[12px]">
            {([...CLASS_NAMES, 'estimated'] as const).map((c) => (
              <label key={c} className="flex flex-col text-muted">
                {CLASS_LABEL[c]}, km/h
                <input className={cx(input, 'tnum w-20')} aria-label={`${CLASS_LABEL[c]} km/h`} value={String(cur.kmh[c])} disabled={!canT} onChange={(e) => setT({ ...cur, kmh: { ...cur.kmh, [c]: num(e.target.value) } })} />
              </label>
            ))}
            <label className="flex flex-col text-muted">
              Hours of driving before a stop
              <input className={cx(input, 'tnum w-20')} aria-label="Hours of driving before a stop" value={String(cur.driveH)} disabled={!canT} onChange={(e) => setT({ ...cur, driveH: num(e.target.value) })} />
            </label>
            <label className="flex flex-col text-muted">
              Minutes a rest stop
              <input className={cx(input, 'tnum w-20')} aria-label="Minutes a rest stop" value={String(cur.stopMin)} disabled={!canT} onChange={(e) => setT({ ...cur, stopMin: num(e.target.value) })} />
            </label>
            <label className="flex items-center gap-1 pb-1.5">
              <input type="checkbox" checked={cur.nightRest} disabled={!canT} onChange={(e) => setT({ ...cur, nightRest: e.target.checked })} aria-label="Rest at night" />
              Rest at night from
            </label>
            <input className={cx(input, 'tnum w-14')} aria-label="Night rest from hour" value={String(cur.nightFrom)} disabled={!canT} onChange={(e) => setT({ ...cur, nightFrom: num(e.target.value) })} />
            <span className="pb-1.5">to</span>
            <input className={cx(input, 'tnum w-14')} aria-label="Night rest to hour" value={String(cur.nightTo)} disabled={!canT} onChange={(e) => setT({ ...cur, nightTo: num(e.target.value) })} />
            <Btn kind="solid" disabled={!canT || !t || tErr.length > 0} onClick={() => void saveTiming(cur)}>
              Save speeds and rests
            </Btn>
            {!road.assumed && (
              <Btn kind="line" disabled={!canT} onClick={() => void saveTiming(DEFAULT_ROAD_TIMING)}>
                Back to the defaults
              </Btn>
            )}
          </div>
          {t && tErr.length > 0 && <p className="mt-1 text-red">{tErr.join('; ')}</p>}
        </section>
        <section aria-label="City no-entry hours">
          <h3 className="font-semibold">City no-entry hours</h3>
          <p className="text-muted">The hours when trucks of some sizes may not enter a city, as the team has found them in the city's notices: entered here with where they come from and the day they were checked. They are not presented as current law; check them before relying on a time. A truck reaching a city inside one waits at the edge until it ends. Size is judged from the truck's payload.</p>
          {road.windows.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {(
                [
                  ['heavy', 'Heavy trucks', 'Queue: windows covering heavy trucks'],
                  ['medium', 'Medium trucks', 'Queue: windows covering medium trucks'],
                  ['light', 'Light trucks', 'Queue: windows covering light trucks'],
                  ['sample', 'Sample', 'Queue: sample windows for practice'],
                  ['all', 'All windows', 'Queue: every window on file'],
                ] as const
              ).map(([v, label, aria]) => (
                <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                  {label}
                </button>
              ))}
              <span className="ml-auto text-[12px] text-muted">
                {shown.length} of {road.windows.length} shown
              </span>
            </div>
          )}
          {road.windows.length > 0 && shown.length === 0 && <p className="mt-1.5 text-muted">No windows in this queue.</p>}
          {road.windows.length > 0 ? (
            <div className="overflow-x-auto">
            <table className="mt-1 text-[12.5px]" aria-label="No-entry windows">
              <thead className="text-left text-[11.5px] text-muted">
                <tr>
                  <th className="py-1 pr-3 font-normal">City</th>
                  <th className="pr-3 font-normal">Hours</th>
                  <th className="pr-3 font-normal">Days</th>
                  <th className="pr-3 font-normal">Trucks</th>
                  <th className="pr-3 font-normal">Source</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((w) => (
                  <tr key={w.id} className="border-t border-line2">
                    <td className="py-1 pr-3">
                      {w.city}
                      {w.sample && <span className="text-amber"> sample</span>}
                    </td>
                    <td className="tnum pr-3">
                      {w.from} to {w.to}
                    </td>
                    <td className="pr-3">{daysText(w.days)}</td>
                    <td className="pr-3">{w.vehicles.map((v) => SIZE_LABEL[v]).join(', ')}</td>
                    <td className="pr-3 text-muted">
                      {w.source}, checked {new Date(w.checkedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </td>
                    <td>
                      <Btn kind="line" disabled={!canW} onClick={() => void writeWindow(w, true)}>
                        Remove
                      </Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : (
            <p className="mt-1 text-muted">None on file: trip times assume trucks may enter any city at any hour.</p>
          )}
          <AddNoEntry can={canW} onAdd={async (w) => (await writeWindow(w), setMsg(`No-entry hours for ${w.city} saved.`))} />
          {k.canSimulate && (
            <Btn kind="line" className="mt-1" disabled={!canW} onClick={() => void addSamples()}>
              Add sample no-entry hours
            </Btn>
          )}
        </section>
        {msg && (
          <p className="text-ok" role="status">
            {msg}
          </p>
        )}
      </div>
    </details>
  );
}

function AddNoEntry({ can, onAdd }: { can: boolean; onAdd: (w: NoEntry) => Promise<void> }) {
  const places = Object.values(LOC).sort((a, b) => a.name.localeCompare(b.name));
  const [d, setD] = useState({ city: '', place: '', km: '20', days: [1, 2, 3, 4, 5, 6, 7], from: '07:00', to: '23:00', vehicles: ['medium', 'heavy'] as TruckSize[], source: '', checked: new Date().toISOString().slice(0, 10) });
  const at = LOC[d.place];
  const w: NoEntry = { id: `ne-${(d.city || 'city').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${d.from.replace(':', '')}-${d.vehicles.join('')}`, city: d.city.trim(), lat: at?.lat, lon: at?.lon, km: Number(d.km), days: d.days, from: d.from, to: d.to, vehicles: d.vehicles, source: d.source.trim(), checkedAt: Date.parse(`${d.checked}T00:00:00+05:30`) };
  const errs = d.city.trim() ? noEntryErrors(w) : [];
  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-2 text-[12px]"
      aria-label="No-entry window"
      onSubmit={(e) => {
        e.preventDefault();
        if (!errs.length && d.city.trim()) void onAdd(w);
      }}
    >
      <label className="flex flex-col text-muted">
        City
        <input className={cx(input, 'w-28')} aria-label="City" value={d.city} onChange={(e) => setD({ ...d, city: e.target.value })} />
      </label>
      <label className="flex flex-col text-muted">
        Centre
        <select className={input} aria-label="Centre" value={d.place} onChange={(e) => setD({ ...d, place: e.target.value })}>
          <option value="">Choose a place</option>
          {places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col text-muted">
        Radius, km
        <input className={cx(input, 'tnum w-14')} aria-label="Radius km" value={d.km} onChange={(e) => setD({ ...d, km: e.target.value })} />
      </label>
      <label className="flex flex-col text-muted">
        From
        <input type="time" className={input} aria-label="No entry from" value={d.from} onChange={(e) => setD({ ...d, from: e.target.value })} />
      </label>
      <label className="flex flex-col text-muted">
        To
        <input type="time" className={input} aria-label="No entry to" value={d.to} onChange={(e) => setD({ ...d, to: e.target.value })} />
      </label>
      <span className="flex gap-1 pb-1.5">
        {DAY_NAMES.map((n, i) => (
          <label key={n} className="flex items-center gap-0.5">
            <input type="checkbox" checked={d.days.includes(i + 1)} onChange={(e) => setD({ ...d, days: e.target.checked ? [...d.days, i + 1].sort() : d.days.filter((x) => x !== i + 1) })} aria-label={n} />
            {n}
          </label>
        ))}
      </span>
      <span className="flex gap-1 pb-1.5">
        {(Object.keys(SIZE_LABEL) as TruckSize[]).map((v) => (
          <label key={v} className="flex items-center gap-0.5">
            <input type="checkbox" checked={d.vehicles.includes(v)} onChange={(e) => setD({ ...d, vehicles: e.target.checked ? [...d.vehicles, v] : d.vehicles.filter((x) => x !== v) })} aria-label={`Applies to ${v} trucks`} />
            {v}
          </label>
        ))}
      </span>
      <label className="flex flex-col text-muted">
        Source
        <input className={cx(input, 'w-48')} aria-label="Source of the rule" placeholder="e.g. traffic police notice" value={d.source} onChange={(e) => setD({ ...d, source: e.target.value })} />
      </label>
      <label className="flex flex-col text-muted">
        Checked
        <input type="date" className={input} aria-label="Checked on" value={d.checked} onChange={(e) => setD({ ...d, checked: e.target.value })} />
      </label>
      <Btn kind="solid" type="submit" disabled={!can || !d.city.trim() || errs.length > 0}>
        Add no-entry hours
      </Btn>
      {errs.length > 0 && <span className="w-full text-red">{errs.join('; ')}</span>}
    </form>
  );
}
