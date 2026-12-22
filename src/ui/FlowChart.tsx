// A money flow (#1076): what it was on the left, what came of it on the right, bands between them drawn to one scale.
// With `whole`, a bar of the full amount stands before it and its slice opens out into the flow, with the enlargement
// stated. Hover or focus reads a band out; choosing one filters the list the screen keeps underneath.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Flow } from '@/kernel/moneyflow';
import { cx } from './bits';

/** What is chosen: a band (both ends), a node (one end) or everything (neither). */
export interface Pick {
  from?: string;
  to?: string;
}
export const inrText = (v: number) => `${Math.round(v) < 0 ? '−' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}`;
/** Short for a drawing; the table has the full figure. */
const inrShort = (v: number) => {
  const a = Math.abs(v);
  return a >= 1e7 ? `₹${(v / 1e7).toFixed(2)} cr` : a >= 1e5 ? `₹${(v / 1e5).toFixed(2)} lakh` : inrText(v);
};
export const shareText = (part: number, whole: number) => {
  const p = whole > 0 ? (part / whole) * 100 : 0;
  return p > 0 && p < 0.1 ? 'under 0.1%' : p > 99.9 && p < 100 ? 'over 99.9%' : `${p.toFixed(p < 10 || p > 90 ? 1 : 0)}%`;
};

const SLOT = 40; // room for a name and an amount
const GAP = 8;
const BAR = 6;
interface Box {
  id: string;
  y: number;
  h: number;
  /** middle of the label */
  mid: number;
}
/** Pixels per rupee such that every column fits the height, each node with room for its label. */
function scaleFor(cols: number[][], H: number) {
  const tall = (k: number) => Math.max(...cols.map((c) => c.reduce((a, v) => a + Math.max(SLOT, v * k), 0) + GAP * Math.max(0, c.length - 1)));
  let lo = 0;
  let hi = H / Math.max(1, ...cols.map((c) => c.reduce((a, v) => a + v, 0)));
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (tall(m) <= H) lo = m;
    else hi = m;
  }
  return lo;
}
function stack(nodes: { id: string; inr: number }[], k: number, H: number): Box[] {
  const slots = nodes.map((n) => Math.max(SLOT, Math.max(0, n.inr) * k));
  const used = slots.reduce((a, b) => a + b, 0);
  // what is left over goes between the nodes, up to a point, so both columns stay compact and level at the top
  const gap = nodes.length > 1 ? Math.min(28, (H - used) / (nodes.length - 1)) : 0;
  let y = 0;
  return nodes.map((n, i) => {
    const h = Math.max(1.5, Math.max(0, n.inr) * k);
    const b = { id: n.id, y: y + (slots[i] - h) / 2, h, mid: y + slots[i] / 2 };
    y += slots[i] + gap;
    return b;
  });
}

export function FlowChart({ flow, tone, whole, heads, unit, name, pick, onPick }: {
  flow: Flow;
  /** colour per right-hand node: a token, so it holds in both themes */
  tone: Record<string, string>;
  whole?: { inr: number; label: string; rest: string };
  heads: [string, string];
  /** what a record is, one and many */
  unit: [string, string];
  name: string;
  pick: Pick;
  onPick: (p: Pick) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [over, setOver] = useState<Pick | null>(null);
  const clip = useId();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(260, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const narrow = w < 720;
  const lens = !!whole && !narrow;
  const rows = Math.max(flow.sources.length, flow.targets.length);
  const H = Math.max(200, rows * (SLOT + GAP + 12));

  const g = useMemo(() => {
    const val = (ns: { inr: number }[]) => ns.map((n) => Math.max(0, n.inr));
    const k = scaleFor([val(flow.sources), val(flow.targets)], H);
    const left = stack(flow.sources, k, H);
    const right = stack(flow.targets, k, H);
    const outY = new Map(left.map((b) => [b.id, b.y]));
    const inY = new Map(right.map((b) => [b.id, b.y]));
    const bands = flow.bands.map((b) => {
      const h = Math.max(0, b.inr) * k;
      const y0 = outY.get(b.from) ?? 0;
      const y1 = inY.get(b.to) ?? 0;
      outY.set(b.from, y0 + h);
      inY.set(b.to, y1 + h);
      return { ...b, y0, y1, h };
    });
    return { k, left, right, bands };
  }, [flow, H]);

  // where the columns stand
  const x1 = lens ? Math.round(w * 0.27) : 0;
  const lab = narrow ? 0 : lens ? 172 : 196;
  const from = x1 + BAR + lab;
  const to = narrow ? w - BAR : w - 178;
  const cx0 = (from + to) / 2;
  const ribbon = (b: { y0: number; y1: number; h: number }) => {
    const h = Math.max(b.h, 1.2);
    return `M${from},${b.y0}C${cx0},${b.y0} ${cx0},${b.y1} ${to},${b.y1}V${b.y1 + h}C${cx0},${b.y1 + h} ${cx0},${b.y0 + h} ${from},${b.y0 + h}Z`;
  };
  const kWhole = whole && whole.inr > 0 ? H / whole.inr : 0;
  const slice = whole ? Math.min(H, Math.max(2, Math.max(0, flow.inr) * kWhole)) : 0;
  const larger = kWhole > 0 ? g.k / kWhole : 0;
  const bottom = g.left.length ? g.left[g.left.length - 1].y + g.left[g.left.length - 1].h : 0;

  const cur = over ?? pick;
  const any = cur.from != null || cur.to != null;
  const lit = (f?: string, t?: string) => !any || ((cur.from == null || f == null || cur.from === f) && (cur.to == null || t == null || cur.to === t));
  // a node is lit when a lit band reaches it
  const nodeLit = (side: 'from' | 'to', id: string) => !any || flow.bands.some((b) => b[side] === id && lit(b.from, b.to));
  const same = (a: Pick, b: Pick) => a.from === b.from && a.to === b.to;
  const label = (p: Pick) => [flow.sources.find((s) => s.id === p.from)?.label, flow.targets.find((t) => t.id === p.to)?.label].filter(Boolean).join(' → ');
  const amount = (p: Pick) => (p.from != null && p.to != null ? flow.bands.find((b) => b.from === p.from && b.to === p.to) : p.from != null ? flow.sources.find((s) => s.id === p.from) : flow.targets.find((t) => t.id === p.to));
  const count = (n: number) => `${n} ${n === 1 ? unit[0] : unit[1]}`;
  const hit = (p: Pick) => {
    const v = amount(p);
    return {
      role: 'button',
      tabIndex: 0,
      'aria-pressed': same(pick, p),
      'aria-label': `${label(p)}: ${inrText(v?.inr ?? 0)}, ${count(v?.n ?? 0)}`,
      // the shape shows its own ring; the browser's outline is a box the clip would cut into a stray line
      style: { outline: 'none' },
      className: 'cursor-pointer [&:focus-visible_.ring]:opacity-100',
      onPointerEnter: () => setOver(p),
      onPointerLeave: () => setOver(null),
      onFocus: () => setOver(p),
      onBlur: () => setOver(null),
      onClick: () => onPick(same(pick, p) ? {} : p),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onPick(same(pick, p) ? {} : p);
      },
    };
  };
  const cv = amount(cur);

  // the bands draw across once, from left to right
  const wipe = useRef<SVGRectElement>(null);
  const ready = w > 0;
  useEffect(() => {
    if (!ready || !wipe.current?.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = wipe.current.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 700, easing: 'cubic-bezier(.22,.7,.2,1)' });
    return () => a.cancel();
  }, [ready]);

  const text = (x: number, b: Box, title: string, v: number, anchor: 'start' | 'end', on: boolean) => (
    <text x={x} y={b.mid} textAnchor={anchor} className="pointer-events-none transition-opacity duration-150" opacity={on ? 1 : 0.6} style={narrow ? { paintOrder: 'stroke', stroke: 'var(--bg)', strokeWidth: 3, strokeLinejoin: 'round' } : undefined}>
      <tspan x={x} dy="-3" className="fill-ink text-small" fontWeight={500}>{title}</tspan>
      <tspan x={x} dy="15" className="tnum fill-muted text-small">{inrShort(v)}</tspan>
    </text>
  );

  return (
    <div>
      {whole && !lens && (
        <div className="mb-4">
          <div className="flex h-2 gap-[2px]" aria-hidden="true">
            <i className="rounded-full bg-ink" style={{ width: `max(3px, ${whole.inr > 0 ? (Math.max(0, flow.inr) / whole.inr) * 100 : 0}%)` }} />
            <i className="flex-1 rounded-full" style={{ background: 'var(--axis)' }} />
          </div>
          <div className="mt-1.5 flex justify-between gap-3 text-small">
            <span><b className="font-semibold">{inrShort(flow.inr)}</b> <span className="text-muted">questioned, {shareText(flow.inr, whole.inr)}</span></span>
            <span className="text-right text-muted">{whole.rest} {inrShort(whole.inr - flow.inr)}</span>
          </div>
        </div>
      )}
      <div ref={box} className="relative w-full" style={{ minHeight: H + 26 }}>
        {ready && (
          <svg width={w} height={H + 26} role="group" aria-label={name} className="block overflow-visible">
            <defs>
              <clipPath id={clip}>
                <rect ref={wipe} x={from} y={-4} width={Math.max(0, to - from)} height={H + 8} style={{ transformBox: 'fill-box', transformOrigin: 'left' }} />
              </clipPath>
              {/* a band takes on its outcome's colour as it gets there */}
              {flow.targets.map((t, i) => (
                <linearGradient key={t.id} id={`${clip}-${i}`} gradientUnits="userSpaceOnUse" x1={from} x2={to} y1={0} y2={0}>
                  <stop offset="0" stopColor={tone[t.id] ?? 'var(--axis)'} stopOpacity={0.35} />
                  <stop offset="1" stopColor={tone[t.id] ?? 'var(--axis)'} />
                </linearGradient>
              ))}
            </defs>
            <g className="fill-muted text-small">
              {lens && <text x={0} y={11}>{whole!.label}</text>}
              <text x={x1} y={11}>{heads[0]}</text>
              <text x={narrow ? w : to} y={11} textAnchor={narrow ? 'end' : 'start'}>{heads[1]}</text>
            </g>
            <g transform="translate(0,26)">
              {lens && (
                <g>
                  <path d={`M${BAR + 2},0C${x1 * 0.6},0 ${x1 * 0.6},${g.left[0]?.y ?? 0} ${x1 - 4},${g.left[0]?.y ?? 0}V${bottom}C${x1 * 0.6},${bottom} ${x1 * 0.6},${slice} ${BAR + 2},${slice}Z`} fill="var(--line2)" />
                  <rect x={0} y={0} width={BAR} height={slice} rx={Math.min(2, slice / 2)} fill="var(--ink)" />
                  <rect x={0} y={slice + 2} width={BAR} height={Math.max(0, H - slice - 2)} rx={2} fill="var(--axis)" />
                  <text x={BAR + 10} y={H - 34}>
                    <tspan x={BAR + 10} className="fill-ink text-small" fontWeight={500}>{whole!.rest}</tspan>
                    <tspan x={BAR + 10} dy="15" className="tnum fill-muted text-small">{inrShort(whole!.inr - flow.inr)}</tspan>
                    <tspan x={BAR + 10} dy="15" className="tnum fill-muted text-small">{shareText(whole!.inr - flow.inr, whole!.inr)}</tspan>
                  </text>
                </g>
              )}
              <g clipPath={`url(#${clip})`}>
                {g.bands.map((b) => {
                  const p = { from: b.from, to: b.to };
                  const on = lit(b.from, b.to);
                  return (
                    <g key={`${b.from}>${b.to}`} {...hit(p)} data-band={`${b.from}>${b.to}`}>
                      <path d={ribbon(b)} fill={`url(#${clip}-${flow.targets.findIndex((t) => t.id === b.to)})`} className="transition-opacity duration-150" opacity={!any ? 0.5 : on ? 0.8 : 0.14} />
                      <path d={ribbon(b)} fill="none" stroke="transparent" strokeWidth={Math.max(0, 14 - b.h)} pointerEvents="stroke" />
                      <path d={ribbon(b)} fill="none" stroke="var(--ai)" strokeWidth={2} className="ring pointer-events-none opacity-0" />
                    </g>
                  );
                })}
              </g>
              {(['from', 'to'] as const).map((side) =>
                (side === 'from' ? flow.sources : flow.targets).map((s, i) => {
                  const b = (side === 'from' ? g.left : g.right)[i];
                  const on = nodeLit(side, s.id);
                  const lx = side === 'from' ? x1 : to;
                  const wide = narrow ? Math.min(140, w * 0.42) : side === 'from' ? BAR + lab : w - to;
                  const hx = side === 'to' && narrow ? w - wide : lx;
                  return (
                    <g key={side + s.id} {...hit({ [side]: s.id })} data-node={`${side}:${s.id}`}>
                      <rect x={hx} y={Math.min(b.y, b.mid - SLOT / 2)} width={wide} height={Math.max(b.h, SLOT)} fill="transparent" />
                      <rect className="ring opacity-0" x={hx - 1} y={Math.min(b.y, b.mid - SLOT / 2)} width={wide} height={Math.max(b.h, SLOT)} rx={4} fill="none" stroke="var(--ai)" strokeWidth={2} />
                      {/* the left node's bar stands where its bands start, its label before it */}
                      <rect x={side === 'from' ? from - BAR : to} y={b.y} width={BAR} height={b.h} rx={Math.min(2, b.h / 2)} fill={side === 'from' ? 'var(--ink)' : (tone[s.id] ?? 'var(--axis)')} opacity={on ? 1 : 0.35} className="transition-opacity duration-150" />
                      {side === 'from' ? text(narrow ? BAR + 8 : x1, b, s.label, s.inr, 'start', on) : narrow ? text(to - 8, b, s.label, s.inr, 'end', on) : text(to + BAR + 10, b, s.label, s.inr, 'start', on)}
                    </g>
                  );
                }),
              )}
            </g>
          </svg>
        )}
      </div>
      <p className={cx('mt-2 min-h-[36px] text-small sm:min-h-[18px]', any ? 'text-ink' : 'text-muted')} data-testid="flow-readout">
        {any && cv ? (
          <>
            {label(cur)}: <b className="tnum font-semibold">{inrText(cv.inr)}</b>, {count(cv.n)}, {shareText(cv.inr, flow.inr)} of what is drawn
          </>
        ) : (
          <>
            Choose a band or a name to list its {unit[1]}.{lens && larger > 1.5 ? ` The questioned part is drawn ${larger < 10 ? larger.toFixed(1) : Math.round(larger)} times larger than the bar.` : ''}
          </>
        )}
      </p>
    </div>
  );
}

/** The same facts as a table: a row per left-hand node, a column per right-hand one. */
export function FlowTable({ flow, head, extra, total }: { flow: Flow; head: string; extra?: { label: string; note: string; inr: number }[]; total: { label: string; inr: number } }) {
  const cell = 'tnum whitespace-nowrap py-1.5 pl-4 text-right';
  return (
    <details className="group">
      <summary className="w-fit cursor-pointer text-small text-muted hover:text-ink">Show as a table</summary>
      <div className="overflow-x-auto">
        <table className="mt-2 w-full text-small" data-testid="flow-table">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1.5 font-medium">{head}</th>
              {flow.targets.map((t) => (
                <th key={t.id} className="py-1.5 pl-4 text-right font-medium">{t.label}</th>
              ))}
              <th className="py-1.5 pl-4 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {flow.sources.map((s) => (
              <tr key={s.id} className="border-b border-line2">
                <th scope="row" className="py-1.5 text-left font-normal">{s.label}</th>
                {flow.targets.map((t) => {
                  const b = flow.bands.find((x) => x.from === s.id && x.to === t.id);
                  return <td key={t.id} className={cell}>{b ? inrText(b.inr) : '–'}</td>;
                })}
                <td className={cx(cell, 'font-medium')}>{inrText(s.inr)}</td>
              </tr>
            ))}
            {extra?.map((x) => (
              <tr key={x.label} className="border-b border-line2">
                <th scope="row" className="py-1.5 text-left font-normal">{x.label}</th>
                <td colSpan={flow.targets.length} className="py-1.5 pl-4 text-right text-muted">{x.note}</td>
                <td className={cx(cell, 'font-medium')}>{inrText(x.inr)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="py-1.5 text-left font-semibold">{total.label}</th>
              {flow.targets.map((t) => (
                <td key={t.id} className={cell}>{extra ? '' : inrText(t.inr)}</td>
              ))}
              <td className={cx(cell, 'font-semibold')}>{inrText(total.inr)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** The records behind what is chosen, largest first. */
export function FlowList({ flow, pick, title, row, onOpen, unit }: { flow: Flow; pick: Pick; title: string; row: (id: string) => { name: string; ref: string; note: string } | null; onOpen: (id: string) => void; unit: [string, string] }) {
  const [all, setAll] = useState(false);
  const by = new Map<string, number>();
  for (const c of flow.cells) if ((pick.from == null || c.from === pick.from) && (pick.to == null || c.to === pick.to)) by.set(c.id, (by.get(c.id) ?? 0) + c.inr);
  const items = [...by].filter(([, v]) => Math.abs(v) >= 0.5).sort((a, b) => b[1] - a[1]);
  const shown = all ? items : items.slice(0, 8);
  const heading = [flow.sources.find((s) => s.id === pick.from)?.label, flow.targets.find((t) => t.id === pick.to)?.label].filter(Boolean).join(' → ') || title;
  return (
    <section data-testid="flow-list">
      <div className="flex items-baseline justify-between gap-3 border-b border-line pb-2">
        <h2 className="text-section font-semibold">{heading}</h2>
        <span className="tnum shrink-0 text-small text-muted">{items.length} {items.length === 1 ? unit[0] : unit[1]}</span>
      </div>
      <ul>
        {shown.map(([id, v]) => {
          const r = row(id);
          return (
            r && (
              <li key={id}>
                <button onClick={() => onOpen(id)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 border-b border-line2 py-2 text-left hover:bg-hover sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_110px]">
                  <span className="truncate text-body font-medium">{r.name}</span>
                  <span className="mono truncate text-muted max-sm:order-3">{r.ref}</span>
                  <span className="truncate text-small text-muted max-sm:order-4 max-sm:text-right">{r.note}</span>
                  <span className="tnum text-right text-body">{inrText(v)}</span>
                </button>
              </li>
            )
          );
        })}
      </ul>
      {items.length > 8 && (
        <button className="py-2 text-small text-ai hover:underline" onClick={() => setAll(!all)}>
          {all ? 'Show the largest 8' : `Show all ${items.length}`}
        </button>
      )}
    </section>
  );
}
