// The place finder behind Network → Master data → Places (#375): type a name, pick a match, and the position,
// country, code and time zone come from an offline gazetteer shipped with the app (src/assets/places.gz.wasm,
// made by scripts/gen-places.mjs). No request leaves the page, so it works in the artifact as well as standalone.
// Cities of 5,000 people and more (GeoNames), airports with an IATA code (OpenFlights) and seaports with their
// UN/LOCODE (NGA World Port Index). A place too small to be listed is set by clicking the map instead.
import type { Location } from './ref';

export type PlaceKind = 'city' | 'airport' | 'port';
export interface Place {
  kind: PlaceKind;
  name: string;
  /** ISO 3166-1 alpha-2 */
  country: string;
  lat: number;
  lon: number;
  /** people, for a city; 0 otherwise */
  population: number;
  /** IATA for an airport, UN/LOCODE for a port, empty for a city */
  code: string;
  /** another name the place goes by, such as an airport's city */
  alt: string;
  tz: string;
}
export interface Gazetteer {
  places: Place[];
  sources: Record<string, string>;
  /** names folded for matching, one per place, built once */
  keys: string[];
}
type Row = [string, string, string, number, number, number, string, string, number];
interface File {
  v: number;
  sources: Record<string, string>;
  tzs: string[];
  rows: Row[];
}

const KIND: Record<string, PlaceKind> = { c: 'city', a: 'airport', p: 'port' };
/** Lower case, no accents, no punctuation: "Nhava Sheva (JNPT)" and "nhava sheva jnpt" match. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function gazetteerFrom(file: File): Gazetteer {
  const places = file.rows.map(([k, name, country, lat, lon, population, code, alt, tz]) => ({ kind: KIND[k] ?? 'city', name, country, lat, lon, population, code, alt, tz: file.tzs[tz] ?? 'UTC' }));
  return { places, sources: file.sources, keys: places.map((p) => fold(`${p.name} ${p.alt}`)) };
}

let loading: Promise<Gazetteer> | null = null;
/** The gazetteer, fetched and unpacked once (about 1 MB). */
export function loadGazetteer(): Promise<Gazetteer> {
  loading ??= (async () => {
    const res = await fetch(new URL('../assets/places.gz.wasm', import.meta.url));
    if (!res.ok || !res.body) throw new Error(`the place list did not load (${res.status})`);
    const text = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text();
    return gazetteerFrom(JSON.parse(text) as File);
  })();
  loading.catch(() => (loading = null));
  return loading;
}

/** Which kind of gazetteer entry suits a site type: a port wants a seaport, an airport an airport, the rest a town. */
export const kindFor = (k: Location['kind']): PlaceKind => (k === 'port' ? 'port' : k === 'airport' ? 'airport' : 'city');

/**
 * The best matches for what was typed, best first. A code (IATA or UN/LOCODE) typed in full ranks first, then a
 * name that matches exactly, then one that starts with the words typed, then one that contains them; within each,
 * the kind that suits the site type, then the bigger place. An optional country narrows the list.
 */
export function searchPlaces(g: Gazetteer, query: string, opts: { prefer?: PlaceKind; country?: string; limit?: number } = {}): Place[] {
  const q = fold(query);
  if (q.length < 2) return [];
  const code = query.trim().toUpperCase();
  const country = opts.country?.trim().toUpperCase();
  const scored: { p: Place; s: number }[] = [];
  for (let i = 0; i < g.places.length; i++) {
    const p = g.places[i];
    if (country && country.length === 2 && p.country !== country) continue;
    const key = g.keys[i];
    let s = 0;
    if (p.code && p.code === code) s = 100;
    else if (fold(p.name) === q) s = 80;
    else if (key.startsWith(q)) s = 60;
    else if (key.includes(` ${q}`)) s = 50;
    else if (key.includes(q)) s = 30;
    if (!s) continue;
    if (opts.prefer && p.kind === opts.prefer) s += 15;
    s += Math.min(10, Math.log10(1 + p.population));
    scored.push({ p, s });
  }
  return scored
    .sort((a, b) => b.s - a.s || a.p.name.localeCompare(b.p.name))
    .slice(0, opts.limit ?? 8)
    .map((x) => x.p);
}

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;
/** Great-circle distance in km. */
export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** The listed place nearest a point, and how far it is: a point set on the map borrows its time zone and country. */
export function nearestPlace(g: Gazetteer, lat: number, lon: number): { p: Place; km: number } | null {
  let best: { p: Place; km: number } | null = null;
  for (const p of g.places) {
    if (Math.abs(p.lat - lat) > 5 || Math.abs(p.lon - lon) > 8) continue;
    const d = km({ lat, lon }, p);
    if (!best || d < best.km) best = { p, km: d };
  }
  return best;
}

/** A short line for a match in the list: what it is, where, and the code. */
export function describePlace(p: Place): string {
  const what = p.kind === 'port' ? 'Seaport' : p.kind === 'airport' ? 'Airport' : p.population ? `Town of ${p.population.toLocaleString('en-IN')}` : 'Town';
  return [what, p.country, p.code, p.alt && p.kind !== 'port' ? p.alt : ''].filter(Boolean).join(' · ');
}
