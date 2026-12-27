// The maps' basemap scales, labels and roads (#705): which Natural Earth scale draws at which zoom, labels that never
// overlap and grow denser as you zoom in, the road regions in view, and the shipped basemap files read back.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { ok, done } from './_ok';
import { BASEMAP } from '../../src/assets/basemap';
import { closeDateLine, decodeBasemap, nePlacesFrom, scaleAt, scaleRanges, ZOOM_10M, ZOOM_50M } from '../../src/kernel/basemapdata';
import { byClassText, cityCandidates, cityMinZoom, labelBox, layoutLabels, pinBox, regionsInView, roadLinesGeoJSON, ROADS_MIN_ZOOM, type LabelCandidate } from '../../src/kernel/maplabels';
import { decodeRoads } from '../../src/kernel/roads';
import { encodeBasemap } from '../../scripts/basemap-format.mjs';

// --- zoom switching
const both = { m50: true, m10: true };
ok('world view draws 1:110m', scaleAt(1, both) === '110m');
ok('middle zooms draw 1:50m', scaleAt(3, both) === '50m' && scaleAt(ZOOM_50M, both) === '50m');
ok('close zooms draw 1:10m', scaleAt(6, both) === '10m' && scaleAt(ZOOM_10M, both) === '10m');
ok('until 1:10m arrives, 1:50m stands in', scaleAt(6, { m50: true, m10: false }) === '50m');
ok('until anything arrives, 1:110m stands in', scaleAt(8, { m50: false, m10: false }) === '110m');
for (const have of [both, { m50: true, m10: false }, { m50: false, m10: true }, { m50: false, m10: false }]) {
  const r = scaleRanges(have);
  // exactly one scale draws at every zoom from 0 to 23.9, and it is the one scaleAt names
  let fine = true;
  for (let z = 0; z < 24; z += 0.1) {
    const on = (Object.keys(r) as (keyof typeof r)[]).filter((s) => z >= r[s][0] && z < r[s][1]);
    if (on.length !== 1 || on[0] !== scaleAt(z, have)) fine = false;
  }
  ok(`one land layer at every zoom (${JSON.stringify(have)})`, fine, JSON.stringify(r));
}

// --- labels
const proj = (lon: number, lat: number) => ({ x: (lon - 70) * 100, y: (25 - lat) * 100 });
const c = (id: string, text: string, lon: number, lat: number, priority: number, minZoom = 0, kind: LabelCandidate['kind'] = 'city'): LabelCandidate => ({ id, text, lon, lat, kind, priority, minZoom });
const two = layoutLabels([c('a', 'Mumbai', 72.8, 19, 1), c('b', 'Thane', 72.85, 19.02, 2)], 6, proj, 1000, 1000);
ok('a label overlapping a better one is left out', two.length === 1 && two[0].id === 'a', JSON.stringify(two.map((l) => l.id)));
const apart = layoutLabels([c('a', 'Mumbai', 72.8, 19, 1), c('b', 'Pune', 73.8, 18.5, 2)], 6, proj, 1000, 1000);
ok('labels apart are both shown', apart.length === 2);
const outside = layoutLabels([c('a', 'Delhi', 77, 28.6, 1)], 6, proj, 500, 500);
ok('a label outside the view is not shown', outside.length === 0);
ok('a label is not shown below its zoom', layoutLabels([c('a', 'Small town', 72, 20, 1, 7)], 6, proj, 1000, 1000).length === 0);
// no two placed boxes overlap, over a dense random field
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const field = Array.from({ length: 2000 }, (_, i) => c(`r${i}`, `Place ${i}`, 70 + rnd() * 10, 15 + rnd() * 10, rnd() * 100, rnd() * 9));
const boxesOk = (ls: { text: string; x: number; y: number }[]) => ls.every((a, i) => ls.every((b, j) => i >= j || (() => { const p = labelBox(a.text, a.x, a.y), q = labelBox(b.text, b.x, b.y); return !(p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3]); })()));
const count = (z: number) => layoutLabels(field, z, (lon, lat) => ({ x: (lon - 70) * 120, y: (25 - lat) * 80 }), 1200, 800);
const z3 = count(3),
  z6 = count(6),
  z8 = count(8);
ok('placed labels never overlap', boxesOk(z3) && boxesOk(z6) && boxesOk(z8));
ok('more labels as you zoom in', z3.length < z6.length && z6.length <= z8.length, `${z3.length}, ${z6.length}, ${z8.length}`);
ok('the most important labels win', z6.every((l) => l.minZoom <= 6));
// our sites are placed beyond the budget, but still never on top of each other
const sites = Array.from({ length: 60 }, (_, i) => c(`s${i}`, `S${i}`, 70 + (i % 10), 16 + Math.floor(i / 10), i, 0, 'site'));
const withSites = layoutLabels([...sites, ...field], 6, proj, 1000, 1000);
ok('sites first, and all that fit', withSites.filter((l) => l.kind === 'site').length === 60 && boxesOk(withSites));
ok('capitals and big places show earlier', cityMinZoom(0) < cityMinZoom(5) && cityMinZoom(5, 2) < cityMinZoom(5) && cityMinZoom(10) <= 8.5);

// --- the shipped files read back
const bm50 = decodeBasemap(gunzipSync(readFileSync('src/assets/basemap-50m.gz.wasm')));
const bm10 = decodeBasemap(gunzipSync(readFileSync('src/assets/basemap-10m.gz.wasm')));
ok('1:50m has land and borders', bm50.layers.land.features.length > 1000 && bm50.layers.borders.features.length > 100);
ok('1:10m has land, borders and state lines', bm10.layers.land.features.length > bm50.layers.land.features.length && bm10.layers.states?.features.length > 1000);
const points = (f: typeof bm10) => f.layers.land.features.reduce((a, x) => a + (x.geometry.coordinates as number[][][]).reduce((b, r) => b + r.length, 0), 0);
ok('1:10m is more detailed than 1:50m', points(bm10) > 3 * points(bm50), `${points(bm10)} vs ${points(bm50)}`);
// a point near the Mumbai coast lies inside some 1:10m land polygon ring box
const inBox = bm10.layers.land.features.some((f) => {
  const ring = (f.geometry.coordinates as [number, number][][])[0];
  const xs = ring.map((p) => p[0]),
    ys = ring.map((p) => p[1]);
  return Math.min(...xs) <= 73.8 && Math.max(...xs) >= 73.8 && Math.min(...ys) <= 18.5 && Math.max(...ys) >= 18.5;
});
ok('Pune is on 1:10m land', inBox);
const rt = decodeBasemap(encodeBasemap([{ id: 'l', type: 'line', geoms: [[[72.8771, 19.076], [-0.1276, 51.5072]]] }, { id: 'p', type: 'polygon', geoms: [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] }], { source: 't' }, 0.0005));
const back = rt.layers.l.features[0].geometry.coordinates as number[][];
ok('basemap format round-trips within its grid', Math.abs(back[0][0] - 72.8771) < 0.0003 && Math.abs(back[1][1] - 51.5072) < 0.0003 && rt.layers.p.features.length === 1);
const ne = nePlacesFrom(JSON.parse(gunzipSync(readFileSync('src/assets/ne-places.gz.wasm')).toString('utf8')));
ok('Natural Earth places include Mumbai and Pune', ne.some((p) => p.name === 'Mumbai') && ne.some((p) => p.name === 'Pune'), String(ne.length));
const cc = cityCandidates(ne);
const mumbai = cc.find((x) => x.text === 'Mumbai')!;
ok('Mumbai is labelled from a low zoom', mumbai.minZoom <= 3, String(mumbai.minZoom));

// --- roads
ok('no roads below the roads zoom', regionsInView([68, 15, 80, 22], ROADS_MIN_ZOOM - 0.1).length === 0);
ok('Maharashtra at zoom 6 is India', regionsInView([72, 16, 78, 21], 6).map((r) => r.id).join() === 'in');
ok('a view across the date line finds regions on either side', regionsInView([170, 40, 200, 60], 6).some((r) => r.id === 'ca' || r.id === 'us') || regionsInView([130, 30, 190, 50], 6).some((r) => r.id === 'jp'));
ok('mid-ocean has no road region', regionsInView([-30, -10, -20, 0], 7).length === 0);
const g = decodeRoads(gunzipSync(readFileSync('src/assets/roads.gz.wasm')));
const gj = roadLinesGeoJSON(g);
const links = gj.features.reduce((a, f) => a + f.geometry.coordinates.length, 0);
ok('every road edge is drawn once, by class', gj.features.length === 4 && links === g.nbr.length / 2, `${links} vs ${g.nbr.length / 2}`);
ok('km by class keeps the estimated ends apart', byClassText({ motorway: 120.4, primary: 30, estimated: 6 }) === '120 km motorway, 30 km primary; 6 km at the ends estimated (straight line × 1.3)');
// land across the date line (#854): no ring jumps from 180 to -180, which MapLibre draws as an edge round the world
type Ring = [number, number][];
const landRings: Record<string, Ring[]> = {
  '110m': (BASEMAP.land.features as { geometry: { coordinates: Ring[][] } }[]).flatMap((f) => f.geometry.coordinates.flat()),
  '50m': bm50.layers.land.features.flatMap((f) => f.geometry.coordinates as Ring[]),
  '10m': bm10.layers.land.features.flatMap((f) => f.geometry.coordinates as Ring[]),
};
for (const [id, rings] of Object.entries(landRings)) {
  ok(`1:${id} land has no edge across the world`, rings.every((r) => r.every((p, i) => i === 0 || Math.abs(p[0] - r[i - 1][0]) <= 180 || Math.abs(p[1]) === 90)));
  ok(`1:${id} land rings are closed`, rings.every((r) => Math.abs(r[0][0] - r[r.length - 1][0]) < 0.02 && Math.abs(r[0][1] - r[r.length - 1][1]) < 0.02));
  ok(`1:${id} land across the date line is still there`, rings.some((r) => r.some((p) => Math.abs(p[0]) > 180)));
}
const plain: Ring = [[0, 0], [1, 0], [1, 1], [0, 0]];
ok('a ring that stays on one side is left as it is', closeDateLine(plain) === plain);
ok('a ring across the date line carries on past 180', closeDateLine([[170, 0], [-179, 0], [-179, 1], [170, 0]]).join(' ') === '170,0 181,0 181,1 170,0');
ok('a ring round the pole is closed along it', closeDateLine([[-180, -80], [0, -70], [90, -70], [179, -80], [-180, -80]]).slice(-3).join(' ') === '180,-90 -180,-90 -180,-80');
// a pin the screen draws, with a name beside it (#1441)
const at = proj(73.79, 20);
const nashik = [c('t', 'Nashik', 73.79, 20, 1), c('u', 'Pune', 73.8, 18.5, 2)];
ok('a town under the pin and its name is left out, and one elsewhere is not', layoutLabels(nashik, 6, proj, 1000, 1000).length === 2 && layoutLabels(nashik, 6, proj, 1000, 1000, [pinBox('Nashik', at.x, at.y)]).map((l) => l.text).join() === 'Pune');
ok('a pin with no name takes only its own room', pinBox('', 100, 100)[2] < pinBox('Nashik', 100, 100)[2]);
done();
