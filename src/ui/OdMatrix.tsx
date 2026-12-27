// Network → Lanes map → Origin to destination (#1079): which countries freight moves between, door to door. Each cell is
// shaded by its shipments; picking one says how that flow is doing and opens its sites and shipments. The grid is a
// table, so it reads the same without colour. Loaded with this view, never with the first screen.
import { useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { MEASURE, buildRows } from '@/kernel/metrics';
import { odKey, odMatrix, odStep } from '@/kernel/odmatrix';
import { LOC, MODE_LABEL } from '@/kernel/ref';
import { isLate } from '@/kernel/sla';
import type { ShipmentState } from '@/kernel/types';
import { Btn, Empty, SectionHead, Status, cx } from './bits';
import { useUi } from './Shell';
import { useWidth } from './useWidth';

const names = new Intl.DisplayNames(['en'], { type: 'region' });
const country = (c: string) => {
  try {
    return (names.of(c) ?? c).replace('United Arab Emirates', 'UAE');
  } catch {
    return c;
  }
};
const site = (id: string) => LOC[id]?.name ?? id;
const plural = (n: number, w: string) => `${n.toLocaleString('en-IN')} ${w}${n === 1 ? '' : 's'}`;
const shade = (step: number) => (step ? `color-mix(in srgb, var(--s1) ${step * 12}%, var(--raise))` : 'transparent');
const SHOW = 8;

/** What the matrix hands the map: the picked flow, or one route in it, and the lanes its shipments travel. */
export interface OdPick {
  cell: string;
  route: string | null;
  label: string;
  keys: string[];
}
const lanesOf = (ships: ShipmentState[]) => [...new Set(ships.flatMap((s) => s.legs.filter((l) => l.mode !== 'warehouse' && l.from !== l.to).map((l) => `${l.from}>${l.to}|${l.mode}`)))];
const flowName = (from: string, to: string) => (from === to ? `Within ${country(from)}` : `${country(from)} to ${country(to)}`);

export function OdMatrix({ picked = null, onPick, onMap }: { picked?: OdPick | null; onPick?: (p: OdPick) => void; onMap?: () => void }) {
  const k = useKernel();
  const ui = useUi();
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<string | null>(picked?.cell ?? null);
  const [route, setRoute] = useState<string | null>(picked?.route ?? null);
  const [hot, setHot] = useState<{ from?: string; to?: string } | null>(null);
  const grid = useRef<HTMLTableElement>(null);
  const [host, w] = useWidth();
  const phone = w < 620; // country codes in place of names
  const all = useMemo(() => new Map([...k.archived, ...k.shipments]), [k.archived, k.shipments]);
  const list = useMemo(() => [...all.values()].filter((s) => !open || !s.actualDelivery), [all, open]);
  const m = useMemo(() => odMatrix(list), [list]);
  const busiest = useMemo(() => [...m.cells.values()].sort((a, b) => b.sids.length - a.sids.length)[0], [m]);
  const cell = (sel && m.cells.get(sel)) || busiest;

  if (!m.total)
    return (
      <Empty title={open ? 'Nothing in transit' : 'No shipments yet'}>
        {open ? <Btn kind="line" onClick={() => setOpen(false)}>Show every tracked shipment</Btn> : 'Freight appears here by origin and destination once a shipment is booked.'}
      </Empty>
    );

  const move = (e: React.KeyboardEvent, r: number, c: number) => {
    const d = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
    if (!d) return;
    e.preventDefault();
    // on to the next cell with freight in that direction
    for (let i = r + d[0], j = c + d[1]; i >= 0 && j >= 0 && i < m.origins.length && j < m.destinations.length; i += d[0], j += d[1]) {
      const b = grid.current?.querySelector<HTMLButtonElement>(`[data-at="${i}:${j}"]`);
      if (b) return b.focus();
    }
  };
  /** Selects a flow, or one route in it, here and on the lanes map. */
  const choose = (key: string, r: string | null) => {
    setSel(key);
    setRoute(r);
    const c = m.cells.get(key);
    if (!c) return;
    const ships = c.sids.map((id) => all.get(id)!).filter((s) => !r || odKey(s.plan.origin, s.plan.destination) === r);
    onPick?.({ cell: key, route: r, label: r ? r.split('>').map(site).join(' → ') : flowName(c.from, c.to), keys: lanesOf(ships) });
  };
  const pick = (key: string) => choose(key, null);
  const share = Math.round((busiest.sids.length / m.total) * 100);

  return (
    <div className="scroll-y h-full" data-testid="od-matrix">
      <SectionHead
        title={busiest.from === busiest.to ? `Most freight stays within ${country(busiest.from)}: ${share}% of shipments` : `${country(busiest.from)} to ${country(busiest.to)} is the busiest flow: ${share}% of shipments`}
        note={k.canSimulate ? 'Simulated shipments' : undefined}
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 text-small text-muted">
        <span role="group" aria-label="Which shipments" className="inline-flex overflow-hidden rounded-control border border-line">
          {([false, true] as const).map((v) => (
            <button key={String(v)} type="button" aria-pressed={open === v} onClick={() => (setOpen(v), setRoute(null))} className={cx('min-h-7 px-2.5 text-small', open === v ? 'bg-ink text-bg' : 'bg-raise text-ink hover:bg-hover')}>
              {v ? 'In transit' : 'All tracked'}
            </button>
          ))}
        </span>
        <span>
          {plural(m.total, 'shipment')}, each counted once from its first origin to its final destination.{m.unplaced ? ` ${plural(m.unplaced, 'shipment')} with a place not in the catalogue left out.` : ''}
        </span>
      </div>
      <div className="grid gap-x-10 gap-y-6 px-5 py-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(320px,1fr)]">
        <div ref={host} className="min-w-0">
          <div className="overflow-x-auto">
            <table ref={grid} className="w-full table-fixed border-separate border-spacing-[3px]" aria-label="Shipments by origin and destination country" onMouseLeave={() => setHot(null)}>
              <thead>
                <tr>
                  <th scope="col" className={cx('whitespace-nowrap pb-1 pr-2 text-left align-bottom text-small font-medium text-muted', phone ? 'w-12' : 'w-32')}>{phone ? 'From' : 'From ↓  To →'}</th>
                  {m.destinations.map((d) => (
                    <th key={d.id} scope="col" title={country(d.id)} className={cx('pb-1 text-center align-bottom text-small font-medium', hot?.to === d.id || cell.to === d.id ? 'text-ink' : 'text-muted')}>
                      {phone ? <abbr title={country(d.id)} className="no-underline">{d.id}</abbr> : country(d.id)}
                    </th>
                  ))}
                  <th scope="col" className="w-12 pb-1 pl-2 text-right align-bottom text-small font-medium text-muted">All</th>
                </tr>
              </thead>
              <tbody>
                {m.origins.map((o, r) => (
                  <tr key={o.id}>
                    <th scope="row" title={country(o.id)} className={cx('whitespace-nowrap pr-2 text-left text-body font-medium', hot?.from === o.id || cell.from === o.id ? 'text-ink' : 'text-muted')}>
                      {phone ? <abbr title={country(o.id)} className="no-underline">{o.id}</abbr> : country(o.id)}
                    </th>
                    {m.destinations.map((d, c) => {
                      const key = odKey(o.id, d.id);
                      const x = m.cells.get(key);
                      const on = x && cell === x;
                      return (
                        <td key={d.id} className="h-14 p-0">
                          {x ? (
                            <button
                              type="button"
                              data-at={`${r}:${c}`}
                              aria-pressed={!!on}
                              aria-label={`${country(o.id)} to ${country(d.id)}: ${plural(x.sids.length, 'shipment')}, ${x.open} in transit`}
                              onClick={() => pick(key)}
                              onKeyDown={(e) => move(e, r, c)}
                              onMouseEnter={() => setHot({ from: o.id, to: d.id })}
                              onFocus={() => setHot({ from: o.id, to: d.id })}
                              className={cx('tnum block h-full w-full rounded-label text-center text-body transition-[background-color,box-shadow] duration-200 hover:shadow-[inset_0_0_0_1px_var(--ink)]', on && 'font-semibold shadow-[inset_0_0_0_2px_var(--ink)]')}
                              style={{ background: shade(odStep(x.sids.length, m.max)) }}
                            >
                              {x.sids.length}
                            </button>
                          ) : (
                            <span className="grid h-full place-items-center rounded-label text-faint" style={{ background: 'color-mix(in srgb, var(--line2) 45%, transparent)' }}>
                              <span className="sr-only">None</span>
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="tnum pl-2 text-right text-body text-muted">{o.n}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row" className="pr-2 text-left text-small font-medium text-muted">All</th>
                  {m.destinations.map((d) => (
                    <td key={d.id} className="tnum pt-1 text-center text-body text-muted">{d.n}</td>
                  ))}
                  <td className="tnum pl-2 pt-1 text-right text-body font-semibold">{m.total}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center gap-2 text-small text-muted" aria-hidden>
            Fewer
            <span className="inline-flex gap-[2px]">
              {[1, 2, 3, 4, 5].map((s) => (
                <i key={s} className="h-2.5 w-6 rounded-[2px]" style={{ background: shade(s) }} />
              ))}
            </span>
            More, up to {m.max}
          </div>
        </div>
        <Flow key={`${cell.from}>${cell.to}`} from={cell.from} to={cell.to} ships={cell.sids.map((id) => all.get(id)!)} route={route} setRoute={(r) => choose(odKey(cell.from, cell.to), r)} onMap={onMap && (() => (choose(odKey(cell.from, cell.to), route), onMap()))} onOpen={(ids, label) => (ui.setShipFilter({ ids: ids.join(','), idsLabel: label.slice(0, 40) }), ui.go('shipments'))} onSelect={ui.select} />
      </div>
    </div>
  );
}

/** One flow: how it is doing, the sites it runs between and its shipments. */
function Flow({ from, to, ships, route, setRoute, onMap, onOpen, onSelect }: { from: string; to: string; ships: ShipmentState[]; route: string | null; setRoute: (r: string | null) => void; onMap?: () => void; onOpen: (ids: string[], label: string) => void; onSelect: (id: string) => void }) {
  const k = useKernel();
  const title = flowName(from, to);
  const routes = useMemo(() => [...odMatrix(ships, (id) => id).cells.values()].sort((a, b) => b.sids.length - a.sids.length), [ships]);
  const on = routes.find((r) => odKey(r.from, r.to) === route) ?? null;
  const shown = on ? ships.filter((s) => on.sids.includes(s.id)) : ships;
  const live = shown.filter((s) => !s.actualDelivery);
  const late = live.filter(isLate).length;
  const rows = useMemo(() => buildRows({ from: 0, to: k.now + 1 }, shown, k.exceptions, k.contractFor, k.orders, k.loads), [shown, k.now, k.exceptions, k.contractFor, k.orders, k.loads]);
  const onTime = MEASURE.onTime.calc(rows);
  const modes = [...new Set(shown.flatMap((s) => s.modes))].filter((x) => x !== 'warehouse').map((x) => MODE_LABEL[x].toLowerCase());
  const top = [...live.sort((a, b) => b.driftH - a.driftH), ...shown.filter((s) => s.actualDelivery).sort((a, b) => b.actualDelivery! - a.actualDelivery!)].slice(0, SHOW);
  const max = routes[0]?.sids.length ?? 1;
  return (
    <aside aria-label={title} data-testid="od-flow" className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-section font-semibold">{title}</h3>
        {onMap && (
          <Btn kind="line" onClick={onMap}>
            Show on the map
          </Btn>
        )}
      </div>
      <p className="mt-0.5 text-body text-muted">
        {plural(shown.length, 'shipment')} by {modes.join(', ')}. {live.length ? `${live.length} in transit, ${late ? `${late} running late` : 'none running late'}.` : 'None in transit.'}{' '}
        {onTime.value != null ? `${MEASURE.onTime.format(onTime.value)} of ${onTime.n} delivered were on time (likely ${Math.round(onTime.lo! * 100)}% to ${Math.round(onTime.hi! * 100)}%).` : 'None delivered yet.'}
      </p>
      <h4 className="mb-1 mt-4 text-small font-medium text-muted">Between sites</h4>
      <ul>
        {routes.slice(0, 8).map((r) => {
          const key = odKey(r.from, r.to);
          return (
            <li key={key}>
              <button type="button" aria-pressed={route === key} onClick={() => setRoute(route === key ? null : key)} className={cx('relative flex min-h-8 w-full items-center justify-between gap-3 overflow-hidden rounded-label px-2 text-left text-body hover:bg-hover', route === key && 'font-semibold shadow-[inset_0_0_0_1px_var(--ink)]')}>
                <span aria-hidden className="absolute inset-y-[3px] left-0 rounded-label" style={{ width: `${(r.sids.length / max) * 100}%`, background: shade(1) }} />
                <span className="relative truncate">{site(r.from)} → {site(r.to)}</span>
                <span className="tnum relative shrink-0">{r.sids.length}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {routes.length > 8 && <p className="mt-1 text-small text-muted">and {plural(routes.length - 8, 'more route')}</p>}
      <div className="mb-1 mt-4 flex items-baseline justify-between gap-2">
        <h4 className="text-small font-medium text-muted">{live.length ? 'In transit, most delayed first' : 'Shipments, newest delivery first'}</h4>
        <Btn onClick={() => onOpen(shown.map((s) => s.id), on ? `${site(on.from)} → ${site(on.to)}` : title)}>Open all {shown.length}</Btn>
      </div>
      <ul>
        {top.map((s) => (
          <li key={s.id} className="border-t border-line2">
            <button type="button" onClick={() => onSelect(s.id)} className="flex min-h-8 w-full items-center justify-between gap-3 rounded-control px-1 text-left text-body hover:bg-hover">
              <span className="mono font-medium text-ai">{s.plan.ref}</span>
              <Status s={s.status} />
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}
