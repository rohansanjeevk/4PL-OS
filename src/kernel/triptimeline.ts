// A trip plan's trucks on one clock (#1078): what each truck is doing from leaving to its last stop, and the hours the
// city ahead is closed to it. Only the plan's own times are used (trips.ts, roadtime.ts); nothing is timed again here.
import { closedSpans, truckSize, windowsAt, type RoadSpan } from './roadtime';
import type { Trip, TripPlan } from './trips';

export interface LineSpan {
  kind: RoadSpan['kind'] | 'serve';
  from: number;
  to: number;
  /** the stop this is on the way to, or at */
  stop: number;
}
export interface TripLine {
  start: number;
  end: number;
  spans: LineSpan[];
  /** while the truck heads for a stop: the hours that stop's city is closed to it */
  closed: { from: number; to: number; city: string; stop: number }[];
}
export function tripLine(t: Trip, settings: TripPlan['settings'], place: (id: string) => { lat: number; lon: number } | undefined): TripLine {
  const spans: LineSpan[] = [];
  const closed: TripLine['closed'] = [];
  const size = truckSize(t.truck.kg);
  let at = t.leaveAt;
  t.stops.forEach((s, i) => {
    // two drops at one place can keep the truck longer than one stop's minutes: it is at the stop until it drives on
    const from = s.parts?.spans?.[0]?.from ?? at;
    const prev = spans[spans.length - 1];
    if (prev?.kind === 'serve' && from > prev.to) prev.to = from;
    if (s.parts?.spans) for (const p of s.parts.spans) spans.push({ ...p, stop: i });
    else if (s.arriveAt > at) spans.push({ kind: 'drive', from: at, to: s.arriveAt, stop: i });
    const done = s.arriveAt + settings.serviceMin * 6e4;
    spans.push({ kind: 'serve', from: s.arriveAt, to: done, stop: i });
    const windows = windowsAt(settings.noEntry ?? [], { id: s.destination, ...place(s.destination) }, size);
    for (const c of closedSpans(windows, from, done)) closed.push({ ...c, stop: i });
    at = done;
  });
  return { start: t.leaveAt, end: at, spans, closed };
}

const H = 36e5;
/** Ticks at round local hours: at most `most` of them. */
export function hourTicks(from: number, to: number, most: number): { at: number; midnight: boolean }[] {
  const step = [1, 2, 3, 6, 12, 24, 48, 96, 168].find((h) => (to - from) / (h * H) <= most) ?? 336;
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const out: { at: number; midnight: boolean }[] = [];
  for (let i = 0; i < 2000; i++) {
    const x = new Date(d);
    x.setHours(i * step);
    if (+x > to) break;
    if (+x >= from) out.push({ at: +x, midnight: x.getHours() === 0 });
  }
  return out;
}
