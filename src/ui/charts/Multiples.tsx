// The same small chart once per lane, carrier or other group, on one shared scale (#1077), so the eye compares shapes
// and not labels. Each shows its figure with its range, and its shipments as dots over their middle half.
import { useMemo, useState } from 'react';
import { quantile, type Group, type Measure } from '@/kernel/metrics';
import { cx } from '../bits';
import { dotPath, Dots, useWidth } from './parts';
import { FEW, dotMeasure, dots, rank, swarm } from './spread';

/** A figure and the range the true one likely lies in, on a fixed scale, with a tick where all shipments together stand. */
export function RangeBar({ lo, hi, v, all, dom }: { lo: number; hi: number; v: number; all: number | null; dom: [number, number] }) {
  const x = (n: number) => `${Math.min(100, Math.max(0, ((n - dom[0]) / (dom[1] - dom[0])) * 100))}%`;
  return (
    <span className="relative block h-3" aria-hidden="true">
      <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
      <span className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full" style={{ left: x(lo), right: `calc(100% - ${x(hi)})`, background: 'var(--axis)' }} />
      {all != null && <span className="absolute inset-y-0 w-px bg-ink/60" style={{ left: x(all) }} />}
      <span className="absolute top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink" style={{ left: x(v), boxShadow: '0 0 0 2px var(--bg)' }} />
    </span>
  );
}

export const rangeText = (m: Measure, lo?: number, hi?: number) => (lo == null || hi == null || !Number.isFinite(lo) || !Number.isFinite(hi) ? null : m.kind === 'rate' ? `${Math.round(lo * 100)} to ${Math.round(hi * 100)}%` : `${m.format(lo)} to ${m.format(hi)}`);

const H = 46;
function Panel({ g, m, all, allMid, dom, sel, on, onPick }: { g: Group; m: Measure; all: number | null; allMid: number; dom: [number, number]; sel: boolean; on: Set<string> | null; onPick: () => void }) {
  const [ref, w] = useWidth<HTMLSpanElement>();
  const dm = dotMeasure(m);
  const ds = useMemo(() => dots(g.rows, dm), [g, dm]);
  const X = (v: number) => 4 + ((Math.min(dom[1], Math.max(dom[0], v)) - dom[0]) / (dom[1] - dom[0])) * (w - 8);
  const { pts, r } = useMemo(() => {
    const xs = ds.map((d) => X(d.v));
    const s = swarm(xs, H / 2, 3.5);
    return { pts: xs.map((x, i) => ({ x, y: H / 2 + s.ys[i] })), r: s.r };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ds, dom[0], dom[1], w]);
  const c = g.cells[m.id];
  const split = dm !== m;
  const few = c.n < FEW;
  const vs = ds.map((d) => d.v);
  const [q1, q2, q3] = [0.25, 0.5, 0.75].map((p) => quantile(vs, p) ?? 0);
  const some = !on || g.rows.some((x) => on.has(x.id));
  const path = (late: boolean, lit: boolean) => dotPath(pts.filter((_, i) => split && !ds[i].row.onTime === late && (!on || on.has(ds[i].id)) === lit));
  const plain = (lit: boolean) => dotPath(pts.filter((_, i) => !split && (!on || on.has(ds[i].id)) === lit));
  const rt = few ? null : rangeText(m, c.lo, c.hi);
  return (
    <button
      type="button"
      aria-pressed={sel}
      onClick={onPick}
      aria-label={`${g.label}: ${c.value == null ? 'no figure' : m.format(c.value)}${rt ? `, likely range ${rt}` : ''}, ${c.n} shipment${c.n === 1 ? '' : 's'}${vs.length > 1 ? `, middle half ${dm.format(q1)} to ${dm.format(q3)}` : ''}`}
      className={cx('block w-full border-b border-line px-3 py-3 text-left', sel ? 'bg-sel' : 'hover:bg-hover')}
    >
      <span className={cx('block transition-opacity', !some && 'opacity-40')}>
        <span className="block truncate text-small text-muted" title={g.label}>{g.label}</span>
        <span className="mt-0.5 flex items-baseline gap-2">
          <span className={cx('tnum text-section font-semibold', few && 'text-muted')}>{c.value == null ? '—' : m.format(c.value)}</span>
          <span className="tnum ml-auto whitespace-nowrap text-label text-muted">{c.n} shipment{c.n === 1 ? '' : 's'}</span>
        </span>
        <span className="tnum block truncate text-label text-muted">{rt ? `likely ${rt}` : few ? 'too few for a range' : m.kind === 'count' ? 'a count, so no range' : `half ${dm.format(q1)} to ${dm.format(q3)}`}</span>
        {m.kind === 'rate' && <span className="mt-1.5 block">{few || c.value == null ? <span className="block h-3" /> : <RangeBar lo={c.lo!} hi={c.hi!} v={c.value} all={all} dom={[0, 1]} />}</span>}
        <span ref={ref} className="mt-1.5 block">
          {w > 0 && (
            <svg width={w} height={H + 7} className="block" aria-hidden="true">
              <line x1={X(allMid)} x2={X(allMid)} y1={0} y2={H + 5} stroke="var(--axis)" strokeDasharray="6 4" />
              {split ? (
                <>
                  <Dots d={path(false, false)} r={r} color="var(--s1)" dim />
                  <Dots d={path(true, false)} r={r} color="var(--s2)" dim />
                  <Dots d={path(false, true)} r={r} color="var(--s1)" />
                  <Dots d={path(true, true)} r={r} color="var(--s2)" />
                </>
              ) : (
                <>
                  <Dots d={plain(false)} r={r} color="var(--s1)" dim />
                  <Dots d={plain(true)} r={r} color="var(--s1)" />
                </>
              )}
              {vs.length > 1 && <line x1={X(q1)} x2={X(q3)} y1={H + 4.5} y2={H + 4.5} stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />}
              {vs.length > 1 && <circle cx={X(q2)} cy={H + 4.5} r="2" fill="var(--bg)" />}
            </svg>
          )}
        </span>
      </span>
    </button>
  );
}

export function Multiples({ groups, m, all, allMid, dom, ordered, sel, on, noun, onPick }: { groups: Group[]; m: Measure; all: number | null; allMid: number; dom: [number, number]; ordered?: boolean; sel?: string; on: Set<string> | null; noun: string; onPick: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const sorted = useMemo(() => rank(groups, m, ordered), [groups, m, ordered]);
  const FIRST = 9;
  // a picked group stays in view even when it is past the first few
  const list = open ? sorted : sorted.filter((g, i) => i < FIRST || g.key === sel);
  return (
    <div>
      <div className="grid grid-cols-2 gap-x-px border-t border-line md:grid-cols-3">
        {list.map((g) => (
          <Panel key={g.key} g={g} m={m} all={all} allMid={allMid} dom={dom} sel={sel === g.key} on={on} onPick={() => onPick(g.key)} />
        ))}
      </div>
      {sorted.length > FIRST && (
        <button type="button" className="mt-3 text-small font-medium text-ai hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? `Show the first ${FIRST}` : `Show all ${sorted.length} (${noun})`}
        </button>
      )}
    </div>
  );
}
