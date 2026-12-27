// The arrivals river (#1074), the first thing on the Tower: open shipments flowing to their due dates over the next two
// weeks, a stream for each mode, with the late and at-risk ones dropping out of it. Choose a stretch of days, on the
// picture or on the row of days under it, and the list of deliveries due shows those. The figures come from
// kernel/arrivalsriver.ts and the geometry from viz/riverLayout.ts. Loaded after the Tower's own file.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { CLIENT, LOC } from '@/kernel/ref';
import { COVERAGE } from '@/kernel/conformal';
import { COURSE_LABEL, PAST, RIVER_DAYS, chosen, inStretch, riskReasons, riverData, stretch, tally, type Course, type RiverData, type RiverItem, type Stretch } from '@/kernel/arrivalsriver';
import { useUi } from './Shell';
import { cx, ModeIcon, SectionHead } from './bits';
import { abs, day, rel, signedH } from './format';
import { useArrivalLater } from './useArrival';
import { reducedMotion } from './viz/particles';
import { dayAt, layoutRiver, nearest, xOf, type Mark } from './viz/riverLayout';

export interface RiverChoice {
  days: Stretch | null;
  course: Course | null;
}
export interface RiverProps {
  choice: RiverChoice;
  onChoice: (c: RiverChoice) => void;
  /** what a look adds at the end of the heading's line (#1506): nothing in Current */
  tools?: React.ReactNode;
}

/** One model for the picture and the list, so they cannot disagree. */
export function useRiver(): { data: RiverData; skipped: boolean } {
  const k = useKernel();
  const { cal, skipped } = useArrivalLater();
  const slot = Math.floor(k.now / 300_000);
  const data = useMemo(
    () => riverData(k.list, k.now, riskReasons(k.exceptions, k.radar?.incidents ?? []), cal),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [k.list, k.exceptions, k.radar, cal, slot],
  );
  return { data, skipped };
}

export const same = (s: Stretch | null, d: number) => !!s && s.a === d && s.b === d;
export const COURSES: Course[] = ['ok', 'risk', 'late'];
const wd = (t: number, s: 'short' | 'narrow' | 'long') => new Intl.DateTimeFormat('en-GB', { weekday: s }).format(t);
export const span = (d: RiverData, s: Stretch | null) => {
  if (!s) return 'Past due and the next two weeks';
  const name = (i: number) => (i === PAST ? 'Past due' : i === 0 ? 'Today' : `${wd(d.days[i], 'short')} ${day(d.days[i])}`);
  return s.a === s.b ? name(s.a) : `${name(s.a)} to ${name(s.b).replace(/^Today$/, 'today')}`;
};
export const counts = (items: RiverItem[]) => {
  const t = tally(items);
  return `${t.total} due${t.late ? `, ${t.late} late` : ''}${t.risk ? `, ${t.risk} at risk` : ''}`;
};

/** The sign for a course: the same shape as on the picture, so the colour never stands alone. */
export function Sign({ c }: { c: Course }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
      {c === 'risk' ? <circle cx="5" cy="5" r="3.3" fill="none" stroke="var(--amber)" strokeWidth="1.6" /> : <circle cx="5" cy="5" r={c === 'late' ? 4 : 2.6} fill={c === 'late' ? 'var(--amber)' : 'var(--s1)'} />}
    </svg>
  );
}

/** Late, at risk and on time: how many, and a press shows only those. */
export function CourseChips({ data, choice, onChoice }: RiverProps & { data: RiverData }) {
  const { course } = choice;
  const all = useMemo(() => tally(chosen(data.items, null, null)), [data.items]);
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Show by status">
      {COURSES.map((c) => (
        <button
          key={c}
          aria-pressed={course === c}
          onClick={() => onChoice({ ...choice, course: course === c ? null : c })}
          title={c === 'late' ? 'Expected past its due date by more than its service level allows' : c === 'risk' ? 'Not late, with an open exception or a radar warning' : 'Expected within its service level, nothing open'}
          className={cx('flex h-7 items-center gap-1.5 rounded-control border px-2 text-small', course === c ? 'border-line bg-sel font-medium text-ink' : 'border-transparent text-muted hover:bg-hover')}
        >
          <Sign c={c} />
          {COURSE_LABEL[c]} <span className="tnum font-semibold text-ink">{all[c]}</span>
        </button>
      ))}
    </div>
  );
}

/** The days under the picture: the same choice by keyboard, and the count for each day in words and figures. */
export function DayRow({ data, choice, onChoice, x0, narrow, overDay }: RiverProps & { data: RiverData; x0: number; narrow: boolean; overDay: number | null }) {
  const { days: sel, course } = choice;
  const filtered = !!sel || !!course;
  const setDays = (days: Stretch | null) => onChoice({ ...choice, days });
  const byDay = useMemo(() => {
    const m = new Map<number, RiverItem[]>();
    for (const i of chosen(data.items, null, null)) (m.get(i.day) ?? m.set(i.day, []).get(i.day)!).push(i);
    return m;
  }, [data.items]);
  // on a phone a column is too narrow for three figures: the row then keeps the dates, and a press says the count
  const tight = narrow && [...byDay].some(([d, its]) => d !== PAST && its.length > 99);
  // the row of days: arrows move, Shift with an arrow stretches the choice, Enter or Space chooses
  const dayRow = useRef<HTMLDivElement>(null);
  const [focusDay, setFocusDay] = useState(0);
  const anchor = useRef(0);
  const key = (e: React.KeyboardEvent, i: number) => {
    if (e.key === 'Escape' && filtered) {
      e.stopPropagation();
      return onChoice({ days: null, course: null });
    }
    const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? PAST : e.key === 'End' ? RIVER_DAYS - 1 : null;
    if (to == null) return;
    e.preventDefault();
    const t = Math.max(PAST, Math.min(RIVER_DAYS - 1, to));
    if (e.shiftKey) {
      if (!sel || (i !== sel.a && i !== sel.b)) anchor.current = i;
      setDays(stretch(anchor.current, t));
    } else anchor.current = t;
    setFocusDay(t);
    dayRow.current?.querySelector<HTMLElement>(`[data-day="${t}"]`)?.focus();
  };
  return (
    <div ref={dayRow} role="group" aria-label="Days due. Shift with an arrow key stretches the choice" className="grid border-t border-line" style={{ gridTemplateColumns: `${x0}px repeat(${RIVER_DAYS}, minmax(0, 1fr))` }}>
      {Array.from({ length: RIVER_DAYS + 1 }, (_, n) => n + PAST).map((i) => {
        const its = byDay.get(i) ?? [];
        const t = tally(its);
        const picked = !!sel && inStretch(i, sel);
        const name = i === PAST ? 'Past due' : i === 0 ? 'Today' : `${wd(data.days[i], 'long')} ${day(data.days[i])}`;
        return (
          <button
            key={i}
            data-day={i}
            tabIndex={i === focusDay ? 0 : -1}
            aria-pressed={picked}
            aria-label={`${name}: ${its.length ? counts(its) : 'none due'}`}
            onFocus={() => setFocusDay(i)}
            onKeyDown={(e) => key(e, i)}
            onClick={(e) => {
              if (e.shiftKey && sel) return setDays(stretch(anchor.current, i));
              anchor.current = i;
              setDays(same(sel, i) ? null : stretch(i, i));
            }}
            className={cx('flex min-h-[46px] flex-col pt-1.5 leading-tight', i === PAST ? 'items-start' : 'items-center', picked ? 'bg-sel text-ink' : overDay === i ? 'bg-hover text-ink' : 'text-muted hover:bg-hover')}
          >
            <span className={cx('whitespace-nowrap text-label', i === 0 && 'font-semibold text-ink')}>
              {i === PAST ? 'Past due' : narrow ? new Date(data.days[i]).getDate() : i === 0 ? 'Today' : `${wd(data.days[i], 'short')} ${new Date(data.days[i]).getDate()}`}
            </span>
            {(!tight || i === PAST) && <span className={cx('tnum', narrow && i !== PAST ? 'text-label' : 'text-body', t.total ? 'font-semibold text-ink' : 'text-faint')}>{t.total}</span>}
            {/* on a phone the row is named once, at its start */}
            {(!tight || i === PAST) && (t.late > 0 || (narrow && i === PAST)) && <span className="tnum whitespace-nowrap text-label text-amber">{!narrow ? `${t.late} late` : i === PAST ? `${t.late || ''} late`.trim() : t.late}</span>}
          </button>
        );
      })}
    </div>
  );
}

let drawnOnce = false;

export function ArrivalsRiver({ choice, onChoice, tools }: RiverProps) {
  const k = useKernel();
  const ui = useUi();
  const { data, skipped } = useRiver();
  const box = useRef<HTMLDivElement>(null);
  const reveal = useRef<SVGRectElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<Mark | null>(null);
  const [overDay, setOverDay] = useState<number | null>(null);
  const drag = useRef<{ x: number; day: number; moved: boolean; before: Stretch | null } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const narrow = w < 640;
  const x0 = narrow ? 58 : 124;
  const o = useMemo(() => ({ days: data.days, x0, x1: Math.max(x0 + 14, w), stream: narrow ? 170 : 210, maxRows: narrow ? 10 : 8, label: narrow ? undefined : 134 }), [data.days, x0, w, narrow]);
  const river = useMemo(() => layoutRiver(data.items, o), [data.items, o]);
  const shown = useMemo(() => chosen(data.items, null, null), [data.items]);
  const later = data.items.length - shown.length;
  const laterLate = tally(data.items).late - tally(shown).late;
  const { days: sel, course } = choice;
  const on = (i: RiverItem) => inStretch(i.day, sel) && (!course || i.course === course);
  const filtered = !!sel || !!course;
  const H = river.height + 4;
  const colW = (o.x1 - x0) / RIVER_DAYS;

  // the stream runs in from the left once, when the Tower is first opened
  const ready = w > 0 && river.bands.length > 0;
  useEffect(() => {
    if (!ready || drawnOnce) return;
    drawnOnce = true;
    if (reducedMotion()) return;
    reveal.current?.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 900, easing: 'cubic-bezier(.22,.7,.2,1)' });
  }, [ready]);

  const at = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const setDays = (days: Stretch | null) => onChoice({ ...choice, days });
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const { x } = at(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x, day: dayAt(x, o), moved: false, before: sel };
  };
  const move = (e: React.PointerEvent) => {
    const { x, y } = at(e);
    const d = drag.current;
    if (d) {
      if (!d.moved && Math.abs(x - d.x) < 6) return;
      d.moved = true;
      setHover(null);
      const s = stretch(d.day, dayAt(x, o));
      if (!sel || s.a !== sel.a || s.b !== sel.b) setDays(s);
      return;
    }
    if (e.pointerType === 'touch') return;
    const m = nearest(river.bands, x, y, 13, on);
    setHover(m);
    setOverDay(dayAt(x, o));
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const { x, y } = at(e);
    const m = nearest(river.bands, x, y, 13, on);
    if (m) ui.select(m.item.id);
    else setDays(same(sel, d.day) ? null : stretch(d.day, d.day));
  };
  const cancel = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) setDays(d.before);
  };

  const nowX = xOf(k.now, o);
  const dim = (i: RiverItem) => (on(i) ? 1 : 0.13);
  const fade = { transition: 'opacity .18s' };
  const hidden = river.bands.reduce((a, b) => a + b.hidden, 0);
  const summary = `Arrivals over the next two weeks, by mode: ${river.bands.map((b) => `${b.mode} ${b.open} open`).join(', ')}. ${counts(shown)}. The same shipments are listed under Deliveries due.`;

  return (
    <section aria-label="Arrivals river" data-testid="arrivals-river" className="border-b border-line bg-bg pb-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 pb-1 pt-4">
        <div>
          <h2 className="text-section font-semibold">Arrivals, next two weeks</h2>
          <div className="text-small text-muted">
            {k.workspace === 'sandbox' && 'Simulated: sandbox data · '}
            {later ? `${later} more due after ${day(data.days[RIVER_DAYS] - 1)}${laterLate ? `, ${laterLate} of them late` : ''}` : `Nothing due after ${day(data.days[RIVER_DAYS] - 1)}`}
          </div>
        </div>
        {tools ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <CourseChips data={data} choice={choice} onChoice={onChoice} />
            {tools}
          </div>
        ) : (
          <CourseChips data={data} choice={choice} onChoice={onChoice} />
        )}
      </div>

      <div className="px-5">
        <div ref={box} className="relative">
          {w > 0 && (
            <svg
              role="img"
              aria-label={summary}
              width={w}
              height={H}
              className="block select-none"
              style={{ touchAction: 'pan-y', cursor: hover ? 'pointer' : 'crosshair' }}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={cancel}
              onPointerLeave={() => (setHover(null), setOverDay(null))}
            >
              <defs>
                <clipPath id="river-in">
                  <rect ref={reveal} x={0} y={-10} width={w + 10} height={H + 20} />
                </clipPath>
                <linearGradient id="river-water" x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0" stopColor="var(--s1)" stopOpacity="0" />
                  <stop offset=".05" stopColor="var(--s1)" stopOpacity={river.strands ? 0.1 : 0.4} />
                  <stop offset="1" stopColor="var(--s1)" stopOpacity={river.strands ? 0.1 : 0.4} />
                </linearGradient>
              </defs>
              {/* the days chosen, and the one under the pointer */}
              {sel && <rect x={sel.a === PAST ? 0 : x0 + sel.a * colW} width={(sel.b - Math.max(0, sel.a) + 1) * colW + (sel.a === PAST ? x0 : 0)} y={0} height={H} fill="var(--sel)" opacity=".75" />}
              {!sel && overDay != null && overDay >= 0 && !hover && <rect x={x0 + overDay * colW} width={colW} y={0} height={H} fill="var(--hover)" />}
              {data.days.map((_, i) => (
                <line key={i} x1={x0 + i * colW} x2={x0 + i * colW} y1={0} y2={H} stroke="var(--grid)" strokeWidth="1" opacity=".7" />
              ))}
              <g clipPath="url(#river-in)">
                {river.bands.map((b) => (
                  <g key={b.mode}>
                    <path d={b.area} fill="url(#river-water)" style={fade} opacity={filtered ? 0.6 : 1} />
                    <g fill="none" stroke="var(--s1)" strokeWidth={Math.min(1.4, Math.max(0.6, river.pitch * 0.42))}>
                      {b.later.map((d, i) => (
                        <path key={i} d={d} opacity={filtered ? 0.1 : 0.32} style={fade} />
                      ))}
                      {b.marks.map((m) => m.item.course === 'ok' && m.path && <path key={m.item.id} d={m.path} opacity={0.62 * dim(m.item)} style={fade} />)}
                    </g>
                    {b.marks.map(
                      (m) =>
                        m.bar && <rect key={m.item.id} x={m.bar[0]} width={Math.max(2, m.bar[1] - m.bar[0])} y={m.y - 3} height={6} rx={3} fill="var(--amber)" opacity={0.2 * dim(m.item)} style={fade} />,
                    )}
                    <g fill="none" stroke="var(--amber)" strokeLinecap="round">
                      {b.marks.map((m) => m.item.course !== 'ok' && <path key={m.item.id} d={m.path} strokeWidth={m.item.course === 'late' ? 1.6 : 1.1} opacity={(m.item.course === 'late' ? 0.95 : 0.6) * dim(m.item)} style={fade} />)}
                    </g>
                    {b.marks.map((m) =>
                      m.item.course === 'ok' ? (
                        <circle key={m.item.id} cx={m.x} cy={m.y} r={2.4} fill="var(--s1)" opacity={dim(m.item)} style={fade} />
                      ) : m.beyond ? (
                        <path key={m.item.id} d={`M${m.x - 5} ${m.y - 4}l5 4l-5 4`} fill="none" stroke="var(--amber)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" opacity={dim(m.item)} style={fade} />
                      ) : (
                        <circle key={m.item.id} cx={m.x} cy={m.y} r={m.item.course === 'late' ? 3.8 : 3} fill={m.item.course === 'late' ? 'var(--amber)' : 'var(--bg)'} stroke={m.item.course === 'late' ? 'var(--bg)' : 'var(--amber)'} strokeWidth={m.item.course === 'late' ? 1.2 : 1.6} opacity={dim(m.item)} style={fade} />
                      ),
                    )}
                    {b.marks.map(
                      (m) =>
                        m.labelX != null && (
                          <text key={m.item.id} x={m.labelX} y={m.y + 3.5} fontSize="11" fill="var(--muted)" stroke="var(--bg)" strokeWidth="3" paintOrder="stroke" strokeLinejoin="round" opacity={dim(m.item)} style={fade} className="tnum">
                            {m.item.ref} <tspan fill="var(--amber)" fontWeight="600">{signedH(m.item.driftH)}</tspan>
                          </text>
                        ),
                    )}
                  </g>
                ))}
                {hover && (
                  <g pointerEvents="none">
                    <path d={hover.path} fill="none" stroke={hover.item.course === 'ok' ? 'var(--s1)' : 'var(--amber)'} strokeWidth="2.6" strokeLinecap="round" />
                    {hover.item.course === 'late' && <line x1={hover.dueX} x2={hover.dueX} y1={hover.y - 6} y2={hover.y + 6} stroke="var(--ink)" strokeWidth="1.4" />}
                    <circle cx={hover.x} cy={hover.y} r="5.4" fill="none" stroke="var(--ink)" strokeWidth="1.6" />
                  </g>
                )}
              </g>
              {nowX > x0 && (
                <g pointerEvents="none">
                  <line x1={nowX} x2={nowX} y1={0} y2={H} stroke="var(--ink)" strokeWidth="1" strokeDasharray="2 3" opacity=".55" />
                </g>
              )}
            </svg>
          )}
          {/* what each stream is */}
          {w > 0 &&
            river.bands.map((b) => (
              <div key={b.mode} className="pointer-events-none absolute left-0" style={{ top: Math.max(b.top, b.center - 17), width: x0 - 8 }}>
                <div className="flex items-center gap-1.5 text-small font-medium capitalize sm:text-body">
                  <span className="hidden text-muted sm:inline-flex"><ModeIcon m={b.mode} /></span>
                  {narrow && b.mode === 'warehouse' ? 'Whse' : b.mode}
                </div>
                <div className="tnum text-label text-muted">{b.open} open</div>
              </div>
            ))}
          {hover && <Tip m={hover} w={w} h={H} now={k.now} />}
        </div>

        {w > 0 && <DayRow data={data} choice={choice} onChoice={onChoice} x0={x0} narrow={narrow} overDay={overDay} />}
      </div>

      <div className="mt-1 flex min-h-10 flex-wrap sm:min-h-7 items-center gap-x-3 px-5 text-small text-muted" aria-live="polite">
        {filtered ? (
          <>
            <span className="text-ink">
              <span className="font-semibold">{span(data, sel)}</span>
              {course ? `, ${COURSE_LABEL[course].toLowerCase()} only` : ''}: {counts(chosen(data.items, sel, course))}
            </span>
            <button className="font-medium text-ai hover:underline" onClick={() => onChoice({ days: null, course: null })}>
              Show all days
            </button>
          </>
        ) : (
          <span>
            Each line is a shipment, leaving its stream on the day it is due. A late one runs on to its expected arrival
            {skipped ? '; open it for its range' : `; the bar is its ${Math.round(COVERAGE * 100)}% range, where enough deliveries give one`}. Drag across days to filter the list.
            {hidden ? ` ${hidden} more late or at risk are in the list only.` : ''}
          </span>
        )}
      </div>
    </section>
  );
}

const rangeText = (i: RiverItem) => (i.lo != null && i.hi != null ? `${day(i.lo)} to ${day(i.hi)}` : null);

export function Tip({ m, w, h, now }: { m: Pick<Mark, 'item' | 'x' | 'y'>; w: number; h: number; now: number }) {
  const i = m.item;
  const W = 264;
  const left = Math.max(0, Math.min(w - W, m.x + 14 + W > w ? m.x - W - 14 : m.x + 14));
  const below = m.y < h / 2;
  const r = rangeText(i);
  return (
    <div role="tooltip" className="pointer-events-none absolute z-20 rounded-card border border-line bg-raise px-3 py-2.5 text-small shadow-float" style={{ left, width: W, ...(below ? { top: m.y + 12 } : { bottom: h - m.y + 12 }) }}>
      <div className="flex items-center justify-between gap-2">
        <span className="mono font-semibold">{i.ref}</span>
        <span className={cx('flex items-center gap-1 font-medium', i.course === 'ok' ? 'text-muted' : 'text-amber')}>
          <Sign c={i.course} />
          {COURSE_LABEL[i.course]}
        </span>
      </div>
      <div className="mt-0.5 truncate text-muted">{CLIENT[i.clientId]?.short} · {LOC[i.from]?.name} → {LOC[i.to]?.name}</div>
      <dl className="tnum mt-2 grid grid-cols-[64px_minmax(0,1fr)] gap-y-0.5">
        <dt className="text-muted">Due</dt>
        <dd>{abs(i.due)} <span className="text-muted">({rel(i.due, now)})</span></dd>
        <dt className="text-muted">Expected</dt>
        <dd>{abs(i.expected)} <span className={i.course === 'late' ? 'font-semibold text-amber' : 'text-muted'}>{signedH(i.driftH)}</span></dd>
        {r && (
          <>
            <dt className="text-muted">Range</dt>
            <dd>{r} <span className="text-muted">({Math.round(COVERAGE * 100)}%)</span></dd>
          </>
        )}
      </dl>
      {i.reason && <div className="mt-1.5 border-t border-line2 pt-1.5">{i.reason}</div>}
    </div>
  );
}

const FEW = 8;

/** The list under the river: the same shipments as the picture, for the days and the status chosen on it. */
export function ArrivalsList({ choice, onChoice }: RiverProps) {
  const ui = useUi();
  const { data } = useRiver();
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => chosen(data.items, choice.days, choice.course), [data.items, choice]);
  const filtered = !!choice.days || !!choice.course;
  const few = open ? rows : rows.slice(0, FEW);
  return (
    <section className="bg-bg" data-testid="deliveries-due">
      <SectionHead
        title="Deliveries due"
        note={
          <>
            {span(data, choice.days)}
            {choice.course ? `, ${COURSE_LABEL[choice.course].toLowerCase()} only` : ''} · {rows.length}
            {filtered && (
              <button className="ml-2 font-medium text-ai hover:underline" onClick={() => onChoice({ days: null, course: null })}>
                Clear
              </button>
            )}
          </>
        }
      />
      {rows.length ? (
        <div className="scroll-x">
          <table aria-label="Deliveries due" className="w-full table-fixed text-left">
            <thead className="text-small text-muted">
              <tr className="border-t border-line2">
                <th className="py-1.5 pl-5">Shipment</th>
                <th className="w-[84px] py-1.5 sm:w-[104px]">Due</th>
                <th className="hidden w-[150px] py-1.5 sm:table-cell">Expected</th>
                <th className="w-[96px] py-1.5 pr-5 sm:w-[112px]">Status</th>
              </tr>
            </thead>
            <tbody>
              {few.map((i) => {
                const r = rangeText(i);
                return (
                  <tr key={i.id} className="cursor-pointer border-t border-line2 hover:bg-hover" onClick={() => ui.select(i.id)}>
                    <td className="py-2 pl-5">
                      <button className="block w-full truncate" onClick={(e) => (e.stopPropagation(), ui.select(i.id))}>
                        <span className="mono font-medium">{i.ref}</span>
                        <span className="hidden text-muted sm:inline"> · {CLIENT[i.clientId]?.short}</span>
                      </button>
                      <div className="truncate text-small text-muted">{LOC[i.from]?.name} → {LOC[i.to]?.name}</div>
                    </td>
                    <td className="tnum py-2 align-top text-small sm:text-body">{abs(i.due)}</td>
                    <td className="tnum hidden py-2 align-top sm:table-cell">
                      {abs(i.expected)}
                      {r && <div className="text-small text-muted" title={`${Math.round(COVERAGE * 100)}% range`}>{r}</div>}
                    </td>
                    <td className="py-2 pr-5 align-top" title={i.reason}>
                      <span className={cx('flex items-center gap-1.5 whitespace-nowrap', i.course === 'ok' ? 'text-muted' : 'text-amber')}>
                        <Sign c={i.course} />
                        {COURSE_LABEL[i.course]}
                      </span>
                      {i.course === 'late' && <div className="tnum pl-4 text-small font-semibold text-amber">{signedH(i.driftH)}</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-line2 px-5 py-6 text-muted">{filtered ? 'Nothing due that matches. Choose other days, or show all of them.' : 'Nothing is past due or due in the next two weeks.'}</p>
      )}
      {rows.length > FEW && (
        <button className="w-full border-t border-line2 px-5 py-2.5 text-left text-small font-medium text-ai hover:bg-hover" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  );
}
