#!/usr/bin/env node
// Builds src/assets/roads.gz.wasm (#458) from OpenStreetMap roads exported as GeoJSON lines by osmium. Run on a
// machine that can download OpenStreetMap data: scripts/gen-roads.sh does every step. No dependencies beyond Node.
//   node scripts/gen-roads.mjs <roads.geojsonseq> [--out src/assets/roads.gz.wasm] [--snap 0.002] [--classes motorway,trunk,primary,secondary]
// Junctions are points shared by two or more roads, or road ends; points within the snap grid (about 220 m at
// 0.002 degrees) are merged so dual carriageways meet. Roads between junctions become one edge with their length
// along the road. Only the largest connected network, plus pieces of at least 50 junctions, is kept.
import { createReadStream, writeFileSync, mkdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { gzipSync } from 'node:zlib';
import { dirname } from 'node:path';
import { CLASSES, encodeRoads } from './roads-format.mjs';

const R = 6371008.8;
export function metres(a, b) {
  const p = Math.PI / 180;
  const dLa = (b[1] - a[1]) * p,
    dLo = (b[0] - a[0]) * p;
  const s = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * p) * Math.cos(b[1] * p) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
const classOf = (hw, classes) => {
  const base = String(hw ?? '').replace(/_link$/, '');
  const i = classes.indexOf(base);
  return i < 0 ? -1 : CLASSES.indexOf(base);
};

/** Pure: GeoJSON LineString features ([lon, lat] coordinates) → nodes [lat, lon][] and edges [u, v, metres, class][]. */
export function buildGraph(features, { snap = 0.002, classes = CLASSES, minPiece = 50 } = {}) {
  const key = ([lo, la]) => `${Math.round(la / snap)}:${Math.round(lo / snap)}`;
  const ways = [];
  const uses = new Map();
  for (const f of features) {
    const g = f?.geometry;
    if (!g || g.type !== 'LineString' || g.coordinates.length < 2) continue;
    const c = classOf(f.properties?.highway, classes);
    if (c < 0) continue;
    const ks = g.coordinates.map(key);
    ways.push({ coords: g.coordinates, ks, c });
    // a junction is a cell that two roads pass through, or a road end: count each cell once per road, or a road
    // with several points in one cell would make a junction at every cell along it
    const ends = new Set([ks[0], ks[ks.length - 1]]);
    for (const k of new Set(ks)) uses.set(k, (uses.get(k) ?? 0) + (ends.has(k) ? 2 : 1));
  }
  // junction ids, with a representative coordinate (the first seen)
  const id = new Map();
  const pos = [];
  const nodeOf = (k, coord) => {
    let n = id.get(k);
    if (n === undefined) {
      n = pos.length;
      id.set(k, n);
      pos.push([coord[1], coord[0]]);
    }
    return n;
  };
  const best = new Map(); // "u-v" -> [u, v, metres, class]: keep the shortest road between two junctions
  for (const w of ways) {
    let start = 0,
      acc = 0;
    for (let i = 1; i < w.coords.length; i++) {
      acc += metres(w.coords[i - 1], w.coords[i]);
      const last = i === w.coords.length - 1;
      if (!last && (uses.get(w.ks[i]) ?? 0) < 2) continue;
      const u = nodeOf(w.ks[start], w.coords[start]),
        v = nodeOf(w.ks[i], w.coords[i]);
      // points in the same snap cell are one junction: keep measuring until the road reaches another one, so
      // the length between them is not dropped
      if (u === v) continue;
      const k = u < v ? `${u}-${v}` : `${v}-${u}`;
      const prev = best.get(k);
      // never shorter than the straight line between the two junctions: a road can enter and leave a snap cell
      // anywhere in it, so the length along the road alone can undercount
      const m = Math.max(acc, metres([pos[u][1], pos[u][0]], [pos[v][1], pos[v][0]]));
      if (!prev || m < prev[2]) best.set(k, [u, v, m, Math.min(w.c, prev?.[3] ?? 99)]);
      start = i;
      acc = 0;
    }
  }
  let edges = [...best.values()];
  // contract junctions left with exactly two roads by snapping, so the file holds real junctions only
  const adj = () => {
    const a = pos.map(() => []);
    edges.forEach((e, i) => {
      a[e[0]].push(i);
      a[e[1]].push(i);
    });
    return a;
  };
  let a = adj();
  const dead = new Set();
  for (let n = 0; n < pos.length; n++) {
    const es = a[n].filter((i) => !dead.has(i));
    if (es.length !== 2) continue;
    const [e1, e2] = es.map((i) => edges[i]);
    const x = e1[0] === n ? e1[1] : e1[0],
      y = e2[0] === n ? e2[1] : e2[0];
    if (x === y || x === n || y === n) continue;
    dead.add(es[0]);
    dead.add(es[1]);
    const ne = [x, y, e1[2] + e2[2], Math.min(e1[3], e2[3])];
    edges.push(ne);
    a[x].push(edges.length - 1);
    a[y].push(edges.length - 1);
  }
  edges = edges.filter((_, i) => !dead.has(i));
  // connected pieces: keep the largest and any of at least minPiece junctions
  a = adj();
  const comp = new Int32Array(pos.length).fill(-1);
  const sizes = [];
  for (let s = 0; s < pos.length; s++) {
    if (comp[s] >= 0 || !a[s].length) continue;
    const c = sizes.length;
    let size = 0;
    const st = [s];
    comp[s] = c;
    while (st.length) {
      const n = st.pop();
      size++;
      for (const i of a[n]) {
        const m = edges[i][0] === n ? edges[i][1] : edges[i][0];
        if (comp[m] < 0) {
          comp[m] = c;
          st.push(m);
        }
      }
    }
    sizes.push(size);
  }
  const biggest = sizes.indexOf(Math.max(...sizes, 0));
  const keepC = (c) => c >= 0 && (c === biggest || sizes[c] >= minPiece);
  // renumber kept junctions in a spatial order (by a 0.5 degree cell, then latitude) so the deltas stay small
  const kept = pos.map((p, i) => i).filter((i) => keepC(comp[i]));
  const cell = (i) => Math.floor(pos[i][0] * 2) * 1000 + Math.floor(pos[i][1] * 2);
  kept.sort((x, y) => cell(x) - cell(y) || pos[x][0] - pos[y][0]);
  const re = new Int32Array(pos.length).fill(-1);
  kept.forEach((old, i) => (re[old] = i));
  return {
    nodes: kept.map((i) => pos[i]),
    edges: edges.filter((e) => re[e[0]] >= 0 && re[e[1]] >= 0).map(([u, v, m, c]) => [re[u], re[v], m, c]),
    pieces: sizes.filter((s, c) => keepC(c)).length,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, d) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : d;
  };
  const input = args.find((x) => !x.startsWith('--') && args[args.indexOf(x) - 1]?.startsWith('--') !== true);
  if (!input) {
    console.error('usage: node scripts/gen-roads.mjs <roads.geojsonseq> [--out file] [--snap 0.002] [--classes motorway,trunk,primary,secondary] [--source-date YYYY-MM-DD]');
    process.exit(1);
  }
  const out = opt('out', 'src/assets/roads.gz.wasm');
  const snap = Number(opt('snap', '0.002'));
  const classes = opt('classes', CLASSES.join(',')).split(',');
  const features = [];
  const rl = createInterface({ input: createReadStream(input), crlfDelay: Infinity });
  for await (let line of rl) {
    line = line.replace(/^\x1e/, '').trim(); // osmium's geojsonseq may start records with RS
    if (!line) continue;
    try {
      const f = JSON.parse(line);
      features.push({ geometry: f.geometry, properties: { highway: f.properties?.highway } });
    } catch {
      /* skip a broken line */
    }
  }
  console.log(`read ${features.length.toLocaleString()} roads`);
  const g = buildGraph(features, { snap, classes });
  const km = g.edges.reduce((s, e) => s + e[2], 0) / 1000;
  const box = g.nodes.reduce((b, [la, lo]) => [Math.min(b[0], la), Math.min(b[1], lo), Math.max(b[2], la), Math.max(b[3], lo)], [90, 180, -90, -180]);
  const bbox = g.nodes.length ? box.map((x) => Math.round(x * 100) / 100) : null;
  const meta = { region: opt('region', 'in'), bbox, source: 'OpenStreetMap contributors', licence: 'ODbL 1.0', extract: opt('source', 'Geofabrik india-latest.osm.pbf'), sourceDate: opt('source-date', new Date().toISOString().slice(0, 10)), classes, snapDeg: snap, nodes: g.nodes.length, edges: g.edges.length, km: Math.round(km) };
  const gz = gzipSync(encodeRoads(g.nodes, g.edges, meta), { level: 9 });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, gz);
  console.log(`${g.nodes.length.toLocaleString()} junctions, ${g.edges.length.toLocaleString()} roads, ${Math.round(km).toLocaleString()} km in ${g.pieces} piece(s)`);
  console.log(`wrote ${out}: ${(gz.length / 1048576).toFixed(2)} MB`);
  if (gz.length > 3 * 1048576) console.log('Over 3 MB: try --classes motorway,trunk,primary or --snap 0.003');
}
if (import.meta.url === `file://${process.argv[1]}`) main();
