// The spread behind a figure (#1077): every shipment as a dot, the figure by day, and the same picture per group, linked.
// Picking a day, a group or a stretch of dots in one fades everything else in the others. `DashboardSpread` is the panel
// with its own two controls; Explore passes the measure and grouping it already has.
import { useEffect, useMemo, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import type { Filter } from '@/kernel/analytics';
import { DIMENSION, MEASURE, MEASURES, buildRows, pivot, quantile, type Dimension, type Measure, type Row } from '@/kernel/metrics';
import { measureShown, revenueOfFor } from '@/kernel/teamkind';
import type { ShipmentState } from '@/kernel/types';
import { useUi } from '../Shell';
import { Btn, SectionHead } from '../bits';
import { day } from '../format';
import { Beeswarm } from './Beeswarm';
import { CalendarHeat } from './CalendarHeat';
import { Multiples, rangeText } from './Multiples';
import { byDay, dayStart, domain, dotMeasure, dots, hasSel, picked, rank, type Dot, type Sel } from './spread';

const PLURAL: Record<string, string> = { trade: 'trades', carrier: 'main carriers' };

export function SpreadPanel({ rows, f, m, dim, controls, sel, onSel }: { rows: Row[]; f: Filter; m: Measure; dim: Dimension; controls?: React.ReactNode; sel: Sel; onSel: (s: Sel) => void }) {
  const k = useKernel();
  const ui = useUi();
  const dm = dotMeasure(m);
  const split = dm !== m || m.id === 'delay';
  const ds = useMemo(() => dots(rows, dm), [rows, dm]);
  const all = useMemo(() => ds.map((d) => d.v), [ds]);
  const dom = useMemo(() => domain(dm.id === 'delay' ? [...all, 0] : all), [all, dm]);
  const days = useMemo(() => byDay(rows, m, f.from, f.to), [rows, m, f.from, f.to]);
  const { groups, total } = useMemo(() => pivot(rows, dim, m === dm ? [m] : [m, dm]), [rows, dim, m, dm]);
  const any = hasSel(sel);
  const chosen = useMemo(() => (any ? picked(ds, sel, dim) : ds), [any, ds, sel, dim]);
  const on = useMemo(() => (any ? new Set(chosen.map((d) => d.id)) : null), [any, chosen]);
  const lit = useMemo(() => (any ? new Set(chosen.map((d) => dayStart(d.row.deliveredAt))) : null), [any, chosen]);
  const noun = PLURAL[dim.id] ?? `${dim.name.toLowerCase()}s`;
  const one = dim.name.toLowerCase();

  if (!ds.length) return <p className="px-5 py-6 text-body text-muted">None of these shipments has a value for {m.name.toLowerCase()} yet.</p>;

  const mid = quantile(all, 0.5)!;
  const [q1, q3] = [quantile(all, 0.25)!, quantile(all, 0.75)!];
  const parts = [
    sel.day != null && day(sel.day),
    sel.group != null && dim.label(sel.group),
    sel.range && (sel.range[0] === -Infinity ? (sel.range[1] === Infinity ? 'the whole scale' : `up to ${dm.format(sel.range[1])}`) : sel.range[1] === Infinity ? `from ${dm.format(sel.range[0])}` : `${dm.format(sel.range[0])} to ${dm.format(sel.range[1])}`),
  ].filter(Boolean);
  // a stretch picked by value has no fair figure of its own: picking the late ones makes them all late
  const cell = any && !sel.range && chosen.length ? m.calc(chosen.map((d) => d.row)) : null;
  const cr = cell && cell.n >= 6 ? rangeText(m, cell.lo, cell.hi) : null;
  const listed = chosen.filter((d) => k.shipments.has(d.id));
  const describe = (d: Dot) => (
    <>
      <span className="mono text-ink">{d.row.s.plan.ref}</span> · {dim.label(dim.key(d.row))}
      {!k.shipments.has(d.id) && <span className="block">Archived: its record is no longer in the working list</span>}
    </>
  );
  return (
    <div data-spread>
      <SectionHead
        className="pt-5"
        title={ds.length === 1 ? 'One shipment in this period' : `Half of the ${ds.length.toLocaleString('en-IN')} shipments fall between ${dm.format(q1)} and ${dm.format(q3)}`}
        note={controls}
      />
      <div className="px-5 pb-2 text-small text-muted">
        {dm.name === m.name ? m.name : `${m.name}. Each dot shows hours against plan`}, one dot per shipment{dm.unit ? `, in ${dm.unit}` : ''}.
        {m.estimate && ' An estimate from emission factors.'}
        {ds.length < rows.length && ` ${rows.length - ds.length} shipments have no value and are left out.`}
        {k.workspace === 'sandbox' && <span className="text-amber"> Practice data: the shipments are simulated.</span>}
      </div>
      <div className="flex min-h-[44px] flex-wrap items-center gap-x-3 gap-y-1 px-5 pb-2 text-body" aria-live="polite">
        {any ? (
          <>
            <span className="font-medium">{chosen.length} shipment{chosen.length === 1 ? '' : 's'}</span>
            <span className="text-muted">
              {parts.join(' · ')}
              {cell?.value != null && <>: {m.short.toLowerCase()} <span className="tnum font-medium text-ink">{m.format(cell.value)}</span>{cr && ` (likely ${cr})`}{total.cells[m.id].value != null && m.kind !== 'count' && m.kind !== 'sum' && `, all shipments ${m.format(total.cells[m.id].value!)}`}</>}
            </span>
            <span className="flex gap-2 sm:ml-auto">
              <Btn kind="line" disabled={!listed.length} title={listed.length < chosen.length ? `${chosen.length - listed.length} are archived and are not in the Shipments list` : undefined} onClick={() => (ui.setShipFilter({ ids: listed.map((d) => d.id).join(','), idsLabel: `Analytics: ${parts.join(', ')}` }), ui.go('shipments'))}>
                Open {listed.length === chosen.length ? 'them' : listed.length} in Shipments
              </Btn>
              <Btn onClick={() => onSel({})}>Clear</Btn>
            </span>
          </>
        ) : (
          <span className="text-small text-muted">Pick a day or a {one}, or drag across the dots: the other charts follow. Click a dot to open its shipment.</span>
        )}
      </div>
      <div className="px-5">
        <Beeswarm ds={ds} m={dm} dom={dom} on={on} range={sel.range} split={split} describe={describe} onOpen={(d) => k.shipments.has(d.id) && ui.select(d.id)} onRange={(range) => onSel({ ...sel, range })} />
      </div>
      <div className="mt-6 grid gap-x-8 gap-y-6 border-t border-line px-5 py-5 xl:grid-cols-[minmax(300px,2fr)_minmax(0,3fr)]">
        <div>
          <h3 className="text-body font-semibold">{m.name} by day</h3>
          <p className="mb-3 text-small text-muted">{m.better ? 'Darker is worse.' : 'Darker is more.'} Days follow this device’s clock.</p>
          <CalendarHeat days={days} m={m} sel={sel.day} lit={lit} onPick={(t) => onSel({ ...sel, day: sel.day === t ? undefined : t })} />
        </div>
        <div>
          <h3 className="text-body font-semibold">{m.name} by {one}</h3>
          <p className="mb-3 text-small text-muted">
            {dim.ordered ? 'In order of time' : m.better ? 'Worst first, those with under 6 shipments last' : 'Most shipments first'}, all on one scale. The dashed line is the middle of all shipments{m.kind === 'rate' ? '; the bar under a rate is its likely range, the tick on it the rate for all' : ''}.
          </p>
          <Multiples groups={groups} m={m} all={total.cells[m.id].value} allMid={mid} dom={dom} ordered={dim.ordered} sel={sel.group} on={on} noun={noun} onPick={(g) => onSel({ ...sel, group: sel.group === g ? undefined : g })} />
        </div>
      </div>
      <Tables {...{ m, dm, dim, days, groups, chosen, any }} />
    </div>
  );
}

const MAX = 300;
/** The same facts as tables, worked out only once opened. */
function Tables({ m, dm, dim, days, groups, chosen, any }: { m: Measure; dm: Measure; dim: Dimension; days: ReturnType<typeof byDay>; groups: ReturnType<typeof pivot>['groups']; chosen: Dot[]; any: boolean }) {
  const [open, setOpen] = useState(false);
  const k = useKernel();
  const ui = useUi();
  const th = 'pb-1 pr-4 text-left font-medium text-muted';
  const num = 'tnum py-0.5 pr-4 text-right whitespace-nowrap';
  const fig = (c: { value: number | null; n: number; lo?: number; hi?: number }) => (
    <>
      <td className={num}>{c.n}</td>
      <td className={num}>{c.value == null ? '—' : m.format(c.value)}</td>
      <td className={num}>{(c.n >= 6 && rangeText(m, c.lo, c.hi)) || '—'}</td>
    </>
  );
  const figHead = (first: string) => <thead><tr><th className={th}>{first}</th><th className={`${th} !text-right`}>Shipments</th><th className={`${th} !text-right`}>{m.short}</th><th className={`${th} !text-right`}>Likely range</th></tr></thead>;
  const list = open ? [...chosen].sort((a, b) => b.v - a.v) : [];
  return (
    <details className="border-t border-line px-5 py-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-body font-medium">Show the spread as tables</summary>
      {open && (
        <div className="mt-3 grid items-start gap-6 text-small xl:grid-cols-2">
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full"><caption className="pb-2 text-left font-semibold">By day</caption>{figHead('Day')}
              <tbody>{days.filter((d) => d.cell.n).map((d) => <tr key={d.t} className="border-t border-line2"><td className="py-0.5 pr-4">{day(d.t)}</td>{fig(d.cell)}</tr>)}</tbody>
            </table>
          </div>
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full"><caption className="pb-2 text-left font-semibold">By {dim.name.toLowerCase()}</caption>{figHead(dim.name)}
              <tbody>{rank(groups, m, dim.ordered).map((g) => <tr key={g.key} className="border-t border-line2"><td className="py-0.5 pr-4">{g.label}</td>{fig(g.cells[m.id])}</tr>)}</tbody>
            </table>
          </div>
          <div className="max-h-[420px] overflow-auto xl:col-span-2">
            <table className="w-full"><caption className="pb-2 text-left font-semibold">{any ? 'The shipments picked' : 'Every shipment'}, highest first{list.length > MAX ? ` (the first ${MAX} of ${list.length})` : ''}</caption>
              <thead><tr><th className={th}>Shipment</th><th className={th}>{dim.name}</th><th className={th}>Delivered</th><th className={th}>On time</th><th className={`${th} !text-right`}>{dm.short}</th></tr></thead>
              <tbody>
                {list.slice(0, MAX).map((d) => (
                  <tr key={d.id} className="border-t border-line2">
                    <td className="mono py-0.5 pr-4">{k.shipments.has(d.id) ? <button className="hover:underline" onClick={() => ui.select(d.id)}>{d.row.s.plan.ref}</button> : d.row.s.plan.ref}</td>
                    <td className="py-0.5 pr-4">{dim.label(dim.key(d.row))}</td>
                    <td className="tnum py-0.5 pr-4">{day(d.row.deliveredAt)}</td>
                    <td className="py-0.5 pr-4">{d.row.onTime ? 'Yes' : 'Late'}</td>
                    <td className={num}>{dm.format(d.v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </details>
  );
}

/** What a pick keeps when the measure or the grouping changes: a day stays, a stretch of another scale does not. */
export function useSel(measureId: string, dimId: string) {
  const [sel, setSel] = useState<Sel>({});
  useEffect(() => setSel((s) => (s.range ? { ...s, range: undefined } : s)), [measureId]);
  useEffect(() => setSel((s) => (s.group != null ? { ...s, group: undefined } : s)), [dimId]);
  return [sel, setSel] as const;
}

export function DashboardSpread({ f }: { f: Filter }) {
  const k = useKernel();
  const [mId, setM] = useState('onTime');
  const [dimId, setDim] = useState('lane');
  const [sel, setSel] = useSel(mId, dimId);
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const rows = useMemo(
    () => buildRows(f, new Map([...k.archived, ...k.shipments]).values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, (s) => k.billRow(s).recoveredInr ?? 0),
    [f, k.archived, k.shipments, k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, k.billRow],
  );
  const field = 'h-7 rounded-control border border-line bg-raise px-2 text-body text-ink';
  return (
    <section className="border-b border-line" aria-label="Every shipment behind the figures">
      <SpreadPanel
        rows={rows}
        f={f}
        m={MEASURE[mId]}
        dim={DIMENSION[dimId]}
        sel={sel}
        onSel={setSel}
        controls={
          <span className="flex flex-wrap items-center gap-2 py-1">
            <select className={field} value={mId} onChange={(e) => setM(e.target.value)} aria-label="Measure shown">
              {MEASURES.filter((x) => measureShown(k.teamKind, x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <select className={field} value={dimId} onChange={(e) => setDim(e.target.value)} aria-label="Small charts by">
              {['lane', 'carrier', 'client', 'mode'].map((d) => <option key={d} value={d}>by {DIMENSION[d].name.toLowerCase()}</option>)}
            </select>
          </span>
        }
      />
    </section>
  );
}
