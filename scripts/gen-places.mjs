// Builds src/assets/places.gz.wasm, the gazetteer the Master data place form searches (#375): cities of 5,000
// people and more (GeoNames, through all-the-cities), airports with an IATA code (OpenFlights, through
// airport-codes) and seaports with their UN/LOCODE (NGA World Port Index, through seaport-data-js), each with its
// IANA time zone from its coordinates (geo-tz). Gzipped JSON, named .gz.wasm because the artifact service serves
// that extension (#326, #359); the page unpacks it with DecompressionStream.
// The packages are not dependencies of the app. To rebuild, in an empty scratch folder:
//   npm init -y && npm i all-the-cities@3.1.0 airport-codes@1.0.2 seaport-data-js@2.0.0 geo-tz@8.1.11
//   node <repo>/scripts/gen-places.mjs <repo>/src/assets/places.gz.wasm
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const require = createRequire(process.cwd() + '/');
const cities = require('all-the-cities');
const airports = require('airport-codes').toJSON();
const { findPorts, getPortCount } = await import(require.resolve('seaport-data-js'));
const { find } = require('geo-tz/all'); // every zone, not those merged since 1970 (Rotterdam is Europe/Amsterdam, not Europe/Brussels)
const r4 = (x) => Math.round(x * 1e4) / 1e4;
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const isoByName = new Map();
for (const c of new Set(cities.map((c) => c.country))) { try { isoByName.set(names.of(c).toLowerCase(), c); } catch {} }
const alias = { 'united states': 'US', 'united kingdom': 'GB', 'russia': 'RU', 'south korea': 'KR', 'north korea': 'KP', 'vietnam': 'VN', 'iran': 'IR', 'syria': 'SY', 'laos': 'LA', 'taiwan': 'TW', 'czech republic': 'CZ', 'macedonia': 'MK', 'burma': 'MM', 'congo (kinshasa)': 'CD', 'congo (brazzaville)': 'CG', "cote d'ivoire": 'CI', 'virgin islands': 'VI', 'british virgin islands': 'VG', 'hong kong': 'HK', 'macau': 'MO', 'palestine': 'PS', 'tanzania': 'TZ', 'bolivia': 'BO', 'venezuela': 'VE', 'moldova': 'MD', 'brunei': 'BN', 'east timor': 'TL', 'cape verde': 'CV', 'swaziland': 'SZ', 'micronesia': 'FM', 'turkey': 'TR' };
const iso = (n) => alias[n.toLowerCase()] ?? isoByName.get(n.toLowerCase()) ?? '';
// English names people type for ports the World Port Index lists under another name
const PORT_ALT = { AEJEA: 'Jebel Ali', INNSA: 'JNPT, Nhava Sheva', AEKLF: 'Khor Fakkan', SAJED: 'Jeddah', OMSLL: 'Salalah', LKCMB: 'Colombo' };
const rows = [];
for (const c of cities) {
  if (c.population < 5000) continue;
  const [lon, lat] = c.loc.coordinates;
  rows.push(['c', c.name, c.country, r4(lat), r4(lon), c.population, '', c.altName && c.altName !== c.name ? c.altName : '']);
}
let apMiss = 0;
for (const a of airports) {
  if (!a.iata || a.iata.length !== 3) continue;
  const cc = iso(a.country);
  if (!cc) { apMiss++; continue; }
  rows.push(['a', a.name, cc, r4(+a.latitude), r4(+a.longitude), 0, a.iata, a.city && a.city !== a.name ? a.city : '']);
}
const n = await getPortCount();
const ports = await findPorts({}, { limit: n + 10 });
for (const p of ports) {
  if (p.latitude == null || p.longitude == null) continue;
  rows.push(['p', p.name, p.country_code ?? '', r4(p.latitude), r4(p.longitude), 0, p.locode ?? '', PORT_ALT[p.locode] ?? p.alternate_name ?? '']);
}
// time zones, from the coordinates
const tzs = []; const tzIndex = new Map();
for (const r of rows) {
  const tz = find(r[3], r[4])[0] ?? 'UTC';
  if (!tzIndex.has(tz)) { tzIndex.set(tz, tzs.length); tzs.push(tz); }
  r.push(tzIndex.get(tz));
}
const out = { v: 1, sources: { cities: 'GeoNames (CC BY 4.0), population 5,000 and over', airports: 'OpenFlights (ODbL)', ports: 'NGA World Port Index (public domain)', tz: 'timezone-boundary-builder (ODbL)' }, fields: ['kind', 'name', 'country', 'lat', 'lon', 'population', 'code', 'alt', 'tz'], tzs, rows };
writeFileSync(process.argv[2], gzipSync(JSON.stringify(out), { level: 9 }));
console.log({ cities: rows.filter((r) => r[0] === 'c').length, airports: rows.filter((r) => r[0] === 'a').length, ports: rows.filter((r) => r[0] === 'p').length, apMiss, tzs: tzs.length });
