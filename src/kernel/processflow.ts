// Processes in motion (#835): a process's stages drawn as dots that pile up where work sits. This file shapes the
// Processes hub's own live counts (kernel/processstatus.ts) into dots; it counts nothing itself, so the picture and
// the card can never disagree. One scale for the whole process: each dot is the same number of items in every stage,
// stated in the legend. Overdue items are drawn first and highlighted, then items waiting on a person's decision.
// Dots moving along the joins between stages show which way work goes, not how fast: the hub has no rate, so the
// picture invents none. Pure: no React, no drawing.
import type { ProcessStatus, StageStatus } from './processstatus';

/** At most this many dots in one stage; past it, each dot stands for several items. */
export const FLOW_DOT_CAP = 48;

export interface FlowStage {
  id: string;
  label: string;
  /** a stage of a planned module, with its issue: drawn empty, not linked */
  coming?: number;
  /** what sits in the stage now, as the hub counts it; null where the stage has a note, not a count */
  count: number | null;
  unit: string;
  overdue: number;
  waiting: number;
  done?: boolean;
  /** where the process stands now */
  current: boolean;
  dots: number;
  overdueDots: number;
  waitingDots: number;
  /** the stage in words, the same facts the dots show */
  text: string;
}

export interface FlowModel {
  stages: FlowStage[];
  /** items one dot stands for, the same in every stage */
  perDot: number;
  legend: string;
  /** one sentence for a screen reader */
  summary: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** The stage in plain words, as the card states it. */
export function stageText(s: StageStatus): string {
  if (s.coming) return `coming, #${s.coming}`;
  const base = s.count != null ? `${s.count.toLocaleString('en-IN')} ${s.unit ?? ''}`.trim() : (s.note ?? (s.done === false ? 'not done yet' : s.done ? 'done' : 'no count; open the screen'));
  const extra = [s.count != null && s.note ? s.note : '', s.overdue ? `${s.overdue} overdue` : '', s.waiting ? `${s.waiting} waiting on a decision` : ''].filter(Boolean);
  return [base, ...extra].join(' · ');
}

/** The dots for one process, from its hub status. */
export function flowModel(st: ProcessStatus, cap = FLOW_DOT_CAP): FlowModel {
  const size = (s: StageStatus) => (s.coming ? 0 : Math.max(s.count ?? 0, s.overdue, s.waiting));
  const most = Math.max(0, ...st.stages.map(size));
  const perDot = Math.max(1, Math.ceil(most / Math.max(1, cap)));
  const dotsOf = (n: number) => (n > 0 ? Math.ceil(n / perDot) : 0);
  const stages: FlowStage[] = st.stages.map((s) => {
    const dots = dotsOf(size(s));
    const overdueDots = Math.min(dots, dotsOf(s.overdue));
    const waitingDots = Math.min(dots - overdueDots, dotsOf(s.waiting));
    return {
      id: s.id,
      label: s.label,
      ...(s.coming ? { coming: s.coming } : {}),
      count: s.coming ? null : (s.count ?? null),
      unit: s.unit ?? '',
      overdue: s.overdue,
      waiting: s.waiting,
      ...(s.done != null ? { done: s.done } : {}),
      current: st.current === s.id,
      dots,
      overdueDots,
      waitingDots,
      text: stageText(s),
    };
  });
  const legend = perDot === 1 ? 'Each dot is one item.' : `Each dot is up to ${perDot.toLocaleString('en-IN')} items.`;
  const live = stages.filter((s) => !s.coming);
  const busiest = [...live].sort((a, b) => (b.count ?? 0) - (a.count ?? 0))[0];
  const summary = [
    `${plural(live.length, 'live stage')}.`,
    busiest && (busiest.count ?? 0) > 0 ? `Most items sit in “${busiest.label}” (${busiest.text}).` : 'No stage holds items now.',
    st.overdue ? `${st.overdue} overdue.` : '',
    st.waiting ? `${plural(st.waiting, 'decision')} waiting.` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return { stages, perDot, legend, summary };
}

/** Kinds of particle, in the order the drawing's palette lists them. */
export const PARTICLE = { item: 0, waiting: 1, overdue: 2, stream: 3 } as const;
/** Floats per particle: ax, ay, bx, by, size, kind, phase, speed. */
export const PARTICLE_STRIDE = 8;

export interface StageBox {
  /** centre of the stage's pile and its half-width and half-height, in pixels */
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/** A small seeded random, so a stage's pile looks the same each time it is drawn. */
function rand(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The particles for a drawing: one per dot, piled in its stage's box (overdue first, then waiting, then the rest),
 * plus a few stream particles on each join between live stages. A pile particle stores its centre (ax, ay) and
 * its orbit (bx, by); a stream particle stores the two ends of its join. The shader moves them; with reduced motion
 * the drawing shows one still frame.
 */
export function particleField(model: FlowModel, boxes: readonly StageBox[], streamPerJoin = 6): Float32Array {
  const out: number[] = [];
  model.stages.forEach((s, i) => {
    const b = boxes[i];
    if (!b) return;
    const r = rand(0x9e37 + i * 7919 + s.dots);
    for (let d = 0; d < s.dots; d++) {
      const kind = d < s.overdueDots ? PARTICLE.overdue : d < s.overdueDots + s.waitingDots ? PARTICLE.waiting : PARTICLE.item;
      // sunflower spread: even, dense in the middle, never outside the box
      const f = Math.sqrt((d + 0.5) / Math.max(1, s.dots));
      const a = d * 2.39996 + r() * 0.3;
      const ox = Math.cos(a) * f * b.rx;
      const oy = Math.sin(a) * f * b.ry;
      const orbit = 2 + r() * 3;
      out.push(b.cx + ox, b.cy + oy, orbit, orbit * 0.8, kind === PARTICLE.item ? 4.2 : 5.4, kind, r(), 0.25 + r() * 0.5);
    }
  });
  for (let i = 0; i + 1 < model.stages.length; i++) {
    const a = model.stages[i];
    const z = model.stages[i + 1];
    const ba = boxes[i];
    const bz = boxes[i + 1];
    if (a.coming || z.coming || !ba || !bz) continue;
    for (let j = 0; j < streamPerJoin; j++) out.push(ba.cx + ba.rx, ba.cy, bz.cx - bz.rx, bz.cy, 2.4, PARTICLE.stream, j / streamPerJoin, 0.18);
  }
  return new Float32Array(out);
}

/** Where a particle is at time t (seconds): the one definition the 2D drawing uses and the shaders copy. */
export function particleAt(p: ArrayLike<number>, o: number, t: number): [number, number] {
  const ax = p[o],
    ay = p[o + 1],
    bx = p[o + 2],
    by = p[o + 3],
    kind = p[o + 5],
    phase = p[o + 6],
    speed = p[o + 7];
  if (kind === PARTICLE.stream) {
    const u = (phase + t * speed) % 1;
    return [ax + (bx - ax) * u, ay + (by - ay) * u + Math.sin(u * Math.PI * 2) * 2];
  }
  const ang = phase * 6.2832 + t * speed * (kind === PARTICLE.overdue ? 2 : 1);
  return [ax + Math.cos(ang) * bx, ay + Math.sin(ang * 1.3) * by];
}
