// Engraved Ledger's shipment (#1506), with no drawing in it. One line up to the present, and from there one for each of the equally
// likely arrivals the journey chart draws. Each runs in a lane of its own to the moment it would arrive, earliest on top, so the
// ends make a stair and can be counted.
import type { ArrivalDots } from '@/kernel/journey';

export interface FanLine {
  x: number; // where it ends: its arrival, at its true place on the axis
  y: number;
  late: boolean;
  d: string;
}
export function fan(dots: Pick<ArrivalDots, 'times' | 'lateFrom'> | null, x: (t: number) => number, o: { from: number; y: number; top: number; bottom: number }): FanLine[] {
  if (!dots) return [];
  const n = dots.times.length;
  const gap = (o.bottom - o.top) / Math.max(1, n - 1);
  return dots.times.map((t, i) => {
    const end = Math.max(o.from, x(t));
    const y = o.top + i * gap;
    // it parts from the others as soon as there is room for the turn
    const turn = Math.min(64, (end - o.from) * 0.75);
    const at = (v: number) => v.toFixed(1);
    return { x: end, y, late: t > dots.lateFrom, d: `M${at(o.from)} ${at(o.y)}C${at(o.from + turn * 0.55)} ${at(o.y)} ${at(o.from + turn * 0.45)} ${at(y)} ${at(o.from + turn)} ${at(y)}H${at(end)}` };
  });
}
