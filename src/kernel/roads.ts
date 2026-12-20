// Road distances from a road network shipped with the app (#458), for when no routing service is reachable: the
// artifact always, and the standalone build when OpenRouteService (#447) is off or over its limit. The network is
// India's motorways, trunk, primary and secondary roads from OpenStreetMap (ODbL), reduced to junctions and the
// roads between them by scripts/gen-roads.mjs and shipped as src/assets/roads.gz.wasm (format in
// scripts/roads-format.mjs). A trip is snapped to the nearest junction at each end; the stretch from the place to
// that junction is the straight line times 1.3, and said so. Places off the network, or more than SNAP_KM from it,
// fall back to the straight line times 1.3 for the whole trip, with the reason. The result always says whether it
// was routed or estimated (rule 8).

import { ROAD_REGIONS, regionOf, type RoadRegion } from './roadregions';

export const ROAD_FACTOR = 1.3;
export const SNAP_KM = 25;
export const CLASS_NAMES = ['motorway', 'trunk', 'primary', 'secondary'] as const;
/** Typical truck speeds by class of road, km/h: used only to choose the route a driver would take (main roads over
 * shortcuts on smaller ones), not to promise a time. An assumption, stated with every routed distance. */
export const ROUTE_KMH = [65, 60, 40, 28] as const;
const MAX_KMH = 65;
const costOf = (g: RoadGraph, p: number) => (g.metres[p] / (ROUTE_KMH[g.cls[p]] ?? 28)) * 3.6; // seconds

export interface RoadMeta {
  source?: string;
  licence?: string;
  sourceDate?: string;
  classes?: string[];
  nodes?: number;
  edges?: number;
  km?: number;
  placeholder?: boolean;
}
export interface RoadGraph {
  meta: RoadMeta;
  lat: Float64Array;
  lon: Float64Array;
  /** CSR adjacency, both directions: neighbours of n are nbr[off[n]..off[n+1]) */
  off: Int32Array;
  nbr: Int32Array;
  metres: Float32Array;
  cls: Uint8Array;
  /** 0.5 degree cells → junctions, for snapping */
  grid: Map<number, number[]>;
}

export interface RoadRoute {
  km: number;
  /** true when the middle of the trip followed the road network */
  routed: boolean;
  /** why it was not routed, or what was estimated */
  note: string;
  /** [lat, lon] points: the place, the junctions passed, the place */
  path: [number, number][];
  /** km on each class of road; the snapped ends are in "estimated" */
  byClass: Partial<Record<(typeof CLASS_NAMES)[number] | 'estimated', number>>;
}

export function straightKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const p = Math.PI / 180;
  const s = Math.sin(((b.lat - a.lat) * p) / 2) ** 2 + Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin(((b.lon - a.lon) * p) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(s));
}
const cellOf = (lat: number, lon: number) => Math.floor(lat * 2) * 10000 + Math.floor(lon * 2);

/** Read the raw (already unzipped) bytes of a road network file. */
export function decodeRoads(bytes: Uint8Array): RoadGraph {
  let i = 0;
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== 'RDS1') throw new Error('Not a road network file');
  i = 4;
  const mlen = bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
  i += 4;
  const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(i, i + mlen))) as RoadMeta;
  i += mlen;
  const v = () => {
    let r = 0,
      s = 0,
      b: number;
    do {
      b = bytes[i++];
      r |= (b & 0x7f) << s;
      s += 7;
    } while (b & 0x80);
    return r >>> 0;
  };
  const unzig = (n: number) => (n >>> 1) ^ -(n & 1);
  const n = v();
  const lat = new Float64Array(n),
    lon = new Float64Array(n);
  let a = 0,
    o = 0;
  for (let k = 0; k < n; k++) {
    a += unzig(v());
    o += unzig(v());
    lat[k] = a / 1e5;
    lon[k] = o / 1e5;
  }
  const m = v();
  const eu = new Int32Array(m),
    ev = new Int32Array(m),
    em = new Float32Array(m),
    ec = new Uint8Array(m);
  let u = 0;
  for (let k = 0; k < m; k++) {
    u += v();
    eu[k] = u;
    ev[k] = u + unzig(v());
    em[k] = v() * 10;
    ec[k] = bytes[i++];
  }
  const deg = new Int32Array(n + 1);
  for (let k = 0; k < m; k++) {
    deg[eu[k] + 1]++;
    deg[ev[k] + 1]++;
  }
  for (let k = 0; k < n; k++) deg[k + 1] += deg[k];
  const off = deg.slice();
  const fill = deg.slice(0, n);
  const nbr = new Int32Array(2 * m),
    metres = new Float32Array(2 * m),
    cls = new Uint8Array(2 * m);
  for (let k = 0; k < m; k++) {
    for (const [x, y] of [
      [eu[k], ev[k]],
      [ev[k], eu[k]],
    ]) {
      const p = fill[x]++;
      nbr[p] = y;
      metres[p] = em[k];
      cls[p] = ec[k];
    }
  }
  const grid = new Map<number, number[]>();
  for (let k = 0; k < n; k++) {
    const c = cellOf(lat[k], lon[k]);
    const l = grid.get(c);
    if (l) l.push(k);
    else grid.set(c, [k]);
  }
  return { meta, lat, lon, off, nbr, metres, cls, grid };
}

/** The nearest junction within SNAP_KM, or null. */
export function nearestJunction(g: RoadGraph, p: { lat: number; lon: number }): { n: number; km: number } | null {
  let best = -1,
    bestKm = Infinity;
  const c0 = Math.floor(p.lat * 2),
    c1 = Math.floor(p.lon * 2);
  for (let dl = -1; dl <= 1; dl++)
    for (let dn = -1; dn <= 1; dn++)
      for (const k of g.grid.get((c0 + dl) * 10000 + (c1 + dn)) ?? []) {
        const d = straightKm(p, { lat: g.lat[k], lon: g.lon[k] });
        if (d < bestKm) {
          bestKm = d;
          best = k;
        }
      }
  return best >= 0 && bestKm <= SNAP_KM ? { n: best, km: bestKm } : null;
}

export const fallback = (a: { lat: number; lon: number }, b: { lat: number; lon: number }, note: string): RoadRoute => {
  const km = straightKm(a, b) * ROAD_FACTOR;
  return { km, routed: false, note, path: [[a.lat, a.lon], [b.lat, b.lon]], byClass: { estimated: km } };
};

/** Shortest road between two places over the network (Dijkstra, A* with the straight line as the bound). */
export function roadRoute(g: RoadGraph | null, a: { lat: number; lon: number }, b: { lat: number; lon: number }): RoadRoute {
  if (!g || !g.lat.length) return fallback(a, b, `Estimated: no road network loaded, straight line × ${ROAD_FACTOR}`);
  const sa = nearestJunction(g, a),
    sb = nearestJunction(g, b);
  if (!sa || !sb) return fallback(a, b, `Estimated: ${!sa ? 'the start' : 'the end'} is more than ${SNAP_KM} km from a main road on file, straight line × ${ROAD_FACTOR}`);
  const n = g.lat.length;
  const dist = new Float64Array(n).fill(Infinity); // seconds at the routing speeds
  const prev = new Int32Array(n).fill(-1);
  const prevE = new Int32Array(n).fill(-1);
  const goal = { lat: g.lat[sb.n], lon: g.lon[sb.n] };
  const h = (k: number) => (straightKm({ lat: g.lat[k], lon: g.lon[k] }, goal) / MAX_KMH) * 3600;
  // binary heap of [f, node]
  const hf: number[] = [],
    hn: number[] = [];
  const push = (f: number, k: number) => {
    let i = hf.length;
    hf.push(f);
    hn.push(k);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= hf[i]) break;
      [hf[p], hf[i]] = [hf[i], hf[p]];
      [hn[p], hn[i]] = [hn[i], hn[p]];
      i = p;
    }
  };
  const pop = (): number => {
    const top = hn[0];
    const lf = hf.pop()!,
      ln = hn.pop()!;
    if (hf.length) {
      hf[0] = lf;
      hn[0] = ln;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let s = i;
        if (l < hf.length && hf[l] < hf[s]) s = l;
        if (r < hf.length && hf[r] < hf[s]) s = r;
        if (s === i) break;
        [hf[s], hf[i]] = [hf[i], hf[s]];
        [hn[s], hn[i]] = [hn[i], hn[s]];
        i = s;
      }
    }
    return top;
  };
  dist[sa.n] = 0;
  push(h(sa.n), sa.n);
  const done = new Uint8Array(n);
  while (hf.length) {
    const k = pop();
    if (done[k]) continue;
    done[k] = 1;
    if (k === sb.n) break;
    for (let p = g.off[k]; p < g.off[k + 1]; p++) {
      const m = g.nbr[p];
      const d = dist[k] + costOf(g, p);
      if (d < dist[m]) {
        dist[m] = d;
        prev[m] = k;
        prevE[m] = p;
        push(d + h(m), m);
      }
    }
  }
  if (!Number.isFinite(dist[sb.n])) return fallback(a, b, `Estimated: the two ends are on road networks that do not join in the data, straight line × ${ROAD_FACTOR}`);
  const byClass: RoadRoute['byClass'] = {};
  const nodes: number[] = [];
  let metres = 0;
  for (let k = sb.n; k >= 0; k = prev[k]) {
    nodes.push(k);
    if (prevE[k] >= 0) {
      metres += g.metres[prevE[k]];
      const c = CLASS_NAMES[g.cls[prevE[k]]] ?? 'secondary';
      byClass[c] = (byClass[c] ?? 0) + g.metres[prevE[k]] / 1000;
    }
    if (k === sa.n) break;
  }
  nodes.reverse();
  const ends = (sa.km + sb.km) * ROAD_FACTOR;
  if (ends > 0) byClass.estimated = ends;
  return {
    km: metres / 1000 + ends,
    routed: true,
    note: `Routed on main roads from OpenStreetMap${g.meta.sourceDate ? ` (${g.meta.sourceDate})` : ''}, preferring main roads as a driver would${ends >= 1 ? `; ${Math.round(ends)} km at the ends estimated as straight line × ${ROAD_FACTOR}` : ''}`,
    path: [[a.lat, a.lon], ...nodes.map((k) => [g.lat[k], g.lon[k]] as [number, number]), [b.lat, b.lon]],
    byClass,
  };
}

class MinHeap {
  f: number[] = [];
  n: number[] = [];
  get size() {
    return this.f.length;
  }
  push(f: number, k: number) {
    const F = this.f,
      N = this.n;
    let i = F.length;
    F.push(f);
    N.push(k);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (F[p] <= F[i]) break;
      [F[p], F[i]] = [F[i], F[p]];
      [N[p], N[i]] = [N[i], N[p]];
      i = p;
    }
  }
  pop(): number {
    const F = this.f,
      N = this.n;
    const top = N[0];
    const lf = F.pop()!,
      ln = N.pop()!;
    if (F.length) {
      F[0] = lf;
      N[0] = ln;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let s = i;
        if (l < F.length && F[l] < F[s]) s = l;
        if (r < F.length && F[r] < F[s]) s = r;
        if (s === i) break;
        [F[s], F[i]] = [F[i], F[s]];
        [N[s], N[i]] = [N[i], N[s]];
        i = s;
      }
    }
    return top;
  }
}

/** Road km between every pair of points, with the km on each class of road (#459, for the transit estimate),
 * one search per point, choosing routes as roadRoute does. A pair that cannot be routed (off the network, or
 * networks that do not join) is null, for the caller to estimate; the snapped ends are in "estimated". */
export function roadMatrixRoutes(g: RoadGraph, points: { lat: number; lon: number }[]): ({ km: number; byClass: RoadRoute['byClass'] } | null)[][] {
  const snaps = points.map((p) => nearestJunction(g, p));
  const n = g.lat.length;
  const out: ({ km: number; byClass: RoadRoute['byClass'] } | null)[][] = points.map(() => points.map(() => null));
  const targetsAt = new Map<number, number[]>();
  snaps.forEach((s, i) => s && targetsAt.set(s.n, [...(targetsAt.get(s.n) ?? []), i]));
  const cost = new Float64Array(n),
    metres = new Float64Array(n),
    seen = new Uint8Array(n),
    prevNode = new Int32Array(n),
    prevEdge = new Int32Array(n);
  for (let i = 0; i < points.length; i++) {
    out[i][i] = { km: 0, byClass: {} };
    const si = snaps[i];
    if (!si) continue;
    cost.fill(Infinity);
    seen.fill(0);
    prevNode.fill(-1);
    prevEdge.fill(-1);
    cost[si.n] = 0;
    metres[si.n] = 0;
    let left = targetsAt.size;
    const heap = new MinHeap();
    heap.push(0, si.n);
    while (heap.size && left > 0) {
      const k = heap.pop();
      if (seen[k]) continue;
      seen[k] = 1;
      const here = targetsAt.get(k);
      if (here) {
        left--;
        for (const j of here) {
          if (j === i) continue;
          const byClass: RoadRoute['byClass'] = {};
          for (let x = k; x !== si.n && prevEdge[x] >= 0; x = prevNode[x]) {
            const c = CLASS_NAMES[g.cls[prevEdge[x]]] ?? 'secondary';
            byClass[c] = (byClass[c] ?? 0) + g.metres[prevEdge[x]] / 1000;
          }
          const ends = (si.km + snaps[j]!.km) * ROAD_FACTOR;
          if (ends > 0) byClass.estimated = ends;
          out[i][j] = { km: metres[k] / 1000 + ends, byClass };
        }
      }
      for (let p = g.off[k]; p < g.off[k + 1]; p++) {
        const m = g.nbr[p];
        const c = cost[k] + costOf(g, p);
        if (c < cost[m]) {
          cost[m] = c;
          metres[m] = metres[k] + g.metres[p];
          prevNode[m] = k;
          prevEdge[m] = p;
          heap.push(c, m);
        }
      }
    }
  }
  return out;
}

/** Road km between every pair of points: roadMatrixRoutes without the classes. */
export function roadMatrix(g: RoadGraph, points: { lat: number; lon: number }[]): (number | null)[][] {
  return roadMatrixRoutes(g, points).map((row) => row.map((x) => x?.km ?? null));
}

const loading = new Map<string, Promise<RoadGraph | null>>();
/** Load a region's network once (#548; India by default); null when it is a placeholder or cannot be read. */
export function loadRoads(regionId = 'in'): Promise<RoadGraph | null> {
  let p = loading.get(regionId);
  if (!p) {
    p = (async () => {
      try {
        const region = ROAD_REGIONS.find((r) => r.id === regionId);
        if (!region) return null;
        const res = await fetch(region.url());
        if (!res.ok || !res.body) return null;
        const buf = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        const g = decodeRoads(buf);
        return g.meta.placeholder || !g.lat.length ? null : g;
      } catch {
        return null;
      }
    })();
    loading.set(regionId, p);
  }
  return p;
}
/** The network that covers a place, loaded on first use, with the region; null graph when there is none yet. */
export async function roadsFor(p: { lat: number; lon: number; country?: string }): Promise<{ region: RoadRegion | null; graph: RoadGraph | null }> {
  const region = regionOf(p);
  return { region, graph: region ? await loadRoads(region.id) : null };
}
