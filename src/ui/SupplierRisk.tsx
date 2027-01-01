import { useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import type { KernelEvent } from '@/kernel/types';
import { OTHER_DEFINITIONS } from '@/kernel/metrics';
import { projectInventory } from '@/kernel/inventory';
import { ordersByShipment } from '@/kernel/stock';
import {
  SUPPLIER_ROWS_HEADER,
  SUPPLY_KIND_LABEL,
  RECOVERY_D,
  LOW_COVER_D,
  concentration,
  disruptionErrors,
  filterConcentration,
  isTier1,
  linkErrors,
  nodeErrors,
  readSupplierRows,
  projectSupply,
  sampleSupply,
  sampleSupplyStock,
  stakes,
  supplierName,
  tierOf,
  tier1Site,
  type ConcentrationQueue,
  type SubSupplier,
  type SupplyDisruption,
  type SupplyKind,
  type SupplyLink,
} from '@/kernel/suppliers';
import { Btn, cx, Intro, PageHead } from './bits';
import { QueueFilter, queueShown, type QueueOption } from './QueueFilter';
import { Def } from './Explore';
import { useUi } from './Shell';
import { Inbound } from './Inbound';

const D = 864e5;
const input = 'h-7 rounded-[4px] border border-line bg-raise px-2 text-[16px] sm:text-[12.5px]';
const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayAt = (s: string, end = false) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(`${s}T${end ? '23:59:59' : '00:00:00'}Z`) : NaN);
const days = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)} d`;
const siteName = (id: string) => LOC[id]?.name ?? id;
const clientName = (id: string) => CLIENT[id]?.name ?? id;

/** Network → Supplier risk (#419): each client's suppliers beyond tier 1, disruptions recorded against them, the
 *  order lines and shipments at risk with cover from stock, and items that depend on one supplier or one country. */
export function SupplierRisk() {
  const k = useKernel();
  const ui = useUi();
  const now = k.now;
  const map = k.supply;
  const risk = k.supplyRisk;
  const named = k.onboarding.names;
  const sim = k.workspace === 'sandbox';
  const byShip = useMemo(() => ordersByShipment(k.orders), [k.orders]);
  const st = useMemo(() => stakes(k.shipments.values(), k.orders.values(), byShip), [k.shipments, k.orders, byShip]);
  const conc = useMemo(() => concentration(map, k.shipments.values(), k.orders.values(), byShip), [map, k.shipments, k.orders, byShip]);
  const clients = useMemo(() => [...new Set([...[...st.keys()].map((x) => x.slice(0, x.indexOf('|'))), ...[...map.nodes.values()].map((n) => n.clientId)])].sort(), [st, map]);
  const [client, setClient] = useState('');
  const [concQueue, setConcQueue] = useState<ConcentrationQueue>('all');
  const cl = client || clients[0] || '';
  const tier1 = useMemo(() => [...new Set([...[...st.keys()].filter((x) => x.startsWith(`${cl}|`)), ...[...map.links.values()].filter((l) => l.clientId === cl && isTier1(l.to)).map((l) => l.to)])].sort(), [st, map, cl]);
  const subs = [...map.nodes.values()].filter((n) => n.clientId === cl).sort((a, b) => (tierOf(map, a.id) ?? 99) - (tierOf(map, b.id) ?? 99) || a.name.localeCompare(b.name));
  const concRows = conc.filter((c) => !cl || c.clientId === cl);
  const concOptions: readonly QueueOption<ConcentrationQueue>[] = [
    ['one-tier1', 'One tier 1 supplier', 'Queue: items with one tier 1 supplier', filterConcentration(concRows, 'one-tier1').length],
    ['chokepoint', 'Chokepoint behind every tier 1', 'Queue: items with a chokepoint behind every tier 1 supplier', filterConcentration(concRows, 'chokepoint').length],
    ['one-country', 'Tier 1 all in one country', 'Queue: items whose tier 1 suppliers are all in one country', filterConcentration(concRows, 'one-country').length],
    ['all', 'All', 'Queue: every concentrated item', concRows.length],
  ];
  const shownConc = queueShown(concRows, filterConcentration(concRows, concQueue), concOptions.map((o) => o[3]));
  const name = (r: string) => supplierName(map, r, named);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [nf, setNf] = useState({ name: '', country: '', region: '', supplies: '' });
  const [lf, setLf] = useState({ from: '', to: '', skus: '' });
  const [df, setDf] = useState({ kind: 'closure' as SupplyKind, target: '', country: '', region: '', from: '', until: '', source: '', note: '' });
  const [paste, setPaste] = useState<string | null>(null);
  const write = (e: { type: string } & Record<string, unknown>, key: string) => k.record(e, 'suppliers', `${key}:${Date.now()}`);

  const useSample = async () => {
    if (!k.canSimulate) return;
    const t = Date.now();
    const evs = sampleSupply(k.canSimulate, k.shipments.values(), k.orders.values(), t, byShip);
    if (!evs.length) return setMsg({ ok: false, t: 'No simulated shipment is waiting to be picked up with order lines on it. Generate some shipments first.' });
    for (const [i, e] of evs.entries()) await write(e, `sample:${i}`);
    // stock for the items on that map, so the risk cascade can say which sites run out (#1153)
    const sampleMap = projectSupply(evs.map((e, i) => ({ ...e, id: `s${i}`, aggregateId: '', shipmentId: '', occurredAt: t, recordedAt: t + i, source: 'sim', actor: '' }) as unknown as KernelEvent));
    for (const [i, e] of sampleSupplyStock(k.canSimulate, sampleMap, st, projectInventory(k.events, k.shipments.values(), t, undefined, byShip).positions, t).entries()) await k.record(e, 'inv', `supply-sample:${t}:${i}`);
    const first = evs[0];
    if (first.type === 'SUPPLIER_NODE_SET') setClient(first.node.clientId);
    setMsg({ ok: true, t: 'Sample supplier map, a sample closure and simulated stock counts for its items recorded.' });
  };
  const addNode = async () => {
    const node: SubSupplier = { id: `s${Date.now().toString(36)}`, clientId: cl, name: nf.name.trim(), country: nf.country.trim().toUpperCase(), ...(nf.region.trim() ? { region: nf.region.trim() } : {}), ...(nf.supplies.trim() ? { supplies: nf.supplies.trim() } : {}) };
    const e = nodeErrors(node);
    if (e.length) return setMsg({ ok: false, t: e.join(' ') });
    await write({ type: 'SUPPLIER_NODE_SET', node }, `node:${node.id}`);
    setNf({ name: '', country: nf.country, region: '', supplies: '' });
    setMsg({ ok: true, t: `${node.name} added. Now say whom it supplies.` });
  };
  const addLink = async () => {
    const link: SupplyLink = { clientId: cl, from: lf.from, to: lf.to, skus: lf.skus.split(/[;,\s]+/).filter(Boolean) };
    const e = linkErrors(map, link);
    if (e.length) return setMsg({ ok: false, t: e.join(' ') });
    await write({ type: 'SUPPLIER_LINK_SET', link }, `link:${link.from}>${link.to}`);
    setLf({ from: '', to: '', skus: '' });
    setMsg({ ok: true, t: 'Link recorded.' });
  };
  const addDisruption = async () => {
    const from = dayAt(df.from),
      until = df.until ? dayAt(df.until, true) : undefined;
    const region = df.target === '' || df.target === '_area';
    const d: SupplyDisruption = {
      id: `d${Date.now().toString(36)}`,
      kind: df.kind,
      ...(region ? { country: df.country.trim().toUpperCase(), ...(df.region.trim() ? { region: df.region.trim() } : {}) } : { supplier: df.target }),
      from,
      ...(until != null ? { until } : {}),
      source: df.source.trim(),
      ...(df.note.trim() ? { note: df.note.trim() } : {}),
    };
    const e = disruptionErrors(map, d);
    if (e.length) return setMsg({ ok: false, t: e.join(' ') });
    await write({ type: 'SUPPLY_DISRUPTION_SET', disruption: d }, `dis:${d.id}`);
    setDf({ ...df, from: '', until: '', source: '', note: '' });
    setMsg({ ok: true, t: 'Disruption recorded. What it puts at risk is listed below, and each shipment at risk gets an exception.' });
  };
  const readPaste = async () => {
    const r = readSupplierRows(paste ?? '', cl, map, tier1, named);
    if (r.errors.length) return setMsg({ ok: false, t: `Nothing recorded. ${r.errors.slice(0, 5).join(' ')}${r.errors.length > 5 ? ` And ${r.errors.length - 5} more.` : ''}` });
    for (const [i, e] of r.events.entries()) await write(e, `rows:${i}`);
    setPaste(null);
    setMsg({ ok: true, t: `${r.events.filter((e) => e.type === 'SUPPLIER_NODE_SET').length} suppliers and ${r.events.filter((e) => e.type === 'SUPPLIER_LINK_SET').length} links recorded.` });
  };
  const disruptions = [...map.disruptions.values()].sort((a, b) => b.from - a.from);
  const where = (d: SupplyDisruption) => (d.supplier ? name(d.supplier) : `${d.region ? `${d.region}, ` : ''}${d.country}`);

  return (
    <div className="scroll-y h-full text-body" aria-label="Supplier risk">
      <PageHead
        title={risk.risks.length ? `${risk.risks.length} supplier disruption${risk.risks.length === 1 ? '' : 's'} running` : 'No supplier disruption is running'}
        sub={
          <>
            <Intro className="" more={<>A client’s tier 1 supplier is the site its orders ship from. Add the suppliers behind it, say which items depend on each, and record a strike, fire, closure, flood or sanctions at a supplier or across a region. The order lines not yet handed over that depend on it are listed with the days of cover from stock at the receiving site, and each shipment at risk gets an exception.</>}>
              The suppliers behind each client’s orders, and which orders and stock are at risk when something happens to one. The map is internal: clients never see it.
            </Intro>
            {sim && <div className="text-small text-amber">Practice data: shipments are simulated{map.hasSample ? ', and the sample suppliers and closure are made up, with the stock counts behind them' : ''}.</div>}
          </>
        }
      />
      <div className="px-5 pb-6 pt-1">
      {msg && (
        <div className={cx('mt-2', msg.ok ? 'text-ok' : 'text-red')} role="status">
          {msg.t}
        </div>
      )}
      {k.canSimulate && !map.hasSample && (
        <div className="mt-2">
          <Btn kind="line" disabled={!k.canWrite} onClick={useSample}>
            Use a sample supplier map
          </Btn>
        </div>
      )}

      {/* ---------- at risk ---------- */}
      <div className="mt-4 flex items-baseline gap-2">
        <h2 className="text-section font-semibold">At risk now</h2>
        <Def name={OTHER_DEFINITIONS.supplyAtRisk.name} text={OTHER_DEFINITIONS.supplyAtRisk.definition} />
      </div>
      {risk.risks.length === 0 ? (
        <p className="text-muted" data-testid="supply-none">No disruption is running.</p>
      ) : (
        risk.risks.map((r) => (
          <div key={r.d.id} className="mt-2 rounded-[4px] border border-line" data-testid="supply-risk">
            <div className="flex flex-wrap items-baseline gap-x-3 border-b border-line bg-raise px-3 py-1.5">
              <b>
                {SUPPLY_KIND_LABEL[r.d.kind]} at {where(r.d)}
              </b>
              <span className="text-muted">
                from {date(r.d.from)}
                {r.d.until != null ? ` to ${date(r.d.until)}` : ', no end date'} · source: {r.d.source}
              </span>
              <span>
                {r.lines.length} order line{r.lines.length === 1 ? '' : 's'} at risk{r.clients.length ? ` for ${r.clients.map(clientName).join(', ')}` : ''}
              </span>
            </div>
            {r.tier1.length > 0 && (
              <div className="px-3 py-1 text-muted">
                {r.tier1.map((t) => (
                  <div key={t.tier1}>
                    {t.path.map(name).join(' → ')}
                    {t.skus ? ` (items ${[...t.skus].join(', ')})` : ' (all items)'}
                  </div>
                ))}
              </div>
            )}
            {r.lines.length === 0 ? (
              <p className="px-3 pb-2 text-muted">{r.hit.length ? 'Nothing waiting to be handed over depends on it.' : 'No supplier on the map is in that place.'}</p>
            ) : (
              <table className="w-full" aria-label="Order lines at risk">
                <thead className="text-left text-muted">
                  <tr>
                    <th className="px-3 py-1 font-normal">Client</th>
                    <th className="px-2 font-normal">Tier 1 supplier</th>
                    <th className="px-2 font-normal">Item</th>
                    <th className="px-2 text-right font-normal">Qty</th>
                    <th className="px-2 font-normal">Order or shipment</th>
                    <th className="px-2 font-normal">Hand-over</th>
                    <th className="px-2 font-normal">Need by</th>
                    <th className="px-2 font-normal">Receiving site</th>
                    <th className="px-2 font-normal">Cover from stock</th>
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map((l, i) => (
                    <tr key={`${l.id}:${l.po ?? ''}:${l.sku}:${i}`} className="border-t border-line">
                      <td className="px-3 py-1">{clientName(l.clientId)}</td>
                      <td className="px-2">{name(l.tier1)}</td>
                      <td className="px-2">
                        <span className="mono">{l.sku}</span> <span className="text-muted">{l.description}</span>
                      </td>
                      <td className="px-2 text-right">{l.qty.toLocaleString('en-IN')}</td>
                      <td className="px-2">
                        {l.kind === 'shipment' ? (
                          <button className="mono hover:underline" onClick={() => ui.select(l.id)}>
                            {l.ref}
                          </button>
                        ) : (
                          <span>
                            Order <span className="mono">{l.ref}</span> <span className="text-muted">(not on a shipment yet)</span>
                          </span>
                        )}
                        {l.po && l.kind === 'shipment' ? <span className="text-muted"> PO {l.po}</span> : null}
                      </td>
                      <td className="px-2">{date(l.handover)}</td>
                      <td className="px-2">{date(l.needBy)}</td>
                      <td className="px-2">{siteName(l.site)}</td>
                      <td className={cx('px-2', l.low ? 'text-amber' : 'text-ok')}>
                        {l.coverD != null ? `${days(l.coverD)}${l.coverLoD != null && l.coverHiD != null && (Math.round(l.coverLoD) !== Math.round(l.coverD) || Math.round(l.coverHiD) !== Math.round(l.coverD)) ? ` (${days(l.coverLoD)} to ${days(l.coverHiD)})` : ''}` : 'no rate on record'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ))
      )}
      <p className="mt-1 text-[11.5px] text-faint">
        Lines count when their planned hand-over is on or after the start and no more than {RECOVERY_D} days after the last day (an assumption: the time a supplier takes to catch up). Under {LOW_COVER_D} days of cover, or none on record, makes the shipment’s exception high. Cover is measured stock; whether the line arrives is not estimated here.
      </p>

      {/* ---------- record a disruption ---------- */}
      <h2 className="mt-6 text-section font-semibold">Disruptions</h2>
      {disruptions.length > 0 && (
        <ul className="mt-1 space-y-1" aria-label="Disruptions recorded">
          {disruptions.map((d) => (
            <li key={d.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className={cx(d.until != null && d.until + D <= now && 'text-muted')}>
                {SUPPLY_KIND_LABEL[d.kind]} at {where(d)}, {date(d.from)}
                {d.until != null ? ` to ${date(d.until)}` : ' onwards'}
                {d.until != null && d.until + D <= now ? ' (ended)' : ''}
              </span>
              <span className="text-muted">
                {d.source}
                {d.note ? ` · ${d.note}` : ''}
                {d.sample ? ' · sample' : ''}
              </span>
              <button className="text-muted hover:text-ink" disabled={!k.canWrite} onClick={() => write({ type: 'SUPPLY_DISRUPTION_SET', disruption: { id: d.id }, removed: true }, `dis:${d.id}:rm`)}>
                Withdraw
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Record a disruption">
        <select className={input} value={df.kind} onChange={(e) => setDf({ ...df, kind: e.target.value as SupplyKind })} aria-label="What happened">
          {(Object.keys(SUPPLY_KIND_LABEL) as SupplyKind[]).map((x) => (
            <option key={x} value={x}>
              {SUPPLY_KIND_LABEL[x]}
            </option>
          ))}
        </select>
        <select className={input} value={df.target} onChange={(e) => setDf({ ...df, target: e.target.value })} aria-label="Where">
          <option value="">A country or region</option>
          {subs.map((n) => (
            <option key={n.id} value={n.id}>
              {n.name} (tier {tierOf(map, n.id) ?? '?'})
            </option>
          ))}
          {tier1.map((t) => (
            <option key={t} value={t}>
              {name(t)} (tier 1)
            </option>
          ))}
        </select>
        {(df.target === '' || df.target === '_area') && (
          <>
            <input className={cx(input, 'w-[70px]')} placeholder="Country" value={df.country} onChange={(e) => setDf({ ...df, country: e.target.value })} aria-label="Country" />
            <input className={cx(input, 'w-[130px]')} placeholder="Region (optional)" value={df.region} onChange={(e) => setDf({ ...df, region: e.target.value })} aria-label="Region" />
          </>
        )}
        <input className={input} type="date" value={df.from} onChange={(e) => setDf({ ...df, from: e.target.value })} aria-label="From" />
        <input className={input} type="date" value={df.until} onChange={(e) => setDf({ ...df, until: e.target.value })} aria-label="Last day (optional)" />
        <input className={cx(input, 'w-[180px]')} placeholder="Source" value={df.source} onChange={(e) => setDf({ ...df, source: e.target.value })} aria-label="Source" />
        <input className={cx(input, 'w-[180px]')} placeholder="Note (optional)" value={df.note} onChange={(e) => setDf({ ...df, note: e.target.value })} aria-label="Note" />
        <Btn kind="line" disabled={!k.canWrite} onClick={addDisruption}>
          Record
        </Btn>
      </div>

      {/* ---------- the map ---------- */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <h2 className="text-section font-semibold">Supplier map</h2>
        <select className={input} value={cl} onChange={(e) => setClient(e.target.value)} aria-label="Client">
          {clients.map((c) => (
            <option key={c} value={c}>
              {clientName(c)}
            </option>
          ))}
        </select>
        {map.loops > 0 && <span className="text-amber">{map.loops} link{map.loops === 1 ? '' : 's'} ignored because each would have made a loop.</span>}
      </div>
      {!cl ? (
        <p className="text-muted">No client has orders or shipments yet.</p>
      ) : (
        <>
          <table className="mt-1 w-full" aria-label="Supplier map">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 font-normal">Supplier</th>
                <th className="px-2 font-normal">Tier</th>
                <th className="px-2 font-normal">Where</th>
                <th className="px-2 font-normal">Makes</th>
                <th className="px-2 font-normal">Supplies</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tier1.map((t) => (
                <tr key={t} className="border-t border-line">
                  <td className="py-1">{name(t)}</td>
                  <td className="px-2">1</td>
                  <td className="px-2">{LOC[tier1Site(t)]?.country ?? ''}</td>
                  <td className="px-2 text-muted">ships the client’s orders</td>
                  <td className="px-2 text-muted">{clientName(cl)}</td>
                  <td />
                </tr>
              ))}
              {subs.map((n) => (
                <tr key={n.id} className="border-t border-line">
                  <td className="py-1">{n.name}</td>
                  <td className="px-2">{tierOf(map, n.id) ?? <span className="text-amber">not linked</span>}</td>
                  <td className="px-2">
                    {n.region ? `${n.region}, ` : ''}
                    {n.country}
                  </td>
                  <td className="px-2">{n.supplies ?? ''}</td>
                  <td className="px-2">
                    {[...map.links.values()]
                      .filter((l) => l.from === n.id)
                      .map((l) => (
                        <div key={l.to} className="flex items-baseline gap-2">
                          <span>
                            {name(l.to)}
                            <span className="text-muted">{l.skus.length ? ` · items ${l.skus.join(', ')}` : ' · all items'}</span>
                          </span>
                          <button className="text-muted hover:text-ink" disabled={!k.canWrite} onClick={() => write({ type: 'SUPPLIER_LINK_SET', link: { clientId: cl, from: l.from, to: l.to, skus: [] }, removed: true }, `link:${l.from}>${l.to}:rm`)}>
                            Remove
                          </button>
                        </div>
                      ))}
                  </td>
                  <td className="px-2 text-right">
                    <button className="text-muted hover:text-ink" disabled={!k.canWrite} onClick={() => write({ type: 'SUPPLIER_NODE_SET', node: { id: n.id, clientId: n.clientId, name: n.name, country: n.country }, removed: true }, `node:${n.id}:rm`)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {tier1.length === 0 && <p className="text-muted">This client has no orders or shipments waiting at a supplier, so no tier 1 site to link to yet.</p>}
          <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Add a supplier">
            <input className={cx(input, 'w-[200px]')} placeholder="Supplier name" value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} aria-label="Supplier name" />
            <input className={cx(input, 'w-[70px]')} placeholder="Country" value={nf.country} onChange={(e) => setNf({ ...nf, country: e.target.value })} aria-label="Supplier country" />
            <input className={cx(input, 'w-[130px]')} placeholder="Region" value={nf.region} onChange={(e) => setNf({ ...nf, region: e.target.value })} aria-label="Supplier region" />
            <input className={cx(input, 'w-[160px]')} placeholder="What it makes" value={nf.supplies} onChange={(e) => setNf({ ...nf, supplies: e.target.value })} aria-label="What it makes" />
            <Btn kind="line" disabled={!k.canWrite} onClick={addNode}>
              Add supplier
            </Btn>
            <Btn kind="ghost" disabled={!k.canWrite} onClick={() => setPaste(paste == null ? '' : null)}>
              Paste rows from a sheet
            </Btn>
          </div>
          {paste != null && (
            <div className="mt-2">
              <p className="text-muted">
                One row per supplier, columns in this order: {SUPPLIER_ROWS_HEADER.join(', ')}. “Supplies to” is a supplier on the map or in the same rows, or a tier 1 site by its name. Items are separated by ; or spaces; none means all. A row with an error refuses the whole paste.
              </p>
              <textarea className="mt-1 h-24 w-full max-w-[860px] rounded-[4px] border border-line bg-raise p-2 font-mono text-[12px]" value={paste} onChange={(e) => setPaste(e.target.value)} aria-label="Rows from a sheet" />
              <div>
                <Btn kind="line" onClick={readPaste}>
                  Check and record
                </Btn>
              </div>
            </div>
          )}
          {subs.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label="Add a link">
              <select className={input} value={lf.from} onChange={(e) => setLf({ ...lf, from: e.target.value })} aria-label="Supplier">
                <option value="">Supplier…</option>
                {subs.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
              <span>supplies</span>
              <select className={input} value={lf.to} onChange={(e) => setLf({ ...lf, to: e.target.value })} aria-label="Supplies">
                <option value="">…</option>
                {tier1.map((t) => (
                  <option key={t} value={t}>
                    {name(t)} (tier 1)
                  </option>
                ))}
                {subs
                  .filter((n) => n.id !== lf.from)
                  .map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.name}
                    </option>
                  ))}
              </select>
              <input className={cx(input, 'w-[200px]')} placeholder="Items (blank for all)" value={lf.skus} onChange={(e) => setLf({ ...lf, skus: e.target.value })} aria-label="Items that depend on it" />
              <Btn kind="line" disabled={!k.canWrite} onClick={addLink}>
                Add link
              </Btn>
            </div>
          )}
        </>
      )}

      {/* ---------- concentration ---------- */}
      <div className="mt-5 flex items-baseline gap-2">
        <h2 className="text-section font-semibold">Items that depend on one supplier or one country</h2>
        <Def name={OTHER_DEFINITIONS.supplyConcentration.name} text={OTHER_DEFINITIONS.supplyConcentration.definition} />
      </div>
      {concRows.length === 0 ? (
        <p className="text-muted">None for this client.</p>
      ) : (
        <>
          <QueueFilter options={concOptions} value={concQueue} onChange={setConcQueue} total={concRows.length} shown={shownConc.length} groupLabel="Concentration queue" countTestId="concentration-queue-count" />
          {!shownConc.length && <p className="mt-1 text-muted">No items in this queue.</p>}
          <div className="overflow-x-auto">
            <table className="mt-1 w-full" aria-label="Concentration">
              <thead className="text-left text-muted">
                <tr>
                  <th className="py-1 font-normal">Item</th>
                  <th className="px-2 font-normal">Tier 1 suppliers</th>
                  <th className="px-2 font-normal">Depends on</th>
                </tr>
              </thead>
              <tbody>
                {shownConc.slice(0, 200).map((c) => (
                  <tr key={`${c.clientId}|${c.sku}`} className="border-t border-line">
                    <td className="py-1">
                      <span className="mono">{c.sku}</span> <span className="text-muted">{c.description}</span>
                    </td>
                    <td className="px-2">{c.tier1.map(name).join(', ')}</td>
                    <td className="px-2">
                      {[c.tier1.length === 1 ? `one tier 1 supplier, ${name(c.tier1[0])}` : '', c.chokepoints.length ? `${c.chokepoints.map(name).join(', ')} behind every tier 1 supplier` : '', c.oneCountry ? `tier 1 suppliers all in ${c.oneCountry}` : ''].filter(Boolean).join('; ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Inbound />
      </div>
    </div>
  );
}
