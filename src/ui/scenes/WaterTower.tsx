// The Waterline's Tower (#1506): a shipment with an open exception floats, the rest are under the surface. A flat drawing of the layout in
// viz/waterLayout.ts, in the page's own colours. It moves only when a shipment does: one whose exception opens comes up.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useKernel } from '@/kernel/kernel';
import { PAST, RIVER_DAYS, inStretch, stretch } from '@/kernel/arrivalsriver';
import { needsBy, soonest, type Need } from '@/kernel/towerscene';
import { CourseChips, DayRow, Tip, counts, same, span, useRiver, type RiverProps } from '../ArrivalsRiver';
import { cx } from '../bits';
import { day, dur } from '../format';
import { useUi } from '../Shell';
import { layoutWater, type Crate, type Paint } from '../viz/waterLayout';

const FILL: Record<Paint, string> = { past: 'var(--red)', late: 'var(--amber)', risk: 'var(--scene-chalk)', ok: 'var(--scene-under)' };
const WORD: Record<Paint, string> = { past: 'past its clock', late: 'late', risk: 'at risk', ok: 'on time' };
const fig = (n: number) => n.toLocaleString('en-IN');
const clock = (n: Need, now: number) => (n.past ? `${dur(now - n.due)} past its clock` : `${dur(n.due - now)} left on its clock`);

export default function WaterTower({ choice, onChoice, tools }: RiverProps) {
  const k = useKernel();
  const ui = useUi();
  const { data } = useRiver();
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [over, setOver] = useState<string | null>(null);
  const [overDay, setOverDay] = useState<number | null>(null);
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const narrow = w < 640;
  const pad = 20; // the page's own margin: the water runs to the edges, the days do not
  const x0 = pad + (narrow ? 58 : 124);
  const slot = Math.floor(k.now / 60_000); // a clock can run out while the screen is open
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const needs = useMemo(() => needsBy(k.exceptions, k.now), [k.exceptions, slot]);
  const L = useMemo(() => layoutWater(data.items, needs, { x0, x1: Math.max(x0 + 14, w - pad), air: 150, least: narrow ? 56 : 44, water: narrow ? 160 : 240, doors: narrow }), [data.items, needs, x0, w, narrow]);
  const { days: sel, course } = choice;
  const filtered = !!sel || !!course;
  const on = (c: Crate) => inStretch(c.day, sel) && (!course || c.items.some((i) => i.course === course));
  const first = useMemo(() => soonest(data.items, needs, 3), [data.items, needs]);
  // left to right as their boxes lie, so no line crosses another
  const boxOf = new Map(L.each === 1 ? L.crates.map((c) => [c.items[0].id, c]) : []);
  const called = [...first].sort((a, b) => (boxOf.get(a.id)?.x ?? a.due) - (boxOf.get(b.id)?.x ?? b.due) || (boxOf.get(b.id)?.y ?? 0) - (boxOf.get(a.id)?.y ?? 0));
  const past = L.crates.reduce((n, c) => n + (c.paint === 'past' ? c.items.length : 0), 0);
  const shown = data.items.filter((i) => inStretch(i.day, null));
  const later = data.items.filter((i) => !inStretch(i.day, null));
  const laterOpen = later.filter((i) => needs.has(i.id)).length;
  const end = day(data.days[RIVER_DAYS] - 1);
  const lift = narrow ? 0 : 44; // room for the lines from the names to their boxes
  const H = L.height + lift;
  const name = (d: number) => (d === PAST ? 'past due' : d === 0 ? 'due today' : `due ${day(data.days[d])}`);
  const say = (c: Crate) => (c.items.length === 1 ? `${c.items[0].ref}, ${name(c.day)}, ${WORD[c.paint]}${needs.has(c.items[0].id) ? `: ${needs.get(c.items[0].id)!.title}` : ''}` : `${c.items.length} shipments ${name(c.day)}, ${WORD[c.paint]}`);
  const pickDay = (d: number) => onChoice({ ...choice, days: same(sel, d) ? null : stretch(d, d) });
  const open = (c: Crate) => (c.items.length === 1 ? ui.select(c.items[0].id) : onChoice({ ...choice, days: stretch(c.day, c.day) }));

  // one stop for Tab; the arrows go from box to box, across the days and up and down a pile
  const order = L.crates;
  const cur = order.find((c) => c.key === at) ?? order[0];
  const step = (e: React.KeyboardEvent, c: Crate) => {
    if (e.key === 'Enter' || e.key === ' ') return e.preventDefault(), open(c);
    if (e.key === 'Escape' && filtered) return e.stopPropagation(), onChoice({ days: null, course: null });
    const v = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    const h = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!v && !h) return;
    e.preventDefault();
    const pool = v ? order.filter((b) => b.day === c.day && Math.sign(b.y - c.y) === v) : order.filter((b) => Math.sign(b.day - c.day) === h);
    const near = (b: Crate) => (v ? Math.abs(b.y - c.y) * 10 + Math.abs(b.x - c.x) : Math.abs(b.day - c.day) * 1e4 + Math.abs(b.y - c.y));
    const to = pool.sort((a, b) => near(a) - near(b))[0];
    if (!to) return;
    setAt(to.key);
    box.current?.querySelector<SVGGElement>(`[data-box="${CSS.escape(to.key)}"]`)?.focus();
  };

  const boxAt = (e: React.SyntheticEvent) => {
    const id = (e.target as Element).closest('[data-box]')?.getAttribute('data-box');
    return id ? order.find((c) => c.key === id) : undefined;
  };
  // a finger is wider than a box on a phone: there a press on a pile chooses its day, and the list below shows it. A press
  // with no pointer behind it (a screen reader's) opens the box it names
  const press = (e: React.MouseEvent) => {
    const c = boxAt(e);
    if (!c) return;
    const touch = narrow || (e.nativeEvent as PointerEvent).pointerType === 'touch';
    if (touch && e.detail > 0) pickDay(c.day);
    else open(c);
  };
  const up = useMemo(() => L.crates.filter((c) => c.up), [L]);
  const down = useMemo(() => L.crates.filter((c) => !c.up), [L]);
  // one string says which boxes are bright, so moving the pointer draws no box again
  const faint = filtered ? order.filter((c) => !on(c)).map((c) => c.key).join('\n') : '';
  const names = useMemo(() => new Map(L.crates.map((c) => [c.key, say(c)])), [L, needs]); // eslint-disable-line react-hooks/exhaustive-deps
  const boxes = { cur: cur?.key, faint, names, doors: narrow };

  const hov = over ? order.find((c) => c.key === over) : undefined;
  const summary = `${L.up} shipments with an open exception float, ${past} of them past their clock. ${fig(L.down)} with nothing open are under the water. ${counts(shown)}. The same shipments are listed under Deliveries due.`;

  return (
    <section aria-label="Shipments on the waterline" data-testid="water-tower" data-scene="" className="water-scene border-b border-line bg-panel pb-3">
      <div className="water-sky">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-5 pt-1">
        <div>
          <h2 className="text-section font-semibold">{L.up ? `${fig(L.up)} of ${fig(shown.length)} shipments have an open exception` : `No open exceptions on ${fig(shown.length)} shipment${shown.length === 1 ? '' : 's'}`}</h2>
          <div className="text-small text-muted">
            {k.workspace === 'sandbox' && 'Simulated: sandbox data · '}
            Past due and the next two weeks{later.length ? `. ${fig(later.length)} more due after ${end}${laterOpen ? `, ${fig(laterOpen)} with an open exception` : ''}` : ''}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <CourseChips data={data} choice={choice} onChoice={onChoice} />
          {tools}
        </div>
      </div>

      {called.length > 0 && (
        <ul aria-label="Clocks that ran out first, or run out soonest" className="grid gap-x-6 gap-y-2 px-5 pt-3 sm:grid-cols-3 sm:gap-y-3 sm:pt-4">
          {called.map((i) => {
            const n = needs.get(i.id)!;
            return (
              <li key={i.id} className="min-w-0">
                <button type="button" className="block w-full text-left hover:underline" onClick={() => ui.select(i.id)} onPointerEnter={() => boxOf.has(i.id) && setOver(i.id)} onPointerLeave={() => setOver(null)}>
                  <span className="flex flex-wrap items-baseline justify-between gap-x-2 sm:block">
                    <span className="text-section font-semibold sm:text-figure">{i.ref}</span>
                    <span className={cx('text-small sm:hidden', n.past ? 'font-medium text-red' : 'text-muted')}>{clock(n, k.now)}</span>
                  </span>
                  <span className="block truncate">{n.title}{n.more ? `, and ${n.more} more` : ''}</span>
                  <span className={cx('hidden text-small sm:block', n.past ? 'font-medium text-red' : 'text-muted')}>{clock(n, k.now)}{!inStretch(i.day, null) && `. Due ${day(i.due)}, after the days shown`}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div ref={box} className="relative mt-1">
        {w > 0 && (
          <svg role="group" aria-label={summary} width={w} height={H} className="block select-none" onPointerLeave={() => (setOver(null), setOverDay(null))}>
            <defs>
              <linearGradient id="wt-sea" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="var(--scene-sea1)" />
                <stop offset="1" stopColor="var(--scene-sea2)" />
              </linearGradient>
              <linearGradient id="wt-far" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="var(--scene-far)" stopOpacity=".55" />
                <stop offset="1" stopColor="var(--scene-sea1)" stopOpacity=".75" />
              </linearGradient>
              <pattern id="wt-ribs" width="4" height="8" patternUnits="userSpaceOnUse">
                <path d="M0 0h1.4v8H0z" fill="#000" opacity=".16" />
              </pattern>
            </defs>
            <g transform={`translate(0 ${lift})`} onClick={press} onFocus={(e) => { const c = boxAt(e); if (c) setAt(c.key); }} onKeyDown={(e) => { const c = boxAt(e); if (c) step(e, c); }} onPointerOver={(e) => setOver(e.pointerType === 'touch' ? null : (boxAt(e)?.key ?? null))}>
              {/* the sea behind the cut, to the horizon */}
              <rect x={0} width={w} y={L.waterY - 15} height={16} fill="url(#wt-far)" pointerEvents="none" />
              {/* the days: a press chooses one */}
              {Array.from({ length: RIVER_DAYS + 1 }, (_, n) => n + PAST).map((d) => {
                const chosenDay = !!sel && inStretch(d, sel);
                return (
                  <rect key={d} x={d === PAST ? 0 : x0 + d * L.colW} width={d === PAST ? x0 : L.colW} y={-lift} height={H} fill={chosenDay ? 'var(--scene-day)' : 'transparent'} className="cursor-pointer" onPointerEnter={() => setOverDay(d)} onClick={() => pickDay(d)} />
                );
              })}
              {/* a name's line down to its box */}
              {!narrow &&
                called.map((i, n) => {
                  const c = boxOf.get(i.id);
                  if (!c) return null;
                  const x = pad + (n * (w - 2 * pad + 24)) / 3 + 1;
                  const cx0 = c.x + c.w / 2;
                  const y = -lift + 10 + (cx0 < x ? n : called.length - 1 - n) * 11;
                  return <path key={i.id} d={`M${x} ${-lift}V${y}H${cx0}V${c.y}`} fill="none" stroke="var(--ink)" strokeWidth="1" opacity={on(c) ? 0.55 : 0.12} pointerEvents="none" />;
                })}
              <Boxes list={up} {...boxes} />
              <g pointerEvents="none">
                <rect x={0} width={w} y={L.waterY} height={L.height - L.waterY} fill="url(#wt-sea)" opacity=".9" />
                {sel && <rect x={sel.a === PAST ? 0 : x0 + sel.a * L.colW} width={(sel.b - Math.max(0, sel.a) + 1) * L.colW + (sel.a === PAST ? x0 : 0)} y={L.waterY} height={L.height - L.waterY} fill="#fff" opacity=".12" />}
                <path d={`M0 ${L.waterY}H${w}`} stroke="var(--scene-line)" strokeWidth="1.5" />
              </g>
              <Boxes list={down} {...boxes} />
              {hov && <rect x={hov.x - 2} y={hov.y - 2} width={hov.w + 4} height={hov.h + 4} rx="2" fill="none" stroke={hov.up ? 'var(--ink)' : '#fff'} strokeWidth="1.6" pointerEvents="none" />}
            </g>
          </svg>
        )}
        {w > 0 && L.up > 0 && L.down > 0 && (
          <div className="pointer-events-none absolute left-5 text-small" style={{ top: lift + L.waterY + 10, color: 'var(--scene-words)' }}>
            {fig(L.down)} with nothing open
          </div>
        )}
        {hov && hov.items.length === 1 && <Tip m={{ item: hov.items[0], x: hov.x + hov.w / 2, y: hov.y + lift + hov.h / 2 }} w={w} h={H} now={k.now} />}
        {hov && hov.items.length > 1 && (
          <div role="tooltip" className="pointer-events-none absolute z-20 whitespace-nowrap rounded-card border border-line bg-raise px-3 py-2 text-small shadow-float" style={{ left: Math.min(hov.x, w - 260), top: hov.y + lift + hov.h + 8 }}>
            {say(hov)}
          </div>
        )}
      </div>
      </div>
      {w > 0 && <div className="px-5"><DayRow data={data} choice={choice} onChoice={onChoice} x0={x0 - pad} narrow={narrow} overDay={overDay} /></div>}

      <div className="mt-1 flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 px-5 text-small text-muted sm:min-h-7" aria-live="polite">
        {filtered ? (
          <>
            <span className="text-ink"><span className="font-semibold">{span(data, sel)}</span>: {counts(order.filter(on).flatMap((c) => c.items).filter((i) => !course || i.course === course))}</span>
            <button className="font-medium text-ai hover:underline" onClick={() => onChoice({ days: null, course: null })}>Show all days</button>
          </>
        ) : (
          <>
            <span>{L.each === 1 ? 'One box is one shipment' : `One box is ${L.each.toLocaleString('en-IN')} shipments`}, over the day it is due. It floats while an exception on it is open.</span>
            <Key doors={narrow} paint="past">Past its clock</Key>
            <Key doors={narrow} paint="late">Late</Key>
            <Key doors={narrow} paint="risk">At risk</Key>
            <Key doors={narrow} paint="ok">On time</Key>
          </>
        )}
      </div>
    </section>
  );
}

function Key({ paint, doors, children }: { paint: Paint; doors: boolean; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <svg width={doors ? 12 : 20} height={doors ? 11 : 7} aria-hidden="true"><Hull paint={paint} w={doors ? 12 : 20} h={doors ? 11 : 7} doors={doors} /></svg>
      {children}
    </span>
  );
}

/** The long side of a container, or its door end. At risk has an amber edge, so the four are told apart without their colour. */
function Hull({ paint, w, h, doors }: { paint: Paint; w: number; h: number; doors?: boolean }) {
  return (
    <>
      <rect width={w} height={h} rx={1} fill={FILL[paint]} />
      {doors && w > 9 && <path d={`M${w * 0.3} 1V${h - 1}M${w * 0.5} 1V${h - 1}M${w * 0.7} 1V${h - 1}`} stroke="#000" strokeWidth=".8" opacity=".3" />}
      {!doors && w > 9 && <rect x={w > 54 ? 38 : 0} width={w > 54 ? w - 38 : w} height={h} rx={1} fill="url(#wt-ribs)" />}
      <rect y={h - Math.min(1.6, h / 5)} width={w} height={Math.min(1.6, h / 5)} fill="#000" opacity=".22" />
      <rect width={w} height={Math.min(1.4, h / 5)} fill="#fff" opacity=".38" />
      {paint === 'risk' && <rect x=".75" y=".75" width={Math.max(0.5, w - 1.5)} height={h - 1.5} fill="none" stroke="var(--amber)" strokeWidth="1.5" />}
      {paint === 'past' && w > 9 && <path d={`M${w - Math.min(6, w / 4)} 0H${w}V${h}H${w - Math.min(6, w / 4)}z`} fill="#fff" opacity=".85" />}
    </>
  );
}

interface BoxesProps {
  list: Crate[];
  cur?: string;
  faint: string;
  names: Map<string, string>;
  doors: boolean;
}
/** The boxes themselves, drawn again only when a shipment, the choice or the focus changes. */
const Boxes = memo(function Boxes({ list, cur, faint, names, doors }: BoxesProps) {
  const off = new Set(faint ? faint.split('\n') : []);
  return (
    <>
      {list.map((c) => (
        <g key={c.key} data-box={c.key} role="button" tabIndex={c.key === cur ? 0 : -1} aria-label={names.get(c.key)} className="water-box cursor-pointer" style={{ transform: `translate(${c.x}px, ${c.y}px)`, opacity: off.has(c.key) ? 0.16 : 1 }}>
          <Hull paint={c.paint} w={c.w} h={c.h} doors={doors && c.up} />
          {c.up && c.items.length === 1 && c.w > 54 && (
            <text x="6" y={c.h / 2 + 3} fontSize="11" fontWeight="600" fill={c.paint === 'risk' ? 'var(--scene-letter)' : 'var(--bg)'} className="tnum">
              {c.items[0].ref.split('-').pop()}
            </text>
          )}
        </g>
      ))}
    </>
  );
});
