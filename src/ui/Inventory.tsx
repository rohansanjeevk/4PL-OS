import { lazy, Suspense, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { LOC, LOCATIONS } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { ordersByShipment, type Forecast } from '@/kernel/stock';
import { fitSteps, runTwin } from '@/kernel/twin';
import { CAPACITY_WINDOW_D, HORIZON_D, MIN_COVER_D, actionErrors, filterStockPositions, shipmentImpact, projectInventory, sampleStock, type Position, type StockAction, type StockQueue } from '@/kernel/inventory';
import { Btn, cx, Empty, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';
import { Def } from './Explore';
import { useUi } from './Shell';
import { StockComparison, StockMoveSettings, useStockMoves } from './StockMoves';

// Loaded on demand so the packaging balance stays off the first screen (#2123).
const PackagingPanel = lazy(() => import('./Packaging').then((m) => ({ default: m.PackagingPanel })));

const place = (id?: string) => (id ? (LOC[id]?.name ?? id) : '');
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const days = (v: number) => (v >= HORIZON_D ? `over ${HORIZON_D}` : v < 10 ? v.toFixed(1) : String(Math.round(v)));
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const STATE: Record<Position['state'], { label: string; tone: string }> = {
  recount: { label: 'Recount', tone: 'text-red' },
  out: { label: 'Out of stock', tone: 'text-red' },
  low: { label: `Under ${MIN_COVER_D} days`, tone: 'text-amber' },
  ok: { label: 'Covered', tone: 'text-ok' },
  'no rate': { label: 'No rate yet', tone: 'text-muted' },
};

/** Orders → Stock by site (#127): positions, days of cover, inbound with its arrival range, what to move, and site capacity. */
export function InventoryView() {
  const k = useKernel();
  const ui = useUi();
  const now = k.now;
  const [fc, setFc] = useState<{ map: Forecast; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [site, setSite] = useState('');
  const [queue, setQueue] = useState<StockQueue>('all');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [form, setForm] = useState({ kind: 'count', site: '', sku: '', qty: '' });
  const [cap, setCap] = useState<Record<string, string>>({});
  const byShip = useMemo(() => ordersByShipment(k.orders), [k.orders]);
  const inv = useMemo(() => projectInventory(k.events, k.shipments.values(), now, fc?.map, byShip), [k.events, k.shipments, now, fc, byShip]);
  const moves = useStockMoves(inv, now); // weighed by cost unless an admin chose the fixed rule (#421)
  const ideas = moves.ideas;
  const sim = k.workspace === 'sandbox';
  const own = useMemo(() => [...k.shipments.values()], [k.shipments]);
  const twinReady = own.length >= 20 || (k.radarSource === 'network' && !!k.panel?.ships.length);
  const runTheTwin = () => {
    setBusy(true);
    setTimeout(() => {
      try {
        const net = k.radarSource === 'network' && k.panel ? k.panel.ships : [];
        const model = fitSteps([...net, ...own, ...k.archived.values()], Date.now());
        const res = runTwin(model, own.filter((s) => !s.actualDelivery), Date.now(), null, k.radar?.incidents ?? [], 300);
        setFc({ map: new Map(res.ships.map((x) => [x.sid, x.base.grid])), at: Date.now() });
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  const useSample = async () => {
    if (!k.canSimulate) return;
    const t = Date.now();
    for (const [i, e] of sampleStock(k.shipments.values(), t, 7, byShip).entries()) await k.record(e, 'inv', `sample:${t}:${i}`);
  };
  const approve = async (a: StockAction) => {
    const err = actionErrors(inv, a);
    if (err.length) return setMsg({ ok: false, t: err.join(' ') });
    await k.record({ type: 'STOCK_ACTION_APPROVED', action: a }, 'inv', `act:${a.id}`);
    setMsg({ ok: true, t: `${a.kind === 'transfer' ? 'Transfer' : 'Replenishment'} approved. Nothing is ordered or moved from here: it stays on order until someone records it as moved.` });
  };
  const close = async (a: StockAction, outcome: 'moved' | 'cancelled') => {
    const t = Date.now();
    if (outcome === 'moved') {
      if (a.kind === 'transfer' && a.from) await k.record({ type: 'STOCK_MOVED', kind: 'dispatch', moves: [{ site: a.from, sku: a.sku, qty: a.qty, at: t }], ref: a.id }, 'inv', `out:${a.id}`);
      await k.record({ type: 'STOCK_MOVED', kind: 'receipt', moves: [{ site: a.to, sku: a.sku, qty: a.qty, at: t }], ref: a.id }, 'inv', `in:${a.id}`);
    }
    await k.record({ type: 'STOCK_ACTION_CLOSED', actionId: a.id, outcome }, 'inv', `close:${a.id}`);
  };
  const saveForm = async () => {
    const qty = Number(form.qty);
    if (!form.site || !form.sku.trim() || !(qty >= 0) || (form.kind !== 'count' && !(qty > 0))) return setMsg({ ok: false, t: 'Choose a site, name the item and give a quantity.' });
    const t = Date.now();
    const sku = form.sku.trim();
    if (form.kind === 'count') await k.record({ type: 'STOCK_COUNTED', at: t, counts: [{ site: form.site, sku, qty }] }, 'inv', `count:${form.site}:${sku}:${t}`);
    else await k.record({ type: 'STOCK_MOVED', kind: form.kind === 'receipt' ? 'receipt' : 'dispatch', moves: [{ site: form.site, sku, qty, at: t }] }, 'inv', `move:${form.site}:${sku}:${t}`);
    setForm({ ...form, sku: '', qty: '' });
    setMsg({ ok: true, t: 'Recorded.' });
  };
  const atSite = inv.positions.filter((p) => !site || p.site === site);
  const queueOptions: readonly QueueOption<StockQueue>[] = (
    [
      ['attention', 'Needs attention', 'Queue: stock positions needing attention'],
      ['recount', 'Recount', 'Queue: stock positions to recount'],
      ['short', `Out or under ${MIN_COVER_D} days`, 'Queue: stock positions out or under minimum cover'],
      ['covered', 'Covered', 'Queue: covered stock positions'],
      ['no-rate', 'No rate yet', 'Queue: stock positions with no rate yet'],
      ['all', 'All positions', 'Queue: every stock position'],
    ] as const
  ).map(([v, label, aria]) => [v, label, aria, filterStockPositions(atSite, v).length]);
  const shown = queueShown(atSite, filterStockPositions(atSite, queue), queueOptions.map((o) => o[3]));
  const low = inv.positions.filter((p) => p.state === 'low' || p.state === 'out').length;
  const siteIds = [...new Set(inv.positions.map((p) => p.site))].sort();
  return (
    <div className="scroll-y h-full text-body" aria-label="Stock by site">
      <PageHead
        title={!inv.positions.length ? 'Stock by site' : low ? `${low} item${low === 1 ? '' : 's'} under ${MIN_COVER_D} days of cover` : `Every item has ${MIN_COVER_D} days of cover or more`}
        sub={
          <>
            <Intro className="" more="A position is the latest count plus receipts and less dispatches since. How long it lasts is worked out at the recent rate of use.">
              What each site holds, how long it lasts and what is on its way. A person approves each suggestion; nothing is ordered or moved from here.
            </Intro>
            {sim && <div className="text-small text-amber">Practice data: shipments are simulated{inv.hasSample ? ', and the counts, dispatches and capacities are sample records' : ''}.</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-1">
      {msg && <div className={cx('mt-2', msg.ok ? 'text-ok' : 'text-red')}>{msg.t}</div>}
      {inv.positions.length === 0 ? (
        <div className="mt-3">
          <Empty title="No stock on record">
            {k.canSimulate ? 'Load a simulation first, then use sample stock records to practise, or record a count below.' : 'Record a count below, or connect a stock feed.'}
          </Empty>
          {k.canSimulate && (
            <div className="mt-2">
              <Btn kind="solid" onClick={useSample}>
                Use sample stock records
              </Btn>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2" data-testid="inv-summary">
            <span>
              <b>{inv.positions.length}</b> items at <b>{siteIds.length}</b> sites
            </span>
            <span className={cx(low > 0 && 'text-amber')}>
              <b>{low}</b> under {MIN_COVER_D} days of cover
            </span>
            <span>
              <b>{ideas.length}</b> suggestion{ideas.length === 1 ? '' : 's'}
            </span>
            {k.canSimulate && !inv.hasSample && (
              <Btn kind="line" onClick={useSample}>
                Use sample stock records
              </Btn>
            )}
            <span className="ml-auto flex items-center gap-2 text-[12px] text-muted">
              {fc ? (
                <>
                  <span>Arrival ranges from the twin, run {day(fc.at)}</span>
                  <Btn onClick={() => setFc(null)}>Use the predicted ETA</Btn>
                </>
              ) : (
                <>
                  <span>Arrivals from each shipment’s predicted ETA, no range</span>
                  <Btn busy={!!busy} kind="line" disabled={busy || !twinReady} onClick={runTheTwin} title={twinReady ? 'Run 300 futures of every open shipment for a range on each arrival' : 'The twin needs at least 20 shipments to learn from'}>
                    {busy ? 'Running…' : 'Run the twin for arrival ranges'}
                  </Btn>
                </>
              )}
            </span>
          </div>

          <ShipmentImpact positions={inv.positions} now={now} onShip={(id) => ui.select(id)} />

          <h2 className="mt-6 text-section font-semibold">What to move or order</h2>
          {ideas.length === 0 && inv.actions.length === 0 ? (
            <p className="mt-1 text-muted">
              {moves.setup.plan.method === 'cost'
                ? moves.plans.length
                  ? `Nothing to suggest: for every item that may run short in the next ${moves.setup.plan.minCoverD} days, doing nothing costs less than any move on the figures below.`
                  : `Nothing to suggest: no item with a rate of use runs short in the next ${moves.setup.plan.minCoverD} days, counting what is on its way.`
                : `Nothing to suggest: every item with a rate of use has at least ${moves.setup.plan.minCoverD} days of cover counting what is on its way.`}
            </p>
          ) : (
            <table className="mt-1 w-full max-w-[1100px]" aria-label="Suggestions">
              <tbody>
                {ideas.map((a) => (
                  <tr key={a.id} className="border-b border-line2 align-top">
                    <td className="py-1.5 font-medium sm:w-[110px]">{a.kind === 'transfer' ? 'Transfer' : 'Replenish'}</td>
                    <td className="mono whitespace-nowrap py-1.5 sm:w-[120px]">{a.sku}</td>
                    <td className="tnum py-1.5 sm:w-[90px] text-right">{n0(a.qty)} units</td>
                    <td className="py-1.5 pl-4 max-sm:min-w-[200px]">
                      {a.kind === 'transfer' ? `${place(a.from)} → ${place(a.to)}` : `to ${place(a.to)}`}
                      <div className="text-[12px] text-muted">
                        {a.why}.
                      </div>
                    </td>
                    <td className="w-[110px] py-1.5 text-right">
                      <Btn kind="solid" disabled={!k.canWrite} onClick={() => approve(a)}>
                        Approve
                      </Btn>
                    </td>
                  </tr>
                ))}
                {inv.actions.map((a) => (
                  <tr key={a.id} className="border-b border-line2 align-top" data-testid="inv-action">
                    <td className="py-1.5 text-ok">{a.kind === 'transfer' ? 'Transfer' : 'Replenishment'} approved</td>
                    <td className="mono py-1.5">{a.sku}</td>
                    <td className="tnum py-1.5 text-right">{n0(a.qty)} units</td>
                    <td className="py-1.5 pl-4 max-sm:min-w-[200px]">
                      {a.kind === 'transfer' ? `${place(a.from)} → ${place(a.to)}` : `to ${place(a.to)}`}
                      <div className="text-[12px] text-muted">
                        Approved by {k.nameOf(a.by)} on {day(a.at)}. On order until it is recorded as moved.
                      </div>
                    </td>
                    <td className="py-1.5 text-right">
                      <span className="flex justify-end gap-1.5">
                        <Btn kind="line" disabled={!k.canWrite} onClick={() => close(a, 'moved')}>
                          Record as moved
                        </Btn>
                        <Btn disabled={!k.canWrite} onClick={() => close(a, 'cancelled')}>
                          Cancel
                        </Btn>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <StockComparison plans={moves.plans} windowD={moves.setup.plan.minCoverD} />
          <StockMoveSettings setup={moves.setup} owner={moves.owner} />

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <h2 className="text-section font-semibold">
              Positions
              <Def name={OTHER_DEFINITIONS.stockOnHand.name} text={OTHER_DEFINITIONS.stockOnHand.definition} />
            </h2>
            <select className={input} value={site} onChange={(e) => setSite(e.target.value)} aria-label="Site">
              <option value="">All sites</option>
              {siteIds.map((s) => (
                <option key={s} value={s}>
                  {place(s)}
                </option>
              ))}
            </select>
          </div>
          <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={atSite.length} shown={shown.length} groupLabel="Filter stock positions by queue" countTestId="stock-queue-count" />
          {atSite.length > 0 && !shown.length && <p className="mt-2 text-muted">No positions in this queue{site ? ` at ${place(site)}` : ''}.</p>}
          <div className="max-lg:overflow-x-auto">
          <table className="mt-1 w-full" aria-label="Stock positions">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Item</th>
                <th className="font-medium">Site</th>
                <th className="text-right font-medium">On hand</th>
                <th className="text-right font-medium">Use a day</th>
                <th className="text-right font-medium">
                  Days of cover
                  <Def name={OTHER_DEFINITIONS.daysOfCover.name} text={OTHER_DEFINITIONS.daysOfCover.definition} />
                </th>
                <th className="pl-4 font-medium">On its way</th>
                <th className="text-right font-medium">Cover with inbound</th>
                <th className="pl-4 font-medium">State</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 120).map((p) => {
                const next = p.inbound[0];
                return (
                  <tr key={p.key} className="tnum border-b border-line2 align-top">
                    <td className="py-1.5">
                      <span className="mono">{p.sku}</span>
                      <div className="text-[12px] text-muted">{p.description}</div>
                    </td>
                    <td>{place(p.site)}</td>
                    <td className="text-right">
                      {n0(p.onHand)}
                      <div className="text-[11.5px] text-muted">{p.noCount ? 'movements only, no count' : `counted ${day(p.countedAt!)}`}</div>
                    </td>
                    <td className="text-right">
                      {p.daily == null ? '—' : p.daily.toFixed(1)}
                      {p.dailyLo != null && p.dailyHi != null && (
                        <div className="text-[11.5px] text-muted">
                          {p.dailyLo.toFixed(1)} to {p.dailyHi.toFixed(1)} over {p.weeks} weeks
                        </div>
                      )}
                    </td>
                    <td className="text-right">
                      {p.coverD == null ? '—' : days(p.coverD)}
                      {p.coverLoD != null && <div className="text-[11.5px] text-muted">{days(p.coverLoD)} to {p.coverHiD != null ? days(p.coverHiD) : `over ${HORIZON_D}`}</div>}
                    </td>
                    <td className="pl-4">
                      {p.inboundQty ? (
                        <>
                          {n0(p.inboundQty)} on {p.inbound.length} shipment{p.inbound.length === 1 ? '' : 's'}
                          <div className="text-[11.5px] text-muted">
                            next{' '}
                            <button className="mono hover:underline" onClick={() => ui.select(next.sid)}>
                              {next.ref}
                            </button>{' '}
                            {day(next.at)}
                            {next.lo != null && next.hi != null ? ` (${day(next.lo)} to ${day(next.hi)})` : ''}
                          </div>
                        </>
                      ) : (
                        <span className="text-muted">nothing</span>
                      )}
                      {p.onOrder > 0 && <div className="text-[11.5px] text-muted">{n0(p.onOrder)} on order (approved here)</div>}
                      {p.reserved > 0 && <div className="text-[11.5px] text-muted">{n0(p.reserved)} promised to another site</div>}
                      {p.awaitingReceipt > 0 && <div className="text-[11.5px] text-amber">{n0(p.awaitingReceipt)} delivered, receipt not recorded: not counted</div>}
                    </td>
                    <td className="text-right">
                      {p.outInD == null ? '—' : `${days(p.outInD)} days`}
                      {p.outInLateD != null && p.outInD != null && p.outInLateD < p.outInD - 0.05 && <div className="text-[11.5px] text-amber">{days(p.outInLateD)} if arrivals are at the late end</div>}
                    </td>
                    <td className={cx('pl-4', STATE[p.state].tone)}>{STATE[p.state].label}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          {shown.length > 120 && <p className="mt-1 text-muted">Showing the 120 most pressing of {shown.length}. Choose a site or queue to narrow the list.</p>}
          <p className="mt-1 text-[12px] text-muted">Cover with inbound is an estimate: it assumes dispatches continue at the recent rate and each arrival lands at the middle of its range.</p>

          <h2 className="mt-6 text-section font-semibold">
            Site capacity
            <Def name={OTHER_DEFINITIONS.siteCapacity.name} text={OTHER_DEFINITIONS.siteCapacity.definition} />
          </h2>
          <table className="mt-1 w-full max-w-[1100px]" aria-label="Site capacity">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 font-medium">Site</th>
                <th className="text-right font-medium">Held</th>
                <th className="text-right font-medium">Capacity</th>
                <th className="text-right font-medium">Used</th>
                <th className="text-right font-medium">Booked to arrive in {CAPACITY_WINDOW_D} days</th>
                <th className="text-right font-medium">Would leave at the recent rate</th>
                <th className="pl-4 font-medium" />
              </tr>
            </thead>
            <tbody>
              {inv.sites.map((s) => (
                <tr key={s.site} className="tnum border-b border-line2">
                  <td className="py-1.5">{place(s.site)}</td>
                  <td className="text-right">{n0(s.used)} units</td>
                  <td className="text-right">
                    <span className="inline-flex items-center gap-1.5">
                      <input
                        className={cx(input, 'w-[90px] text-right')}
                        inputMode="numeric"
                        placeholder={s.units != null ? String(s.units) : 'not set'}
                        value={cap[s.site] ?? ''}
                        onChange={(e) => setCap({ ...cap, [s.site]: e.target.value })}
                        aria-label={`Capacity of ${place(s.site)}`}
                      />
                      <Btn
                        disabled={!k.canWrite || !(Number(cap[s.site]) > 0)}
                        onClick={async () => {
                          await k.record({ type: 'SITE_CAPACITY_SET', caps: [{ site: s.site, units: Number(cap[s.site]) }] }, 'inv', `cap:${s.site}:${Date.now()}`);
                          setCap({ ...cap, [s.site]: '' });
                        }}
                      >
                        Set
                      </Btn>
                    </span>
                  </td>
                  <td className={cx('text-right', s.units != null && s.used > s.units && 'text-red')}>{s.units != null ? `${Math.round((s.used / s.units) * 100)}%` : '—'}</td>
                  <td className="text-right">{n0(s.arriving)} units</td>
                  <td className="text-right">{s.leaving == null ? '—' : `${n0(s.leaving)} units (estimate)`}</td>
                  <td className={cx('pl-4', s.tight ? 'text-amber' : 'text-muted')}>{s.units == null ? 'Capacity not set' : s.tight ? 'What is held and what is booked to arrive do not fit together' : 'Fits'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <Suspense fallback={null}>
        <PackagingPanel />
      </Suspense>

      <h2 className="mt-6 text-section font-semibold">Record a count or a movement</h2>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <select className={input} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} aria-label="What to record">
          <option value="count">Count</option>
          <option value="receipt">Receipt</option>
          <option value="dispatch">Dispatch</option>
        </select>
        <select className={input} value={form.site} onChange={(e) => setForm({ ...form, site: e.target.value })} aria-label="At site">
          <option value="">Site…</option>
          {LOCATIONS.filter((l) => l.kind === 'dc' || l.kind === 'plant' || l.kind === 'customer').map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <input className={cx(input, 'w-[140px]')} placeholder="Item code" value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} aria-label="Item code" />
        <input className={cx(input, 'w-[100px]')} placeholder="Units" inputMode="numeric" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} aria-label="Units" />
        <Btn kind="line" disabled={!k.canWrite} onClick={saveForm}>
          Record
        </Btn>
        <span className="text-muted">A count replaces the position from now; receipts and dispatches adjust it.</span>
      </div>
      </div>
    </div>
  );
}

function ShipmentImpact({ positions, now, onShip }: { positions: Position[]; now: number; onShip: (id: string) => void }) {
  const [selected, select] = useState('');
  const [delay, change] = useState('48');
  const shipments = new Map(positions.flatMap((p) => p.inbound.map((a) => [a.sid, a.ref] as const)));
  const sid = shipments.has(selected) ? selected : shipments.keys().next().value ?? '';
  const hours = delay.trim() ? Number(delay) : NaN;
  const rows = shipmentImpact(positions, sid, hours, now);
  const until = (d: number) => d >= HORIZON_D ? 'No shortage within ' + HORIZON_D + ' days' :
    d <= 0 ? 'Now' : 'In ' + (d * 24).toFixed(1) + ' h';
  return (
    <details className="mt-4 rounded border border-line bg-panel p-3 text-[12px]">
      <summary className="cursor-pointer font-semibold">Shipment dependencies · What if an inbound delivery slips?</summary>
      <p className="my-2 text-muted">Simulated delay across all sites. Uses current demand rates and central arrival estimates. No stock is moved or reserved.</p>
      {!sid ? <p>No confirmed inbound lines to model.</p> : <>
        <div className="flex flex-wrap items-end gap-3">
          <label>Inbound shipment<select className={cx(input, 'block')} value={sid} onChange={(e) => select(e.target.value)}>
            {[...shipments].map(([id, ref]) => <option key={id} value={id}>{ref}</option>)}
          </select></label>
          <label>Extra delay (hours)<input className={cx(input, 'block w-28')} type="number" min="0" max={HORIZON_D * 24} value={delay} onChange={(e) => change(e.target.value)} /></label>
          <button className="underline" onClick={() => onShip(sid)}>Open shipment</button>
        </div>
        {!rows.length && <p role="alert">Enter a delay from 0 to {HORIZON_D * 24} hours.</p>}
        {rows.map(({ p, lines, impact }) => (
          <div key={p.key} className="mt-3 border-t border-line pt-2">
            <b>{place(p.site)} · {p.sku}</b> {p.description}
            {lines.map((l, i) => <p key={i}>{l.po || 'No purchase order reference'} · {l.qty} units · {l.basis === 'twin' ? 'Twin' : 'ETA'} with delay {day(l.at)}
              {l.needBy != null && <> · Needed {day(l.needBy)} · {l.at > l.needBy ? 'Late' : 'On time'}</>}</p>)}
            {!impact ? <p>Stockout unknown. Check the stock count and usage history.</p> : <>
              <p>First stockout · {until(impact.before)} → <b>{until(impact.after)}</b></p>
              <p>Peak shortfall over the next {impact.end.toFixed(1)} days · {impact.beforeGap} → <b>{impact.gap} units</b></p>
              {impact.gap > 0 && <p className="text-amber">Possible sources after reservations and 30 days of cover · {impact.sources.map((q) => place(q.site) + ' (' + q.units + ' units)').join(', ') || 'None verified'}</p>}
            </>}
          </div>
        ))}
        <p className="mt-2 text-muted">Shortfalls run through the delayed arrival or {HORIZON_D} days, whichever comes first. Source balances may be shared across shortages. Check ownership, lead time and capacity before arranging a transfer.</p>
      </>}
    </details>
  );
}
