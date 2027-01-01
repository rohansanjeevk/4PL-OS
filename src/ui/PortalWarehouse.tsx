// What a warehouse customer sees and sends in the client portal (#516, slice 4): its own stock, notices, requests, pick
// lists, dock slots and bills, read from the client-safe copy (`client_events`) and nothing else. It writes two things,
// each through a database function that fixes the client to its own: a notice of what is coming, and a request to send
// goods out. Neither moves stock; the warehouse counts goods in and makes the pick list.
import { useMemo, useState } from 'react';
import { portalEvents } from '@/kernel/portal';
import type { KernelEvent } from '@/kernel/types';
import { customerView, filterNotices, projectWms, wmsBill, wmsMonthlyBill, type NoticeQueue, type WmsAsn } from '@/kernel/wms';
import { Btn, cx } from './bits';
import { abs, day } from './format';
import { inr, WarehouseBill } from './WarehouseBill';

export type OnNotice = (n: { sendId: string; ref: string; expectedAt: number; lines: { sku: string; pallets: number; units: number }[] }) => Promise<void>;
export type OnDispatch = (r: { requestId: string; orderRef: string; wantedAt: number; note?: string; lines: { sku: string; units: number }[] }) => Promise<void>;

/** Whether this client stores goods at the team's warehouse, so the tab is worth showing. */
export const storesHere = (events: KernelEvent[], clientId: string) => portalEvents(events).some((e) => e.type === 'WMS_CUSTOMER_SET' && (e as unknown as { customerId: string }).customerId === clientId);

const field = 'h-7 rounded-control border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const NOTICE: Record<WmsAsn['status'], string> = { expected: 'Expected', received: 'Received, being put away', stored: 'Received and stored' };
const REQUEST = { asked: 'Waiting for the warehouse', declined: 'Declined', open: 'Accepted, to be picked', picking: 'Being picked', picked: 'Picked, ready to leave', dispatched: 'Sent' } as const;
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}`;
const units = (n: number) => n.toLocaleString('en-IN');

function Th({ children, right }: { children: React.ReactNode; right?: boolean }) {
  return <th className={cx('py-1 pr-2 font-normal', right && 'text-right')}>{children}</th>;
}
function Table({ label, head, children }: { label: string; head: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="scroll-x">
      <table className="tnum mt-1 w-full max-w-[900px] text-[12.5px]" aria-label={label}>
        <thead className="text-left text-[11.5px] text-muted">
          <tr className="border-b border-line">{head}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function PortalWarehouse({ events, clientId, now, onNotice, onDispatch }: { events: KernelEvent[]; clientId: string; now: number; onNotice: OnNotice; onDispatch: OnDispatch }) {
  const [queue, setQueue] = useState<NoticeQueue>('all');
  const log = 'customer copy' as const;
  const x = useMemo(() => {
    const own = portalEvents(events).filter((e) => e.type.startsWith('WMS_'));
    if (!projectWms(own, Infinity, log).customers.has(clientId)) return null;
    const month = wmsMonthlyBill(own, clientId, now, log);
    return { month, soFar: wmsBill(own, clientId, month.to, now, log), view: customerView(own, clientId, month.from, month.to, log) };
  }, [events, clientId, now]);
  if (!x) return null;
  const { view, month, soFar } = x;
  const stock = new Map<string, { pallets: number; units: number; since: number }>();
  for (const p of view.stock) {
    const s = stock.get(p.sku) ?? { pallets: 0, units: 0, since: p.since };
    stock.set(p.sku, { pallets: s.pallets + 1, units: s.units + p.units, since: Math.min(s.since, p.since) });
  }
  const approved = view.approvedBills.find((b) => b.from === month.from && b.to === month.to);
  const notices = [...view.notices].sort((a, b) => b.expectedAt - a.expectedAt);
  const shownNotices = filterNotices(notices, queue);
  return (
    <div className="space-y-5 px-4 py-3" aria-label="Your warehouse" data-testid="portal-warehouse">
      <section>
        <h2 className="text-section font-semibold">Stock: {view.stock.length} {view.stock.length === 1 ? 'pallet' : 'pallets'} stored</h2>
        {stock.size ? (
          <Table label="Your stock" head={<><Th>Item</Th><Th right>Pallets</Th><Th right>Units</Th><Th>Oldest since</Th></>}>
            {[...stock].map(([sku, s]) => (
              <tr key={sku} className="border-b border-line2">
                <td className="py-1 pr-2">{sku}</td>
                <td className="pr-2 text-right">{s.pallets}</td>
                <td className="pr-2 text-right">{units(s.units)}</td>
                <td>{day(s.since)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="mt-1 text-muted">Nothing is stored yet.</p>
        )}
      </section>
      <section>
        <h2 className="text-section font-semibold">Goods coming in</h2>
        {notices.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {(
              [
                ['attention', 'Needs attention', 'Queue: notices with a pallet difference'],
                ['expected', 'Expected', 'Queue: notices still expected'],
                ['received', 'Being put away', 'Queue: notices being put away'],
                ['stored', 'Stored', 'Queue: notices received and stored'],
                ['all', 'All notices', 'Queue: every notice'],
              ] as const
            ).map(([v, label, aria]) => (
              <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-raise' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted">
              {shownNotices.length} of {notices.length} shown
            </span>
          </div>
        )}
        {notices.length > 0 && shownNotices.length === 0 && <p className="mt-2 text-[12.5px] text-muted">No notices in this queue.</p>}
        {shownNotices.length > 0 && (
          <Table label="Your notices" head={<><Th>Notice</Th><Th>Expected</Th><Th>Items</Th><Th>Status</Th></>}>
            {shownNotices.map((n) => (
              <tr key={n.ref} className="border-b border-line2 align-top">
                <td className="py-1 pr-2">{n.ref}</td>
                <td className="pr-2">{day(n.expectedAt)}</td>
                <td className="pr-2">{n.lines.map((l) => `${l.sku}, ${l.pallets} pallets`).join('; ')}</td>
                <td>
                  {NOTICE[n.status]}
                  {n.differences.map((d) => <div key={d.sku} className="text-amber">{d.sku}: {d.expected} pallets expected, {d.received} received</div>)}
                </td>
              </tr>
            ))}
          </Table>
        )}
        <NoticeForm onNotice={onNotice} />
      </section>
      <section>
        <h2 className="text-section font-semibold">Goods going out</h2>
        {view.requests.length > 0 && (
          <Table label="Your requests" head={<><Th>Order</Th><Th>Leave by</Th><Th>Items</Th><Th>Status</Th></>}>
            {view.requests.map((r) => (
              <tr key={r.id} className="border-b border-line2 align-top">
                <td className="py-1 pr-2">{r.orderRef}</td>
                <td className="pr-2">{day(r.wantedAt)}</td>
                <td className="pr-2">{r.lines.map((l) => `${l.sku}, ${units(l.units)} units`).join('; ')}</td>
                <td>{REQUEST[r.status]}{r.reason ? `: ${r.reason}` : ''}</td>
              </tr>
            ))}
          </Table>
        )}
        {view.pickLists.length > 0 && (
          <Table label="Your orders at the warehouse" head={<><Th>Order</Th><Th>Pallets picked</Th><Th>Status</Th></>}>
            {view.pickLists.map((p) => (
              <tr key={p.orderRef} className="border-b border-line2">
                <td className="py-1 pr-2">{p.orderRef}</td>
                <td className="pr-2">{p.pickedPallets} of {p.lines.reduce((a, l) => a + l.pallets, 0)}</td>
                <td>{REQUEST[p.status]}{p.shipmentRef ? ` on ${p.shipmentRef}, ${day(p.dispatchedAt!)}` : ''}</td>
              </tr>
            ))}
          </Table>
        )}
        <DispatchForm items={[...stock.keys()]} onDispatch={onDispatch} />
      </section>
      {view.dockSlots.length > 0 && (
        <section>
          <h2 className="text-section font-semibold">Dock slots</h2>
          <ul className="mt-1 text-[12.5px]" aria-label="Your dock slots">
            {view.dockSlots.map((s, i) => <li key={i}>{s.kind === 'receiving' ? 'Coming in' : 'Going out'}, {s.ref}: dock {s.dock}, {abs(s.start)}, {s.carrier} ({s.status})</li>)}
          </ul>
        </section>
      )}
      <section>
        <h2 className="text-section font-semibold">What you are charged</h2>
        <p className="mt-1 text-[12.5px] text-muted">Since {day(month.to)}: {inr(soFar.totalInr)} so far, before tax and any monthly minimum.</p>
        {month.totalInr > 0 && <><p className="mt-2 text-[12.5px]">{approved ? 'Last month’s bill, approved by the warehouse.' : 'Last month’s bill is a draft: the warehouse has not approved it yet.'}</p>
        <WarehouseBill bill={month} /></>}
        {view.approvedBills.filter((b) => b !== approved).map((b) => <p key={b.from} className="mt-1 text-[12.5px]">{day(b.from)} to {day(b.to - 864e5)}: {inr(b.totalInr)} before tax.</p>)}
      </section>
    </div>
  );
}

interface Row {
  sku: string;
  pallets: string;
  units: string;
}
const blank = (): Row => ({ sku: '', pallets: '', units: '' });
const used = (rows: Row[]) => rows.filter((r) => r.sku.trim() || r.pallets.trim() || r.units.trim());
const morning = (d: string) => new Date(`${d}T09:00`).getTime();
function Rows({ rows, set, pallets, items }: { rows: Row[]; set: (r: Row[]) => void; pallets: boolean; items?: string[] }) {
  const up = (i: number, p: Partial<Row>) => set(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const what = pallets ? 'Coming' : 'Sending';
  return (
    <div className="space-y-1">
      {items && <datalist id="portal-wms-items">{items.map((x) => <option key={x} value={x} />)}</datalist>}
      {rows.map((r, i) => (
        <div key={i} className="flex flex-wrap gap-1">
          <input className={cx(field, 'w-[170px]')} placeholder="Item" list={items ? 'portal-wms-items' : undefined} aria-label={`${what} item ${i + 1}`} value={r.sku} onChange={(e) => up(i, { sku: e.target.value })} />
          {pallets && <input className={cx(field, 'w-[80px]')} placeholder="Pallets" inputMode="numeric" aria-label={`${what} pallets ${i + 1}`} value={r.pallets} onChange={(e) => up(i, { pallets: e.target.value })} />}
          <input className={cx(field, 'w-[80px]')} placeholder="Units" inputMode="numeric" aria-label={`${what} units ${i + 1}`} value={r.units} onChange={(e) => up(i, { units: e.target.value })} />
        </div>
      ))}
      <Btn onClick={() => set([...rows, blank()])}>Add an item</Btn>
    </div>
  );
}
/** Sends once: the id is kept until the send goes through, so pressing again after a lost connection is no second one. */
function useSend() {
  const [id, setId] = useState(newId);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; say: string } | null>(null);
  const send = async (f: (id: string) => Promise<void>, done: string) => {
    setBusy(true);
    setSaid(null);
    try {
      await f(id);
      setId(newId());
      setSaid({ ok: true, say: done });
      return true;
    } catch (e) {
      setSaid({ ok: false, say: (e as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { send, busy, note: said && <p role="status" className={cx('text-[12.5px]', said.ok ? 'text-ok' : 'text-red')}>{said.say}</p> };
}
function NoticeForm({ onNotice }: { onNotice: OnNotice }) {
  const [f, setF] = useState({ ref: '', day: '' });
  const [rows, setRows] = useState<Row[]>([blank()]);
  const { send, busy, note } = useSend();
  return (
    <form
      className="mt-2 space-y-2"
      aria-label="Tell the warehouse what is coming"
      onSubmit={(e) => {
        e.preventDefault();
        void send(async (sendId) => {
          if (!f.ref.trim() || !f.day) throw new Error('Give the notice your reference and the day it arrives.');
          const lines = used(rows).map((r) => ({ sku: r.sku.trim(), pallets: Number(r.pallets || NaN), units: Number(r.units || NaN) }));
          if (!lines.length || lines.some((l) => !l.sku || !Number.isInteger(l.pallets) || l.pallets < 1 || !(l.units > 0))) throw new Error('Each line needs an item, whole pallets and the units on them.');
          await onNotice({ sendId, ref: f.ref.trim(), expectedAt: morning(f.day), lines });
        }, 'Sent to the warehouse.').then((ok) => { if (ok) { setF({ ref: '', day: '' }); setRows([blank()]); } });
      }}
    >
      <h3 className="font-medium">Tell the warehouse what is coming</h3>
      <div className="flex flex-wrap gap-2">
        <input className={field} aria-label="Your reference" placeholder="Your reference" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} />
        <input type="date" className={field} aria-label="Arrives on" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} />
      </div>
      <Rows rows={rows} set={setRows} pallets />
      <Btn kind="line" type="submit" busy={busy} disabled={busy}>Send the notice</Btn>
      <p className="text-[12px] text-muted">Sending the same reference again corrects the notice until the goods are received.</p>
      {note}
    </form>
  );
}
function DispatchForm({ items, onDispatch }: { items: string[]; onDispatch: OnDispatch }) {
  const [f, setF] = useState({ ref: '', day: '', note: '' });
  const [rows, setRows] = useState<Row[]>([blank()]);
  const { send, busy, note } = useSend();
  return (
    <form
      className="mt-2 space-y-2"
      aria-label="Ask for goods to be sent out"
      onSubmit={(e) => {
        e.preventDefault();
        void send(async (id) => {
          if (!f.ref.trim() || !f.day) throw new Error('Give your order reference and the day it should leave.');
          const lines = used(rows).map((r) => ({ sku: r.sku.trim(), units: Number(r.units || NaN) }));
          if (!lines.length || lines.some((l) => !l.sku || !(l.units > 0))) throw new Error('Each line needs an item and how many units to send.');
          await onDispatch({ requestId: `dr_${id}`, orderRef: f.ref.trim(), wantedAt: morning(f.day), ...(f.note.trim() ? { note: f.note.trim() } : {}), lines });
        }, 'Sent to the warehouse. It answers here.').then((ok) => { if (ok) { setF({ ref: '', day: '', note: '' }); setRows([blank()]); } });
      }}
    >
      <h3 className="font-medium">Ask for goods to be sent out</h3>
      <div className="flex flex-wrap gap-2">
        <input className={field} aria-label="Your order reference" placeholder="Your order reference" value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} />
        <input type="date" className={field} aria-label="Leave by" value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} />
        <input className={cx(field, 'w-[260px]')} aria-label="Note for the warehouse" placeholder="Note, such as where it goes" maxLength={400} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <Rows rows={rows} set={setRows} pallets={false} items={items} />
      <Btn kind="line" type="submit" busy={busy} disabled={busy}>Send the request</Btn>
      <p className="text-[12px] text-muted">The warehouse sends whole pallets, the oldest first, and tells you here if it cannot.</p>
      {note}
    </form>
  );
}
