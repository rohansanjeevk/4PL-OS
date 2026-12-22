// Offers compared at a glance (#1078): a row per carrier, a column per measure, and a limit on each measure that a
// person drags. An offer that misses a limit is ruled out of view as the line passes it. It only helps a person look:
// the ranking, the shares and the award are untouched. The table under it on both screens holds the same figures.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { axisFor, judge, limitAt, MEASURES, valueOf, type Axis, type CompareKey, type CompareRow, type Limits, type MeasureDef } from '@/kernel/bidcompare';
import { Btn, cx } from './bits';

const ROW = 38;
const DOT = 11;
const PAD = 9; // room at both ends of a column, so a dot or the limit at the edge is not cut
const pos = (v: number, a: Axis) => (v - a.min) / (a.max - a.min || 1);
const css = (f: number) => `calc(${PAD}px + (100% - ${2 * PAD}px) * ${f})`;

/** The width of an element, so the chart follows its own column and not the window. */
export function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, w];
}

const limitText = (m: MeasureDef, v: number | undefined) => (v == null ? 'no limit' : `${m.keep === 'atMost' ? 'at most' : 'at least'} ${m.text(v)}`);

export function BidCompare({ rows, limits, setLimits, onOpen, priceOf, note, label }: { rows: CompareRow[]; limits: Limits; setLimits: (f: (l: Limits) => Limits) => void; onOpen: (id: string) => void; priceOf: string; note?: React.ReactNode; label: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const narrow = width > 0 && width < 680;
  const [one, setOne] = useState<CompareKey>('price');
  const [hot, setHot] = useState<string | null>(null);
  const shown = MEASURES.filter((m) => rows.some((r) => valueOf(r, m.key) != null));
  const axes = useMemo(() => Object.fromEntries(MEASURES.map((m) => [m.key, axisFor(rows, m.key)])) as Record<CompareKey, Axis | null>, [rows]);
  const verdicts = useMemo(() => new Map(rows.map((r) => [r.id, judge(r, limits)])), [rows, limits]);
  const inView = rows.filter((r) => !verdicts.get(r.id)!.out.length).length;
  const unsure = rows.filter((r) => verdicts.get(r.id)!.unsure);
  const unknown = rows.filter((r) => verdicts.get(r.id)!.unknown.length);
  const set = Object.values(limits).some((v) => v != null);
  const picked = shown.find((m) => m.key === one) ?? shown[0];
  const cols = narrow ? [picked] : shown;
  const h = rows.find((r) => r.id === hot);
  const names = narrow ? '112px' : 'minmax(130px, 190px)';
  const missing = MEASURES.filter((m) => !shown.includes(m));

  return (
    <div ref={box} className="my-3" role="group" aria-label={label} data-testid="bid-compare">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-body font-medium" role="status">
          {set ? `${inView} of ${rows.length} carriers are within your limits` : `${rows.length} carriers. Drag a line to rule out what you would not accept`}
        </p>
        {set && (
          <Btn kind="line" onClick={() => setLimits(() => ({}))}>
            Clear the limits
          </Btn>
        )}
      </div>
      {narrow && (
        <div className="mt-2 grid auto-cols-fr grid-flow-col gap-0.5 rounded-control bg-sel p-0.5" role="group" aria-label="Measure">
          {shown.map((m) => (
            <button key={m.key} aria-pressed={m === picked} onClick={() => setOne(m.key)} className={cx('min-h-9 rounded-[5px] px-1 text-small leading-tight', m === picked ? 'bg-raise font-medium shadow-rest' : 'text-muted')}>
              {m.label.replace(/ \(estimate\)|, days/, '')}
              {limits[m.key] != null && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-ink align-middle" aria-label="limit set" />}
            </button>
          ))}
        </div>
      )}
      {width > 0 && (
        <div className="mt-2 grid" style={{ gridTemplateColumns: `${names} repeat(${cols.length}, minmax(0, 1fr))`, columnGap: narrow ? 8 : 20 }} onPointerLeave={() => setHot(null)}>
          <div style={{ paddingTop: 58 }}>
            {rows.map((r) => {
              const v = verdicts.get(r.id)!;
              return (
                <button key={r.id} style={{ height: ROW }} data-testid="compare-carrier" data-out={v.out.length > 0} onClick={() => onOpen(r.id)} onPointerEnter={() => setHot(r.id)} onFocus={() => setHot(r.id)} onBlur={() => setHot(null)} className={cx('flex w-full flex-col justify-center border-t border-line2 text-left', hot === r.id && 'bg-hover')}>
                  <span className={cx('w-full truncate text-body', v.out.length ? 'text-faint' : 'font-medium')} title={r.name}>
                    {r.name}
                  </span>
                  {(v.out.length > 0 || v.unknown.length > 0) && (
                    <span className="w-full truncate text-label text-muted">{v.out.length ? `Out on ${v.out.map((k) => MEASURES.find((m) => m.key === k)!.word).join(', ')}` : `Ask: ${v.unknown.map((k) => MEASURES.find((m) => m.key === k)!.missing).join(', ')}`}</span>
                  )}
                </button>
              );
            })}
          </div>
          {cols.map((m) => (
            <Column key={m.key} m={m} axis={axes[m.key]!} rows={rows} verdicts={verdicts} limit={limits[m.key]} setLimit={(v) => setLimits((l) => ({ ...l, [m.key]: v }))} hot={hot} setHot={setHot} onOpen={onOpen} />
          ))}
        </div>
      )}
      <p className="mt-1 min-h-5 text-small text-muted" data-testid="compare-readout">
        {h ? (
          <>
            <span className="font-medium text-ink">{h.name}</span>: {MEASURES.map((m) => (m.key === 'onTime' && h.onTime ? `on time on ${h.onTime.onTime} of ${h.onTime.legs} ${h.onTime.of}, ${m.text(h.onTime.rate)} (range ${m.text(h.onTime.lo)} to ${m.text(h.onTime.hi)})` : valueOf(h, m.key) == null ? `${m.word} ${m.missing}` : `${m.key === 'co2' ? 'about ' : ''}${m.text(valueOf(h, m.key)!)}${m.key === 'transit' ? ' in transit' : m.key === 'co2' ? ' CO2e' : ` ${priceOf}`}`)).join(' · ')}
          </>
        ) : unsure.length ? (
          `The on-time range of ${list(unsure.map((r) => r.name))} crosses your limit, so ${unsure.length === 1 ? 'its' : 'their'} record does not settle it.`
        ) : unknown.length ? (
          `${list(unknown.map((r) => r.name))} gave no figure for a measure you limited, so ${unknown.length === 1 ? 'it stays' : 'they stay'} in view.`
        ) : (
          <>
            Price {priceOf}.{rows.some((r) => r.onTime) ? ' The band on an on-time record is its 95% range: a wide band means few legs or a mixed record.' : ''}{missing.length ? ` No carrier here has ${missing.map((m) => (m.key === 'onTime' ? 'an on-time record' : m.key === 'co2' ? 'an emissions figure' : `a ${m.word} figure`)).join(' or ')}.` : ''}
          </>
        )}
      </p>
      <p className="text-small text-muted">Limits only change this view. The ranking stays as it is, and a person chooses the carrier. {note}</p>
    </div>
  );
}
const list = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function Column({ m, axis, rows, verdicts, limit, setLimit, hot, setHot, onOpen }: { m: MeasureDef; axis: Axis; rows: CompareRow[]; verdicts: Map<string, ReturnType<typeof judge>>; limit: number | undefined; setLimit: (v: number | undefined) => void; hot: string | null; setHot: (id: string | null) => void; onOpen: (id: string) => void }) {
  const plot = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const id = useId();
  const open = m.keep === 'atMost' ? axis.max : axis.min; // the end that lets everyone in
  const at = limit == null ? open : Math.min(axis.max, Math.max(axis.min, limit));
  const f = pos(at, axis);
  const known = rows.filter((r) => valueOf(r, m.key) != null);
  const mid = (r: CompareRow) => pos(valueOf(r, m.key)!, axis);
  // where a figure is written: clear of the dot, and of the range when there is one
  const beside = (r: CompareRow): React.CSSProperties => {
    const [a, b] = m.key === 'onTime' && r.onTime ? [pos(r.onTime.lo, axis), pos(r.onTime.hi, axis)] : [mid(r), mid(r)];
    const gap = a === b ? 9 : 3;
    return 1 - b < 0.28 && a > 1 - b ? { right: `calc(100% - ${css(a)} + ${gap}px)` } : { left: `calc(${css(Math.min(b, 0.86))} + ${gap}px)` };
  };
  // the best offer still in view: the one figure worth reading without pointing
  const alive = known.filter((r) => !verdicts.get(r.id)!.out.length);
  const best = alive.length ? alive.reduce((a, b) => ((m.keep === 'atMost' ? valueOf(b, m.key)! < valueOf(a, m.key)! : valueOf(b, m.key)! > valueOf(a, m.key)!) ? b : a)).id : null;
  const from = (x: number) => {
    const r = plot.current!.getBoundingClientRect();
    return axis.min + ((x - r.left - PAD) / Math.max(1, r.width - 2 * PAD)) * (axis.max - axis.min);
  };
  const key = (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[e.key];
    const v = e.key === 'Home' ? axis.min : e.key === 'End' ? axis.max : d == null ? null : at + d * axis.step;
    if (v == null) return;
    e.preventDefault();
    setLimit(limitAt(v, axis, m.keep));
  };
  return (
    <div className="min-w-0">
      <div className="h-[38px] pl-[9px]">
        <div id={id} className="truncate text-small text-muted">
          {m.label}
        </div>
        <div className={cx('tnum truncate text-body', limit == null ? 'text-faint' : 'font-semibold')}>{limit == null ? 'No limit' : limitText(m, limit).replace(/^a/, 'A')}</div>
      </div>
      <div ref={plot} className="relative" style={{ paddingTop: 20 }}>
        {/* the side the limit rules out */}
        <div aria-hidden="true" className="absolute bottom-0 bg-sel" style={{ top: 20, opacity: limit == null ? 0 : 0.7, ...(m.keep === 'atMost' ? { left: css(f), right: 0 } : { left: 0, right: `calc(100% - ${css(f)})` }) }} />
        {axis.ticks.map((t) => (
          <div key={t} aria-hidden="true" className="absolute bottom-0 w-px" style={{ top: 20, left: css(pos(t, axis)), background: 'var(--grid)' }} />
        ))}
        {rows.map((r) => {
          const v = valueOf(r, m.key);
          const out = verdicts.get(r.id)!.out;
          const x = v == null ? 0 : pos(v, axis);
          const label = v != null && (r.id === best || r.id === hot);
          return (
            <div key={r.id} className={cx('relative border-t border-line2', hot === r.id && 'bg-hover/60')} style={{ height: ROW }} onPointerEnter={() => setHot(r.id)} onClick={() => onOpen(r.id)}>
              {v == null ? (
                <span className="absolute left-[9px] top-1/2 -translate-y-1/2 text-small text-faint">{m.missing}</span>
              ) : (
                <>
                  {m.key === 'onTime' && r.onTime && <span className="absolute top-1/2 h-[6px] -translate-y-1/2 rounded-full transition-opacity" style={{ left: css(pos(r.onTime.lo, axis)), right: `calc(100% - ${css(pos(r.onTime.hi, axis))})`, background: out.length ? 'var(--axis)' : 'var(--s1)', opacity: out.length ? 0.45 : 0.32 }} />}
                  <span className="absolute top-1/2 rounded-full transition-colors" style={{ left: css(x), width: DOT, height: DOT, transform: 'translate(-50%, -50%)', background: out.length ? 'var(--raise)' : 'var(--s1)', border: out.length ? '1.5px solid var(--axis)' : '1.5px solid var(--bg)' }} />
                  {label && (
                    <span className={cx('tnum pointer-events-none absolute top-1/2 z-30 -translate-y-1/2 whitespace-nowrap rounded-label bg-bg px-1 text-label', out.length ? 'text-muted' : 'font-medium')} style={beside(r)}>
                      {m.text(v)}
                    </span>
                  )}
                </>
              )}
            </div>
          );
        })}
        <div
          role="slider"
          tabIndex={0}
          aria-labelledby={id}
          aria-valuemin={axis.min}
          aria-valuemax={axis.max}
          aria-valuenow={at}
          aria-valuetext={limitText(m, limit)}
          data-testid={`limit-${m.key}`}
          onKeyDown={key}
          onPointerDown={(e) => {
            if (e.button) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag(true);
          }}
          onPointerMove={(e) => drag && setLimit(limitAt(from(e.clientX), axis, m.keep))}
          onPointerUp={() => setDrag(false)}
          onPointerCancel={() => setDrag(false)}
          className="group absolute bottom-0 top-0 z-20 w-6 -translate-x-1/2 cursor-ew-resize touch-none focus:outline-none"
          style={{ left: css(f) }}
        >
          <span aria-hidden="true" className="absolute bottom-0 left-1/2 top-[10px] -translate-x-1/2" style={{ width: limit == null ? 1 : 2, background: limit == null ? 'var(--axis)' : 'var(--ink)' }} />
          <span aria-hidden="true" className={cx('absolute left-1/2 top-0 grid h-[18px] w-[18px] -translate-x-1/2 place-items-center rounded-full border bg-raise shadow-rest group-hover:border-ink group-focus-visible:ring-2 group-focus-visible:ring-ai', limit == null ? 'border-[color:var(--axis)]' : 'border-ink')}>
            <svg width="8" height="8" viewBox="0 0 8 8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
              <path d="M2.5 1.5v5M5.5 1.5v5" />
            </svg>
          </span>
        </div>
      </div>
      <div className="tnum relative h-5 border-t border-line text-label text-muted" aria-hidden="true">
        {axis.ticks.map((t, i) => {
          const x = pos(t, axis);
          return (
            <span key={t} className={cx('absolute top-1 whitespace-nowrap', x < 0.12 ? '' : x > 0.88 ? '-translate-x-full' : '-translate-x-1/2', axis.ticks.length > 3 && i % 2 === 1 && 'hidden')} style={{ left: css(x) }}>
              {(m.tick ?? m.text)(t)}
            </span>
          );
        })}
      </div>
    </div>
  );
}
