import type { MilestoneCode, Mode } from './types';
import { PRACTICE_PLANTS, PRACTICE_SKUS } from './practiceshipper';

// Reference data: locations (UN/LOCODE, IATA, India sites), parties, clients.
// These are catalogs, not seed data: they ship with the code like a code list.

export interface Location {
  id: string;
  name: string;
  code: string; // UN/LOCODE, IATA or internal site code
  kind: 'port' | 'airport' | 'dc' | 'plant' | 'customer';
  country: string;
  lat: number;
  lon: number;
  tz: string;
}

export const LOCATIONS: Location[] = [
  { id: 'INNSA', name: 'Nhava Sheva (JNPT)', code: 'INNSA', kind: 'port', country: 'IN', lat: 18.95, lon: 72.95, tz: 'Asia/Kolkata' },
  { id: 'INMUN', name: 'Mundra', code: 'INMUN', kind: 'port', country: 'IN', lat: 22.74, lon: 69.7, tz: 'Asia/Kolkata' },
  { id: 'INMAA', name: 'Chennai port', code: 'INMAA', kind: 'port', country: 'IN', lat: 13.1, lon: 80.3, tz: 'Asia/Kolkata' },
  { id: 'CNSHA', name: 'Shanghai', code: 'CNSHA', kind: 'port', country: 'CN', lat: 31.23, lon: 121.47, tz: 'Asia/Shanghai' },
  { id: 'SGSIN', name: 'Singapore', code: 'SGSIN', kind: 'port', country: 'SG', lat: 1.26, lon: 103.84, tz: 'Asia/Singapore' },
  { id: 'AEJEA', name: 'Jebel Ali', code: 'AEJEA', kind: 'port', country: 'AE', lat: 25.01, lon: 55.06, tz: 'Asia/Dubai' },
  { id: 'NLRTM', name: 'Rotterdam', code: 'NLRTM', kind: 'port', country: 'NL', lat: 51.95, lon: 4.14, tz: 'Europe/Amsterdam' },
  { id: 'DEHAM', name: 'Hamburg', code: 'DEHAM', kind: 'port', country: 'DE', lat: 53.54, lon: 9.97, tz: 'Europe/Berlin' },
  { id: 'BOM', name: 'Mumbai airport', code: 'BOM', kind: 'airport', country: 'IN', lat: 19.09, lon: 72.87, tz: 'Asia/Kolkata' },
  { id: 'DEL', name: 'Delhi airport', code: 'DEL', kind: 'airport', country: 'IN', lat: 28.56, lon: 77.1, tz: 'Asia/Kolkata' },
  { id: 'MAA', name: 'Chennai airport', code: 'MAA', kind: 'airport', country: 'IN', lat: 12.99, lon: 80.17, tz: 'Asia/Kolkata' },
  { id: 'FRA', name: 'Frankfurt airport', code: 'FRA', kind: 'airport', country: 'DE', lat: 50.03, lon: 8.56, tz: 'Europe/Berlin' },
  { id: 'DXB', name: 'Dubai airport', code: 'DXB', kind: 'airport', country: 'AE', lat: 25.25, lon: 55.36, tz: 'Asia/Dubai' },
  { id: 'JFK', name: 'New York JFK', code: 'JFK', kind: 'airport', country: 'US', lat: 40.64, lon: -73.78, tz: 'America/New_York' },
  { id: 'BHW', name: 'Bhiwandi DC', code: 'IN-BHW-01', kind: 'dc', country: 'IN', lat: 19.3, lon: 73.06, tz: 'Asia/Kolkata' },
  { id: 'GGN', name: 'Gurugram DC', code: 'IN-GGN-01', kind: 'dc', country: 'IN', lat: 28.46, lon: 77.03, tz: 'Asia/Kolkata' },
  { id: 'BLR', name: 'Bengaluru DC', code: 'IN-BLR-02', kind: 'dc', country: 'IN', lat: 13.03, lon: 77.6, tz: 'Asia/Kolkata' },
  { id: 'PNQ', name: 'Pune plant', code: 'IN-PNQ-P1', kind: 'plant', country: 'IN', lat: 18.62, lon: 73.8, tz: 'Asia/Kolkata' },
  { id: 'CHN', name: 'Sriperumbudur plant', code: 'IN-CHN-P2', kind: 'plant', country: 'IN', lat: 12.97, lon: 79.95, tz: 'Asia/Kolkata' },
  { id: 'DUS', name: 'Duisburg consignee', code: 'DE-DUS-C1', kind: 'customer', country: 'DE', lat: 51.43, lon: 6.76, tz: 'Europe/Berlin' },
  { id: 'NWK', name: 'Newark consignee', code: 'US-NWK-C1', kind: 'customer', country: 'US', lat: 40.73, lon: -74.17, tz: 'America/New_York' },
];

export const LOC: Record<string, Location> = Object.fromEntries(LOCATIONS.map((l) => [l.id, l]));

export interface Party {
  id: string;
  name: string;
  kind: 'ocean' | 'air' | 'road' | 'warehouse';
  code: string; // SCAC / IATA prefix / GSTIN-like
  feed: string; // what format their status data arrives in
  /** GST details (#384), optional: GSTIN, state code, and for a road carrier whether the team pays its GST under reverse charge */
  gstin?: string;
  state?: string;
  reverseCharge?: boolean;
  /** tax by country (#559), optional: ISO country (India when absent), VAT number or EIN, US state */
  country?: string;
  taxId?: string;
  region?: string;
}

// Real carrier names are used only as labels for simulated data.
export const PARTIES: Party[] = [
  { id: 'MAEU', name: 'Maersk', kind: 'ocean', code: 'MAEU', feed: 'DCSA T&T 2.2' },
  { id: 'HLCU', name: 'Hapag-Lloyd', kind: 'ocean', code: 'HLCU', feed: 'DCSA T&T 2.2' },
  { id: 'CMDU', name: 'CMA CGM', kind: 'ocean', code: 'CMDU', feed: 'DCSA T&T 2.2' },
  { id: 'ONEY', name: 'Ocean Network Express', kind: 'ocean', code: 'ONEY', feed: 'DCSA T&T 2.2' },
  { id: 'EK', name: 'Emirates SkyCargo', kind: 'air', code: '176', feed: 'IATA Cargo-IMP FSU' },
  { id: 'LH', name: 'Lufthansa Cargo', kind: 'air', code: '020', feed: 'IATA Cargo-IMP FSU' },
  { id: 'AI', name: 'Air India Cargo', kind: 'air', code: '098', feed: 'IATA Cargo-IMP FSU' },
  { id: 'DLV', name: 'Delhivery', kind: 'road', code: 'DLV', feed: 'CSV status export' },
  { id: 'TCI', name: 'TCI Freight', kind: 'road', code: 'TCI', feed: 'Email status' },
  { id: 'VRL', name: 'VRL Logistics', kind: 'road', code: 'VRL', feed: 'Email status' },
  { id: 'EUR', name: 'Rhine Haulage GmbH', kind: 'road', code: 'RHG', feed: 'CSV status export' },
  { id: 'USR', name: 'Liberty Drayage', kind: 'road', code: 'LBD', feed: 'Email status' },
  { id: 'W3PL', name: 'Bhiwandi 3PL (contract)', kind: 'warehouse', code: 'W3PL', feed: 'WMS CSV' },
];
export const PARTY: Record<string, Party> = Object.fromEntries(PARTIES.map((p) => [p.id, p]));

export interface Client {
  id: string;
  name: string;
  short: string;
  sla: string;
  /** GST details (#384), optional: GSTIN, state code, and whether it pays the tax on road freight itself (reverse charge) */
  gstin?: string;
  state?: string;
  reverseCharge?: boolean;
  /** tax by country (#559), optional: ISO country (India when absent), VAT number or EIN, US state */
  country?: string;
  taxId?: string;
  region?: string;
}
// Fictional shippers for the simulator
export const CLIENTS: Client[] = [
  { id: 'KES', name: 'Kestrel Home Appliances', short: 'Kestrel', sla: 'standard' },
  { id: 'AUR', name: 'Aurum Pharma', short: 'Aurum', sla: 'premium' },
  { id: 'NWA', name: 'Northwind Apparel', short: 'Northwind', sla: 'standard' },
  { id: 'VEL', name: 'Velo Auto Parts', short: 'Velo', sla: 'standard' },
];
export const CLIENT: Record<string, Client> = Object.fromEntries(CLIENTS.map((c) => [c.id, c]));

export const MILESTONE_LABEL: Record<MilestoneCode, string> = {
  BOOKED: 'Booked',
  PICKED_UP: 'Picked up',
  RECEIVED: 'Received at origin',
  LOADED: 'Loaded',
  DEPARTED: 'Departed',
  ARRIVED: 'Arrived',
  DISCHARGED: 'Discharged',
  CUSTOMS_CLEARED: 'Customs cleared',
  AVAILABLE: 'Available',
  DELIVERED: 'Delivered',
  WH_IN: 'Warehouse in',
  WH_OUT: 'Warehouse out',
};

// Standards map: internal milestone -> standard code per mode (starting map; verify before integration)
export const STD_CODE: Partial<Record<Mode, Partial<Record<MilestoneCode, string>>>> = {
  ocean: {
    RECEIVED: 'DCSA EQ GTIN',
    LOADED: 'DCSA EQ LOAD',
    DEPARTED: 'DCSA TR DEPA',
    ARRIVED: 'DCSA TR ARRI',
    DISCHARGED: 'DCSA EQ DISC',
    CUSTOMS_CLEARED: 'DCSA SH (customs)',
    AVAILABLE: 'DCSA EQ GTOT',
  },
  air: {
    RECEIVED: 'IATA RCS',
    LOADED: 'IATA MAN',
    DEPARTED: 'IATA DEP',
    ARRIVED: 'IATA ARR',
    DISCHARGED: 'IATA RCF',
    AVAILABLE: 'IATA NFD',
    DELIVERED: 'IATA DLV',
  },
};

/** EDI status codes -> milestones (issue #105), one definition for the EDI readers in server/edi. A code not
 *  listed goes to the intake queue for a person; codes listed in `info` are progress notes with no milestone.
 *  Starting maps from published guides; verify against each sender's own guide before relying on them. */
export const EDI_CODE = {
  /** EDIFACT IFTSTA, STS C555 4405. Source: Hapag-Lloyd "HL Standard IFTSTA D99B for Tracing", EDI Message
   *  Implementation Guide 1.0, 15 May 2026. Time: DTM+334 (status change), place: LOC+175 (activity location). */
  iftsta: {
    mode: 'ocean' as Mode,
    // AVAILABLE is 67 (delivered at port, i.e. the box leaves the terminal), matching STD_CODE's DCSA gate-out;
    // 64 (available for delivery) is not sent in every case, so it is a note
    codes: { '74': 'RECEIVED', '48': 'LOADED', '24': 'DEPARTED', '1': 'ARRIVED', '29': 'DISCHARGED', '12': 'CUSTOMS_CLEARED', '67': 'AVAILABLE' } as Partial<Record<string, MilestoneCode>>,
    // empty box moves, deviations, inland and rail moves, stuffing: no milestone of the shipment's ocean leg
    info: ['27', '22', '82', '13', '98', '99', '25', '20', '64', '21', '78', '28', '93', '70', '26'],
  },
  /** X12 214 (004010), AT7-01 shipment status code. Sources: C.H. Robinson "Dray Carrier X12 214" and ArcBest
   *  "EDI Specs 214" (AF departed pick-up, X1 arrived at delivery, D1 completed delivery; X3 arrived at pick-up and
   *  X6 en route are progress notes). Motor carrier statuses: matched to road legs only. */
  x12_214: {
    mode: 'road' as Mode,
    codes: { AF: 'PICKED_UP', X1: 'ARRIVED', D1: 'DELIVERED' } as Partial<Record<string, MilestoneCode>>,
    info: ['X3', 'X6', 'CD'],
  },
};

export const MODE_LABEL: Record<Mode, string> = {
  ocean: 'Ocean',
  air: 'Air',
  road: 'Road',
  warehouse: 'Warehouse',
};

// ---------- master data a team adds for itself ----------
// The lists above are what the OS ships with. A workspace can add its own clients, carriers and places
// (events of type REF_*_SET); the kernel folds them in here before anything is projected. The arrays and
// lookup records are changed in place, so every reader sees the current picture.
const BUILTIN = { locations: [...LOCATIONS], parties: [...PARTIES], clients: [...CLIENTS] };
export const isBuiltin = {
  client: (id: string) => BUILTIN.clients.some((c) => c.id === id) || PRACTICE_PLANTS.some((c) => c.id === id),
  party: (id: string) => BUILTIN.parties.some((p) => p.id === id),
  location: (id: string) => BUILTIN.locations.some((l) => l.id === id),
  /** a carrier that came with the app and that the team has changed since */
  edited: (p: Party) => !BUILTIN.parties.includes(p),
};
export interface CustomRef {
  clients: (Client & { removed?: boolean })[];
  parties: (Party & { removed?: boolean })[];
  locations: (Location & { removed?: boolean })[];
  /** lanes the team defined (#370); kernel/lanes.ts `applyLanes` folds them into the lane book */
  lanes: (import('./lanes').Lane & { removed?: boolean })[];
  /** approved duplicate merges (#727): the duplicate id resolves to the canonical record and leaves
   *  the offered lists; historical events naming it are never rewritten */
  merges?: { kind: 'party' | 'client' | 'location'; fromId: string; toId: string }[];
  /** ids retired by an approved governance proposal (#727): resolvable, not offered */
  retired?: { kind: 'party' | 'client' | 'location'; id: string }[];
}
function refill<T extends { id: string }>(list: T[], map: Record<string, T>, builtin: T[], listBuiltin: boolean | ((b: T) => boolean), custom: (T & { removed?: boolean })[]) {
  list.length = 0;
  for (const k of Object.keys(map)) delete map[k];
  for (const b of builtin) {
    map[b.id] = b; // always resolvable, so an old reference never breaks a screen
    if (typeof listBuiltin === 'function' ? listBuiltin(b) : listBuiltin) list.push(b);
  }
  for (const c of custom) {
    const { removed, ...rest } = c;
    const v = rest as unknown as T;
    map[v.id] = v;
    const i = list.findIndex((x) => x.id === v.id);
    if (i >= 0) list.splice(i, 1);
    if (!removed) list.push(v);
  }
}
/**
 * Rebuild the reference lists for a workspace. The sample shippers are offered only in the sandbox;
 * a live workspace lists the clients the team added. Carriers and places are offered in both.
 */
const ALIASES: Record<'party' | 'client' | 'location', Map<string, string>> = { party: new Map(), client: new Map(), location: new Map() };
/** The canonical id for a reference id (#727): a merged duplicate counts under the record that stayed.
 *  Grouping readers use this; the events themselves keep the id they were written with. */
export function canonicalRef(kind: 'party' | 'client' | 'location', id: string): string {
  if (!ALIASES[kind].has(id)) return id; // the common case (#1472): no merged duplicate, no set to build
  let cur = id;
  const seen = new Set([cur]);
  for (;;) {
    const next = ALIASES[kind].get(cur);
    if (!next || seen.has(next)) return cur;
    cur = next;
    seen.add(cur);
  }
}
/** `sampleClients`: true (or '4pl') offers the four sample clients, 'shipper' offers the practice shipper's three plants
 *  instead (#494, sandbox only), false offers neither. Both sets stay resolvable by id in every case. */
export function applyReference(custom: CustomRef, sampleClients: boolean | '4pl' | 'shipper') {
  refill(LOCATIONS, LOC, BUILTIN.locations, true, custom.locations);
  refill(PARTIES, PARTY, BUILTIN.parties, true, custom.parties);
  const plants = new Set(PRACTICE_PLANTS.map((p) => p.id));
  refill(CLIENTS, CLIENT, [...BUILTIN.clients, ...PRACTICE_PLANTS], (c) => (sampleClients === 'shipper' ? plants.has(c.id) : !!sampleClients && !plants.has(c.id)), custom.clients);
  for (const m of Object.values(ALIASES)) m.clear();
  const lists = { party: [PARTIES, PARTY], client: [CLIENTS, CLIENT], location: [LOCATIONS, LOC] } as const;
  for (const merge of custom.merges ?? []) ALIASES[merge.kind].set(merge.fromId, merge.toId);
  for (const merge of custom.merges ?? []) {
    const [list, map] = lists[merge.kind];
    const canonical = (map as Record<string, { id: string }>)[canonicalRef(merge.kind, merge.fromId)];
    const i = list.findIndex((x) => x.id === merge.fromId);
    if (i >= 0) list.splice(i, 1); // not offered again
    if (canonical) (map as Record<string, unknown>)[merge.fromId] = canonical; // old references resolve to the survivor
  }
  for (const r of custom.retired ?? []) {
    const [list] = lists[r.kind];
    const i = list.findIndex((x) => x.id === r.id);
    if (i >= 0) list.splice(i, 1); // resolvable in the map, not offered
  }
}

/** Items each sample client ships, for practice orders and simulated shipments. */
export const SAMPLE_SKUS: Record<string, [string, string][]> = {
  KES: [['KES-RF-340', 'Refrigerator 340 L'], ['KES-WM-7', 'Washing machine 7 kg'], ['KES-AC-15', 'Split AC 1.5 t'], ['KES-MW-25', 'Microwave 25 L']],
  AUR: [['AUR-API-22', 'API drums (cold chain)'], ['AUR-TAB-500', 'Tablets, blister packs'], ['AUR-INJ-10', 'Injectables, vials']],
  NWA: [['NWA-DNM-32', 'Denim jeans, cartons'], ['NWA-TEE-M', 'Cotton tees, cartons'], ['NWA-JKT-L', 'Jackets, hanging garments']],
  VEL: [['VEL-BRK-01', 'Brake assemblies'], ['VEL-ALT-12', 'Alternators'], ['VEL-CLU-06', 'Clutch kits']],
  ...PRACTICE_SKUS, // the practice shipper's plants (#494)
};
