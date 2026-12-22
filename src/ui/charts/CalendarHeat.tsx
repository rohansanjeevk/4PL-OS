// A measure by day, laid out as a calendar (#1077): weeks across, weekdays down. Colour is the figure; the size of the
// square is how many shipments it rests on, so a day with one late delivery does not shout like a day with ten.
import { useMemo, useRef, useState } from 'react';
import type { Measure } from '@/kernel/metrics';
import { cx } from '../bits';
import { FEW, domain, shade, type Day } from './spread';
import { Tip, useWidth } from './parts';

const Q = ['var(--q1)', 'var(--q2)', 'var(--q3)', 'var(--q4)', 'var(--q5)'];
const DOW = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];
const LEFT = 34;
const TOP = 20;
const long = (t: number) => new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });

export function CalendarHeat({ days, m, sel, lit, onPick }: { days: Day[]; m: Measure; sel?: number; /** days that hold a picked shipment; the rest fade */ lit: Set<number> | null; onPick: (t: number) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hov, setHov] = useState<number | null>(null);
  const [at, setAt] = useState(() => days.length - 1);
  const btns = useRef(new Map<number, HTMLButtonElement>());
  const dom = useMemo<[number, number]>(() => (m.kind === 'rate' ? [0, 1] : domain(days.flatMap((d) => (d.cell.value == null ? [] : [d.cell.value])))), [days, m]);
  const weeks = (days.at(-1)?.week ?? 0) + 1;
  const size = Math.max(14, Math.min(32, Math.floor((w - LEFT) / weeks)));
  const x = (d: Day) => LEFT + d.week * size;
  const y = (d: Day) => TOP + d.dow * size;
  const cur = Math.min(at, days.length - 1);

  const key = (e: React.KeyboardEvent) => {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? days.length - 1 : step ? cur + step : null;
    if (to == null || to < 0 || to >= days.length) return;
    e.preventDefault();
    setAt(to);
    btns.current.get(to)?.focus();
  };
  const ends = m.better === 'high' ? [dom[1], dom[0]] : dom;
  const h = hov != null ? days[hov] : null;
  return (
    <div ref={ref} className="relative">
      <div role="group" aria-label={`${m.name} by day. Arrow keys move between days, Enter picks one.`} className="relative" style={{ height: TOP + 7 * size }} onKeyDown={key} onPointerLeave={() => setHov(null)}>
        {DOW.map((n, i) => n && <span key={n} aria-hidden="true" className="absolute left-0 flex items-center text-label text-faint" style={{ top: TOP + i * size, height: size }}>{n}</span>)}
        {days.map((d, i) => {
          const first = new Date(d.t).getDate() === 1;
          const label = i === 0 ? !days.slice(1, 15).some((o) => new Date(o.t).getDate() === 1) : first;
          return label ? <span key={d.t} aria-hidden="true" className="absolute top-0 whitespace-nowrap text-label text-muted" style={{ left: x(d) }}>{new Date(d.t).toLocaleDateString('en-GB', { month: 'short' })}</span> : null;
        })}
        {w > 0 &&
          days.map((d, i) => {
            const v = d.cell.value;
            const full = size - 3;
            const side = v == null ? 4 : m.kind === 'count' ? full : Math.round(full * (0.45 + 0.55 * Math.min(1, (d.cell.n - 1) / (FEW - 1))));
            return (
              <button
                key={d.t}
                ref={(el) => void (el ? btns.current.set(i, el) : btns.current.delete(i))}
                type="button"
                tabIndex={i === cur ? 0 : -1}
                aria-pressed={sel === d.t}
                aria-disabled={v == null}
                aria-label={v == null ? `${long(d.t)}: nothing delivered` : `${long(d.t)}: ${m.format(v)}, ${d.cell.n} shipment${d.cell.n === 1 ? '' : 's'}`}
                onPointerEnter={() => setHov(i)}
                onFocus={() => (setHov(i), setAt(i))}
                onBlur={() => setHov(null)}
                onClick={() => (setAt(i), v != null && onPick(d.t))}
                className={cx('absolute flex items-center justify-center rounded-label', v == null && 'cursor-default')}
                style={{ left: x(d), top: y(d), width: size, height: size }}
              >
                <span
                  className="block transition-[opacity,background-color]"
                  style={{
                    width: side,
                    height: side,
                    borderRadius: v == null ? 2 : Math.min(4, side / 4),
                    background: v == null ? 'var(--grid)' : Q[shade(v, dom, m.better)],
                    opacity: lit && v != null && !lit.has(d.t) ? 0.18 : 1,
                    boxShadow: sel === d.t || (hov === i && v != null) ? `0 0 0 1.5px var(--bg), 0 0 0 3px ${sel === d.t ? 'var(--ink)' : 'var(--axis)'}` : undefined,
                  }}
                />
              </button>
            );
          })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-small text-muted">
        <span className="flex items-center gap-1.5">
          <span className="tnum">{m.format(ends[0])}</span>
          <span className="flex gap-[2px]" aria-hidden="true">
            {Q.map((c) => <i key={c} className="block h-2.5 w-4 first:rounded-l-label last:rounded-r-label" style={{ background: c }} />)}
          </span>
          <span className="tnum">{m.format(ends[1])}</span>
        </span>
        {m.kind !== 'count' && <span>A smaller square rests on fewer than {FEW} shipments.</span>}
      </div>
      {h && (
        <Tip x={x(h) + size / 2} y={y(h) + size + 4} w={w} value={h.cell.value == null ? 'Nothing delivered' : m.format(h.cell.value)}>
          <div className="text-muted">{long(h.t)}</div>
          {h.cell.value != null && <div className="tnum text-muted">{h.cell.n} shipment{h.cell.n === 1 ? '' : 's'}{m.kind === 'rate' && h.cell.lo != null ? `; likely range ${Math.round(h.cell.lo * 100)} to ${Math.round(h.cell.hi! * 100)}%` : ''}</div>}
        </Tip>
      )}
    </div>
  );
}
