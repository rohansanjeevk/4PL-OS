// Reference data from a spreadsheet (#371): clients, carriers and warehouses, and sites, from Excel or CSV, on
// the flow of #317 (sheets.ts): the OS guesses the columns, a person checks the mapping, and every problem is
// listed by row before anything is written. The rows that pass become the REF_CLIENT_SET, REF_PARTY_SET and
// REF_LOCATION_SET events Setup already writes, through `importReference` (admins only, checked in `put`).
//
// A re-import updates: a row is matched to a record on record by its id, then its code, then its exact name,
// and only rows that differ are written. The reader counts what will be added, changed and left alone before
// anything is written. Built-in records cannot be changed here (Setup does not let anyone change them either).
//
// Suppliers: the OS has no supplier kind of partner. A supplier is the place a client's orders ship from
// (onboarding.ts), so a supplier goes on the sites sheet as a plant, and a supplier row on the carriers sheet
// is a row problem that says so.
//
// Lanes (#370's REF_LANE_SET) come one row per leg, grouped by lane id, and are checked by `laneErrors` itself,
// against the places and clients on record plus those added by the same workbook: a workbook can bring new sites
// and the lanes between them in one run, and the sites are written before the lanes.
//
// GST details (#435, after #384): optional GSTIN, GST state and Reverse charge columns on the clients and carriers
// sheets, checked with gst.ts. A column left out of the file keeps what is on record; a blank cell in a column
// that is there clears it.
//
// Nothing here touches the store, and the record lists are passed in, so the tests can feed them.
import type { Client, Location, Party } from './ref';
import { guessMapping, missingFields, normHeader, toRecords, type RowError, type SheetKind, type SheetMapping, type SheetSpec, type Col } from './sheets';
import { laneErrors, type Lane, type LaneLeg } from './lanes';
import { refId } from './work';
import { GST_STATES, cleanGstin, gstPartyErrors, stateName, type GstParty } from './gst';
import type { Mode } from './types';

export type RefKind = 'clients' | 'parties' | 'sites';
export const REF_KINDS: RefKind[] = ['clients', 'parties', 'sites'];
/** What Master data's importer takes: the three record sheets and the lane sheet. */
export type ImportKind = RefKind | 'lanes';
export const IMPORT_KINDS: ImportKind[] = ['clients', 'parties', 'sites', 'lanes'];
type Rec = { id: string; name: string; code?: string };

/** The records a reader matches against: every one on record (built in or added, removed ones too). */
export interface RefKnown<T extends Rec> {
  list: (T & { removed?: boolean })[];
  builtin: (id: string) => boolean;
  /** ids already in use, which a new record may not take */
  taken: (id: string) => boolean;
}
export interface RefRow<T> {
  row: number;
  rec: T;
  status: 'add' | 'change';
  /** the labels of the fields that differ from the record on record, or "restored" for a removed one */
  changes: string[];
}
export interface RefRead<T> {
  write: RefRow<T>[];
  errors: RowError[];
  rows: number;
  counts: { added: number; changed: number; unchanged: number };
}

const low = (s: string) => s.trim().toLowerCase();
const get = (r: Record<string, string>, m: SheetMapping, k: string) => (m[k] ? (r[m[k]] ?? '').trim() : '');

/**
 * The shared part of the three readers: missing columns, matching, ids, duplicates in the file, built-in records,
 * and the counts. `build` reads one row's own fields (without the id) and pushes its problems.
 */
function readRef<T extends Rec>(kind: RefKind, rows: string[][], m: SheetMapping, known: RefKnown<T>, fields: Record<string, string>, build: (g: (k: string) => string, err: string[]) => Omit<T, 'id'> | null): RefRead<T> {
  const { records } = toRecords(rows);
  const out: RefRead<T> = { write: [], errors: [], rows: records.length, counts: { added: 0, changed: 0, unchanged: 0 } };
  const miss = missingFields(m, kind as SheetKind);
  if (miss.length) return { ...out, errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }] };
  const seen = new Map<string, number>(); // id, code or name -> the row that first named it
  const fresh = new Set<string>(); // ids given to new records in this file
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k);
    const err: string[] = [];
    const v = build(g, err);
    if (!v || err.length) {
      out.errors.push(...(err.length ? err : ['row could not be read']).map((msg) => ({ row, msg })));
      continue;
    }
    const idRaw = g('id');
    const code = 'code' in v ? String((v as { code?: string }).code ?? '') : '';
    const match = idRaw ? known.list.find((x) => low(x.id) === low(idRaw)) : (code && known.list.find((x) => x.code && low(x.code) === low(code))) || known.list.find((x) => low(x.name) === low(v.name));
    let id: string;
    if (match) id = match.id;
    else if (idRaw) id = idRaw.toUpperCase().replace(/[^A-Z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20);
    else id = refId(code || v.name, (x) => known.taken(x) || fresh.has(x));
    if (!id) {
      out.errors.push({ row, msg: `id "${idRaw}" has no letters or digits` });
      continue;
    }
    // the same record twice in one file: the same id, code or name as an earlier row
    const keys = [`i:${low(id)}`, ...(code ? [`c:${low(code)}`] : []), `n:${low(v.name)}`];
    const first = keys.map((x) => seen.get(x)).find((x) => x != null);
    if (first != null) {
      out.errors.push({ row, msg: `the same record as row ${first}` });
      continue;
    }
    for (const x of keys) seen.set(x, row);
    // a changed record keeps what the sheet does not carry (GST details, #384), so an import never wipes them
    const { removed: _gone, ...kept } = (match ?? {}) as T & { removed?: boolean };
    void _gone;
    const rec = { ...kept, ...(v as object), id } as T;
    if (!match) {
      fresh.add(id);
      out.write.push({ row, rec, status: 'add', changes: [] });
      out.counts.added++;
      continue;
    }
    const changes = Object.entries(fields).filter(([k]) => k !== 'id' && String((match as Record<string, unknown>)[k] ?? '') !== String((rec as Record<string, unknown>)[k] ?? '')).map(([, label]) => label);
    if (match.removed) changes.push('restored');
    if (!changes.length) {
      out.counts.unchanged++;
      continue;
    }
    if (known.builtin(id)) {
      out.errors.push({ row, msg: `${match.name} is built in and cannot be changed (${changes.join(', ').toLowerCase()} differ)` });
      continue;
    }
    out.write.push({ row, rec, status: 'change', changes });
    out.counts.changed++;
  }
  out.errors.sort((a, b) => a.row - b.row);
  return out;
}

// ---------------- GST details (#435) ----------------
const GST_FIELDS = { gstin: 'GSTIN', state: 'GST state', reverseCharge: 'Reverse charge' };
const RC_YES = new Set(['yes', 'y', 'true', '1', 'x', 'rcm', 'reverse charge']);
const RC_NO = new Set(['', 'no', 'n', 'false', '0', '-']);
/** A GST state from a code ("27", "7") or a name ("Maharashtra"), or undefined. */
export function gstStateOf(raw: string): string | undefined {
  const t = raw.trim();
  if (/^\d{1,2}$/.test(t)) {
    const c = t.padStart(2, '0');
    return GST_STATES[c] ? c : undefined;
  }
  const n = low(t);
  return Object.keys(GST_STATES).find((c) => low(GST_STATES[c]) === n);
}
/** The GST columns of a row that are in the file, checked; a column left out is not returned, so the record keeps it. */
function readGst(g: (k: string) => string, m: SheetMapping, err: string[], rcOk: boolean, rcWhy: string): Partial<GstParty> {
  if (!m.gstin && !m.state && !m.reverseCharge) return {};
  const out: Partial<GstParty> = {};
  if (m.gstin) out.gstin = cleanGstin(g('gstin')) || undefined;
  if (m.state) {
    const raw = g('state');
    out.state = raw ? gstStateOf(raw) : undefined;
    if (raw && !out.state) err.push(`GST state "${raw}" is not a state name or GST state code`);
  }
  if (m.reverseCharge) {
    const raw = low(g('reverseCharge'));
    if (RC_YES.has(raw)) out.reverseCharge = true;
    else if (RC_NO.has(raw)) out.reverseCharge = undefined;
    else err.push(`reverse charge "${g('reverseCharge')}" is not yes or no`);
    if (out.reverseCharge && !rcOk) err.push(rcWhy);
  }
  // the GSTIN's own checks, and that it agrees with the state; only for what the file gives
  for (const e of gstPartyErrors({ gstin: out.gstin, state: out.state, reverseCharge: m.gstin ? out.reverseCharge : undefined })) err.push(`GSTIN: ${e.charAt(0).toLowerCase()}${e.slice(1).replace(/\.$/, '')}`);
  return out;
}
/** The GST columns of a record for an export, in the words the reader takes back. */
const gstCells = (x: GstParty) => ({ gstin: x.gstin ?? '', state: x.state ? stateName(x.state) : '', reverseCharge: x.reverseCharge ? 'yes' : '' });

// ---------------- clients ----------------
const CLIENT_FIELDS = { id: 'Id', name: 'Client name', short: 'Short name', sla: 'Service level', ...GST_FIELDS };
export function readClients(rows: string[][], m: SheetMapping, known: RefKnown<Client>): RefRead<Client> {
  return readRef('clients', rows, m, known, CLIENT_FIELDS, (g, err) => {
    const name = g('name');
    if (name.length < 2) err.push(name ? `client name "${name}" is too short` : 'no client name');
    const slaRaw = low(g('sla'));
    const sla = !slaRaw ? 'standard' : /^prem/.test(slaRaw) ? 'premium' : /^stand/.test(slaRaw) ? 'standard' : undefined;
    if (!sla) err.push(`service level "${g('sla')}" is not standard or premium`);
    const gst = readGst(g, m, err, true, '');
    return { name, short: (g('short') || name.split(/\s+/)[0] || '').slice(0, 18), sla: sla ?? 'standard', ...gst };
  });
}

// ---------------- carriers and warehouses ----------------
const PARTY_KIND: Record<string, Party['kind']> = {};
for (const [k, words] of Object.entries({ ocean: ['ocean', 'ocean carrier', 'sea', 'shipping line', 'line', 'nvocc', 'sea freight'], air: ['air', 'airline', 'air carrier', 'air freight'], road: ['road', 'road haulier', 'haulier', 'haulage', 'trucking', 'trucker', 'truck', 'transporter'], warehouse: ['warehouse', '3pl', 'wms', 'storage', 'warehousing'] }))
  for (const w of words) PARTY_KIND[normHeader(w)] = k as Party['kind'];
export const SUPPLIER_TO_SITES = 'a supplier is kept as a site, the place orders ship from: put this row on the sites sheet with type plant';
const PARTY_FIELDS = { id: 'Id', name: 'Name', kind: 'Type', code: 'Code', feed: 'Status data arrives as', ...GST_FIELDS };
export function readParties(rows: string[][], m: SheetMapping, known: RefKnown<Party>): RefRead<Party> {
  return readRef('parties', rows, m, known, PARTY_FIELDS, (g, err) => {
    const name = g('name');
    if (name.length < 2) err.push(name ? `name "${name}" is too short` : 'no name');
    const kindRaw = normHeader(g('kind'));
    const kind = PARTY_KIND[kindRaw];
    if (/supplier|vendor|manufacturer|factory/.test(kindRaw)) err.push(SUPPLIER_TO_SITES);
    else if (!kind) err.push(g('kind') ? `type "${g('kind')}" is not ocean, air, road or warehouse` : 'no type');
    const code = (g('code') || refId(name || 'X', () => false)).toUpperCase().slice(0, 14);
    const gst = readGst(g, m, err, kind === 'road', 'reverse charge applies only to a road haulier that bills no GST');
    return { name, kind: kind ?? 'road', code, feed: g('feed') || 'Manual / email', ...gst };
  });
}

// ---------------- sites ----------------
const SITE_KIND: Record<string, Location['kind']> = {};
for (const [k, words] of Object.entries({ port: ['port', 'seaport', 'sea port', 'terminal'], airport: ['airport', 'air port'], dc: ['dc', 'distribution centre', 'distribution center', 'warehouse', 'depot', 'hub'], plant: ['plant', 'factory', 'supplier', 'supplier site', 'mill', 'manufacturer'], customer: ['customer', 'customer site', 'consignee', 'store'] }))
  for (const w of words) SITE_KIND[normHeader(w)] = k as Location['kind'];
/** Countries that span more than one time zone: a site there needs its own. */
const MANY_ZONES = new Set(['US', 'CA', 'RU', 'AU', 'BR', 'MX', 'ID', 'KZ', 'MN', 'CD', 'CL']);
/**
 * Rough bounding boxes per country (#481), [lat from, lat to, lon from, lon to], generous on purpose: the
 * check is there to catch a point in the wrong part of the world (latitude and longitude swapped, most
 * often), not to police a border. A country with no box here is not checked.
 */
const COUNTRY_BOX: Record<string, [number, number, number, number][]> = {
  IN: [[6.5, 37.5, 68, 97.5]], CN: [[17.5, 54, 73, 135.5]], SG: [[1.1, 1.5, 103.5, 104.1]], AE: [[22.5, 26.5, 51, 56.5]],
  NL: [[50.7, 53.6, 3.2, 7.3]], DE: [[47.2, 55.1, 5.8, 15.1]], US: [[17.5, 72, -172, -65], [13.2, 13.7, 144.6, 145]],
  CA: [[41.5, 84, -141, -52]], MX: [[14, 32.8, -118.5, -86.5]], BR: [[-34, 5.5, -74, -34.5]], AU: [[-44, -9.5, 112, 154]],
  NZ: [[-47.5, -33.5, 165.5, 179], [-44.5, -43.5, -177.5, -175.5]], JP: [[23.5, 46, 128.5, 146.5]], KR: [[33, 39.5, 124.5, 130]],
  TW: [[21.5, 25.5, 119.5, 122.5]], HK: [[22.1, 22.6, 113.8, 114.5]], ID: [[-11.5, 6.5, 94.5, 141.5]], MY: [[0.7, 7.6, 99, 119.6]],
  TH: [[5.5, 20.6, 97.2, 105.8]], VN: [[8, 23.5, 102, 110]], PH: [[4, 21.5, 116, 127]], MM: [[9, 28.7, 92, 101.2]],
  BD: [[20.5, 26.8, 88, 92.8]], LK: [[5.8, 10, 79.5, 82]], PK: [[23, 37.2, 60.8, 77.9]], NP: [[26, 30.6, 80, 88.3]],
  BT: [[26.7, 28.4, 88.7, 92.2]], MV: [[0.6, 7.2, 72.5, 73.9]], KH: [[10.3, 14.8, 102.3, 107.7]], LA: [[13.9, 22.6, 100, 107.8]],
  BN: [[4.5, 5.1, 114.6, 115.4]], SA: [[16, 32.3, 34.5, 55.8]], QA: [[24.4, 26.3, 50.7, 51.7]], KW: [[28.4, 30.2, 46.5, 48.6]],
  OM: [[16.5, 26.5, 51.8, 59.9]], BH: [[25.7, 26.4, 50.3, 50.9]], TR: [[35.8, 42.3, 25.5, 45]], IR: [[25, 39.8, 44, 63.4]],
  IQ: [[29, 37.4, 38.8, 48.6]], IL: [[29.4, 33.4, 34.2, 35.9]], JO: [[29.1, 33.4, 34.9, 39.3]], LB: [[33, 34.8, 35.1, 36.7]],
  YE: [[12, 19, 42.5, 55.1]], GB: [[49.8, 61, -8.7, 1.9]], IE: [[51.3, 55.5, -10.7, -5.9]], FR: [[41, 51.2, -5.2, 9.7]],
  ES: [[35.8, 44, -9.5, 4.4], [27.5, 29.5, -18.3, -13.3]], IT: [[35.4, 47.2, 6.5, 18.6]], PT: [[36.8, 42.2, -9.6, -6], [32.5, 33.2, -17.3, -16.2], [36.9, 39.8, -31.3, -24.8]],
  BE: [[49.4, 51.6, 2.4, 6.5]], LU: [[49.4, 50.2, 5.7, 6.6]], PL: [[48.9, 55, 14, 24.2]], CZ: [[48.5, 51.1, 12, 18.9]],
  AT: [[46.3, 49.1, 9.5, 17.2]], CH: [[45.8, 47.9, 5.9, 10.6]], SE: [[55, 69.2, 10.9, 24.2]],
  NO: [[57.8, 71.3, 4.5, 31.2], [76.5, 81.5, 10, 35]], DK: [[54.5, 57.8, 8, 15.2], [59, 84, -58, -20], [61.3, 62.5, -7.7, -6.2]],
  FI: [[59.7, 70.2, 19, 31.6]], GR: [[34.7, 41.8, 19.3, 29.7]], HU: [[45.7, 48.6, 16.1, 22.9]], RO: [[43.6, 48.3, 20.2, 29.8]],
  BG: [[41.2, 44.3, 22.3, 28.7]], HR: [[42.3, 46.6, 13.5, 19.5]], SI: [[45.4, 46.9, 13.3, 16.6]], SK: [[47.7, 49.7, 16.8, 22.6]],
  LT: [[53.9, 56.5, 20.9, 26.9]], LV: [[55.6, 58.1, 20.9, 28.3]], EE: [[57.5, 59.7, 21.7, 28.2]], UA: [[44.3, 52.4, 22.1, 40.2]],
  BY: [[51.2, 56.2, 23.1, 32.8]], RS: [[42.2, 46.2, 18.8, 23.1]], BA: [[42.5, 45.3, 15.7, 19.7]], AL: [[39.6, 42.7, 19.2, 21.1]],
  MK: [[40.8, 42.4, 20.4, 23]], ME: [[41.8, 43.6, 18.4, 20.4]], MT: [[35.7, 36.2, 14.1, 14.7]], CY: [[35, 35.8, 32.2, 34.7]],
  IS: [[63.2, 66.6, -24.6, -13.4]], RU: [[41, 82, 19, 180], [41, 72, -180, -168]], KZ: [[40.5, 55.5, 46.5, 87.5]],
  MN: [[41.5, 52.2, 87.7, 120]], ZA: [[-35, -22, 16, 33]], EG: [[22, 31.7, 24.6, 36]], KE: [[-5.1, 5.1, 33.9, 42]],
  NG: [[4.2, 13.9, 2.6, 15]], GH: [[4.7, 11.2, -3.3, 1.3]], CI: [[4.3, 10.8, -8.6, -2.4]], SN: [[12.3, 16.7, -17.6, -11.3]],
  MA: [[27.6, 36, -17.3, -1]], DZ: [[18.9, 37.2, -8.7, 12]], TN: [[30.2, 37.4, 7.5, 11.6]], ET: [[3.3, 14.9, 32.9, 43.2]],
  TZ: [[-11.8, -0.9, 29.3, 40.5]], AO: [[-18.1, -4.4, 11.6, 24.1]], MZ: [[-27, -10.4, 32.6, 40.9]], ZM: [[-18.1, -8.2, 21.9, 33.7]],
  UG: [[-1.5, 4.3, 29.5, 35.1]], RW: [[-3, -1, 28.8, 30.9]], CM: [[1.6, 13.1, 8.4, 16.2]], MU: [[-20.6, -19.9, 57.2, 57.9]],
  CL: [[-56, -17, -76, -66], [-27.2, -27, -109.5, -109.2]], AR: [[-55.2, -21.7, -73.6, -53.5]], PE: [[-18.5, 0, -81.4, -68.6]],
  CO: [[-4.3, 13.5, -79.1, -66.8]],
};
const inCountry = (country: string, lat: number, lon: number) => {
  const boxes = COUNTRY_BOX[country];
  return !boxes || boxes.some(([a, b, c, d]) => lat >= a && lat <= b && lon >= c && lon <= d);
};
const countryLabel = (country: string) => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(country) ?? country;
  } catch {
    return country;
  }
};
export const validZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
const SITE_FIELDS = { id: 'Id', name: 'Name', kind: 'Type', code: 'Code', country: 'Country', lat: 'Latitude', lon: 'Longitude', tz: 'Time zone' };
export function readSites(rows: string[][], m: SheetMapping, known: RefKnown<Location>): RefRead<Location> {
  /** a country's zone, from the places on record there, when they agree and the country has only one */
  const zoneOf = (country: string) => {
    if (MANY_ZONES.has(country)) return undefined;
    const zones = new Set(known.list.filter((l) => l.country === country).map((l) => l.tz));
    return zones.size === 1 ? [...zones][0] : undefined;
  };
  return readRef('sites', rows, m, known, SITE_FIELDS, (g, err) => {
    const name = g('name');
    if (name.length < 2) err.push(name ? `name "${name}" is too short` : 'no name');
    const kind = SITE_KIND[normHeader(g('kind'))];
    if (!kind) err.push(g('kind') ? `type "${g('kind')}" is not port, airport, distribution centre, plant or customer site` : 'no type');
    const country = g('country').toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) err.push(country ? `country "${g('country')}" is not a two-letter code` : 'no country');
    const num = (s: string) => (s === '' ? NaN : Number(s.replace(',', '.')));
    const lat = num(g('lat')),
      lon = num(g('lon'));
    if (!(Math.abs(lat) <= 90)) err.push(`latitude "${g('lat')}" is not a number from -90 to 90`);
    if (!(Math.abs(lon) <= 180)) err.push(`longitude "${g('lon')}" is not a number from -180 to 180`);
    if (/^[A-Z]{2}$/.test(country) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !inCountry(country, lat, lon))
      err.push(
        `the point ${lat}, ${lon} is not in ${countryLabel(country)} (${country})` +
          (Math.abs(lon) <= 90 && inCountry(country, lon, lat) ? ': are latitude and longitude swapped?' : ': check the country and the coordinates'),
      );
    let tz = g('tz');
    if (tz && !validZone(tz)) err.push(`time zone "${tz}" is not one the browser knows (e.g. Asia/Kolkata)`);
    if (!tz && /^[A-Z]{2}$/.test(country)) {
      tz = zoneOf(country) ?? '';
      if (!tz) err.push(`no time zone, and ${country} has none on record or has several: add a Time zone column (e.g. Asia/Kolkata)`);
    }
    const code = (g('code') || refId(name || 'X', () => false)).toUpperCase().slice(0, 14);
    return { name, kind: kind ?? 'dc', code, country, lat, lon, tz };
  });
}

// ---------------- templates and exports ----------------
const COLS: Record<RefKind, Col[]> = {
  clients: [
    { key: 'id', label: 'Id' },
    { key: 'name', label: 'Client name' },
    { key: 'short', label: 'Short name' },
    { key: 'sla', label: 'Service level' },
    { key: 'gstin', label: 'GSTIN' },
    { key: 'state', label: 'GST state' },
    { key: 'reverseCharge', label: 'Reverse charge' },
  ],
  parties: [
    { key: 'id', label: 'Id' },
    { key: 'name', label: 'Name' },
    { key: 'kind', label: 'Type' },
    { key: 'code', label: 'Code' },
    { key: 'feed', label: 'Status data arrives as' },
    { key: 'gstin', label: 'GSTIN' },
    { key: 'state', label: 'GST state' },
    { key: 'reverseCharge', label: 'Reverse charge' },
  ],
  sites: [
    { key: 'id', label: 'Id' },
    { key: 'name', label: 'Name' },
    { key: 'kind', label: 'Type' },
    { key: 'code', label: 'Code' },
    { key: 'country', label: 'Country' },
    { key: 'lat', label: 'Latitude', type: 'number', dp: 4 },
    { key: 'lon', label: 'Longitude', type: 'number', dp: 4 },
    { key: 'tz', label: 'Time zone' },
  ],
};
export const REF_TITLE: Record<ImportKind, string> = { clients: 'Clients', parties: 'Carriers and warehouses', sites: 'Sites and suppliers', lanes: 'Lanes' };
export const REF_HELP: Record<ImportKind, string> = {
  lanes: 'One row per leg; rows with the same lane id make one lane, in the order of the Leg column (or of the rows). From and To are place ids, codes or names. Legs must join up; a warehouse stay starts and ends at the same site and has dwell hours.',
  clients: 'One row per client. Service level is standard or premium. GSTIN, GST state (name or code) and Reverse charge (yes or no) are optional.',
  parties: 'One row per carrier or warehouse. Type is ocean, air, road or warehouse. Suppliers go on the sites sheet, as plants. GSTIN, GST state and Reverse charge (road hauliers only) are optional.',
  sites: 'One row per site: ports, airports, distribution centres, plants and customer sites. A supplier is a plant: the place orders ship from. Latitude and longitude place it on the map.',
};

/** What is on record now, in the importer's own columns, so the file can be edited and imported again. */
export function refSheet(kind: RefKind, list: Rec[], simulated: boolean): SheetSpec {
  return { title: REF_TITLE[kind], note: `${REF_HELP[kind]} Edit and import again from Master data; rows are matched by Id.`, audience: 'internal', simulated, columns: COLS[kind], rows: list.map((x) => (kind === 'sites' ? { ...x } : { ...x, ...gstCells(x as GstParty) })) };
}
/** A blank sheet with the importer's columns and the same help line. */
export function refTemplate(kind: RefKind): SheetSpec {
  return { title: `${REF_TITLE[kind]} template`, note: `Blank template. ${REF_HELP[kind]} Leave Id blank for a new record.`, audience: 'internal', simulated: false, columns: COLS[kind], rows: [] };
}

// ---------------- sample files (practice workspace only) ----------------
/** Made-up reference rows to try the importer with, including one row that is a problem. Sandbox only. */
export function sampleRefRows(kind: ImportKind, seed = 1): string[][] {
  const n = (seed % 90) + 10;
  if (kind === 'lanes')
    return [
      ['Lane id', 'Lane name', 'Leg', 'Mode', 'From', 'To', 'Transit hours', 'Dwell hours', 'Customs', 'Clients'],
      [`PNQ-BHW-${n}`, 'Pune plant to Bhiwandi DC by road', '1', 'road', 'PNQ', 'BHW', '10', '', '', ''],
      [`SHA-BHW-${n}`, 'Shanghai to Bhiwandi via Nhava Sheva', '1', 'ocean', 'CNSHA', 'INNSA', '336', '', 'yes', ''],
      [`SHA-BHW-${n}`, '', '2', 'road', 'INNSA', 'BHW', '6', '', '', ''],
      [`LOOP-${n}`, 'Goes nowhere', '1', 'road', 'BHW', 'BHW', '5', '', '', ''],
    ];
  if (kind === 'clients')
    return [
      ['Client name', 'Short name', 'Service level', 'GSTIN', 'GST state', 'Reverse charge'],
      [`Harbourline Foods ${n} Pvt Ltd`, 'Harbourline', 'premium', '29AABCA5678P1ZW', '', 'yes'],
      [`Saffron Textiles ${n}`, 'Saffron', 'standard', '', 'Gujarat', ''],
      [`Nimbus Electronics ${n}`, '', '', '', '', ''],
      ['Q', '', 'gold', '27AAPFU0939F1ZW', '', ''],
    ];
  if (kind === 'parties')
    return [
      ['Carrier name', 'Type', 'SCAC', 'Status feed'],
      [`Konkan Roadways ${n}`, 'road haulier', `KRW${n}`, 'Email status'],
      [`Bluefin Lines ${n}`, 'ocean', `BFL${n}`, 'DCSA T&T 2.2'],
      [`Chakan Warehousing ${n}`, 'warehouse', `CWH${n}`, 'WMS CSV'],
      [`Precision Castings ${n}`, 'supplier', '', ''],
    ];
  return [
    ['Site name', 'Type', 'Code', 'Country', 'Lat', 'Lon', 'Time zone'],
    [`Chakan DC ${n}`, 'distribution centre', `IN-CHK-${n}`, 'IN', '18.76', '73.86', ''],
    [`Precision Castings ${n} (supplier)`, 'supplier', `IN-PCS-${n}`, 'IN', '22.31', '73.18', ''],
    [`Antwerp consignee ${n}`, 'customer', `BE-ANR-${n}`, 'BE', '51.22', '4.40', 'Europe/Brussels'],
    [`Dallas DC ${n}`, 'dc', `US-DAL-${n}`, 'US', '32.78', '-96.80', ''],
  ];
}

// ---------------- lanes ----------------
const LEG_MODE: Record<string, Mode> = {};
for (const [k, words] of Object.entries({ ocean: ['ocean', 'sea', 'ship', 'sea freight', 'ocean freight'], air: ['air', 'flight', 'air freight'], road: ['road', 'truck', 'trucking', 'haulage', 'drayage'], warehouse: ['warehouse', 'wh', 'storage', 'stay', 'warehouse stay'] }))
  for (const w of words) LEG_MODE[normHeader(w)] = k as Mode;
const YES = new Set(['yes', 'y', 'true', '1', 'x']);
const NO = new Set(['', 'no', 'n', 'false', '0', '-']);

/** What a lane sheet is read against: the lanes on record (removed ones too), and the places and clients a lane may name. */
export interface LaneKnown {
  lanes: (Lane & { removed?: boolean })[];
  places: Location[];
  clients: Client[];
}
const laneKey = (l: Lane) => JSON.stringify({ label: l.label, legs: l.legs.map(normLeg), clients: [...(l.clients ?? [])].sort() });
function normLeg(l: LaneLeg): LaneLeg {
  return { mode: l.mode, from: l.from, to: l.to, transitH: l.mode === 'warehouse' ? 0 : l.transitH, ...(l.customs ? { customs: true } : {}), ...(l.mode === 'warehouse' && l.dwellH != null ? { dwellH: l.dwellH } : {}) };
}

/**
 * Rows of a lane sheet (one per leg) to lanes. Row problems (an unknown place, a bad number) name their row; the
 * lane's own checks come from `laneErrors` and name the row of the leg they are about. A lane with any problem is
 * left out whole. A lane matched by id counts as changed or left alone, as the other sheets do.
 */
export function readLanes(rows: string[][], m: SheetMapping, known: LaneKnown): RefRead<Lane> {
  const { records } = toRecords(rows);
  const out: RefRead<Lane> = { write: [], errors: [], rows: records.length, counts: { added: 0, changed: 0, unchanged: 0 } };
  const miss = missingFields(m, 'lanes');
  if (miss.length) return { ...out, errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }] };
  const place = (t: string) => {
    const v = low(t);
    if (!v) return undefined;
    return (known.places.find((p) => low(p.id) === v) ?? known.places.find((p) => low(p.code) === v) ?? known.places.find((p) => low(p.name) === v))?.id;
  };
  const client = (t: string) => {
    const v = low(t);
    return known.clients.find((c) => low(c.id) === v || low(c.short) === v || low(c.name) === v)?.id;
  };
  type Draft = { first: number; label: string; labelRow: number; legs: { row: number; seq?: number; leg: LaneLeg }[]; clients: Set<string>; bad: boolean };
  const lanes = new Map<string, Draft>();
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k);
    const err: string[] = [];
    const id = g('laneId').toUpperCase().replace(/\s+/g, '-');
    if (!id) {
      out.errors.push({ row, msg: 'no lane id' });
      continue;
    }
    const d = lanes.get(id) ?? { first: row, label: '', labelRow: row, legs: [], clients: new Set<string>(), bad: false };
    lanes.set(id, d);
    const label = g('label');
    if (label && !d.label) [d.label, d.labelRow] = [label, row];
    else if (label && label !== d.label) err.push(`lane name "${label}" differs from row ${d.labelRow} ("${d.label}")`);
    const mode = LEG_MODE[normHeader(g('mode'))];
    if (!mode) err.push(g('mode') ? `mode "${g('mode')}" is not ocean, air, road or warehouse` : 'no mode');
    const from = place(g('from'));
    const to = place(g('to')) ?? (mode === 'warehouse' && !g('to') ? from : undefined);
    if (!from) err.push(g('from') ? `unknown place "${g('from')}"` : 'no From place');
    if (!to) err.push(g('to') ? `unknown place "${g('to')}"` : 'no To place');
    const hours = (k: string, label: string) => {
      const t = g(k);
      if (!t) return undefined;
      const n = Number(t.replace(',', '.'));
      if (!(n >= 0) || !Number.isFinite(n)) err.push(`${label} "${t}" is not a number of hours`);
      return n;
    };
    const transitH = hours('transitH', 'transit hours');
    const dwellH = hours('dwellH', 'dwell hours');
    const cu = low(g('customs'));
    if (!YES.has(cu) && !NO.has(cu)) err.push(`customs "${g('customs')}" is not yes or no`);
    const seqT = g('seq');
    const seq = seqT ? Number(seqT) : undefined;
    if (seqT && !(Number.isInteger(seq) && seq! > 0)) err.push(`leg "${seqT}" is not a whole number above zero`);
    else if (seq != null && d.legs.some((x) => x.seq === seq)) err.push(`a second leg ${seq} for lane ${id}`);
    for (const c of g('clients').split(/[;,]/).map((x) => x.trim()).filter(Boolean)) {
      const cid = client(c);
      if (cid) d.clients.add(cid);
      else err.push(`unknown client "${c}"`);
    }
    if (err.length) {
      d.bad = true;
      out.errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    d.legs.push({ row, seq, leg: { mode: mode!, from: from!, to: to!, transitH: mode === 'warehouse' ? 0 : (transitH ?? NaN), ...(YES.has(cu) ? { customs: true } : {}), ...(mode === 'warehouse' ? { dwellH: dwellH ?? NaN } : {}) } });
  }
  const has = { place: (id: string) => known.places.some((p) => p.id === id), client: (id: string) => known.clients.some((c) => c.id === id) };
  for (const [id, d] of lanes) {
    if (d.bad) {
      out.errors.push({ row: d.first, msg: `lane ${id} is left out until its rows are fixed` });
      continue;
    }
    const legs = d.legs.some((x) => x.seq != null) ? [...d.legs].sort((a, b) => (a.seq ?? Infinity) - (b.seq ?? Infinity)) : d.legs;
    const lane: Lane = { id, label: d.label, legs: legs.map((x) => x.leg), ...(d.clients.size ? { clients: [...d.clients] } : {}) };
    // the lane's own checks, from the lane book (#370): a leg's problem is shown on that leg's row
    const errs = laneErrors(lane, has);
    if (errs.length) {
      for (const e of errs) {
        const leg = /^Leg (\d+): /.exec(e);
        const row = leg ? (legs[Number(leg[1]) - 1]?.row ?? d.first) : legs.length === 1 ? legs[0].row : d.first;
        out.errors.push({ row, msg: `lane ${id}: ${leg ? e.slice(leg[0].length) : e.charAt(0).toLowerCase() + e.slice(1)}` });
      }
      continue;
    }
    const was = known.lanes.find((l) => l.id === id);
    if (!was) {
      out.write.push({ row: d.first, rec: lane, status: 'add', changes: [] });
      out.counts.added++;
      continue;
    }
    const a = JSON.parse(laneKey(was)), b = JSON.parse(laneKey(lane));
    const changes = [a.label !== b.label && 'Lane name', JSON.stringify(a.legs) !== JSON.stringify(b.legs) && 'Legs', JSON.stringify(a.clients) !== JSON.stringify(b.clients) && 'Clients', was.removed && 'restored'].filter((x): x is string => !!x);
    if (!changes.length) {
      out.counts.unchanged++;
      continue;
    }
    out.write.push({ row: d.first, rec: lane, status: 'change', changes });
    out.counts.changed++;
  }
  out.errors.sort((x, y) => x.row - y.row);
  return out;
}

const LANE_COLS: Col[] = [
  { key: 'laneId', label: 'Lane id' },
  { key: 'label', label: 'Lane name' },
  { key: 'seq', label: 'Leg', type: 'number' },
  { key: 'mode', label: 'Mode' },
  { key: 'from', label: 'From' },
  { key: 'to', label: 'To' },
  { key: 'transitH', label: 'Transit hours', type: 'number', dp: 1 },
  { key: 'dwellH', label: 'Dwell hours', type: 'number', dp: 1 },
  { key: 'customs', label: 'Customs' },
  { key: 'clients', label: 'Clients' },
];
/** The lane book as a sheet, one row per leg, in the importer's own columns; places by id, so it imports again unchanged. */
export function laneSheet(lanes: Lane[], simulated: boolean): SheetSpec {
  const rows = lanes.flatMap((l) => l.legs.map((g, i) => ({ laneId: l.id, label: l.label, seq: i + 1, mode: g.mode, from: g.from, to: g.to, transitH: g.mode === 'warehouse' ? null : g.transitH, dwellH: g.mode === 'warehouse' ? (g.dwellH ?? null) : null, customs: g.customs ? 'yes' : '', clients: (l.clients ?? []).join('; ') })));
  return { title: 'Lanes', note: `${REF_HELP.lanes} Edit and import again from Master data; lanes are matched by lane id.`, audience: 'internal', simulated, columns: LANE_COLS, rows };
}
export const laneTemplate = (): SheetSpec => ({ title: 'Lanes template', note: `Blank template. ${REF_HELP.lanes}`, audience: 'internal', simulated: false, columns: LANE_COLS, rows: [] });

// ---------------- a whole workbook ----------------
/** Which sheet a worksheet is: by its name first ("Clients", "Carriers", "Sites", "Lanes"), then by which kind's required columns its headers fill. */
export function sheetKindOf(name: string, headers: string[]): ImportKind | null {
  const n = normHeader(name);
  if (/lane|route/.test(n)) return 'lanes';
  if (/client|customer/.test(n)) return 'clients';
  if (/carrier|partner|haulier|warehouse|part(y|ies)/.test(n)) return 'parties';
  if (/site|place|location|supplier/.test(n)) return 'sites';
  let best: { k: ImportKind; n: number } | null = null;
  for (const k of ['lanes', 'sites', 'parties', 'clients'] as ImportKind[]) {
    const m = guessMapping(headers, k);
    if (missingFields(m, k).length) continue;
    const filled = Object.values(m).filter(Boolean).length;
    if (!best || filled > best.n) best = { k, n: filled };
  }
  return best?.k ?? null;
}
export interface WorkbookRead {
  sheets: { name: string; kind: ImportKind | null; rows: number }[];
  clients: RefRead<Client>;
  parties: RefRead<Party>;
  sites: RefRead<Location>;
  lanes: RefRead<Lane>;
  /** every problem, each with its sheet */
  errors: RowError[];
}
const none = <T,>(): RefRead<T> => ({ write: [], errors: [], rows: 0, counts: { added: 0, changed: 0, unchanged: 0 } });
/**
 * Every sheet of a workbook at once, each with the mapping the OS guesses. Clients and sites come first, so the
 * lanes are checked against the places and clients on record plus those this workbook adds or changes.
 */
export function readWorkbook(sheets: { name: string; rows: string[][] }[], known: { clients: RefKnown<Client>; parties: RefKnown<Party>; sites: RefKnown<Location>; lanes: (Lane & { removed?: boolean })[] }): WorkbookRead {
  const out: WorkbookRead = { sheets: [], clients: none(), parties: none(), sites: none(), lanes: none(), errors: [] };
  const by = new Map<ImportKind, { name: string; rows: string[][] }>();
  for (const s of sheets) {
    const { headers, records } = toRecords(s.rows);
    if (!records.length) continue;
    const kind = sheetKindOf(s.name, headers);
    out.sheets.push({ name: s.name, kind, rows: records.length });
    if (!kind) out.errors.push({ sheet: s.name, row: 1, msg: 'not a clients, carriers, sites or lanes sheet: its name and columns match none of them' });
    else if (by.has(kind)) out.errors.push({ sheet: s.name, row: 1, msg: `a second ${REF_TITLE[kind].toLowerCase()} sheet; only "${by.get(kind)!.name}" is read` });
    else by.set(kind, s);
  }
  const read = <T,>(kind: ImportKind, f: (rows: string[][], m: SheetMapping) => RefRead<T>): RefRead<T> => {
    const s = by.get(kind);
    if (!s) return none<T>();
    const r = f(s.rows, guessMapping(toRecords(s.rows).headers, kind));
    out.errors.push(...r.errors.map((e) => ({ ...e, sheet: s.name })));
    return r;
  };
  out.clients = read('clients', (rows, m) => readClients(rows, m, known.clients));
  out.parties = read('parties', (rows, m) => readParties(rows, m, known.parties));
  out.sites = read('sites', (rows, m) => readSites(rows, m, known.sites));
  // the records this workbook writes replace those on record with the same id
  const merged = <T extends { id: string }>(list: T[], adds: T[]) => [...list.filter((x) => !adds.some((a) => a.id === x.id)), ...adds];
  out.lanes = read('lanes', (rows, m) =>
    readLanes(rows, m, { lanes: known.lanes, places: merged(known.sites.list.filter((x) => !x.removed) as Location[], out.sites.write.map((w) => w.rec)), clients: merged(known.clients.list.filter((x) => !x.removed) as Client[], out.clients.write.map((w) => w.rec)) }),
  );
  return out;
}
