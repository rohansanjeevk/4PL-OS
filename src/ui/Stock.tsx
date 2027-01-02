import { useMemo, useState } from 'react';
import { clientWord } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, LOCATIONS, SAMPLE_SKUS } from '@/kernel/ref';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { UNCONFIRMED_D, filterSites, lineViews, ordersByShipment, stockAtRisk, type Forecast, type LineView, type PlanLine, type SiteQueue, type SiteRisk } from '@/kernel/stock';
import { fitSteps, runTwin } from '@/kernel/twin';
import type { ShipmentState } from '@/kernel/types';
import { useUi } from './Shell';
import { Def } from './Explore';
import { OpenClaim } from './Claims';
import { Btn, Chevron, cx, rowOpen } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { day } from './format';
import { TRANSIT_DAYS, lateInboundLines, projectInbound } from '@/kernel/inbound';
import { RecallTracePanel } from './RecallTrace';

const place = (id: string) => LOC[id]?.name ?? id;
export const gapText = (h: number) => (Math.abs(h) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)} days` : `${Math.round(Math.abs(h))} h`);
const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const STATE_TEXT: Record<LineView['state'], string> = { short: 'Short', 'at risk': 'At risk', covered: 'Covered', 'arrived late': 'Arrived late', 'arrived on time': 'On time', unconfirmed: 'Delivery not confirmed' };
const stateTone = (s: LineView['state']) => (s === 'short' || s === 'arrived late' ? 'text-red font-medium' : s === 'at risk' ? 'text-amber font-medium' : 'text-muted');

/** What the arrival times rest on, in words. */
const basisText = (l: LineView) => (l.arrival.basis === 'delivered' ? 'delivered' : l.arrival.basis === 'twin' ? 'twin, middle future' : 'predicted ETA');

/** The tower panel: order lines that will arrive after the site needs them, by client and site. */
export function StockPanel() {
  const k = useKernel();
  const ui = useUi();
  const [fc, setFc] = useState<{ map: Forecast; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [queue, setQueue] = useState<SiteQueue>('all');
  const byShip = useMemo(() => ordersByShipment(k.orders), [k.orders]);
  const risk = useMemo(() => stockAtRisk(k.shipments.values(), k.now, fc?.map, byShip), [k.shipments, k.now, fc, byShip]);
  const own = useMemo(() => [...k.shipments.values()], [k.shipments]);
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
  const short = risk.lines.filter((l) => l.state === 'short');
  const units = short.reduce((a, l) => a + l.qty, 0);
  const inbound = useMemo(() => lateInboundLines(projectInbound(k.events), k.now), [k.events, k.now]);
  const queueOptions: readonly QueueOption<SiteQueue>[] = [
    ['short', 'Short', 'Queue: sites short of stock', filterSites(risk.sites, 'short').length],
    ['at-risk-only', 'At risk only', 'Queue: sites at risk only', filterSites(risk.sites, 'at-risk-only').length],
    ['all', 'All sites', 'Queue: every site at risk', filterSites(risk.sites, 'all').length],
  ];
  const shownSites = queueShown(risk.sites, filterSites(risk.sites, queue), queueOptions.map(([, , , count]) => count));
  const twinReady = own.length >= 20 || (k.radarSource === 'network' && !!k.panel?.ships.length);
  return (
    <>
    <section className="border-b border-line bg-bg" aria-label="Stock at risk">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 pb-2 pt-4">
        <h2 className="text-[14px] font-semibold">
          Stock at risk
          <Def name={OTHER_DEFINITIONS.stockAtRisk.name} text={OTHER_DEFINITIONS.stockAtRisk.definition} />
        </h2>
        <span className="text-[12.5px] text-muted">
          {risk.open
            ? `${short.length ? `${short.length} order line${short.length === 1 ? '' : 's'} (${units.toLocaleString('en-IN')} units) will arrive after the site needs them` : 'No order line is due to arrive after its need-by date'}${risk.lines.length > short.length ? `; ${risk.lines.length - short.length} more at risk` : ''}. ${risk.open} open lines on ${risk.shipmentsWithLines} shipment${risk.shipmentsWithLines === 1 ? '' : 's'}.`
            : 'No order lines are recorded on the shipments in transit.'}
        </span>
        <span className="ml-auto flex items-center gap-2 text-[12px] text-muted">
          {fc ? (
            <>
              <span>Arrivals from the twin, run {when(fc.at)}</span>
              <Btn onClick={() => setFc(null)}>Use the predicted ETA</Btn>
            </>
          ) : (
            <>
              <span>Arrivals from each shipment's predicted ETA</span>
              <Btn busy={!!busy} kind="line" disabled={busy || !twinReady || !risk.open} onClick={runTheTwin} title={twinReady ? 'Run 300 futures of every open shipment and read the chance each line misses its date' : 'The twin needs at least 20 shipments to learn from'}>
                {busy ? 'Running the twin…' : 'Check against the twin'}
              </Btn>
            </>
          )}
        </span>
      </div>
      {risk.shipmentsWithout > 0 && (
        <p className="px-5 pb-1.5 text-[12px] text-muted">
          {risk.shipmentsWithout} shipment{risk.shipmentsWithout === 1 ? ' in transit has' : 's in transit have'} no order lines recorded and {risk.shipmentsWithout === 1 ? 'is' : 'are'} not counted. Lines come from the orders booked onto a shipment, or are entered when it is registered.
        </p>
      )}
      {risk.unconfirmed.length > 0 && <Unconfirmed lines={risk.unconfirmed} onShip={(id) => ui.select(id)} />}
      {k.workspace === 'sandbox' && risk.open > 0 && <p className="px-5 pb-1.5 text-[12px] text-amber">Sandbox: these order lines and need-by dates are simulated.</p>}
      {inbound.length > 0 && (
        <p className="px-5 pb-1.5 text-[12px]" data-testid="stock-inbound-late">
          <span className="font-medium text-amber">Not yet shipped by suppliers:</span> {inbound.length} purchase order line{inbound.length === 1 ? '' : 's'} will miss {inbound.length === 1 ? 'its' : 'their'} due date
          {' '}({inbound.slice(0, 3).map((x) => `${x.po.ref} line ${x.line.line}, ${x.line.sku} at ${place(x.line.site)}, ${x.gapD} d`).join('; ')}{inbound.length > 3 ? '; and more' : ''}).{' '}
          <span className="text-muted">From what suppliers said, with {TRANSIT_DAYS} days in transit assumed; see Network, Supplier risk.</span>
        </p>
      )}
      {risk.sites.length > 0 && (
        <QueueFilter options={queueOptions} value={queue} onChange={setQueue} total={risk.sites.length} shown={shownSites.length} groupLabel="Stock at risk queue" countTestId="stock-site-queue-count" className="px-5 pb-1.5" />
      )}
      {!!risk.sites.length && !shownSites.length && <p className="px-5 pb-1.5 text-[12px] text-muted">No sites in this queue.</p>}
      {shownSites.length > 0 && (
        <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-[12.5px]">
          <thead>
            <tr className="text-[11.5px] text-muted">
              <th className="border-y border-line px-5 py-1.5 text-left font-medium">{clientWord(k.teamKind, { capital: true })} and site</th>
              <th className="border-y border-line px-3 py-1.5 text-right font-medium">Short</th>
              <th className="border-y border-line px-3 py-1.5 text-right font-medium">At risk</th>
              <th className="border-y border-line px-3 py-1.5 text-right font-medium">Units</th>
              <th className="border-y border-line px-3 py-1.5 text-left font-medium">First needed</th>
              <th className="border-y border-line px-3 py-1.5 text-right font-medium">Longest without</th>
              <th className="border-y border-line px-5 py-1.5 text-right font-medium">Shipments</th>
            </tr>
          </thead>
          <tbody>
            {shownSites.slice(0, 8).map((s) => (
              <SiteRow key={s.key} s={s} open={open === s.key} onToggle={() => setOpen(open === s.key ? null : s.key)} onShip={(id) => ui.select(id)} />
            ))}
          </tbody>
        </table>
        </div>
      )}
      {shownSites.length > 8 && <p className="px-5 py-1.5 text-[12px] text-muted">The 8 most urgent of {shownSites.length} shown client sites.</p>}
    </section>
    <RecallTracePanel />
    </>
  );
}

function Unconfirmed({ lines, onShip }: { lines: LineView[]; onShip: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ships = new Set(lines.map((l) => l.sid)).size;
  return (
    <div className="px-5 pb-1.5 text-[12px] text-muted">
      <button className="hover:text-ink hover:underline" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Chevron open={open} className="align-[-1px]" /> {lines.length} line{lines.length === 1 ? '' : 's'} on {ships} shipment{ships === 1 ? '' : 's'} more than {UNCONFIRMED_D} days past planned delivery with no word from the carrier: delivery not confirmed, so not counted as short.
      </button>
      {open && (
        <div className="mt-1.5 rounded-[5px] border border-line bg-panel px-3 py-2 text-ink">
          <LineTable lines={lines} onShip={onShip} />
        </div>
      )}
    </div>
  );
}

function SiteRow({ s, open, onToggle, onShip }: { s: SiteRisk; open: boolean; onToggle: () => void; onShip: (id: string) => void }) {
  const cell = 'border-b border-line2 px-3 py-1.5';
  return (
    <>
      <tr className={cx('cursor-pointer hover:bg-hover', open && 'bg-sel')} {...rowOpen(onToggle)} aria-expanded={open}>
        <td className={cx(cell, 'pl-5')}>
          <Chevron open={open} className="mr-1.5 align-[-1px]" />
          <span className="font-medium">{CLIENT[s.clientId]?.short ?? s.clientId}</span> <span className="text-muted">· {place(s.site)}</span>
        </td>
        <td className={cx(cell, 'tnum text-right', s.short > 0 && 'font-medium text-red')}>{s.short || ''}</td>
        <td className={cx(cell, 'tnum text-right', s.atRisk > 0 && 'text-amber')}>{s.atRisk || ''}</td>
        <td className={cx(cell, 'tnum text-right')}>{s.units.toLocaleString('en-IN')}</td>
        <td className={cx(cell, 'tnum whitespace-nowrap')}>{day(s.firstNeedBy)}</td>
        <td className={cx(cell, 'tnum text-right')}>{s.worstGapH > 0 ? gapText(s.worstGapH) : '—'}</td>
        <td className={cx(cell, 'tnum pr-5 text-right')}>{s.shipments}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} className="border-b border-line bg-panel px-5 py-2">
            <LineTable lines={s.lines} onShip={onShip} />
          </td>
        </tr>
      )}
    </>
  );
}

/** Order lines with when each is needed, when it arrives, and how long the site goes without it. */
export function LineTable({ lines, onShip, showShipment = true }: { lines: LineView[]; onShip?: (id: string) => void; showShipment?: boolean }) {
  const head = 'border-b border-line px-2 py-1 text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line2 px-2 py-1';
  const anyChance = lines.some((l) => l.chance != null);
  const anyRec = lines.some((l) => l.received !== undefined);
  return (
    <table className="w-full border-collapse text-[12.5px]">
      <thead>
        <tr>
          <th className={cx(head, 'text-left')}>Item</th>
          <th className={cx(head, 'text-left')}>PO</th>
          <th className={cx(head, 'text-right')}>Qty</th>
          <th className={cx(head, 'text-left')}>Needed by</th>
          <th className={cx(head, 'text-left')}>Arrives</th>
          <th className={cx(head, 'text-right')}>Site without it</th>
          {anyChance && <th className={cx(head, 'text-right')}>Chance it is late</th>}
          {anyRec && <th className={cx(head, 'text-right')}>Received</th>}
          <th className={cx(head, 'text-left')}>State</th>
          {showShipment && <th className={cx(head, 'text-left')}>Shipment</th>}
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={`${l.sid}|${l.key}`}>
            <td className={cell}>
              <span className="mono text-[11.5px] text-muted">{l.sku}</span> {l.description}
            </td>
            <td className={cx(cell, 'mono text-[11.5px]')}>{l.po ?? '—'}</td>
            <td className={cx(cell, 'tnum text-right')}>{l.qty.toLocaleString('en-IN')}</td>
            <td className={cx(cell, 'tnum whitespace-nowrap')}>{when(l.needBy)}</td>
            <td className={cx(cell, 'tnum whitespace-nowrap')}>
              {when(l.arrival.at)} <span className="text-[11px] text-muted">({basisText(l)})</span>
            </td>
            <td className={cx(cell, 'tnum whitespace-nowrap text-right', l.gapH > 0 && 'font-medium')}>{l.gapH > 0 ? `from ${day(l.needBy)}, ${gapText(l.gapH)}` : `${gapText(-l.gapH)} to spare`}</td>
            {anyChance && <td className={cx(cell, 'tnum text-right')}>{l.chance == null ? '—' : `${Math.round(l.chance * 100)}%`}</td>}
            {anyRec && <td className={cx(cell, 'tnum text-right')}>{l.received === undefined ? '' : l.received === null ? <span className="text-muted">not recorded</span> : <span className={cx(l.received < l.qty && 'font-medium text-red')}>{l.received.toLocaleString('en-IN')}</span>}</td>}
            <td className={cx(cell, stateTone(l.state))}>{STATE_TEXT[l.state]}</td>
            {showShipment && (
              <td className={cx(cell, 'mono text-[11.5px]')}>
                {onShip ? (
                  <button className="hover:underline" onClick={() => onShip(l.sid)}>
                    {l.ref}
                  </button>
                ) : (
                  l.ref
                )}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** On the shipment: its order lines, and the count at the site once delivered. */
export function ShipmentLines({ s, canWrite }: { s: ShipmentState; canWrite: boolean }) {
  const k = useKernel();
  const byShip = useMemo(() => ordersByShipment(k.orders), [k.orders]);
  const lines = useMemo(() => lineViews(s, undefined, byShip, k.now), [s, byShip, k.now]);
  const [counting, setCounting] = useState(false);
  const [claiming, setClaiming] = useState(false);
  if (!lines.length) return null;
  const short = lines.filter((l) => l.state === 'short' || l.state === 'arrived late');
  const quiet = lines.some((l) => l.state === 'unconfirmed');
  return (
    <section className="border-t border-line px-4 py-3">
      <h3 className="mb-1 text-[12.5px] font-semibold">Order lines</h3>
      <p className="mb-1.5 text-[12px] text-muted">
        {quiet
          ? `More than ${UNCONFIRMED_D} days past planned delivery with no word from the carrier: confirm with the carrier or the site whether it was delivered.`
          : short.length
          ? `${short.length} of ${lines.length} line${lines.length === 1 ? '' : 's'} ${s.actualDelivery ? 'arrived' : 'will arrive'} after the site needed ${short.length === 1 ? 'it' : 'them'}.`
          : lines.length === 1
            ? `The line ${s.actualDelivery ? 'arrived by the date the site needed it' : 'is due to arrive by the date the site needs it'}.`
            : `All ${lines.length} lines ${s.actualDelivery ? 'arrived by the dates the site needed them' : 'are due to arrive by the dates the site needs them'}.`}{' '}
        {!s.actualDelivery && 'Arrival is the predicted ETA; the tower can check it against the twin.'}
      </p>
      <div className="overflow-x-auto">
        <LineTable lines={lines} showShipment={false} />
      </div>
      {s.actualDelivery && canWrite && !counting && (
        <Btn kind="line" className="mt-2" onClick={() => setCounting(true)}>
          {lines.some((l) => l.received != null) ? 'Correct the count received' : 'Record the count received'}
        </Btn>
      )}
      {counting && <CountForm s={s} lines={lines} onDone={() => setCounting(false)} />}
      {s.actualDelivery && canWrite && lines.some((l) => l.received != null && l.received < l.qty) && !k.claims.some((c) => c.shipmentId === s.id && c.kind === 'shortage') && (
        <Btn kind="line" className="ml-2 mt-2" onClick={() => setClaiming(true)}>
          Open a shortage claim
        </Btn>
      )}
      {claiming && <OpenClaim s={s} kind="shortage" onClose={() => setClaiming(false)} />}
    </section>
  );
}

function CountForm({ s, lines, onDone }: { s: ShipmentState; lines: LineView[]; onDone: () => void }) {
  const k = useKernel();
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.key, String(l.received ?? l.qty)])));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const bad = lines.filter((l) => !(Number(qty[l.key]) >= 0) || qty[l.key].trim() === '');
  const field = 'tnum h-7 w-20 rounded-[4px] border border-line bg-raise px-2 text-right text-[16px] sm:text-[12.5px]';
  return (
    <div className="mt-2 rounded-[5px] border border-line bg-raise p-3">
      <div className="mb-1.5 text-[12.5px] font-medium">Count received at {place(lines[0].site)}</div>
      <div className="space-y-1">
        {lines.map((l) => (
          <label key={l.key} className="flex items-center gap-2 text-[12.5px]">
            <span className="min-w-0 flex-1 truncate">
              <span className="mono text-[11.5px] text-muted">{l.sku}</span> {l.description} <span className="text-muted">· ordered {l.qty.toLocaleString('en-IN')}</span>
            </span>
            <input className={field} inputMode="numeric" value={qty[l.key]} onChange={(e) => setQty({ ...qty, [l.key]: e.target.value })} aria-label={`Received ${l.description}`} />
          </label>
        ))}
      </div>
      <input className="mt-2 h-7 w-full rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]" placeholder="Note, for example damaged cartons (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
      {bad.length > 0 && <p className="mt-1 text-[12px] text-red">Enter a count of zero or more for every line.</p>}
      <div className="mt-2 flex gap-2">
        <Btn
          kind="solid"
          disabled={busy || bad.length > 0}
          onClick={async () => {
            setBusy(true);
            try {
              await k.recordReceipt(s.id, lines.map((l) => ({ sku: l.sku, po: l.po, qty: Math.round(Number(qty[l.key])) })), note);
              onDone();
            } finally {
              setBusy(false);
            }
          }}
        >
          Save the count
        </Btn>
        <Btn onClick={onDone}>Cancel</Btn>
      </div>
    </div>
  );
}

// ---------- entering lines on a new shipment ----------
export interface LineForm {
  sku: string;
  description: string;
  qty: string;
  needBy: string; // yyyy-mm-dd
  po: string;
  site: string;
}
export const blankLine = (): LineForm => ({ sku: '', description: '', qty: '', needBy: '', po: '', site: '' });
/** End of the need-by day, local time: a site that needs it on the 18th can take it until the day ends. */
export const toPlanLines = (ls: LineForm[]): PlanLine[] =>
  ls.map((l) => ({ sku: l.sku.trim() || l.description.trim(), description: l.description.trim() || l.sku.trim(), qty: Number(l.qty), needBy: l.needBy ? new Date(`${l.needBy}T23:59:00`).getTime() : NaN, po: l.po.trim() || undefined, site: l.site || undefined }));

export function LinesEditor({ lines, setLines, clientId, destination }: { lines: LineForm[]; setLines: (l: LineForm[]) => void; clientId: string; destination: string }) {
  const field = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
  const known = SAMPLE_SKUS[clientId] ?? [];
  const set = (i: number, p: Partial<LineForm>) => setLines(lines.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <div>
      <div className="mb-1 text-[12.5px] font-semibold">Order lines (optional)</div>
      <p className="mb-1.5 text-[12px] text-muted">What the shipment carries and when the site needs it. With these, a delay shows as items short at the site, not only as a late shipment.</p>
      {known.length > 0 && (
        <datalist id="known-skus">
          {known.map(([sku, d]) => (
            <option key={sku} value={sku}>
              {d}
            </option>
          ))}
        </datalist>
      )}
      <div className="space-y-1.5">
        {lines.map((l, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <label className="text-[12px] text-muted">
              Item code
              <input className={cx(field, 'mono mt-0.5 block w-32')} list="known-skus" value={l.sku} onChange={(e) => set(i, { sku: e.target.value, description: l.description || known.find(([s]) => s === e.target.value)?.[1] || '' })} />
            </label>
            <label className="text-[12px] text-muted">
              Description
              <input className={cx(field, 'mt-0.5 block w-52')} value={l.description} onChange={(e) => set(i, { description: e.target.value })} />
            </label>
            <label className="text-[12px] text-muted">
              Quantity
              <input className={cx(field, 'tnum mt-0.5 block w-20')} inputMode="numeric" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} />
            </label>
            <label className="text-[12px] text-muted">
              Needed by
              <input type="date" className={cx(field, 'mt-0.5 block')} value={l.needBy} onChange={(e) => set(i, { needBy: e.target.value })} />
            </label>
            <label className="text-[12px] text-muted">
              PO
              <input className={cx(field, 'mono mt-0.5 block w-32')} value={l.po} onChange={(e) => set(i, { po: e.target.value })} />
            </label>
            <label className="text-[12px] text-muted">
              Site
              <select className={cx(field, 'mt-0.5 block max-w-[180px]')} value={l.site} onChange={(e) => set(i, { site: e.target.value })}>
                <option value="">{destination ? `Destination (${place(destination)})` : 'Destination'}</option>
                {[...LOCATIONS]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <Btn onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove</Btn>
          </div>
        ))}
        <Btn kind="line" onClick={() => setLines([...lines, blankLine()])}>
          Add an order line
        </Btn>
      </div>
    </div>
  );
}

