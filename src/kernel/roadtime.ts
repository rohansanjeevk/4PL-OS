// Road transit time for trucks (#459): driving by class of road, rest stops, an optional night rest and city no-entry
// hours. Every figure here is an estimate and says so (rules 9 and 10); the parts are kept apart so a screen shows
// driving, stops and rest, and waiting for an entry window side by side.
//
//   driving      km on each class of road (from the routed route, kernel/roads.ts) at a truck speed per class. The
//                speeds are admin-set (ROAD_TIMING_SET); until then the defaults below, assumptions for loaded Indian
//                trucks, not measurements. Km not on the network (the snapped ends, or a whole estimated trip) are
//                driven at the "off the main roads" speed
//   stops        a stop of `stopMin` after every `driveH` hours of driving; a delivery stop counts as a break
//   night rest   optional: no driving between `nightFrom` and `nightTo` (India time); the truck waits
//   no entry     a city's hours when trucks of some sizes may not enter (NO_ENTRY_SET), per place or within a radius
//                of a centre, by weekday, entered or imported by the team with a source and the day it was checked,
//                never presented as current law. A truck arriving inside one waits at the city edge until it ends.
//                Sample windows (sample: true) exist in the sandbox only and are ignored in Live
//   sizes        a truck's size from its payload, as a stand-in for the gross weight the rules use: light up to 3.5 t,
//                medium up to 10 t, heavy above
//
// Pure and plain-data, so it runs in the trip planner's background worker.
import { CLASS_NAMES } from './roadclasses';
import { dateFormat } from './intl';
import type { FamilyId } from './eventfamily';

export type RoadClass = (typeof CLASS_NAMES)[number];
export type ByClass = Partial<Record<RoadClass | 'estimated', number>>;
export interface RoadTiming {
  /** truck driving speed per class of road, km/h; `estimated` is for km off the main roads */
  kmh: Record<RoadClass | 'estimated', number>;
  /** hours of driving before a stop */
  driveH: number;
  stopMin: number;
  nightRest: boolean;
  /** hours of the day in India, 0-23 */
  nightFrom: number;
  nightTo: number;
}
/** Starting figures: assumptions for loaded trucks on Indian roads, not measurements. An admin changes them. */
export const DEFAULT_ROAD_TIMING: RoadTiming = { kmh: { motorway: 50, trunk: 42, primary: 32, secondary: 25, estimated: 25 }, driveH: 4, stopMin: 30, nightRest: false, nightFrom: 23, nightTo: 5 };

export type TruckSize = 'light' | 'medium' | 'heavy';
export const SIZE_LABEL: Record<TruckSize, string> = { light: 'light (up to 3.5 t)', medium: 'medium (3.5 to 10 t)', heavy: 'heavy (over 10 t)' };
export const truckSize = (payloadKg: number): TruckSize => (payloadKg <= 3500 ? 'light' : payloadKg <= 10000 ? 'medium' : 'heavy');

export interface NoEntry {
  id: string;
  city: string;
  /** place ids the window covers */
  places?: string[];
  /** or every place within `km` of a centre */
  lat?: number;
  lon?: number;
  km?: number;
  /** weekdays the window starts on, 1 = Monday … 7 = Sunday */
  days: number[];
  from: string; // HH:MM, local; a window ending before it starts runs past midnight
  to: string;
  vehicles: TruckSize[];
  tz?: string; // IANA, Asia/Kolkata when left out
  source: string;
  checkedAt: number;
  sample?: boolean;
}
export type RoadTimeEvent = { type: 'ROAD_TIMING_SET'; timing: RoadTiming } | { type: 'NO_ENTRY_SET'; window: NoEntry; removed?: boolean };

/** Security-pack family of each RoadTimeEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const ROAD_TIME_EVENT_FAMILY: Record<RoadTimeEvent['type'], FamilyId> = {
  ROAD_TIMING_SET: 'reference',
  NO_ENTRY_SET: 'reference',
};

const num = (x: unknown, lo: number, hi: number) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const hhmm = (s: unknown) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const minutesOf = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

export function timingErrors(t: RoadTiming): string[] {
  const e: string[] = [];
  for (const c of [...CLASS_NAMES, 'estimated'] as const) if (!num(t?.kmh?.[c], 5, 90)) e.push(`speed on ${c === 'estimated' ? 'roads off the network' : `${c} roads`} is not between 5 and 90 km/h`);
  if (!num(t?.driveH, 0.5, 12)) e.push('hours of driving before a stop is not between 0.5 and 12');
  if (!num(t?.stopMin, 0, 180)) e.push('a stop is not between 0 and 180 minutes');
  if (typeof t?.nightRest !== 'boolean') e.push('say whether trucks rest at night');
  if (!Number.isInteger(t?.nightFrom) || !num(t?.nightFrom, 0, 23) || !Number.isInteger(t?.nightTo) || !num(t?.nightTo, 0, 23) || t.nightFrom === t.nightTo) e.push('the night rest needs a start and an end hour, 0 to 23, not the same');
  return e;
}
export function noEntryErrors(w: NoEntry): string[] {
  const e: string[] = [];
  if (!w || typeof w.id !== 'string' || !/^[A-Za-z0-9._:#-]{1,80}$/.test(w.id)) e.push('a window needs an id');
  if (!w?.city?.trim() || w.city.length > 60) e.push('name the city, up to 60 characters');
  const byPlace = Array.isArray(w?.places) && w.places.length > 0;
  const byCircle = num(w?.lat, -90, 90) && num(w?.lon, -180, 180) && num(w?.km, 1, 100);
  if (!byPlace && !byCircle) e.push('give the places it covers, or a centre and a radius of 1 to 100 km');
  if (!Array.isArray(w?.days) || !w.days.length || w.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) e.push('give the days it holds, Monday to Sunday');
  if (!hhmm(w?.from) || !hhmm(w?.to) || w.from === w.to) e.push('give the hours as HH:MM, from and to, not the same');
  if (!Array.isArray(w?.vehicles) || !w.vehicles.length || w.vehicles.some((v) => !(v in SIZE_LABEL))) e.push('give the truck sizes it applies to');
  if (!w?.source?.trim() || w.source.length > 160) e.push('say where the rule comes from, up to 160 characters');
  if (!num(w?.checkedAt, 0, 8.64e15)) e.push('give the day it was checked');
  return e;
}

// ---------- projection ----------
type Ev = { type: string; recordedAt?: number };
export interface RoadTimeSettings {
  timing: RoadTiming;
  /** true while the defaults stand */
  assumed: boolean;
  windows: NoEntry[];
}
/** The timing and the no-entry windows from the log: the latest timing; windows latest per id, sample ones not in Live. */
export function projectRoadTime(events: Iterable<Ev>, opts: { live: boolean }): RoadTimeSettings {
  let timing: RoadTiming | null = null;
  const windows = new Map<string, NoEntry>();
  const list = [...events].filter((e) => e.type === 'ROAD_TIMING_SET' || e.type === 'NO_ENTRY_SET').sort((a, b) => (a.recordedAt ?? 0) - (b.recordedAt ?? 0));
  for (const e of list) {
    const x = e as Ev & Record<string, unknown>;
    if (x.type === 'ROAD_TIMING_SET') {
      const t = x.timing as RoadTiming;
      if (t && !timingErrors(t).length) timing = t;
    } else {
      const w = x.window as NoEntry;
      if (!w || typeof w.id !== 'string') continue;
      if (x.removed) windows.delete(w.id);
      else if (!noEntryErrors(w).length && !(opts.live && w.sample)) windows.set(w.id, w);
    }
  }
  return { timing: timing ?? DEFAULT_ROAD_TIMING, assumed: !timing, windows: [...windows.values()].sort((a, b) => a.city.localeCompare(b.city) || a.id.localeCompare(b.id)) };
}
let memo: { ev: unknown; live: boolean; s: RoadTimeSettings } | null = null;
export function roadTimeSettings(events: Ev[], live: boolean): RoadTimeSettings {
  if (memo?.ev !== events || memo.live !== live) memo = { ev: events, live, s: projectRoadTime(events, { live }) };
  return memo.s;
}

export type WindowQueue = TruckSize | 'sample' | 'all';

/** The city no-entry window list queue filter (#2016, part of #564): a truck-size queue is every window whose
 *  vehicles include that size, sample is the made-up practice windows, all is every window on file. Uses the
 *  same vehicles and sample facts each row states, so filter and rows never disagree. */
export function filterWindows<T extends Pick<NoEntry, 'sample' | 'vehicles'>>(list: readonly T[], queue: WindowQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'sample') return list.filter((w) => w.sample);
  return list.filter((w) => w.vehicles.includes(queue));
}

// ---------- local time ----------
const offsets = new Map<string, number>();
/** Minutes east of UTC for a zone at a moment (cached by the hour). */
function offsetMin(tz: string, ms: number): number {
  if (tz === 'Asia/Kolkata') return 330;
  const key = `${tz}|${Math.floor(ms / 36e5)}`;
  let v = offsets.get(key);
  if (v == null) {
    try {
      const p = Object.fromEntries(dateFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
      v = Math.round((Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 6e4) * 6e4) / 6e4);
    } catch {
      v = 330;
    }
    offsets.set(key, v);
  }
  return v;
}
/** Minute of the day and weekday (1 = Monday) at a moment in a zone. */
export function localAt(ms: number, tz = 'Asia/Kolkata'): { min: number; day: number } {
  const l = new Date(ms + offsetMin(tz, ms) * 6e4);
  return { min: l.getUTCHours() * 60 + l.getUTCMinutes(), day: ((l.getUTCDay() + 6) % 7) + 1 };
}

// ---------- the estimate ----------
export interface LegTime {
  /** when the truck reaches the city edge, before any wait for an entry window */
  reachAt: number;
  /** when it may deliver: after the wait */
  arriveAt: number;
  driveMin: number;
  stopMin: number; // rest stops on the way
  restMin: number; // night rest
  waitMin: number; // waiting for a no-entry window to end
  waitFor?: { city: string; until: number; id: string };
  /** hours driven since the last break, carried to the next leg */
  drivenH: number;
  /** the same time in the order it happens (#1078), for drawing it; adds up to the parts above */
  spans: RoadSpan[];
}
export interface RoadSpan {
  kind: 'drive' | 'stop' | 'rest' | 'wait';
  from: number;
  to: number;
}
const near = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const r = Math.PI / 180;
  const s = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(s));
};
/** The windows that cover a place for a truck size. */
export function windowsAt(windows: NoEntry[], place: { id: string; lat?: number; lon?: number }, size: TruckSize): NoEntry[] {
  return windows.filter((w) => w.vehicles.includes(size) && (w.places?.includes(place.id) || (w.km != null && w.lat != null && w.lon != null && place.lat != null && place.lon != null && near(place as { lat: number; lon: number }, { lat: w.lat, lon: w.lon }) <= w.km)));
}
/** When a window holding at `t` ends, or null when none holds. */
function blockedUntil(w: NoEntry, t: number): number | null {
  const { min, day } = localAt(t, w.tz);
  const f = minutesOf(w.from);
  const e = minutesOf(w.to);
  const prev = day === 1 ? 7 : day - 1;
  let left: number | null = null;
  if (f < e) {
    if (w.days.includes(day) && min >= f && min < e) left = e - min;
  } else if (w.days.includes(day) && min >= f) left = 1440 - min + e;
  else if (w.days.includes(prev) && min < e) left = e - min;
  return left == null ? null : t + left * 6e4;
}
/** The wait at a city edge for the windows that hold, following one into the next. */
export function noEntryWait(t: number, windows: NoEntry[]): { until: number; w: NoEntry } | null {
  let at = t;
  let last: NoEntry | null = null;
  for (let guard = 0; guard < 6; guard++) {
    let next: { until: number; w: NoEntry } | null = null;
    for (const w of windows) {
      const u = blockedUntil(w, at);
      if (u != null && (!next || u > next.until)) next = { until: u, w };
    }
    if (!next) break;
    at = next.until;
    last = next.w;
  }
  return last ? { until: at, w: last } : null;
}
/** When the windows hold between two moments, joined where they touch: the hours a city is closed to a truck (#1078). */
export function closedSpans(windows: NoEntry[], from: number, to: number): { from: number; to: number; city: string }[] {
  const out: { from: number; to: number; city: string }[] = [];
  for (const w of windows) {
    const f = minutesOf(w.from);
    const e = minutesOf(w.to);
    const len = (e > f ? e - f : 1440 - f + e) * 6e4;
    // local midnight of the day before `from`, then day by day: a window running past midnight can start the day before
    for (let d = from - localAt(from, w.tz).min * 6e4 - 864e5; d < to; d += 864e5) {
      const day = localAt(d + 432e5, w.tz).day;
      const a = d - (d % 6e4) + f * 6e4;
      if (w.days.includes(day) && a < to && a + len > from) out.push({ from: Math.max(from, a), to: Math.min(to, a + len), city: w.city });
    }
  }
  out.sort((a, b) => a.from - b.from || a.to - b.to);
  const joined: typeof out = [];
  for (const s of out) {
    const last = joined[joined.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else joined.push({ ...s });
  }
  return joined;
}
const nightLeft = (t: number, T: RoadTiming): number => {
  // minutes until the night rest ends when `t` is inside it, else 0
  const { min } = localAt(t);
  const f = T.nightFrom * 60;
  const e = T.nightTo * 60;
  const inside = f < e ? min >= f && min < e : min >= f || min < e;
  return inside ? (min >= f ? (f < e ? e - min : 1440 - min + e) : e - min) : 0;
};
const toNight = (t: number, T: RoadTiming): number => {
  const { min } = localAt(t);
  const f = T.nightFrom * 60;
  return min < f ? f - min : 1440 - min + f;
};

/** Driving minutes for km by class of road at the timing's speeds. */
export function drivingMin(byClass: ByClass, T: RoadTiming): number {
  let m = 0;
  for (const [c, km] of Object.entries(byClass)) if (km) m += (km / (T.kmh[c as RoadClass | 'estimated'] ?? T.kmh.estimated)) * 60;
  return m;
}

/** One leg: drive from `start` with rest stops and night rest, then wait at the destination for its no-entry hours. */
export function legTime(start: number, byClass: ByClass, T: RoadTiming, opts: { drivenH?: number; windows?: NoEntry[] } = {}): LegTime {
  let t = start;
  let left = drivingMin(byClass, T);
  const driveMin = left;
  let driven = (opts.drivenH ?? 0) * 60;
  let stopMin = 0;
  let restMin = 0;
  const spans: RoadSpan[] = [];
  const add = (kind: RoadSpan['kind'], from: number, to: number) => {
    const last = spans[spans.length - 1];
    if (last?.kind === kind && last.to === from) last.to = to;
    else if (to > from) spans.push({ kind, from, to });
  };
  for (let guard = 0; left > 1e-6 && guard < 400; guard++) {
    if (T.nightRest) {
      const r = nightLeft(t, T);
      if (r > 0) {
        add('rest', t, t + r * 6e4);
        t += r * 6e4;
        restMin += r;
        driven = 0;
        continue;
      }
    }
    let chunk = Math.min(left, Math.max(0, T.driveH * 60 - driven));
    if (T.nightRest) chunk = Math.min(chunk, toNight(t, T));
    if (chunk <= 1e-9) {
      add('stop', t, t + T.stopMin * 6e4);
      t += T.stopMin * 6e4;
      stopMin += T.stopMin;
      driven = 0;
      continue;
    }
    add('drive', t, t + chunk * 6e4);
    t += chunk * 6e4;
    left -= chunk;
    driven += chunk;
  }
  const reachAt = t;
  const wait = opts.windows?.length ? noEntryWait(t, opts.windows) : null;
  const arriveAt = wait ? wait.until : t;
  add('wait', reachAt, arriveAt);
  return { reachAt, arriveAt, driveMin, stopMin, restMin, waitMin: (arriveAt - reachAt) / 6e4, waitFor: wait ? { city: wait.w.city, until: wait.until, id: wait.w.id } : undefined, drivenH: driven / 60, spans };
}

const hm = (m: number) => {
  const r = Math.round(m);
  return r < 60 ? `${r} min` : `${Math.floor(r / 60)} h${r % 60 ? ` ${r % 60} min` : ''}`;
};
export const durationText = hm;
/** The parts of an estimate in words: "3 h 10 min driving, 30 min stops, 2 h waiting for Mumbai no-entry hours". */
export function partsText(p: { driveMin: number; stopMin: number; restMin: number; waitMin: number; waitFor?: { city: string } }): string {
  const out = [`${hm(p.driveMin)} driving`];
  if (p.stopMin > 0) out.push(`${hm(p.stopMin)} rest stops`);
  if (p.restMin > 0) out.push(`${hm(p.restMin)} night rest`);
  if (p.waitMin > 0) out.push(`${hm(p.waitMin)} waiting for ${p.waitFor?.city ?? 'the city'} no-entry hours`);
  return out.join(', ');
}
/** The assumptions behind the estimate, in words, for the screen and the plan. */
export function timingNote(T: RoadTiming, assumed: boolean, windows: number): string {
  return `Times are estimates: trucks at ${T.kmh.motorway}, ${T.kmh.trunk}, ${T.kmh.primary} and ${T.kmh.secondary} km/h on motorways, trunk, primary and secondary roads and ${T.kmh.estimated} km/h off them${assumed ? ' (assumed: no admin has set these yet)' : ' (set by an admin)'}, a ${T.stopMin}-minute stop every ${T.driveH} hours of driving${T.nightRest ? `, no driving from ${String(T.nightFrom).padStart(2, '0')}:00 to ${String(T.nightTo).padStart(2, '0')}:00` : ''}, and ${windows ? `${windows} city no-entry window${windows === 1 ? '' : 's'} on file` : 'no city no-entry hours on file'}`;
}

/** Sample no-entry windows for the sandbox (made up for practice, shaped like the city rules, not the rules). */
export function sampleNoEntry(now: number): NoEntry[] {
  const all = [1, 2, 3, 4, 5, 6, 7];
  const base = { source: 'Sample, made up for practice', checkedAt: now, sample: true } as const;
  return [
    { id: 'sample-mumbai', city: 'Mumbai (sample)', lat: 19.04, lon: 72.86, km: 22, days: all, from: '07:00', to: '23:00', vehicles: ['medium', 'heavy'], ...base },
    { id: 'sample-delhi', city: 'Delhi (sample)', lat: 28.63, lon: 77.22, km: 25, days: all, from: '07:00', to: '23:00', vehicles: ['medium', 'heavy'], ...base },
    { id: 'sample-bengaluru', city: 'Bengaluru (sample)', lat: 12.97, lon: 77.59, km: 18, days: [1, 2, 3, 4, 5, 6], from: '08:00', to: '11:00', vehicles: ['heavy'], ...base },
    { id: 'sample-bengaluru-pm', city: 'Bengaluru (sample)', lat: 12.97, lon: 77.59, km: 18, days: [1, 2, 3, 4, 5, 6], from: '17:00', to: '21:00', vehicles: ['heavy'], ...base },
    { id: 'sample-chennai', city: 'Chennai (sample)', lat: 13.08, lon: 80.27, km: 15, days: all, from: '08:00', to: '22:00', vehicles: ['heavy'], ...base },
    { id: 'sample-hyderabad', city: 'Hyderabad (sample)', lat: 17.39, lon: 78.49, km: 15, days: all, from: '08:00', to: '22:00', vehicles: ['medium', 'heavy'], ...base },
  ];
}
