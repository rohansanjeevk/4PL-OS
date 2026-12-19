// The flat map of the network (#316): the sites in the location catalogue and the lanes shipments travel, as
// GeoJSON for the MapLibre map under Network → Lanes map. Lanes come from the legs of the shipments this store
// tracks and, where the kernel has loaded it through sources.network, the wider network panel. Sea lanes follow
// the same straits and canals as the globe (geo.ts route()). No reference number, vessel or time is drawn: only
// where things are and which ways they travel. A site's close-up (#333) frames one port, airport, DC or customer
// site with the lanes in and out of it and the shipments there now.
import { LOC, LOCATIONS, type Location } from './ref';
import { route, setSeaPaths, whereIs, type V3 } from './geo';
import { SEA_PATHS } from '../assets/seapaths';
import type { Mode, ShipmentState } from './types';

export interface MapSite {
  id: string;
  name: string;
  code: string;
  kind: Location['kind'];
  country: string;
  lon: number;
  lat: number;
  /** tracked shipments that start, end or change legs here */
  tracked: number;
  /** of those, not yet delivered */
  inFlight: number;
  /** journeys from the wider network that touch the site */
  wider: number;
}

export interface MapLane {
  key: string;
  from: string;
  to: string;
  mode: Exclude<Mode, 'warehouse'>;
  /** tracked shipments with a leg on this lane */
  tracked: number;
  /** of those, not yet delivered */
  inFlight: number;
  /** journeys from the wider network with a leg on this lane */
  wider: number;
  /** [lon, lat] along the way, longitudes unwrapped so no step jumps more than 180 degrees */
  path: [number, number][];
}

export interface NetMap {
  sites: MapSite[];
  lanes: MapLane[];
  /** true when the wider network's journeys were counted */
  widerIncluded: boolean;
}

// sea lanes follow the route table's paths (#446); the file is loaded with this one, never on the first screen
setSeaPaths(SEA_PATHS);

const D = 180 / Math.PI;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A point on the globe's unit sphere (geo.ts toV) as [lon, lat] in degrees. */
export function toLonLat(v: V3): [number, number] {
  const n = Math.hypot(v[0], v[1], v[2]) || 1;
  return [r2(Math.atan2(v[0], v[2]) * D), r2(Math.asin(Math.max(-1, Math.min(1, v[1] / n))) * D)];
}

/** Shifts longitudes by whole turns so each point is within 180 degrees of the one before (a line across the date line stays one line). */
export function unwrap(path: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [lon, lat] of path) {
    if (!out.length) {
      out.push([lon, lat]);
      continue;
    }
    const prev = out[out.length - 1][0];
    let x = lon;
    while (x - prev > 180) x -= 360;
    while (x - prev < -180) x += 360;
    out.push([r2(x), lat]);
  }
  return out;
}

export const laneKey = (from: string, to: string, mode: Mode) => `${from}>${to}|${mode}`;

/** The path of a lane, from the same routes the globe draws. */
export function lanePath(from: string, to: string, mode: Exclude<Mode, 'warehouse'>): [number, number][] {
  const pts = route(from, to, mode).pts;
  // a few hundred points at most: keep every point on short lanes, thin long ones
  const step = Math.max(1, Math.floor(pts.length / 240));
  const kept = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
  return unwrap(kept.map(toLonLat));
}

/**
 * The map's sites and lanes. Every location in the catalogue (built-in and added under Master data) is a site;
 * a lane is a distinct (from, to, mode) leg that at least one shipment travels. Warehouse legs (from = to) and
 * legs to a location the catalogue does not know are left out.
 */
export function networkMap(tracked: Iterable<ShipmentState>, wider: Iterable<ShipmentState> | null): NetMap {
  const sites = new Map<string, MapSite>();
  for (const l of LOCATIONS) sites.set(l.id, { id: l.id, name: l.name, code: l.code, kind: l.kind, country: l.country, lon: l.lon, lat: l.lat, tracked: 0, inFlight: 0, wider: 0 });
  const lanes = new Map<string, MapLane>();
  const count = (s: ShipmentState, side: 'tracked' | 'wider') => {
    const open = !s.actualDelivery;
    const seenLane = new Set<string>();
    const seenSite = new Set<string>();
    for (const leg of s.legs) {
      if (leg.mode === 'warehouse' || leg.from === leg.to) continue;
      if (!LOC[leg.from] || !LOC[leg.to]) continue;
      const key = laneKey(leg.from, leg.to, leg.mode);
      if (!seenLane.has(key)) {
        seenLane.add(key);
        let lane = lanes.get(key);
        if (!lane) {
          lane = { key, from: leg.from, to: leg.to, mode: leg.mode, tracked: 0, inFlight: 0, wider: 0, path: lanePath(leg.from, leg.to, leg.mode) };
          lanes.set(key, lane);
        }
        lane[side]++;
        if (side === 'tracked' && open) lane.inFlight++;
      }
      for (const id of [leg.from, leg.to]) {
        if (seenSite.has(id)) continue;
        seenSite.add(id);
        let site = sites.get(id);
        if (!site) {
          // a location the shipment names that is no longer listed (removed under Master data): still a place
          const l = LOC[id];
          site = { id, name: l.name, code: l.code, kind: l.kind, country: l.country, lon: l.lon, lat: l.lat, tracked: 0, inFlight: 0, wider: 0 };
          sites.set(id, site);
        }
        site[side]++;
        if (side === 'tracked' && open) site.inFlight++;
      }
    }
  };
  for (const s of tracked) count(s, 'tracked');
  if (wider) for (const s of wider) count(s, 'wider');
  const busy = (x: { tracked: number; wider: number }) => x.tracked + x.wider;
  return {
    sites: [...sites.values()].sort((a, b) => busy(b) - busy(a) || a.name.localeCompare(b.name)),
    lanes: [...lanes.values()].sort((a, b) => busy(b) - busy(a) || a.key.localeCompare(b.key)),
    widerIncluded: !!wider,
  };
}

/** Lanes as a GeoJSON line collection; `weight` is the shipments on the lane (tracked plus wider network). */
export function lanesGeoJSON(m: NetMap) {
  return {
    type: 'FeatureCollection' as const,
    features: m.lanes.map((l) => ({
      type: 'Feature' as const,
      id: l.key,
      properties: { key: l.key, mode: l.mode, from: l.from, to: l.to, tracked: l.tracked, inFlight: l.inFlight, wider: l.wider, weight: l.tracked + l.wider },
      geometry: { type: 'LineString' as const, coordinates: l.path },
    })),
  };
}

/** Sites as a GeoJSON point collection; `used` is 1 when any shipment touches the site. */
export function sitesGeoJSON(m: NetMap) {
  return {
    type: 'FeatureCollection' as const,
    features: m.sites.map((s) => ({
      type: 'Feature' as const,
      id: s.id,
      properties: { id: s.id, name: s.name, kind: s.kind, tracked: s.tracked, inFlight: s.inFlight, wider: s.wider, used: s.tracked + s.wider > 0 ? 1 : 0 },
      geometry: { type: 'Point' as const, coordinates: [s.lon, s.lat] as [number, number] },
    })),
  };
}

/** [[west, south], [east, north]] around the sites that carry traffic (all sites when none do), padded a little. */
export function mapBounds(m: NetMap): [[number, number], [number, number]] {
  const used = m.sites.filter((s) => s.tracked + s.wider > 0);
  const pts: [number, number][] = [...(used.length ? used.map((s) => [s.lon, s.lat] as [number, number]) : m.sites.map((s) => [s.lon, s.lat] as [number, number])), ...m.lanes.flatMap((l) => l.path)];
  if (!pts.length) return [[-30, -10], [140, 60]];
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of pts) {
    w = Math.min(w, x);
    e = Math.max(e, x);
    s = Math.min(s, y);
    n = Math.max(n, y);
  }
  return [[w - 4, Math.max(-80, s - 4)], [e + 4, Math.min(85, n + 4)]];
}

/** Half the narrowest span, in degrees, a close-up frames around a site: the 1:110m coastline cannot stand more zoom. */
export const CLOSE_MIN_HALF = 1.5;
/** Half the span around a site with no road legs. */
export const CLOSE_LONE_HALF = 4;

export interface SiteCloseUp {
  site: MapSite;
  /** lanes that end at the site, busiest first */
  arriving: MapLane[];
  /** lanes that start at the site, busiest first */
  leaving: MapLane[];
  /** tracked shipments at the site now (waiting between legs or in the warehouse), by id */
  here: string[];
  /** tracked shipments moving on a leg that ends at the site, by id */
  coming: string[];
  /** [[west, south], [east, north]]: the site and the far ends of its road legs (first and last mile) */
  bounds: [[number, number], [number, number]];
}

/**
 * One site close up: the lanes in and out of it and the tracked shipments there now or on the way in, placed by
 * geo.ts whereIs() from milestone times, as the globe places them. The frame takes in the road legs (first and
 * last mile) and leaves the long sea and air lanes running off the edge. Null for a site the map does not have.
 */
export function siteCloseUp(m: NetMap, tracked: Iterable<ShipmentState>, siteId: string, now: number): SiteCloseUp | null {
  const site = m.sites.find((x) => x.id === siteId);
  if (!site) return null;
  const arriving = m.lanes.filter((l) => l.to === siteId);
  const leaving = m.lanes.filter((l) => l.from === siteId);
  const here: string[] = [];
  const coming: string[] = [];
  for (const s of tracked) {
    if (s.actualDelivery) continue;
    const w = whereIs(s, now);
    if (!w) continue;
    if (!w.moving && w.loc === siteId) here.push(s.id);
    else if (w.moving && s.legs.find((l) => l.seq === w.legSeq)?.to === siteId) coming.push(s.id);
  }
  here.sort();
  coming.sort();
  let wx = site.lon, ex = site.lon, sy = site.lat, ny = site.lat;
  const road = [...arriving, ...leaving].filter((l) => l.mode === 'road');
  for (const l of road)
    for (const [x0, y] of l.path) {
      // the path may be unwrapped by a turn; bring it back beside the site
      let x = x0;
      while (x - site.lon > 180) x -= 360;
      while (x - site.lon < -180) x += 360;
      wx = Math.min(wx, x);
      ex = Math.max(ex, x);
      sy = Math.min(sy, y);
      ny = Math.max(ny, y);
    }
  const half = road.length ? CLOSE_MIN_HALF : CLOSE_LONE_HALF;
  const cx = (wx + ex) / 2, cy = (sy + ny) / 2;
  const hx = Math.max(half, (ex - wx) / 2 + 0.5), hy = Math.max(half, (ny - sy) / 2 + 0.5);
  return {
    site,
    arriving,
    leaving,
    here,
    coming,
    bounds: [[r2(cx - hx), r2(Math.max(-80, cy - hy))], [r2(cx + hx), r2(Math.min(85, cy + hy))]],
  };
}
