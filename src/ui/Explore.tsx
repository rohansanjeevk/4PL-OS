import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { measureShown, revenueOfFor } from '@/kernel/teamkind';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC, PARTY } from '@/kernel/ref';
import type { Filter } from '@/kernel/analytics';
import { partsText } from '@/kernel/carbon';
import { DIMENSION, DIMENSIONS, MEASURE, MEASURES, VERDICT_TEXT, buildRows, change, pivot, previous, type Cell, type Change, type Group, type Measure } from '@/kernel/metrics';
import type { ShipmentState } from '@/kernel/types';
import { useUi } from './Shell';
import { Btn, Chevron, cx, Empty, PageHead } from './bits';
import { day } from './format';
import { SpreadPanel, useSel } from './charts/SpreadPanel';

const S1 = '#257de0'; // this period
const S2 = '#f47230'; // previous period

/** "How is this calculated?" for any figure: the one definition the whole app uses. */
export function Def({ name, text, align = 'left' }: { name: string; text: string; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const note = useRef<HTMLSpanElement>(null);
  // the note stays inside the area it sits in (#1430): the window, a panel or a table that scrolls sideways
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const at = ref.current!.getBoundingClientRect();
      let lo = 0;
      let hi = document.documentElement.clientWidth;
      for (let e = ref.current!.parentElement; e; e = e.parentElement) {
        if (getComputedStyle(e).overflowX === 'visible') continue;
        const left = e.getBoundingClientRect().left + e.clientLeft;
        if (e.clientWidth < 200) continue; // too narrow to hold a note: a cell, not an area
        lo = Math.max(lo, left);
        hi = Math.min(hi, left + e.clientWidth);
      }
      const width = Math.min(300, hi - lo - 16);
      const x = Math.max(lo + 8, Math.min(hi - 8 - width, align === 'right' ? at.right - width : at.left));
      Object.assign(note.current!.style, { width: `${width}px`, left: `${x - at.left}px` });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', off);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-block shrink-0 align-middle">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`How is ${name} calculated?`}
        aria-expanded={open}
        className="ml-1 inline-flex h-[15px] w-[15px] items-center justify-center rounded-full border border-line text-[10px] font-semibold leading-none text-muted hover:border-ink hover:text-ink"
      >
        ?
      </button>
      {open && (
        <span ref={note} role="note" className="absolute top-5 z-30 block w-[300px] whitespace-normal rounded-control border border-line bg-raise p-3 text-left text-small font-normal text-ink shadow-float">
          <span className="mb-1 block font-semibold">{name}</span>
          {text}
        </span>
      )}
    </span>
  );
}

const sign = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '');
export function fmtDelta(m: Measure, d: number) {
  const a = Math.abs(d);
  if (m.kind === 'rate' || m.unit.startsWith('%')) return `${sign(d)}${(a * 100).toFixed(1)} pts`;
  if (m.kind === 'median') return a < 0.05 ? 'no change' : `${a >= 48 ? `${(a / 24).toFixed(1)} d` : `${a.toFixed(a < 10 ? 1 : 0)} h`} ${d > 0 ? 'later' : 'earlier'}`;
  if (m.kind === 'count') return `${sign(d)}${a.toLocaleString('en-IN')}`;
  return `${sign(d)}${m.format(a)}`;
}
const range = (m: Measure, c: Cell) => (c.lo != null && c.hi != null && Number.isFinite(c.lo) && Number.isFinite(c.hi) ? (m.kind === 'rate' ? `${Math.round(c.lo * 100)} to ${Math.round(c.hi * 100)}%` : `${m.format(c.lo)} to ${m.format(c.hi)}`) : null);
const tone = (c: Change) => (c.verdict === 'better' ? 'text-ok' : c.verdict === 'worse' ? 'text-red' : c.verdict === 'changed' ? 'text-ink' : 'text-muted');

/** Group any measure by any dimension, compare two periods, and open the shipments behind any number. */
export function Explore({ f, ships }: { f: Filter; ships: Map<string, ShipmentState> }) {
  const k = useKernel();
  const revenueOf = useMemo(() => revenueOfFor<ShipmentState>(k.teamKind, k.billRow), [k.teamKind, k.billRow]);
  const recoveredOf = useMemo(() => (s: ShipmentState) => k.billRow(s).recoveredInr ?? 0, [k.billRow]);
  const ui = useUi();
  const [dimId, setDimId] = useState('lane');
  const [picked, setPicked] = useState<string[]>(['shipments', 'onTime', 'delay', 'costPerKg']);
  const [compare, setCompare] = useState(false);
  const [chartId, setChartId] = useState('onTime');
  const [sort, setSort] = useState<{ id: string; dir: 1 | -1 } | null>(null);
  const [drill, setDrill] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [defs, setDefs] = useState(false);
  const [spread, setSpread] = useState(false);
  const [sel, setSel] = useSel(chartId, dimId);

  const dim = DIMENSION[dimId];
  const measures = MEASURES.filter((m) => picked.includes(m.id));
  const chartM = MEASURE[chartId];
  const calcM = useMemo(() => MEASURES.filter((m) => picked.includes(m.id) || m.id === chartId || m.id === 'shipments'), [picked, chartId]);
  const rows = useMemo(() => buildRows(f, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, recoveredOf), [revenueOf, f, ships, k.exceptions, k.contractFor, k.orders, k.loads]);
  const pf = useMemo(() => previous(f), [f]);
  const prevRows = useMemo(() => (compare ? buildRows(pf, ships.values(), k.exceptions, k.contractFor, k.orders, k.loads, revenueOf, recoveredOf) : []), [revenueOf, compare, pf, ships, k.exceptions, k.contractFor, k.orders, k.loads]);
  const now = useMemo(() => pivot(rows, dim, calcM), [rows, dim, calcM]);
  const before = useMemo(() => pivot(prevRows, dim, calcM), [prevRows, dim, calcM]);
  const beforeBy = useMemo(() => new Map(before.groups.map((g) => [g.key, g])), [before]);

  const groups = useMemo(() => {
    const gs = [...now.groups];
    const s = sort ?? (dim.ordered ? null : { id: measures[0]?.id ?? 'shipments', dir: -1 as const });
    if (!s) return gs.sort((a, b) => a.key.localeCompare(b.key));
    if (s.id === '_label') return gs.sort((a, b) => a.label.localeCompare(b.label) * s.dir);
    return gs.sort((a, b) => ((a.cells[s.id]?.value ?? -Infinity) - (b.cells[s.id]?.value ?? -Infinity)) * s.dir);
  }, [now, sort, dim, measures]);
  useEffect(() => {
    setDrill(null);
  }, [dimId, f]);

  if (!rows.length && !prevRows.length)
    return (
      <Empty title="Nothing delivered in this range yet">
        The explorer works on delivered shipments. Widen the date range, or clear the client and mode filters above.
      </Empty>
    );

  const drillGroup: Group | null = drill == null ? null : drill === '' ? now.total : (now.groups.find((g) => g.key === drill) ?? null);
  const head = 'sticky top-0 z-10 border-b border-line bg-panel px-3 py-1.5 text-[11.5px] font-medium text-muted';
  const sortBy = (id: string) => setSort((s) => (s?.id === id ? { id, dir: s.dir === 1 ? -1 : 1 } : { id, dir: id === '_label' ? 1 : -1 }));
  const arrow = (id: string) => (sort?.id === id ? (sort.dir === 1 ? ' ↑' : ' ↓') : '');

  const copy = () => {
    const cols = ['', ...measures.flatMap((m) => (compare ? [m.name, `${m.name}, previous period`, `${m.name}, verdict`] : [m.name]))];
    const line = (g: Group) => {
      const b = g.key === '' ? before.total : beforeBy.get(g.key);
      return [
        g.label,
        ...measures.flatMap((m) => {
          const v = g.cells[m.id].value;
          if (!compare) return [v == null ? '' : String(v)];
          const bv = b?.cells[m.id].value;
          return [v == null ? '' : String(v), bv == null ? '' : String(bv), VERDICT_TEXT[change(m, g.rows, b?.rows ?? []).verdict]];
        }),
      ].join('\t');
    };
    const text = [cols.join('\t'), line(now.total), ...groups.map(line)].join('\n');
    navigator.clipboard
      ?.writeText(text)
      .then(() => setMsg('Copied. Paste into Excel or Sheets.'))
      .catch(() => setMsg('Copy was blocked here.'));
  };

  // chart geometry: one axis, zero always on it
  const chartGroups = groups.filter((g) => g.cells[chartId]?.value != null).slice(0, 16);
  const vals = chartGroups.flatMap((g) => {
    const c = g.cells[chartId];
    const b = compare ? beforeBy.get(g.key)?.cells[chartId].value : null;
    return [c.value!, c.lo ?? c.value!, c.hi ?? c.value!, ...(b != null ? [b] : [])];
  });
  const lo = chartM.kind === 'rate' ? 0 : Math.min(0, ...vals);
  const hi = chartM.kind === 'rate' ? 1 : Math.max(0, ...vals) || 1;
  const x = (v: number) => ((v - lo) / (hi - lo || 1)) * 100;
  const hg = hover != null ? chartGroups.find((g) => g.key === hover) : null;

  const CellView = ({ g, m }: { g: Group; m: Measure }) => {
    const c = g.cells[m.id];
    const b = g.key === '' ? before.total : beforeBy.get(g.key);
    const ch = compare ? change(m, g.rows, b?.rows ?? []) : null;
    const r = range(m, c);
    return (
      <td className="border-b border-line px-3 py-1.5 text-right align-top">
        <button className="tnum font-medium hover:underline" onClick={() => setDrill(g.key)} title={`${c.n} shipment${c.n === 1 ? '' : 's'} behind this number. Click to list them.`}>
          {c.value == null ? '—' : m.format(c.value)}
        </button>
        {r && c.n >= 6 && <div className="tnum text-[11px] text-faint">{r}</div>}
        {ch && (
          <div className={cx('text-[11.5px]', tone(ch))}>
            {ch.delta == null ? 'no earlier figure' : `${fmtDelta(m, ch.delta)} · ${VERDICT_TEXT[ch.verdict]}`}
          </div>
        )}
      </td>
    );
  };

  return (
    <div className="h-full overflow-y-auto">
      <PageHead title="Compare any figure" sub={<>Pick what to group by and what to show, for shipments delivered in the dates above.{k.workspace === 'sandbox' && <div className="text-small text-amber">Practice data: the shipments are simulated.</div>}</>}>
        {msg && <span className="text-body text-muted">{msg}</span>}
        <Btn kind="line" onClick={copy} title="Copies the table, tab-separated, for pasting into a spreadsheet">
          Copy table
        </Btn>
      </PageHead>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-2.5 text-[12.5px]">
        <label className="flex items-center gap-1.5">
          <span className="text-muted">Group by</span>
          <select className="h-7 rounded-[4px] border border-line bg-raise px-1.5" value={dimId} onChange={(e) => (setDimId(e.target.value), setSort(null))} aria-label="Group by">
            {DIMENSIONS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Measures">
          <span className="mr-0.5 text-muted">Show</span>
          {MEASURES.filter((m) => measureShown(k.teamKind, m.id)).map((m) => {
            const on = picked.includes(m.id);
            return (
              <button key={m.id} aria-pressed={on} onClick={() => setPicked(on ? (picked.length > 1 ? picked.filter((p) => p !== m.id) : picked) : [...picked, m.id])} className={cx('h-[26px] rounded-[4px] border px-2 text-[12px]', on ? 'border-ink bg-ink text-bg' : 'border-line bg-raise hover:bg-hover')}>
                {m.short}
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />
          Compare with the {Math.round((f.to - f.from) / 864e5)} days before
        </label>
      </div>

      <section className="border-b border-line px-5 py-3">
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-section font-semibold">
            <select className="-ml-1 rounded-[4px] border border-transparent bg-transparent px-1 font-semibold hover:border-line" value={chartId} onChange={(e) => setChartId(e.target.value)} aria-label="Measure charted">
              {MEASURES.filter((m) => measureShown(k.teamKind, m.id)).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <span className="font-normal text-muted"> by {dim.name.toLowerCase()}</span>
            <Def name={chartM.name} text={chartM.definition} />
          </h2>
          <span className="flex overflow-hidden rounded-control border border-line text-small" role="group" aria-label="Chart shows">
            {([[false, 'Averages'], [true, 'Every shipment']] as const).map(([v, l]) => (
              <button key={l} aria-pressed={spread === v} onClick={() => setSpread(v)} className={cx('h-[26px] px-2.5', spread === v ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>{l}</button>
            ))}
          </span>
          {compare && !spread && (
            <span className="flex items-center gap-3 text-[12px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-4 rounded-[2px]" style={{ background: S1 }} /> {day(f.from)} to {day(f.to)}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-[3px] rounded-[1px]" style={{ background: S2 }} /> {day(pf.from)} to {day(pf.to)}
              </span>
            </span>
          )}
          <span className="ml-auto min-h-[18px] text-[12px] text-muted">
            {spread ? (compare ? 'The comparison is in the table below.' : '') : hg
              ? (() => {
                  const c = hg.cells[chartId];
                  const r = range(chartM, c);
                  const b = compare ? beforeBy.get(hg.key)?.cells[chartId].value : null;
                  return `${hg.label}: ${chartM.format(c.value!)} on ${c.n} shipment${c.n === 1 ? '' : 's'}${r && c.n >= 6 ? `, likely range ${r}` : ''}${b != null ? `; before, ${chartM.format(b)}` : ''}`;
                })()
              : chartM.kind === 'rate' || chartM.kind === 'median'
                ? 'The thin line on each bar is the range the true figure likely lies in. Hover a bar for its numbers.'
                : 'Hover a bar for its numbers.'}
          </span>
        </div>
        {!spread && <div className="max-w-[1100px]" role="img" aria-label={`${chartM.name} by ${dim.name}`}>
          {chartGroups.map((g) => {
            const c = g.cells[chartId];
            const v = c.value!;
            const b = compare ? beforeBy.get(g.key)?.cells[chartId].value : null;
            const a = Math.min(x(0), x(v)),
              w = Math.abs(x(v) - x(0));
            return (
              <div key={g.key} className={cx('flex cursor-pointer items-center gap-2 py-[3px]', hover === g.key && 'bg-hover')} onMouseEnter={() => setHover(g.key)} onMouseLeave={() => setHover(null)} onClick={() => setDrill(g.key)}>
                <div className="w-[110px] shrink-0 truncate text-right text-[12px] sm:w-[200px]" title={g.label}>
                  {g.label}
                </div>
                <div className="relative h-[16px] min-w-0 flex-1">
                  {lo < 0 && <div className="absolute inset-y-[-3px] w-px bg-line" style={{ left: `${x(0)}%` }} />}
                  <div className="absolute inset-y-[2px]" style={{ left: `${a}%`, width: `${Math.max(w, 0.3)}%`, background: S1, opacity: c.n < 6 ? 0.45 : 1, borderRadius: v >= 0 ? '0 4px 4px 0' : '4px 0 0 4px' }} />
                  {c.lo != null && c.hi != null && c.n >= 6 && <div className="absolute top-1/2 h-px -translate-y-1/2 bg-ink" style={{ left: `${x(c.lo)}%`, width: `${Math.max(0, x(c.hi) - x(c.lo))}%` }} />}
                  {b != null && <div className="absolute inset-y-[-1px] w-[3px] rounded-[1px]" style={{ left: `calc(${x(b)}% - 1.5px)`, background: S2, boxShadow: '0 0 0 1.5px var(--bg)' }} />}
                </div>
                <div className="tnum w-[92px] shrink-0 text-[12px]">{chartM.format(v)}</div>
              </div>
            );
          })}
          {groups.length > chartGroups.length && <div className="mt-1 pl-[118px] sm:pl-[208px] text-[11.5px] text-muted">The chart shows the first {chartGroups.length}; the table below has all {groups.length}.</div>}
          {chartGroups.some((g) => g.cells[chartId].n < 6) && <div className="mt-1 pl-[118px] sm:pl-[208px] text-[11.5px] text-muted">Paler bars rest on fewer than 6 shipments.</div>}
        </div>}
      </section>
      {spread && rows.length > 0 && <div className="border-b border-line"><SpreadPanel rows={rows} f={f} m={chartM} dim={dim} sel={sel} onSel={setSel} /></div>}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className={cx(head, 'text-left')}>
                <button onClick={() => sortBy('_label')}>
                  {dim.name}
                  {arrow('_label')}
                </button>
              </th>
              {measures.map((m, i) => (
                <th key={m.id} className={cx(head, 'whitespace-nowrap text-right')}>
                  <button onClick={() => sortBy(m.id)} title={`Sort by ${m.name}`}>
                    {m.short}
                    {arrow(m.id)}
                  </button>
                  <Def name={m.name} text={m.definition} align={i >= measures.length - 2 ? 'right' : 'left'} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="bg-raise font-medium">
              <td className="border-b border-line px-3 py-1.5 align-top">All {rows.length.toLocaleString('en-IN')} delivered</td>
              {measures.map((m) => (
                <CellView key={m.id} g={now.total} m={m} />
              ))}
            </tr>
            {groups.map((g) => (
              <tr key={g.key} className={cx('hover:bg-raise', (drill === g.key || (spread && sel.group === g.key)) && 'bg-aibg')}>
                <td className="border-b border-line px-3 py-1.5 align-top">{g.label}</td>
                {measures.map((m) => (
                  <CellView key={m.id} g={g} m={m} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {compare && (
        <p className="max-w-[110ch] px-4 py-2 text-[12px] text-muted">
          A change in a rate or a median is called real only when chance alone would produce one that large less than 1 time in 20, and only with at least 8 shipments on each side. Totals and ratios move with volume and mix, so they are shown without a verdict.
        </p>
      )}

      {drillGroup && <Drill g={drillGroup} title={drill === '' ? 'All delivered shipments' : `${dim.name}: ${drillGroup.label}`} onClose={() => setDrill(null)} onOpenList={(ids) => (ui.setShipFilter({ ids: ids.join(','), idsLabel: drill === '' ? 'Analytics: all delivered in range' : `${dim.name}: ${drillGroup.label}` }), ui.go('shipments'))} />}

      <section className="border-t border-line px-4 py-3">
        <button className="text-[13px] font-semibold hover:underline" onClick={() => setDefs((v) => !v)} aria-expanded={defs}>
          <Chevron open={defs} className="align-[-1px]" /> How every figure is calculated
        </button>
        {defs && (
          <dl className="mt-2 max-w-[100ch] space-y-2 text-[12.5px]">
            {MEASURES.filter((m) => measureShown(k.teamKind, m.id)).map((m) => (
              <div key={m.id}>
                <dt className="font-semibold">
                  {m.name} <span className="font-normal text-muted">· {m.unit}</span>
                </dt>
                <dd className="text-muted">{m.definition}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </div>
  );
}

export function Drill({ g, title, onClose, onOpenList }: { g: Group; title: string; onClose: () => void; onOpenList: (ids: string[]) => void }) {
  const k = useKernel();
  const ui = useUi();
  const rows = useMemo(() => [...g.rows].sort((a, b) => b.delayH - a.delayH), [g]);
  const listed = rows.filter((r) => k.shipments.has(r.id));
  const head = 'border-b border-line px-3 py-1.5 text-left text-[11.5px] font-medium text-muted';
  const cell = 'border-b border-line px-3 py-1';
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    // braces matter: newer browsers return a promise from scrollIntoView, and an effect must not return one
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [g]);
  return (
    <section ref={ref} className="border-t-2 border-ink bg-panel">
      <div className="flex flex-wrap items-center gap-3 px-4 py-2.5">
        <h2 className="text-section font-semibold">
          {title} <span className="font-normal text-muted">· {rows.length} shipment{rows.length === 1 ? '' : 's'}, latest against plan first</span>
        </h2>
        <span className="ml-auto flex items-center gap-2">
          <Btn kind="line" disabled={!listed.length} onClick={() => onOpenList(listed.map((r) => r.id))} title={listed.length < rows.length ? `${rows.length - listed.length} are archived and are not in the Shipments list` : undefined}>
            Open {listed.length === rows.length ? 'these' : `${listed.length}`} in Shipments
          </Btn>
          <Btn onClick={onClose}>Close</Btn>
        </span>
      </div>
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full border-collapse text-[12.5px]">
          <thead className="sticky top-0 bg-panel">
            <tr>
              <th className={head}>Shipment</th>
              <th className={head}>Client</th>
              <th className={head}>Route</th>
              <th className={head}>Main carrier</th>
              <th className={head}>Delivered</th>
              <th className={cx(head, 'text-right')}>Against plan</th>
              <th className={head}>On time</th>
              <th className={cx(head, 'text-right')}>Cost</th>
              <th className={cx(head, 'text-right')}>CO2e</th>
              <th className={cx(head, 'text-right')}>Exceptions</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 300).map((r) => (
              <tr key={r.id} className="hover:bg-raise">
                <td className={cx(cell, 'mono')}>
                  {k.shipments.has(r.id) ? (
                    <button className="hover:underline" onClick={() => ui.select(r.id)}>
                      {r.s.plan.ref}
                    </button>
                  ) : (
                    <span title="Archived: kept for analytics, no longer in the working list">{r.s.plan.ref}</span>
                  )}
                </td>
                <td className={cell}>{CLIENT[r.s.plan.clientId]?.short ?? r.s.plan.clientId}</td>
                <td className={cell}>
                  {LOC[r.s.plan.origin]?.name ?? r.s.plan.origin} → {LOC[r.s.plan.destination]?.name ?? r.s.plan.destination}
                </td>
                <td className={cell}>{PARTY[r.carrier]?.name ?? '—'}</td>
                <td className={cx(cell, 'tnum whitespace-nowrap')}>{day(r.deliveredAt)}</td>
                <td className={cx(cell, 'tnum whitespace-nowrap text-right')}>{MEASURE.delay.format(r.delayH)}</td>
                <td className={cell}>{r.onTime ? 'Yes' : <span className="font-medium text-red">Late</span>}</td>
                <td className={cx(cell, 'tnum text-right')}>{r.costInr == null ? '—' : MEASURE.cost.format(r.costInr)}</td>
                <td className={cx(cell, 'tnum text-right')}>{r.co2MeasuredKg ? partsText({ estimatedKg: r.co2Kg, measuredKg: r.co2MeasuredKg }) : MEASURE.co2.format(r.co2Kg)}</td>
                <td className={cx(cell, 'tnum text-right')}>{r.exceptions || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > 300 && <p className="px-4 py-2 text-[12px] text-muted">Showing the 300 latest against plan of {rows.length}. Open them in Shipments for the full list.</p>}
      </div>
    </section>
  );
}
