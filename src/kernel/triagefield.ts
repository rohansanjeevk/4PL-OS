// The triage field (#1080): open exceptions placed by the time left on their clock and by what one more day would cost.
//
//   across   hours to the clock that is running (acknowledge while open, resolve once acknowledged), as `slaDue` has it;
//            past the clock is negative. The scale is logarithmic either side of now, so minutes and weeks both read
//   up       the lateness cost if the shipment lands one day later than it is now predicted to: its own cost of
//            lateness (kernel/lateness.ts) at the days it is already past its allowance plus one. An estimate. A
//            delivered shipment cannot lose another day, so it has none and sits on the bottom line
//   cause    the radar warning that raised two or more of them, as the list groups them (kernel/excgroups.ts)
// Pure: it writes nothing, and acting on a selection is the caller's, with the commands each exception already has.
import type { ExceptionState, ShipmentState } from './types';
import { groupExceptions } from './excgroups';
import { chargeFor, type LateCost } from './lateness';
import { slaDue } from './rules';
import { shipSla } from './sla';

const H = 3600_000;

/** Lateness cost if the shipment lands one day later than now predicted, INR; null once it is delivered. */
export function dayMoreInr(s: ShipmentState, lc: LateCost): number | null {
  if (s.actualDelivery != null) return null;
  return chargeFor(lc, Math.max(0, (s.driftH - shipSla(s).etaDriftH) / 24) + 1);
}

export interface FieldMark {
  x: ExceptionState;
  s: ShipmentState;
  leftH: number;
  stake: number | null;
  /** nothing agreed or entered for this client or site, so the flat figure stands in */
  assumed: boolean;
  cause?: string;
}
export interface FieldCause {
  id: string;
  title: string;
  ids: string[];
}
export interface Field {
  marks: FieldMark[];
  causes: FieldCause[];
  /** open exceptions left out to keep the field readable: those with the most time left */
  left: number;
}
export const FIELD_MAX = 500;

export function triageField(rows: ExceptionState[], ships: Map<string, ShipmentState>, costOf: (s: ShipmentState) => LateCost, now: number, max = FIELD_MAX): Field {
  const live = rows.filter((x) => (x.state === 'open' || x.state === 'acknowledged') && ships.has(x.shipmentId)).sort((a, b) => slaDue(a) - slaDue(b) || (a.id < b.id ? -1 : 1));
  const shown = live.slice(0, max);
  const causes: FieldCause[] = groupExceptions(shown).flatMap((r) => (r.kind === 'group' ? [{ id: r.group.incidentId, title: r.group.title, ids: r.group.members.map((m) => m.id) }] : []));
  const causeOf = new Map(causes.flatMap((c) => c.ids.map((id) => [id, c.id] as const)));
  const marks = shown.map((x): FieldMark => {
    const s = ships.get(x.shipmentId)!;
    const lc = costOf(s);
    return { x, s, leftH: (slaDue(x) - now) / H, stake: dayMoreInr(s, lc), assumed: lc.assumed, cause: causeOf.get(x.id) };
  });
  return { marks, causes: causes.sort((a, b) => b.ids.length - a.ids.length), left: live.length - shown.length };
}

/** What a selection has at stake: each shipment once, however many of its exceptions are in it. */
export function stakeOf(marks: FieldMark[]): { inr: number; ships: number; assumed: boolean } {
  const by = new Map(marks.map((m) => [m.s.id, m]));
  const xs = [...by.values()];
  return { inr: xs.reduce((a, m) => a + (m.stake ?? 0), 0), ships: xs.length, assumed: xs.some((m) => m.stake != null && m.assumed) };
}

// ---------------- placing ----------------
export interface Box {
  w: number;
  h: number;
  l: number;
  r: number;
  t: number;
  b: number;
}
export interface Placed {
  m: FieldMark;
  px: number;
  py: number;
}
export interface FieldLayout {
  pts: Placed[];
  nowX: number;
  xTicks: { h: number; px: number }[];
  yTicks: { inr: number; py: number }[];
  /** the line for exceptions with nothing more at stake, when there are any */
  noneY: number | null;
}
const slog = (h: number) => Math.sign(h) * Math.log1p(Math.abs(h));
const X_TICKS = [1, 6, 24, 72, 168, 336, 720, 2160];
const GAP = 40;

/** Positions in pixels. Marks that would cover each other are nudged apart, at most a few marks' width. */
export function layoutField(marks: FieldMark[], box: Box, r = 5): FieldLayout {
  const lefts = marks.map((m) => m.leftH);
  const lo = slog(Math.min(-2, ...lefts)),
    hi = slog(Math.max(6, ...lefts));
  const inset = Math.min(32, (box.w - box.l - box.r) * 0.06); // room at both ends for marks nudged off the last one
  const X = (h: number) => box.l + inset + ((slog(h) - lo) / (hi - lo)) * (box.w - box.l - box.r - 2 * inset);
  const hasNone = marks.some((m) => !m.stake);
  const costs = marks.flatMap((m) => (m.stake ? [m.stake] : []));
  const bottom = box.h - box.b - (hasNone ? 44 : 0);
  const cLo = Math.log(costs.length ? Math.min(...costs) / 1.5 : 1000),
    cHi = Math.log(costs.length ? Math.max(...costs) * 1.4 : 100000);
  const Y = (v: number) => bottom - ((Math.log(v) - cLo) / Math.max(1e-6, cHi - cLo)) * (bottom - box.t);
  const noneY = hasNone ? box.h - box.b - r - 3 : null;

  // a grid of what is placed, so each mark looks only at its neighbours
  const d = r * 2 + 1.5;
  const cell = new Map<string, Placed[]>();
  const key = (x: number, y: number) => `${Math.floor(x / d)}|${Math.floor(y / d)}`;
  const free = (x: number, y: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const p of cell.get(key(x + i * d, y + j * d)) ?? []) if ((p.px - x) ** 2 + (p.py - y) ** 2 < d * d - 0.5) return false;
    return true;
  };
  const clampX = (x: number) => Math.min(box.w - box.r - r, Math.max(box.l + r, x));
  const pts = marks.map((m): Placed => {
    const x0 = clampX(X(m.leftH)),
      y0 = m.stake ? Y(m.stake) : noneY!;
    let at = { px: x0, py: m.stake ? Math.min(bottom - r, Math.max(box.t + r, y0)) : y0 };
    search: for (let ring = 0; ring <= 7; ring++) {
      // around the place for a mark with a cost; along the bottom line, three deep, for one without
      const spots = m.stake
        ? Array.from({ length: ring ? ring * 6 : 1 }, (_, i, n = ring ? ring * 6 : 1) => {
            const a = Math.PI / 2 + (i / n) * 2 * Math.PI;
            return [Math.cos(a) * ring * d, -Math.sin(a) * ring * d];
          })
        : [0, 1, 2].flatMap((row) => (ring ? [[-ring * d, -row * d], [ring * d, -row * d]] : [[0, -row * d]]));
      for (const [dx, dy] of spots) {
        const px = clampX(x0 + dx),
          py = m.stake ? Math.min(bottom - r, Math.max(box.t + r, y0 + dy)) : y0 + dy;
        if (free(px, py)) {
          at = { px, py };
          break search;
        }
      }
    }
    const p = { m, ...at };
    const k = key(p.px, p.py);
    const c = cell.get(k);
    if (c) c.push(p);
    else cell.set(k, [p]);
    return p;
  });

  const nowX = X(0);
  const xTicks: { h: number; px: number }[] = [];
  for (const sign of [-1, 1]) {
    let last = nowX;
    for (const t of X_TICKS) {
      const px = X(sign * t);
      if (px < box.l + 8 || px > box.w - box.r - 4) break;
      if (Math.abs(px - last) < GAP) continue;
      xTicks.push({ h: sign * t, px });
      last = px;
    }
  }
  const yTicks: { inr: number; py: number }[] = [];
  if (costs.length)
    for (let e = 2; e < 10; e++)
      for (const f of [1, 2, 5]) {
        const v = f * 10 ** e;
        if (Math.log(v) < cLo || Math.log(v) > cHi) continue;
        const py = Y(v);
        if (!yTicks.length || yTicks[yTicks.length - 1].py - py >= 26) yTicks.push({ inr: v, py });
      }
  return { pts, nowX, xTicks: xTicks.sort((a, b) => a.h - b.h), yTicks, noneY };
}

/** The next mark in a direction, for the arrow keys: the nearest one, leaning towards straight ahead. */
export function nextMark(pts: Placed[], from: string | null, dir: 'left' | 'right' | 'up' | 'down'): string | null {
  const c = pts.find((p) => p.m.x.id === from);
  if (!c) return pts[0]?.m.x.id ?? null;
  let best: string | null = null,
    score = Infinity;
  for (const p of pts) {
    if (p === c) continue;
    const dx = p.px - c.px,
      dy = p.py - c.py;
    const ahead = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
    const aside = Math.abs(dir === 'left' || dir === 'right' ? dy : dx);
    if (ahead < 0.5) continue;
    const v = ahead + aside * 2;
    if (v < score) ((score = v), (best = p.m.x.id));
  }
  return best ?? from;
}

/** The marks inside a dragged rectangle. */
export function marksIn(pts: Placed[], a: { x: number; y: number }, b: { x: number; y: number }): string[] {
  const x0 = Math.min(a.x, b.x),
    x1 = Math.max(a.x, b.x),
    y0 = Math.min(a.y, b.y),
    y1 = Math.max(a.y, b.y);
  return pts.filter((p) => p.px >= x0 && p.px <= x1 && p.py >= y0 && p.py <= y1).map((p) => p.m.x.id);
}
