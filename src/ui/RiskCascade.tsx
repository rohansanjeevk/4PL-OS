// Risk & resilience → stress test: the risk cascade (#834). Choose a node to lose; the sites, carriers and lanes that
// share its shipments in flight and the clients behind them turn amber as they draw on cover and red when their time
// to survive runs out before the time to recover, day by day on a scrubber. The figures are the stress test's own
// (TTR, TTS, counted cover or the assumed cover), so the picture and the table above always agree.
// A supplier from the supplier map (Network → Supplier risk) can be the node lost too (#1033): its order lines, the sites
// that receive them and the client, with survival from recorded stock cover only.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { NodeResult } from '@/kernel/risk';
import { RISK_SCOPE_LABEL } from '@/kernel/risk';
import type { ShipmentState } from '@/kernel/types';
import { cascade, cascadeSuppliers, filterCascadeNodes, keyDays, outAt, statusAt, STATUS_LABEL, supplierCascade, supplierKey, type Cascade, type CascadeNode, type CascadeNodeQueue, type NodeStatus } from '@/kernel/cascade';
import type { Position } from '@/kernel/inventory';
import { supplierName, tierOf, type Stake, type SupplyMap } from '@/kernel/suppliers';
import { CLIENT } from '@/kernel/ref';
import { cx } from './bits';
import { VizFrame, useReducedMotion } from './viz3d/VizFrame';
import { tokenColor, useTokenColors } from './pagecolour';
import type { CascadeData } from './viz3d/cascadeScene';
import { placeAround, type Box } from './viz3d/names';

const loadCascade = () => import('./viz3d/cascadeScene').then((m) => m.mountCascade);
const toneCls: Record<NodeStatus, string> = { lost: 'text-red', out: 'text-red', drawing: 'text-amber', recovering: 'text-amber', recovered: 'text-ok', unknown: 'text-muted' };
const toneVar = (s: NodeStatus) => (s === 'lost' || s === 'out' ? 'var(--red)' : s === 'recovered' ? 'var(--ok)' : s === 'unknown' ? 'var(--muted)' : 'var(--amber)');
const d1 = (v: number) => v.toFixed(1);

/** What the supplier map and the stock ledger say, for a supplier as the node lost. */
export interface CascadeSupply {
  map: SupplyMap;
  held: Map<string, Stake[]>;
  positions: readonly Position[];
  named?: Map<string, string>;
  now: number;
}

export function RiskCascade({ results, ships, shockDays, recoveryDays, nameOf, supply }: { supply: CascadeSupply; results: NodeResult[]; ships: () => Iterable<ShipmentState>; shockDays: number; recoveryDays: number; nameOf: (scope: NodeResult['node']['scope'], subject: string) => string }) {
  const ttr = shockDays + recoveryDays;
  const options = useMemo(() => results.filter((r) => r.node.shipments > 0).slice(0, 80), [results]);
  const suppliers = useMemo(
    () => cascadeSuppliers(supply.map).map((ref) => {
      const of = (id: string) => CLIENT[id]?.short ?? id;
      const client = ref.includes('|') ? ref.slice(0, ref.indexOf('|')) : (supply.map.nodes.get(ref)?.clientId ?? '');
      return { ref, key: supplierKey(ref), label: `${supplierName(supply.map, ref, supply.named)} (tier ${tierOf(supply.map, ref) ?? 1}, ${of(client)})` };
    }),
    [supply.map, supply.named],
  );
  const canPick = useMemo(() => new Set([...options.map((o) => o.node.key), ...suppliers.map((s) => s.key)]), [options, suppliers]);
  const first = options[0]?.node.key ?? suppliers[0]?.key ?? '';
  const [failed, setFailed] = useState(first);
  useEffect(() => {
    if (!canPick.has(failed)) setFailed(first);
  }, [canPick, first, failed]);
  const c: Cascade | null = useMemo(() => {
    if (!failed) return null;
    const sup = suppliers.find((s) => s.key === failed);
    return sup ? supplierCascade(sup.ref, supply.map, supply.held, supply.positions, { shockDays, ttrDays: ttr, now: supply.now }) : cascade(failed, ships(), results, { shockDays, ttrDays: ttr });
  }, [failed, results, shockDays, ttr, suppliers, supply]); // eslint-disable-line react-hooks/exhaustive-deps
  const [day, setDay] = useState(0);
  const [queue, setQueue] = useState<CascadeNodeQueue>('all');
  const [play, setPlay] = useState(false);
  const reduced = useReducedMotion();
  const maxDay = ttr + 2;
  useEffect(() => setDay((d) => Math.min(d, maxDay)), [maxDay]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!play || reduced) return;
    timer.current = setInterval(() => {
      setDay((d) => {
        if (d + 0.5 > maxDay) {
          setPlay(false);
          return maxDay;
        }
        return d + 0.5;
      });
    }, 260);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [play, reduced, maxDay]);

  const names = useMemo(() => {
    const m: Record<string, string> = {};
    for (const n of c?.nodes ?? []) m[n.key] = n.scope === 'client' ? `Client: ${CLIENT[n.subject]?.short ?? n.subject}` : n.scope === 'supplier' ? `Supplier: ${supplierName(supply.map, n.subject, supply.named)}` : `${RISK_SCOPE_LABEL[n.scope]}: ${n.subject ? nameOf(n.scope, n.subject) : 'not recorded'}`;
    return m;
  }, [c, nameOf, supply.map, supply.named]);
  const colors = useTokenColors(() => ({ red: tokenColor('--red', '#bf2f1c'), amber: tokenColor('--amber', '#a8660a'), ok: tokenColor('--ok', '#2b7a4b'), line: tokenColor('--line', '#dedbd3'), muted: tokenColor('--muted', '#60646b'), ink: tokenColor('--ink', '#17191c') }));
  const data: CascadeData | null = useMemo(() => (c ? { c, day, names, colors, canPick } : null), [c, day, names, colors, canPick]);
  if (!canPick.size) return null;
  const out = c ? outAt(c, day) : [];
  const shownNodes = c ? filterCascadeNodes(c, queue, day) : [];
  const stops = c ? keyDays(c) : [];
  const unknown = c ? c.nodes.filter((n) => n.hop === 1 && !!n.unrecorded && n.runsOutDay == null) : [];
  const failedName = c ? names[c.failed.key] : '';

  return (
    <section className="mt-4" aria-label="Risk cascade">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-[13px] font-semibold">Risk cascade: what one loss touches, day by day</h3>
        <label className="flex items-center gap-1.5 text-muted">
          Node lost
          <select aria-label="Node lost in the cascade" className="h-7 max-w-[280px] rounded-[4px] border border-line bg-raise px-1.5 text-[12.5px] text-ink" value={failed} onChange={(e) => { setFailed(e.target.value); setDay(0); }}>
            {options.map((r) => (
              <option key={r.node.key} value={r.node.key}>
                {RISK_SCOPE_LABEL[r.node.scope]}: {nameOf(r.node.scope, r.node.subject)} ({r.node.shipments} shipments)
              </option>
            ))}
            {suppliers.length > 0 && (
              <optgroup label="Suppliers on the supplier map">
                {suppliers.map((s) => (
                  <option key={s.key} value={s.key}>
                    Supplier: {s.label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      </div>
      {c?.lines ? (
        <p className="mt-1 max-w-[980px] text-muted" data-testid="cascade-supplier-note">
          The order lines due to be handed over at the sites this supplier supplies before day {ttr}, those already overdue included, the sites that receive them and their client. A site draws on its stock from day 0 (amber) and turns red, with a ring round it, when the lowest cover on record among the items it needs runs out; grey means cover is not recorded, and the assumed cover is not used here. Arithmetic, not a simulation.
          {supply.map.hasSample && <span className="text-amber"> Practice data: the sample suppliers are made up, and the stock counts behind the sample suppliers are simulated.</span>}
        </p>
      ) : (
        <>
          <p className="mt-1 max-w-[980px] text-muted">
            The nodes that share shipments in flight with the lost one, and the clients of those shipments. Each draws on its own cover from day 0 (amber) and turns red, with a ring round it, when its time to survive runs out before the time to recover ({ttr} days); green once flow is back. The same arithmetic as the table above, on its assumptions: not a simulation.
          </p>
          {!suppliers.length && <p className="mt-1 text-muted">No supplier can be lost here yet: none is linked to a site under Network → Supplier risk.</p>}
        </>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {!reduced && (
          <button type="button" className="h-7 rounded-[4px] border border-line bg-raise px-2 text-[12.5px] hover:bg-hover" onClick={() => { if (day >= maxDay) setDay(0); setPlay(!play); }}>
            {play ? 'Pause' : 'Play'}
          </button>
        )}
        <label htmlFor="cascade-day" className="text-muted">
          Day
        </label>
        <input id="cascade-day" type="range" min={0} max={maxDay} step={0.5} value={day} onChange={(e) => { setPlay(false); setDay(Number(e.target.value)); }} className="w-[220px]" aria-valuetext={`day ${day}`} />
        <span className="tnum" data-testid="cascade-day">
          day {day} of {ttr}
        </span>
        <span className="flex flex-wrap gap-1 text-[11.5px]">
          {stops.map((d) => (
            <button key={d} type="button" className={cx('rounded-[3px] border border-line px-1', d === day ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')} onClick={() => { setPlay(false); setDay(d); }}>
              {d === 0 ? 'loss' : d === shockDays ? `day ${d}: shock ends` : d === ttr ? `day ${d}: recovered` : `day ${+d.toFixed(1)}`}
            </button>
          ))}
        </span>
      </div>
      {c && data && (
        <div className="mt-2 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]">
          <VizFrame label="Risk cascade" testId="risk-cascade" load={loadCascade} data={data} height={380} onPick={(k) => { if (!canPick.has(k)) return; setFailed(k); setDay(0); }} flat={<FlatCascade c={c} day={day} names={names} />} />
          <div>
            <p data-testid="cascade-summary" role="status">
              Day {day}: {failedName} {statusAt(c, c.failed, day) === 'lost' ? 'is lost' : statusAt(c, c.failed, day) === 'recovering' ? 'is recovering' : 'is back to normal'}; {c.lines ? (c.lines.length ? `${c.lines.length} order line${c.lines.length === 1 ? '' : 's'} not yet handed over depend${c.lines.length === 1 ? 's' : ''} on it.` : 'no order line due before it is back depends on it.') : `${c.shipments} shipments in flight pass through it.`}{' '}
              {c.nodes.length === 1 ? '' : out.length ? `${out.length} of ${c.nodes.length - 1} exposed nodes and clients have run out.` : `None of the ${c.nodes.length - 1} exposed nodes and clients ${unknown.length ? 'is known to have' : 'has'} run out.`}
              {unknown.length > 0 && ` Stock cover is not recorded for some or all items at ${unknown.length} exposed node${unknown.length === 1 ? '' : 's'}, so when ${unknown.length === 1 ? 'it runs' : 'they run'} out is not known.`}
              {c.hidden > 0 && ` ${c.hidden} smaller nodes are left off the picture.`}
            </p>
            <h4 className="mt-2 text-[12px] font-semibold">Run out by day {day}</h4>
            {out.length ? (
              <ul className="mt-1 max-h-[300px] space-y-0.5 overflow-y-auto" aria-label="Nodes run out">
                {out.map((n) => (
                  <li key={n.key} className="flex gap-2">
                    <span className="text-red">●</span>
                    <span className="min-w-0 flex-1">{names[n.key]}</span>
                    <span className="tnum text-muted">{n.runsOutDay != null ? `day ${n.runsOutDay.toFixed(1)}` : 'via a node'}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-muted">{unknown.length ? 'None known yet.' : 'Nothing yet.'}</p>
            )}
          </div>
        </div>
      )}
      {c && (
        <details className="mt-2">
          <summary className="cursor-pointer text-muted">The cascade as a table</summary>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {(
              [
                ['attention', 'Needs attention', 'Queue: cascade nodes needing a look'],
                ['out', 'Run out', 'Queue: cascade nodes that have run out'],
                ['unknown', 'Cover not recorded', 'Queue: cascade nodes with cover not recorded'],
                ['drawing', 'Drawing on cover', 'Queue: cascade nodes drawing on cover'],
                ['other', 'Lost, recovering or back', 'Queue: cascade nodes lost, recovering or back to normal'],
                ['all', 'All nodes', 'Queue: every cascade node'],
              ] as const
            ).map(([v, label, aria]) => (
              <button key={v} aria-label={aria} aria-pressed={queue === v} onClick={() => setQueue(v)} className={cx('min-h-[36px] rounded-[4px] px-2.5 text-[12px] sm:min-h-[26px]', queue === v ? 'bg-ink text-bg' : 'hover:bg-hover')}>
                {label}
              </button>
            ))}
            <span className="ml-auto text-[12px] text-muted" data-testid="cascade-queue-count">
              {shownNodes.length} of {c.nodes.length} shown
            </span>
          </div>
          {!shownNodes.length && <p className="py-2 text-[12.5px] text-muted">No nodes in this queue on day {day}.</p>}
          <div className="overflow-x-auto">
          <table className="tnum mt-1 w-full text-left" aria-label="Risk cascade as a table">
            <thead className="text-[11.5px] text-muted">
              <tr className="border-b border-line">
                <th className="py-1 font-normal">Node</th>
                <th className="font-normal">{c.lines ? 'Order lines' : 'Shipments shared'}</th>
                <th className="font-normal">TTS (days)</th>
                <th className="font-normal">Runs out</th>
                <th className="font-normal">Day {day}</th>
              </tr>
            </thead>
            <tbody>
              {shownNodes.map((n) => {
                const s = statusAt(c, n, day);
                return (
                  <tr key={n.key} className="border-b border-line2">
                    <td className="py-0.5">{names[n.key]}{n.hop === 0 ? ' (lost)' : ''}</td>
                    <td>{n.shared}</td>
                    <td>{ttsText(n)}</td>
                    <td>{n.hop === 0 ? `back on day ${c.ttrDays}` : n.runsOutDay != null ? `day ${n.runsOutDay.toFixed(1)}` : n.hop === 2 || n.items === 0 ? '' : n.unrecorded ? 'not known' : 'lasts'}</td>
                    <td className={toneCls[s]}>{STATUS_LABEL[s]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </details>
      )}
      {c?.lines && c.lines.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-muted">
            The {c.lines.length} order line{c.lines.length === 1 ? '' : 's'} behind this supplier
          </summary>
          <div className="overflow-x-auto">
            <table className="tnum mt-1 w-full text-left" aria-label="Order lines behind the supplier">
              <thead className="text-[11.5px] text-muted">
                <tr className="border-b border-line">
                  <th className="py-1 font-normal">Shipment or order</th>
                  <th className="font-normal">Item</th>
                  <th className="pr-3 text-right font-normal">Units</th>
                  <th className="font-normal">From</th>
                  <th className="font-normal">To</th>
                  <th className="font-normal">Planned hand-over</th>
                  <th className="font-normal">Stock cover at the receiving site</th>
                </tr>
              </thead>
              <tbody>
                {c.lines.slice(0, 100).map((l, i) => (
                  <tr key={i} className="border-b border-line2">
                    <td className="py-0.5">{l.ref}{l.kind === 'order' ? ' (order)' : ''}</td>
                    <td>{l.sku}</td>
                    <td className="pr-3 text-right">{l.qty.toLocaleString('en-IN')}</td>
                    <td>{supplierName(supply.map, l.tier1.slice('supplier:'.length), supply.named)}</td>
                    <td>{l.site === 'site:' ? 'not recorded' : nameOf('site', l.site.slice('site:'.length))}</td>
                    <td>{new Date(l.handover).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}{l.handover < supply.now ? ' (overdue)' : ''}</td>
                    <td className={l.coverD == null ? 'text-muted' : ''}>{l.coverD == null ? 'not recorded' : `${d1(l.coverD)} days${l.coverLoD != null && l.coverHiD != null ? ` (${d1(l.coverLoD)}–${d1(l.coverHiD)})` : ''}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {c.lines.length > 100 && <p className="mt-1 text-muted">The first 100 are listed.</p>}
        </details>
      )}
    </section>
  );
}

function ttsText(n: CascadeNode): string {
  if (n.ttsDays != null) return `${n.ttsDays.toFixed(1)} (${n.coverBasis}${n.unrecorded ? `; not recorded for ${n.unrecorded} of ${n.items} items` : ''})`;
  return n.hop === 2 ? 'follows its nodes' : n.hop === 0 ? 'see its sites' : n.items ? 'not recorded' : 'no order line waiting';
}

/** The same rings drawn flat, seen from above. */
function FlatCascade({ c, day, names }: { c: Cascade; day: number; names: Record<string, string> }) {
  const [hv, setHv] = useState<string | null>(null);
  const S = 360;
  const pos = new Map<string, [number, number]>();
  const hop1 = c.nodes.filter((n) => n.hop === 1),
    hop2 = c.nodes.filter((n) => n.hop === 2);
  pos.set(c.failed.key, [0, 0]);
  hop1.forEach((n, i) => {
    const a = (i / Math.max(1, hop1.length)) * Math.PI * 2;
    pos.set(n.key, [Math.cos(a) * 95, Math.sin(a) * 95]);
  });
  hop2.forEach((n, i) => {
    const a = ((i + 0.5) / Math.max(1, hop2.length)) * Math.PI * 2;
    pos.set(n.key, [Math.cos(a) * 160, Math.sin(a) * 160]);
  });
  const maxShared = Math.max(1, ...c.nodes.filter((n) => n.hop > 0).map((n) => n.shared));
  const frac = Math.min(1, day / Math.max(0.5, c.ttrDays));
  const radius = (n: CascadeNode) => (n.hop === 0 ? 14 : 4 + 8 * Math.sqrt(n.shared / maxShared));
  const taken: Box[] = c.nodes.map((n) => {
    const [x, y] = pos.get(n.key)!;
    // with room for the ring of a node lost or run out
    const r = radius(n) + 4;
    return [x - r, y - r, x + r, y + r];
  });
  const frame: Box = [-S / 2 - 38, -S / 2 - 8, S / 2 + 38, S / 2 + 8];
  return (
    <svg viewBox={`${-S / 2 - 40} ${-S / 2 - 10} ${S + 80} ${S + 20}`} width="100%" height={380} role="img" aria-label="Risk cascade, flat view" onMouseLeave={() => setHv(null)}>
      <circle r={95} fill="none" stroke="var(--line)" />
      <circle r={160} fill="none" stroke="var(--line)" />
      {day < c.ttrDays && <circle r={10 + 150 * frac} fill="none" stroke="var(--amber)" strokeOpacity={0.45} strokeWidth={2} />}
      {c.edges.map((e, i) => {
        const a = pos.get(e.from)!,
          b = pos.get(e.to)!;
        return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke="var(--muted)" strokeOpacity={0.35} />;
      })}
      {c.nodes.map((n) => {
        const [x, y] = pos.get(n.key)!;
        const s = statusAt(c, n, day);
        const r = radius(n);
        // about 5 units a letter at this size
        const at = n.hop !== 1 || n.shared >= maxShared * 0.5 || c.nodes.length <= 10 ? placeAround(taken, x, y, (n.scope === 'client' ? r * 1.42 : r) + 5, names[n.key].length * 5.1, 12, frame) : null;
        return (
          <g key={n.key} onMouseEnter={() => setHv(`${names[n.key]}: ${STATUS_LABEL[s]}${n.runsOutDay != null ? `, runs out on day ${n.runsOutDay.toFixed(1)}` : ''}`)}>
            {n.scope === 'client' ? <rect x={x - r} y={y - r} width={r * 2} height={r * 2} transform={`rotate(45 ${x} ${y})`} fill={toneVar(s)} /> : <circle cx={x} cy={y} r={r} fill={toneVar(s)} />}
            {/* lost or run out: a ring, so it does not rest on red alone */}
            {(s === 'lost' || s === 'out') && <circle data-out cx={x} cy={y} r={(n.scope === 'client' ? r * 1.42 : r) + 3} fill="none" stroke={toneVar(s)} strokeWidth={1.8} pointerEvents="none" />}
            {at && (
              <text x={(at[0] + at[2]) / 2} y={at[3] - 3} textAnchor="middle" fontSize="9.5" fill="var(--ink)">
                {names[n.key]}
              </text>
            )}
          </g>
        );
      })}
      {hv && (
        <text x={-S / 2 - 36} y={-S / 2 + 2} fontSize="11" fill="var(--ink)" dominantBaseline="hanging">
          {hv}
        </text>
      )}
    </svg>
  );
}
