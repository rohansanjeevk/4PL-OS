// One shipment as a journey on a time axis (#1075): every step against its plan, where time was lost, and what is
// still ahead. Pure and derived: nothing here is stored, and the screen in ui/Journey.tsx only draws it.
//
//   delay       a reported step's actual time minus its plan
//   time lost   between two reported steps, how much longer the stretch took than planned: the delay at the later
//               one minus the delay at the earlier one. The stretches add up to the delay at the last reported step.
//               Measured only: an expected step carries no time lost
//   running over  the next step has not been reported and its expected time (plan plus the delay so far) has passed.
//               Counted up to the present moment and kept apart from the measured losses
//   arrival     quantiles of the OS's own past errors for this mode this far ahead (conformal.ts, #245), added to the
//               predicted delivery. The same errors stand behind the 80% range. An estimate, and labelled as one
import type { LegState, MilestoneCode, Mode, ShipmentState } from './types';
import { predictedAt } from './projector';
import { primaryMode } from './analytics';
import { bucketOf, MIN_CAL, WINDOW, type CalErr } from './conformal';
import { shipSla } from './sla';

const H = 3600_000;
export const DOTS = 20;

export interface JourneyStep {
  key: string; // `${leg}:${code}`
  legSeq: number;
  mode: Mode;
  code: MilestoneCode;
  locationId: string;
  planned: number;
  /** when it happened, or when it is expected */
  at: number;
  reported: boolean;
  /** not reported although its expected time has passed */
  overdue: boolean;
  delayH: number;
  /** reported steps only: hours lost (positive) or made up (negative) since the reported step before it */
  lostH: number | null;
  since: MilestoneCode | null;
}
export interface JourneyLeg {
  seq: number;
  mode: Mode;
  from: string;
  to: string;
  status: LegState['status'];
  planFrom: number;
  planTo: number;
  start: number;
  end: number;
}
export interface JourneyModel {
  steps: JourneyStep[];
  legs: JourneyLeg[];
  /** the stretch that lost the most, when one lost an hour or more */
  worst: JourneyStep | null;
  /** the next step, running past the time it was expected */
  over: { step: JourneyStep; from: number; hours: number } | null;
}

export function journey(s: ShipmentState, now: number): JourneyModel {
  const steps: JourneyStep[] = [];
  let prev: JourneyStep | null = null;
  let over: JourneyModel['over'] = null;
  let floor = now; // an expected step is never drawn in the past, nor before the step ahead of it
  const lastReported = s.legs.flatMap((l) => l.milestones).reduce((a, m, i) => (m.act != null ? i : a), -1);
  let i = -1;
  for (const l of s.legs)
    for (const m of l.milestones) {
      i++;
      const base = { key: `${l.seq}:${m.code}`, legSeq: l.seq, mode: l.mode, code: m.code, locationId: m.locationId, planned: m.plannedAt };
      if (m.act != null) {
        const delayH = (m.act - m.plannedAt) / H;
        const st: JourneyStep = { ...base, at: m.act, reported: true, overdue: false, delayH, lostH: delayH - (prev?.delayH ?? 0), since: prev?.code ?? null };
        steps.push(st);
        prev = st;
        continue;
      }
      // a step with later ones reported is a gap in the data, not a wait: it keeps its place, and nothing is overdue
      const gap = i < lastReported;
      const due = m.est ?? m.plannedAt + (prev?.delayH ?? 0) * H;
      const at = gap ? predictedAt(s, m) : (floor = Math.max(floor, predictedAt(s, m)));
      const st: JourneyStep = { ...base, at, reported: false, overdue: !gap && due < now, delayH: (at - m.plannedAt) / H, lostH: null, since: null };
      steps.push(st);
      if (!gap && i === lastReported + 1 && now - due >= H) over = { step: st, from: Math.max(due, prev?.at ?? due), hours: (now - due) / H };
    }
  const legs = s.legs.flatMap((l): JourneyLeg[] => {
    const mine = steps.filter((x) => x.legSeq === l.seq);
    if (!mine.length) return [];
    return [{ seq: l.seq, mode: l.mode, from: l.from, to: l.to, status: l.status, planFrom: Math.min(...mine.map((x) => x.planned)), planTo: Math.max(...mine.map((x) => x.planned)), start: Math.min(...mine.map((x) => x.at)), end: Math.max(...mine.map((x) => x.at)) }];
  });
  const worst = steps.reduce<JourneyStep | null>((a, x) => (x.lostH != null && x.lostH >= 1 && x.lostH > (a?.lostH ?? 0) ? x : a), null);
  return { steps, legs, worst, over };
}

export interface ArrivalDots {
  /** DOTS equally likely arrival times, earliest first */
  times: number[];
  /** past predictions the times come from */
  n: number;
  from: 'bucket' | 'mode';
  /** the moment after which this shipment counts as late: its plan plus its own allowance (sla.ts) */
  lateFrom: number;
  late: number;
}
/** The arrival as equally likely times; null once delivered, or with too few past errors to say. */
export function arrivalDots(s: ShipmentState, errs: CalErr[], now: number, dots = DOTS): ArrivalDots | null {
  if (s.actualDelivery != null || !Number.isFinite(s.predictedEta)) return null;
  const mode = primaryMode(s);
  const pool = errs.filter((e) => e.mode === mode).sort((a, b) => a.deliveredAt - b.deliveredAt).slice(-WINDOW);
  const bucket = bucketOf(Math.max(0, (s.predictedEta - now) / H));
  const same = pool.filter((e) => e.bucket === bucket);
  const use = same.length >= MIN_CAL ? same : pool;
  // it has not arrived yet, so an error that would have it arrive before now is ruled out
  const at = use.map((e) => s.predictedEta + e.errH * H).filter((t) => t > now).sort((a, b) => a - b);
  if (at.length < MIN_CAL) return null;
  const times = Array.from({ length: dots }, (_, i) => at[Math.min(at.length - 1, Math.floor(((i + 0.5) / dots) * at.length))]);
  const lateFrom = s.plannedEta + shipSla(s).etaDriftH * H;
  return { times, n: at.length, from: use === same ? 'bucket' : 'mode', lateFrom, late: times.filter((t) => t > lateFrom).length };
}

/** The chance of arriving late in words. Never "none" or "certain": twenty dots cannot say either. */
export const lateChance = (a: Pick<ArrivalDots, 'late'>): string => (a.late === 0 ? `under 1 in ${DOTS}` : a.late === DOTS ? `over ${DOTS - 1} in ${DOTS}` : `about ${a.late} in ${DOTS}`);

/** Dots stacked over a line: each column is one dot wide. Shrinks the dot until the tallest stack fits. With a `wall`
 *  no dot crosses it: those before it stay on its left and the rest on its right, moved by half a dot at most. */
export function stackDots(xs: number[], maxH: number, wall = Infinity, big = 8, small = 3): { d: number; at: { x: number; row: number }[]; rows: number } {
  let d = big;
  for (;;) {
    const at: { x: number; row: number }[] = [];
    let col = -Infinity;
    let row = 0;
    let past = false;
    for (const x0 of xs) {
      const crossed = x0 > wall;
      const x = crossed ? Math.max(x0, wall + d / 2) : Math.min(x0, wall - d / 2);
      if (x - col >= d || crossed !== past) [col, row] = [x, 0];
      else row++;
      past = crossed;
      at.push({ x: col, row });
    }
    const rows = at.reduce((a, p) => Math.max(a, p.row + 1), 0);
    if (rows * d <= maxH || d <= small) return { d, at, rows };
    d -= 0.5;
  }
}

/** Marks on one line closer than `gap` pixels are drawn as one. */
export function cluster<T extends { x: number }>(marks: T[], gap: number): { x: number; items: T[] }[] {
  const out: { x: number; items: T[] }[] = [];
  for (const m of [...marks].sort((a, b) => a.x - b.x)) {
    const last = out[out.length - 1];
    if (last && m.x - last.x < gap) last.items.push(m);
    else out.push({ x: m.x, items: [m] });
  }
  return out;
}
