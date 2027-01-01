// Analytics → Emissions: where the tonnes come from (#1079). Clients, then modes, then lanes, each block as tall as its
// share of the one before it, opening left to right; a lane opens its shipments. Estimated and measured tonnes are two
// separate pictures and are never added (rule 10). On a phone one level shows at a time, with the path above it.
import { useEffect, useId, useMemo, useState } from 'react';
import type { Filter } from '@/kernel/analytics';
import { fmtKg } from '@/kernel/carbon';
import { emissionFlow, flowBlocks, followPath, type FlowBlock, type FlowNode } from '@/kernel/emissionflow';
import { CLIENT, LOC, MODE_LABEL } from '@/kernel/ref';
import type { Mode, ShipmentState } from '@/kernel/types';
import { Btn, Chevron, SectionHead, cx } from './bits';
import { useUi } from './Shell';
import { useWidth } from './useWidth';
import { day } from './format';

const GAP = 44; // between columns, where the ribbon runs
const MIN = 26; // a block shorter than one line of text joins the "smaller" block
const SHOW_SHIPS = 8;
const SHOW_ROWS = 50; // first draw of the lane table; the rest behind Show all (#1472)
const DEPTH = ['client', 'mode', 'lane'] as const;
const PLURAL = { client: 'clients', mode: 'modes', lane: 'lanes' } as const;

const place = (id: string) => LOC[id]?.name ?? id;
function nameOf(n: FlowNode): string {
  if (n.level === 'client') return CLIENT[n.id]?.short ?? n.id;
  if (n.level === 'mode') return MODE_LABEL[n.id as Mode] ?? n.id;
  if (n.level === 'lane') {
    const [a, b] = n.id.split('>');
    return a === b ? place(a) : `${place(a)} → ${place(b)}`;
  }
  return n.id;
}
/** Both ends in the unit of the larger, so a range never reads as kilograms to tonnes. */
const range = ({ est: { lo, hi } }: FlowNode) => (hi >= 10000 ? `${(lo / 1000).toFixed(1)} to ${(hi / 1000).toFixed(1)} t` : `${Math.round(lo).toLocaleString('en-IN')} to ${Math.round(hi).toLocaleString('en-IN')} kg`);
const pct = (a: number, b: number) => (b > 0 ? `${a / b < 0.01 ? '<1' : Math.round((a / b) * 100)}%` : '0%');
const ships = (n: number) => `${n} shipment${n === 1 ? '' : 's'}`;
const tint = (p: number) => `color-mix(in srgb, var(--s1) ${p}%, var(--raise))`;

export function EmissionsFlow({ f, ships: all, simulated }: { f: Filter; ships: Map<string, ShipmentState>; simulated: boolean }) {
  const ui = useUi();
  const flow = useMemo(() => emissionFlow(all.values(), f), [all, f]);
  const [basis, setBasis] = useState<'estimated' | 'measured'>('estimated');
  const has = { estimated: flow.estimated.est.kg > 0, measured: flow.measured.est.kg > 0 };
  const shown = has[basis] ? basis : basis === 'estimated' ? 'measured' : 'estimated';
  const root = flow[shown];
  const [path, setPath] = useState<string[]>([]);
  const [hot, setHot] = useState<FlowNode | null>(null);
  const [table, setTable] = useState(false);
  const [allRows, setAllRows] = useState(false);
  const [host, w] = useWidth();
  const id = useId();
  useEffect(() => setHot(null), [root]);
  const phone = w < 640;
  const H = phone ? 340 : 380;

  // the chosen path, then the largest at each level: the picture is open before anyone touches it
  const chosen = followPath(root, path);
  const open = [...chosen];
  while (open.length < 3 && open[open.length - 1].children.length) open.push(open[open.length - 1].children[0]);
  const lane = chosen.length === 4 ? chosen[3] : null;
  if (!root.children.length) return null;

  const colW = phone ? w : (w - 2 * GAP) / 3;
  const first = phone ? Math.min(2, chosen.length - 1) : 0;
  const parents = phone ? [chosen[first]] : open.slice(0, 3);
  const columns = parents.map((parent, i) => ({ parent, depth: first + i, blocks: flowBlocks(parent, H, MIN), openId: (phone ? chosen : open)[first + i + 1]?.id ?? (lane && first + i === 2 ? lane.id : null) }));
  const pick = (depth: number, n: FlowNode) => {
    const base = open.slice(1, depth + 1).map((x) => x.id);
    setPath(chosen[depth + 1]?.id === n.id && chosen.length === depth + 2 && depth === 2 ? base : [...base, n.id]);
    setHot(null);
  };

  // the largest client and mode, in words: the answer before the picture
  const pairs = root.children.flatMap((c) => c.children.map((m) => ({ c, m }))).sort((a, b) => b.m.est.kg - a.m.est.kg);
  const top = pairs[0];
  const laneRows = useMemo(() => root.children.flatMap((c) => c.children.flatMap((m) => m.children.map((l) => ({ c, m, l })))), [root]);
  const focus = hot ?? (phone ? chosen[chosen.length - 1] : (lane ?? open[open.length - 1]));
  const caption = (depth: number, parent: FlowNode) => (depth === 0 ? 'Clients' : depth === 1 ? `${nameOf(parent)}, by mode` : `${nameOf((phone ? chosen : open)[1])}, ${nameOf(parent).toLowerCase()}, by lane`);

  return (
    <section className="border-b border-line bg-bg pb-5" data-testid="emissions-flow" aria-label="Where the emissions come from">
      <SectionHead
        title={`${nameOf(top.c)}’s ${nameOf(top.m).toLowerCase()} freight is the largest part: ${fmtKg(top.m.est.kg)}, ${pct(top.m.est.kg, root.est.kg)} of the ${shown} CO2e`}
        note={simulated ? 'Simulated shipments' : undefined}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 text-small text-muted">
        {has.estimated && has.measured ? (
          <span role="group" aria-label="Which tonnes" className="inline-flex overflow-hidden rounded-control border border-line">
            {(['estimated', 'measured'] as const).map((b) => (
              <button key={b} type="button" aria-pressed={shown === b} onClick={() => (setBasis(b), setPath([]))} className={cx('min-h-7 px-2.5 text-small', shown === b ? 'bg-ink text-bg' : 'bg-raise text-ink hover:bg-hover')}>
                {b === 'estimated' ? 'Estimated' : 'Measured'} {fmtKg(flow[b].est.kg)}
              </button>
            ))}
          </span>
        ) : null}
        <span className="max-w-[90ch]">
          {has.estimated && has.measured
            ? 'Shown apart, never added: measured is transport on a carrier figure or an entered GLEC default; estimated is the rest and all handling.'
            : shown === 'estimated'
              ? `All ${fmtKg(root.est.kg)} are estimated, likely ${range(root)}: no carrier figure or entered GLEC default covers a leg here.`
              : `All ${fmtKg(root.est.kg)} are on a carrier figure or an entered GLEC default.`}
        </span>
      </div>

      <div className="px-5 pt-4">
        {phone && (
          <nav aria-label="Emissions path" className="mb-2 flex flex-wrap items-center gap-1 text-small">
            {/* the lane is the block picked below, not another level */}
            {chosen.slice(0, 3).map((n, i, up) => (
              <span key={i} className="inline-flex items-center gap-1">
                {i > 0 && <span aria-hidden className="text-faint">/</span>}
                {i === up.length - 1 ? <span className="py-1 font-medium">{i ? nameOf(n) : 'All clients'}</span> : <button type="button" className="py-1 text-ai hover:underline" onClick={() => setPath(path.slice(0, i))}>{i ? nameOf(n) : 'All clients'}</button>}
              </span>
            ))}
          </nav>
        )}
        <div ref={host} className="relative">
          <div className="mb-1.5 flex" style={{ gap: phone ? 0 : GAP }}>
            {columns.map(({ parent, depth }) => (
              <div key={depth} style={{ width: colW }} className="flex items-baseline justify-between gap-2 text-small text-muted">
                <span className="truncate">{caption(depth, parent)}</span>
                <span className="tnum shrink-0">{fmtKg(parent.est.kg)}</span>
              </div>
            ))}
          </div>
          <div className="relative" style={{ height: H }} onMouseLeave={() => setHot(null)}>
            {!phone && (
              <svg width={w} height={H} className="absolute inset-0" aria-hidden>
                {columns.slice(0, -1).map((c, i) => {
                  const b = c.blocks.find((x) => x.nodes.some((n) => n.id === c.openId));
                  if (!b) return null;
                  const x0 = i * (colW + GAP) + colW,
                    x1 = x0 + GAP,
                    m = (x0 + x1) / 2;
                  return <path key={i} d={`M${x0} ${b.y}C${m} ${b.y} ${m} 0 ${x1} 0V${H}C${m} ${H} ${m} ${b.y + b.h} ${x0} ${b.y + b.h}Z`} fill="var(--s1)" fillOpacity="0.13" />;
                })}
              </svg>
            )}
            {columns.map((c, i) => (
              <div key={c.depth} role="group" aria-label={caption(c.depth, c.parent)} className="absolute top-0" style={{ left: i * (colW + GAP), width: colW, height: H }}>
                {c.blocks.map((b) => (
                  <Block
                    key={b.nodes[0].id + b.nodes.length}
                    b={b}
                    total={c.parent.est.kg}
                    kind={PLURAL[DEPTH[c.depth]]}
                    open={b.nodes.some((n) => n.id === c.openId)}
                    onOpen={() => (b.nodes.length > 1 ? setTable(true) : pick(c.depth, b.nodes[0]))}
                    onHot={(on) => setHot(on && b.nodes.length === 1 ? b.nodes[0] : null)}
                    controls={b.nodes.length > 1 ? `${id}-table` : undefined}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        <p className="mt-3 min-h-[36px] text-body sm:min-h-[20px]" data-testid="emissions-flow-focus">
          <span className="font-medium">{focus.level === 'all' ? 'All clients' : nameOf(focus)}</span>
          <span className="tnum text-muted">
            {' '}· {fmtKg(focus.est.kg)} CO2e {shown}, likely {range(focus)} · {ships(focus.shipments)} · {pct(focus.est.kg, root.est.kg)} of all {shown}
          </span>
        </p>

        {lane && (
          <div className="mt-2 rounded-card border border-line bg-raise px-4 py-3" data-testid="emissions-flow-ships">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-body font-semibold">
                {nameOf(chosen[1])}, {nameOf(chosen[2]).toLowerCase()}, {nameOf(lane)}: heaviest shipments on this leg
              </h3>
              <Btn onClick={() => (ui.setShipFilter({ ids: lane.children.map((c) => c.id).join(','), idsLabel: `Emissions: ${nameOf(lane)}`.slice(0, 40) }), ui.go('shipments'))}>Open all {lane.children.length} in Shipments</Btn>
            </div>
            <ul className="mt-1">
              {lane.children.slice(0, SHOW_SHIPS).map((c) => {
                const s = all.get(c.id);
                return (
                  <li key={c.id} className="border-t border-line2 first:border-t-0">
                    <button type="button" onClick={() => ui.select(c.id)} className="flex w-full flex-wrap items-baseline gap-x-3 rounded-control py-1.5 text-left text-body hover:bg-hover">
                      <span className="mono font-medium text-ai">{s?.plan.ref ?? c.id}</span>
                      {s?.actualDelivery && <span className="text-muted">delivered {day(s.actualDelivery)}</span>}
                      <span className="tnum ml-auto">
                        {fmtKg(c.est.kg)} <span className="text-muted">({range(c)})</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <button type="button" aria-expanded={table} aria-controls={`${id}-table`} onClick={() => setTable(!table)} className="mt-2 inline-flex min-h-7 items-center gap-1 text-small font-medium text-ai hover:underline">
          <Chevron open={table} /> {table ? 'Hide the table' : 'Every block as a table'}
        </button>
        {table && (
        <div id={`${id}-table`} className="scroll-y max-h-[420px] overflow-x-auto">
          <table className="w-full min-w-[560px] text-body" aria-label={`Emissions by client, mode and lane, ${shown}`}>
            <thead>
              <tr className="text-left text-small text-muted">
                {['Client', 'Mode', 'Lane'].map((h) => (
                  <th key={h} className="pb-1 pr-3 font-medium">{h}</th>
                ))}
                {['Shipments', `CO2e, ${shown}`, 'Likely range'].map((h) => (
                  <th key={h} className="pb-1 pl-3 text-right font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(allRows ? laneRows : laneRows.slice(0, SHOW_ROWS)).map(({ c, m, l }) => (
                <tr key={`${c.id}|${m.id}|${l.id}`} className="border-t border-line2">
                  <td className="py-1 pr-3">{nameOf(c)}</td>
                  <td className="py-1 pr-3">{nameOf(m)}</td>
                  <td className="py-1 pr-3">
                    <button type="button" className="text-left text-ai hover:underline" onClick={() => setPath([c.id, m.id, l.id])}>{nameOf(l)}</button>
                  </td>
                  <td className="tnum py-1 pl-3 text-right">{l.shipments}</td>
                  <td className="tnum whitespace-nowrap py-1 pl-3 text-right">{fmtKg(l.est.kg)}</td>
                  <td className="tnum whitespace-nowrap py-1 pl-3 text-right text-muted">{range(l)}</td>
                </tr>
              ))}
              <tr className="border-t border-line font-semibold">
                <td className="py-1 pr-3" colSpan={3}>All {shown}</td>
                <td className="tnum py-1 pl-3 text-right">{root.shipments}</td>
                <td className="tnum whitespace-nowrap py-1 pl-3 text-right">{fmtKg(root.est.kg)}</td>
                <td className="tnum whitespace-nowrap py-1 pl-3 text-right">{range(root)}</td>
              </tr>
            </tbody>
          </table>
          {laneRows.length > SHOW_ROWS && (
            <div className="flex items-center gap-3 py-1.5 text-small text-muted">
              <span>{allRows ? `All ${laneRows.length} lanes.` : `The first ${SHOW_ROWS} of ${laneRows.length} lanes; the total above counts every lane.`}</span>
              <Btn onClick={() => setAllRows((x) => !x)}>{allRows ? 'Show fewer' : `Show all ${laneRows.length}`}</Btn>
            </div>
          )}
        </div>
        )}
      </div>
    </section>
  );
}

function Block({ b, total, kind, open, onOpen, onHot, controls }: { b: FlowBlock; total: number; kind: string; open: boolean; onOpen: () => void; onHot: (on: boolean) => void; controls?: string }) {
  const one = b.nodes.length === 1 ? b.nodes[0] : null;
  const name = one ? nameOf(one) : `${b.nodes.length} smaller ${kind}`;
  const text = b.h >= 18;
  const tall = b.h >= 46;
  const soft = open ? 'text-ink opacity-80' : 'text-muted'; // muted is too faint on the open block's colour
  return (
    <button
      type="button"
      onClick={onOpen}
      onMouseEnter={() => onHot(true)}
      onFocus={() => onHot(true)}
      onBlur={() => onHot(false)}
      aria-pressed={one ? open : undefined}
      aria-controls={controls}
      aria-label={`${name}: ${fmtKg(b.kg)}, ${pct(b.kg, total)}${one ? `, likely ${range(one)}, ${ships(one.shipments)}` : ', open the table'}`}
      className={cx('group absolute inset-x-0 flex overflow-hidden rounded-label px-2.5 text-left transition-[top,height,background-color] duration-300 ease-out hover:brightness-[.97]', tall ? 'flex-col justify-start py-1.5' : 'items-center')}
      style={{ top: b.y, height: Math.max(2, b.h), background: tint(open ? 34 : one ? 13 : 6), boxShadow: open ? 'inset 3px 0 0 var(--s1)' : undefined }}
    >
      {text && (
        <>
          <span className="flex w-full items-baseline justify-between gap-2">
            <span className={cx('text-body', b.h >= 66 ? 'line-clamp-2' : 'truncate', open && 'font-semibold')}>{name}</span>
            <span className="tnum shrink-0 text-body">
              {fmtKg(b.kg)} <span className={soft}>{pct(b.kg, total)}</span>
            </span>
          </span>
          {tall && one && <span className={cx('tnum truncate text-small', soft)}>likely {range(one)}</span>}
        </>
      )}
    </button>
  );
}
