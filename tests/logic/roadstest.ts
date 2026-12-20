// Road network (#458): the generator's graph building, the file format both ways, routing and its fallbacks, on a
// small made-up network. The real file is checked by its size and a few known distances once it is committed.
import { ok, done } from './_ok';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { buildGraph } from '../../scripts/gen-roads.mjs';
import { encodeRoads } from '../../scripts/roads-format.mjs';
import { decodeRoads, roadMatrix, roadMatrixRoutes, roadRoute, straightKm, ROAD_FACTOR } from '../../src/kernel/roads';

// a cross of two roads meeting at (19.0, 73.0), a branch, and a separate short road far away
const line = (hw: string, ...pts: [number, number][]) => ({ geometry: { type: 'LineString', coordinates: pts.map(([la, lo]) => [lo, la] as [number, number]) }, properties: { highway: hw } });
const feats = [
  line('trunk', [19.0, 72.5], [19.0, 72.75], [19.0, 73.0]),
  line('trunk', [19.0, 73.0], [19.0, 73.25], [19.0, 73.5]),
  line('primary', [18.5, 73.0], [18.75, 73.0], [19.0, 73.0]),
  line('primary_link', [19.0, 73.0], [19.5, 73.0]),
  line('residential', [19.0, 72.5], [18.5, 73.0]), // not a main road: ignored
  line('secondary', [10.0, 77.0], [10.01, 77.0]),
];
const g0 = buildGraph(feats, { minPiece: 50 });
ok('residential road left out, far stub dropped', g0.nodes.length === 5, `${g0.nodes.length} nodes`);
ok('the cross has four arms', g0.edges.length === 4, `${g0.edges.length} edges`);
ok('lengths along the road', Math.abs(g0.edges.reduce((s, e) => s + e[2], 0) / 1000 - (2 * 52.6 + 55.6 + 55.6)) < 2);
const twoPieces = buildGraph(feats, { minPiece: 2 });
ok('a piece above the minimum is kept', twoPieces.nodes.length === 7);

// mid-road points shared by two roads become junctions; a point used once is not
const sharedMid = buildGraph([line('primary', [20, 70], [20, 70.5], [20, 71]), line('primary', [19.5, 70.5], [20, 70.5])]);
ok('a crossing mid-road is a junction', sharedMid.nodes.length === 4 && sharedMid.edges.length === 3);
// a junction left with two roads after snapping is contracted
const chain = buildGraph([line('trunk', [21, 70], [21, 70.2]), line('trunk', [21, 70.2], [21, 70.4])]);
ok('a two-road junction is contracted', chain.nodes.length === 2 && chain.edges.length === 1);
// real roads have a point every 100 m or so, closer than the snap grid: the whole length must still count
const dense = (la0: number, la1: number, lo: number, n: number) => line('trunk', ...Array.from({ length: n }, (_, i) => [la0 + ((la1 - la0) * i) / (n - 1), lo] as [number, number]));
const one = buildGraph([dense(22, 22.1, 70, 100)], { minPiece: 1 });
ok('a densely drawn road keeps its full length', one.edges.length === 1 && Math.abs(one.edges[0][2] - 11_120) < 100, `${one.edges.map((e) => Math.round(e[2]))} m`);
// two carriageways 30 m apart, drawn densely: no edge comes out shorter than the straight line between its ends
const twin = buildGraph([dense(23, 23.2, 70, 150), dense(23.2, 23, 70.0003, 170), line('primary', [23.1, 69.9], [23.1, 70.1])], { minPiece: 1 });
const metresBetween = (e: number[]) => straightKm({ lat: twin.nodes[e[0]][0], lon: twin.nodes[e[0]][1] }, { lat: twin.nodes[e[1]][0], lon: twin.nodes[e[1]][1] }) * 1000;
ok('no edge shorter than its straight line', twin.edges.every((e) => e[2] >= metresBetween(e) - 1));

// format round trip
const g = decodeRoads(encodeRoads(g0.nodes, g0.edges, { sourceDate: '2026-12-19' }));
ok('nodes round trip', g.lat.length === g0.nodes.length && Math.abs(g.lat[0] - g0.nodes[0][0]) < 1e-5);
ok('both directions in the adjacency', g.off[g.lat.length] === 2 * g0.edges.length);

// routing
const west = { lat: 19.0, lon: 72.5 },
  east = { lat: 19.0, lon: 73.5 },
  south = { lat: 18.5, lon: 73.0 };
const r = roadRoute(g, west, east);
ok('routed along the trunk', r.routed && Math.abs(r.km - 105.2) < 1.5, r.km.toFixed(1));
ok('says it was routed, with the data date', /Routed on main roads .*2026-12-19/.test(r.note));
ok('km by class', Math.abs((r.byClass.trunk ?? 0) - r.km) < 0.01);
const corner = roadRoute(g, west, south);
ok('a corner goes through the junction', corner.routed && corner.km > straightKm(west, south) && corner.path.length >= 4);
const nearEnd = roadRoute(g, { lat: 19.05, lon: 72.5 }, east);
ok('a place off the road is snapped with the end estimated', nearEnd.routed && (nearEnd.byClass.estimated ?? 0) > 5 && /estimated/.test(nearEnd.note));
const far = roadRoute(g, { lat: 25, lon: 80 }, east);
ok('far from any road: straight line × 1.3', !far.routed && Math.abs(far.km - straightKm({ lat: 25, lon: 80 }, east) * ROAD_FACTOR) < 1e-6 && /more than 25 km/.test(far.note));
ok('no network: straight line × 1.3', !roadRoute(null, west, east).routed);
const matrix = roadMatrixRoutes(g, [west, east, south]);
ok('the matrix carries km by class for the transit estimate (#459)', Math.abs((matrix[0][1]?.byClass.trunk ?? 0) - (matrix[0][1]?.km ?? -1)) < 0.01 && (matrix[0][2]?.byClass.primary ?? 0) > 40);
ok('the plain matrix is the same km without the classes', roadMatrix(g, [west, east])[0][1] === matrix[0][1]?.km);
const split = decodeRoads(encodeRoads(twoPieces.nodes, twoPieces.edges, {}));
ok('separate networks do not join', !roadRoute(split, west, { lat: 10.0, lon: 77.0 }).routed);

// the shipped file reads, whether it is still the placeholder or the real network
const shipped = decodeRoads(gunzipSync(readFileSync('src/assets/roads.gz.wasm')));
ok('the shipped file reads', shipped.meta.placeholder === true || shipped.lat.length > 10_000);
if (!shipped.meta.placeholder) {
  const pl = (lat: number, lon: number) => ({ lat, lon });
  // published road distances, km: Mumbai-Pune about 150, Delhi-Jaipur about 280, Chennai-Bengaluru about 345
  for (const [name, a, b, km] of [
    ['Mumbai to Pune', pl(19.076, 72.8777), pl(18.5204, 73.8567), 150],
    ['Delhi to Jaipur', pl(28.6139, 77.209), pl(26.9124, 75.7873), 280],
    ['Chennai to Bengaluru', pl(13.0827, 80.2707), pl(12.9716, 77.5946), 345],
  ] as const) {
    const x = roadRoute(shipped, a, b);
    ok(`${name} within 5% of ${km} km`, x.routed && Math.abs(x.km - km) / km < 0.05, `${x.km.toFixed(0)} km`);
  }
}
done();
