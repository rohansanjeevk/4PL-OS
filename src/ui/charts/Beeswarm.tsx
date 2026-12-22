// Every shipment behind an average (#1077): one dot each along the measure's own axis, the middle half marked under them.
// Hover or arrow keys read a shipment, a click opens it, and dragging across picks a stretch that the other charts follow.
import { useMemo, useRef, useState } from 'react';
import { quantile, type Measure } from '@/kernel/metrics';
import { day } from '../format';
import { dotPath, Dots, Tip, useWidth } from './parts';
import { logTicks, swarm, ticks, type Dot, type Scale } from './spread';

const PAD = 16;

/** Short axis labels: hours against plan read as whole days where they are. */
export const axisLabel = (m: Measure, v: number) => (m.id !== 'delay' ? m.format(v) : v === 0 ? 'on plan' : `${v > 0 ? '+' : '−'}${Math.abs(v) >= 24 && Math.abs(v) % 24 === 0 ? `${Math.abs(v) / 24} d` : `${Math.abs(v)} h`}`);

export function Beeswarm({ ds, m, scale, on, range, split, describe, onOpen, onRange }: {
  ds: Dot[];
  m: Measure;
  scale: Scale;
  /** ids picked elsewhere; null when nothing is */
  on: Set<string> | null;
  range?: [number, number];
  /** colour late shipments apart */
  split: boolean;
  describe: (d: Dot) => React.ReactNode;
  onOpen: (d: Dot) => void;
  onRange: (r: [number, number] | undefined) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hov, setHov] = useState<number | null>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const down = useRef<number | null>(null);
  const anchor = useRef<number | null>(null);
  const seen = useRef<number | null>(null);
  const top = 26;
  const H = w < 480 ? 170 : 210;
  const mid = top + H / 2;
  const base = top + H + 6;
  // values past an end stand apart in a strip of their own, so none reads as a value it does not have
  const { under, over } = scale;
  const L = under ? 52 : PAD,
    R = w - (over ? 52 : PAD);
  const X = (v: number) => (v < scale.lo ? PAD : v > scale.hi ? w - PAD : L + scale.at(v) * (R - L));
  const V = (x: number) => (x <= L ? -Infinity : x >= R ? Infinity : scale.inv((x - L) / (R - L)));

  const { pts, r, tight } = useMemo(() => {
    if (w <= 0) return { pts: [], r: 4, tight: false };
    const xs = ds.map((d) => X(d.v));
    const s = swarm(xs, H / 2, w < 480 ? 4 : 5);
    return { pts: xs.map((x, i) => ({ x, y: mid + s.ys[i] })), r: s.r, tight: s.tight };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ds, scale, w]);
  const order = useMemo(() => ds.map((_, i) => i).sort((a, b) => ds[a].v - ds[b].v), [ds]);
  const paths = useMemo(() => {
    const of = (late: boolean, only?: Set<string> | null) => dotPath(pts.filter((_, i) => !ds[i].row.onTime === late && (!only || only.has(ds[i].id))));
    return { ok: of(false), late: of(true), okOn: on && of(false, on), lateOn: on && of(true, on) };
  }, [pts, ds, on]);
  const vs = useMemo(() => ds.map((d) => d.v), [ds]);
  const [q1, q2, q3] = useMemo(() => [0.25, 0.5, 0.75].map((p) => quantile(vs, p) ?? 0), [vs]);

  const near = (x: number, y: number) => {
    let best = -1,
      bd = 24 * 24;
    pts.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) (bd = d), (best = i);
    });
    return best < 0 ? null : best;
  };
  const place = (e: React.PointerEvent) => {
    const b = e.currentTarget.getBoundingClientRect();
    return [Math.min(w, Math.max(0, e.clientX - b.left)), e.clientY - b.top] as const;
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && (range || hov != null)) {
      e.stopPropagation();
      setHov(null);
      onRange(undefined);
      return;
    }
    if (e.key === 'Enter' && hov != null) return void (e.preventDefault(), onOpen(ds[hov]));
    const step = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10, Home: -1e9, End: 1e9 }[e.key];
    if (!step || !order.length) return;
    e.preventDefault();
    const was = hov == null ? -1 : order.indexOf(hov);
    const to = was < 0 && Math.abs(step) < 1e9 ? order.findIndex((i) => ds[i].v >= q2) : Math.min(order.length - 1, Math.max(0, was + step));
    setHov(order[to]);
    if (e.shiftKey) {
      anchor.current ??= was < 0 ? to : was;
      const [a, b] = [ds[order[anchor.current]].v, ds[order[to]].v];
      onRange([Math.min(a, b), Math.max(a, b)]);
    } else anchor.current = null;
  };

  const blue = 'var(--s1)',
    late = split ? 'var(--s2)' : 'var(--s1)';
  const box = drag ?? (range ? ([range[0] === -Infinity ? 0 : X(range[0]) - r, range[1] === Infinity ? w : X(range[1]) + r] as const) : null);
  const tk = w > 0 ? (scale.log ? logTicks(scale.lo, scale.hi, w < 480 ? 4 : 9) : ticks(scale.lo, scale.hi, w < 480 ? 4 : 8, m.id === 'delay')) : [];
  const h = hov != null && pts[hov] ? hov : null;
  const lab = X(q2) > w * 0.6;
  return (
    <div ref={ref} className="relative">
      <svg
        width={w}
        height={base + 24}
        tabIndex={0}
        role="application"
        aria-roledescription="dot chart"
        aria-label={`${ds.length} shipments by ${m.name.toLowerCase()}. Middle shipment ${m.format(q2)}; middle half ${m.format(q1)} to ${m.format(q3)}. Arrow keys move between shipments, Enter opens one, Shift with an arrow picks a stretch.`}
        className="block select-none"
        style={{ touchAction: 'pan-y', cursor: h != null ? 'pointer' : 'crosshair' }}
        onKeyDown={key}
        onBlur={() => setHov(null)}
        onPointerDown={(e) => {
          if (e.button) return;
          down.current = place(e)[0];
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer has nothing to capture */ }
        }}
        onPointerMove={(e) => {
          const [x, y] = place(e);
          if (down.current != null && (drag || Math.abs(x - down.current) > 5)) {
            setHov(null);
            setDrag([Math.min(x, down.current), Math.max(x, down.current)]);
          } else setHov(near(x, y));
        }}
        onPointerUp={(e) => {
          const [x, y] = place(e);
          if (drag) onRange([V(drag[0]), V(drag[1])]);
          else if (down.current != null) {
            const i = near(x, y);
            if (i == null) onRange(undefined);
            // on a touch screen the first tap reads the shipment and the second opens it
            else if (e.pointerType !== 'touch' || seen.current === i) onOpen(ds[i]);
            seen.current = i;
            setHov(i);
          }
          down.current = null;
          setDrag(null);
        }}
        onPointerCancel={() => ((down.current = null), setDrag(null))}
        onPointerLeave={() => down.current == null && setHov(null)}
      >
        {tk.filter((t) => w >= 480 || ((!over || X(t) < R - 84) && (!under || X(t) > L + 84))).map((t) => (
          <g key={t}>
            <line x1={X(t)} x2={X(t)} y1={top} y2={base} stroke={t === 0 && m.id === 'delay' ? 'var(--axis)' : 'var(--grid)'} />
            <text x={X(t)} y={base + 18} textAnchor={X(t) < 28 ? 'start' : X(t) > w - 28 ? 'end' : 'middle'} fontSize="11" fill="var(--muted)" className="tnum">
              {axisLabel(m, t)}
            </text>
          </g>
        ))}
        {[under && L - 18, over && R + 18].map((x, i) => (x ? <line key={i} x1={x} x2={x} y1={top} y2={base} stroke="var(--axis)" /> : null))}
        {over > 0 && <text x={w} y={w < 480 ? base + 18 : 12} textAnchor="end" fontSize="11" fill="var(--muted)">{over} past {m.format(scale.hi)}</text>}
        {under > 0 && <text x={0} y={w < 480 ? base + 18 : 12} fontSize="11" fill="var(--muted)">{under} past {m.format(scale.lo)}</text>}
        {box && <rect x={box[0]} width={Math.max(0, box[1] - box[0])} y={top} height={base - top} fill="var(--ink)" opacity={0.06} />}
        {box && [box[0], box[1]].map((x, i) => <line key={i} x1={x} x2={x} y1={top} y2={base} stroke="var(--muted)" />)}
        <Dots d={paths.ok} r={r} color={blue} dim={!!on} move />
        <Dots d={paths.late} r={r} color={late} dim={!!on} move />
        {paths.okOn && <Dots d={paths.okOn} r={r} color={blue} />}
        {paths.lateOn && <Dots d={paths.lateOn} r={r} color={late} />}
        {ds.length > 1 && w > 0 && (
          <>
            <line x1={X(q2)} x2={X(q2)} y1={top - 6} y2={base} stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="6 4" pointerEvents="none" />
            <text x={X(q2) + (lab ? -6 : 6)} y={12} textAnchor={lab ? 'end' : 'start'} fontSize="12" fontWeight="600" fill="var(--ink)">
              Middle shipment {m.format(q2)}
            </text>
            <line x1={X(q1)} x2={X(q3)} y1={base} y2={base} stroke="var(--ink)" strokeWidth="4" strokeLinecap="round" />
          </>
        )}
        {h != null && <circle cx={pts[h].x} cy={pts[h].y} r={r + 2.5} fill="none" stroke="var(--ink)" strokeWidth="1.5" pointerEvents="none" />}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted">
        {split && <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ background: blue }} />On time</span>}
        {split && <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full" style={{ background: late }} />Late</span>}
        <span className="flex items-center gap-1.5"><i className="h-1 w-5 rounded-full bg-ink" />Middle half: {m.format(q1)} to {m.format(q3)}</span>
        {scale.log && <span>The scale multiplies: each equal step is the same number of times more.</span>}
        {tight && <span>Dots overlap: there are more than fit.</span>}
      </div>
      <div aria-live="polite" className="sr-only">{h != null ? `${ds[h].row.s.plan.ref}: ${m.format(ds[h].v)}` : ''}</div>
      {h != null && !drag && (
        <Tip x={pts[h].x} y={Math.min(pts[h].y + 12, base - 40)} w={w} value={m.format(ds[h].v)}>
          <div className="text-muted">{describe(ds[h])}</div>
          <div className="text-muted">Delivered {day(ds[h].row.deliveredAt)}, {ds[h].row.onTime ? 'on time' : 'late'}</div>
        </Tip>
      )}
    </div>
  );
}
