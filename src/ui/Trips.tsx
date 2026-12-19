// Orders → Trips (#388): multi-drop road trips for one client's open orders leaving one site on a day. The plan
// runs in a background worker (kernel/trips.ts); a person approves each trip, which becomes a load (LOAD_PLANNED,
// the truck as its equipment, and TRIP_APPROVED with the stop order), and its 3D loading plan puts the last stop's
// goods in first. Each trip prints as a trip sheet for the driver.
import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import { lanesFor } from '@/kernel/lanes';
import { runTask } from '@/kernel/workers';
import { DEFAULT_TRIP_SETTINGS, type Trip, type TripPlan } from '@/kernel/trips';
import type { OrderState } from '@/kernel/orders';
import { Btn, cx } from './bits';
import { abs } from './format';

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

function TripCard({ t, n, plan, orders, clientId, onApproved }: { t: Trip; n: number; plan: TripPlan; orders: Map<string, OrderState>; clientId: string; onApproved: (loadId: string) => void }) {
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
      await k.record({ type: 'TRIP_APPROVED', loadId, origin: plan.origin, stops: t.stops.map((s) => ({ destination: s.destination, orderIds: s.orderIds })), truck: t.truck.type, km: t.km }, 'orders', `${loadId}:trip`);
      setDone(loadId);
      onApproved(loadId);
    } catch (e) {
      setBusy(String((e as Error)?.message ?? e));
      return;
    }
    setBusy('');
  };
  return (
    <div ref={setEl} className="mt-2 rounded-[5px] border border-line" data-testid="trip">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line2 px-3 py-1.5">
        <span className="font-semibold">Trip {n}</span>
        <span>{t.truck.type}</span>
        <span className="tnum text-muted">
          {Math.round(t.kg).toLocaleString('en-IN')} kg ({pctOf(t.fillKg)}) · {t.cbm} cbm ({pctOf(t.fillCbm)}) · {t.km.toLocaleString('en-IN')} km · {inr(t.costInr)}
        </span>
        <span className="text-muted">leaves {LOC[plan.origin]?.name ?? plan.origin} {abs(t.leaveAt)}</span>
        {t.lateStops > 0 && <span className="text-red">{t.lateStops} late stop{t.lateStops === 1 ? '' : 's'}</span>}
        <span className="ml-auto flex gap-2 print:hidden">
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
              <td className="hidden print:table-cell">______________</td>
            </tr>
          ))}
        </tbody>
      </table>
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
  const [speed, setSpeed] = useState(String(DEFAULT_TRIP_SETTINGS.speedKmh));
  const [service, setService] = useState(String(DEFAULT_TRIP_SETTINGS.serviceMin));
  const dayEnd = dayStart(dayValue) + D;
  const picked = roadOrders.filter((o) => o.origin === origin && o.clientId === clientId && o.readyAt < dayEnd);
  const [plan, setPlan] = useState<TripPlan | null>(null);
  // the client the plan was made for: approving trips plans its orders, which can change the lists above
  const [planClient, setPlanClient] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [approved, setApproved] = useState<string[]>([]);
  const run = async () => {
    setBusy(true);
    setErr('');
    setApproved([]);
    try {
      const [hh, mm] = departs.split(':').map(Number);
      const departAt = dayStart(dayValue) + ((hh || 0) * 60 + (mm || 0)) * 6e4;
      const ids = [origin, ...new Set(picked.map((o) => o.destination))];
      const points = ids.filter((id) => LOC[id]).map((id) => ({ id, lat: LOC[id].lat, lon: LOC[id].lon }));
      const trip = picked.map((o) => ({ id: o.id, ref: o.ref, destination: o.destination, weightKg: o.weightKg, volumeCbm: o.volumeCbm, readyAt: o.readyAt, requiredAt: o.requiredAt }));
      setPlanClient(clientId);
      setPlan(await runTask('planTrips', origin, trip, points, { departAt, speedKmh: Math.max(10, Number(speed) || DEFAULT_TRIP_SETTINGS.speedKmh), serviceMin: Math.max(0, Number(service) || 0) }));
    } catch (e) {
      setErr(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="scroll-y h-full px-4 py-3 text-[12.5px]" aria-label="Trip planning">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-[14px] font-semibold">Trips</h2>
        {k.workspace === 'sandbox' && <span className="text-[12px] text-amber">Practice data: these orders are simulated.</span>}
      </div>
      <p className="mt-1 max-w-[980px] text-muted">
        Which of a client’s open road orders leaving one site on a day share a truck, in what stop order, and on which truck. Trips are priced at the sample truck rates per km to the last stop (the empty run home is not priced), at {speed} km/h with {service} minutes at each stop. A stop is late when the truck reaches it after its orders are needed. Nothing is booked until a person approves a trip, which makes it a load. Road km come from the road network shipped with the app (main roads from OpenStreetMap) where both ends are within 25 km of one; otherwise they are the straight line × 1.3, and the plan says which.
      </p>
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
            Speed, km/h
            <input className={cx(input, 'tnum mt-0.5 block w-16')} inputMode="numeric" value={speed} onChange={(e) => setSpeed(e.target.value)} />
          </label>
          <label className="text-[12px] text-muted">
            Minutes a stop
            <input className={cx(input, 'tnum mt-0.5 block w-16')} inputMode="numeric" value={service} onChange={(e) => setService(e.target.value)} />
          </label>
          <Btn kind="solid" disabled={!picked.length || busy} onClick={run}>
            {busy ? 'Planning…' : `Plan trips for ${picked.length} order${picked.length === 1 ? '' : 's'}`}
          </Btn>
          <span className="self-center text-[12px] text-muted">Orders ready by the end of the day, times in India.</span>
        </div>
      )}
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
          {plan.trips.map((t, i) => (
            <TripCard key={i} t={t} n={i + 1} plan={plan} orders={k.orders} clientId={planClient} onApproved={(id) => setApproved((a) => [...a, id])} />
          ))}
        </div>
      )}
    </div>
  );
}
