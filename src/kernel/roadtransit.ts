// Road transit time estimate (#459): how long a truck leg is likely to take, in parts, instead of distance at
// one fixed speed.
//
//   driving     km on each class of road (from the bundled road network, kernel/roads.ts `byClass`; km with no
//               class, or a straight-line estimate, at the "estimated" speed) at that class's speed
//   stops       a rest stop of `stopMin` minutes after every `stopEveryH` hours of driving
//   night rest  when switched on, a rest of `restH` hours after `maxDriveH` hours of driving since the last one
//   waiting     when the truck would reach its destination inside a city no-entry window entered for that place,
//               it waits until the window ends, and delivery is that much later
//
// Every figure is an admin-set assumption recorded as an event (ROAD_TRANSIT_SET; the defaults below stand until
// an admin replaces them, and are labelled assumptions wherever they are shown). No-entry windows are master
// data the team enters or imports (CITY_NO_ENTRY_SET): they are what the team has on record, never presented as
// current law, and each carries who entered it and when. A sample set exists for the sandbox only
// (SAMPLE_NO_ENTRY_WINDOWS, recorded only where the simulator may run, rule 6) and is labelled sample.
//
// This is an estimate (rules 9 and 10): it states its assumptions, carries a range (the same working at speeds
// `rangePct` faster and slower, waits and rests worked out again), and is never added to a measured time or to
// the twin's forecast, which learns from delivered history that already includes typical waits.
import { LOC } from './ref';

const H = 36e5;
const D = 864e5;
/** No-entry windows are kept in India time: the cities they are for are in India, which has one time zone. */
export const NO_ENTRY_OFFSET_MIN = 330;

export type RoadClassKey = 'motorway' | 'trunk' | 'primary' | 'secondary' | 'estimated';
export const ROAD_CLASSES: RoadClassKey[] = ['motorway', 'trunk', 'primary', 'secondary', 'estimated'];
export const ROAD_CLASS_LABEL: Record<RoadClassKey, string> = {
  motorway: 'Motorway',
  trunk: 'Trunk road',
  primary: 'Primary road',
  secondary: 'Secondary road',
  estimated: 'Road class not known (estimated km)',
};
/** Km on each class of road, as the road network reports them (`RoadRoute.byClass`). */
export type ByClassKm = Partial<Record<RoadClassKey, number>>;

export interface RoadTransitSettings {
  /** assumed average truck speed on each class of road, km/h */
  speedKmh: Record<RoadClassKey, number>;
  /** driving hours between rest stops */
  stopEveryH: number;
  /** minutes a rest stop takes */
  stopMin: number;
  /** the night rest option: after `maxDriveH` driving hours, rest `restH` hours */
  nightRest: { enabled: boolean; maxDriveH: number; restH: number };
  /** the range either side of the estimate, as a share of the speeds, % */
  rangePct: number;
}
/** Stated defaults: assumed Indian truck speeds and rests, not measured. An admin replaces them. */
export const DEFAULT_ROAD_TRANSIT: RoadTransitSettings = {
  speedKmh: { motorway: 55, trunk: 50, primary: 38, secondary: 28, estimated: 35 },
  stopEveryH: 4,
  stopMin: 30,
  nightRest: { enabled: true, maxDriveH: 10, restH: 8 },
  rangePct: 15,
};
const fin = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** What is wrong with a set of figures, in plain words; the screen refuses to save figures with any. */
export function roadTransitErrors(x: RoadTransitSettings): string[] {
  const out: string[] = [];
  if (!x || typeof x !== 'object') return ['The figures are empty.'];
  for (const c of ROAD_CLASSES) if (!fin(x.speedKmh?.[c], 5, 120)) out.push(`${ROAD_CLASS_LABEL[c]} speed: between 5 and 120 km/h.`);
  if (!fin(x.stopEveryH, 0.5, 12)) out.push('Hours of driving between stops: between 0.5 and 12.');
  if (!fin(x.stopMin, 0, 240)) out.push('Minutes a stop takes: between 0 and 240.');
  if (typeof x.nightRest?.enabled !== 'boolean') out.push('Say whether the night rest is on.');
  if (!fin(x.nightRest?.maxDriveH, 2, 16)) out.push('Driving hours before a night rest: between 2 and 16.');
  if (!fin(x.nightRest?.restH, 1, 16)) out.push('Hours a night rest takes: between 1 and 16.');
  if (!fin(x.rangePct, 0, 50)) out.push('Range either side, % of the speeds: between 0 and 50.');
  return out;
}

// ---------- vehicle sizes and no-entry windows ----------
export type VehicleSize = 'small' | 'medium' | 'large';
export const VEHICLE_SIZES: VehicleSize[] = ['small', 'medium', 'large'];
export const VEHICLE_SIZE_LABEL: Record<VehicleSize, string> = { small: 'Small (up to 2.5 t)', medium: 'Medium (up to 7 t)', large: 'Large (over 7 t)' };
/** A truck's size by its payload, matching the trip trucks (kernel/trips.ts). */
export const vehicleSizeForKg = (kg: number): VehicleSize => (kg <= 2500 ? 'small' : kg <= 7000 ? 'medium' : 'large');

export interface NoEntryWindow {
  id: string;
  /** the place the window is for, a place on record */
  placeId: string;
  /** days of the week it applies on, 0 = Sunday, in India time; the day the window starts */
  days: number[];
  /** minutes after midnight, India time, when entry stops */
  startMin: number;
  /** minutes after midnight when entry opens again; earlier than the start means it runs past midnight */
  endMin: number;
  /** the vehicle sizes it applies to; empty means every size */
  sizes: VehicleSize[];
  /** a sample window, for the sandbox only: made up, not a city's rule */
  sample?: boolean;
  note?: string;
}
export interface NoEntryState extends NoEntryWindow {
  by: string;
  at: number;
  via: string;
}
export const DAY_LABEL = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const minuteText = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export function windowText(w: Pick<NoEntryWindow, 'days' | 'startMin' | 'endMin' | 'sizes' | 'sample'>): string {
  const days = w.days.length === 7 ? 'every day' : [...w.days].sort((a, b) => a - b).map((d) => DAY_LABEL[d]).join(', ');
  const sizes = w.sizes.length ? w.sizes.map((s) => VEHICLE_SIZE_LABEL[s].split(' (')[0].toLowerCase()).join(' and ') + ' vehicles' : 'all vehicles';
  return `${days}, ${minuteText(w.startMin)} to ${minuteText(w.endMin)} India time, ${sizes}${w.sample ? ' (sample, made up for the sandbox)' : ''}`;
}

export function noEntryErrors(w: NoEntryWindow): string[] {
  const out: string[] = [];
  if (!w || typeof w !== 'object') return ['The window is empty.'];
  if (!w.id || typeof w.id !== 'string' || w.id.length > 80) out.push('The window needs an id.');
  if (!w.placeId || !LOC[w.placeId]) out.push('Choose a known place the window is for.');
  if (!Array.isArray(w.days) || !w.days.length || w.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6) || new Set(w.days).size !== w.days.length) out.push('Choose the days it applies on.');
  if (!fin(w.startMin, 0, 1439) || !Number.isInteger(w.startMin)) out.push('Enter when entry stops, as a time of day.');
  if (!fin(w.endMin, 0, 1439) || !Number.isInteger(w.endMin)) out.push('Enter when entry opens again, as a time of day.');
  if (w.startMin === w.endMin) out.push('The window starts and ends at the same time: enter the hours entry is stopped.');
  if (!Array.isArray(w.sizes) || w.sizes.some((s) => !VEHICLE_SIZES.includes(s))) out.push('Choose the vehicle sizes it applies to, or all of them.');
  if (w.note != null && (typeof w.note !== 'string' || w.note.length > 200)) out.push('The note is at most 200 characters.');
  return out;
}

/**
 * Sample no-entry windows for the sandbox only: made-up hours for a few city places on record, so the wait can
 * be seen working. They are not any city's rule and must never be recorded in the live workspace; the screen
 * that offers them is gated on the sandbox (rule 6), and every window carries `sample: true`.
 */
export const SAMPLE_NO_ENTRY_WINDOWS: NoEntryWindow[] = [
  { id: 'sample-bom-am', placeId: 'BOM', days: [1, 2, 3, 4, 5, 6], startMin: 8 * 60, endMin: 11 * 60, sizes: ['medium', 'large'], sample: true, note: 'Sample for Mumbai, made up for the sandbox' },
  { id: 'sample-bom-pm', placeId: 'BOM', days: [1, 2, 3, 4, 5, 6], startMin: 17 * 60, endMin: 21 * 60, sizes: ['medium', 'large'], sample: true, note: 'Sample for Mumbai, made up for the sandbox' },
  { id: 'sample-del-day', placeId: 'DEL', days: [1, 2, 3, 4, 5, 6], startMin: 7 * 60, endMin: 11 * 60, sizes: ['large'], sample: true, note: 'Sample for Delhi, made up for the sandbox' },
  { id: 'sample-blr-day', placeId: 'BLR', days: [1, 2, 3, 4, 5], startMin: 8 * 60, endMin: 20 * 60, sizes: ['large'], sample: true, note: 'Sample for Bengaluru, made up for the sandbox' },
  { id: 'sample-maa-am', placeId: 'MAA', days: [1, 2, 3, 4, 5, 6], startMin: 8 * 60, endMin: 11 * 60, sizes: ['medium', 'large'], sample: true, note: 'Sample for Chennai, made up for the sandbox' },
];

// ---------- the projection ----------
export type RoadTransitEvent =
  | { type: 'ROAD_TRANSIT_SET'; settings: RoadTransitSettings }
  | { type: 'CITY_NO_ENTRY_SET'; windows: NoEntryWindow[]; removed?: string[]; via: string };
export interface RoadTransitState {
  settings: RoadTransitSettings;
  /** who set the figures, when; absent while the defaults stand */
  setBy?: string;
  setAt?: number;
  windows: Map<string, NoEntryState>;
}
type Ev = { type: string; actor: string; recordedAt: number };
/** The figures and windows from the event log: the latest valid entry wins, a removed window is gone. */
export function projectRoadTransit(events: Iterable<Ev>): RoadTransitState {
  const st: RoadTransitState = { settings: DEFAULT_ROAD_TRANSIT, windows: new Map() };
  for (const e of events) {
    if (e.type === 'ROAD_TRANSIT_SET') {
      const x = e as Ev & Partial<Extract<RoadTransitEvent, { type: 'ROAD_TRANSIT_SET' }>>;
      if (x.settings && !roadTransitErrors(x.settings).length) Object.assign(st, { settings: x.settings, setBy: e.actor, setAt: e.recordedAt });
    } else if (e.type === 'CITY_NO_ENTRY_SET') {
      const x = e as Ev & Partial<Extract<RoadTransitEvent, { type: 'CITY_NO_ENTRY_SET' }>>;
      for (const id of x.removed ?? []) st.windows.delete(id);
      for (const w of x.windows ?? []) if (w && !noEntryErrors(w).length) st.windows.set(w.id, { ...w, days: [...w.days], sizes: [...w.sizes], by: e.actor, at: e.recordedAt, via: String(x.via ?? 'Typed in').slice(0, 120) });
    }
  }
  return st;
}
let memo: { ev: readonly Ev[]; st: RoadTransitState } | null = null;
/** The projection, memoised on the event list, for screens that read it on every render. */
export function roadTransitOf(events: readonly Ev[]): RoadTransitState {
  if (memo?.ev !== events) memo = { ev: events, st: projectRoadTransit(events) };
  return memo.st;
}
/** The windows on record for one place and vehicle size. */
export const windowsFor = (st: Pick<RoadTransitState, 'windows'>, placeId: string, size?: VehicleSize): NoEntryState[] =>
  [...st.windows.values()].filter((w) => w.placeId === placeId && (!size || !w.sizes.length || w.sizes.includes(size)));

// ---------- waiting for a window to end ----------
/** When a truck reaching `placeId` at `at` may enter, given the windows that apply to it: `at` itself, or the
 *  end of the window it lands in (and of any window that follows straight on). */
export function entryAt(at: number, windows: Pick<NoEntryWindow, 'days' | 'startMin' | 'endMin'>[]): number {
  let t = at;
  for (let guard = 0; guard < 40; guard++) {
    const local = t + NO_ENTRY_OFFSET_MIN * 6e4;
    const day = Math.floor(local / D);
    const minute = Math.floor((local - day * D) / 6e4);
    const dow = new Date(day * D).getUTCDay();
    let until: number | null = null;
    for (const w of windows) {
      if (w.endMin > w.startMin) {
        if (w.days.includes(dow) && minute >= w.startMin && minute < w.endMin) until = Math.max(until ?? 0, (day * D + w.endMin * 6e4) - NO_ENTRY_OFFSET_MIN * 6e4);
      } else {
        // runs past midnight: started today, or started yesterday and still running
        if (w.days.includes(dow) && minute >= w.startMin) until = Math.max(until ?? 0, ((day + 1) * D + w.endMin * 6e4) - NO_ENTRY_OFFSET_MIN * 6e4);
        const yesterday = (dow + 6) % 7;
        if (w.days.includes(yesterday) && minute < w.endMin) until = Math.max(until ?? 0, (day * D + w.endMin * 6e4) - NO_ENTRY_OFFSET_MIN * 6e4);
      }
    }
    if (until == null || until <= t) return t;
    t = until;
  }
  return t;
}

// ---------- the estimate ----------
export interface TransitPart {
  key: 'driving' | 'stops' | 'night' | 'waiting';
  label: string;
  h: number;
  how: string;
}
export interface RoadTransitEstimate {
  /** always true: this is an estimate, never a measured time (rule 10) */
  estimate: true;
  departAt: number;
  /** when the truck reaches the place, before any no-entry wait */
  reachAt: number;
  /** when it may enter and deliver: reachAt plus the wait */
  arriveAt: number;
  km: number;
  drivingH: number;
  stopH: number;
  stops: number;
  nightRestH: number;
  nightRests: number;
  waitH: number;
  totalH: number;
  /** the total at speeds rangePct faster and slower, waits and rests worked out again */
  rangeH: [number, number];
  rangeArriveAt: [number, number];
  parts: TransitPart[];
  assumptions: string[];
  /** the windows that made it wait, by id */
  waitedFor: string[];
  /** driving since the last stop and night rest at arrival, for the next leg of a trip */
  endState: { sinceStopH: number; sinceNightH: number };
}
export interface RoadTransitInput {
  departAt: number;
  /** km by class of road; with none, `km` is taken at the estimated speed */
  byClass?: ByClassKm;
  km?: number;
  settings?: RoadTransitSettings;
  /** whether the figures are the stated defaults or an admin's, for the assumption wording */
  settingsAreDefaults?: boolean;
  /** the destination, for its no-entry windows */
  placeId?: string;
  /** windows on record (all of them, or the destination's); filtered by place and size here */
  windows?: NoEntryWindow[];
  vehicleKg?: number;
  vehicleSize?: VehicleSize;
  /** driving already done since the last stop / night rest, when this leg follows another */
  sinceStopH?: number;
  sinceNightH?: number;
}

interface Core {
  reachAt: number;
  arriveAt: number;
  drivingH: number;
  stopH: number;
  stops: number;
  nightRestH: number;
  nightRests: number;
  waitH: number;
  endState: { sinceStopH: number; sinceNightH: number };
}
function core(input: RoadTransitInput, set: RoadTransitSettings, speedScale: number, windows: NoEntryWindow[]): Core {
  const segments = ROAD_CLASSES.map((c) => ({ c, km: Math.max(0, input.byClass?.[c] ?? 0) })).filter((s) => s.km > 0);
  if (!segments.length && (input.km ?? 0) > 0) segments.push({ c: 'estimated', km: input.km! });
  let t = input.departAt;
  let drivingH = 0,
    stopH = 0,
    stops = 0,
    nightRestH = 0,
    nightRests = 0;
  let sinceStop = Math.max(0, input.sinceStopH ?? 0);
  let sinceNight = Math.max(0, input.sinceNightH ?? 0);
  const eps = 1e-9;
  for (const seg of segments) {
    let leftH = seg.km / (set.speedKmh[seg.c] * speedScale);
    while (leftH > eps) {
      const toStop = set.stopMin > 0 ? set.stopEveryH - sinceStop : Infinity;
      const toNight = set.nightRest.enabled ? set.nightRest.maxDriveH - sinceNight : Infinity;
      const allow = Math.min(toStop, toNight);
      if (allow <= eps) {
        // a rest is due before driving on; the night rest covers the short stop too
        if (toNight <= eps) {
          t += set.nightRest.restH * H;
          nightRestH += set.nightRest.restH;
          nightRests++;
          sinceNight = 0;
          sinceStop = 0;
        } else {
          t += (set.stopMin / 60) * H;
          stopH += set.stopMin / 60;
          stops++;
          sinceStop = 0;
        }
        continue;
      }
      const drive = Math.min(leftH, allow);
      t += drive * H;
      drivingH += drive;
      sinceStop += drive;
      sinceNight += drive;
      leftH -= drive;
      // no rest is taken at the exact moment of arrival: the loop ends with the driving
    }
  }
  const reachAt = t;
  const arriveAt = entryAt(reachAt, windows);
  return { reachAt, arriveAt, drivingH, stopH, stops, nightRestH, nightRests, waitH: (arriveAt - reachAt) / H, endState: { sinceStopH: sinceStop, sinceNightH: sinceNight } };
}

const r1 = (v: number) => Math.round(v * 10) / 10;
/** The road transit estimate for one leg, in parts, with its range and assumptions. */
export function estimateRoadTransit(input: RoadTransitInput): RoadTransitEstimate {
  const set = input.settings && !roadTransitErrors(input.settings).length ? input.settings : DEFAULT_ROAD_TRANSIT;
  const size = input.vehicleSize ?? (input.vehicleKg != null ? vehicleSizeForKg(input.vehicleKg) : undefined);
  const windows = (input.windows ?? []).filter(
    (w) => (!input.placeId || w.placeId === input.placeId) && (!size || !w.sizes.length || w.sizes.includes(size)) && Array.isArray(w.days) && w.days.length > 0 && w.startMin !== w.endMin,
  );
  const km = ROAD_CLASSES.reduce((a, c) => a + Math.max(0, input.byClass?.[c] ?? 0), 0) || Math.max(0, input.km ?? 0);
  const main = core(input, set, 1, windows);
  const fast = core(input, set, 1 + set.rangePct / 100, windows);
  const slow = core(input, set, Math.max(0.1, 1 - set.rangePct / 100), windows);
  const totalH = (main.arriveAt - input.departAt) / H;
  const byClassText = ROAD_CLASSES.filter((c) => (input.byClass?.[c] ?? 0) > 0)
    .map((c) => `${Math.round(input.byClass![c]!)} km ${ROAD_CLASS_LABEL[c].toLowerCase()} at ${set.speedKmh[c]} km/h`)
    .join(', ');
  const waitedFor = main.waitH > 0 ? windows.filter((w) => entryAt(main.reachAt, [w]) > main.reachAt).map((w) => w.id) : [];
  const sampleWait = windows.some((w) => w.sample && waitedFor.includes(w.id));
  const parts: TransitPart[] = [
    { key: 'driving', label: 'Driving', h: main.drivingH, how: byClassText || `${Math.round(km)} km at ${set.speedKmh.estimated} km/h (road class not known)` },
    { key: 'stops', label: 'Rest stops', h: main.stopH, how: main.stops ? `${main.stops} stop${main.stops === 1 ? '' : 's'} of ${set.stopMin} minutes, one every ${set.stopEveryH} driving hours` : `no stop due (one every ${set.stopEveryH} driving hours)` },
    {
      key: 'night',
      label: 'Night rest',
      h: main.nightRestH,
      how: !set.nightRest.enabled ? 'night rest is switched off in the figures' : main.nightRests ? `${main.nightRests} rest${main.nightRests === 1 ? '' : 's'} of ${set.nightRest.restH} hours, after ${set.nightRest.maxDriveH} driving hours` : `none due (after ${set.nightRest.maxDriveH} driving hours)`,
    },
    {
      key: 'waiting',
      label: 'Waiting for the entry window',
      h: main.waitH,
      how: main.waitH > 0 ? `reaches ${input.placeId ? (LOC[input.placeId]?.name ?? input.placeId) : 'the destination'} inside a no-entry window on record${sampleWait ? ' (a sample window, made up for the sandbox)' : ''} and waits for it to end` : windows.length ? 'reaches the destination outside the no-entry windows on record' : 'no no-entry window on record for the destination',
    },
  ];
  const assumptions = [
    `Estimate, not a measured time: speeds ${ROAD_CLASSES.map((c) => `${ROAD_CLASS_LABEL[c].split(' (')[0].toLowerCase()} ${set.speedKmh[c]}`).join(', ')} km/h, a ${set.stopMin}-minute stop every ${set.stopEveryH} driving hours${set.nightRest.enabled ? `, a ${set.nightRest.restH}-hour night rest after ${set.nightRest.maxDriveH} driving hours` : ', no night rest'} (${input.settingsAreDefaults === false ? 'figures an admin set' : 'stated defaults, assumptions an admin can replace'}).`,
    `Range ${r1((fast.arriveAt - input.departAt) / H)} to ${r1((slow.arriveAt - input.departAt) / H)} hours at speeds ${set.rangePct}% faster and slower, with stops, rests and any wait worked out again.`,
    windows.length
      ? `No-entry windows are what the team has entered for the destination${windows.some((w) => w.sample) ? ', including a sample window made up for the sandbox' : ''}; they are not a statement of current law, and a window nobody has entered is not allowed for.`
      : 'No no-entry window is on record for the destination, so none is allowed for; that is not a statement that entry is unrestricted.',
  ];
  return {
    estimate: true,
    departAt: input.departAt,
    reachAt: main.reachAt,
    arriveAt: main.arriveAt,
    km,
    drivingH: main.drivingH,
    stopH: main.stopH,
    stops: main.stops,
    nightRestH: main.nightRestH,
    nightRests: main.nightRests,
    waitH: main.waitH,
    totalH,
    rangeH: [(fast.arriveAt - input.departAt) / H, (slow.arriveAt - input.departAt) / H],
    rangeArriveAt: [fast.arriveAt, slow.arriveAt],
    parts,
    assumptions,
    waitedFor,
    endState: main.endState,
  };
}

// ---------- windows from a sheet (CSV pasted or read from a file) ----------
const DAY_WORDS: Record<string, number> = { sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6 };
function parseDays(s: string): number[] | null {
  const v = s.trim().toLowerCase();
  if (!v || v === 'all' || v === 'every day' || v === 'daily') return [0, 1, 2, 3, 4, 5, 6];
  const range = v.match(/^([a-z]+)\s*[-–]\s*([a-z]+)$/);
  if (range && DAY_WORDS[range[1]] != null && DAY_WORDS[range[2]] != null) {
    const out: number[] = [];
    for (let d = DAY_WORDS[range[1]]; ; d = (d + 1) % 7) {
      out.push(d);
      if (d === DAY_WORDS[range[2]] || out.length > 7) break;
    }
    return out;
  }
  const out: number[] = [];
  for (const part of v.split(/[\s,;]+/).filter(Boolean)) {
    const d = DAY_WORDS[part] ?? (/^[0-6]$/.test(part) ? Number(part) : null);
    if (d == null) return null;
    if (!out.includes(d)) out.push(d);
  }
  return out.length ? out : null;
}
function parseMinute(s: string): number | null {
  const m = s.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return null;
  let hh = Number(m[1]);
  const mm = Number(m[2] ?? 0);
  if (mm > 59) return null;
  if (m[3]) {
    if (hh < 1 || hh > 12) return null;
    hh = (hh % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  }
  return hh <= 23 ? hh * 60 + mm : null;
}
function parseSizes(s: string): VehicleSize[] | null {
  const v = s.trim().toLowerCase();
  if (!v || v === 'all' || v === 'every' || v === 'any') return [];
  const out: VehicleSize[] = [];
  for (const part of v.split(/[\s,;+]+/).filter(Boolean)) {
    if (!(VEHICLE_SIZES as string[]).includes(part)) return null;
    if (!out.includes(part as VehicleSize)) out.push(part as VehicleSize);
  }
  return out;
}
const placeFromText = (s: string): string | null => {
  const v = s.trim();
  if (LOC[v]) return v;
  const hit = Object.values(LOC).find((l) => l.name.toLowerCase() === v.toLowerCase() || l.code.toLowerCase() === v.toLowerCase());
  return hit?.id ?? null;
};
/**
 * No-entry windows from CSV text, one a row under a header: place, days, from, to, sizes[, note]. Days like
 * "Mon-Fri" or "Mon Wed Fri"; times like 08:00; sizes like "medium large" or "all". A row that cannot be read
 * is an error with its line number, never guessed.
 */
export function readNoEntryCsv(text: string): { windows: NoEntryWindow[]; errors: { row: number; msg: string }[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const windows: NoEntryWindow[] = [];
  const errors: { row: number; msg: string }[] = [];
  if (!lines.length) return { windows, errors: [{ row: 1, msg: 'Nothing to import.' }] };
  const head = lines[0].toLowerCase();
  const start = /place|days|from/.test(head) ? 1 : 0;
  for (let i = start; i < lines.length; i++) {
    const row = i + 1;
    const cells = lines[i].split(',').map((c) => c.trim());
    // days and sizes may themselves hold spaces but not commas in this format; a note may hold commas
    const [place, days, from, to, sizes, ...note] = cells;
    const placeId = place ? placeFromText(place) : null;
    const d = days ? parseDays(days) : null;
    const startMin = from ? parseMinute(from) : null;
    const endMin = to ? parseMinute(to) : null;
    const sz = sizes == null ? [] : parseSizes(sizes);
    const err: string[] = [];
    if (!placeId) err.push(`unknown place "${place ?? ''}" (use a place on record, by id or name)`);
    if (!d) err.push(`days "${days ?? ''}" not read (like Mon-Fri or Mon Wed Fri)`);
    if (startMin == null) err.push(`from "${from ?? ''}" is not a time like 08:00`);
    if (endMin == null) err.push(`to "${to ?? ''}" is not a time like 11:00`);
    if (sz == null) err.push(`sizes "${sizes}" not read (small, medium, large, or all)`);
    if (err.length || !placeId || !d || startMin == null || endMin == null || sz == null) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const w: NoEntryWindow = {
      id: `ne-${placeId.toLowerCase()}-${d.join('')}-${startMin}-${endMin}-${sz.join('-') || 'all'}`,
      placeId,
      days: d,
      startMin,
      endMin,
      sizes: sz,
      ...(note.length ? { note: note.join(', ').slice(0, 200) } : {}),
    };
    const bad = noEntryErrors(w);
    if (bad.length) errors.push(...bad.map((msg) => ({ row, msg })));
    else if (windows.some((x) => x.id === w.id)) errors.push({ row, msg: 'the same window twice' });
    else windows.push(w);
  }
  return { windows, errors };
}
export const NO_ENTRY_CSV_EXAMPLE = 'place,days,from,to,sizes,note\nBOM,Mon-Sat,08:00,11:00,medium large,entered from the transport desk note';
