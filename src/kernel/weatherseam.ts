// Light seam for weather warnings (#2123): the kernel reads the warnings on record and
// their checks on every screen, and continuous re-planning reads which places a warning
// covers and the road delay it is assumed to add, so those pieces live here and the
// lane/shipment matching, the twin scenario and the sheet readers in weather.ts arrive
// with their screens. weather.ts re-exports everything here, so its screens and tests
// are unchanged.
import { LOC, type Location } from './ref';
import { hash } from './ids';
import type { FamilyId } from './eventfamily';

const D = 864e5;

export type WeatherKind = 'rain' | 'flood' | 'cyclone' | 'fog' | 'heat';
export type WeatherLevel = 'yellow' | 'orange' | 'red';
export const WEATHER_KINDS: WeatherKind[] = ['rain', 'flood', 'cyclone', 'fog', 'heat'];
export const WEATHER_LEVELS: WeatherLevel[] = ['yellow', 'orange', 'red'];
export const WEATHER_KIND_LABEL: Record<WeatherKind, string> = { rain: 'Heavy rain', flood: 'Flood', cyclone: 'Cyclone', fog: 'Dense fog', heat: 'Heat wave' };
export const WEATHER_LEVEL_LABEL: Record<WeatherLevel, string> = { yellow: 'Yellow (be aware)', orange: 'Orange (be prepared)', red: 'Red (take action)' };

/** A circle on the map: every place within `km` of the centre is covered. */
export interface WeatherArea {
  lat: number;
  lon: number;
  km: number;
}
export interface WeatherWarning {
  id: string;
  /** the region as the warning names it: a district, a state or a port */
  region: string;
  /** places on record the warning covers (location ids) */
  places: string[];
  area?: WeatherArea;
  kind: WeatherKind;
  level: WeatherLevel;
  from: number;
  to: number;
  /** who issued it (IMD, a port notice, a carrier), as entered */
  source: string;
  issuedAt: number;
}
export type WeatherEvent = { type: 'WEATHER_WARNING_SET'; warning: WeatherWarning; removed?: boolean; via?: string };

/** Security-pack family of each WeatherEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const WEATHER_EVENT_FAMILY: Record<WeatherEvent['type'], FamilyId> = {
  WEATHER_WARNING_SET: 'radar',
};

export interface WarningEntry extends WeatherWarning {
  by: string;
  at: number;
  /** how it came in: typed in, a sheet's name, or a feed's id */
  via: string;
}

export const MAX_WARNING_DAYS = 21;
export const MAX_AREA_KM = 500;
const fin = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** What is wrong with a warning, in plain words; empty when it can be saved. The kernel refuses a warning with errors. */
export function warningErrors(w: WeatherWarning, has: (id: string) => boolean = (id) => !!LOC[id]): string[] {
  const out: string[] = [];
  if (!w || typeof w !== 'object') return ['The warning is empty.'];
  if (typeof w.id !== 'string' || !/^[A-Za-z0-9_:-]{2,40}$/.test(w.id)) out.push('The warning needs an id.');
  if (typeof w.region !== 'string' || w.region.trim().length < 2 || w.region.length > 80) out.push('Name the region in 2 to 80 characters.');
  if (!WEATHER_KINDS.includes(w.kind)) out.push('Choose heavy rain, flood, cyclone, dense fog or heat wave.');
  if (!WEATHER_LEVELS.includes(w.level)) out.push('Choose yellow, orange or red.');
  const places = Array.isArray(w.places) ? w.places : [];
  for (const p of places) if (!has(p)) out.push(`There is no place ${p}.`);
  if (w.area != null && !(fin(w.area.lat, -90, 90) && fin(w.area.lon, -180, 180) && fin(w.area.km, 1, MAX_AREA_KM))) out.push(`An area needs a latitude, a longitude and a radius of 1 to ${MAX_AREA_KM} km.`);
  if (!places.length && !w.area) out.push('Choose the places it covers, or give an area on the map.');
  if (!fin(w.from, 0, 4e12) || !fin(w.to, 0, 4e12)) out.push('Give the dates it is valid from and to.');
  else if (w.to <= w.from) out.push('It must end after it starts.');
  else if (w.to - w.from > MAX_WARNING_DAYS * D) out.push(`A warning can run for up to ${MAX_WARNING_DAYS} days.`);
  if (typeof w.source !== 'string' || w.source.trim().length < 2 || w.source.length > 120) out.push('Say who issued it, in 2 to 120 characters.');
  if (!fin(w.issuedAt, 0, 4e12)) out.push('Give the time it was issued.');
  return out;
}

/** A deterministic id: the same warning from the same source gets the same id, so a repeated import is harmless. */
export const warningId = (w: Pick<WeatherWarning, 'region' | 'kind' | 'from' | 'to' | 'source'>) => `wx-${hash([w.region.trim().toLowerCase(), w.kind, w.from, w.to, w.source.trim().toLowerCase()].join('|'))}`;

/** The warnings on record: the latest write for each id wins; a withdrawn one is gone. */
export function projectWeather(events: Iterable<{ type: string; actor: string; recordedAt: number }>): Map<string, WarningEntry> {
  const m = new Map<string, WarningEntry>();
  for (const e of events) {
    if (e.type !== 'WEATHER_WARNING_SET') continue;
    const x = e as typeof e & Partial<WeatherEvent>;
    const w = x.warning;
    if (!w || typeof w.id !== 'string') continue;
    if (x.removed) {
      m.delete(w.id);
      continue;
    }
    if (warningErrors(w, () => true).length) continue;
    m.set(w.id, { ...w, places: [...w.places], by: e.actor, at: e.recordedAt, via: String(x.via ?? 'typed in').slice(0, 120) });
  }
  return m;
}

// ---------- where a warning reaches ----------
const R = Math.PI / 180;
/** Straight-line distance, km. */
export function distKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const x = Math.sin(((bLat - aLat) * R) / 2) ** 2 + Math.cos(aLat * R) * Math.cos(bLat * R) * Math.sin(((bLon - aLon) * R) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
}
/** Whether the straight line from a to b passes within the circle (flat map around the centre; fine at these sizes). */
export function crossesArea(a: { lat: number; lon: number }, b: { lat: number; lon: number }, c: WeatherArea): boolean {
  const kx = 111.32 * Math.cos(c.lat * R),
    ky = 110.57;
  const ax = (a.lon - c.lon) * kx,
    ay = (a.lat - c.lat) * ky,
    bx = (b.lon - c.lon) * kx,
    by = (b.lat - c.lat) * ky;
  const dx = bx - ax,
    dy = by - ay;
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy) <= c.km;
}
/** The places on record a warning covers: those named, and those inside its area. */
export function coveredPlaces(w: WeatherWarning, places: Iterable<Location> = Object.values(LOC)): Set<string> {
  const out = new Set(w.places);
  if (w.area) for (const l of places) if (distKm(w.area.lat, w.area.lon, l.lat, l.lon) <= w.area.km) out.add(l.id);
  return out;
}

// ---------- the delay it is assumed to add (an assumption, stated; kernel/metrics.ts) ----------
/** Share longer a road leg's hours inside the window take, by kind and level. Orange heavy rain is the monsoon preset's 25%. */
export const WEATHER_ROAD_SHARE: Record<WeatherKind, Record<WeatherLevel, number>> = {
  rain: { yellow: 0.1, orange: 0.25, red: 0.5 },
  flood: { yellow: 0.25, orange: 0.5, red: 1 },
  cyclone: { yellow: 0.25, orange: 0.5, red: 1 },
  fog: { yellow: 0.1, orange: 0.2, red: 0.35 },
  heat: { yellow: 0.05, orange: 0.1, red: 0.15 },
};
/** Hours later a vessel arrives at a warned port at the peak, by kind and level. Red heavy rain is the monsoon preset's 40 h. */
