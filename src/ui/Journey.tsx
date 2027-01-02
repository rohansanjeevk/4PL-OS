// One shipment on a time axis (#1075): plan over actual, where time was lost, the present moment, and the arrival
// ahead as twenty equally likely dots. Exceptions, documents and sensor readings share the axis. The model is in
// kernel/journey.ts; this file draws it, lets a pointer or the arrow keys pick a mark, and opens what is picked.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { arrivalDots, cluster, DOTS, journey, lateChance, stackDots, type ArrivalDots, type JourneyModel, type JourneyStep } from '@/kernel/journey';
import type { CalErr } from '@/kernel/conformal';
import { LOC, MILESTONE_LABEL, MODE_LABEL } from '@/kernel/ref';
import { DOC_LABEL } from '@/kernel/docs';
import { sensorView, thin } from '@/kernel/sensorview';
import { describe } from '@/kernel/sensors';
import { isLate } from '@/kernel/sla';
import type { ExceptionState, ShipmentState } from '@/kernel/types';
import { cx } from './bits';
import { abs, day, signedH } from './format';
import { exceptionShape, milestoneShape } from './journeyshapes';
import { markPath, type MarkShape } from './markshape';
import { PracticeMilestoneReview } from './PracticeMilestoneReview';

const H = 3600_000;
const D = 24 * H;
const GUT = 70; // lane names
const EDGE = 8;

/** What a mark opens in the shipment below. */
export type JourneyTarget = { kind: 'step'; key: string } | { kind: 'document'; id: string } | { kind: 'exception'; id: string } | { kind: 'sensors' };
type View = 'whole' | 'loss' | 'ahead';

interface Item {
  id: string;
  /** when it is on the axis: the keyboard walks marks in this order */
  t: number;
  box: [number, number, number, number];
  /** small marks win over the bar they sit on */
  rank: number;
  title: string;
  lines: string[];
  target: JourneyTarget | null;
  opens: string;
}

const span = (h: number) => (Math.abs(h) >= 48 ? `${(Math.abs(h) / 24).toFixed(1)} days` : Math.abs(h) < 1 ? 'under an hour' : `${Math.round(Math.abs(h))} h`);
const place = (id: string) => LOC[id]?.name ?? id;
const stepName = (x: JourneyStep) => MILESTONE_LABEL[x.code];
const versus = (h: number) => (Math.abs(h) < 1 ? 'on plan' : `${span(h)} ${h > 0 ? 'after' : 'before'} plan`);

/** The answer, in a sentence or two. */
function answer(s: ShipmentState, m: JourneyModel, a: ArrivalDots | null): { head: string; sub: string } {
  const d = s.driftH;
  const head = s.actualDelivery != null ? `Delivered ${versus(d)}` : Math.abs(d) < 1 ? 'Expected on plan' : `Expected ${versus(d)}${d > 0 && !isLate(s) ? ', within its allowance' : ''}`;
  const parts: string[] = [];
  if (m.worst) parts.push(`Most time was lost ${m.worst.since ? `before “${stepName(m.worst)}”` : `at the start, “${stepName(m.worst)}”`} on leg ${m.worst.legSeq}: ${span(m.worst.lostH!)} over plan.`);
  else if (m.steps.some((x) => x.reported)) parts.push('No reported step has lost an hour or more.');
  if (m.over) parts.push(`“${stepName(m.over.step)}” is ${span(m.over.hours)} past its expected time and not reported.`);
  if (a) parts.push(`Estimated chance of arriving late: ${lateChance(a)}.`);
  return { head, sub: parts.join(' ') };
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** The window in view, sliding to a new one so the eye can follow; at once with reduced motion. */
function useGlide(to: [number, number], view: View): [number, number] {
  const [at, setAt] = useState(to);
  const cur = useRef(to);
  const seen = useRef(view);
  useEffect(() => {
    const put = (v: [number, number]) => setAt((cur.current = v));
    if (seen.current === view || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      seen.current = view;
      return put(to);
    }
    seen.current = view;
    const from = cur.current;
    const t0 = performance.now();
    let raf = requestAnimationFrame(function step(t) {
      const p = Math.min(1, Math.max(0, (t - t0) / 320));
      const e = 1 - (1 - p) ** 3;
      put([from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e]);
      if (p < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to[0], to[1], view]);
  return at;
}

/** Round times for the axis: whole days, or hours when the window is short. */
function ticks(lo: number, hi: number, room: number): number[] {
  const steps = [H, 3 * H, 6 * H, 12 * H, D, 2 * D, 3 * D, 5 * D, 7 * D, 14 * D, 28 * D, 56 * D, 112 * D];
  const step = steps.find((x) => (hi - lo) / x <= room) ?? steps[steps.length - 1];
  const start = new Date(lo);
  start.setHours(0, 0, 0, 0);
  const out: number[] = [];
  for (let t = start.getTime(); t <= hi; t += step) if (t >= lo) out.push(t);
  return out;
}

export function Journey({ s, now, live, exceptions, errs, knownAt, onOpen }: { s: ShipmentState; now: number; live: boolean; exceptions: ExceptionState[]; errs: CalErr[]; knownAt: (sid: string) => number; onOpen: (t: JourneyTarget) => void }) {
  const uid = useId().replace(/:/g, '');
  const [box, width] = useWidth();
  const [view, setView] = useState<View>('whole');
  const [picked, setPicked] = useState<string | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [table, setTable] = useState(false);

  const m = useMemo(() => journey(s, now), [s, now]);
  // replayed, only deliveries already known then may speak
  const dots = useMemo(() => arrivalDots(s, live ? errs : errs.filter((e) => knownAt(e.sid) <= now), now), [s, errs, now, live, knownAt]);
  const docs = useMemo(
    () =>
      s.events.flatMap((e): { t: number; name: string; target: JourneyTarget; opens: string }[] => {
        if (e.type === 'DOC_ATTACHED') return [{ t: e.recordedAt, name: `${DOC_LABEL[e.doc.kind] ?? 'Document'}: ${e.doc.name}`, target: { kind: 'document', id: e.doc.id }, opens: 'Open the document' }];
        if (e.type === 'POD_UPLOADED') return [{ t: e.occurredAt, name: 'Proof of delivery received', target: { kind: 'step', key: `${e.legSeq}:DELIVERED` }, opens: 'Open the delivery step' }];
        return [];
      }),
    [s.events],
  );
  const sensor = useMemo(() => sensorView(s, now), [s, now]);
  const measure = sensor?.measures[0] ?? null;

  const last = m.steps[m.steps.length - 1];
  const whole = useMemo((): [number, number] => {
    const ts = [...m.steps.flatMap((x) => [x.planned, x.at]), ...exceptions.map((x) => x.openedAt), ...docs.map((d) => d.t), ...(sensor ? [sensor.from, sensor.to] : []), ...(dots?.times ?? []), ...(s.actualDelivery == null ? [now] : [])];
    const lo = Math.min(...ts);
    const hi = Math.max(...ts, lo + 6 * H);
    return [lo - (hi - lo) * 0.02, hi + (hi - lo) * 0.03];
  }, [m, exceptions, docs, sensor, dots, now, s.actualDelivery]);
  const canAhead = s.actualDelivery == null && now > whole[0] + (whole[1] - whole[0]) * 0.1;
  const shown: View = (view === 'loss' && !m.worst) || (view === 'ahead' && !canAhead) ? 'whole' : view;
  const target = useMemo((): [number, number] => {
    if (shown === 'ahead') return [now - (whole[1] - now) * 0.12, whole[1]];
    if (shown === 'loss') {
      const w = m.worst!;
      const from = Math.min(w.planned, w.at - w.lostH! * H);
      const pad = Math.max(8 * H, (w.at - from) * 0.8);
      return [from - pad, w.at + pad];
    }
    return whole;
  }, [shown, whole, m, now]);
  const [lo, hi] = useGlide(target, shown);

  const W = width;
  const x = (t: number) => GUT + ((t - lo) / (hi - lo)) * (W - GUT - EDGE);
  const seen = (t: number) => t >= lo && t <= hi;

  // lanes, top to bottom; one without anything on it takes no room
  const yPlan = 38;
  const yAct = 68;
  const barH = 12;
  let y = yAct + barH + 20;
  const within = (a: number, b = a) => b >= target[0] && a <= target[1];
  const dotsIn = !!dots && within(dots.times[0], dots.times[DOTS - 1]);
  const excIn = exceptions.some((e) => within(e.openedAt, e.resolvedAt ?? Math.max(e.openedAt, now)));
  const docsIn = docs.some((d) => within(d.t));
  const sensorIn = !!measure && within(sensor!.from, sensor!.to);
  const stack = dots && dotsIn && W ? stackDots(dots.times.map(x), 56, x(dots.lateFrom)) : null;
  const dotH = stack ? Math.max(24, stack.rows * stack.d + 22) : 0;
  const yDots = y + dotH;
  if (stack) y = yDots + 14;
  const lane = (on: boolean, h: number) => {
    const at = y;
    if (on) y += h;
    return at;
  };
  const yExc = lane(excIn, 24) + 12;
  const yDoc = lane(docsIn, 24) + 12;
  const ySen = lane(sensorIn, 44) + 4;
  const height = y + 4;

  const items: Item[] = [];
  const add = (i: Item) => {
    if (i.box[1] >= GUT - 1 && i.box[0] <= W - EDGE + 1) items.push({ ...i, box: [Math.max(GUT, i.box[0]), Math.min(W - EDGE, i.box[1]), i.box[2], i.box[3]] });
  };
  if (W) {
    for (const l of m.legs) {
      const plannedH = (l.planTo - l.planFrom) / H;
      const tookH = (l.end - l.start) / H;
      add({
        id: `leg${l.seq}`, t: l.start - 1, rank: 0, box: [x(l.start), x(l.end), yAct, yAct + barH],
        title: `Leg ${l.seq} · ${MODE_LABEL[l.mode]} · ${l.mode === 'warehouse' ? place(l.from) : `${place(l.from)} → ${place(l.to)}`}`,
        lines: [`Planned ${span(plannedH)}, ${l.status === 'done' ? 'took' : 'expected to take'} ${span(tookH)}`, `${abs(l.start)} to ${l.status === 'done' ? '' : 'about '}${abs(l.end)}`],
        target: { kind: 'step', key: m.steps.find((q) => q.legSeq === l.seq)!.key }, opens: 'Open the leg',
      });
    }
    for (const q of m.steps) {
      const lost = q.lostH == null || Math.abs(q.lostH) < 1 ? '' : q.lostH > 0 ? `${span(q.lostH)} lost ${q.since ? `since “${MILESTONE_LABEL[q.since]}”` : 'at the start'}` : `${span(q.lostH)} made up since “${MILESTONE_LABEL[q.since!] ?? 'the plan'}”`;
      add({
        id: q.key, t: q.at, rank: 8, box: [x(q.at) - 2, x(q.at) + 2, yPlan, yAct + barH],
        title: `${stepName(q)} · leg ${q.legSeq} · ${place(q.locationId)}`,
        lines: [`Planned ${abs(q.planned)}, ${q.reported ? 'happened' : q.overdue ? 'not reported, expected by now' : 'expected about'}${q.overdue ? '' : ` ${abs(q.at)}`}`, [q.reported ? versus(q.delayH) : q.overdue ? '' : `${versus(q.delayH)}, an estimate`, lost].filter(Boolean).join(' · ')].filter(Boolean),
        target: { kind: 'step', key: q.key }, opens: 'Open the step',
      });
    }
    if (dots && stack) {
      const xs = stack.at.map((p) => p.x);
      const by = cursor == null ? null : dots.times.filter((t) => t <= cursor).length;
      add({
        id: 'arrival', t: dots.times[10], rank: 2, box: [xs[0] - 6, xs[xs.length - 1] + 6, yDots - dotH + 12, yDots + 3],
        title: 'Arrival, an estimate',
        lines: [by == null || by === 0 ? `Half the dots fall by ${abs(dots.times[9])}` : `${by} of ${DOTS} dots fall by ${abs(cursor!)}`, `First ${abs(dots.times[0])}, last ${abs(dots.times[DOTS - 1])}, late after ${abs(dots.lateFrom)}`],
        target: { kind: 'step', key: last.key }, opens: 'Open the delivery step',
      });
    }
    for (const c of cluster(exceptions.filter((e) => seen(e.openedAt)).map((e) => ({ x: x(e.openedAt), e })), 14)) {
      const [f] = c.items;
      add({ id: `x${f.e.id}`, t: f.e.openedAt, rank: 4, box: [c.x - 6, c.x + 6, yExc - 8, yExc + 8], title: c.items.length > 1 ? `${c.items.length} exceptions` : `Exception, ${f.e.severity}: ${f.e.title}`, lines: c.items.length > 1 ? [c.items.map((i) => i.e.title).join('; ')] : [`Opened ${abs(f.e.openedAt)}`, f.e.detail], target: { kind: 'exception', id: f.e.id }, opens: c.items.length > 1 ? 'Open the first' : 'Open the exception' });
    }
    for (const c of cluster(docs.filter((d) => seen(d.t)).map((d) => ({ x: x(d.t), d })), 14)) {
      const [f] = c.items;
      add({ id: `d${f.d.t}${f.d.name}`, t: f.d.t, rank: 4, box: [c.x - 6, c.x + 6, yDoc - 8, yDoc + 8], title: c.items.length > 1 ? `${c.items.length} documents` : f.d.name, lines: [c.items.length > 1 ? c.items.map((i) => i.d.name).join('; ') : `Added ${abs(f.d.t)}`], target: f.d.target, opens: c.items.length > 1 ? 'Open the first' : f.d.opens });
    }
    if (measure && sensorIn) {
      const near = cursor == null ? null : measure.points.reduce((a, b) => (Math.abs(b.t - cursor) < Math.abs(a.t - cursor) ? b : a));
      const vs = measure.points.map((p) => p.v);
      const r = (v: number) => Math.round(v * 10) / 10;
      const band = measure.lo != null && measure.hi != null ? `allowed ${measure.lo} to ${measure.hi}` : measure.hi != null ? `allowed up to ${measure.hi}` : measure.lo != null ? `allowed from ${measure.lo}` : '';
      add({
        id: 'sensor', t: sensor!.from, rank: 2, box: [x(measure.points[0].t), x(measure.points[measure.points.length - 1].t), ySen, ySen + 32],
        title: near ? `${measure.spec.label} ${r(near.v)} ${measure.spec.unit} at ${abs(near.t)}` : `${measure.spec.label}, ${r(Math.min(...vs))} to ${r(Math.max(...vs))} ${measure.spec.unit}`,
        lines: [[`${measure.points.length} readings${s.plan.sim ? ', practice data' : ''}`, band && `${band} ${measure.spec.unit}`].filter(Boolean).join(' · '), measure.excursions.length ? describe(measure.excursions[0]) : ''].filter(Boolean),
        target: { kind: 'sensors' }, opens: 'Open the readings',
      });
    }
    items.sort((a, b) => a.t - b.t);
  }
  const sel = items.find((i) => i.id === picked) ?? null;
  const selStep = sel ? m.steps.find((q) => q.key === sel.id) : undefined;

  const nearest = (px: number, py: number): Item | null => {
    let best: Item | null = null;
    let score = 16;
    for (const i of items) {
      const dx = Math.max(i.box[0] - px, 0, px - i.box[1]);
      const dy = Math.max(i.box[2] - py, 0, py - i.box[3]);
      const v = Math.hypot(dx, dy) - i.rank;
      if (Math.hypot(dx, dy) <= 14 && v < score) [best, score] = [i, v];
    }
    return best;
  };
  const point = (e: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left;
    const hit = nearest(px, e.clientY - r.top);
    setPicked(hit?.id ?? null);
    setCursor(hit ? lo + ((px - GUT) / (W - GUT - EDGE)) * (hi - lo) : null);
    return hit;
  };
  const touch = useRef(false);
  const open = (i: Item | null) => i?.target && onOpen(i.target);
  const onKey = (e: React.KeyboardEvent) => {
    const at = items.findIndex((i) => i.id === picked);
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (at < 0 ? items.length - 1 : at - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
    if (to != null && items.length) {
      e.preventDefault();
      e.stopPropagation(); // the list behind also moves on the arrows
      setCursor(null);
      setPicked(items[Math.min(items.length - 1, Math.max(0, to))].id);
    } else if ((e.key === 'Enter' || e.key === ' ') && sel) {
      e.preventDefault();
      open(sel);
    } else if (e.key === 'Escape' && sel) {
      e.stopPropagation(); // the first Escape lets go of the mark, the next closes the shipment
      setPicked(null);
    }
  };

  const { head, sub } = answer(s, m, dots);
  const room = Math.max(2, Math.floor((W - GUT) / 74));
  const short = hi - lo < 3 * D;
  const nowIn = seen(now) && s.actualDelivery == null;
  const nowX = x(now);
  const text = { fontSize: 11, fill: 'var(--muted)' };
  const halo = { stroke: 'var(--panel)', strokeWidth: 3, paintOrder: 'stroke' as const }; // text stays clear of the lines behind it
  const name = (t: string, at: number) => (
    <text x={0} y={at + 4} {...text}>
      {t}
    </text>
  );
  const views: [View, string][] = [['whole', 'Whole journey'], ...(m.worst ? [['loss', 'Biggest loss'] as [View, string]] : []), ...(canAhead ? [['ahead', 'Ahead'] as [View, string]] : [])];

  return (
    <section className="px-4 pb-3 pt-3.5" aria-label="Journey" data-testid="journey">
      <h3 className="text-section font-semibold">{head}</h3>
      <p className="mt-0.5 text-small text-muted" data-testid="journey-why">{sub}</p>
      <PracticeMilestoneReview shipment={s} currentView={live} />
      {views.length > 1 && (
        <div className="mt-2.5 inline-flex rounded-control border border-line p-0.5" role="group" aria-label="Part of the journey">
          {views.map(([v, l]) => (
            <button key={v} aria-pressed={shown === v} onClick={() => { setView(v); setPicked(null); }} className={cx('h-6 rounded-label px-2 text-small', shown === v ? 'bg-sel font-medium' : 'text-muted hover:text-ink')}>
              {l}
            </button>
          ))}
        </div>
      )}
      <div ref={box} className="mt-2" style={{ minHeight: height }}>
        {W > 0 && (
          <svg
            width={W}
            height={height}
            role="listbox"
            tabIndex={0}
            aria-label="Journey on a time axis. Arrow keys move between marks, Enter opens one."
            aria-activedescendant={sel ? `${uid}-${items.indexOf(sel)}` : undefined}
            onKeyDown={onKey}
            onPointerMove={(e) => e.pointerType !== 'touch' && point(e)}
            onPointerLeave={(e) => { if (e.pointerType !== 'touch') { setPicked(null); setCursor(null); } }}
            onPointerDown={(e) => { touch.current = e.pointerType === 'touch'; }}
            onClick={(e) => { const hit = point(e); if (!touch.current) open(hit); }}
            className="block select-none rounded-label outline-offset-4"
            style={{ cursor: sel && !touch.current ? 'pointer' : 'default', touchAction: 'pan-y' }}
          >
            <defs>
              <clipPath id={`${uid}c`}>
                <rect x={GUT} y={0} width={Math.max(0, W - GUT - EDGE + 4)} height={height} />
              </clipPath>
              <pattern id={`${uid}h`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width={2} height={5} fill="var(--amber)" />
              </pattern>
            </defs>

            {ticks(lo, hi, room).map((t) => {
              const tx = x(t);
              return (
                <g key={t}>
                  <line x1={tx} x2={tx} y1={18} y2={height} stroke="var(--grid)" />
                  {tx < W - 34 && (!nowIn || Math.abs(tx - nowX) > (short ? 50 : 40)) && (
                    <text x={tx} y={11} textAnchor={tx < GUT + 20 ? 'start' : 'middle'} {...text}>
                      {short && new Date(t).getHours() ? new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : day(t)}
                    </text>
                  )}
                </g>
              );
            })}

            {name('Plan', yPlan + 2)}
            {name('Actual', yAct + barH / 2)}
            {stack && name('Arrival', yDots - 6)}
            {excIn && name('Exceptions', yExc)}
            {docsIn && name('Documents', yDoc)}
            {measure && sensorIn && name(measure.spec.key === 'light' ? 'Light' : measure.spec.label, ySen + 16)}

            <g clipPath={`url(#${uid}c)`}>
              {/* each leg leans from its plan to what happened: the lean is the delay */}
              {m.legs.map((l) => {
                const [a, b, c, d] = [x(l.planFrom), x(l.planTo), x(l.end), x(l.start)];
                const wide = Math.min(b, W - EDGE) - Math.max(a, GUT);
                const label = `${MODE_LABEL[l.mode]}`;
                const on = sel?.id === `leg${l.seq}` || selStep?.legSeq === l.seq;
                return (
                  <g key={l.seq}>
                    <polygon points={`${a},${yPlan + 5} ${b},${yPlan + 5} ${c},${yAct} ${d},${yAct}`} fill="var(--ink)" fillOpacity={on ? 0.1 : 0.045} />
                    <rect x={a + 0.75} width={Math.max(1.5, b - a - 1.5)} y={yPlan} height={5} rx={1.5} fill="var(--axis)" />
                    {wide > label.length * 6 + 6 && (
                      <text x={Math.max(a, GUT) + 1} y={yPlan - 5} {...text} fill="var(--ink)">
                        {label}
                      </text>
                    )}
                    <rect x={d + 0.75} width={Math.max(1.5, c - d - 1.5)} y={yAct + 0.5} height={barH - 1} rx={2} fill="var(--sel)" stroke="var(--axis)" />
                    {l.start < now && l.status !== 'planned' && <rect x={d + 0.75} width={Math.max(1.5, x(Math.min(l.end, now)) - d - 1.5)} y={yAct} height={barH} rx={2} fill="var(--ink)" fillOpacity={0.78} />}
                  </g>
                );
              })}
              {/* time over plan, drawn at its true length, ending at the step that came late */}
              {m.steps.filter((q) => q.lostH != null && q.lostH >= 1).map((q) => {
                const [a, b] = [x(q.at - q.lostH! * H), x(q.at)];
                const mid = (Math.max(a, GUT) + Math.min(b, W - EDGE)) / 2;
                return (
                  <g key={`l${q.key}`}>
                    <rect x={a} width={Math.max(2, b - a)} y={yAct} height={barH} rx={1.5} fill="var(--amber)" />
                    {(b - a > 26 || q === m.worst) && b > GUT && a < W - EDGE && (
                      <text x={Math.min(W - EDGE - 16, Math.max(GUT + 16, mid))} y={yAct + barH + 13} textAnchor="middle" fontSize={11} fontWeight={500} fill="var(--amber)" {...halo}>
                        {signedH(q.lostH!)}
                      </text>
                    )}
                  </g>
                );
              })}
              {m.over && <rect x={x(m.over.from)} width={Math.max(2, nowX - x(m.over.from))} y={yAct} height={barH} fill={`url(#${uid}h)`} stroke="var(--amber)" data-testid="journey-over" />}
              {m.steps.map((q) => {
                const on = sel?.id === q.key;
                return (
                  <g key={q.key}>
                    <line x1={x(q.planned)} y1={yPlan + 5} x2={x(q.at)} y2={yAct} stroke={on ? 'var(--ai)' : 'var(--axis)'} strokeWidth={on ? 1.5 : 1} strokeOpacity={on ? 1 : 0.55} />
                    {on && <rect x={x(q.planned) - 1.5} y={yPlan - 2} width={3} height={9} rx={1} fill="var(--ai)" />}
                    {milestoneShape(q.reported, q.overdue) === 'triangle' ? <path data-shape="triangle" d={markPath('triangle', on ? 5 : 3)} transform={`translate(${x(q.at)} ${yAct + barH / 2})`} fill="var(--red)" stroke={on ? 'var(--ai)' : 'var(--red)'} strokeWidth={on ? 2 : 1.25} /> : <circle data-shape="circle" cx={x(q.at)} cy={yAct + barH / 2} r={on ? 5 : 3} fill={q.reported ? 'var(--raise)' : 'var(--sel)'} stroke={on ? 'var(--ai)' : q.reported ? 'var(--ink)' : 'var(--muted)'} strokeWidth={on ? 2 : 1.25} />}
                  </g>
                );
              })}

              {dots && stack && (
                <g data-testid="journey-dots">
                  <line x1={GUT} x2={W - EDGE} y1={yDots + 0.5} y2={yDots + 0.5} stroke="var(--line)" />
                  {seen(dots.lateFrom) && (
                    <g>
                      <line x1={x(dots.lateFrom)} x2={x(dots.lateFrom)} y1={yDots - dotH + 6} y2={yDots} stroke="var(--amber)" strokeDasharray="2 2" />
                      <text x={x(dots.lateFrom) + (x(dots.lateFrom) > W - 62 ? -4 : 4)} y={yDots - dotH + 14} textAnchor={x(dots.lateFrom) > W - 62 ? 'end' : 'start'} {...text} {...halo}>
                        Late after
                      </text>
                    </g>
                  )}
                  {stack.at.map((p, i) => (
                    <circle key={i} cx={p.x} cy={yDots - (p.row + 0.5) * stack.d} r={stack.d / 2 - 0.5} fill={dots.times[i] > dots.lateFrom ? 'var(--amber)' : 'var(--s1)'} fillOpacity={sel?.id === 'arrival' && cursor != null && dots.times[i] > cursor ? 0.3 : 1} />
                  ))}
                </g>
              )}

              {excIn && exceptions.map((e) => {
                const colour = e.severity === 'critical' || e.severity === 'high' ? 'var(--red)' : e.severity === 'medium' ? 'var(--amber)' : 'var(--muted)';
                const end = e.resolvedAt ?? Math.max(e.openedAt, now);
                return <line key={e.id} x1={x(e.openedAt)} x2={x(Math.min(end, whole[1]))} y1={yExc} y2={yExc} stroke={colour} strokeWidth={2} strokeOpacity={0.3} />;
              })}
              {cluster(exceptions.filter((e) => seen(e.openedAt)).map((e) => ({ x: x(e.openedAt), e })), 14).map((c) => {
                const bad = c.items.some((i) => i.e.severity === 'critical' || i.e.severity === 'high');
                const colour = bad ? 'var(--red)' : c.items.some((i) => i.e.severity === 'medium') ? 'var(--amber)' : 'var(--muted)';
                return <Mark key={c.x} x={c.x} y={yExc} n={c.items.length} fill={colour} on={sel?.id === `x${c.items[0].e.id}`} shape={exceptionShape(c.items.map((i) => i.e.severity))} />;
              })}
              {cluster(docs.filter((d) => seen(d.t)).map((d) => ({ x: x(d.t), d })), 14).map((c) => (
                <Mark key={c.x} x={c.x} y={yDoc} n={c.items.length} fill="var(--muted)" on={sel?.id === `d${c.items[0].d.t}${c.items[0].d.name}`} />
              ))}

              {measure && sensorIn && (() => {
                const f = (v: number) => ySen + 30 - ((v - measure.min) / (measure.max - measure.min || 1)) * 28;
                const by = new Map<string, typeof measure.points>();
                for (const p of thin(measure.points)) by.set(p.deviceId, [...(by.get(p.deviceId) ?? []), p]);
                const top = measure.hi != null ? f(measure.hi) : ySen;
                const bottom = measure.lo != null ? f(measure.lo) : ySen + 32;
                return (
                  <g>
                    {(measure.lo != null || measure.hi != null) && <rect x={x(sensor!.from)} width={x(sensor!.to) - x(sensor!.from)} y={top} height={Math.max(1, bottom - top)} fill="var(--ink)" fillOpacity={0.06} />}
                    {measure.excursions.map((e, i) => <rect key={i} x={x(e.from)} width={Math.max(2, x(e.to) - x(e.from))} y={ySen} height={32} fill="var(--red)" fillOpacity={0.2} />)}
                    {[...by].map(([id, ps]) => <path key={id} d={`M${ps.map((p) => `${x(p.t).toFixed(1)},${f(p.v).toFixed(1)}`).join('L')}`} fill="none" stroke="var(--s1)" strokeWidth={1.5} />)}
                  </g>
                );
              })()}

              {cursor != null && (sel?.id === 'arrival' || sel?.id === 'sensor') && <line x1={x(cursor)} x2={x(cursor)} y1={18} y2={height} stroke="var(--ai)" strokeOpacity={0.6} />}
              {nowIn && <line x1={nowX} x2={nowX} y1={18} y2={height} stroke={live ? 'var(--ink)' : 'var(--ai)'} strokeWidth={1.25} data-testid="journey-now" />}
            </g>
            {nowIn && (
              <text x={Math.min(W - 18, Math.max(GUT, nowX))} y={11} textAnchor="middle" fontSize={11} fontWeight={600} fill={live ? 'var(--ink)' : 'var(--ai)'}>
                {live ? 'Now' : 'As of'}
              </text>
            )}
            {items.map((i, n) => (
              <g key={i.id} id={`${uid}-${n}`} role="option" aria-selected={sel?.id === i.id} aria-label={`${i.title}. ${i.lines.join('. ')}`} data-item={i.id}>
                <rect x={i.box[0]} y={i.box[2]} width={Math.max(1, i.box[1] - i.box[0])} height={i.box[3] - i.box[2]} fill="transparent" />
              </g>
            ))}
          </svg>
        )}
      </div>

      {/* one place for the detail, so nothing covers the marks and nothing jumps */}
      <div className="mt-1.5 flex min-h-[70px] items-start gap-3 border-t border-line2 pb-2 pt-2 text-small" data-testid="journey-readout">
        {sel ? (
          <>
            <div className="min-w-0 flex-1">
              <div className="truncate text-body font-medium">{sel.title}</div>
              {sel.lines.map((l) => <div key={l} className="tnum truncate text-muted">{l}</div>)}
            </div>
            {sel.target && (
              <button className="shrink-0 whitespace-nowrap font-medium text-ai hover:underline" onClick={() => open(sel)}>
                {sel.opens}
              </button>
            )}
          </>
        ) : (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-muted">
            {m.worst && <Key swatch={<rect width={12} height={8} y={2} rx={1.5} fill="var(--amber)" />}>time over plan</Key>}
            {!m.worst && !m.over && s.actualDelivery != null && <li>Point at a mark for its detail, or move between marks with the arrow keys.</li>}
            {m.over && <Key swatch={<rect width={12} height={8} y={2} fill={`url(#${uid}h)`} stroke="var(--amber)" />}>running over, not reported</Key>}
            {s.actualDelivery == null && <Key swatch={<rect x={0.5} width={11} height={7} y={2.5} rx={1.5} fill="var(--sel)" stroke="var(--axis)" />}>expected, an estimate</Key>}
            {dots && <Key swatch={<circle cx={6} cy={6} r={3.5} fill="var(--s1)" />}>1 of {DOTS} equally likely arrivals, an estimate</Key>}
            {dots && dots.late > 0 && <Key swatch={<circle cx={6} cy={6} r={3.5} fill="var(--amber)" />}>one that would be late</Key>}
            {m.steps.some((q) => !q.overdue || q.reported) && <Key swatch={<circle cx={6} cy={6} r={3.5} fill="var(--raise)" stroke="var(--muted)" />}>reported or expected step</Key>}
            {m.steps.some((q) => q.overdue && !q.reported) && <Key swatch={<path d={markPath('triangle', 3.5)} transform="translate(6 6)" fill="var(--red)" />}>step overdue</Key>}
            {exceptions.some((e) => e.severity === 'critical') && <Key swatch={<path d={markPath('diamond', 3.5)} transform="translate(6 6)" fill="var(--red)" />}>critical exception</Key>}
            {exceptions.some((e) => e.severity === 'high') && <Key swatch={<path d={markPath('triangle', 3.5)} transform="translate(6 6)" fill="var(--red)" />}>high exception</Key>}
            {exceptions.some((e) => e.severity === 'medium') && <Key swatch={<circle cx={6} cy={6} r={3.5} fill="var(--amber)" />}>medium exception</Key>}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-small">
        <button className="text-muted underline-offset-2 hover:text-ink hover:underline" aria-expanded={table} onClick={() => setTable(!table)}>
          {table ? 'Hide the table' : 'Show as a table'}
        </button>
        {dots ? (
          <details className="min-w-0 flex-1 basis-60 text-muted">
            <summary className="cursor-pointer">Arrival: estimated from {dots.n} past predictions{s.plan.sim ? ', simulated' : ''}</summary>
            <p className="mt-1">
              Each dot is one of {DOTS} equally likely arrivals: how far the OS’s own predictions for {dots.from === 'bucket' ? 'this mode, this far ahead,' : 'this mode'} turned out wrong, added to the predicted delivery. Arrivals before now are left out. It assumes the next errors look like the past ones. The 80% range above uses the same errors but is widened or narrowed to keep its record, so its ends can differ from the dots.
            </p>
          </details>
        ) : (
          s.actualDelivery == null && <span className="text-muted">Too few past predictions for this mode to show a spread of arrivals.</span>
        )}
      </div>
      {table && <Facts s={s} m={m} dots={dots} docs={docs} exceptions={exceptions} sensor={measure ? { label: measure.spec.label, unit: measure.spec.unit, n: measure.points.length, lo: Math.min(...measure.points.map((p) => p.v)), hi: Math.max(...measure.points.map((p) => p.v)), from: sensor!.from, to: sensor!.to, out: measure.excursions.length } : null} />}
    </section>
  );
}

function Mark({ x, y, n, fill, on, shape }: { x: number; y: number; n: number; fill: string; on: boolean; shape?: MarkShape }) {
  return (
    <g>
      {on && <circle cx={x} cy={y} r={10} fill="none" stroke="var(--ai)" strokeWidth={1.5} />}
      {shape ? (
        <>
          {shape === 'circle' ? <circle data-shape={shape} cx={x} cy={y} r={n > 1 ? 7 : 4} fill={fill} /> : <path data-shape={shape} d={markPath(shape, n > 1 ? 7 : 4)} transform={`translate(${x} ${y})`} fill={fill} />}
          {n > 1 && <text x={x} y={y + 3.5} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--raise)">{n}</text>}
        </>
      ) : n > 1 ? (
        <>
          <circle cx={x} cy={y} r={7} fill={fill} />
          <text x={x} y={y + 3.5} textAnchor="middle" fontSize={10} fontWeight={600} fill="var(--raise)">{n}</text>
        </>
      ) : (
        <rect x={x - 3.5} y={y - 5} width={7} height={10} rx={1.25} fill={fill} />
      )}
    </g>
  );
}

function Key({ swatch, children }: { swatch: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <svg width={12} height={12} aria-hidden>{swatch}</svg>
      <span>{children}</span>
    </li>
  );
}

function Facts({ s, m, dots, docs, exceptions, sensor }: { s: ShipmentState; m: JourneyModel; dots: ArrivalDots | null; docs: { t: number; name: string }[]; exceptions: ExceptionState[]; sensor: { label: string; unit: string; n: number; lo: number; hi: number; from: number; to: number; out: number } | null }) {
  const other: [number, string][] = [
    ...exceptions.map((e): [number, string] => [e.openedAt, `Exception, ${e.severity}: ${e.title}`]),
    ...docs.map((d): [number, string] => [d.t, d.name]),
    ...(sensor ? [[sensor.from, `${sensor.label}: ${sensor.n} readings to ${abs(sensor.to)}, ${Math.round(sensor.lo * 10) / 10} to ${Math.round(sensor.hi * 10) / 10} ${sensor.unit}, ${sensor.out} outside the limits`] as [number, string]] : []),
    ...(dots ? ([[0, 'First'], [4, 'A quarter'], [9, 'Half'], [14, 'Three quarters'], [DOTS - 1, 'Last']] as const).map(([i, l]): [number, string] => [dots.times[i], `${l} of the arrival dots by then, an estimate`]) : []),
  ].sort((a, b) => a[0] - b[0]);
  return (
    <div className="scroll-x mt-2" data-testid="journey-table">
      <table className="w-full text-small">
        <caption className="sr-only">Every step of {s.plan.ref} against its plan</caption>
        <thead>
          <tr className="text-left text-muted">
            {['Leg', 'Step', 'Planned', 'Actual', 'Against plan', 'Lost in this stretch'].map((h, i) => <th key={h} className={cx('py-1', i > 3 && 'text-right')}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {m.steps.map((q) => (
            <tr key={q.key} className="border-t border-line2">
              <td className="tnum py-1">{q.legSeq}</td>
              <td>{stepName(q)}</td>
              <td className="tnum whitespace-nowrap">{abs(q.planned)}</td>
              <td className="tnum whitespace-nowrap">{q.reported ? abs(q.at) : q.overdue ? <span className="text-amber">not reported</span> : <span className="text-muted">about {abs(q.at)}</span>}</td>
              <td className="tnum whitespace-nowrap text-right">{q.overdue ? '' : signedH(q.delayH)}</td>
              <td className="tnum whitespace-nowrap text-right">{q.lostH == null ? '' : Math.abs(q.lostH) < 1 ? 'none' : signedH(q.lostH)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {other.length > 0 && (
        <table className="mt-2 w-full text-small">
          <thead>
            <tr className="text-left text-muted"><th className="py-1">When</th><th>Also on the axis</th></tr>
          </thead>
          <tbody>
            {other.map(([t, l], i) => (
              <tr key={i} className="border-t border-line2 align-top"><td className="tnum whitespace-nowrap py-1">{abs(t)}</td><td>{l}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
