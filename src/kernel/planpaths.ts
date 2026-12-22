// A recovery plan's options as paths to compare (#1080). Each path is a set of moves the trade-off (frontier.ts) picked
// and ran through the twin; here its futures become a total cost with a range and a chance of arriving on time, and the
// three assumptions under it can be moved without running the twin again:
//
//   late    what lateness costs, as a multiple of the terms used. Every term (per day, once, cap) moves together, so each
//           future's cost of lateness scales by exactly this
//   moves   what the moves cost, as a multiple of the assumed prices
//   works   the chance the moves come off as priced. When they do not, they are paid for and change nothing: the total is
//           the mix of the path's futures and those of doing nothing, on the same draws
// Total = the moves plus the cost of lateness. Both are estimates. Nothing here writes or orders anything.
import type { FrontierPoint } from './frontier';

export interface Assumptions {
  late: number;
  moves: number;
  works: number;
}
export const AS_PRICED: Assumptions = { late: 1, moves: 1, works: 1 };
export const LIMITS: Record<keyof Assumptions, { min: number; max: number; step: number }> = {
  late: { min: 0.1, max: 3, step: 0.1 },
  moves: { min: 0.5, max: 3, step: 0.1 },
  works: { min: 0, max: 1, step: 0.05 },
};

export interface PathView {
  lo: number; // 1 future in 10 costs less
  mid: number; // the mean of the futures
  hi: number; // 1 in 10 costs more
  moves: number;
  late: number; // expected late deliveries
  lateLo: number;
  lateHi: number;
  onTime: number; // mean share of the shipments that arrive within their allowance
}

/** A quantile of two sets of futures mixed with weights p and 1 − p. */
function mixQ(a: number[], b: number[], p: number, q: number): number {
  const xs = [...a.map((v) => ({ v, w: p / a.length })), ...b.map((v) => ({ v, w: (1 - p) / b.length }))].filter((x) => x.w > 0).sort((x, y) => x.v - y.v);
  let acc = 0;
  for (const x of xs) if ((acc += x.w) >= q - 1e-9) return x.v;
  return xs[xs.length - 1]?.v ?? 0;
}

export function pathView(p: FrontierPoint, nothing: FrontierPoint, ships: number, a: Assumptions): PathView {
  const moves = p.cost * a.moves;
  const mix = (x: number, y: number) => a.works * x + (1 - a.works) * y;
  const cost = (q: number) => moves + a.late * mixQ(p.runs?.cost ?? [p.exposure], nothing.runs?.cost ?? [nothing.exposure], a.works, q);
  const late = (q: number) => mixQ(p.runs?.late ?? [p.late], nothing.runs?.late ?? [nothing.late], a.works, q);
  const l = mix(p.late, nothing.late);
  return { lo: cost(0.1), mid: moves + a.late * mix(p.exposure, nothing.exposure), hi: cost(0.9), moves, late: l, lateLo: late(0.1), lateHi: late(0.9), onTime: ships ? 1 - l / ships : 1 };
}

const midOf = (p: FrontierPoint, nothing: FrontierPoint, a: Assumptions) => p.cost * a.moves + a.late * (a.works * p.exposure + (1 - a.works) * nothing.exposure);
const lowest = (pts: FrontierPoint[], nothing: FrontierPoint, a: Assumptions) => pts.reduce((best, p) => (midOf(p, nothing, a) < midOf(best, nothing, a) - 1e-6 ? p : best), pts[0]);

/** The paths worth comparing first: nothing, the room's plan, the lowest total and the fewest late within budget, and the fewest late at any price. */
export function mainPaths(pts: FrontierPoint[]): FrontierPoint[] {
  if (!pts.length) return [];
  const nothing = pts[0];
  const inside = pts.filter((p) => p.within);
  const few = (xs: FrontierPoint[]) => xs.reduce((b, p) => (p.late < b.late - 1e-9 ? p : b), xs[0] ?? nothing);
  const keep = new Set([nothing, pts.find((p) => p.chosen) ?? nothing, lowest(inside.length ? inside : pts, nothing, AS_PRICED), few(inside), few(pts)]);
  return pts.filter((p) => keep.has(p));
}

/** The path with the lowest expected total within the budget, under these assumptions. The first path is doing nothing. */
export const cheapestPath = (pts: FrontierPoint[], a: Assumptions) => {
  const inside = pts.filter((p) => p.within);
  return lowest(inside.length ? inside : pts, pts[0], a);
};

export interface Flip {
  at: number;
  below: FrontierPoint;
  above: FrontierPoint;
}
/** Where the lowest-cost path changes as one assumption moves across its range and the others stay put. Every total is a
 *  straight line in each assumption, so the changes are the crossings of those lines. */
export function flips(pts: FrontierPoint[], a: Assumptions, key: keyof Assumptions): Flip[] {
  const xs = pts.filter((p) => p.within);
  if (xs.length < 2) return [];
  const { min, max } = LIMITS[key];
  const nothing = pts[0];
  const at = (p: FrontierPoint, v: number) => midOf(p, nothing, { ...a, [key]: v });
  const cuts = new Set<number>();
  for (let i = 0; i < xs.length; i++)
    for (let j = i + 1; j < xs.length; j++) {
      const d0 = at(xs[i], min) - at(xs[j], min),
        d1 = at(xs[i], max) - at(xs[j], max);
      if (d0 * d1 < 0) cuts.add(min + ((max - min) * d0) / (d0 - d1));
    }
  const edges = [min, ...[...cuts].sort((x, y) => x - y), max];
  const out: Flip[] = [];
  let prev: FrontierPoint | null = null;
  for (let i = 0; i + 1 < edges.length; i++) {
    const w = lowest(xs, nothing, { ...a, [key]: (edges[i] + edges[i + 1]) / 2 });
    if (prev && w !== prev) out.push({ at: edges[i], below: prev, above: w });
    prev = w;
  }
  return out;
}
