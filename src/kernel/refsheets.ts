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
// Nothing here touches the store, and the record lists are passed in, so the tests can feed them.
import type { Client, Location, Party } from './ref';
import { missingFields, normHeader, toRecords, type RowError, type SheetKind, type SheetMapping, type SheetSpec, type Col } from './sheets';
import { refId } from './work';

export type RefKind = 'clients' | 'parties' | 'sites';
export const REF_KINDS: RefKind[] = ['clients', 'parties', 'sites'];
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
    const rec = { ...(v as object), id } as T;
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

// ---------------- clients ----------------
const CLIENT_FIELDS = { id: 'Id', name: 'Client name', short: 'Short name', sla: 'Service level' };
export function readClients(rows: string[][], m: SheetMapping, known: RefKnown<Client>): RefRead<Client> {
  return readRef('clients', rows, m, known, CLIENT_FIELDS, (g, err) => {
    const name = g('name');
    if (name.length < 2) err.push(name ? `client name "${name}" is too short` : 'no client name');
    const slaRaw = low(g('sla'));
    const sla = !slaRaw ? 'standard' : /^prem/.test(slaRaw) ? 'premium' : /^stand/.test(slaRaw) ? 'standard' : undefined;
    if (!sla) err.push(`service level "${g('sla')}" is not standard or premium`);
    return { name, short: (g('short') || name.split(/\s+/)[0] || '').slice(0, 18), sla: sla ?? 'standard' };
  });
}

// ---------------- carriers and warehouses ----------------
const PARTY_KIND: Record<string, Party['kind']> = {};
for (const [k, words] of Object.entries({ ocean: ['ocean', 'ocean carrier', 'sea', 'shipping line', 'line', 'nvocc', 'sea freight'], air: ['air', 'airline', 'air carrier', 'air freight'], road: ['road', 'road haulier', 'haulier', 'haulage', 'trucking', 'trucker', 'truck', 'transporter'], warehouse: ['warehouse', '3pl', 'wms', 'storage', 'warehousing'] }))
  for (const w of words) PARTY_KIND[normHeader(w)] = k as Party['kind'];
export const SUPPLIER_TO_SITES = 'a supplier is kept as a site, the place orders ship from: put this row on the sites sheet with type plant';
const PARTY_FIELDS = { id: 'Id', name: 'Name', kind: 'Type', code: 'Code', feed: 'Status data arrives as' };
export function readParties(rows: string[][], m: SheetMapping, known: RefKnown<Party>): RefRead<Party> {
  return readRef('parties', rows, m, known, PARTY_FIELDS, (g, err) => {
    const name = g('name');
    if (name.length < 2) err.push(name ? `name "${name}" is too short` : 'no name');
    const kindRaw = normHeader(g('kind'));
    const kind = PARTY_KIND[kindRaw];
    if (/supplier|vendor|manufacturer|factory/.test(kindRaw)) err.push(SUPPLIER_TO_SITES);
    else if (!kind) err.push(g('kind') ? `type "${g('kind')}" is not ocean, air, road or warehouse` : 'no type');
    const code = (g('code') || refId(name || 'X', () => false)).toUpperCase().slice(0, 14);
    return { name, kind: kind ?? 'road', code, feed: g('feed') || 'Manual / email' };
  });
}

// ---------------- sites ----------------
const SITE_KIND: Record<string, Location['kind']> = {};
for (const [k, words] of Object.entries({ port: ['port', 'seaport', 'sea port', 'terminal'], airport: ['airport', 'air port'], dc: ['dc', 'distribution centre', 'distribution center', 'warehouse', 'depot', 'hub'], plant: ['plant', 'factory', 'supplier', 'supplier site', 'mill', 'manufacturer'], customer: ['customer', 'customer site', 'consignee', 'store'] }))
  for (const w of words) SITE_KIND[normHeader(w)] = k as Location['kind'];
/** Countries that span more than one time zone: a site there needs its own. */
const MANY_ZONES = new Set(['US', 'CA', 'RU', 'AU', 'BR', 'MX', 'ID', 'KZ', 'MN', 'CD', 'CL']);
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
  ],
  parties: [
    { key: 'id', label: 'Id' },
    { key: 'name', label: 'Name' },
    { key: 'kind', label: 'Type' },
    { key: 'code', label: 'Code' },
    { key: 'feed', label: 'Status data arrives as' },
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
export const REF_TITLE: Record<RefKind, string> = { clients: 'Clients', parties: 'Carriers and warehouses', sites: 'Sites and suppliers' };
export const REF_HELP: Record<RefKind, string> = {
  clients: 'One row per client. Service level is standard or premium.',
  parties: 'One row per carrier or warehouse. Type is ocean, air, road or warehouse. Suppliers go on the sites sheet, as plants.',
  sites: 'One row per site: ports, airports, distribution centres, plants and customer sites. A supplier is a plant: the place orders ship from. Latitude and longitude place it on the map.',
};

/** What is on record now, in the importer's own columns, so the file can be edited and imported again. */
export function refSheet(kind: RefKind, list: Rec[], simulated: boolean): SheetSpec {
  return { title: REF_TITLE[kind], note: `${REF_HELP[kind]} Edit and import again from Master data; rows are matched by Id.`, audience: 'internal', simulated, columns: COLS[kind], rows: list.map((x) => ({ ...x })) };
}
/** A blank sheet with the importer's columns and the same help line. */
export function refTemplate(kind: RefKind): SheetSpec {
  return { title: `${REF_TITLE[kind]} template`, note: `Blank template. ${REF_HELP[kind]} Leave Id blank for a new record.`, audience: 'internal', simulated: false, columns: COLS[kind], rows: [] };
}

// ---------------- sample files (practice workspace only) ----------------
/** Made-up reference rows to try the importer with, including one row that is a problem. Sandbox only. */
export function sampleRefRows(kind: RefKind, seed = 1): string[][] {
  const n = (seed % 90) + 10;
  if (kind === 'clients')
    return [
      ['Client name', 'Short name', 'Service level'],
      [`Harbourline Foods ${n} Pvt Ltd`, 'Harbourline', 'premium'],
      [`Saffron Textiles ${n}`, 'Saffron', 'standard'],
      [`Nimbus Electronics ${n}`, '', ''],
      ['Q', '', 'gold'],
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
