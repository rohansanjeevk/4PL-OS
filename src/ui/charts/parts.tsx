// What the spread charts share: their width, the note beside the pointer, and the dots as one path per colour.
import { useEffect, useRef, useState, type ReactNode } from 'react';

export function useWidth<T extends HTMLElement>(first = 0) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(first);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setW(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const TIP = 208;
/** A note beside a mark: the value first, then what it belongs to. It turns to the other side near the right edge. */
export function Tip({ x, y, w, value, children }: { x: number; y: number; w: number; value: ReactNode; children?: ReactNode }) {
  const left = x + 14 + TIP <= w ? x + 14 : Math.max(0, x - 14 - TIP);
  return (
    <div className="pointer-events-none absolute z-20 rounded-card border border-line bg-raise px-3 py-2 text-small shadow-float" style={{ left, top: y, width: Math.min(TIP, w) }}>
      <div className="text-body font-semibold">{value}</div>
      {children}
    </div>
  );
}

/** Many equal dots as one path: a zero-length line with round ends per dot. Ten thousand cost no more than one mark. */
export const dotPath = (ps: readonly { x: number; y: number }[]) => ps.map((p) => `M${p.x.toFixed(1)} ${p.y.toFixed(1)}h0`).join('');

export function Dots({ d, r, color, dim, move }: { d: string; r: number; color: string; dim?: boolean; move?: boolean }) {
  return <path d={d} fill="none" stroke={color} strokeWidth={r * 2} strokeLinecap="round" opacity={dim ? 0.18 : 1} style={{ transition: move ? 'd .45s cubic-bezier(.3,.7,.2,1), opacity .15s' : 'opacity .15s' }} />;
}
