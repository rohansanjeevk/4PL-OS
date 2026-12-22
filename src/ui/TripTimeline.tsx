// A trip plan's trucks on one clock (#1078): a row per truck with its driving, rests, stops and waits for a city's
// no-entry hours, from the plan's own times (an estimate). Nothing here can be dragged: the planner sets the times. A
// stop opens its trip's map below. Each trip's table holds the same times.
import { useMemo, useState } from 'react';
import { LOC } from '@/kernel/ref';
import { durationText } from '@/kernel/roadtime';
import type { TripPlan } from '@/kernel/trips';
import { hourTicks, tripLine, type LineSpan } from '@/kernel/triptimeline';
import { useWidth } from './BidCompare';
import { cx, SectionHead } from './bits';
import { abs } from './format';

const FILL: Record<LineSpan['kind'], string> = {
  drive: 'var(--s1)',
  stop: 'var(--axis)',
  rest: 'var(--axis)',
  wait: 'var(--s2)',
  serve: 'var(--ink)',
};
const HATCH = 'repeating-linear-gradient(135deg, var(--s2) 0 1.5px, transparent 1.5px 5px)';
const BADGE = 22;
const name = (id: string) => LOC[id]?.name ?? id;
const mins = (s: { from: number; to: number }) => durationText((s.to - s.from) / 6e4);
const dayText = (t: number) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(t);
const hourText = (t: number) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(t);

export function TripTimeline({ plan, onOpen }: { plan: TripPlan; onOpen: (trip: number) => void }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const narrow = width < 640;
  const side = narrow ? 0 : 150;
  const w = Math.max(0, width - side);
  const lines = useMemo(() => plan.trips.map((t) => tripLine(t, plan.settings, (id) => LOC[id])), [plan]);
  const from = Math.min(...lines.map((l) => l.start));
  const to = Math.max(...lines.map((l) => l.end));
  const inner = Math.max(1, w - BADGE); // half a badge free at each end
  const x = (t: number) => BADGE / 2 + ((t - from) / (to - from || 1)) * inner;
  const ticks = hourTicks(from, to, Math.max(2, Math.floor(w / 64)));
  const [say, setSay] = useState<React.ReactNode>(null);
  const [focus, setFocus] = useState<[number, number]>([0, 0]);
  const has = (k: LineSpan['kind']) => lines.some((l) => l.spans.some((s) => s.kind === k));
  const closed = lines.some((l) => l.closed.length);
  const waitMin = plan.trips.reduce((a, t) => a + (t.parts?.waitMin ?? 0), 0);

  const stopText = (i: number, j: number) => {
    const s = plan.trips[i].stops[j];
    const wait = s.parts && s.parts.waitMin > 0 ? ` after waiting ${durationText(s.parts.waitMin)} for ${s.parts.waitFor?.city ?? 'the city'} no-entry hours` : '';
    return `Trip ${i + 1}, stop ${j + 1}, ${name(s.destination)}: arrives ${abs(s.arriveAt)}${wait}, needed by ${abs(s.dueAt)}${s.late ? ', late' : ''}`;
  };
  const spanText = (i: number, s: LineSpan) => {
    const there = name(plan.trips[i].stops[s.stop].destination);
    const what = { drive: `driving to ${there}`, stop: `rest stop on the way to ${there}`, rest: `night rest on the way to ${there}`, wait: `waiting to enter ${there}`, serve: `at ${there}` }[s.kind];
    return `Trip ${i + 1}, ${what}: ${abs(s.from)} to ${abs(s.to)}, ${mins(s)}`;
  };
  const move = (e: React.KeyboardEvent, i: number, j: number) => {
    const [di, dj] = ({ ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] } as Record<string, [number, number]>)[e.key] ?? [0, 0];
    if (!di && !dj) return;
    e.preventDefault();
    const ni = Math.min(plan.trips.length - 1, Math.max(0, i + di));
    const nj = Math.min(plan.trips[ni].stops.length - 1, Math.max(0, j + dj));
    setFocus([ni, nj]);
    e.currentTarget.closest('[data-testid="trip-timeline"]')?.querySelector<HTMLElement>(`[data-stop="${ni}-${nj}"]`)?.focus();
  };

  return (
    <section className="mt-4 border-y border-line pb-3" aria-label="Trucks through the day" data-testid="trip-timeline">
      <SectionHead className="!px-0" title="Trucks on one clock" note={waitMin > 0 ? `${durationText(waitMin)} spent waiting for no-entry hours` : undefined} />
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-small text-muted" aria-label="Key">
        <Key style={{ background: FILL.drive }}>Driving</Key>
        {(has('stop') || has('rest')) && <Key style={{ background: FILL.stop }}>Resting</Key>}
        {has('wait') && <Key style={{ background: FILL.wait }}>Waiting to enter</Key>}
        <Key style={{ background: FILL.serve }}>At a stop</Key>
        {closed && <Key style={{ background: HATCH, height: 6 }}>City ahead closed to this truck</Key>}
      </ul>
      <div ref={box} onPointerLeave={() => setSay(null)}>
        {width > 0 && (
          <>
            {plan.trips.map((t, i) => {
              const l = lines[i];
              // badges sit at the arrival, pushed apart only where two would overlap; the bar below keeps the true time
              const bx: number[] = [];
              t.stops.forEach((s, j) => bx.push(Math.max(x(s.arriveAt), j ? bx[j - 1] + BADGE + 2 : 0)));
              for (let j = bx.length - 1, lim = w - BADGE / 2; j >= 0; j--, lim = bx[j + 1] - BADGE - 2) bx[j] = Math.min(bx[j], lim);
              // a place's name goes after its number where it fits, before it where it does not, else only on pointing
              let taken = 0;
              const labels = t.stops.map((s, j) => {
                const text = `${name(s.destination).replace(/ \(practice\)$/, '')}${s.late ? ', late' : ''}`;
                const wide = text.length * 6.4 + 8;
                const right = bx[j] + BADGE / 2 + 4;
                const left = bx[j] - BADGE / 2 - 4;
                const at = right + wide < (j + 1 < bx.length ? bx[j + 1] - BADGE / 2 : w) ? right : left - wide > taken ? left - wide : null;
                taken = at === right ? right + wide : bx[j] + BADGE / 2;
                return { text, at, wide };
              });
              return (
                <div key={i} className={cx('border-t border-line2 py-2', !narrow && 'grid')} style={narrow ? undefined : { gridTemplateColumns: `${side}px minmax(0, 1fr)` }}>
                  <button onClick={() => onOpen(i)} className="min-w-0 pr-3 text-left hover:text-ai" title="Open this trip and its map">
                    <span className="font-medium">Trip {i + 1}</span>
                    <span className={cx('text-small text-muted', narrow ? 'ml-2' : 'block truncate')}>
                      {t.truck.type}
                    </span>
                  </button>
                  <div className="relative h-[52px]">
                    {ticks.map((k) => (
                      <span key={k.at} aria-hidden="true" className="absolute -bottom-2 -top-2 w-px" style={{ left: x(k.at), background: k.midnight ? 'var(--axis)' : 'var(--grid)' }} />
                    ))}
                    {t.stops.map((s, j) => {
                      const { text, at, wide } = labels[j];
                      return (
                        <span key={j}>
                          <button
                            data-stop={`${i}-${j}`}
                            data-testid="timeline-stop"
                            tabIndex={focus[0] === i && focus[1] === j ? 0 : -1}
                            aria-label={`${stopText(i, j)}. Open the trip's map`}
                            onClick={() => onOpen(i)}
                            onKeyDown={(e) => move(e, i, j)}
                            onFocus={() => (setFocus([i, j]), setSay(stopText(i, j)))}
                            onBlur={() => setSay(null)}
                            onPointerEnter={() => setSay(stopText(i, j))}
                            className={cx('tnum absolute top-0 grid place-items-center rounded-full border text-label font-semibold hover:bg-ink hover:text-bg', s.late ? 'border-red bg-redbg text-red' : 'border-line bg-raise')}
                            style={{ left: bx[j] - BADGE / 2, width: BADGE, height: BADGE }}
                          >
                            {j + 1}
                          </button>
                          {at != null && (
                            <span aria-hidden="true" className={cx('pointer-events-none absolute top-[3px] whitespace-nowrap text-label', at < bx[j] && 'text-right', s.late ? 'text-red' : 'text-muted')} style={{ left: at, width: wide }}>
                              {text}
                            </span>
                          )}
                        </span>
                      );
                    })}
                    {l.spans.map((s, n) => (
                      <span key={n} data-kind={s.kind} onPointerEnter={() => setSay(spanText(i, s))} className="absolute top-[26px] h-[14px]" style={{ left: x(s.from), width: Math.max(s.kind === 'serve' ? 3 : 1, x(s.to) - x(s.from) - 1), background: FILL[s.kind], borderRadius: 2 }} />
                    ))}
                    {l.closed.map((c, n) => (
                      <span key={n} data-kind="closed" onPointerEnter={() => setSay(`${c.city} closed to this truck: ${abs(c.from)} to ${abs(c.to)}, while trip ${i + 1} is on its way or there`)} className="absolute top-[43px] h-[7px]" style={{ left: x(c.from), width: Math.max(2, x(c.to) - x(c.from)), background: HATCH }} />
                    ))}
                  </div>
                </div>
              );
            })}
            <div className="tnum relative h-9 border-t border-line text-label text-muted" style={{ marginLeft: side }} aria-hidden="true">
              {ticks.map((k, i) => (
                <span key={k.at} className={cx('absolute top-1 whitespace-nowrap', x(k.at) < 20 ? '' : x(k.at) > w - 34 ? '-translate-x-full text-right' : '-translate-x-1/2 text-center')} style={{ left: x(k.at) }}>
                  {hourText(k.at)}
                  {(k.midnight || i === 0) && <span className="block font-medium text-ink">{dayText(k.at)}</span>}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
      <p className="min-h-5 text-small text-muted" data-testid="timeline-readout">
        {say ?? 'Planned times, an estimate. Point at a bar for its hours, or choose a stop to open the trip on its map. The same times are in each trip’s table below.'}
      </p>
    </section>
  );
}
const Key = ({ style, children }: { style: React.CSSProperties; children: React.ReactNode }) => (
  <li className="flex items-center gap-1.5">
    <span aria-hidden="true" className="inline-block h-2.5 w-4 rounded-[2px]" style={style} />
    {children}
  </li>
);
