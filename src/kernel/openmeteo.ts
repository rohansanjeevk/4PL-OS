// Open-Meteo as a forecast source for weather warnings (#425), the pure parts. The scheduled worker does the fetching
// (server/weather); the page never calls Open-Meteo, it only links there to credit it.
//
// The free plan is for NON-COMMERCIAL USE ONLY (https://open-meteo.com/en/terms): under 10,000 calls a day. The owner
// chose it while the business is not yet commercial; before any commercial use it must move to a paid plan or another
// source. An admin can switch it off, and turning on "this team uses 4PL OS commercially" stops it too.
//
//   points      the team's sites and ports, and points every ~100 km along each road leg in flight (straight line),
//               merged on a 0.2 degree grid. Only rounded coordinates go to Open-Meteo: no names, no team.
//   cadence     one fetch every 3 hours for all teams together, at most 2,000 locations a day (each location counted
//               as one call), from WEATHER_FEED_RUN events in the log; a limit answer stops the pass with a note
//   warnings    a day whose forecast rain reaches a threshold becomes a WEATHER_WARNING_SET with via 'open-meteo':
//               64.5, 115.6 and 204.5 mm a day by default (IMD's heavy, very heavy and extremely heavy), yellow,
//               orange and red. Marked as forecast-derived, not an official warning. Each warning's id is fixed by
//               its grid cell and day, so a later forecast updates it; a point fetched again and now under the
//               threshold has its warning withdrawn.
import { hash } from './ids';
import { LOC } from './ref';
import type { WarningEntry, WeatherLevel, WeatherWarning } from './weather';
import type { FamilyId } from './eventfamily';
import type { FamilyId } from './eventfamily';

const H = 36e5,
  D = 864e5;

export const FEED_ID = 'open-meteo';
export const FEED_NAME = 'Open-Meteo (free plan, non-commercial use only)';
export const CREDIT = { text: 'Weather data by Open-Meteo.com', href: 'https://open-meteo.com/' };
export const SOURCE_TEXT = 'Open-Meteo forecast (not an official warning)';

export interface FeedThresholds {
  /** forecast rain in a day, mm, for each level */
  yellowMm: number;
  orangeMm: number;
  redMm: number;
}
export const DEFAULT_THRESHOLDS: FeedThresholds = { yellowMm: 64.5, orangeMm: 115.6, redMm: 204.5 };
export interface FeedPolicy {
  everyH: number;
  maxPerDay: number;
  /** most points in one fetch */
  maxPoints: number;
}
export const DEFAULT_POLICY: FeedPolicy = { everyH: 3, maxPerDay: 2000, maxPoints: 250 };
export const GRID_DEG = 0.2;
export const ROAD_STEP_KM = 100;
export const AREA_KM = 30;
export const FORECAST_DAYS = 7;

export type FeedEvent =
  /** an admin's switches and thresholds; a field left out keeps its value */
  | { type: 'WEATHER_FEED_SET'; on?: boolean; commercial?: boolean; thresholds?: Partial<FeedThresholds> }
  /** the worker fetched forecasts: when, for how many locations, and why it stopped if it did */
  | { type: 'WEATHER_FEED_RUN'; at: number; locations: number; note?: string };

export const OPENMETEO_EVENT_FAMILY: Record<FeedEvent['type'], FamilyId> = {
  WEATHER_FEED_SET: 'radar', WEATHER_FEED_RUN: 'radar',
};

export interface FeedSettings {
  on: boolean;
  commercial: boolean;
  thresholds: FeedThresholds;
  runs: { at: number; locations: number; note?: string }[];
}
const okMm = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 2000;

/** The switches, thresholds and fetches on record. On by default (the owner's choice, 19 Dec); commercial use off. */
export function projectFeed(events: Iterable<{ type: string }>): FeedSettings {
  const st: FeedSettings = { on: true, commercial: false, thresholds: { ...DEFAULT_THRESHOLDS }, runs: [] };
  for (const e of events) {
    if (e.type === 'WEATHER_FEED_SET') {
      const x = e as unknown as Extract<FeedEvent, { type: 'WEATHER_FEED_SET' }>;
      if (typeof x.on === 'boolean') st.on = x.on;
      if (typeof x.commercial === 'boolean') st.commercial = x.commercial;
      const t = { ...st.thresholds };
      for (const k of ['yellowMm', 'orangeMm', 'redMm'] as const) if (okMm(x.thresholds?.[k])) t[k] = x.thresholds![k]!;
      if (t.yellowMm < t.orangeMm && t.orangeMm < t.redMm) st.thresholds = t;
    } else if (e.type === 'WEATHER_FEED_RUN') {
      const x = e as unknown as Extract<FeedEvent, { type: 'WEATHER_FEED_RUN' }>;
      if (Number.isFinite(x.at) && Number.isFinite(x.locations) && x.locations >= 0) st.runs.push({ at: x.at, locations: x.locations, note: x.note });
    }
  }
  return st;
}

/** Why the feed is not fetching for this team, in plain words; null when it may. */
export function feedOff(st: Pick<FeedSettings, 'on' | 'commercial'>): string | null {
  if (st.commercial) return 'This team uses 4PL OS commercially: the free Open-Meteo plan is for non-commercial use only, so it is stopped. A paid plan or another source is needed.';
  if (!st.on) return 'Switched off by an admin.';
  return null;
}

/** Whether a fetch is due, and how many locations it may ask for, from the fetches in every team's log. */
export function fetchDue(runs: { at: number; locations: number }[], now: number, p: FeedPolicy = DEFAULT_POLICY): { go: boolean; allowance: number; note?: string } {
  const last = runs.reduce((a, r) => Math.max(a, r.at), 0);
  if (last && now - last < p.everyH * H) return { go: false, allowance: 0, note: `Last fetched ${Math.round((now - last) / 6e4)} min ago; every ${p.everyH} h.` };
  // the same fetch is recorded in each team's log: count each time once
  const seen = new Map<number, number>();
  for (const r of runs) if (now - r.at < D) seen.set(r.at, Math.max(seen.get(r.at) ?? 0, r.locations));
  const used = [...seen.values()].reduce((a, n) => a + n, 0);
  const allowance = Math.max(0, Math.min(p.maxPoints, p.maxPerDay - used));
  if (!allowance) return { go: false, allowance: 0, note: `The daily cap of ${p.maxPerDay} locations is reached (${used} in the last 24 h).` };
  return { go: true, allowance };
}

export interface FeedPoint {
  /** the grid cell, as "lat:lon" in GRID_DEG steps */
  key: string;
  lat: number;
  lon: number;
  /** the place it stands for, for the warning's region (never sent to Open-Meteo) */
  name: string;
}
const cell = (lat: number, lon: number) => `${Math.round(lat / GRID_DEG)}:${Math.round(lon / GRID_DEG)}`;
const centre = (key: string) => {
  const [a, b] = key.split(':').map(Number);
  return { lat: +(a * GRID_DEG).toFixed(2), lon: +(b * GRID_DEG).toFixed(2) };
};
const km = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
  const r = Math.PI / 180;
  const s = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
};
type Place = { id: string; name: string; lat?: number; lon?: number; kind?: string };

/**
 * The points to fetch: the team's own places first, then road legs in flight sampled every ROAD_STEP_KM, one per grid cell,
 * at most `max`. Places without coordinates are skipped.
 */
export function feedPoints(inp: { places: Iterable<Place>; legs: Iterable<{ from: string; to: string; mode: string }>; loc?: (id: string) => Place | undefined }, max = DEFAULT_POLICY.maxPoints): FeedPoint[] {
  const loc = inp.loc ?? ((id: string) => LOC[id] as Place | undefined);
  const out = new Map<string, FeedPoint>();
  const add = (lat: number, lon: number, name: string) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
    const k = cell(lat, lon);
    if (!out.has(k) && out.size < max) out.set(k, { key: k, ...centre(k), name });
  };
  for (const p of inp.places) if (p.lat != null && p.lon != null) add(p.lat, p.lon, p.name);
  for (const l of inp.legs) {
    const a = loc(l.from),
      b = loc(l.to);
    if (!a || !b || a.lat == null || a.lon == null || b.lat == null || b.lon == null) continue;
    add(a.lat, a.lon, a.name);
    add(b.lat, b.lon, b.name);
    if (l.mode !== 'road') continue;
    const n = Math.floor(km(a as { lat: number; lon: number }, b as { lat: number; lon: number }) / ROAD_STEP_KM);
    for (let i = 1; i <= n; i++) {
      const f = i / (n + 1);
      add(a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f, `the road between ${a.name} and ${b.name}`);
    }
  }
  return [...out.values()];
}

/** One location's daily forecast as Open-Meteo returns it (timeformat=unixtime, seconds at each local midnight). */
export interface DailyForecast {
  utc_offset_seconds?: number;
  daily?: { time?: number[]; precipitation_sum?: (number | null)[] };
}

const levelFor = (mm: number, t: FeedThresholds): WeatherLevel | null => (mm >= t.redMm ? 'red' : mm >= t.orangeMm ? 'orange' : mm >= t.yellowMm ? 'yellow' : null);
const LEVEL_WORD: Record<WeatherLevel, string> = { yellow: 'heavy', orange: 'very heavy', red: 'extremely heavy' };
/** The warning id for a point and day: the same cell and day always gives the same id, whatever the level. */
export const feedWarningId = (key: string, dayStart: number) => `om-${hash(key)}-${Math.floor(dayStart / 1000 / 86400)}`;
export const pointOfWarning = (id: string) => (id.startsWith('om-') ? id.split('-')[1] : null);

/** A point's forecast as warnings: one per day whose rain reaches a threshold. Past days are left out. */
export function forecastWarnings(pt: FeedPoint, f: DailyForecast, t: FeedThresholds, issuedAt: number): WeatherWarning[] {
  const time = f.daily?.time ?? [];
  const rain = f.daily?.precipitation_sum ?? [];
  const out: WeatherWarning[] = [];
  for (let i = 0; i < time.length; i++) {
    const mm = rain[i];
    if (typeof mm !== 'number' || !Number.isFinite(mm)) continue;
    const level = levelFor(mm, t);
    if (!level) continue;
    const from = time[i] * 1000;
    const to = from + D;
    if (to <= issuedAt) continue;
    out.push({
      id: feedWarningId(pt.key, from),
      region: `Near ${pt.name}`.slice(0, 80),
      places: [],
      area: { lat: pt.lat, lon: pt.lon, km: AREA_KM },
      kind: 'rain',
      level,
      from,
      to,
      source: `${SOURCE_TEXT}: ${Math.round(mm)} mm (${LEVEL_WORD[level]})`,
      issuedAt,
    });
  }
  return out;
}

/** Feed warnings still to come for points fetched this time that the new forecast no longer gives: to withdraw. */
export function withdrawn(existing: Iterable<WarningEntry>, fetched: Set<string>, fresh: Set<string>, now: number): WarningEntry[] {
  const out: WarningEntry[] = [];
  const cells = new Set([...fetched].map((k) => hash(k)));
  for (const w of existing) {
    if (w.via !== FEED_ID || w.to <= now || fresh.has(w.id)) continue;
    const p = pointOfWarning(w.id);
    if (p && cells.has(p)) out.push(w);
  }
  return out;
}

/** Whether a warning came from this feed, so a screen shows the credit beside it. */
export const fromFeed = (w: { via?: string } | null | undefined) => w?.via === FEED_ID;

/** Security-pack family of each FeedEvent event (#487): a new type does not type-check until it is mapped here. Feature
 *  pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const WEATHER_FEED_EVENT_FAMILY: Record<FeedEvent['type'], FamilyId> = {
  WEATHER_FEED_RUN: 'radar',
  WEATHER_FEED_SET: 'radar',
};
