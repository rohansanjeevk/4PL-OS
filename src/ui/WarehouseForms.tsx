// The live warehouse's forms (#516, slice 6): a site and its docks, a customer and its rates, a notice, a counted
// receipt, a pick list, a dispatch and a dock slot, all from what a person enters or picks from the OS's own sites,
// clients, orders and shipments. Nothing is filled in that nobody gave (rule 7). Each form hands an event to `write`,
// which asks the warehouse rules first (WarehouseCustomers.tsx).
import { useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, CLIENTS, LOC, LOCATIONS } from '@/kernel/ref';
import { bookWmsSlot, pickListFromOrder, pickListFromRequest, pickShortfall, requestStatus, skuRatesFrom, taskRatesFrom, type WmsAsn, type WmsEvent, type WmsLine, type WmsPick, type WmsSlotKind, type WmsState } from '@/kernel/wms';
import { locationLabel, noticeFor, typedPickId } from '@/kernel/wmsscan';
import { practiceUnansweredRequests, practiceRequestPastWanted, practiceRequestsNeedingChecking } from '@/kernel/wmsrequests';
import { projectWh } from '@/kernel/whtwin';
import { Btn, cx } from './bits';
import { day } from './format';
import { Qr, printEl } from './Pieces';

export const field = 'h-7 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const siteName = (id: string) => LOC[id]?.name ?? id;
/** A typed number; blank is not zero. */
const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
type Write = (e: WmsEvent) => Promise<void>;
/** Runs a form's save and says whether it went through; the reason for a refusal shows at the top of the screen. */
export type Run = (f: () => Promise<void>) => Promise<boolean>;
interface FormProps {
  st: WmsState;
  run: Run;
  write: Write;
  busy: boolean;
}

function F({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col text-[11.5px] text-muted">
      {label}
      {children}
    </label>
  );
}

// ---------- lines ----------
interface Row {
  sku: string;
  pallets: string;
  units: string;
}
const blank = (): Row => ({ sku: '', pallets: '', units: '' });
const rowsOf = (ls: WmsLine[]): Row[] => ls.map((l) => ({ sku: l.sku, pallets: String(l.pallets), units: String(l.units) }));
function linesOf(rows: Row[]): WmsLine[] {
  const used = rows.filter((r) => r.sku.trim() || r.pallets.trim() || r.units.trim());
  if (!used.length) throw new Error('Add at least one line: the item, its pallets and its units.');
  return used.map((r) => {
    const l = { sku: r.sku.trim(), pallets: num(r.pallets), units: num(r.units) };
    if (!l.sku || !Number.isInteger(l.pallets) || l.pallets < 0 || !(l.units >= 0)) throw new Error('Each line needs an item, whole pallets and its units.');
    return l;
  });
}
function Lines({ rows, set, name }: { rows: Row[]; set: (r: Row[]) => void; name: string }) {
  const up = (i: number, p: Partial<Row>) => set(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="space-y-1" role="group" aria-label={`${name} lines`}>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap gap-1">
          <input className={cx(field, 'w-[170px]')} placeholder="Item" aria-label={`${name} item ${i + 1}`} value={r.sku} onChange={(e) => up(i, { sku: e.target.value })} />
          <input className={cx(field, 'w-[80px]')} placeholder="Pallets" inputMode="numeric" aria-label={`${name} pallets ${i + 1}`} value={r.pallets} onChange={(e) => up(i, { pallets: e.target.value })} />
          <input className={cx(field, 'w-[80px]')} placeholder="Units" inputMode="numeric" aria-label={`${name} units ${i + 1}`} value={r.units} onChange={(e) => up(i, { units: e.target.value })} />
        </div>
      ))}
      <Btn onClick={() => set([...rows, blank()])}>Add a line</Btn>
    </div>
  );
}

// ---------- set up ----------
export function SetupForms({ st, run, write, busy }: FormProps) {
  const k = useKernel();
  const twins = useMemo(() => projectWh(k.events).setups, [k.events]);
  const [s, setS] = useState({ site: '', aisles: '', bays: '', levels: '' });
  const [d, setD] = useState({ site: '', docks: '', slotMin: '60', openFrom: '', openTo: '', freeH: '', yardSpots: '' });
  const [c, setC] = useState({ id: '', site: '', storage: '', handling: '', minimum: '', cutoff: '1', rates: '', taskRates: '' });
  const sites = [...st.sites.keys()];
  const pickSite = (site: string) => {
    const now = st.sites.get(site), twin = twins.get(site)?.layout;
    setS({ site, aisles: String(now?.aisles ?? twin?.aisles ?? ''), bays: String(now?.bays ?? twin?.bays ?? ''), levels: String(now?.levels ?? '') });
  };
  const pickDock = (site: string) => {
    const now = st.dockSetup.get(site), twin = twins.get(site)?.layout;
    setD(now ? { site, docks: String(now.docks), slotMin: String(now.slotMin), openFrom: String(now.openFrom), openTo: String(now.openTo), freeH: String(now.freeH), yardSpots: String(now.yardSpots) } : { site, docks: String(twin?.docks ?? ''), slotMin: '60', openFrom: '', openTo: '', freeH: '', yardSpots: '' });
  };
  const pickClient = (id: string) => {
    const now = st.customers.get(id);
    setC(now ? { id, site: now.site, storage: String(now.storagePalletDayInr), handling: String(now.inboundPalletInr), minimum: String(now.monthlyMinimumInr), cutoff: String(now.cutoffDay), rates: now.skuStorageRates.map((r) => `${r.sku}, ${r.storagePalletDayInr}`).join('\n'), taskRates: now.taskRates.map((r) => `${r.kind}, ${r.unit}, ${r.rateInr}`).join('\n') } : { id, site: c.site || sites[0] || '', storage: '', handling: '', minimum: '', cutoff: '1', rates: '', taskRates: '' });
  };
  const twin = twins.get(s.site);
  return (
    <div className="mt-2 grid gap-5 lg:grid-cols-3">
      <form aria-label="Site locations" onSubmit={(e) => { e.preventDefault(); void run(() => write({ type: 'WMS_SITE_SET', site: s.site, aisles: num(s.aisles), bays: num(s.bays), levels: num(s.levels) })); }}>
        <h3 className="font-semibold">Site and its locations</h3>
        <div className="mt-1 flex flex-wrap items-end gap-2">
          <F label="Site">
            <select className={field} value={s.site} onChange={(e) => pickSite(e.target.value)}>
              <option value="">Choose…</option>
              {LOCATIONS.filter((l) => l.kind === 'dc' || l.kind === 'plant').map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </F>
          <F label="Aisles"><input className={cx(field, 'w-[64px]')} inputMode="numeric" value={s.aisles} onChange={(e) => setS({ ...s, aisles: e.target.value })} /></F>
          <F label="Bays an aisle"><input className={cx(field, 'w-[64px]')} inputMode="numeric" value={s.bays} onChange={(e) => setS({ ...s, bays: e.target.value })} /></F>
          <F label="Levels"><input className={cx(field, 'w-[64px]')} inputMode="numeric" value={s.levels} onChange={(e) => setS({ ...s, levels: e.target.value })} /></F>
          <Btn kind="line" type="submit" disabled={busy || !k.canWrite || !s.site}>Save the site</Btn>
        </div>
        <p className="mt-1 text-[12px] text-muted">{s.site && !st.sites.has(s.site) && twin ? 'Aisles and bays are from this site’s layout in the Warehouse twin; check them and add the levels.' : 'One pallet a location, named aisle, bay and level, like A01-03-2. Up to 50 aisles of 99 bays and 9 levels.'}</p>
      </form>
      <form aria-label="Docks" onSubmit={(e) => { e.preventDefault(); void run(() => write({ type: 'WMS_DOCK_SETUP_SET', site: d.site, docks: num(d.docks), slotMin: Number(d.slotMin), openFrom: num(d.openFrom), openTo: num(d.openTo), freeH: num(d.freeH), yardSpots: num(d.yardSpots) })); }}>
        <h3 className="font-semibold">Docks and yard</h3>
        <div className="mt-1 flex flex-wrap items-end gap-2">
          <F label="Dock site">
            <select className={field} value={d.site} onChange={(e) => pickDock(e.target.value)}>
              <option value="">Choose…</option>
              {sites.map((x) => <option key={x} value={x}>{siteName(x)}</option>)}
            </select>
          </F>
          <F label="Docks"><input className={cx(field, 'w-[56px]')} inputMode="numeric" value={d.docks} onChange={(e) => setD({ ...d, docks: e.target.value })} /></F>
          <F label="Slot">
            <select className={field} value={d.slotMin} onChange={(e) => setD({ ...d, slotMin: e.target.value })}>
              <option value="30">30 minutes</option>
              <option value="60">60 minutes</option>
              <option value="120">2 hours</option>
            </select>
          </F>
          <F label="Opens, hour"><input className={cx(field, 'w-[56px]')} inputMode="numeric" value={d.openFrom} onChange={(e) => setD({ ...d, openFrom: e.target.value })} /></F>
          <F label="Closes, hour"><input className={cx(field, 'w-[56px]')} inputMode="numeric" value={d.openTo} onChange={(e) => setD({ ...d, openTo: e.target.value })} /></F>
          <F label="Free hours"><input className={cx(field, 'w-[56px]')} inputMode="decimal" value={d.freeH} onChange={(e) => setD({ ...d, freeH: e.target.value })} /></F>
          <F label="Yard spots"><input className={cx(field, 'w-[56px]')} inputMode="numeric" value={d.yardSpots} onChange={(e) => setD({ ...d, yardSpots: e.target.value })} /></F>
          <Btn kind="line" type="submit" disabled={busy || !k.canWrite || !d.site}>Save the docks</Btn>
        </div>
      </form>
      {k.can('WMS_CUSTOMER_SET') ? (
        <form
          aria-label="Warehouse customer"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const state = CLIENT[c.id]?.state;
              await write({ type: 'WMS_CUSTOMER_SET', customerId: c.id, name: CLIENT[c.id]?.name ?? '', site: c.site, storagePalletDayInr: num(c.storage), inboundPalletInr: num(c.handling), ...(c.minimum.trim() ? { monthlyMinimumInr: num(c.minimum) } : {}), cutoffDay: num(c.cutoff), skuStorageRates: skuRatesFrom(c.rates), taskRates: taskRatesFrom(c.taskRates), ...(state && /^\d{2}$/.test(state) ? { gstState: state } : {}) });
            });
          }}
        >
          <h3 className="font-semibold">Customer and its rates</h3>
          <div className="mt-1 flex flex-wrap items-end gap-2">
            <F label="Client">
              <select className={field} value={c.id} onChange={(e) => pickClient(e.target.value)}>
                <option value="">Choose…</option>
                {CLIENTS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </F>
            <F label="Stored at">
              <select className={field} value={c.site} onChange={(e) => setC({ ...c, site: e.target.value })}>
                <option value="">Choose…</option>
                {sites.map((x) => <option key={x} value={x}>{siteName(x)}</option>)}
              </select>
            </F>
            <F label="Storage, ₹ a pallet a day"><input className={cx(field, 'w-[90px]')} inputMode="decimal" value={c.storage} onChange={(e) => setC({ ...c, storage: e.target.value })} /></F>
            <F label="Handling, ₹ a pallet"><input className={cx(field, 'w-[90px]')} inputMode="decimal" value={c.handling} onChange={(e) => setC({ ...c, handling: e.target.value })} /></F>
            <F label="Monthly minimum, ₹"><input className={cx(field, 'w-[90px]')} inputMode="decimal" value={c.minimum} onChange={(e) => setC({ ...c, minimum: e.target.value })} /></F>
            <F label="Cut-off day"><input className={cx(field, 'w-[56px]')} inputMode="numeric" value={c.cutoff} onChange={(e) => setC({ ...c, cutoff: e.target.value })} /></F>
            <F label="Item storage rates, one a line: item, ₹"><textarea className={cx(field, '!h-14 w-[220px] py-1')} value={c.rates} onChange={(e) => setC({ ...c, rates: e.target.value })} /></F>
            <F label="Task rates, one a line: kitting, units, ₹"><textarea className={cx(field, '!h-14 w-[220px] py-1')} value={c.taskRates} onChange={(e) => setC({ ...c, taskRates: e.target.value })} /></F>
            <Btn kind="line" type="submit" disabled={busy || !c.id || !c.site}>Save the customer</Btn>
          </div>
          <p className="mt-1 text-[12px] text-muted">These are what the customer is charged. A changed rate applies to every monthly bill not yet approved.</p>
        </form>
      ) : (
        <p className="text-muted">An admin sets each customer’s site and rates.</p>
      )}
    </div>
  );
}

// ---------- inbound ----------
export function NoticeForm({ st, run, write, busy }: FormProps) {
  const k = useKernel();
  const [f, setF] = useState({ c: '', ref: '', day: '' });
  const [rows, setRows] = useState<Row[]>([blank()]);
  return (
    <form
      aria-label="New notice"
      className="mt-2 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          if (!f.c || !f.ref.trim() || !f.day) throw new Error('A notice needs a customer, its reference and the day it is expected.');
          await write({ type: 'WMS_ASN_SET', asnId: noticeFor(st, f.c, f.ref), customerId: f.c, ref: f.ref.trim(), expectedAt: new Date(`${f.day}T09:00`).getTime(), lines: linesOf(rows) });
        }).then((ok) => { if (ok) { setF({ ...f, ref: '' }); setRows([blank()]); } });
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <F label="Customer"><CustomerPick st={st} value={f.c} set={(c) => setF({ ...f, c })} /></F>
        <F label="Their reference"><input className={field} value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></F>
        <F label="Expected on"><input type="date" className={field} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} /></F>
      </div>
      <Lines rows={rows} set={setRows} name="Notice" />
      <Btn kind="line" type="submit" disabled={busy || !k.canWrite}>Save the notice</Btn>
      <span className="ml-2 text-[12px] text-muted">The same reference again corrects the notice until it is received.</span>
    </form>
  );
}
function CustomerPick({ st, value, set }: { st: WmsState; value: string; set: (id: string) => void }) {
  return (
    <select className={field} value={value} onChange={(e) => set(e.target.value)}>
      <option value="">Choose…</option>
      {[...st.customers.values()].map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
}
/** Count a notice in by hand, where there is no scanner: prefilled with the notice, changed to what was counted. */
export function CountForm({ a, run, write, busy }: { a: WmsAsn; run: Run; write: Write; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => rowsOf(a.lines));
  const [note, setNote] = useState('');
  if (!open) return <Btn disabled={busy} onClick={() => { setRows(rowsOf(a.lines)); setOpen(true); }}>Enter a different count</Btn>;
  return (
    <form className="mt-1 space-y-1" aria-label={`Count ${a.ref}`} onSubmit={(e) => { e.preventDefault(); void run(() => write({ type: 'WMS_RECEIVED', asnId: a.asnId, at: Date.now(), lines: linesOf(rows).filter((l) => l.pallets > 0), ...(note.trim() ? { note: note.trim() } : {}) })); }}>
      <Lines rows={rows} set={setRows} name="Counted" />
      <input className={cx(field, 'w-full max-w-[340px]')} aria-label="Note on the count" placeholder="Note, such as damage or the seal number" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex gap-2">
        <Btn kind="line" type="submit" disabled={busy}>Save the count</Btn>
        <Btn onClick={() => setOpen(false)}>Cancel</Btn>
      </div>
    </form>
  );
}

// ---------- outbound ----------
/** A pick list from one of the customer's open orders in the OS, or typed from an order kept elsewhere. */
export function PickForm({ st, run, write, busy }: FormProps) {
  const k = useKernel();
  const [f, setF] = useState({ c: '', order: '', ref: '' });
  const [rows, setRows] = useState<Row[]>([blank()]);
  const orders = [...k.orders.values()].filter((o) => o.clientId === f.c && o.status !== 'Delivered' && o.status !== 'Cancelled' && !st.picks.has(`pick-${o.id}`)).sort((a, b) => a.readyAt - b.readyAt);
  const choose = (id: string) =>
    void run(async () => {
      const o = k.orders.get(id);
      setF({ ...f, order: id, ref: o?.ref ?? '' });
      if (!o) return setRows([blank()]);
      const ev = pickListFromOrder(o, f.c, st);
      if (ev.type === 'WMS_PICK_LIST_SET') setRows(rowsOf(ev.lines));
    });
  return (
    <form
      aria-label="New pick list"
      className="mt-2 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          if (!f.c || !f.ref.trim()) throw new Error('A pick list needs a customer and the order it is for.');
          await write({ type: 'WMS_PICK_LIST_SET', pickId: f.order ? `pick-${f.order}` : typedPickId(f.c, f.ref), customerId: f.c, orderRef: f.ref.trim(), lines: linesOf(rows) });
        }).then((ok) => { if (ok) { setF({ ...f, order: '', ref: '' }); setRows([blank()]); } });
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <F label="Customer to pick for"><CustomerPick st={st} value={f.c} set={(c) => { setF({ c, order: '', ref: '' }); setRows([blank()]); }} /></F>
        <F label="Open order in the OS">
          <select className={field} value={f.order} disabled={!f.c} onChange={(e) => choose(e.target.value)}>
            <option value="">{orders.length ? 'None, type it' : 'No open orders'}</option>
            {orders.map((o) => <option key={o.id} value={o.id}>{o.ref}</option>)}
          </select>
        </F>
        <F label="Order reference"><input className={field} value={f.ref} disabled={!!f.order} onChange={(e) => setF({ ...f, ref: e.target.value })} /></F>
      </div>
      <Lines rows={rows} set={setRows} name="Pick" />
      <Btn kind="line" type="submit" disabled={busy || !k.canWrite}>Save the pick list</Btn>
      <span className="ml-2 text-[12px] text-muted">Whole pallets, rounded up from the units ordered. Check them against what is stored.</span>
    </form>
  );
}
/** What customers asked for in their portal and nobody has answered: a pick list, or a reason the customer reads. */
export function Requests({ st, run, write, busy, practice = false }: FormProps & { practice?: boolean }) {
  const k = useKernel();
  const [no, setNo] = useState<{ id: string; why: string } | null>(null);
  const asked = practice ? practiceUnansweredRequests(st, k.workspace === 'sandbox' && k.canSimulate) : [...st.requests.values()].filter((x) => requestStatus(st, x) === 'asked').sort((a, b) => a.wantedAt - b.wantedAt);
  const checking = practice ? practiceRequestsNeedingChecking(st, k.workspace === 'sandbox' && k.canSimulate) : [];
  if (!asked.length && !checking.length) return null;
  return (
    <>
    {checking.length > 0 && <section className="mt-2 text-[12.5px] text-amber" aria-label="Practice requests needing checking">
      <p>Practice requests needing checking: a pick-list record does not match the request. No dispatch is confirmed.</p>
      <ul>{checking.map((r) => <li key={r.requestId}>{st.customers.get(r.customerId)?.name} · {r.orderRef} · wanted {day(r.wantedAt)}</li>)}</ul>
    </section>}
    <ul className="mt-2 text-[12.5px]" aria-label={practice ? "Practice requests from customers" : "Requests from customers"}>
      {asked.map((x) => {
        const list = pickListFromRequest(st, x);
        const short = list.type === 'WMS_PICK_LIST_SET' ? pickShortfall(st, { pickId: list.pickId, customerId: x.customerId, orderRef: x.orderRef, lines: list.lines, picked: [], status: 'open', simulated: false }) : [];
        return (
          <li key={x.requestId} className="flex flex-wrap items-center gap-2 py-0.5" data-testid="wms-request">
            <span>
              {practice && 'Practice: '}{st.customers.get(x.customerId)?.name} asks to send {x.orderRef} by {day(x.wantedAt)}: {x.lines.map((l) => `${l.sku} ${l.units} units`).join(', ')}
              {practice && practiceRequestPastWanted(st, x.requestId, x.customerId, k.now, k.workspace === 'sandbox' && k.canSimulate) && <span className="text-amber"> · wanted time passed, no warehouse answer recorded (practice)</span>}
              {x.note ? ` · “${x.note}”` : ''}
              {short.map((y) => <span key={y.sku} className="text-amber"> · short: {y.sku}, {y.stored} {y.stored === 1 ? 'pallet' : 'pallets'} stored</span>)}
            </span>
            {no?.id === x.requestId ? (
              <form className="flex flex-wrap gap-1" onSubmit={(e) => { e.preventDefault(); void run(() => write({ type: 'WMS_DISPATCH_DECLINED', requestId: x.requestId, reason: no.why.trim() })).then((ok) => ok && setNo(null)); }}>
                <input className={cx(field, 'w-[260px]')} aria-label={`Reason for declining ${x.orderRef}`} placeholder="Reason, which the customer reads" value={no.why} onChange={(e) => setNo({ id: x.requestId, why: e.target.value })} />
                <Btn kind="line" type="submit" disabled={busy || !no.why.trim()}>Decline it</Btn>
                <Btn onClick={() => setNo(null)}>Back</Btn>
              </form>
            ) : (
              <>
                <Btn kind="line" disabled={busy || !k.canWrite} onClick={() => void run(() => write(list))}>Make the pick list</Btn>
                <Btn disabled={busy || !k.canWrite} onClick={() => setNo({ id: x.requestId, why: '' })}>Decline</Btn>
              </>
            )}
          </li>
        );
      })}
    </ul>
    </>
  );
}
/** Correct a pick list the stock cannot fill, so what is picked can leave. */
export function FixPick({ pk, run, write, busy }: { pk: WmsPick; run: Run; write: Write; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  if (!open) return <Btn disabled={busy} onClick={() => { setRows(rowsOf(pk.lines)); setOpen(true); }}>Change the list</Btn>;
  return (
    <form className="w-full space-y-1" aria-label={`Change ${pk.orderRef}`} onSubmit={(e) => { e.preventDefault(); void run(() => write({ type: 'WMS_PICK_LIST_SET', pickId: pk.pickId, customerId: pk.customerId, orderRef: pk.orderRef, lines: linesOf(rows) })).then((ok) => ok && setOpen(false)); }}>
      <Lines rows={rows} set={setRows} name="Changed" />
      <div className="flex gap-2">
        <Btn kind="line" type="submit" disabled={busy}>Save the change</Btn>
        <Btn onClick={() => setOpen(false)}>Cancel</Btn>
      </div>
    </form>
  );
}
/** A dispatch leaves against a shipment: one of the customer's in the OS, or the reference on the papers. */
export function DispatchForm({ pk, run, write, busy }: { pk: WmsPick; run: Run; write: Write; busy: boolean }) {
  const k = useKernel();
  const [ref, setRef] = useState('');
  const refs = [...k.shipments.values()].filter((s) => s.plan.clientId === pk.customerId && s.actualDelivery == null).map((s) => s.plan.ref).slice(0, 200);
  return (
    <form className="flex flex-wrap items-center gap-1" aria-label={`Dispatch ${pk.orderRef}`} onSubmit={(e) => { e.preventDefault(); void run(() => write({ type: 'WMS_DISPATCHED', pickId: pk.pickId, shipmentRef: ref.trim(), at: Date.now() })); }}>
      <input className={field} aria-label={`Shipment for ${pk.orderRef}`} placeholder="Shipment reference" list={`wms-ships-${pk.pickId}`} value={ref} onChange={(e) => setRef(e.target.value)} />
      <datalist id={`wms-ships-${pk.pickId}`}>{refs.map((x) => <option key={x} value={x} />)}</datalist>
      <Btn kind="line" type="submit" disabled={busy || !ref.trim()}>Dispatch</Btn>
    </form>
  );
}

// ---------- docks ----------
/** Book the first free dock slot at or after a time, for a notice or a pick list that has none. */
export function SlotForm({ st, run, write, busy, open }: FormProps & { open: { kind: WmsSlotKind; refId: string; customerId: string; label: string }[] }) {
  const k = useKernel();
  const [f, setF] = useState({ of: '', carrier: '', truck: '', from: '' });
  const what = open.find((x) => `${x.kind}:${x.refId}` === f.of);
  return (
    <form
      aria-label="Book a dock slot"
      className="mt-2 flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!what) return;
        void run(async () => {
          const from = f.from ? new Date(f.from).getTime() : Date.now();
          await write(bookWmsSlot(st, { customerId: what.customerId, kind: what.kind, refId: what.refId, carrier: f.carrier, truckRef: f.truck, from: Math.max(from, Date.now()) }));
        }).then((ok) => { if (ok) setF({ of: '', carrier: '', truck: '', from: '' }); });
      }}
    >
      <F label="Slot for">
        <select className={field} value={f.of} onChange={(e) => setF({ ...f, of: e.target.value })}>
          <option value="">{open.length ? 'Choose…' : 'Nothing needs a slot'}</option>
          {open.map((x) => <option key={`${x.kind}:${x.refId}`} value={`${x.kind}:${x.refId}`}>{x.kind === 'receiving' ? 'Receive' : 'Dispatch'} {x.label}</option>)}
        </select>
      </F>
      <F label="Carrier"><input className={field} value={f.carrier} onChange={(e) => setF({ ...f, carrier: e.target.value })} /></F>
      <F label="Truck, if known"><input className={cx(field, 'w-[120px]')} value={f.truck} onChange={(e) => setF({ ...f, truck: e.target.value })} /></F>
      <F label="Not before, your time"><input type="datetime-local" className={field} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></F>
      <Btn kind="line" type="submit" disabled={busy || !k.canWrite || !what}>Book the first free slot</Btn>
    </form>
  );
}
export function CancelSlot({ slotId, run, write, busy }: { slotId: string; run: Run; write: Write; busy: boolean }) {
  const [why, setWhy] = useState<string | null>(null);
  if (why == null) return <Btn disabled={busy} onClick={() => setWhy('')}>Cancel the slot</Btn>;
  return (
    <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); void run(() => write({ type: 'WMS_SLOT_CANCELLED', slotId, reason: why.trim() })); }}>
      <input className={field} aria-label="Reason for cancelling" placeholder="Reason" value={why} onChange={(e) => setWhy(e.target.value)} />
      <Btn kind="line" type="submit" disabled={busy || !why.trim()}>Cancel it</Btn>
      <Btn onClick={() => setWhy(null)}>Keep it</Btn>
    </form>
  );
}

// ---------- labels ----------
/** Labels to stick at an aisle's locations: the code holds the site too, so a label from another site is told apart. */
export function LocationLabels({ st, site }: { st: WmsState; site: string }) {
  const [aisle, setAisle] = useState('');
  const sheet = useRef<HTMLDivElement>(null);
  const aisles = st.sites.get(site)?.aisles ?? 0;
  const locations = (st.sites.get(site)?.locations ?? []).filter((l) => l.startsWith(`${aisle}-`));
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-end gap-2">
        <F label="Location labels for aisle">
          <select className={field} value={aisle} onChange={(e) => setAisle(e.target.value)}>
            <option value="">Choose…</option>
            {Array.from({ length: aisles }, (_, i) => `A${String(i + 1).padStart(2, '0')}`).map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </F>
        {locations.length > 0 && <Btn kind="line" onClick={() => printEl(sheet.current, 'a4')}>Print {locations.length} labels</Btn>}
      </div>
      {locations.length > 0 && (
        <div ref={sheet} className="mt-2 grid max-h-[260px] grid-cols-3 gap-2 overflow-auto rounded-control border border-line p-2 sm:grid-cols-5" data-testid="wms-labels">
          {locations.map((l) => (
            <div key={l} className="flex break-inside-avoid flex-col items-center border border-black bg-white p-1 text-black">
              <Qr text={locationLabel(site, l)} size={84} />
              <div className="font-mono text-[14px] font-bold">{l}</div>
              <div className="max-w-full truncate text-[9px]">{siteName(site)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
