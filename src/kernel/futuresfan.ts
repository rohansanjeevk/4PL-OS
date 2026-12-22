// The twin's futures for one shipment drawn as a fan (#834). Pure shaping of what runTwin already returns: the
// delay at delivery at every 5% of the simulated futures (Quant.grid), the chance of a late delivery, and the levers
// still open on the shipment (mitigate.ts). Nothing here simulates; a lever is priced by rerunning the twin
// (work/tasks.ts `twinShip`), and the costs of levers are the assumptions stated in mitigate.ts.
import type { Quant } from './twin';
import type { ShipmentState } from './types';
import { LEVER, type Candidate, type LeverKind } from './mitigate';

const H = 36e5,
  D = 864e5;

export interface FanPath {
  /** share of futures delivered by this one, 0 to 1 in 5% steps */
  q: number;
  /** delay at delivery against plan, hours */
  delayH: number;
  /** when it is delivered */
  at: number;
  late: boolean;
}
export interface Fan {
  now: number;
  /** delay at the last reported step, where every path starts */
  startH: number;
  plannedEta: number;
  /** the late allowance for this shipment, hours past plan */
  lateH: number;
  /** 21 paths, one per 5% of the futures */
  paths: FanPath[];
  median: FanPath;
  /** 80% of futures between these (the 10% and 90% paths) */
  lo: FanPath;
  hi: FanPath;
  pLate: number;
  /** share of futures delivered on each day, from the 5% steps */
  days: { day: number; share: number }[];
}

/** Delay at the last reported milestone, hours: where the twin starts each future (as runTwin does). */
export function standsAtH(s: Pick<ShipmentState, 'legs'>): number {
  let at = 0;
  for (const l of s.legs) for (const m of l.milestones) if (m.act != null) at = (m.act - m.plannedAt) / H;
  return at;
}

const dayOf = (t: number) => Math.floor(t / D) * D;

/** Spread the 5% between neighbouring paths across the days they span, so the shares add up to 100%. */
export function dayShares(paths: FanPath[]): { day: number; share: number }[] {
  const m = new Map<number, number>();
  const add = (d: number, v: number) => m.set(d, (m.get(d) ?? 0) + v);
  for (let i = 0; i + 1 < paths.length; i++) {
    const a = paths[i].at,
      b = paths[i + 1].at,
      w = paths[i + 1].q - paths[i].q;
    if (b - a < 1) {
      add(dayOf(a), w);
      continue;
    }
    for (let d = dayOf(a); d < b; d += D) {
      const over = Math.min(b, d + D) - Math.max(a, d);
      if (over > 0) add(d, (w * over) / (b - a));
    }
  }
  return [...m.entries()].sort((x, y) => x[0] - y[0]).map(([day, share]) => ({ day, share }));
}

export function fanOf(q: Quant, o: { now: number; plannedEta: number; startH: number; lateH: number }): Fan {
  const paths = q.grid.map((d, i) => ({ q: i / (q.grid.length - 1), delayH: d, at: o.plannedEta + d * H, late: d > o.lateH }));
  const pick = (share: number) => paths[Math.round(share * (paths.length - 1))];
  return { now: o.now, startH: o.startH, plannedEta: o.plannedEta, lateH: o.lateH, paths, median: pick(0.5), lo: pick(0.1), hi: pick(0.9), pLate: q.pLate, days: dayShares(paths) };
}

export interface LeverStep {
  /** levers pulled at this step, cumulative */
  levers: { kind: LeverKind; legSeq: number }[];
  label: string;
  /** cost of the levers pulled, INR: the assumptions in mitigate.ts */
  costInr: number;
}

/** Slider positions: none, then each open lever added in turn, cheapest first. */
export function leverSteps(cands: Candidate[]): LeverStep[] {
  const sorted = [...cands].sort((a, b) => a.costInr - b.costInr || a.legSeq - b.legSeq);
  const out: LeverStep[] = [{ levers: [], label: 'No lever: as things stand', costInr: 0 }];
  let cost = 0;
  sorted.forEach((c, i) => {
    cost += c.costInr;
    out.push({ levers: sorted.slice(0, i + 1).map((x) => ({ kind: x.kind, legSeq: x.legSeq })), label: `${i ? '+ ' : ''}${LEVER[c.kind].label} at ${c.where}`, costInr: cost });
  });
  return out;
}

/** What the lever changes, in the twin's own terms. */
export function fanChange(ref: Fan, lever: Fan): { pLate: number; medianH: number; hiH: number } {
  return { pLate: lever.pLate - ref.pLate, medianH: lever.median.delayH - ref.median.delayH, hiH: lever.hi.delayH - ref.hi.delayH };
}

/** The paths drawn: 5% to 95%. The earliest and latest single futures are left off the picture (they stretch it
 *  for one future in twenty each); the table and the day shares still count them. */
export const shownPaths = (f: Fan) => f.paths.slice(1, -1);

/** The x range both fans need: now (or the planned delivery, if that has passed) to the latest path drawn and the late allowance, a little margin. */
export function fanSpan(...fans: (Fan | null | undefined)[]): { from: number; to: number } {
  const fs = fans.filter((f): f is Fan => !!f);
  const from = Math.min(...fs.map((f) => Math.min(f.now, f.plannedEta)));
  const to = Math.max(...fs.map((f) => Math.max(shownPaths(f).at(-1)!.at, f.plannedEta + f.lateH * H)));
  return { from, to: to + Math.max(6 * H, (to - from) * 0.04) };
}

/** Day shares inside the span, and the share of futures delivered after it. */
export function daysIn(f: Fan, span: { from: number; to: number }): { days: { day: number; share: number }[]; after: number } {
  const days = f.days.filter((d) => d.day < span.to);
  return { days, after: Math.max(0, 1 - days.reduce((a, d) => a + d.share, 0)) };
}
