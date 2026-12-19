// Spatial building blocks (#445): "is this point near this lane?" and "group things by area", for weather warnings
// (#418), supplier regions (#419), sensor and driver positions, and the hexagon heatmap on the Lanes map (#316).
//
//   lane line    each leg of a lane drawn the way the globe and the Lanes map draw it (netmap.ts lanePath, from
//                geo.ts route()): sea legs through their straits and canals, air and road legs as great circles.
//                Road legs are not real roads yet (that needs a road router, #447), so "near a road leg" means near
//                the straight line between its two ends. A warehouse leg is its site, a point
//   nearLane     the shortest distance on the ground from a point to any leg of the lane (Turf, geodesic)
//   corridor     a buffer of a given width around each leg (Turf). Long legs are cut into pieces of at most
//                CHUNK_KM before buffering, because a buffer is drawn in a flat projection around its own centre
//   cells        H3 hexagons (Uber's grid) at a chosen resolution. A lane's cells are the cells its lines pass
//                through, widened by rings of neighbours for a corridor; an area's cells are those it overlaps.
//                Cells are an index: matching an area to the lanes it touches is a set lookup, then the exact
//                distance confirms each candidate
//   heatmap      things counted per cell at a coarse resolution, coloured in the five steps of the lane heatmap
//
// Turf.js (MIT) and h3-js (Apache-2.0) are loaded only with this file. Nothing on the first screen imports it:
// the Lanes map loads it when the hexagon layer is switched on, and other screens should import it the same way.
import { cellToBoundary, getHexagonEdgeLengthAvg, gridDisk, latLngToCell, polygonToCellsExperimental, POLYGON_TO_CELLS_FLAGS, UNITS } from 'h3-js';
import type { Feature, FeatureCollection, LineString, MultiPolygon, Polygon } from 'geojson';
import { featureCollection, lineString, point } from '@turf/helpers';
import { pointToLineDistance } from '@turf/point-to-line-distance';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
import { buffer } from '@turf/buffer';
import { circle } from '@turf/circle';
import { lineChunk } from '@turf/line-chunk';
import { length } from '@turf/length';
import { LOC } from './ref';
import { lanePath, toLonLat } from './netmap';
import { whereIs } from './geo';
import { HEAT_RAMP } from './laneheat';
import type { Mode, ExceptionState, ShipmentState } from './types';

/** A point as latitude and longitude, degrees. */
export interface LatLon {
  lat: number;
  lon: number;
}
/** A circle on the ground: a weather warning's area (#418) has this shape. */
export interface Circle extends LatLon {
  km: number;
}
/** An area: a circle, or a GeoJSON polygon ([lon, lat] rings, the first ring the outline). */
export type Area = Circle | Polygon;
/** Anything with legs: a lane from the lane book, or one shipment's route. */
export interface LegLike {
  mode: Mode;
  from: string;
  to: string;
}
export interface LaneLike {
  id: string;
  legs: readonly LegLike[];
}

/** The resolution lanes and areas are indexed at: hexagons about 17 km across (edge about 9 km). */
export const LANE_RES = 5;
/** The resolution of the Lanes map's heatmap: hexagons about 140 km across. */
export const HEAT_RES = 3;
/** Longest piece of a leg buffered at once, km. */
export const CHUNK_KM = 400;

const KM = { units: 'kilometers' as const };
const isPoint = (l: LegLike) => l.mode === 'warehouse' || l.from === l.to;
const known = (l: LegLike) => !!LOC[l.from] && !!LOC[l.to];

/** Average edge of a hexagon at a resolution, km. A hexagon is about twice this across. */
export const cellEdgeKm = (res: number) => getHexagonEdgeLengthAvg(res, UNITS.km);

/** One leg as a line of [lon, lat], or null for a warehouse leg or a place the catalogue does not know. */
export function legLine(l: LegLike): Feature<LineString> | null {
  if (isPoint(l) || !known(l)) return null;
  return lineString(lanePath(l.from, l.to, l.mode as Exclude<Mode, 'warehouse'>), { from: l.from, to: l.to, mode: l.mode });
}

/** The shortest distance on the ground from a point to the lane, km; Infinity when the lane has no place to measure to. */
export function distanceToLaneKm(p: LatLon, lane: LaneLike | readonly LegLike[]): number {
  const legs = 'legs' in lane ? lane.legs : lane;
  const pt = point([p.lon, p.lat]);
  let best = Infinity;
  for (const l of legs) {
    if (isPoint(l)) {
      const s = LOC[l.from];
      if (s) best = Math.min(best, groundKm(p, s));
      continue;
    }
    const line = legLine(l);
    if (line) best = Math.min(best, pointToLineDistance(pt, line, { ...KM, method: 'geodesic' }));
  }
  return best;
}

/** Whether a point is within `km` of any leg of the lane. */
export const nearLane = (p: LatLon, lane: LaneLike | readonly LegLike[], km: number) => distanceToLaneKm(p, lane) <= km;

/** A buffer `km` wide on each side of every leg (a circle around a warehouse leg's site), as polygons. */
export function laneCorridor(lane: LaneLike | readonly LegLike[], km: number): FeatureCollection<Polygon | MultiPolygon> {
  const legs = 'legs' in lane ? lane.legs : lane;
  const out: Feature<Polygon | MultiPolygon>[] = [];
  for (const l of legs) {
    if (isPoint(l)) {
      const s = LOC[l.from];
      if (s) out.push(circle([s.lon, s.lat], km, { ...KM, steps: 32 }));
      continue;
    }
    const line = legLine(l);
    if (!line) continue;
    const pieces = length(line, KM) > CHUNK_KM ? lineChunk(line, CHUNK_KM, KM).features : [line];
    for (const piece of pieces) {
      const b = buffer(piece, km, { ...KM, steps: 6 });
      if (b) out.push(b as Feature<Polygon | MultiPolygon>);
    }
  }
  return featureCollection(out);
}

/** Whether a point falls inside a corridor. */
export function inCorridor(p: LatLon, corridor: FeatureCollection<Polygon | MultiPolygon>): boolean {
  const pt = point([p.lon, p.lat]);
  return corridor.features.some((f) => booleanPointInPolygon(pt, f));
}

// ---------- hexagon cells ----------

/** The cell a point is in. */
export const cellOf = (p: LatLon, res = LANE_RES) => latLngToCell(p.lat, p.lon, res);

/** The cells a line of [lon, lat] passes through, sampled at half a cell's edge. */
function lineCells(path: [number, number][], res: number, into: Set<string>) {
  const step = cellEdgeKm(res) / 2;
  for (let i = 0; i < path.length; i++) {
    const [lon, lat] = path[i];
    into.add(latLngToCell(lat, lon, res));
    if (i === 0) continue;
    const [lon0, lat0] = path[i - 1];
    const n = Math.ceil(groundKm({ lat: lat0, lon: lon0 }, { lat, lon }) / step);
    for (let k = 1; k < n; k++) into.add(latLngToCell(lat0 + ((lat - lat0) * k) / n, lon0 + ((lon - lon0) * k) / n, res));
  }
}

/** Rings of neighbours that cover at least `km` beyond a cell (neighbouring centres are about 1.73 edges apart; take 1.5 to stay on the safe side). */
export const ringsFor = (km: number, res: number) => (km > 0 ? Math.ceil(km / (cellEdgeKm(res) * 1.5)) : 0);

/** The cells a lane's legs pass through, widened by enough rings to cover `km` either side (an index, not an exact corridor). */
export function cellsForLane(lane: LaneLike | readonly LegLike[], res = LANE_RES, km = 0): Set<string> {
  const legs = 'legs' in lane ? lane.legs : lane;
  const cells = new Set<string>();
  for (const l of legs) {
    if (isPoint(l)) {
      const s = LOC[l.from];
      if (s) cells.add(latLngToCell(s.lat, s.lon, res));
      continue;
    }
    const line = legLine(l);
    if (line) lineCells(line.geometry.coordinates as [number, number][], res, cells);
  }
  const k = ringsFor(km, res);
  if (!k) return cells;
  const wide = new Set<string>();
  for (const c of cells) for (const n of gridDisk(c, k)) wide.add(n);
  return wide;
}

const isCircle = (a: Area): a is Circle => typeof (a as Circle).km === 'number';

/** The cells an area overlaps (any cell that shares ground with it), always including the cell at a circle's centre. */
export function cellsForArea(area: Area, res = LANE_RES): Set<string> {
  const poly = isCircle(area) ? circle([area.lon, area.lat], area.km, { ...KM, steps: 48 }).geometry : area;
  const cells = new Set(polygonToCellsExperimental(poly.coordinates, res, POLYGON_TO_CELLS_FLAGS.containmentOverlapping, true));
  if (isCircle(area)) cells.add(latLngToCell(area.lat, area.lon, res));
  return cells;
}

/** Lanes by the cells their lines pass through, so finding the lanes an area or a point touches is a lookup. */
export interface LaneIndex {
  res: number;
  byCell: Map<string, string[]>;
  lanes: Map<string, LaneLike>;
}
export function indexLanes(lanes: Iterable<LaneLike>, res = LANE_RES): LaneIndex {
  const byCell = new Map<string, string[]>();
  const all = new Map<string, LaneLike>();
  for (const lane of lanes) {
    all.set(lane.id, lane);
    for (const c of cellsForLane(lane, res)) {
      const ids = byCell.get(c);
      if (ids) ids.push(lane.id);
      else byCell.set(c, [lane.id]);
    }
  }
  return { res, byCell, lanes: all };
}

const candidates = (index: LaneIndex, cells: Iterable<string>) => {
  const ids = new Set<string>();
  for (const c of cells) for (const id of index.byCell.get(c) ?? []) ids.add(id);
  return ids;
};

/**
 * The lanes an area crosses: candidates from the cells the area overlaps, then, for a circle, only those whose legs
 * pass within its radius. A weather warning's area (#418) goes in as it is. Ids in the order the lanes were indexed.
 */
export function lanesInArea(area: Area, index: LaneIndex): string[] {
  const ids = candidates(index, cellsForArea(area, index.res));
  const hit = [...index.lanes.keys()].filter((id) => ids.has(id));
  if (!isCircle(area)) return hit;
  return hit.filter((id) => nearLane(area, index.lanes.get(id)!, area.km));
}

/** The lanes within `km` of a point (a sensor, a driver's phone, a supplier's site), nearest first. */
export function lanesNear(p: LatLon, index: LaneIndex, km: number): { id: string; km: number }[] {
  const ids = candidates(index, gridDisk(cellOf(p, index.res), ringsFor(km, index.res)));
  return [...ids]
    .map((id) => ({ id, km: distanceToLaneKm(p, index.lanes.get(id)!) }))
    .filter((x) => x.km <= km)
    .sort((a, b) => a.km - b.km || a.id.localeCompare(b.id));
}

// ---------- the hexagon heatmap ----------

export interface HexCell {
  cell: string;
  /** things counted in the cell */
  n: number;
  /** 0 (fewest) to 4 (most), in five even steps between the emptiest and the fullest cell */
  step: number;
}
/** Points counted per cell, fullest first, each with its colour step. */
export function hexHeat(points: Iterable<LatLon>, res = HEAT_RES): { cells: HexCell[]; lo: number; hi: number } {
  const by = new Map<string, number>();
  for (const p of points) {
    const c = latLngToCell(p.lat, p.lon, res);
    by.set(c, (by.get(c) ?? 0) + 1);
  }
  const ns = [...by.values()];
  const lo = ns.length ? Math.min(...ns) : 0,
    hi = ns.length ? Math.max(...ns) : 0;
  const cells = [...by.entries()].map(([cell, n]) => ({ cell, n, step: hi === lo ? 2 : Math.min(4, Math.floor(((n - lo) / (hi - lo)) * 5)) }));
  return { cells: cells.sort((a, b) => b.n - a.n || a.cell.localeCompare(b.cell)), lo, hi };
}

/** Cells as GeoJSON hexagons for the map, coloured from the lane heatmap's ramp; outlines that cross the date line stay whole. */
export function hexGeoJSON(cells: HexCell[]) {
  return {
    type: 'FeatureCollection' as const,
    features: cells.map((c) => {
      const ring = cellToBoundary(c.cell, true) as [number, number][];
      const x0 = ring[0][0];
      const fixed = ring.map(([x, y]) => [x - x0 > 180 ? x - 360 : x0 - x > 180 ? x + 360 : x, y] as [number, number]);
      return {
        type: 'Feature' as const,
        id: c.cell,
        properties: { cell: c.cell, n: c.n, step: c.step, colour: HEAT_RAMP[c.step] },
        geometry: { type: 'Polygon' as const, coordinates: [fixed] },
      };
    }),
  };
}

/** Where a shipment not yet delivered is at time t (moving, or waiting at a place), or where it starts if it has not. */
export function shipmentPoint(s: ShipmentState, t: number): LatLon | null {
  if (s.actualDelivery) return null;
  const w = whereIs(s, t);
  if (w) {
    const [lon, lat] = toLonLat(w.pos);
    return { lat, lon };
  }
  const first = s.legs.find((l) => LOC[l.from]);
  return first ? { lat: LOC[first.from].lat, lon: LOC[first.from].lon } : null;
}

export const HEX_MEASURES = {
  ships: { label: 'Shipments now', unit: 'shipment' },
  exceptions: { label: 'Open exceptions', unit: 'open exception' },
} as const;
export type HexMeasure = keyof typeof HEX_MEASURES;

/**
 * The points behind each heatmap measure (definition `hexHeat` in metrics.ts): tracked shipments not yet delivered,
 * placed where they are at the workspace clock; or open and acknowledged exceptions, placed where their shipment is.
 */
export function hexPoints(measure: HexMeasure, ships: Iterable<ShipmentState>, exceptions: readonly ExceptionState[], now: number): LatLon[] {
  if (measure === 'ships') return [...ships].flatMap((s) => shipmentPoint(s, now) ?? []);
  const byId = new Map<string, ShipmentState>();
  for (const s of ships) byId.set(s.id, s);
  return exceptions.flatMap((e) => {
    if (e.state !== 'open' && e.state !== 'acknowledged') return [];
    const s = byId.get(e.shipmentId);
    return (s && shipmentPoint(s, now)) ?? [];
  });
}

const R = Math.PI / 180;
function groundKm(a: LatLon, b: LatLon): number {
  const x = Math.sin(((b.lat - a.lat) * R) / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(((b.lon - a.lon) * R) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
}
