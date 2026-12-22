// The live map (#845): where every shipment in flight is now, for Network → Map. Pure: the screen hands in the
// shipments, the clock and the road routes, and draws what comes back.
//
//   position   a road leg uses its latest GPS ping while the ping is fresh (PING_FRESH_H). Everything else is an
//              estimate from milestone times (geo.ts whereIs(), as the globe places it), put on the same line the map
//              draws: round the coast at sea, along the roads where a road network is built
//   waiting    a shipment between legs, or in a warehouse, is counted at its site and never drawn as a dot
//   the rest   not started yet, or past its last expected step with no delivery reported, or at a place the
//              catalogue no longer lists. Each is counted, so moving + waiting + the rest is every open shipment
//   tone       the colour: an open exception first, then late against its own SLA (sla.ts isLate), otherwise on plan.
//              A shipment can be both, so the two are also kept apart (`exc`, `late`) and each filter counts its own
import { LOC } from './ref';
import { route, setSeaPaths, whereIs } from './geo';
import { SEA_PATHS } from '../assets/seapaths';
import { lanePath, laneKey, toLonLat, unwrap } from './netmap';
import { isLate } from './sla';
import { WEATHER_KIND_LABEL, distKm, windowText, type WarningView, type WeatherArea } from './weather';
import type { Incident } from './radar';
import type { LaneHeat } from './laneheat';
import type { Cell } from './metrics';
import type { Mode, ShipmentState } from './types';

// sea lanes follow the route table's paths (#446)
setSeaPaths(SEA_PATHS);

const H = 36e5;
/** A GPS ping older than this no longer says where the truck is; the estimate from milestones is used instead. */
export const PING_FRESH_H = 12;

export type LiveTone = 'exception' | 'late' | 'ok';
export type LivePlace = 'moving' | 'waiting' | 'notStarted' | 'unconfirmed' | 'unplaced';
type LegMode = Exclude<Mode, 'warehouse'>;
type LonLat = [number, number];

export interface LiveShip {
  id: string;
  ref: string;
  clientId: string;
  place: LivePlace;
  tone: LiveTone;
  exc: boolean;
  late: boolean;
  /** the mode of the leg it is on, or waiting for */
  mode: Mode;
  /** the ends of that leg */
  from: string;
  to: string;
  driftH: number;
  /** when moving: where, and how that is known */
  at?: LonLat;
  basis?: 'gps' | 'estimate';
  pingAt?: number;
  /** when waiting: the site */
  site?: string;
  /** the line the leg is drawn along */
  lane?: string;
}

/** Road lanes by lane key, as [lon, lat] along the roads. */
export type RoadPaths = Record<string, LonLat[]>;

/** The point a share u (0 to 1) of the way along a line, by distance on the ground. */
export function alongPath(path: readonly LonLat[], u: number): LonLat {
  if (path.length < 2) return path[0] ?? [0, 0];
  const cum = [0];
  for (let i = 1; i < path.length; i++) {
    const [x0, y0] = path[i - 1], [x1, y1] = path[i];
    cum.push(cum[i - 1] + Math.hypot((x1 - x0) * Math.cos((((y0 + y1) / 2) * Math.PI) / 180), y1 - y0));
  }
  const want = Math.max(0, Math.min(1, u)) * cum[cum.length - 1];
  const i = Math.max(1, cum.findIndex((c) => c >= want));
  const span = cum[i] - cum[i - 1] || 1;
  const f = (want - cum[i - 1]) / span;
  const [x0, y0] = path[i - 1], [x1, y1] = path[i];
  return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
}

/** Where one open shipment is at `now`; null once it is delivered. */
export function liveShip(s: ShipmentState, now: number, openExc: ReadonlySet<string>, roads: RoadPaths = {}): LiveShip | null {
  if (s.actualDelivery) return null;
  const cur = s.legs.find((l) => l.seq === s.currentLeg) ?? s.legs[0];
  const exc = openExc.has(s.id);
  const late = isLate(s);
  const base = {
    id: s.id,
    ref: s.plan.ref,
    clientId: s.plan.clientId,
    tone: (exc ? 'exception' : late ? 'late' : 'ok') as LiveTone,
    exc,
    late,
    mode: cur?.mode ?? 'road',
    from: cur?.from ?? s.plan.origin,
    to: cur?.to ?? s.plan.destination,
    driftH: s.driftH,
  };
  // whereIs() reads the places of the leg it lands on: with one gone from the catalogue (#452) it cannot place it
  let w: ReturnType<typeof whereIs>;
  try {
    w = whereIs(s, now);
  } catch {
    return { ...base, place: 'unplaced' };
  }
  if (!w) {
    const first = s.legs[0]?.milestones[0];
    if (!first) return { ...base, place: 'unplaced' };
    const starts = first.act ?? first.est ?? first.plannedAt + (s.predictedEta - s.plannedEta);
    return { ...base, place: now < starts ? 'notStarted' : 'unconfirmed' };
  }
  const leg = s.legs.find((l) => l.seq === w.legSeq)!;
  const on = { ...base, mode: leg.mode, from: leg.from, to: leg.to };
  if (!w.moving) return { ...on, place: 'waiting', site: w.loc };
  const lane = laneKey(leg.from, leg.to, leg.mode);
  const p = s.position;
  if (leg.mode === 'road' && p && leg.seq === s.currentLeg && p.at <= now && now - p.at <= PING_FRESH_H * H)
    return { ...on, place: 'moving', at: [p.lon, p.lat], basis: 'gps', pingAt: p.at, lane };
  const road = roads[lane];
  return { ...on, place: 'moving', at: road ? alongPath(road, w.u) : toLonLat(w.pos), basis: 'estimate', lane };
}

export const liveShips = (ships: Iterable<ShipmentState>, now: number, openExc: ReadonlySet<string>, roads?: RoadPaths): LiveShip[] =>
  [...ships].flatMap((s) => liveShip(s, now, openExc, roads) ?? []);

// ---------- filters and counts ----------
export interface LiveFilter {
  clientId?: string;
  mode?: Mode;
  tone?: LiveTone;
  site?: string;
}
/** Open exceptions and late overlap; on plan is neither. */
export const inState = (x: LiveShip, t: LiveTone) => (t === 'exception' ? x.exc : t === 'late' ? x.late : !x.exc && !x.late);
export const matches = (x: LiveShip, f: LiveFilter) =>
  (!f.clientId || x.clientId === f.clientId) && (!f.mode || x.mode === f.mode) && (!f.tone || inState(x, f.tone)) && (!f.site || x.site === f.site);

export interface LiveCounts {
  total: number;
  place: Record<LivePlace, number>;
  /** how many each state filter would show; a shipment can be in two */
  state: Record<LiveTone, number>;
}
const STATES: LiveTone[] = ['exception', 'late', 'ok'];
export function liveCounts(xs: readonly LiveShip[]): LiveCounts {
  const c: LiveCounts = { total: xs.length, place: { moving: 0, waiting: 0, notStarted: 0, unconfirmed: 0, unplaced: 0 }, state: { exception: 0, late: 0, ok: 0 } };
  for (const x of xs) {
    c.place[x.place]++;
    for (const t of STATES) if (inState(x, t)) c.state[t]++;
  }
  return c;
}

const RANK: Record<LiveTone, number> = { exception: 0, late: 1, ok: 2 };
/** What needs a person first: open exceptions, then late, each with the longest delay on top. */
export const byAttention = (a: LiveShip, b: LiveShip) => RANK[a.tone] - RANK[b.tone] || b.driftH - a.driftH || (a.ref < b.ref ? -1 : 1);

// ---------- what the map draws ----------
/** Moving shipments as points, the ones needing attention last so they draw on top. */
export function shipsGeoJSON(xs: readonly LiveShip[]) {
  return {
    type: 'FeatureCollection' as const,
    features: xs
      .filter((x) => x.at)
      .sort((a, b) => byAttention(b, a))
      .map((x) => ({ type: 'Feature' as const, id: x.id, properties: { id: x.id, tone: x.tone, basis: x.basis }, geometry: { type: 'Point' as const, coordinates: x.at! } })),
  };
}

export interface LiveLane {
  key: string;
  from: string;
  to: string;
  mode: LegMode;
  n: number;
  path: LonLat[];
}
/** The lanes shipments are moving on now, busiest first. */
export function liveLanes(xs: readonly LiveShip[], roads: RoadPaths = {}): LiveLane[] {
  const m = new Map<string, LiveLane>();
  for (const x of xs) {
    if (!x.lane) continue;
    const l = m.get(x.lane);
    if (l) l.n++;
    else m.set(x.lane, { key: x.lane, from: x.from, to: x.to, mode: x.mode as LegMode, n: 1, path: roads[x.lane] ?? lanePath(x.from, x.to, x.mode as LegMode) });
  }
  return [...m.values()].sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : 1));
}
export const linesGeoJSON = (lanes: readonly { key: string; mode: string; n?: number; step?: number | null; path: LonLat[] }[]) => ({
  type: 'FeatureCollection' as const,
  features: lanes.map((l) => ({ type: 'Feature' as const, properties: { key: l.key, mode: l.mode, n: l.n ?? 1, step: l.step ?? -1 }, geometry: { type: 'LineString' as const, coordinates: l.path } })),
});

/** The whole journey of one shipment, leg by leg, for the shipment picked on the map. */
export function journeyLines(s: ShipmentState, roads: RoadPaths = {}): { key: string; mode: LegMode; path: LonLat[] }[] {
  return s.legs.flatMap((l) => {
    if (l.mode === 'warehouse' || l.from === l.to || !LOC[l.from] || !LOC[l.to]) return [];
    const key = laneKey(l.from, l.to, l.mode);
    return [{ key, mode: l.mode, path: roads[key] ?? unwrap(route(l.from, l.to, l.mode).pts.map(toLonLat)) }];
  });
}

export interface SiteCount {
  id: string;
  lon: number;
  lat: number;
  n: number;
  tone: LiveTone;
}
/** Waiting shipments counted at their site, with the worst state among them; `also` lists sites to keep at zero. */
export function siteCounts(xs: readonly LiveShip[], also: Iterable<string> = []): SiteCount[] {
  const m = new Map<string, SiteCount>();
  for (const id of also) if (LOC[id]) m.set(id, { id, lon: LOC[id].lon, lat: LOC[id].lat, n: 0, tone: 'ok' });
  for (const x of xs) {
    const l = x.site ? LOC[x.site] : undefined;
    if (!l) continue;
    const c = m.get(l.id) ?? { id: l.id, lon: l.lon, lat: l.lat, n: 0, tone: 'ok' as LiveTone };
    c.n++;
    if (RANK[x.tone] < RANK[c.tone]) c.tone = x.tone;
    m.set(l.id, c);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : 1));
}

export interface SiteGroup {
  sites: string[];
  lon: number;
  lat: number;
  n: number;
  tone: LiveTone;
}
/** Sites whose markers would overlap at this zoom, joined into one: the busiest keeps its place. */
export function groupSites(sites: readonly SiteCount[], project: (lon: number, lat: number) => { x: number; y: number }, px = 30): SiteGroup[] {
  const out: (SiteGroup & { x: number; y: number })[] = [];
  for (const s of sites) {
    const { x, y } = project(s.lon, s.lat);
    const g = out.find((o) => Math.hypot(o.x - x, o.y - y) < px);
    if (!g) out.push({ sites: [s.id], lon: s.lon, lat: s.lat, n: s.n, tone: s.tone, x, y });
    else {
      g.sites.push(s.id);
      g.n += s.n;
      if (RANK[s.tone] < RANK[g.tone]) g.tone = s.tone;
    }
  }
  return out.map(({ x: _x, y: _y, ...g }) => g);
}

/** How far ahead a site's arrivals are listed. */
export const DUE_H = 48;
export interface SiteLoad {
  /** waiting at the site now, the ones needing attention first */
  here: LiveShip[];
  /** expected to arrive within DUE_H, soonest first; `at` from the milestone: the carrier's estimate, else the plan plus the delay known now */
  due: { x: LiveShip; at: number }[];
}
/** What is at one site now and what is on its way there. */
export function siteLoad(xs: readonly LiveShip[], shipOf: (id: string) => ShipmentState | undefined, site: string, now: number): SiteLoad {
  const due: SiteLoad['due'] = [];
  for (const x of xs) {
    const s = shipOf(x.id);
    if (!s || x.site === site) continue;
    for (const l of s.legs) {
      if (l.to !== site || l.from === site) continue;
      const m = l.milestones.find((y) => y.locationId === site);
      if (!m || m.act != null) continue;
      const at = m.est ?? m.plannedAt + (s.predictedEta - s.plannedEta);
      if (at > now && at <= now + DUE_H * H) due.push({ x, at });
      break;
    }
  }
  return { here: xs.filter((x) => x.site === site).sort(byAttention), due: due.sort((a, b) => a.at - b.at) };
}

/** [[west, south], [east, north]] around points, padded; null when there are none. */
export function boundsOf(pts: readonly LonLat[], pad = 2): [LonLat, LonLat] | null {
  if (!pts.length) return null;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of pts) {
    w = Math.min(w, x);
    e = Math.max(e, x);
    s = Math.min(s, y);
    n = Math.max(n, y);
  }
  return [[w - pad, Math.max(-80, s - pad)], [e + pad, Math.min(84, n + pad)]];
}

// ---------- disruptions and weather (#848) ----------
/** What a radar incident or a weather warning touches, for the map. One is measured and the other forecast, so they stay apart: `kind` says which, and no figure here adds them. */
export interface LiveAlert {
  id: string;
  kind: 'radar' | 'weather';
  title: string;
  detail: string;
  /** places ringed on the map; none for a carrier, which is not a place */
  sites: string[];
  area?: WeatherArea;
  /** our open shipments heading in, soonest first; `at` is when each is expected there */
  due: { sid: string; at: number }[];
  /** when a warning holds; a radar incident is measured now and has no end */
  from?: number;
  to?: number;
  /** who issued a warning, as entered */
  source?: string;
  /** worked out from a forecast by the feed, not issued by an authority */
  feed: boolean;
}
/** Radar incidents first, then the warnings that touch a lane or a shipment; `idle` counts the warnings that touch neither. */
export function liveAlerts(incidents: readonly Incident[], warnings: readonly WarningView[], isFeed: (w: WarningView['w']) => boolean): { alerts: LiveAlert[]; idle: number } {
  const radar = incidents.map((i): LiveAlert => ({
    id: i.id,
    kind: 'radar',
    title: i.title,
    detail: `Measured: ${Math.round(i.excessH)} h ${i.kind === 'carrier' ? 'behind its peers' : 'over normal'}`,
    sites: i.kind === 'carrier' ? [] : i.locs.filter((id) => LOC[id]),
    due: i.affected.map((a) => ({ sid: a.sid, at: a.dueAt })).sort((a, b) => a.at - b.at),
    feed: false,
  }));
  const busy = warnings.filter((v) => !v.idle);
  const weather = busy.map((v): LiveAlert => ({
    id: v.w.id,
    kind: 'weather',
    title: `${WEATHER_KIND_LABEL[v.w.kind]} (${v.w.level}) on ${v.w.region}`,
    detail: `${isFeed(v.w) ? 'Forecast' : 'Warning'}: ${windowText(v.w.from, v.w.to)}`,
    sites: v.covered.filter((id) => LOC[id]),
    area: v.w.area,
    due: v.due.map((d) => ({ sid: d.sid, at: d.enters })),
    from: v.w.from,
    to: v.w.to,
    source: v.w.source,
    feed: isFeed(v.w),
  }));
  return { alerts: [...radar, ...weather], idle: warnings.length - busy.length };
}

/** A circle on the ground as a closed ring of [lon, lat]. */
export function areaRing(a: WeatherArea, n = 64): LonLat[] {
  const R = Math.PI / 180, d = a.km / 6371, la = a.lat * R;
  return Array.from({ length: n + 1 }, (_, i): LonLat => {
    const b = ((i % n) / n) * 2 * Math.PI;
    const y = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
    return [a.lon + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(y)) / R, y / R];
  });
}
/** What to draw with the clock moved ahead to `at`: a warning only while it holds. The radar's stay, as known now. */
export const alertsAt = (alerts: readonly LiveAlert[], at: number) => alerts.filter((a) => a.from == null || (a.from <= at && at < a.to!));
/** The places to ring: every one touched, less those a drawn area already covers. */
const ringed = (a: LiveAlert) => a.sites.filter((s) => !a.area || distKm(a.area.lat, a.area.lon, LOC[s].lat, LOC[s].lon) > a.area.km);
/** Areas as polygons and the places touched as points. A place inside a drawn area is not ringed as well. */
type AlertShape = { type: 'Feature'; properties: { id: string; kind: LiveAlert['kind'] }; geometry: { type: 'Polygon'; coordinates: LonLat[][] } | { type: 'Point'; coordinates: LonLat } };
export function alertsGeoJSON(alerts: readonly LiveAlert[]) {
  return {
    type: 'FeatureCollection' as const,
    features: alerts.flatMap((a): AlertShape[] => {
      const properties = { id: a.id, kind: a.kind };
      const area: AlertShape[] = a.area ? [{ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [areaRing(a.area)] } }] : [];
      return area.concat(ringed(a).map((s) => ({ type: 'Feature' as const, properties, geometry: { type: 'Point' as const, coordinates: [LOC[s].lon, LOC[s].lat] as LonLat } })));
    }),
  };
}
/** What to show when an alert is picked: its area, or its places; null when it has neither. */
export const alertBounds = (a: LiveAlert) => boundsOf([...(a.area ? areaRing(a.area) : []), ...ringed(a).map((s): LonLat => [LOC[s].lon, LOC[s].lat])], a.area ? 0.5 : 1.5);

// ---------- looking ahead, and lanes by a measure (#849) ----------
/** How far ahead the map can be moved: a week, past which carrier estimates and carried delay say little. */
export const AHEAD_MAX_D = 7;
export interface HeatLane extends LiveLane {
  /** 0 (best) to 4 (worst) across every lane in the period; null when too few shipments finished on it */
  step: number | null;
  cell: Cell | null;
  /** shipments delivered on it in the period, which the value rests on */
  done: number;
}
/** The lanes on the map with their measure (laneheat.ts, as the globe colours them), worst first, the unmeasured last. */
export function heatLanes(lanes: readonly LiveLane[], heat: readonly LaneHeat[], worseHigh = true): HeatLane[] {
  // how bad, comparable across lanes; a lane with too few shipments is not ranked by its value
  const bad = (l: HeatLane) => (l.step == null || l.cell?.value == null ? -Infinity : worseHigh ? l.cell.value : -l.cell.value);
  const by = new Map(heat.map((h) => [h.key, h]));
  return lanes
    .map((l) => {
      const h = by.get(l.key);
      return { ...l, step: h?.step ?? null, cell: h?.cell ?? null, done: h?.sids.length ?? 0 };
    })
    .sort((a, b) => (b.step ?? -1) - (a.step ?? -1) || (bad(a) === bad(b) ? 0 : bad(b) - bad(a)) || b.n - a.n || (a.key < b.key ? -1 : 1));
}
