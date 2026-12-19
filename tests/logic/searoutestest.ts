// Sea distances between ports (#446): a lane from Nhava Sheva to Hamburg sails through Suez over a realistic
// distance, two well-known pairs match published port-to-port tables, the Cape route is offered where the canal is
// avoided, the four hand-drawn pairs keep their distance, a port added under Master data is matched by its UN/LOCODE,
// a pair the table lacks falls back and says so, and carbon and the globe read the same figures.
import { ok, done } from './_ok';
import { drawnWay, networkWay, seaCode, seaKey, seaKm, seaLeg, SEA_DRAWN, SEA_SOURCE_LABEL } from '../../src/kernel/searoutes';
import { SEA_CAPE_KM, SEA_KM, SEA_PORTS } from '../../src/assets/seakm';
import { SEA_PATHS } from '../../src/assets/seapaths';
import { legKm, quoteCo2 } from '../../src/kernel/carbon';
import { route, setSeaPaths } from '../../src/kernel/geo';
import { toLonLat } from '../../src/kernel/netmap';
import { LOC, type Location } from '../../src/kernel/ref';

const NM = 1.852;
const R = Math.PI / 180;
const gc = (a: [number, number], b: [number, number]) => {
  const x = Math.sin(((b[0] - a[0]) * R) / 2) ** 2 + Math.cos(a[0] * R) * Math.cos(b[0] * R) * Math.sin(((b[1] - a[1]) * R) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
};
// points every few km along a path's straight steps (the table keeps only the turns)
const dense = (way: [number, number][]) => way.flatMap((p, i) => (i === 0 ? [p] : Array.from({ length: 20 }, (_, k) => [way[i - 1][0] + ((p[0] - way[i - 1][0]) * (k + 1)) / 20, way[i - 1][1] + ((p[1] - way[i - 1][1]) * (k + 1)) / 20] as [number, number])));
const passes = (way: [number, number][], at: [number, number], km: number) => dense(way).some((p) => gc(p, at) <= km);
const firstNear = (way: [number, number][], at: [number, number], km: number) => dense(way).findIndex((p) => gc(p, at) <= km);
const SUEZ: [number, number] = [30.6, 32.35];
const BAB: [number, number] = [12.6, 43.4];
const CAPE: [number, number] = [-35.5, 19.5];

// ---------- the table ----------
const n = SEA_PORTS.length;
ok('the table has a distance for every pair of its ports', SEA_KM.length === (n * (n - 1)) / 2 && SEA_KM.every((k) => k > 0), `${n} ports, ${SEA_KM.filter((k) => k <= 0).length} pairs without a route`);
ok('every route in the table has a path', Object.keys(SEA_PATHS).length === SEA_KM.length + Object.keys(SEA_CAPE_KM).length);
ok('the app’s own ports are all in the table', ['INNSA', 'INMUN', 'INMAA', 'CNSHA', 'SGSIN', 'AEJEA', 'NLRTM', 'DEHAM'].every((id) => seaCode(id) === id));
ok('a place that is not a port has no table code', seaCode('PNQ') === null && seaCode('BOM') === null && seaCode('NOWHERE') === null);

// ---------- Nhava Sheva to Hamburg ----------
const ham = seaLeg('INNSA', 'DEHAM');
ok('Nhava Sheva to Hamburg comes from the sailing network, through Suez', ham.source === 'network' && ham.suez === true && !ham.cape);
ok('its distance is about 6,200 to 6,800 nautical miles', ham.km / NM > 6200 && ham.km / NM < 6800, `${ham.km} km, ${Math.round(ham.km / NM)} nm`);
const hamWay = networkWay('INNSA', 'DEHAM', SEA_PATHS)!;
ok('its path passes the Suez Canal and the Bab el-Mandeb', passes(hamWay, SUEZ, 80) && passes(hamWay, BAB, 80), JSON.stringify(hamWay.slice(0, 6)));
ok('the path is in sailing order: the Arabian Sea before the Mediterranean', firstNear(hamWay, BAB, 80) >= 0 && firstNear(hamWay, BAB, 80) < firstNear(hamWay, SUEZ, 80));
ok('the distance is the same both ways', seaKm('DEHAM', 'INNSA') === ham.km);
const back = networkWay('DEHAM', 'INNSA', SEA_PATHS)!;
ok('and the path the other way is the same path reversed', JSON.stringify(back) === JSON.stringify([...hamWay].reverse()));

// ---------- published port-to-port distances ----------
const near = (a: string, b: string, nm: number, pct: number) => {
  const got = seaKm(a, b) / NM;
  return { pass: Math.abs(got / nm - 1) <= pct / 100, got: Math.round(got) };
};
const sr = near('CNSHA', 'NLRTM', 10525, 3);
ok('Shanghai to Rotterdam is within 3% of the published 10,525 nm', sr.pass, `${sr.got} nm`);
const sg = near('SGSIN', 'NLRTM', 8288, 3);
ok('Singapore to Rotterdam is within 3% of the published 8,288 nm', sg.pass, `${sg.got} nm`);

// ---------- around the Cape ----------
const cape = seaLeg('INNSA', 'DEHAM', { avoidSuez: true });
ok('avoiding Suez, Nhava Sheva to Hamburg goes round the Cape, much further', cape.source === 'network' && cape.cape && cape.suez === false && cape.km > ham.km * 1.5, `${cape.km} km`);
const capeWay = networkWay('INNSA', 'DEHAM', SEA_PATHS, { avoidSuez: true })!;
ok('the Cape path passes the Cape of Good Hope and not Suez', passes(capeWay, CAPE, 400) && !passes(capeWay, SUEZ, 200));
const noCanal = seaLeg('CNSHA', 'SGSIN', { avoidSuez: true });
ok('a pair that never takes the canal is unchanged when Suez is avoided', noCanal.km === seaKm('CNSHA', 'SGSIN') && !noCanal.cape && noCanal.suez === false);

// ---------- the four hand-drawn pairs ----------
for (const k of Object.keys(SEA_DRAWN)) {
  const [a, b] = k.split('>');
  const drawn: [number, number][] = [[LOC[a].lat, LOC[a].lon], ...drawnWay(a, b)!, [LOC[b].lat, LOC[b].lon]];
  let d = 0;
  for (let i = 1; i < drawn.length; i++) d += gc(drawn[i - 1], drawn[i]);
  const leg = seaLeg(a, b);
  ok(`${a} to ${b} now comes from the network, within 3% of its hand-drawn distance`, leg.source === 'network' && Math.abs(leg.km / d - 1) < 0.03, `${leg.km} km against ${Math.round(d)} km drawn`);
}

// ---------- ports added under Master data, and the fallback ----------
const add = (l: Location) => (LOC[l.id] = l);
add({ id: 'TEST_NGB', name: 'Ningbo terminal', code: 'CNNGB', kind: 'port', country: 'CN', lat: 29.93, lon: 121.85, tz: 'Asia/Shanghai' });
add({ id: 'TEST_PORT', name: 'A port not in the table', code: 'XXZZZ', kind: 'port', country: 'XX', lat: 10, lon: 60, tz: 'UTC' });
add({ id: 'TEST_DC', name: 'A warehouse with a port code', code: 'CNNGB', kind: 'dc', country: 'CN', lat: 29.9, lon: 121.6, tz: 'Asia/Shanghai' });
ok('a port added under Master data is matched by its UN/LOCODE', seaCode('TEST_NGB') === 'CNNGB' && seaLeg('TEST_NGB', 'INNSA').source === 'network');
ok('a place that is not a port is not matched, even with a port’s code', seaCode('TEST_DC') === null);
const fb = seaLeg('TEST_PORT', 'INNSA');
const straight = gc([10, 60], [LOC.INNSA.lat, LOC.INNSA.lon]);
ok('a pair the table lacks falls back to the straight line, and says so', fb.source === 'straight' && Math.abs(fb.km - straight) < 1 && fb.suez === null && /ships sail further/.test(SEA_SOURCE_LABEL[fb.source]), `${fb.km} km`);
ok('the fallback has no table key and no network path', seaKey('TEST_PORT', 'INNSA') === null && networkWay('TEST_PORT', 'INNSA', SEA_PATHS) === null);
ok('a leg that does not move, or to a place not on record, is 0 km', seaKm('INNSA', 'INNSA') === 0 && seaKm('INNSA', 'NOWHERE') === 0);
const saved = SEA_DRAWN['TEST_PORT>INNSA'];
SEA_DRAWN['TEST_PORT>INNSA'] = [[12, 65]];
const dr = seaLeg('INNSA', 'TEST_PORT');
ok('a hand-drawn pair the table lacks uses its waypoints, either way round', dr.source === 'drawn' && Math.abs(dr.km - (gc([10, 60], [12, 65]) + gc([12, 65], [LOC.INNSA.lat, LOC.INNSA.lon]))) < 1);
if (saved) SEA_DRAWN['TEST_PORT>INNSA'] = saved;
else delete SEA_DRAWN['TEST_PORT>INNSA'];
for (const id of ['TEST_NGB', 'TEST_PORT', 'TEST_DC']) delete LOC[id];

// ---------- one figure everywhere ----------
ok('carbon reads the sea distance from the same function', legKm('ocean', 'INNSA', 'DEHAM') === ham.km);
const q = quoteCo2('MAEU', 'ocean', 'INNSA', 'DEHAM', 10000);
ok('a sea leg’s emissions say where its distance came from', q.km === ham.km && q.seaSource === 'network');
ok('a road leg carries no sea source', quoteCo2('DLV', 'road', 'PNQ', 'INNSA', 10000).seaSource === undefined);
setSeaPaths(SEA_PATHS);
const globe = route('INNSA', 'DEHAM', 'ocean').pts.map((v) => {
  const [lon, lat] = toLonLat(v);
  return [lat, lon] as [number, number];
});
ok('the globe draws the same route, through Suez', passes(globe, SUEZ, 80) && passes(globe, BAB, 80));
const globeKm = route('INNSA', 'DEHAM', 'ocean').length * 6371;
ok('and its drawn length is within 5% of the sailing distance (it draws a simplified path)', Math.abs(globeKm / ham.km - 1) < 0.05, `${Math.round(globeKm)} km drawn`);

done();
