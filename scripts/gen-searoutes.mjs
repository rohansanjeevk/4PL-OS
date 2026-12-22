// Builds src/assets/seakm.ts and src/assets/seapaths.ts, the table of sea routes between ports (#446): for every pair of ports in PORTS
// below, the shortest sailing distance on a maritime network and a simplified path, and for pairs whose shortest
// route uses the Suez Canal, a second route around the Cape of Good Hope.
//
// The network is Eurostat SeaRoute's "marnet" (https://github.com/eurostat/searoute, EUPL-1.2), itself built on
// Oak Ridge National Laboratory's CTA Global Shipping Lane Network, in the densified copy that the searoute-js
// package carries (data/marnet_densified.json). The network is not part of this repository and not shipped with
// the app: only the distances and simplified paths computed from it are (see THIRD_PARTY_NOTICES.md).
//
// To rebuild, in an empty scratch folder:
//   npm pack searoute-js@0.1.0 && tar xzf searoute-js-0.1.0.tgz
//   node <repo>/scripts/gen-searoutes.mjs package/data/marnet_densified.json <repo>/src/assets <repo>/src/assets/basemap.ts
// The network's lines are coarse, so each route is then straightened wherever a straight line stays off land, tested
// against the app's own Natural Earth 1:110m land (src/assets/basemap.ts, public domain).
// Add a port to PORTS (its UN/LOCODE and where it is) and rebuild when a team's lanes call at a port the table lacks.
import { readFileSync, writeFileSync } from 'node:fs';

const [netPath, outPath, basemapPath] = process.argv.slice(2);
if (!netPath || !outPath || !basemapPath) {
  console.error('usage: node scripts/gen-searoutes.mjs <marnet_densified.json> <output folder> <basemap.ts>');
  process.exit(1);
}

// UN/LOCODE: [lat, lon] at the port (the app's own catalogue position where it has the port, else the NGA World
// Port Index position the place finder uses, else the harbour's position)
const PORTS = {
  // the app's catalogue (src/kernel/ref.ts)
  INNSA: [18.95, 72.95], INMUN: [22.74, 69.7], INMAA: [13.1, 80.3], CNSHA: [31.23, 121.47], SGSIN: [1.26, 103.84],
  AEJEA: [25.01, 55.06], NLRTM: [51.95, 4.14], DEHAM: [53.54, 9.97],
  // India and its neighbours
  INKDL: [23.0, 70.22], INPAV: [20.9167, 71.5167], INHZA: [21.0833, 72.6333], INCOK: [9.97, 76.26], INTUT: [8.8, 78.1667],
  INVTZ: [17.69, 83.29], INCCU: [22.55, 88.3333], INKTP: [13.3, 80.34], LKCMB: [6.95, 79.85], PKKHI: [24.7833, 66.9833],
  BDCGP: [22.3167, 91.8167],
  // Asia and Oceania
  MYPKG: [3.0, 101.4], MYTPP: [1.35, 103.55], HKHKG: [22.2667, 114.2], CNYTN: [22.5833, 114.2667], CNNGB: [29.93, 121.85],
  CNQIN: [36.0333, 120.2667], KRPUS: [35.1, 129.0333], JPYOK: [35.45, 139.5833], TWKHH: [22.6167, 120.25],
  VNSGN: [10.7667, 106.7167], THLCH: [13.0833, 100.8833], IDJKT: [-6.1, 106.8833], AUMEL: [-37.8333, 144.9667],
  AUSYD: [-33.8667, 151.2],
  // Europe
  BEANR: [51.2167, 4.4], GBFXT: [51.95, 1.3167], FRLEH: [49.4833, 0.1167], ESVLC: [39.45, -0.3167], ESALG: [36.1333, -5.4333],
  GRPIR: [37.9333, 23.65], ITGOA: [44.398, 8.922],
  // Middle East and Africa
  SAJED: [21.4833, 39.1833], OMSLL: [16.9511, 54.0292], OMSOH: [24.5167, 56.6333], QAHMD: [25.0, 51.62], EGPSD: [31.2667, 32.3],
  ZADUR: [-29.8667, 31.0667], KEMBA: [-4.0667, 39.6667], TZDAR: [-6.8167, 39.3],
  // the Americas
  USNYC: [40.7, -74.0167], USSAV: [32.0833, -81.0833], USLAX: [33.75, -118.25], BRSSZ: [-23.95, -46.3],
};

// Ports the network does not reach, or reaches only across land, sail out by these waypoints first ([lat, lon], from
// the port outward); the last one joins the network at its nearest vertex
const APPROACH = {
  INMUN: [[22.6, 69.3], [22.45, 68.85], [22.2, 68.6]], // out of the Gulf of Kutch
  INKDL: [[22.85, 69.9], [22.55, 68.9], [22.2, 68.6]],
  INHZA: [[20.9, 72.5], [20.5, 72.3]], // down the Gulf of Khambhat
  INCCU: [[22.2, 88.15], [21.65, 88.05], [21.2, 88.0]], // down the Hooghly
  INTUT: [[8.6, 78.3], [8.0, 77.9], [7.8, 77.4]], // round Cape Comorin
  CNSHA: [[31.35, 121.75], [30.9, 122.4], [30.5, 122.8]], // out of the Yangtze estuary
};

// the Suez Canal on this network: the vertices between the Gulf of Suez and Port Said
const inSuez = ([lon, lat]) => lat > 29.9 && lat < 31.2 && lon > 32.0 && lon < 32.7;

const R = Math.PI / 180;
const km = ([lon1, lat1], [lon2, lat2]) => {
  const x = Math.sin(((lat2 - lat1) * R) / 2) ** 2 + Math.cos(lat1 * R) * Math.cos(lat2 * R) * Math.sin(((lon2 - lon1) * R) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
};

// ---- the graph: one node per distinct vertex (longitude 180 is the same place as -180)
const net = JSON.parse(readFileSync(netPath, 'utf8'));
const key = ([lon, lat]) => `${(lon >= 180 ? lon - 360 : lon).toFixed(5)},${lat.toFixed(5)}`;
const ids = new Map();
const coords = [];
const adj = [];
const node = (c) => {
  const k = key(c);
  let i = ids.get(k);
  if (i == null) {
    i = coords.length;
    ids.set(k, i);
    coords.push([c[0] >= 180 ? c[0] - 360 : c[0], c[1]]);
    adj.push([]);
  }
  return i;
};
for (const f of net.features) {
  const cs = f.geometry.coordinates;
  for (let j = 1; j < cs.length; j++) {
    const a = node(cs[j - 1]),
      b = node(cs[j]);
    if (a === b) continue;
    const w = km(coords[a], coords[b]);
    adj[a].push([b, w]);
    adj[b].push([a, w]);
  }
}
const suezNode = coords.map(inSuez);

// only the largest connected part of the network: a port must not join a stray piece that leads nowhere
const part = new Int32Array(coords.length).fill(-1);
const sizes = [];
for (let s0 = 0; s0 < coords.length; s0++) {
  if (part[s0] >= 0) continue;
  const id = sizes.length;
  let n = 0;
  const stack = [s0];
  part[s0] = id;
  while (stack.length) {
    const u = stack.pop();
    n++;
    for (const [v] of adj[u]) if (part[v] < 0) (part[v] = id), stack.push(v);
  }
  sizes.push(n);
}
const main = sizes.indexOf(Math.max(...sizes));

// ---- land, for straightening: Natural Earth 1:110m polygons with their bounding boxes
const bm = readFileSync(basemapPath, 'utf8');
const land = JSON.parse(bm.slice(bm.indexOf('= {') + 2, bm.lastIndexOf('}') + 1)).land;
const polys = [];
for (const f of land.features) {
  const g = f.geometry;
  for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    const ring = poly[0];
    let w = Infinity, e = -Infinity, so = Infinity, n = -Infinity;
    for (const [x, y] of ring) (w = Math.min(w, x)), (e = Math.max(e, x)), (so = Math.min(so, y)), (n = Math.max(n, y));
    polys.push({ rings: poly, w, e, s: so, n });
  }
}
const inRing = (x, y, ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const onLand = (lon0, lat) => {
  const lon = ((((lon0 + 180) % 360) + 360) % 360) - 180;
  for (const p of polys) {
    if (lon < p.w || lon > p.e || lat < p.s || lat > p.n) continue;
    if (inRing(lon, lat, p.rings[0]) && !p.rings.slice(1).some((h) => inRing(lon, lat, h))) return true;
  }
  return false;
};
// a straight (great-circle) line between two points that stays off land, sampled every 10 km, at most 4,000 km long
const toV = ([lon, lat]) => [Math.cos(lat * R) * Math.cos(lon * R), Math.cos(lat * R) * Math.sin(lon * R), Math.sin(lat * R)];
const clear = (a, b) => {
  const d = km(a, b);
  if (d > 4000) return false;
  const A = toV(a), B = toV(b);
  const w = d / 6371;
  const n = Math.ceil(d / 10);
  // the first and last 30 km are not tested: a port sits on the coast, where 1:110m land is too coarse to say
  for (let k = 1; k < n; k++) {
    const t = k / n;
    if (t * d < 30 || (1 - t) * d < 30) continue;
    const s1 = Math.sin((1 - t) * w) / Math.sin(w), s2 = Math.sin(t * w) / Math.sin(w);
    const x = A[0] * s1 + B[0] * s2, y = A[1] * s1 + B[1] * s2, z = A[2] * s1 + B[2] * s2;
    if (onLand(Math.atan2(y, x) / R, Math.asin(z / Math.hypot(x, y, z)) / R)) return false;
  }
  return true;
};
// string-pulling: from each kept point, jump to the farthest later point in plain sight
function straighten(path) {
  const out = [path[0]];
  let i = 0;
  while (i < path.length - 1) {
    let j = i + 1;
    for (let k = Math.min(path.length - 1, i + 80); k > i + 1; k--)
      if (clear(path[i], path[k])) {
        j = k;
        break;
      }
    out.push(path[j]);
    i = j;
  }
  return out;
}

// a port joins the network at its nearest vertex
const snap = ([lat, lon]) => {
  let best = -1,
    d = Infinity;
  for (let i = 0; i < coords.length; i++) {
    if (part[i] !== main) continue;
    const x = km([lon, lat], coords[i]);
    if (x < d) {
      d = x;
      best = i;
    }
  }
  return { i: best, km: d };
};

function dijkstra(src, avoidSuez) {
  const dist = new Float64Array(coords.length).fill(Infinity);
  const prev = new Int32Array(coords.length).fill(-1);
  dist[src] = 0;
  const heap = [[0, src]];
  const push = (x) => {
    heap.push(x);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, u] = pop();
    if (d > dist[u]) continue;
    for (const [v, w] of adj[u]) {
      if (avoidSuez && suezNode[v]) continue;
      const nd = d + w;
      if (nd < dist[v]) {
        dist[v] = nd;
        prev[v] = u;
        push([nd, v]);
      }
    }
  }
  return { dist, prev };
}

// Douglas-Peucker on [lon, lat] (flat, fine at this tolerance), keeping the ends
function simplify(pts, tolDeg) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = -1,
      fd = 0;
    const [ax, ay] = pts[a],
      [bx, by] = pts[b];
    const dx = bx - ax,
      dy = by - ay,
      L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > fd) {
        fd = d;
        far = i;
      }
    }
    if (far > 0 && fd > tolDeg) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

const codes = Object.keys(PORTS).sort();
const outer = (c) => (APPROACH[c] ? APPROACH[c][APPROACH[c].length - 1] : PORTS[c]);
const snapped = Object.fromEntries(codes.map((c) => [c, snap(outer(c))]));
for (const c of codes) if (snapped[c].km > 150) console.warn(`${c} is ${snapped[c].km.toFixed(0)} km from the network`);

const r2 = (x) => Math.round(x * 100) / 100;
const routes = {};
let suezPairs = 0;
for (const avoid of [false, true]) {
  for (let ai = 0; ai < codes.length; ai++) {
    const A = codes[ai];
    const { dist, prev } = dijkstra(snapped[A].i, avoid);
    for (let bi = ai + 1; bi < codes.length; bi++) {
      const B = codes[bi];
      const t = snapped[B].i;
      if (!Number.isFinite(dist[t])) continue;
      const chain = [];
      for (let v = t; v !== -1; v = prev[v]) chain.push(v);
      chain.reverse();
      const viaSuez = chain.some((v) => suezNode[v]);
      const k = `${A}>${B}`;
      if (avoid) {
        // only where the shortest route takes the canal
        if (!routes[k]?.suez) continue;
        suezPairs++;
      }
      const ll = ([lat, lon]) => [lon, lat];
      const raw = [ll(PORTS[A]), ...(APPROACH[A] ?? []).map(ll), ...chain.map((v) => coords[v]), ...[...(APPROACH[B] ?? [])].reverse().map(ll), ll(PORTS[B])];
      const path = straighten(raw);
      let total = 0;
      for (let j = 1; j < path.length; j++) total += km(path[j - 1], path[j]);
      // unwrap longitudes so the path never jumps across the date line
      const un = [path[0]];
      for (let j = 1; j < path.length; j++) {
        let x = path[j][0];
        const p = un[j - 1][0];
        while (x - p > 180) x -= 360;
        while (x - p < -180) x += 360;
        un.push([x, path[j][1]]);
      }
      const simple = simplify(un, 0.15).slice(1, -1); // the ends are the ports themselves
      const way = simple.flatMap(([lon, lat]) => [r2(lat), r2(lon)]);
      routes[avoid ? `${k}|cape` : k] = { km: Math.round(total), suez: viaSuez, way };
    }
  }
}

const n = codes.length;
const kms = [];
const cape = {};
const paths = {};
for (let i = 0; i < n; i++)
  for (let j = i + 1; j < n; j++) {
    const k = `${codes[i]}>${codes[j]}`;
    const r = routes[k];
    kms.push(r ? r.km : 0);
    if (r) paths[k] = r.way;
    const c = routes[`${k}|cape`];
    if (c) {
      cape[kms.length - 1] = c.km;
      paths[`${k}|cape`] = c.way;
    }
  }
const head = `// Generated by scripts/gen-searoutes.mjs (#446). Do not edit by hand: change PORTS there and rebuild.
// Computed on Eurostat SeaRoute's maritime network (marnet, EUPL-1.2, built on Oak Ridge National Laboratory's CTA
// Global Shipping Lane Network) and straightened against Natural Earth 1:110m land. Only computed distances and
// simplified paths are here, not the network (THIRD_PARTY_NOTICES.md).
`;
const kmOut = `${head}// The ports by UN/LOCODE, in order, with where they are [lat, lon]
export const SEA_PORTS: [string, number, number][] = ${JSON.stringify(codes.map((c) => [c, ...PORTS[c]]))};
// Sailing km for each pair of ports i < j, pair by pair: (0,1), (0,2) ... (1,2) ...; 0 where no route was found
export const SEA_KM: number[] = ${JSON.stringify(kms)};
// For pairs whose shortest route passes the Suez Canal (by the pair's place in SEA_KM): km around the Cape of Good Hope
export const SEA_CAPE_KM: Record<number, number> = ${JSON.stringify(cape)};
`;
const pathOut = `${head}// Waypoints [lat, lon, lat, lon, ...] between the two ports, in sailing order from the first port named, keyed
// "A>B" with A before B alphabetically; "A>B|cape" is the route around the Cape of Good Hope where one is in seakm.ts
export const SEA_PATHS: Record<string, number[]> = {
${Object.entries(paths).map(([k, w]) => `  '${k}': [${w.join(',')}],`).join('\n')}
};
`;
writeFileSync(`${outPath}/seakm.ts`, kmOut);
writeFileSync(`${outPath}/seapaths.ts`, pathOut);
const pts = Object.values(paths).reduce((a, w) => a + w.length / 2, 0);
console.log(`${n} ports, ${Object.keys(paths).length} routes (${suezPairs} around the Cape), ${pts} waypoints; seakm.ts ${(kmOut.length / 1024).toFixed(0)} KB, seapaths.ts ${(pathOut.length / 1024).toFixed(0)} KB`);
