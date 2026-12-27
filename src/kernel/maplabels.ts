// What the maps label and where (#705), as plain functions so they are tested without a browser. Labels are page
// elements, not map text (the map style has no font file): our sites first, then Natural Earth's cities by
// prominence, then seaports and airports from the place list, each shown from the zoom its importance earns and
// only where it does not overlap a label already placed. The road layer's region and class choices are here too.
import { ROAD_REGIONS, regionOf, type RoadRegion } from './roadregions';
import { CLASS_NAMES, type RoadGraph, type RoadRoute } from './roads';

export type LabelKind = 'site' | 'capital' | 'city' | 'port' | 'airport';
export interface LabelCandidate {
  id: string;
  text: string;
  lon: number;
  lat: number;
  kind: LabelKind;
  /** lower is placed first */
  priority: number;
  /** shown from this zoom */
  minZoom: number;
}
export interface PlacedLabel extends LabelCandidate {
  x: number;
  y: number;
}

/** The zoom from which a Natural Earth city is labelled: the most prominent (rank 0-1) from the world view, the
 * least (rank 10) from about zoom 8; capitals a step earlier. */
export function cityMinZoom(rank: number, capital = 0): number {
  const z = 1.5 + Math.max(0, rank) * 0.65 - (capital === 2 ? 1.5 : capital === 1 ? 0.5 : 0);
  return Math.max(1, Math.round(z * 10) / 10);
}
/** Seaports and airports from the place list are labelled close up only. */
export const PORT_MIN_ZOOM = 6.5;
export const AIRPORT_MIN_ZOOM = 7.5;

/** At most this many labels at a zoom on a view of this size: about one per 110 by 60 px box, fewer zoomed out. */
export function labelBudget(zoom: number, width: number, height: number): number {
  const perBox = zoom < 3 ? 0.35 : zoom < 5 ? 0.6 : 1;
  return Math.max(4, Math.floor(((width * height) / (110 * 60)) * perBox));
}

/** The box a label takes on screen, to the right of its point: an estimate from its length (11 px type). */
export function labelBox(text: string, x: number, y: number): [number, number, number, number] {
  const w = Math.ceil(text.length * 6.2) + 8;
  return [x + 5, y - 8, x + 5 + w, y + 8];
}
/** The room a pin and the name beside it take (#1441): the map keeps its own labels out of it, so a place named after its town
 * is not written twice. The name is 12 px bold, so a little wider than a label. */
export function pinBox(text: string, x: number, y: number): [number, number, number, number] {
  return [x - 10, y - 12, x + (text ? 26 + Math.ceil(text.length * 7) : 10), y + 12];
}
const overlaps = (a: [number, number, number, number], b: [number, number, number, number]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * The labels to show: candidates shown at this zoom, inside the view, in priority order, each kept only when its
 * box overlaps no label already kept and the budget is not spent. `project` turns [lon, lat] into screen pixels.
 * Our sites are always placed when in view (they are what the map is about) but still never overlap each other.
 * `taken` is room already used by something else on the map.
 */
export function layoutLabels(cands: LabelCandidate[], zoom: number, project: (lon: number, lat: number) => { x: number; y: number }, width: number, height: number, taken: [number, number, number, number][] = []): PlacedLabel[] {
  const budget = labelBudget(zoom, width, height);
  const site = (c: LabelCandidate) => (c.kind === 'site' ? 0 : 1);
  const shown = cands.filter((c) => c.minZoom <= zoom).sort((a, b) => site(a) - site(b) || a.priority - b.priority || a.text.localeCompare(b.text));
  const placed: PlacedLabel[] = [];
  const boxes: [number, number, number, number][] = [...taken];
  for (const c of shown) {
    if (c.kind !== 'site' && placed.length >= budget) break;
    const { x, y } = project(c.lon, c.lat);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < -4 || y < -4 || x > width + 4 || y > height + 4) continue;
    const box = labelBox(c.text, x, y);
    if (boxes.some((b) => overlaps(b, box))) continue;
    boxes.push(box);
    placed.push({ ...c, x, y });
  }
  return placed;
}

/** Candidates from Natural Earth's populated places: national capitals and big cities first. */
export function cityCandidates(places: { name: string; lat: number; lon: number; rank: number; population: number; capital: number }[]): LabelCandidate[] {
  return places.map((p, i) => ({
    id: `ne:${i}`,
    text: p.name,
    lon: p.lon,
    lat: p.lat,
    kind: p.capital === 2 ? 'capital' : 'city',
    priority: 100 + p.rank * 10 - (p.capital === 2 ? 5 : 0) - Math.min(4, Math.log10(1 + p.population) / 2),
    minZoom: cityMinZoom(p.rank, p.capital),
  }));
}

// --- the road layer

/** Roads are drawn from this zoom, for the regions in view. */
export const ROADS_MIN_ZOOM = 5;
/** The zoom from which each class of road (motorway, trunk, primary, secondary) is drawn. */
export const ROAD_CLASS_MIN_ZOOM = [5, 5, 6, 7] as const;
/** Line colour per class: warm greys, so they sit under the lanes and away from the chart and status colours. */
export const ROAD_COLOURS = ['#8c5a3c', '#a87a5a', '#c2a184', '#d4bfa9'] as const;

/** The road regions in view ([west, south, east, north]); none below ROADS_MIN_ZOOM. A grid of points across the
 * view is matched to regions as a place is (regionOf: the first region whose box holds it), so where two regions'
 * boxes overlap (India's and China's) the view gets the one listed first, not both. */
export function regionsInView(bounds: [number, number, number, number], zoom: number): RoadRegion[] {
  if (zoom < ROADS_MIN_ZOOM) return [];
  const [w, s, e, n] = bounds;
  const norm = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
  const found = new Set<RoadRegion>();
  const N = 8;
  for (let i = 0; i <= N; i++)
    for (let j = 0; j <= N; j++) {
      const lat = Math.max(-85, Math.min(85, s + ((n - s) * i) / N));
      const r = regionOf({ lat, lon: norm(w + ((e - w) * j) / N) });
      if (r) found.add(r);
    }
  return ROAD_REGIONS.filter((r) => found.has(r));
}

/** A road network as one MultiLineString per class of road ([lon, lat]); each edge once, as the straight link
 * between its two junctions. */
export function roadLinesGeoJSON(g: RoadGraph) {
  const byCls: [number, number][][][] = CLASS_NAMES.map(() => []);
  const n = g.lat.length;
  for (let u = 0; u < n; u++)
    for (let p = g.off[u]; p < g.off[u + 1]; p++) {
      const v = g.nbr[p];
      if (v <= u) continue;
      byCls[Math.min(g.cls[p], CLASS_NAMES.length - 1)].push([
        [g.lon[u], g.lat[u]],
        [g.lon[v], g.lat[v]],
      ]);
    }
  return {
    type: 'FeatureCollection' as const,
    features: byCls.map((lines, c) => ({ type: 'Feature' as const, properties: { cls: c }, geometry: { type: 'MultiLineString' as const, coordinates: lines } })),
  };
}

/** A route's km by class of road in words, the estimated ends apart (never added to the routed km). */
export function byClassText(byClass: RoadRoute['byClass']): string {
  const parts = CLASS_NAMES.filter((c) => (byClass[c] ?? 0) >= 0.5).map((c) => `${Math.round(byClass[c]!).toLocaleString('en')} km ${c}`);
  const est = byClass.estimated ?? 0;
  const routed = parts.length ? parts.join(', ') : 'no km on main roads';
  return est >= 0.5 ? `${routed}; ${Math.round(est).toLocaleString('en')} km at the ends estimated (straight line × 1.3)` : routed;
}

/** A route's path as [lon, lat] for the map. */
export const routeLonLat = (r: Pick<RoadRoute, 'path'>): [number, number][] => r.path.map(([lat, lon]) => [lon, lat]);

/** The note every road layer carries (rule 8: say what is simplified). */
export const ROADS_NOTE = 'Main roads from OpenStreetMap, simplified: junctions snapped about 220 m apart and drawn as straight links.';
