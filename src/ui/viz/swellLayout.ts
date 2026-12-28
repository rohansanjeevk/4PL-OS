// The Waterline's shipment (#1506), where everything goes, with no drawing in it. The water is the time axis. The shipment
// floats at the present moment, and ahead of it the water rises over the days it could arrive: over the same equally likely
// arrivals the journey chart draws (kernel/journey.ts), each a float in the swell, so the height can be counted.
import { stackDots, type ArrivalDots, type JourneyModel } from '@/kernel/journey';

export interface SwellOpts {
  w: number;
  pad: number;
  air: number; // the most the water may rise
  now: number;
  planned: number; // delivery, as planned
  delivered: number | null;
}
export interface SwellLayout {
  lo: number;
  hi: number;
  x: (t: number) => number;
  /** the height of the water over its rest, one figure for each pixel across */
  rise: number[];
  floats: { x: number; up: number; r: number; late: boolean }[]; // `up`: the centre, over the water at rest
  nowX: number;
  cut: boolean; // the journey began before the picture does
}

const D = 24 * 3600_000;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export function layoutSwell(m: JourneyModel, dots: ArrivalDots | null, o: SwellOpts): SwellLayout {
  const first = Math.min(...m.steps.map((q) => Math.min(q.at, q.planned)));
  const last = Math.max(...m.steps.map((q) => q.at), o.planned, ...(dots ? [dots.times[dots.times.length - 1], dots.lateFrom] : []), ...(o.delivered == null ? [o.now] : []));
  // what is ahead gets the larger part: a long voyage behind would leave its arrival a few pixels
  let lo = o.delivered == null ? Math.max(first, o.now - (last - o.now) * 0.7) : first;
  let hi = last + (last - lo) * 0.05;
  if (hi - lo < D) {
    const mid = (hi + lo) / 2;
    lo = mid - D / 2;
    hi = mid + D / 2;
  }
  const x = (t: number) => o.pad + ((t - lo) / (hi - lo)) * (o.w - 2 * o.pad);
  const rise = new Array<number>(Math.max(1, Math.ceil(o.w) + 1)).fill(0);
  let floats: SwellLayout['floats'] = [];
  if (dots && o.delivered == null) {
    const st = stackDots(dots.times.map(x), o.air - 8, x(dots.lateFrom), 11, 4);
    const tall = new Map<number, number>();
    for (const p of st.at) tall.set(p.x, Math.max(tall.get(p.x) ?? 0, p.row + 1));
    // the water closes over each pile and falls away on both sides of it
    const reach = Math.max(14, st.d * 2.6);
    for (const [cx, n] of tall) {
      const top = n * st.d + 5;
      for (let i = Math.max(0, Math.floor(cx - st.d - reach)); i <= Math.min(rise.length - 1, Math.ceil(cx + st.d + reach)); i++) rise[i] = Math.max(rise[i], top * (1 - smooth((Math.abs(i - cx) - st.d * 0.7) / reach)));
    }
    floats = st.at.map((p, i) => ({ x: p.x, up: (p.row + 0.5) * st.d, r: st.d / 2 - 0.6, late: dots.times[i] > dots.lateFrom }));
  }
  return { lo, hi, x, rise, floats, nowX: x(o.now), cut: first < lo };
}

/** Labels on one line, left to right: one that would run into the one before it is left out, the last always stays. */
export function apart<T extends { x: number; w: number }>(marks: T[]): T[] {
  const s = [...marks].sort((a, b) => a.x - b.x);
  const out: T[] = [];
  for (const m of s) {
    const clear = (a: T) => m.x - a.x >= (a.w + m.w) / 2 + 8;
    if (!out.length || clear(out[out.length - 1])) out.push(m);
    else if (m === s[s.length - 1]) {
      while (out.length && !clear(out[out.length - 1])) out.pop();
      out.push(m);
    }
  }
  return out;
}
