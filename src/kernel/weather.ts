// Weather warnings on road and port lanes (#418). The radar finds delay once the network starts reporting it;
// weather is known days ahead. A warning names a region (a district, a state or a port), what is coming (heavy rain,
// flood, cyclone, fog, heat), how bad (the yellow, orange and red of IMD's colour codes), when it holds, and who
// issued it and when. Today a person types it in or imports it from a sheet (WEATHER_WARNING_SET); a feed would be a
// provider behind `sources.weather` (kernel/sources.ts), switched off until the owner chooses one (#425).
//
// A place has no district or state on record, so a warning covers the places named in it (sites, ports, airports)
// and, optionally, every place within a circle. It is matched to the lane book and to the shipments in flight:
//   road leg        touched when either end is covered, or the straight line between them crosses the circle
//   sea or air leg  touched only where it calls at a covered port or airport
//   warehouse stay  touched when the site is covered
// A shipment is due through a warning when a touched leg (or its time at a touched port) overlaps the warning's
// window, on the times known now: actual, else the carrier's estimate, else planned plus the delay known now.
// A warning that touches no lane and no shipment does nothing.
//
// What is shown is a forward warning from a forecast, kept apart from the radar's measured delay. The delay a warning
// would add is an assumption by kind and level (WEATHER_ROAD_SHARE, WEATHER_PORT_H), run in the twin as a scenario
// (weatherDef) with the assumption written out; the definitions are in kernel/metrics.ts (rules 9 and 10).
import type { Mode, ShipmentState } from './types';
import { dateFormat } from './intl';
import type { Lane } from './lanes';
import type { Effect } from './twin';
import type { StressDef } from './stress';
import { LOC, type Location } from './ref';
import { hash } from './ids';
import type { FamilyId } from './eventfamily';

const H = 36e5,
  D = 864e5;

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

export type TouchHow = 'road' | 'port' | 'site';
export interface Touch {
  how: TouchHow;
  /** the covered places it touches (for a road leg crossing the area, none may be covered) */
  at: string[];
}
const CALLS: Partial<Record<Mode, Location['kind'][]>> = { ocean: ['port'], air: ['airport'] };
/** Whether one leg is touched by a warning, and how. */
export function legTouch(leg: { mode: Mode; from: string; to: string }, covered: Set<string>, area?: WeatherArea): Touch | null {
  if (leg.mode === 'road') {
    const at = [leg.from, leg.to].filter((p) => covered.has(p));
    if (at.length) return { how: 'road', at };
    const a = LOC[leg.from],
      b = LOC[leg.to];
    if (area && a && b && crossesArea(a, b, area)) return { how: 'road', at: [] };
    return null;
  }
  if (leg.mode === 'warehouse') return covered.has(leg.from) ? { how: 'site', at: [leg.from] } : null;
  const kinds = CALLS[leg.mode] ?? [];
  const at = [...new Set([leg.from, leg.to])].filter((p) => covered.has(p) && kinds.includes(LOC[p]?.kind as Location['kind']));
  return at.length ? { how: 'port', at } : null;
}

export interface LaneHit {
  id: string;
  label: string;
  /** "from>to" for each touched leg, with how */
  legs: { key: string; mode: Mode; how: TouchHow }[];
}
/** The lanes in the book a warning touches. */
export function lanesHit(w: WeatherWarning, lanes: readonly Lane[], covered = coveredPlaces(w)): LaneHit[] {
  const out: LaneHit[] = [];
  for (const l of lanes) {
    const legs = l.legs.flatMap((g) => {
      const t = legTouch(g, covered, w.area);
      return t ? [{ key: `${g.from}>${g.to}`, mode: g.mode, how: t.how }] : [];
    });
    if (legs.length) out.push({ id: l.id, label: l.label, legs });
  }
  return out;
}

export interface Due {
  sid: string;
  ref: string;
  clientId: string;
  legSeq: number;
  mode: Mode;
  how: TouchHow;
  /** the place or road leg, for the screen */
  where: string;
  /** when it is expected to enter and leave the warned stretch, on the times known now */
  enters: number;
  leaves: number;
}
type Ms = { code: string; plannedAt: number; act?: number; est?: number; locationId: string };
const expected = (m: Ms, driftH: number) => m.act ?? m.est ?? m.plannedAt + Math.max(0, driftH) * H;
const placeName = (id: string) => LOC[id]?.name ?? id;

/** One shipment against one warning: the first touched leg it is due through in the window, or null. */
export function dueThrough(s: ShipmentState, w: WeatherWarning, covered: Set<string>): Due | null {
  if (s.actualDelivery) return null;
  for (const l of s.legs) {
    const t = legTouch(l, covered, w.area);
    if (!t) continue;
    const ms = l.milestones as Ms[];
    if (!ms.length) continue;
    let span: Ms[];
    if (t.how === 'road') span = [ms[0], ms[ms.length - 1]];
    else span = ms.filter((m) => t.at.includes(m.locationId));
    // already past: the last step on the warned stretch has happened
    if (!span.length || span[span.length - 1].act != null) continue;
    const times = span.map((m) => expected(m, s.driftH));
    const enters = Math.min(...times),
      leaves = Math.max(...times);
    if (enters > w.to || leaves < w.from) continue;
    const where = t.how === 'road' ? `${placeName(l.from)} → ${placeName(l.to)} by road` : t.at.map(placeName).join(', ');
    return { sid: s.id, ref: s.plan.ref, clientId: s.plan.clientId, legSeq: l.seq, mode: l.mode, how: t.how, where, enters, leaves };
  }
  return null;
}

export interface WarningView {
  w: WarningEntry;
  covered: string[];
  lanes: LaneHit[];
  due: Due[];
  /** whole days until it starts; 0 once it has started */
  daysAhead: number;
  started: boolean;
  /** touches no lane and no shipment: nothing to do */
  idle: boolean;
}
/** Every warning still in force or to come, matched to the lane book and the shipments in flight; soonest first. */
export function weatherView(warnings: Iterable<WarningEntry>, lanes: readonly Lane[], ships: Iterable<ShipmentState>, now: number): WarningView[] {
  const list = [...ships];
  const out: WarningView[] = [];
  for (const w of warnings) {
    if (w.to <= now) continue;
    const cov = coveredPlaces(w);
    const lh = lanesHit(w, lanes, cov);
    const due = list.map((s) => dueThrough(s, w, cov)).filter((d): d is Due => !!d).sort((a, b) => a.enters - b.enters);
    out.push({ w, covered: [...cov], lanes: lh, due, daysAhead: Math.max(0, Math.ceil((w.from - now) / D)), started: w.from <= now, idle: !lh.length && !due.length });
  }
  return out.sort((a, b) => a.w.from - b.w.from);
}

/** The queues the Weather warned ahead list can be filtered to (#1926): on our lanes is
 *  not idle, shipments due has a shipment due through it, touches none is idle, and
 *  under way / to come split on started — the same facts each row already states.
 *  Filtering changes only what is shown. */
export type WarningQueue = 'lanes' | 'due' | 'idle' | 'started' | 'tocome' | 'all';
export function filterWarnings<T extends Pick<WarningView, 'due' | 'idle' | 'started'>>(rows: readonly T[], queue: WarningQueue): T[] {
  if (queue === 'all') return [...rows];
  if (queue === 'lanes') return rows.filter((x) => !x.idle);
  if (queue === 'due') return rows.filter((x) => x.due.length > 0);
  if (queue === 'idle') return rows.filter((x) => x.idle);
  return rows.filter((x) => x.started === (queue === 'started'));
}

/** "Thu 17 Dec to Sat 19 Dec", in India time. */
export function windowText(from: number, to: number): string {
  const f = (t: number) => dateFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).format(t);
  const a = f(from),
    b = f(to - 1);
  return a === b ? a : `${a} to ${b}`;
}
/** The forward warning in one line: "Heavy rain (orange) on Pune: 14 shipments due through it, Thu 17 Dec to Sat 19 Dec". */
export function headline(v: WarningView): string {
  const n = v.due.length;
  const road = v.lanes.some((l) => l.legs.some((g) => g.how === 'road'));
  const where = road ? `the ${v.w.region} road legs` : v.w.region;
  return `${WEATHER_KIND_LABEL[v.w.kind]} warning (${v.w.level}) on ${where}: ${n} shipment${n === 1 ? '' : 's'} due through it, ${windowText(v.w.from, v.w.to)}`;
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
export const WEATHER_PORT_H: Record<WeatherKind, Record<WeatherLevel, number>> = {
  rain: { yellow: 12, orange: 24, red: 40 },
  flood: { yellow: 12, orange: 24, red: 48 },
  cyclone: { yellow: 24, orange: 48, red: 96 },
  fog: { yellow: 6, orange: 12, red: 24 },
  heat: { yellow: 0, orange: 0, red: 0 },
};
/** Air freight is offloaded at a warned airport for these kinds at orange or red. */
export const weatherGroundsFlights = (w: Pick<WeatherWarning, 'kind' | 'level'>) => (w.kind === 'fog' || w.kind === 'cyclone') && w.level !== 'yellow';
const pctRange = (share: number) => `${Math.round(share * 60)} to ${Math.round(share * 140)}%`;
const hRange = (h: number) => `${Math.round(h * 0.75)} to ${Math.round(h * 1.25)} h`;

/** The warning as a twin scenario, on its own dates; null when it touches nothing. */
export function weatherDef(v: WarningView, ships: Iterable<ShipmentState>): StressDef | null {
  if (v.idle) return null;
  const { w } = v;
  const cov = new Set(v.covered);
  const roadLegs = new Set<string>();
  for (const l of v.lanes) for (const g of l.legs) if (g.how === 'road') roadLegs.add(g.key);
  for (const s of ships) for (const l of s.legs) if (l.mode === 'road' && legTouch(l, cov, w.area)) roadLegs.add(`${l.from}>${l.to}`);
  const ports = v.covered.filter((p) => LOC[p]?.kind === 'port');
  const airports = v.covered.filter((p) => LOC[p]?.kind === 'airport');
  const share = WEATHER_ROAD_SHARE[w.kind][w.level];
  const portH = WEATHER_PORT_H[w.kind][w.level];
  const air = weatherGroundsFlights(w);
  const days = Math.max(1, Math.ceil((w.to - w.from) / D));
  const win = { start: w.from, end: w.to };
  const params = [
    { label: 'Window', value: `${windowText(w.from, w.to)}, as the warning says (the start date above does not move it)` },
    { label: 'Where', value: `${w.region}: ${v.covered.map(placeName).join(', ') || 'the area given'}` },
  ];
  if (roadLegs.size && share) params.push({ label: 'Roads', value: `${roadLegs.size} road leg${roadLegs.size === 1 ? '' : 's'}: the hours driven inside the window take ${pctRange(share)} longer` });
  if (ports.length && portH) params.push({ label: 'Ports', value: `${ports.map(placeName).join(' and ')}: arrivals ${hRange(portH)} later` });
  if (airports.length && air) params.push({ label: 'Airports', value: `${airports.map(placeName).join(' and ')}: a little under half of departures offloaded, a day late` });
  return {
    id: `weather:${w.id}`,
    name: `${WEATHER_KIND_LABEL[w.kind]} (${w.level}) on ${w.region}`,
    shape: `Warned by ${w.source}`,
    days,
    effects: () => {
      const out: Effect[] = [];
      if (roadLegs.size && share) out.push({ kind: 'roadlegs', legs: [...roadLegs], factor: share, ...win });
      if (portH) for (const p of ports) out.push({ kind: 'port', loc: p, hours: portH, ...win });
      if (air) for (const a of airports) out.push({ kind: 'aircap', loc: a, ...win });
      return out;
    },
    params: () => params,
    assumes: [
      `The delay is an assumption for ${WEATHER_KIND_LABEL[w.kind].toLowerCase()} at ${w.level}, not measured: see the definition of the delay assumed from a weather warning.`,
      'The warning is right about where and when; no freight is rerouted or held back.',
    ],
  };
}

// ---------- from a sheet ----------
// thunderstorms are IMD's commonest warning and are rain, not a cyclone, so they are read first
const KIND_WORDS: [RegExp, WeatherKind][] = [
  [/thunder|rain|monsoon|shower|cloudburst/, 'rain'],
  [/cyclon|tropical storm|depression|typhoon|hurricane/, 'cyclone'],
  [/flood|inundat|waterlog/, 'flood'],
  [/fog|visib/, 'fog'],
  [/heat|\bhot\b/, 'heat'],
];
export function readKind(s: string): WeatherKind | null {
  const t = s.toLowerCase();
  for (const [re, k] of KIND_WORDS) if (re.test(t)) return k;
  return null;
}
export function readLevel(s: string): WeatherLevel | null {
  const t = s.toLowerCase();
  // a colour wins ("Yellow warning" is yellow); IMD's words only when no colour is given
  if (/\bred\b/.test(t)) return 'red';
  if (/orange|amber/.test(t)) return 'orange';
  if (/yellow/.test(t)) return 'yellow';
  if (/warning|extreme|severe/.test(t)) return 'red';
  if (/alert|high/.test(t)) return 'orange';
  if (/watch|moderate|low/.test(t)) return 'yellow';
  return null;
}
/** Places by id, code or name; a region's words matched against place names when no places are given. */
export function findPlaces(text: string): { ids: string[]; unknown: string[] } {
  const ids: string[] = [];
  const unknown: string[] = [];
  for (const raw of text.split(/[;,|]/).map((x) => x.trim()).filter(Boolean)) {
    const q = raw.toLowerCase();
    const hit = Object.values(LOC).find((l) => l.id.toLowerCase() === q || l.code.toLowerCase() === q || l.name.toLowerCase() === q);
    if (hit) ids.push(hit.id);
    else unknown.push(raw);
  }
  return { ids: [...new Set(ids)], unknown };
}
/** Places whose name holds the region's name as a word ("Pune" finds Pune plant; "Chennai" the port and the airport). */
export function placesNamed(region: string): string[] {
  const words = region.toLowerCase().replace(/\b(district|state|port|region|coast|ghats?)\b/g, ' ').split(/[^a-z]+/).filter((x) => x.length >= 4);
  if (!words.length) return [];
  return Object.values(LOC).filter((l) => words.some((w) => new RegExp(`\\b${w}\\b`).test(l.name.toLowerCase()))).map((l) => l.id);
}

/** A practice warning for the sandbox: heavy rain on the Pune road legs from tomorrow for three days. */
export function practiceWarning(now: number): WeatherWarning {
  const from = Math.floor((now + 5.5 * H) / D) * D + D - 5.5 * H;
  const base = { region: 'Pune district', places: ['PNQ'], kind: 'rain' as const, level: 'orange' as const, from, to: from + 3 * D, source: 'Practice: made up', issuedAt: now };
  return { id: warningId(base), ...base };
}

/** The warnings still to come or under way on each lane in the book, by lane id; for the lane list. */
export function laneWarnings(warnings: Iterable<WeatherWarning>, lanes: readonly Lane[], now: number): Map<string, WeatherWarning[]> {
  const out = new Map<string, WeatherWarning[]>();
  for (const w of warnings) {
    if (w.to <= now) continue;
    for (const h of lanesHit(w, lanes)) out.set(h.id, [...(out.get(h.id) ?? []), w]);
  }
  for (const v of out.values()) v.sort((a, b) => a.from - b.from);
  return out;
}
