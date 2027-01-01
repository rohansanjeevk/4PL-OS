// Shipments from a spreadsheet (#1204): the one importer that was missing. One row is one shipment's main leg; rows with
// the same shipment number that run on from each other become its legs, and rows for the same leg are added together.
// The cells arrive already in plain form (sheetclean.ts). Names are matched to the clients, carriers and places on
// record; a name that is not there comes back as something to settle, with a suggestion where one is safe to make.
//
// Rules that hold here:
//   - nothing is made up: a row with no planned dates, weight or carrier is refused with its reason, and an actual time
//     is recorded only when the file gives it. A date without a time is planned at noon for a departure and at the end
//     of the day for an arrival, and the screen says so
//   - the same shipment is recognised in a later file (by its number, its bill or its container), so a repeat adds
//     nothing; what is new in the later file (an actual time, a moved arrival) is added as an event
//   - an import is corrected by taking its untouched shipments back out (SHIPMENT_WITHDRAWN) and importing again
import type { KernelEvent, LegPlan, MilestoneCode, Mode, ShipmentPlan, ShipmentState } from './types';
import { dateFormat } from './intl';
import type { FamilyId } from './eventfamily';
import { CLIENTS, LOC, LOCATIONS, PARTIES, PARTY, type Client, type Location, type Party } from './ref';
import { bareName, clientByText } from './orders';
import { evtId, hash } from './ids';
import { active } from './config';
import { parseWhen } from './intake';
import { fold, km, searchPlaces, type Gazetteer, type Place } from './places';
import { checkNewShipment, manualLegs, refId, type NewLeg, type NewShipment } from './work';
import { missingFields, toRecords, type Field, type RowError, type SheetMapping } from './sheets';
import type { Clean, CleanSpec } from './sheetclean';

export type ShipSheetEvent = {
  /** a shipment brought in by mistake, taken out again; it leaves every screen, and its events stay in the log */
  type: 'SHIPMENT_WITHDRAWN';
  importId: string;
  reason: string;
};
export const SHIP_SHEET_EVENT_FAMILY: Record<ShipSheetEvent['type'], FamilyId> = { SHIPMENT_WITHDRAWN: 'shipments' };

export const SHIPMENT_FIELDS: Field[] = [
  { key: 'ref', label: 'Shipment number', aliases: ['shipment', 'shipment no', 'shipment number', 'shipment ref', 'shipment id', 'file no', 'job no', 'job number', 'consignment no', 'consignment', 'our ref', 'your ref', 'reference', 'ref', 'ref no', 'delivery no', 'order no', 'load id', 'trip id'], hint: 'your own number; rows with the same one belong together' },
  { key: 'client', label: 'Client', aliases: ['client', 'customer', 'shipper', 'client name', 'customer name', 'account', 'sold to', 'sold to party', 'business unit', 'principal'], hint: 'leave out when the whole file is for one client' },
  { key: 'mode', label: 'Mode', aliases: ['mode', 'transport mode', 'mode of transport', 'shipment mode', 'shipping mode', 'mot'], hint: 'sea, air or road; taken from the carrier when left out' },
  { key: 'origin', label: 'From', required: true, aliases: ['from', 'origin', 'pol', 'port of loading', 'load port', 'loading port', 'origin port', 'origin city', 'pickup location', 'pickup city', 'ship from', 'place of receipt', 'departure port', 'airport of departure', 'aol', 'source', 'dispatch from', 'from city'] },
  { key: 'destination', label: 'To', required: true, aliases: ['to', 'destination', 'pod', 'port of discharge', 'discharge port', 'destination port', 'dest', 'destination city', 'delivery location', 'deliver to', 'ship to', 'place of delivery', 'arrival port', 'airport of destination', 'aod', 'final destination', 'drop location', 'to city'] },
  { key: 'depart', label: 'Planned departure', required: true, aliases: ['etd', 'planned departure', 'departure', 'departure date', 'planned pickup', 'pickup date', 'pick up date', 'ship date', 'dispatch date', 'sailing date', 'estimated departure', 'estimated time of departure', 'scheduled departure', 'std', 'loading date', 'vessel etd', 'pickup', 'planned dispatch'] },
  { key: 'arrive', label: 'Planned arrival', required: true, aliases: ['eta', 'planned arrival', 'arrival', 'arrival date', 'planned delivery', 'delivery date', 'expected delivery', 'expected delivery date', 'edd', 'estimated arrival', 'estimated time of arrival', 'scheduled arrival', 'sta', 'due date', 'vessel eta', 'delivery due', 'promised date'] },
  { key: 'departed', label: 'Actual departure', aliases: ['atd', 'actual departure', 'actual departure date', 'departed', 'departed on', 'actual pickup', 'actual pickup date', 'picked up on', 'sailed on', 'on board date', 'shipped on board', 'actual dispatch', 'dispatched on'] },
  { key: 'arrived', label: 'Actual arrival', aliases: ['ata', 'actual arrival', 'actual arrival date', 'arrived', 'arrived on', 'actual time of arrival'] },
  { key: 'delivered', label: 'Delivered on', aliases: ['delivered', 'delivered on', 'actual delivery', 'actual delivery date', 'delivered date', 'pod date', 'date delivered', 'date of delivery'] },
  { key: 'status', label: 'Status', aliases: ['status', 'shipment status', 'current status', 'state'], hint: 'cancelled rows are left out' },
  { key: 'weight', label: 'Weight', required: true, aliases: ['weight', 'weight kg', 'gross weight', 'gross weight kg', 'gross wt', 'gross wt kg', 'gw', 'g w', 'gross kgs', 'wt', 'weight kgs', 'gross weight kgs', 'gross mass', 'cargo weight', 'total weight', 'gross weight mt', 'weight mt', 'weight tonnes', 'gross weight lbs'] },
  { key: 'weightUnit', label: 'Weight unit', aliases: ['weight unit', 'unit of weight', 'wt unit', 'weight uom', 'uom', 'wuom'] },
  { key: 'pieces', label: 'Pieces', aliases: ['pieces', 'pcs', 'packages', 'pkgs', 'cartons', 'ctns', 'no of packages', 'number of packages', 'qty', 'quantity', 'package count', 'pallets'] },
  { key: 'carrier', label: 'Carrier', aliases: ['carrier', 'shipping line', 'line', 'airline', 'transporter', 'carrier name', 'transporter name', 'vendor', 'scac', 'forwarder', 'haulier', 'trucker', 'liner', 'provider'] },
  { key: 'vessel', label: 'Vessel, flight or truck', aliases: ['vessel', 'vessel voyage', 'vessel name', 'vessel and voyage', 'flight', 'flight no', 'flight number', 'vehicle', 'vehicle no', 'vehicle number', 'truck no', 'truck number', 'mother vessel'] },
  { key: 'container', label: 'Container', aliases: ['container', 'container no', 'container number', 'cntr no', 'ctr no', 'container id', 'equipment no'] },
  { key: 'mbl', label: 'Master bill', aliases: ['mbl', 'mbl no', 'master bl', 'master bill', 'master bill of lading', 'bl no', 'b l no', 'bl', 'bill of lading', 'bl number', 'bill of lading no', 'obl'] },
  { key: 'hbl', label: 'House bill', aliases: ['hbl', 'hbl no', 'house bl', 'house bill', 'house bill of lading'] },
  { key: 'mawb', label: 'Master air waybill', aliases: ['mawb', 'mawb no', 'awb', 'awb no', 'air waybill', 'master awb', 'awb number', 'airway bill'] },
  { key: 'hawb', label: 'House air waybill', aliases: ['hawb', 'hawb no', 'house awb'] },
  { key: 'lr', label: 'Lorry receipt', aliases: ['lr', 'lr no', 'lr number', 'lorry receipt', 'gr no', 'docket no', 'cn no', 'cmr', 'cmr no', 'bilty no'] },
  { key: 'booking', label: 'Booking', aliases: ['booking', 'booking no', 'booking number', 'booking ref', 'bkg no'] },
  { key: 'po', label: 'PO', aliases: ['po', 'po no', 'po number', 'purchase order', 'purchase order no', 'customer po'] },
  { key: 'incoterm', label: 'Incoterm', aliases: ['incoterm', 'incoterms', 'terms', 'delivery terms', 'terms of delivery'] },
];
export const SHIPMENT_SPEC: CleanSpec = { dates: ['depart', 'arrive', 'departed', 'arrived', 'delivered'], numbers: ['weight', 'pieces'], weight: 'weight', unitField: 'weightUnit' };
/** The field a file's own shipment number is kept under on the shipment. */
export const OWN_REF = 'Shipment no';
const REFS: [string, string][] = [['ref', OWN_REF], ['container', 'Container'], ['mbl', 'MBL'], ['hbl', 'HBL'], ['mawb', 'MAWB'], ['hawb', 'HAWB'], ['lr', 'LR'], ['booking', 'Booking'], ['po', 'PO']];

type MoveMode = Exclude<Mode, 'warehouse'>;
/** The mode a text names; 'rail' is named so it can be refused by name rather than as unreadable. */
export function modeOf(text: string): MoveMode | 'rail' | undefined {
  const t = ` ${text.toLowerCase().replace(/[^a-z]+/g, ' ')} `;
  if (/ (rail|train|rake) /.test(t)) return 'rail';
  if (/ (ocean|sea|fcl|lcl|vessel|ship|seafreight|maritime|sf) /.test(t)) return 'ocean';
  if (/ (air|airfreight|courier|af|flight) /.test(t)) return 'air';
  if (/ (road|truck|trucking|ftl|ltl|ptl|surface|haulage|lorry|van|part load|full truck load) /.test(t)) return 'road';
  return undefined;
}

// ---------------- names to settle ----------------
export type NameKind = 'client' | 'carrier' | 'place';
export type NamePick = { use: string } | { add: Client | Party | Location };
export interface NameAsk {
  key: string;
  kind: NameKind;
  /** as the file writes it; '' when the rows leave it out */
  text: string;
  mode?: MoveMode;
  rows: number[];
  /** what the OS would do; absent when it has nothing sensible to offer */
  suggest?: NamePick;
  /** true when nothing needs a person: an exact code, or a name only one place has */
  sure: boolean;
  why: string;
  /** other places it could be */
  others: Place[];
}
export const nameKey = (kind: NameKind, text: string, mode?: string) => `${kind}:${kind === 'client' ? '' : mode ?? ''}:${fold(text)}`;
const forms = (name: string) => [name, name.replace(/\([^)]*\)/g, ' '), ...[...name.matchAll(/\(([^)]*)\)/g)].map((m) => m[1])].map(fold).filter(Boolean);
const wants = (mode?: MoveMode): Location['kind'] | null => (mode === 'ocean' ? 'port' : mode === 'air' ? 'airport' : null);

let countries: Map<string, string> | null = null;
/** "Lyon, France", "Lyon (FR)" and "FR - Lyon" as the town and its country's code. */
export function splitCountry(text: string, g: Gazetteer): { name: string; country?: string } {
  if (!countries) {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    countries = new Map([['uk', 'GB'], ['usa', 'US'], ['uae', 'AE'], ['holland', 'NL'], ['korea', 'KR'], ['vietnam', 'VN'], ['turkey', 'TR']]);
    for (const c of new Set(g.places.map((p) => p.country))) {
      countries.set(c.toLowerCase(), c);
      countries.set(fold(dn.of(c) ?? c), c);
    }
  }
  const m = /^(.*?)\s*(?:,\s*|\()([^,()]+)\)?\s*$/.exec(text.trim());
  const c = m && m[1].trim() ? countries.get(fold(m[2])) : undefined;
  return c ? { name: m![1].replace(/,.*$/, '').trim(), country: c } : { name: text.trim().replace(/,.*$/, '').trim() };
}
const siteFrom = (p: Place, end: 'from' | 'to', taken: Set<string>): Location => {
  const code = (p.code || refId(p.name, () => false)).toUpperCase().slice(0, 14);
  const id = refId(p.code || p.name, (x) => !!LOC[x] || taken.has(x));
  return { id, name: p.name, code, kind: p.kind === 'port' ? 'port' : p.kind === 'airport' ? 'airport' : end === 'from' ? 'plant' : 'customer', country: p.country, lat: p.lat, lon: p.lon, tz: p.tz };
};
/** A place from the list as a site: the one on record when it is the same port, airport or town, otherwise a new one. */
export function placePick(p: Place, end: 'from' | 'to', taken: Set<string> = new Set()): NamePick {
  const same = LOCATIONS.find((l) => (p.code && l.code.toUpperCase() === p.code) || (l.kind === p.kind && km(l, p) < 15));
  return same ? { use: same.id } : { add: siteFrom(p, end, taken) };
}
/** Indian towns that were renamed, and are still written both ways: the place list knows each by one name. */
const RENAMED: [string, string][] = [['hubballi', 'hubli'], ['belagavi', 'belgaum'], ['mysuru', 'mysore'], ['mangaluru', 'mangalore'], ['bengaluru', 'bangalore'], ['kalaburagi', 'gulbarga'], ['ballari', 'bellary'], ['tumakuru', 'tumkur'], ['shivamogga', 'shimoga'], ['hosapete', 'hospet'], ['chikkamagaluru', 'chikmagalur'], ['gurugram', 'gurgaon'], ['prayagraj', 'allahabad'], ['puducherry', 'pondicherry'], ['thiruvananthapuram', 'trivandrum'], ['kochi', 'cochin'], ['kozhikode', 'calicut'], ['thrissur', 'trichur'], ['palakkad', 'palghat'], ['kollam', 'quilon'], ['alappuzha', 'alleppey'], ['kannur', 'cannanore'], ['vadodara', 'baroda'], ['tiruchirappalli', 'trichy'], ['thoothukudi', 'tuticorin'], ['chennai', 'madras'], ['mumbai', 'bombay'], ['kolkata', 'calcutta'], ['pune', 'poona'], ['visakhapatnam', 'vizag'], ['guwahati', 'gauhati']];
const otherName = (f: string) => RENAMED.flatMap(([a, b]) => (a === f ? [b] : b === f ? [a] : []))[0];
/** Where a name in a file most likely is, and whether that can be taken without asking. */
export function matchPlace(text: string, mode: MoveMode | undefined, end: 'from' | 'to', g: Gazetteer | null): Omit<NameAsk, 'key' | 'kind' | 'text' | 'mode' | 'rows'> {
  const kind = wants(mode);
  const f = fold(text);
  const fits = (l: Location) => !kind || l.kind === kind;
  const taught = active().aliases.location[text.trim().toLowerCase()];
  if (taught && LOC[taught] && fits(LOC[taught])) return { suggest: { use: taught }, sure: true, why: 'taught before', others: [] };
  const code = text.trim().toUpperCase().replace(/[\s-]/g, '');
  const byRef = LOCATIONS.filter((l) => fits(l) && (l.id === code || l.code.toUpperCase() === text.trim().toUpperCase() || l.code.toUpperCase() === code));
  // "Frankfurt" by air is the airport on record; by road, "Rotterdam" is the town, not the port that shares its name
  const byName = LOCATIONS.filter((l) => fits(l) && (kind || (l.kind !== 'port' && l.kind !== 'airport')) && (forms(l.name).includes(f) || (kind && forms(l.name.replace(/\b(port|airport)\b/gi, ' ')).includes(f))));
  const hit = byRef.length ? byRef : byName;
  if (hit.length === 1) return { suggest: { use: hit[0].id }, sure: true, why: 'on record', others: [] };
  if (!g) return { sure: false, why: 'the place list has not loaded', others: [] };
  const { name, country } = splitCountry(text, g);
  const want = mode === 'ocean' ? 'port' : mode === 'air' ? 'airport' : 'city';
  const byCode = /^[A-Z]{3}([A-Z0-9]{2})?$/.test(code) ? g.places.filter((p) => p.code === code && (want === 'city' || p.kind === want)) : [];
  if (byCode.length === 1) return { suggest: placePick(byCode[0], end), sure: true, why: `the code ${code}`, others: [] };
  // "Los Angeles port" and "Chennai airport" name the town and say what they are
  const bare = name.replace(/\b(sea ?port|port of|port|airport|intl|international)\b/gi, ' ').trim() || name;
  const found = [...new Set([...searchPlaces(g, name, { prefer: want, country, limit: 12 }), ...searchPlaces(g, bare, { prefer: want, country, limit: 12 })])];
  const right = found.filter((p) => p.kind === want);
  const is = (p: Place) => [p.name, ...p.alt.split(/[;,]/)].flatMap(forms).some((x) => x === fold(name) || x === fold(bare));
  const is1 = (p: Place, x: string) => [p.name, ...p.alt.split(/[;,]/)].some((y) => fold(y) === x);
  const exact = right.filter(is);
  const big = [...exact].sort((a, b) => b.population - a.population);
  if (exact.length === 1) return { suggest: placePick(exact[0], end), sure: true, why: `the only ${want === 'city' ? 'town' : want} of that name${country ? ` in ${country}` : ''}`, others: right.filter((p) => p !== exact[0]).slice(0, 4) };
  if (exact.length > 1) {
    const clear = want === 'city' && big[0].population >= 20 * Math.max(1, big[1].population) && big[0].population > 100_000;
    return { suggest: placePick(big[0], end), sure: clear, why: clear ? 'far the largest town of that name' : `${exact.length} ${want === 'city' ? 'towns' : `${want}s`} have that name`, others: (want === 'city' ? big : exact).slice(clear ? 1 : 0, 6) };
  }
  const other = !country || country === 'IN' ? otherName(fold(bare)) : undefined;
  if (other && g.places.some((p) => p.country === 'IN' && p.kind === want && is1(p, other))) return { ...matchPlace(`${other}, IN`, mode, end, g), why: `the place list has it as ${other[0].toUpperCase()}${other.slice(1)}` };
  const near = right.length ? right : [];
  if (near.length) return { suggest: placePick(near[0], end), sure: false, why: 'the nearest name in the place list', others: near.slice(0, 5) };
  return { sure: false, why: want === 'city' ? 'not in the place list' : `no ${want} of that name in the place list`, others: found.slice(0, 5) };
}
const alike = (a: string, b: string) => {
  const [x, y] = [fold(a), fold(b)];
  return x.length > 2 && y.length > 2 && (x.startsWith(y) || y.startsWith(x) || x.split(' ')[0] === y.split(' ')[0]);
};
function matchCarrier(text: string, mode: MoveMode | undefined): Omit<NameAsk, 'key' | 'kind' | 'text' | 'mode' | 'rows'> {
  const f = fold(text);
  if (!f) return { sure: false, why: 'the rows do not name a carrier', others: [] };
  const of = PARTIES.filter((p) => p.kind !== 'warehouse' && (!mode || p.kind === mode));
  const hit = of.filter((p) => p.id.toLowerCase() === f || p.code.toLowerCase() === f || fold(p.name) === f);
  if (hit.length === 1) return { suggest: { use: hit[0].id }, sure: true, why: 'on record', others: [] };
  const like = of.filter((p) => alike(p.name, text));
  if (like.length) return { suggest: { use: like[0].id }, sure: false, why: `close to ${like[0].name}, on record`, others: [] };
  if (!mode) return { sure: false, why: 'not on record, and the rows do not say the mode', others: [] };
  return { suggest: { add: { id: refId(text, (x) => !!PARTY[x]), name: text.trim(), kind: mode, code: refId(text, () => false), feed: 'Manual / email' } }, sure: true, why: 'new', others: [] };
}
function matchClient(text: string): Omit<NameAsk, 'key' | 'kind' | 'text' | 'mode' | 'rows'> {
  if (!text.trim()) return { sure: false, why: 'the file does not say whose freight this is', others: [] };
  const id = clientByText(text);
  if (id) return { suggest: { use: id }, sure: true, why: 'on record', others: [] };
  const like = CLIENTS.find((c) => alike(c.name, text) || alike(c.short, text));
  if (like) return { suggest: { use: like.id }, sure: false, why: `close to ${like.name}, on record`, others: [] };
  const n = text.trim();
  return { suggest: { add: { id: refId(n, (x) => CLIENTS.some((c) => c.id === x)), name: n, short: (bareName(n) || n).split(/\s+/).length > 1 ? n.split(/\s+/)[0].slice(0, 18) : n.slice(0, 18), sla: 'standard' } }, sure: true, why: 'new', others: [] };
}

// ---------------- reading ----------------
export interface SheetShipment {
  id: string;
  rows: number[];
  input: NewShipment;
  actuals: Actual[];
}
export interface Actual {
  legSeq: number;
  code: MilestoneCode;
  at: number;
  locationId: string;
  classifier: 'ACT' | 'EST';
  note?: string;
}
export interface SheetUpdate {
  id: string;
  ref: string;
  rows: number[];
  milestones: Actual[];
  what: string[];
}
export interface ShipSheetRead {
  ready: SheetShipment[];
  updates: SheetUpdate[];
  already: { id: string; ref: string; rows: number[] }[];
  refused: RowError[];
  names: NameAsk[];
  /** new records the settled names need, in the order they must be written */
  add: { clients: Client[]; parties: Party[]; locations: Location[] };
  notes: string[];
  /** shipments that should have left by now, and the file does not say whether they did */
  unsaid: number;
  rows: number;
}
export interface ShipSheetInput {
  clean: Clean;
  mapping: SheetMapping;
  /** one value for every row, for what the file leaves out */
  fixed: { client?: string; mode?: MoveMode };
  picks: Record<string, NamePick>;
  gaz: Gazetteer | null;
  ships: Iterable<ShipmentState>;
  /** ids taken out again after an earlier import */
  withdrawn: Set<string>;
  /** a person says that what should have left by now, with no actual time in the file, left as planned */
  leftAsPlanned?: boolean;
  now: number;
}
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const DAY = 864e5;
/** What identifies a shipment across files: its own number, else its bill and container, else its container alone. */
export function identityKeys(clientId: string, refs: Record<string, string>): string[] {
  const r = (k: string) => norm(refs[k] ?? '');
  const box = r('Container');
  const out: string[] = [];
  if (r(OWN_REF)) out.push(`own:${clientId}:${r(OWN_REF)}:${box}`);
  for (const k of ['HBL', 'MBL', 'HAWB', 'MAWB', 'LR', 'Booking']) if (r(k)) out.push(`${k}:${r(k)}:${box}`);
  if (!out.length && box) out.push(`box:${clientId}:${box}`);
  return out;
}
export const shipmentId = (key: string, withdrawn: Set<string>) => {
  for (let n = 0; ; n++) {
    const id = `S${hash(`sheet:${key}${n ? `:${n}` : ''}`).slice(0, 9).toUpperCase()}`;
    if (!withdrawn.has(id)) return id;
  }
};
/** Two shipments under one master bill are not one shipment: a number of their own that differs keeps them apart. */
const differ = (a: Record<string, string>, b: Record<string, string>) => [OWN_REF, 'HBL', 'HAWB'].some((k) => a[k] && b[k] && norm(a[k]) !== norm(b[k]));
const dayText = (t: number, tz?: string) => dateFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }).format(t);

interface Row {
  row: number;
  clientId: string;
  refs: Record<string, string>;
  incoterm: string;
  leg: NewLeg;
  weightKg: number;
  pieces: number;
  departed?: number;
  arrived?: number;
  delivered?: number;
}

/** The rows of a cleaned sheet as shipments, with everything that stands in the way named by row. Writes nothing. */
export function readShipments(i: ShipSheetInput): ShipSheetRead {
  const { records } = toRecords(i.clean.rows);
  const m = i.mapping;
  const out: ShipSheetRead = { ready: [], updates: [], already: [], refused: [], names: [], add: { clients: [], parties: [], locations: [] }, notes: [], unsaid: 0, rows: records.length };
  const miss = missingFields(m, SHIPMENT_FIELDS);
  if (miss.length) return { ...out, refused: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }] };
  const badBy = new Map<number, string[]>();
  for (const b of i.clean.bad) badBy.set(b.row, [...(badBy.get(b.row) ?? []), b.msg]);

  // ---- names, once each
  const asks = new Map<string, NameAsk>();
  const taken = new Set<string>();
  const added = new Map<string, Client | Party | Location>();
  const settle = (kind: NameKind, text: string, mode: MoveMode | undefined, row: number, end: 'from' | 'to' = 'from'): { id?: string; tz?: string } => {
    const key = nameKey(kind, text, mode);
    let a = asks.get(key);
    if (!a) {
      const g = kind === 'client' ? matchClient(text) : kind === 'carrier' ? matchCarrier(text, mode) : matchPlace(text, mode, end, i.gaz);
      a = { key, kind, text: text.trim(), mode, rows: [], ...g };
      asks.set(key, a);
    }
    a.rows.push(row);
    const p = i.picks[key] ?? (a.sure ? a.suggest : undefined);
    if (!p) return {};
    if ('use' in p) return { id: p.use, tz: kind === 'place' ? LOC[p.use]?.tz : undefined };
    // the same new record named twice ("Lyon" and "Lyon, France") is added once
    const same = [...added.entries()].find(([k, r]) => k.startsWith(kind) && r.name === p.add.name && (kind !== 'place' || km(r as Location, p.add as Location) < 5));
    if (same) return { id: same[1].id, tz: (same[1] as Location).tz };
    const rec = taken.has(`${kind}:${p.add.id}`) ? { ...p.add, id: refId(p.add.id, (x) => taken.has(`${kind}:${x}`) || (kind === 'place' ? !!LOC[x] : false)) } : p.add;
    taken.add(`${kind}:${rec.id}`);
    added.set(`${kind}:${rec.id}`, rec);
    return { id: rec.id, tz: (rec as Location).tz };
  };

  const good: Row[] = [];
  let atNoon = 0;
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '').trim() : '');
    const err = [...(badBy.get(row) ?? [])];
    const wait: string[] = []; // held back only by a name still to settle
    if (/cancel/i.test(g('status'))) {
      out.refused.push({ row, msg: 'marked cancelled in the file, so it is left out' });
      continue;
    }
    const carrierText = g('carrier');
    const said = g('mode') ? modeOf(g('mode')) : i.fixed.mode;
    if (said === 'rail') {
      out.refused.push({ row, msg: 'rail is not a mode the OS tracks yet' });
      continue;
    }
    const byCarrier = said ? undefined : (PARTIES.find((p) => p.kind !== 'warehouse' && [p.id, p.code, p.name].some((x) => fold(x) === fold(carrierText)))?.kind as MoveMode | undefined);
    const mode = said ?? byCarrier;
    if (!mode) err.push(g('mode') ? `“${g('mode')}” is not sea, air or road` : 'no mode: choose one for the whole file, or a column that says it');
    const client = i.fixed.client ? { id: i.fixed.client } : settle('client', g('client'), undefined, row);
    if (!client.id) wait.push(g('client') ? `the client “${g('client')}” is not settled` : 'no client: choose whose freight this file is');
    const legEnd = (k: 'origin' | 'destination', word: string) => {
      const text = g(k);
      if (!text) return void err.push(`no place it ${word}`);
      if (!mode) return;
      const p = settle('place', text, mode, row, k === 'origin' ? 'from' : 'to');
      if (!p.id) wait.push(`the place “${text}” is not settled`);
      return p;
    };
    const from = legEnd('origin', 'leaves from');
    const to = legEnd('destination', 'goes to');
    const carrier = mode ? settle('carrier', carrierText, mode, row) : {};
    if (mode && !carrier.id) wait.push(carrierText ? `the carrier “${carrierText}” is not settled` : 'no carrier: choose who moves the rows that leave it out');
    const no = i.clean.noTime.get(row);
    // a day with no time: a departure at noon, an arrival by the end of the day, on the clock of the place
    const time = (k: string, tz: string | undefined, end: 'noon' | 'end') => {
      const v = g(k);
      if (!v) return undefined;
      if (no?.has(k)) atNoon++;
      return parseWhen(no?.has(k) ? `${v} ${end === 'noon' ? '12:00' : '23:59'}` : v, tz);
    };
    const depart = time('depart', from?.tz, 'noon');
    const arrive = time('arrive', to?.tz, 'end');
    const departed = time('departed', from?.tz, 'noon');
    const arrived = time('arrived', to?.tz, 'noon');
    const delivered = time('delivered', to?.tz, 'noon');
    const badField = (k: string) => i.clean.bad.some((b) => b.row === row && b.field === k);
    if (depart == null && !badField('depart')) err.push('no planned departure date');
    if (arrive == null && !badField('arrive')) err.push('no planned arrival date');
    if (depart != null && arrive != null && arrive <= depart) err.push(`it arrives (${dayText(arrive, to?.tz)}) before it leaves (${dayText(depart, from?.tz)})`);
    if (depart != null && arrive != null && arrive - depart > 200 * DAY) err.push(`${Math.round((arrive - depart) / DAY)} days on the way: check the dates`);
    for (const [t, w] of [[departed, 'departure'], [arrived, 'arrival'], [delivered, 'delivery']] as const) if (t != null && t > i.now + DAY) err.push(`the actual ${w} is in the future`);
    const lastAct = delivered ?? arrived;
    if (departed != null && lastAct != null && lastAct < departed - DAY / 2) err.push('it actually arrived before it actually left');
    if (/deliver/i.test(g('status')) && !/out for|not|un/i.test(g('status')) && lastAct == null) err.push('marked delivered, with no date it was delivered on');
    const kg = Number(g('weight'));
    if (!(kg > 0) && !badField('weight')) err.push('no weight');
    const pcs = g('pieces') ? Number(g('pieces')) : 1;
    if (err.length || wait.length) {
      out.refused.push(...[...err, ...wait].map((msg) => ({ row, msg })));
      continue;
    }
    const refs = Object.fromEntries(REFS.map(([k, name]) => [name, g(k)]).filter(([, v]) => v));
    const cross = mode !== 'road' && country(from!.id!, added) !== country(to!.id!, added);
    good.push({ row, clientId: client.id!, refs, incoterm: g('incoterm').toUpperCase().slice(0, 12), leg: { mode: mode!, partyId: carrier.id!, from: from!.id!, to: to!.id!, departAt: depart!, arriveAt: arrive!, customs: cross, carrierRef: g('vessel') }, weightKg: kg, pieces: pcs > 0 ? pcs : 1, departed, arrived, delivered });
  }

  // ---- rows to shipments
  const groups = new Map<string, Row[]>();
  for (const x of good) {
    const keys = identityKeys(x.clientId, x.refs);
    const own = norm(x.refs[OWN_REF] ?? '');
    const key = keys[0] ?? `row:${x.clientId}:${x.leg.mode}:${x.leg.from}:${x.leg.to}:${Math.floor(x.leg.departAt / DAY)}:${x.weightKg}:${x.pieces}:${norm(x.refs.PO ?? '')}`;
    const had = groups.get(key);
    if (had && !own && !keys.length) {
      out.refused.push({ row: x.row, msg: `the same as row ${had[0].row}, with no reference to tell them apart` });
      continue;
    }
    if (had) had.push(x);
    else groups.set(key, [x]);
  }
  const have = new Map<string, ShipmentState[]>();
  const byId = new Map<string, ShipmentState>();
  for (const s of i.ships) {
    byId.set(s.id, s);
    for (const k of identityKeys(s.plan.clientId, s.plan.refs)) have.set(k, [...(have.get(k) ?? []), s]);
  }
  for (const [key, rows] of groups) {
    const legs: Row[] = [];
    let clash = '';
    for (const x of [...rows].sort((a, b) => a.leg.departAt - b.leg.departAt || a.row - b.row)) {
      const same = legs.find((l) => l.leg.from === x.leg.from && l.leg.to === x.leg.to && l.leg.mode === x.leg.mode);
      if (same) {
        if (Math.abs(same.leg.departAt - x.leg.departAt) > DAY || Math.abs(same.leg.arriveAt - x.leg.arriveAt) > DAY) clash = `rows ${same.row} and ${x.row} have the same number and route on different dates`;
        else if (JSON.stringify([same.weightKg, same.pieces, same.refs]) === JSON.stringify([x.weightKg, x.pieces, x.refs])) clash = `rows ${same.row} and ${x.row} are the same line twice`;
        else {
          same.weightKg += x.weightKg;
          same.pieces += x.pieces;
        }
        if (clash) break;
        continue;
      }
      const prev = legs[legs.length - 1];
      if (prev && prev.leg.to !== x.leg.from) meet(prev, x, (id) => LOC[id] ?? (added.get(`place:${id}`) as Location | undefined));
      if (prev && prev.leg.to !== x.leg.from) clash = `rows ${prev.row} and ${x.row} have the same number, but the second does not start where the first ends`;
      if (clash) break;
      legs.push({ ...x });
    }
    const nos = rows.map((x) => x.row);
    if (clash) {
      out.refused.push({ row: Math.min(...nos), msg: clash });
      continue;
    }
    const input: NewShipment = {
      clientId: legs[0].clientId,
      incoterm: legs.find((l) => l.incoterm)?.incoterm ?? '',
      pieces: Math.max(...legs.map((l) => l.pieces)),
      weightKg: Math.max(...legs.map((l) => l.weightKg)),
      refs: Object.assign({}, ...[...rows].reverse().map((l) => l.refs)),
      legs: legs.map((l) => l.leg),
    };
    const problems = checkNewShipment(input);
    const unsaid = legs.filter((l) => l.departed == null && l.arrived == null && l.delivered == null && l.leg.departAt < i.now);
    if (unsaid.length) out.unsaid++;
    const actuals = legs.flatMap((l, n) => actualsOf(l, n + 1, n === legs.length - 1));
    if (i.leftAsPlanned) for (const l of unsaid) actuals.push({ legSeq: legs.indexOf(l) + 1, code: l.leg.mode === 'road' ? 'PICKED_UP' : 'DEPARTED', at: l.leg.departAt, locationId: l.leg.from, classifier: 'ACT', note: 'Left as planned, confirmed by the person who imported the file' });
    const id = shipmentId(key, i.withdrawn);
    const keys = identityKeys(input.clientId, input.refs);
    const old = byId.get(id) ?? keys.flatMap((k) => have.get(k) ?? []).find((s) => s.plan.clientId === input.clientId && !differ(s.plan.refs, input.refs) && Math.abs(s.legs[0].milestones[0].plannedAt - input.legs[0].departAt) < 60 * DAY);
    if (old) {
      const u = changesOn(old, input, actuals, i.now);
      out.refused.push(...u.clash.map((msg) => ({ row: nos[0], msg })));
      if (u.milestones.length) out.updates.push({ id: old.id, ref: old.plan.ref, rows: nos, milestones: u.milestones, what: u.what });
      else if (!u.clash.length) out.already.push({ id: old.id, ref: old.plan.ref, rows: nos });
      continue;
    }
    if (problems.length) out.refused.push(...problems.map((msg) => ({ row: nos[0], msg: msg[0].toLowerCase() + msg.slice(1).replace(/\.$/, '') })));
    else out.ready.push({ id, rows: nos, input, actuals });
  }

  // only what the shipments being written need is added
  const used = new Set(out.ready.flatMap((s) => [`client:${s.input.clientId}`, ...s.input.legs.flatMap((l) => [`carrier:${l.partyId}`, `place:${l.from}`, `place:${l.to}`])]));
  for (const [k, r] of added) if (used.has(k)) (k.startsWith('client') ? out.add.clients : k.startsWith('carrier') ? out.add.parties : out.add.locations).push(r as never);
  out.names = [...asks.values()].sort((a, b) => Number(a.sure) - Number(b.sure) || b.rows.length - a.rows.length);
  if (atNoon) out.notes.push('Dates with no time are planned at noon for a departure and by the end of the day for an arrival, on the clock of the place.');
  const joined = out.ready.filter((s) => s.rows.length > s.input.legs.length).length;
  if (joined) out.notes.push(`${joined} shipment${joined === 1 ? ' has' : 's have'} several rows for the same leg: their weights and pieces are added together.`);
  const many = out.ready.filter((s) => s.input.legs.length > 1).length;
  if (many) out.notes.push(`${many} shipment${many === 1 ? ' has' : 's have'} more than one leg, joined by the shipment number.`);
  out.refused.sort((a, b) => a.row - b.row);
  return out;
}
/** A truck to "Mundra" and a ship from "Mundra" meet at the port: the road leg takes the port or airport it runs to when that is within 40 km. */
function meet(a: Row, b: Row, at: (id: string) => Location | undefined) {
  const [p, q] = [at(a.leg.to), at(b.leg.from)];
  if (!p || !q || km(p, q) > 40) return;
  if (a.leg.mode === 'road' && b.leg.mode !== 'road') a.leg = { ...a.leg, to: q.id };
  else if (b.leg.mode === 'road' && a.leg.mode !== 'road') b.leg = { ...b.leg, from: p.id };
}
const country = (id: string, added: Map<string, Client | Party | Location>) => (LOC[id] ?? (added.get(`place:${id}`) as Location | undefined))?.country;

function actualsOf(l: Row, legSeq: number, last: boolean): Actual[] {
  const out: Actual[] = [];
  const road = l.leg.mode === 'road';
  if (l.departed != null) out.push({ legSeq, code: road ? 'PICKED_UP' : 'DEPARTED', at: l.departed, locationId: l.leg.from, classifier: 'ACT' });
  const arrived = road && last ? (l.delivered ?? l.arrived) : l.arrived;
  if (arrived != null) out.push({ legSeq, code: road && last ? 'DELIVERED' : 'ARRIVED', at: arrived, locationId: l.leg.to, classifier: 'ACT' });
  // a sea or air shipment ends when the goods are released; the file's delivery date closes it, and says so
  if (!road && last && l.delivered != null) out.push({ legSeq, code: 'AVAILABLE', at: l.delivered, locationId: l.leg.to, classifier: 'ACT', note: 'Delivery date from the spreadsheet' });
  return out;
}
/** What a later file adds to a shipment already here: actual times it did not have, and an arrival that has moved. */
function changesOn(s: ShipmentState, input: NewShipment, actuals: Actual[], now: number): { milestones: Actual[]; what: string[]; clash: string[] } {
  const milestones: Actual[] = [];
  const what: string[] = [];
  const clash: string[] = [];
  const legOf = (n: number) => {
    const l = input.legs[n];
    return s.legs.find((x) => x.mode === l.mode && x.from === l.from && x.to === l.to);
  };
  for (const a of actuals) {
    const leg = legOf(a.legSeq - 1);
    const ms = leg?.milestones.find((x) => x.code === a.code) ?? (a.code === 'DELIVERED' ? leg?.milestones.find((x) => x.code === 'ARRIVED') : undefined);
    if (!leg || !ms) continue;
    const word = a.code === 'DEPARTED' || a.code === 'PICKED_UP' ? 'left' : a.code === 'ARRIVED' ? 'arrived' : 'was delivered';
    if (ms.act == null) {
      milestones.push({ ...a, legSeq: leg.seq, code: ms.code });
      what.push(`${word} ${dayText(a.at, LOC[a.locationId]?.tz)}`);
    } else if (Math.abs(ms.act - a.at) > DAY) clash.push(`the file says ${s.plan.ref} ${word} on ${dayText(a.at, LOC[a.locationId]?.tz)}, and ${dayText(ms.act, LOC[a.locationId]?.tz)} is on record: correct it on the shipment if the file is right`);
  }
  input.legs.forEach((l, n) => {
    const leg = legOf(n);
    const ms = leg?.milestones.find((x) => x.code === (l.mode === 'road' && x.code === 'DELIVERED' ? 'DELIVERED' : 'ARRIVED'));
    if (!leg || !ms || ms.act != null || actuals.some((a) => a.legSeq === n + 1 && a.code === ms.code)) return;
    const believed = ms.est ?? ms.plannedAt;
    if (Math.abs(believed - l.arriveAt) < 12 * 36e5 || l.arriveAt < now) return;
    milestones.push({ legSeq: leg.seq, code: ms.code, at: l.arriveAt, locationId: l.to, classifier: 'EST' });
    what.push(`now expected ${dayText(l.arriveAt, LOC[l.to]?.tz)}`);
  });
  return { milestones, what, clash };
}

// ---------------- events ----------------
export const MAX_IMPORT = 5000;
const planOf = (n: NewShipment, ref: string): ShipmentPlan => {
  const legs: LegPlan[] = manualLegs(n.legs);
  return { ref, clientId: n.clientId, origin: legs[0].from, destination: legs[legs.length - 1].to, incoterm: n.incoterm, refs: n.refs, legs, weightKg: Math.max(1, Math.round(n.weightKg)), pieces: Math.max(1, Math.round(n.pieces)) };
};
/** The events an import writes, the shipments first. Ids come from what is written, so a repeat stores nothing twice. */
export function importEvents(r: Pick<ShipSheetRead, 'ready' | 'updates'>, ctx: { importId: string; now: number; me: string; count: number }): KernelEvent[] {
  const d = new Date(ctx.now);
  const mon = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  const base = (sid: string) => ({ aggregateId: sid, shipmentId: sid, occurredAt: ctx.now, recordedAt: ctx.now, source: 'csv' as const, actor: ctx.me });
  const step = (sid: string, a: Actual) =>
    ({ ...base(sid), id: evtId('csv', sid, a.legSeq, a.code, a.classifier, a.at), type: 'MILESTONE', classifier: a.classifier, code: a.code, legSeq: a.legSeq, at: a.at, locationId: a.locationId, ...(a.note ? { note: a.note } : {}) }) as KernelEvent;
  return [
    ...r.ready.map((s, n) => ({ ...base(s.id), id: evtId('csv', s.id, 'CREATED'), type: 'SHIPMENT_CREATED', plan: planOf(s.input, `4PL-${mon}-${String(ctx.count + n + 1).padStart(4, '0')}`) }) as KernelEvent),
    ...r.ready.flatMap((s) => s.actuals.map((a) => step(s.id, a))),
    ...r.updates.flatMap((u) => u.milestones.map((a) => step(u.id, a))),
  ];
}
/** Whether an imported shipment can be taken out: only while nothing but spreadsheets has written to it. */
export const untouched = (s: ShipmentState) => s.events.every((e) => e.type === 'SHIPMENT_CREATED' || (e.type === 'MILESTONE' && e.source === 'csv'));
export function withdrawEvents(ids: string[], ships: { get: (id: string) => ShipmentState | undefined }, ctx: { importId: string; reason: string; now: number; me: string }): KernelEvent[] {
  return ids.flatMap((id) => {
    const s = ships.get(id);
    if (!s || !untouched(s)) return [];
    return [{ id: evtId('manual', id, 'WITHDRAWN'), aggregateId: id, shipmentId: id, type: 'SHIPMENT_WITHDRAWN', importId: ctx.importId, reason: ctx.reason.slice(0, 200), occurredAt: ctx.now, recordedAt: ctx.now, source: 'manual', actor: ctx.me } as KernelEvent];
  });
}
