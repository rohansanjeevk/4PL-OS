// A synthetic fourth-party logistics business for testing 4PL OS end to end (#issue in docs/SYNTH_TEST.md).
//
// Everything here is made up, generated from a seed so the same seed gives the same business every time:
// Meridian Chain Partners, a 4PL in Mumbai, with five clients in different sectors, sixteen carriers across
// ocean, air and road, and fifteen lanes on real routes (real ports, airports and cities, transit times in line
// with published schedules), about six months of shipments with their milestones, documents and carrier
// invoices. Company and person names are invented; real place names are used as places.
//
// A known, logged set of problems is planted in it (`truth.planted`): overcharges, duplicate invoices, wrong GST,
// missing proof of delivery, late and missing milestones, customs dwell, rate card mismatches, document
// differences, bad addresses and messy import files. The harness (tests/logic/synth4pl.ts) runs the OS over the
// data and counts what each part caught, missed and raised wrongly.
//
// Test design: shipments still moving at `now` have a clean background (they report on time, within each rule's
// grace) so that every exception raised on them is either a planted problem or a false alarm. Delivered history
// carries the full natural spread of delays (vessel roll-overs, customs holds, breakdowns), which is what the
// reports and performance figures are measured on.
//
// Rates are plausible against public benchmarks as of late 2026 (container spot indices for the Asia-India,
// India-Europe and India-US trades, Indian full-truckload rates of about ₹45 to ₹60 a km for a 32 ft truck, air
// rates of about US$3 to US$4.5 a kg out of India), not any carrier's real tariff. GST on road freight: a goods
// transport agency billing under forward charge at 18% with input credit, or no GST where the team pays 5% under
// reverse charge (the rates after the GST Council's September 2025 changes; check before relying on them).
//
// Nothing here is used by the app itself: it lives under tests/ and is never bundled.
import type { KernelEvent, LegPlan, MilestoneCode, Mode, PlannedMilestone, ShipmentPlan } from '../../src/kernel/types';
import type { Client, Location, Party } from '../../src/kernel/ref';
import type { Lane, LaneLeg } from '../../src/kernel/lanes';
import type { ChargeCode, Invoice, InvoiceLine, RateCard } from '../../src/kernel/audit';
import type { Ccy } from '../../src/kernel/orders';
import type { DieselPrice, FuelClause } from '../../src/kernel/surcharges';
import { legMilestones } from '../../src/kernel/lanes';
import { fuelSurcharge, weekStart } from '../../src/kernel/surcharges';
import { gstinCheckChar } from '../../src/kernel/gst';
import { D, H, hash, rng } from '../../src/kernel/ids';
import { readDocByRules } from '../../src/kernel/docs';

export const SYNTH_ACTOR = 'synth';
export const SYNTH_NOTE = 'Synthetic test data: an invented 4PL, Meridian Chain Partners. Not real shipments, rates or companies.';

// ---------------------------------------------------------------------------------------------------------------
// master data

export interface Site extends Location {}
const site = (id: string, name: string, code: string, kind: Location['kind'], country: string, lat: number, lon: number, tz: string): Location => ({ id, name, code, kind, country, lat, lon, tz });

/** Places the OS already ships with that the business uses. */
export const BUILTIN_PLACES = ['INNSA', 'INMAA', 'CNSHA', 'NLRTM', 'DEHAM', 'BOM', 'FRA', 'BHW', 'GGN', 'BLR', 'PNQ', 'CHN', 'DUS', 'NWK'];
/** Places the business adds (real places; the sites are invented). */
export const SITES: Location[] = [
  site('INCCU', 'Kolkata port (Syama Prasad Mookerjee)', 'INCCU', 'port', 'IN', 22.55, 88.31, 'Asia/Kolkata'),
  site('CNYTN', 'Yantian (Shenzhen)', 'CNYTN', 'port', 'CN', 22.57, 114.27, 'Asia/Shanghai'),
  site('USNYC', 'New York and New Jersey port', 'USNYC', 'port', 'US', 40.67, -74.15, 'America/New_York'),
  site('MYPKG', 'Port Klang', 'MYPKG', 'port', 'MY', 3.0, 101.39, 'Asia/Kuala_Lumpur'),
  site('HYD', 'Hyderabad airport', 'HYD', 'airport', 'IN', 17.24, 78.43, 'Asia/Kolkata'),
  site('AMS', 'Amsterdam Schiphol', 'AMS', 'airport', 'NL', 52.31, 4.76, 'Europe/Amsterdam'),
  site('ORD', 'Chicago O’Hare', 'ORD', 'airport', 'US', 41.97, -87.91, 'America/Chicago'),
  site('AMDP', 'Changodar plant (Ahmedabad)', 'IN-AMD-P1', 'plant', 'IN', 22.92, 72.44, 'Asia/Kolkata'),
  site('GNVP', 'Genome Valley plant', 'IN-HYD-P2', 'plant', 'IN', 17.63, 78.57, 'Asia/Kolkata'),
  site('TUPM', 'Tiruppur mill', 'IN-TUP-M1', 'plant', 'IN', 11.11, 77.34, 'Asia/Kolkata'),
  site('SNPP', 'Sonipat plant', 'IN-SNP-P1', 'plant', 'IN', 28.99, 77.02, 'Asia/Kolkata'),
  site('KOLD', 'Dankuni DC (Kolkata)', 'IN-KOL-01', 'dc', 'IN', 22.68, 88.29, 'Asia/Kolkata'),
  site('GAUD', 'Guwahati DC', 'IN-GAU-01', 'dc', 'IN', 26.11, 91.71, 'Asia/Kolkata'),
  site('VNLC', 'Venlo consignee', 'NL-VNL-C1', 'customer', 'NL', 51.37, 6.17, 'Europe/Amsterdam'),
  site('HAMC', 'Billbrook consignee (Hamburg)', 'DE-HAM-C1', 'customer', 'DE', 53.53, 10.08, 'Europe/Berlin'),
  site('DTWC', 'Romulus consignee (Detroit)', 'US-DTW-C1', 'customer', 'US', 42.22, -83.35, 'America/Detroit'),
  site('CHIC', 'Elk Grove consignee (Chicago)', 'US-CHI-C1', 'customer', 'US', 42.0, -87.97, 'America/Chicago'),
];

/** A valid GSTIN for a state and an invented PAN. */
export function gstin(state: string, pan: string, entity = '1'): string {
  const first = `${state}${pan}${entity}Z`;
  return first + gstinCheckChar(first);
}
export const TEAM_GSTIN = gstin('27', 'AAMCM4821K');

export const CLIENTS: Client[] = [
  { id: 'SARP', name: 'Saraswati Pharma Ltd', short: 'Saraswati', sla: 'premium', gstin: gstin('24', 'AADCS7310P') },
  { id: 'KAVT', name: 'Kaveri Textiles Pvt Ltd', short: 'Kaveri', sla: 'standard', gstin: gstin('33', 'AAECK2290M') },
  { id: 'ORBE', name: 'Orbit Electronics India Pvt Ltd', short: 'Orbit', sla: 'standard', gstin: gstin('27', 'AABCO5512R') },
  { id: 'DAKA', name: 'Dakshin Auto Components Ltd', short: 'Dakshin', sla: 'standard', gstin: gstin('27', 'AACCD4417F') },
  { id: 'HIMF', name: 'Himalaya Fresh Foods Pvt Ltd', short: 'Himalaya', sla: 'standard', gstin: gstin('06', 'AAFCH8836N'), reverseCharge: true },
];
export const SECTOR: Record<string, string> = { SARP: 'pharmaceuticals', KAVT: 'textiles and apparel', ORBE: 'consumer electronics', DAKA: 'auto components', HIMF: 'packaged food' };

export const PARTIES: Party[] = [
  { id: 'BWCL', name: 'Bluewater Container Line', kind: 'ocean', code: 'BWCL', feed: 'DCSA T&T 2.2' },
  { id: 'ANSH', name: 'Anchorage Shipping', kind: 'ocean', code: 'ANSH', feed: 'DCSA T&T 2.2' },
  { id: 'CRSL', name: 'Coral Sea Lines', kind: 'ocean', code: 'CRSL', feed: 'DCSA T&T 2.2' },
  { id: 'NSOC', name: 'Northstar Ocean Carriers', kind: 'ocean', code: 'NSOC', feed: 'DCSA T&T 2.2' },
  { id: 'SBCA', name: 'Skybridge Cargo Airways', kind: 'air', code: '991', feed: 'IATA Cargo-IMP FSU' },
  { id: 'MNAF', name: 'Monsoon Air Freight', kind: 'air', code: '992', feed: 'IATA Cargo-IMP FSU' },
  { id: 'ALCG', name: 'Aerolink Cargo', kind: 'air', code: '993', feed: 'IATA Cargo-IMP FSU' },
  { id: 'SHRW', name: 'Sahyadri Roadways', kind: 'road', code: 'SHRW', feed: 'CSV status export', gstin: gstin('27', 'AAJFS6620D') },
  { id: 'GNGT', name: 'Ganga Transport Co', kind: 'road', code: 'GNGT', feed: 'Email status', gstin: gstin('09', 'AAGFG1183L') },
  { id: 'DCFC', name: 'Deccan Freight Carriers', kind: 'road', code: 'DCFC', feed: 'CSV status export', gstin: gstin('36', 'AAHCD9054Q') },
  { id: 'KNKX', name: 'Konkan Express Logistics', kind: 'road', code: 'KNKX', feed: 'CSV status export', gstin: gstin('27', 'AAKCK3371B') },
  { id: 'NRMH', name: 'Narmada Haulage', kind: 'road', code: 'NRMH', feed: 'Email status', gstin: gstin('24', 'AAPFN7702H'), reverseCharge: true },
  { id: 'BHFM', name: 'Bharat Fleet Movers', kind: 'road', code: 'BHFM', feed: 'CSV status export', gstin: gstin('06', 'AALCB2208E') },
  { id: 'LWTB', name: 'Lowlands Trucking BV', kind: 'road', code: 'LWTB', feed: 'CSV status export' },
  { id: 'GSDR', name: 'Garden State Drayage', kind: 'road', code: 'GSDR', feed: 'Email status' },
  { id: 'BSPW', name: 'Bhiwandi Storage Park', kind: 'warehouse', code: 'BSPW', feed: 'WMS CSV', gstin: gstin('27', 'AAMCB6612C') },
];

const leg = (mode: Mode, from: string, to: string, transitH: number, extra: Partial<LaneLeg> = {}): LaneLeg => ({ mode, from, to, transitH, ...extra });
export interface SynthLane extends Lane {
  perDay: number;
  carriers: Record<number, [string, number][]>; // leg index -> carrier shares
  sku: [string, string, string][]; // sku, description, HS code
}
export const LANES: SynthLane[] = [
  { id: 'MCP-L01', label: 'Shanghai to Gurugram via Nhava Sheva and Bhiwandi', clients: ['ORBE'], perDay: 1.6, legs: [leg('ocean', 'CNSHA', 'INNSA', 432, { customs: true }), leg('road', 'INNSA', 'BHW', 5), leg('warehouse', 'BHW', 'BHW', 0, { dwellH: 72 }), leg('road', 'BHW', 'GGN', 60)], carriers: { 0: [['BWCL', 0.5], ['CRSL', 0.3], ['NSOC', 0.2]], 1: [['KNKX', 0.7], ['SHRW', 0.3]], 2: [['BSPW', 1]], 3: [['BHFM', 0.5], ['SHRW', 0.5]] }, sku: [['ORB-TV-55', 'LED televisions 55 inch', '852872'], ['ORB-PH-A5', 'Smartphones', '851713'], ['ORB-LT-14', 'Laptops 14 inch', '847130']] },
  { id: 'MCP-L02', label: 'Yantian to Bengaluru via Chennai', clients: ['ORBE'], perDay: 0.8, legs: [leg('ocean', 'CNYTN', 'INMAA', 336, { customs: true }), leg('road', 'INMAA', 'BLR', 10)], carriers: { 0: [['CRSL', 0.6], ['ANSH', 0.4]], 1: [['DCFC', 1]] }, sku: [['ORB-PH-A5', 'Smartphones', '851713'], ['ORB-EB-02', 'Wireless earbuds', '851830']] },
  { id: 'MCP-L03', label: 'Tiruppur to Hamburg via Chennai', clients: ['KAVT'], perDay: 1.2, legs: [leg('road', 'TUPM', 'INMAA', 12), leg('ocean', 'INMAA', 'DEHAM', 624, { customs: true }), leg('road', 'DEHAM', 'HAMC', 3)], carriers: { 0: [['DCFC', 1]], 1: [['ANSH', 0.6], ['BWCL', 0.4]], 2: [['LWTB', 1]] }, sku: [['KAV-TEE-M', 'Cotton knitted T-shirts', '610910'], ['KAV-BED-Q', 'Cotton bed linen', '630231']] },
  { id: 'MCP-L04', label: 'Tiruppur to Newark via Chennai', clients: ['KAVT'], perDay: 0.6, legs: [leg('road', 'TUPM', 'INMAA', 12), leg('ocean', 'INMAA', 'USNYC', 720, { customs: true }), leg('road', 'USNYC', 'NWK', 2)], carriers: { 0: [['DCFC', 1]], 1: [['NSOC', 1]], 2: [['GSDR', 1]] }, sku: [['KAV-TEE-M', 'Cotton knitted T-shirts', '610910'], ['KAV-TWL-B', 'Cotton bath towels', '630260']] },
  { id: 'MCP-L05', label: 'Pune to Detroit via Nhava Sheva', clients: ['DAKA'], perDay: 0.5, legs: [leg('road', 'PNQ', 'INNSA', 6), leg('ocean', 'INNSA', 'USNYC', 744, { customs: true }), leg('road', 'USNYC', 'DTWC', 26)], carriers: { 0: [['KNKX', 0.5], ['NRMH', 0.5]], 1: [['NSOC', 0.6], ['BWCL', 0.4]], 2: [['GSDR', 1]] }, sku: [['DAK-BRK-07', 'Brake calipers', '870830'], ['DAK-GBX-11', 'Gearbox housings', '870840']] },
  { id: 'MCP-L06', label: 'Rotterdam to Pune via Nhava Sheva', clients: ['DAKA'], perDay: 0.4, legs: [leg('ocean', 'NLRTM', 'INNSA', 552, { customs: true }), leg('road', 'INNSA', 'PNQ', 7)], carriers: { 0: [['ANSH', 1]], 1: [['KNKX', 1]] }, sku: [['DAK-CNC-01', 'CNC machining centre parts', '846693']] },
  { id: 'MCP-L07', label: 'Pune to Sriperumbudur by road', clients: ['DAKA'], perDay: 1.5, legs: [leg('road', 'PNQ', 'CHN', 52)], carriers: { 0: [['SHRW', 0.5], ['DCFC', 0.5]] }, sku: [['DAK-BRK-07', 'Brake calipers', '870830'], ['DAK-AXL-03', 'Drive axles', '870850']] },
  { id: 'MCP-L08', label: 'Genome Valley to Venlo by air via Amsterdam', clients: ['SARP'], perDay: 0.9, legs: [leg('road', 'GNVP', 'HYD', 2), leg('air', 'HYD', 'AMS', 12, { customs: true }), leg('road', 'AMS', 'VNLC', 3)], carriers: { 0: [['DCFC', 1]], 1: [['SBCA', 0.6], ['MNAF', 0.4]], 2: [['LWTB', 1]] }, sku: [['SAR-VAC-10', 'Vaccines, vials (2 to 8 °C)', '300241'], ['SAR-TAB-50', 'Tablets in blister packs', '300490']] },
  { id: 'MCP-L09', label: 'Genome Valley to Chicago by air', clients: ['SARP'], perDay: 0.4, legs: [leg('road', 'GNVP', 'HYD', 2), leg('air', 'HYD', 'ORD', 22, { customs: true }), leg('road', 'ORD', 'CHIC', 1)], carriers: { 0: [['DCFC', 1]], 1: [['ALCG', 1]], 2: [['GSDR', 1]] }, sku: [['SAR-INJ-05', 'Injectables, vials', '300490']] },
  { id: 'MCP-L10', label: 'Ahmedabad to Duisburg by air via Mumbai and Frankfurt', clients: ['SARP'], perDay: 0.5, legs: [leg('road', 'AMDP', 'BOM', 12), leg('air', 'BOM', 'FRA', 9, { customs: true }), leg('road', 'FRA', 'DUS', 3)], carriers: { 0: [['NRMH', 1]], 1: [['MNAF', 0.5], ['SBCA', 0.5]], 2: [['LWTB', 1]] }, sku: [['SAR-API-20', 'Active pharmaceutical ingredient, drums', '294200']] },
  { id: 'MCP-L11', label: 'Sonipat to Kolkata by road', clients: ['HIMF'], perDay: 1.6, legs: [leg('road', 'SNPP', 'KOLD', 66)], carriers: { 0: [['GNGT', 0.6], ['BHFM', 0.4]] }, sku: [['HIM-BSC-01', 'Biscuits, cartons', '190531'], ['HIM-NDL-02', 'Instant noodles, cartons', '190230']] },
  { id: 'MCP-L12', label: 'Sonipat to Guwahati by road', clients: ['HIMF'], perDay: 0.8, legs: [leg('road', 'SNPP', 'GAUD', 90)], carriers: { 0: [['GNGT', 1]] }, sku: [['HIM-BSC-01', 'Biscuits, cartons', '190531']] },
  { id: 'MCP-L13', label: 'Sonipat to Bhiwandi by road', clients: ['HIMF'], perDay: 1.2, legs: [leg('road', 'SNPP', 'BHW', 64)], carriers: { 0: [['BHFM', 0.6], ['SHRW', 0.4]] }, sku: [['HIM-NDL-02', 'Instant noodles, cartons', '190230'], ['HIM-SNK-03', 'Namkeen snacks, cartons', '210690']] },
  { id: 'MCP-L14', label: 'Port Klang to Kolkata', clients: ['HIMF'], perDay: 0.3, legs: [leg('ocean', 'MYPKG', 'INCCU', 216, { customs: true }), leg('road', 'INCCU', 'KOLD', 3)], carriers: { 0: [['CRSL', 1]], 1: [['GNGT', 1]] }, sku: [['HIM-PLM-01', 'Refined palm oil, flexitank', '151190']] },
  { id: 'MCP-L15', label: 'Bhiwandi to Bengaluru by road', clients: ['ORBE'], perDay: 1.0, legs: [leg('road', 'BHW', 'BLR', 46)], carriers: { 0: [['SHRW', 0.5], ['KNKX', 0.5]] }, sku: [['ORB-TV-55', 'LED televisions 55 inch', '852872'], ['ORB-LT-14', 'Laptops 14 inch', '847130']] },
];

/** Road distances, km, for road rates and e-way bill validity (about 200 km a day). */
export const ROAD_KM: Record<string, number> = {
  'INNSA>BHW': 60, 'BHW>GGN': 1400, 'INMAA>BLR': 345, 'TUPM>INMAA': 480, 'PNQ>INNSA': 150, 'INNSA>PNQ': 150, 'PNQ>CHN': 1170, 'GNVP>HYD': 55,
  'AMDP>BOM': 530, 'SNPP>KOLD': 1520, 'SNPP>GAUD': 1990, 'SNPP>BHW': 1470, 'INCCU>KOLD': 25, 'BHW>BLR': 990,
  'DEHAM>HAMC': 18, 'AMS>VNLC': 170, 'FRA>DUS': 230, 'USNYC>NWK': 15, 'USNYC>DTWC': 1000, 'ORD>CHIC': 12,
};
/** Real-world sea distances, km, for checking the OS's own route table (rounded, via Suez where it applies). */
export const SEA_KM_REAL: Record<string, number> = {
  'CNSHA>INNSA': 9300, 'CNYTN>INMAA': 5900, 'INMAA>DEHAM': 13600, 'INMAA>USNYC': 16400, 'INNSA>USNYC': 15100, 'NLRTM>INNSA': 11700, 'MYPKG>INCCU': 2900,
};

// ---------------------------------------------------------------------------------------------------------------
// rate cards (plausible, invented)

const OCEAN_40HC: Record<string, number> = { 'CNSHA>INNSA': 1750, 'CNYTN>INMAA': 1650, 'INMAA>DEHAM': 2950, 'INMAA>USNYC': 3400, 'INNSA>USNYC': 3250, 'NLRTM>INNSA': 1350, 'MYPKG>INCCU': 1020 };
const OCEAN_FACTOR: Record<string, number> = { BWCL: 1, ANSH: 0.98, CRSL: 0.96, NSOC: 1.04 };
const AIR_KG: Record<string, number> = { 'HYD>AMS': 3.1, 'HYD>ORD': 4.4, 'BOM>FRA': 2.85 };
const AIR_FACTOR: Record<string, number> = { SBCA: 1, MNAF: 0.95, ALCG: 1 };
const ROAD_PER_KM: Record<string, number> = { SHRW: 54, GNGT: 50, DCFC: 52, KNKX: 55, NRMH: 49, BHFM: 51 };
const ABROAD_TRIP: Record<string, [number, Ccy]> = { 'DEHAM>HAMC': [420, 'EUR'], 'AMS>VNLC': [480, 'EUR'], 'FRA>DUS': [520, 'EUR'], 'USNYC>NWK': [650, 'USD'], 'USNYC>DTWC': [2600, 'USD'], 'ORD>CHIC': [380, 'USD'] };
export const FUEL_CLAUSE: Record<string, FuelClause> = { SHRW: { baseInrPerL: 89, stepInr: 1, pctPerStep: 0.5 } };
const r10 = (v: number) => Math.round(v / 10) * 10;
const r100 = (v: number) => Math.round(v / 100) * 100;

export const ROAD_TRUCKS = ['32 ft MXL (15 t)', '20 ft SXL (7 t)', 'Tata 407 (2.5 t)'] as const;

/** Card versions in force over the period: a few carriers revise their rates part-way through. */
export interface CardPlan {
  card: RateCard;
}
export function cardId(partyId: string, from: string, to: string) {
  return `rc:${partyId}:${from}:${to}`;
}
export function buildCards(start: number, end: number): RateCard[] {
  const out: RateCard[] = [];
  const seen = new Set<string>();
  for (const lane of LANES)
    lane.legs.forEach((l, i) => {
      for (const [p] of lane.carriers[i]) {
        const id = cardId(p, l.from, l.to);
        if (seen.has(id)) continue;
        seen.add(id);
        const k = `${l.from}>${l.to}`;
        const base: RateCard = { id, version: 1, partyId: p, from: l.from, to: l.to, mode: l.mode, ccy: 'INR', basis: 'trip', base: {}, charges: [], validFrom: start - 30 * D, validTo: end + 180 * D, source: SYNTH_NOTE };
        if (l.mode === 'ocean') {
          const hc = r10(OCEAN_40HC[k] * OCEAN_FACTOR[p]);
          base.ccy = 'USD';
          base.basis = 'container';
          base.base = { '40HC': hc, '40GP': r10(hc * 0.97), '20GP': r10(hc * 0.6) };
          base.charges = [{ code: 'FUEL', amount: 120, ccy: 'USD', per: 'container' }, { code: 'DOC', amount: 45, ccy: 'USD', per: 'shipment' }];
          if (l.to.startsWith('IN')) base.charges.push({ code: 'THC', amount: 7800, ccy: 'INR', per: 'container' }, { code: 'DO', amount: 4500, ccy: 'INR', per: 'shipment' });
          base.demurrage = { freeDays: 4, perDay: 85, ccy: 'USD' };
          base.detention = { freeDays: 5, perDay: 40, ccy: 'USD' };
        } else if (l.mode === 'air') {
          base.ccy = 'USD';
          base.basis = 'kg';
          base.base = { '*': +(AIR_KG[k] * AIR_FACTOR[p]).toFixed(2) };
          base.charges = [{ code: 'FUEL', amount: 0.65, ccy: 'USD', per: 'kg' }, { code: 'DOC', amount: 35, ccy: 'USD', per: 'shipment' }];
          base.storage = { freeHours: 48, perKgDay: 4.5, ccy: 'INR' };
        } else if (l.mode === 'warehouse') {
          base.basis = 'pallet-day';
          base.base = { '*': 42 };
        } else if (ABROAD_TRIP[k]) {
          base.ccy = ABROAD_TRIP[k][1];
          base.base = { '*': ABROAD_TRIP[k][0] };
        } else {
          const km = ROAD_KM[k];
          const full = Math.max(8500, r100(km * ROAD_PER_KM[p]));
          base.base = { '*': full, '32 ft MXL (15 t)': full, '20 ft SXL (7 t)': r100(full * 0.64), 'Tata 407 (2.5 t)': Math.max(4500, r100(full * 0.36)) };
          if (FUEL_CLAUSE[p]) base.fuel = FUEL_CLAUSE[p];
        }
        out.push(base);
      }
    });
  return out;
}
/** Revisions part-way through: an ocean general rate increase and a road rate cut after a diesel price fall. */
export function revisions(cards: RateCard[], start: number): { card: RateCard; effective: number }[] {
  const out: { card: RateCard; effective: number }[] = [];
  const gri = cards.find((c) => c.id === cardId('BWCL', 'CNSHA', 'INNSA'))!;
  const effGri = start + 90 * D;
  out.push({ effective: effGri, card: { ...gri, version: 2, base: Object.fromEntries(Object.entries(gri.base).map(([k, v]) => [k, r10(v * 1.12)])), validFrom: effGri } });
  const cut = cards.find((c) => c.id === cardId('BHFM', 'SNPP', 'KOLD'))!;
  const effCut = start + 120 * D;
  out.push({ effective: effCut, card: { ...cut, version: 2, base: Object.fromEntries(Object.entries(cut.base).map(([k, v]) => [k, r100(v * 0.94)])), validFrom: effCut } });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// what was planted

export type PlantKind =
  // tracking (shipments still moving)
  | 'overdue_milestone'
  | 'eta_drift'
  | 'customs_dwell'
  | 'silent_truck'
  | 'eway_expiry'
  | 'eway_missing'
  | 'skipped_milestone'
  | 'missing_pod'
  | 'late_reporter'
  // freight audit
  | 'base_overcharge'
  | 'within_tolerance' // not an error: a small difference the audit should let through
  | 'unexpected_charge'
  | 'duplicate_invoice'
  | 'rebilled_line'
  | 'demurrage_inflated'
  | 'wrong_equipment_rate'
  | 'billed_before_delivery'
  | 'billed_without_pod'
  | 'bad_reference'
  | 'fuel_overbilled'
  | 'old_rate_after_revision'
  | 'gst_wrong_amount'
  | 'gst_on_reverse_charge'
  // tax details
  | 'tds_not_recorded'
  | 'tds_no_pan'
  | 'tds_old_declaration'
  // documents
  | 'doc_weight'
  | 'doc_pieces'
  | 'doc_container'
  | 'doc_consignee'
  | 'doc_hs'
  | 'doc_value'
  | 'doc_pol'
  // imports
  | 'import_row';

export interface Planted {
  kind: PlantKind;
  shipmentId?: string;
  ref?: string;
  invoiceId?: string;
  line?: number;
  partyId?: string;
  docId?: string;
  file?: string;
  row?: number;
  /** INR at stake, where money is involved */
  inr?: number;
  detail: string;
}

export interface SynthFile {
  name: string;
  kind: 'workbook-sheet' | 'status' | 'orders' | 'rates';
  rows?: string[][];
  text?: string;
  /** rows that must be refused, by row number as the readers count them (header is row 1) */
  badRows: { row: number; why: string }[];
}

export interface Synth {
  now: number;
  start: number;
  events: KernelEvent[];
  cards: RateCard[];
  invoices: Invoice[];
  files: SynthFile[];
  docTexts: { shipmentId: string; docId: string; name: string; text: string }[];
  truth: {
    planted: Planted[];
    shipments: { id: string; ref: string; lane: string; clientId: string; delivered: boolean; lateH?: number; inFlight: boolean; natural?: boolean }[];
    /** invoice ids with no planted problem: the audit should call these clean */
    cleanInvoices: string[];
    /** money the planted audit problems put at stake, INR */
    leakageInr: number;
    spendInr: number;
  };
}

// ---------------------------------------------------------------------------------------------------------------
// helpers

const FX: Record<Ccy, number> = { INR: 1, USD: 84, EUR: 91 } as Record<Ccy, number>;
const toInr = (v: number, c: Ccy) => v * (FX[c] ?? 1);
function digits(r: () => number, n: number) {
  let s = '';
  for (let i = 0; i < n; i++) s += Math.floor(r() * 10);
  return s;
}
function pickW<T>(r: () => number, list: [T, number][]): T {
  const tot = list.reduce((a, x) => a + x[1], 0);
  let x = r() * tot;
  for (const [v, w] of list) if ((x -= w) < 0) return v;
  return list[list.length - 1][0];
}
/** ISO 6346 container number with a correct check digit. */
export function containerNo(owner: string, serial: string): string {
  const s = `${owner.slice(0, 3).toUpperCase()}U${serial}`;
  const val = (ch: string) => {
    if (/\d/.test(ch)) return Number(ch);
    let v = ch.charCodeAt(0) - 55; // A = 10
    v += Math.floor((v - 1) / 10); // skip multiples of 11
    return v;
  };
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += val(s[i]) * 2 ** i;
  return s + String((sum % 11) % 10);
}
const gauss = (r: () => number) => {
  const u = Math.max(1e-9, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
};
const q15 = (t: number) => Math.round(t / (15 * 60_000)) * 15 * 60_000;
const fmtDate = (t: number) => {
  const d = new Date(t + 5.5 * H);
  return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
};
const fmtTime = (t: number) => {
  const d = new Date(t + 5.5 * H);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

interface Ship {
  id: string;
  lane: SynthLane;
  plan: ShipmentPlan;
  createdAt: number;
  /** milestone actuals and their report times, by leg seq and code */
  act: Map<string, { at: number; rec: number }>;
  est: { legSeq: number; code: MilestoneCode; at: number; rec: number }[];
  pod: boolean;
  delivered: boolean;
  deliveredAt?: number;
  inFlight: boolean;
  planted: Set<PlantKind>;
  /** generated with the full spread of delays (planned to finish before now) yet still moving: its alerts are real */
  natural?: boolean;
}
const mkey = (seq: number, code: MilestoneCode) => `${seq}|${code}`;

// ---------------------------------------------------------------------------------------------------------------
// the generator

export interface SynthOptions {
  seed?: number;
  /** the moment the data is generated for; reproducible for a fixed value */
  now: number;
  days?: number;
  /** multiplies every lane's volume */
  scale?: number;
  /** how often problems are planted; the defaults are in DEFAULT_RATES */
  rates?: Partial<PlantRates>;
}
export interface PlantRates {
  /** share of invoice lines (per shipment leg, or per LR on a monthly road invoice) with a planted problem */
  invoice: number;
  /** shipments still moving with each kind of tracking problem, per 100 moving shipments */
  trackingPer100: number;
  /** delivered shipments with no proof of delivery, share */
  missingPod: number;
  /** ocean and air shipments whose documents carry a planted difference, share of those with documents */
  docs: number;
  /** duplicate invoices, per 100 invoices */
  duplicatesPer100: number;
}
export const DEFAULT_RATES: PlantRates = { invoice: 0.06, trackingPer100: 3, missingPod: 0.027, docs: 0.11, duplicatesPer100: 0.6 };

export function buildSynth4pl(opt: SynthOptions): Synth {
  const seed = opt.seed ?? 20261219;
  const now = opt.now;
  const days = opt.days ?? 183;
  const scale = opt.scale ?? 1;
  const rate: PlantRates = { ...DEFAULT_RATES, ...(opt.rates ?? {}) };
  const start = Math.floor((now - days * D) / D) * D;
  const R = rng(seed);
  const events: KernelEvent[] = [];
  const planted: Planted[] = [];
  const t0 = start - 20 * D; // master data and rate cards are set up before the first shipment
  let seqNo = 0;
  const ev = <T extends Record<string, unknown>>(id: string, agg: string, sid: string, at: number, rec: number, body: T, source: KernelEvent['source'] = 'sim', actor = SYNTH_ACTOR) =>
    events.push({ id: `syn_${hash(id)}`, aggregateId: agg, shipmentId: sid, occurredAt: Math.round(at), recordedAt: Math.round(rec), source, actor, ...body } as unknown as KernelEvent);

  // ---- master data, the team's GST details and the carriers' tax details ----
  for (const c of CLIENTS) ev(`c:${c.id}`, `ref:c:${c.id}`, `ref:c:${c.id}`, t0, t0, { type: 'REF_CLIENT_SET', client: c }, 'manual', 'synth-admin');
  for (const p of PARTIES) ev(`p:${p.id}`, `ref:p:${p.id}`, `ref:p:${p.id}`, t0, t0, { type: 'REF_PARTY_SET', party: p }, 'manual', 'synth-admin');
  for (const l of SITES) ev(`l:${l.id}`, `ref:l:${l.id}`, `ref:l:${l.id}`, t0, t0, { type: 'REF_LOCATION_SET', location: l }, 'manual', 'synth-admin');
  for (const l of LANES) {
    const { perDay: _p, carriers: _c, sku: _s, ...lane } = l;
    ev(`lane:${l.id}`, `ref:lane:${l.id}`, `ref:lane:${l.id}`, t0, t0, { type: 'REF_LANE_SET', lane }, 'manual', 'synth-admin');
  }
  ev('gst', 'gst', 'gst', t0, t0, { type: 'GST_SETTINGS_SET', settings: { gstin: TEAM_GSTIN, sacRates: { '9965': 18, '9967': 18, '9968': 18 }, rcmPct: 5 } }, 'manual', 'synth-admin');
  // TDS: most carriers recorded; three planted gaps
  const fyNow = (() => {
    const d = new Date(now + 5.5 * H);
    const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
    return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
  })();
  const fyPrev = `${Number(fyNow.slice(0, 4)) - 1}-${fyNow.slice(2, 4)}`;
  const tax: Record<string, { entity: 'individual' | 'other'; panHeld: boolean; declarationFy?: string } | null> = {
    SHRW: { entity: 'other', panHeld: true },
    GNGT: { entity: 'other', panHeld: true },
    DCFC: { entity: 'other', panHeld: true, declarationFy: fyNow },
    KNKX: { entity: 'other', panHeld: true },
    NRMH: { entity: 'individual', panHeld: true, declarationFy: fyPrev }, // declaration for last year only
    BHFM: null, // never recorded
    BSPW: { entity: 'other', panHeld: false }, // no PAN on file
  };
  for (const [p, t] of Object.entries(tax)) if (t) ev(`tax:${p}`, `tax:${p}`, `tax:${p}`, t0, t0, { type: 'CARRIER_TAX_SET', partyId: p, ...t }, 'manual', 'synth-admin');
  planted.push({ kind: 'tds_old_declaration', partyId: 'NRMH', detail: `Narmada Haulage's transporter declaration is for ${fyPrev}, not ${fyNow}: TDS at the individual rate (1%) is due, not zero` });
  planted.push({ kind: 'tds_not_recorded', partyId: 'BHFM', detail: 'Bharat Fleet Movers has no tax details on record: the payment run should flag it rather than guess' });
  planted.push({ kind: 'tds_no_pan', partyId: 'BSPW', detail: 'Bhiwandi Storage Park has no PAN on file: the higher rate (20%) applies' });

  // ---- rate cards and their revisions ----
  const cards = buildCards(start, now);
  for (const c of cards) ev(`card:${c.id}:1`, c.id, c.id, t0, t0, { type: 'RATECARD_PUBLISHED', card: c }, 'manual', 'synth-finance');
  const revs = revisions(cards, start);
  for (const r of revs) ev(`card:${r.card.id}:${r.card.version}`, r.card.id, r.card.id, r.effective - 5 * D, r.effective - 5 * D, { type: 'RATECARD_PUBLISHED', card: r.card }, 'manual', 'synth-finance');
  const cardAt = (partyId: string, from: string, to: string, t: number): RateCard => {
    const id = cardId(partyId, from, to);
    const rv = revs.filter((x) => x.card.id === id && x.effective <= t).sort((a, b) => b.effective - a.effective)[0];
    return rv?.card ?? cards.find((c) => c.id === id)!;
  };

  // ---- weekly diesel prices (₹ a litre, invented around the Mumbai price) ----
  const diesel: DieselPrice[] = [];
  for (let w = weekStart(start - 14 * D); w <= now; w += 7 * D) {
    const i = diesel.length;
    diesel.push({ weekStart: w, inrPerL: +(90.4 + 1.1 * Math.sin(i / 4) - (w > start + 110 * D ? 1.6 : 0) + (R() - 0.5) * 0.4).toFixed(2) });
  }
  ev('diesel', 'diesel', 'diesel', t0, t0, { type: 'DIESEL_PRICE_SET', prices: diesel, source: 'synthetic weekly price' }, 'manual', 'synth-finance');
  const dieselAt = (t: number) => diesel.find((d) => d.weekStart === weekStart(t))?.inrPerL;

  // ---- carrier behaviour ----
  const reliab: Record<string, number> = { BWCL: 0.88, ANSH: 0.86, CRSL: 0.78, NSOC: 0.85, SBCA: 0.92, MNAF: 0.88, ALCG: 0.9, SHRW: 0.9, GNGT: 0.74, DCFC: 0.88, KNKX: 0.89, NRMH: 0.84, BHFM: 0.86, LWTB: 0.95, GSDR: 0.9, BSPW: 0.97 };
  const lagH = (p: string, r: () => number, clean: boolean) => {
    if (p === 'NRMH') return 10 + r() * 30; // reports by email a day late: the planted late reporter
    const party = PARTIES.find((x) => x.id === p)!;
    const top = clean ? 0.9 : party.feed.startsWith('Email') ? 4 : party.feed.startsWith('CSV') ? 3 : 1.2;
    return 0.1 + r() * top;
  };
  planted.push({ kind: 'late_reporter', partyId: 'NRMH', detail: 'Narmada Haulage sends status by email 10 to 40 hours after the event: data quality should rank it poor on late messages' });

  // ---- shipments ----
  const ships: Ship[] = [];
  for (const lane of LANES) {
    const n = Math.round(lane.perDay * scale * (days + 6));
    for (let i = 0; i < n; i++) {
      const sid = `S${hash(`synth:${seed}:${lane.id}:${i}`).slice(0, 9).toUpperCase()}`;
      const r = rng(Number.parseInt(hash(`r:${sid}`).slice(0, 8), 36) >>> 0);
      // starts spread over the period, a few planned for the coming days
      const begin = q15(start + ((i + r()) / n) * (days + 6) * D);
      const clientId = lane.clients![0];
      const legs: LegPlan[] = [];
      const refs: Record<string, string> = { PO: `PO-${clientId}-${digits(r, 6)}` };
      let t = begin;
      lane.legs.forEach((tpl, li) => {
        const isLast = li === lane.legs.length - 1;
        const partyId = pickW(r, lane.carriers[li]);
        const party = PARTIES.find((p) => p.id === partyId)!;
        const { ms, end } = legMilestones(tpl, t, isLast);
        const details: LegPlan['details'] = {};
        if (tpl.mode === 'ocean') {
          details.vessel = `${['Meridian', 'Indus', 'Coromandel', 'Konkan', 'Malabar'][Math.floor(r() * 5)]} ${['Star', 'Spirit', 'Trader', 'Pride', 'Voyager'][Math.floor(r() * 5)]}`;
          details.voyage = `${digits(r, 3)}${'EWNS'[Math.floor(r() * 4)]}`;
          details.container = containerNo(party.code, digits(r, 6));
          details.equipment = pickW(r, [['40HC', 0.55], ['20GP', 0.3], ['40GP', 0.15]]);
          refs.MBL = `${party.code}${digits(r, 9)}`;
          refs.HBL = `MCPH${digits(r, 7)}`;
          refs.Container = String(details.container);
        } else if (tpl.mode === 'air') {
          details.flight = `${party.code}${digits(r, 3)}`;
          refs.MAWB = `${party.code}-${digits(r, 8)}`;
          refs.HAWB = `MCPA${digits(r, 6)}`;
        } else if (tpl.mode === 'road') {
          const inIndia = tpl.from !== tpl.to && SITES.concat().every(() => true) && isIndian(tpl.from) && isIndian(tpl.to);
          details.lr = `${party.code.slice(0, 3)}${digits(r, 7)}`;
          details.vehicle = isIndian(tpl.from) ? `${['MH', 'HR', 'TN', 'GJ', 'TS', 'UP'][Math.floor(r() * 6)]}${digits(r, 2)}${'ABCDEFGHJK'[Math.floor(r() * 10)]}${'ABCDEFGHJK'[Math.floor(r() * 10)]}${digits(r, 4)}` : `${'ABCDEFGHKLMN'[Math.floor(r() * 12)]}${'ABCDEFGHKLMN'[Math.floor(r() * 12)]}-${digits(r, 4)}`;
          if (inIndia) {
            details.ewayBill = digits(r, 12);
            const km = ROAD_KM[`${tpl.from}>${tpl.to}`] ?? 200;
            // valid for a day per 200 km, a day ending at midnight of the day after (CGST rule 138(10))
            details.ewayExpiresAt = endOfDayIst(ms[0].plannedAt + Math.max(1, Math.ceil(km / 200)) * D);
            refs['E-way bill'] = String(details.ewayBill);
          }
          if (!refs.LR) refs.LR = String(details.lr);
          if (lane.legs.length === 1) details.equipment = '32 ft MXL (15 t)';
        } else {
          details.site = 'IN-BHW-01';
          details.pallets = 8 + Math.floor(r() * 18);
        }
        legs.push({ seq: li + 1, mode: tpl.mode, partyId, from: tpl.from, to: tpl.to, milestones: ms, details });
        t = end + (6 + r() * 18) * H;
      });
      const air = lane.legs.some((l) => l.mode === 'air');
      const ocean = legs.find((l) => l.mode === 'ocean');
      const eq = String(ocean?.details.equipment ?? '');
      const weightKg = Math.round(air ? 150 + r() * 2300 : eq === '20GP' ? 8000 + r() * 13000 : ocean ? 9000 + r() * 15000 : 5500 + r() * 9000);
      // a light road load goes on a smaller truck
      for (const l of legs) if (l.details.equipment === '32 ft MXL (15 t)' && weightKg < 6800) l.details.equipment = '20 ft SXL (7 t)';
      const incoterm = lane.legs[0].mode === 'ocean' ? 'FOB' : lane.id === 'MCP-L03' || lane.id === 'MCP-L04' ? 'CIF' : air ? 'CPT' : lane.id === 'MCP-L05' ? 'FCA' : 'DAP';
      const plan: ShipmentPlan = { ref: '', clientId, origin: legs[0].from, destination: legs[legs.length - 1].to, incoterm, refs, legs, weightKg, pieces: 1 + Math.floor(r() * (air ? 30 : 600)) };
      const createdAt = q15(begin - (1.5 + r() * 4) * D);
      ships.push({ id: sid, lane, plan, createdAt, act: new Map(), est: [], pod: true, delivered: false, inFlight: false, planted: new Set() });
    }
  }
  ships.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  ships.forEach((s) => {
    const d = new Date(s.createdAt + 5.5 * H);
    s.plan.ref = `MCP-${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(++seqNo).padStart(4, '0')}`;
  });
  const shipIdx = new Map(ships.map((s) => [s.id, s]));

  // ---- actual times: delivered history has the full spread; shipments in flight a clean background ----
  for (const s of ships) {
    const r = rng(Number.parseInt(hash(`a:${s.id}`).slice(0, 8), 36) >>> 0);
    const flat = s.plan.legs.flatMap((l) => l.milestones.map((m) => ({ l, m })));
    const lastPlanned = flat[flat.length - 1].m.plannedAt;
    // decide from the plan whether it will still be moving now (clean background) or is history
    const historic = lastPlanned + 2 * D < now;
    let delay = 0;
    for (let i = 0; i < flat.length; i++) {
      const { l, m } = flat[i];
      const rel = reliab[l.partyId] ?? 0.88;
      let step = 0;
      if (historic) {
        if (l.mode === 'ocean') {
          if (m.code === 'DEPARTED' && r() > rel + 0.05) step += 7 * 24 * H; // rolled to the next week's vessel
          if (m.code === 'ARRIVED') step += Math.max(-24, gauss(r) * 18 + (r() > rel ? 30 + r() * 60 : 0)) * H;
          if (m.code === 'CUSTOMS_CLEARED') step += (r() < 0.07 ? 40 + r() * 90 : gauss(r) * 8) * H;
          if (m.code === 'DISCHARGED' || m.code === 'AVAILABLE') step += Math.abs(gauss(r)) * 4 * H;
        } else if (l.mode === 'air') {
          if (m.code === 'DEPARTED' && r() > rel) step += 24 * H; // offloaded to the next day's flight
          if (m.code === 'CUSTOMS_CLEARED') step += (r() < 0.06 ? 20 + r() * 30 : gauss(r) * 3) * H;
          else step += Math.abs(gauss(r)) * 1.5 * H;
        } else if (l.mode === 'road') {
          if (m.code === 'DELIVERED' || m.code === 'ARRIVED') step += (gauss(r) * 3 + (r() > rel ? 6 + r() * 18 : 0)) * H;
          else step += Math.abs(gauss(r)) * 1.5 * H;
        } else step += gauss(r) * 2 * H;
      } else {
        step = (r() - 0.6) * (l.mode === 'ocean' ? 6 : l.mode === 'air' ? 1 : 0.8) * H; // small, inside every grace
      }
      delay = Math.max(historic ? -24 * H : -2 * H, delay + step);
      const at = q15(m.plannedAt + delay);
      const rec = at + lagH(l.partyId, r, !historic) * H;
      s.act.set(mkey(l.seq, m.code), { at, rec });
    }
    const last = flat[flat.length - 1];
    const fin = s.act.get(mkey(last.l.seq, last.m.code))!;
    s.delivered = fin.rec <= now;
    s.deliveredAt = s.delivered ? fin.at : undefined;
    s.inFlight = !s.delivered && flat[0].m.plannedAt <= now;
    s.natural = historic && !s.delivered;
  }

  // ---- planted tracking problems on shipments in flight ----
  const moving = ships.filter((s) => s.inFlight && !s.natural && !s.plan.legs.some((l) => l.partyId === 'NRMH'));
  const used = new Set<string>();
  const nTrack = (w: number) => Math.max(1, Math.round((moving.length * rate.trackingPer100 * w) / 100));
  const takeMoving = (n: number, f: (s: Ship) => boolean) => {
    const out: Ship[] = [];
    for (const s of moving) {
      if (out.length >= n) break;
      if (used.has(s.id) || !f(s)) continue;
      used.add(s.id);
      out.push(s);
    }
    return out;
  };
  // where a shipment is now: the last milestone known by `now`
  const posOf = (s: Ship) => {
    const flat = s.plan.legs.flatMap((l) => l.milestones.map((m) => ({ l, m })));
    let i = -1;
    flat.forEach((x, k) => {
      const a = s.act.get(mkey(x.l.seq, x.m.code));
      if (a && a.rec <= now) i = k;
    });
    return { flat, i, cur: flat[i], next: flat[i + 1] };
  };
  const dropFrom = (s: Ship, k: number) => {
    const { flat } = posOf(s);
    for (let j = k; j < flat.length; j++) s.act.delete(mkey(flat[j].l.seq, flat[j].m.code));
  };
  // overdue: a milestone due 30 hours to 20 days ago never came, and nothing after it
  for (const s of takeMoving(nTrack(1.4), (s) => {
    const p = posOf(s);
    return p.i >= 1 && p.cur.l.mode !== 'warehouse' && p.cur.m.code !== 'CUSTOMS_CLEARED' && now - p.cur.m.plannedAt > 30 * H && now - p.cur.m.plannedAt < 20 * D;
  })) {
    const p = posOf(s);
    dropFrom(s, p.i);
    s.planted.add('overdue_milestone');
    planted.push({ kind: 'overdue_milestone', shipmentId: s.id, ref: s.plan.ref, detail: `${p.cur.m.code} at ${p.cur.m.locationId} planned ${Math.round((now - p.cur.m.plannedAt) / H)} h ago, never reported` });
  }
  // ETA drift: the carrier announces a later arrival
  for (const s of takeMoving(nTrack(1.4), (s) => {
    const p = posOf(s);
    return !!p.next && p.i >= 0 && p.next.m.plannedAt > now + 6 * H && p.next.l.mode !== 'warehouse';
  })) {
    const p = posOf(s);
    const main = s.lane.legs.some((x) => x.mode === 'ocean') ? 'ocean' : s.lane.legs.some((x) => x.mode === 'air') ? 'air' : 'road';
    const push = (main === 'ocean' ? 72 + 96 * R() : main === 'air' ? 14 : 12) * H; // well past the main mode's drift threshold
    dropFrom(s, p.i + 1);
    s.est.push({ legSeq: p.next.l.seq, code: p.next.m.code, at: q15(p.next.m.plannedAt + push), rec: now - 3 * H });
    s.planted.add('eta_drift');
    planted.push({ kind: 'eta_drift', shipmentId: s.id, ref: s.plan.ref, detail: `${p.next.l.partyId} now expects ${p.next.m.code} ${Math.round(push / H)} h late` });
  }
  // customs dwell: arrived, not cleared, well past the target
  for (const s of takeMoving(nTrack(1), (s) => {
    const p = posOf(s);
    if (!p.next || p.next.m.code !== 'CUSTOMS_CLEARED') return false;
    return true;
  })) {
    const p = posOf(s);
    // the arrival (or discharge) moved back so the goods have sat for 3 to 6 days
    const arr = p.cur;
    const held = (70 + R() * 70) * H;
    const a = s.act.get(mkey(arr.l.seq, arr.m.code))!;
    a.at = q15(now - held);
    a.rec = a.at + 0.5 * H;
    const prev = posOf(s).flat.filter((x) => x.l.seq === arr.l.seq && x.m.plannedAt < arr.m.plannedAt);
    for (const x of prev) {
      const b = s.act.get(mkey(x.l.seq, x.m.code));
      if (b && b.at > a.at) {
        b.at = a.at - 2 * H;
        b.rec = b.at + 0.5 * H;
      }
    }
    dropFrom(s, p.i + 1);
    s.planted.add('customs_dwell');
    planted.push({ kind: 'customs_dwell', shipmentId: s.id, ref: s.plan.ref, detail: `In customs at ${arr.m.locationId} for ${Math.round(held / H)} h` });
  }
  // more customs dwell: look for any moving shipment at its discharge, and hold it
  // silent truck: picked up, then nothing for 8 to 30 hours
  for (const s of takeMoving(nTrack(1), (s) => {
    const p = posOf(s);
    return !!p.cur && p.cur.l.mode === 'road' && p.cur.m.code === 'PICKED_UP' && !!p.next && p.next.l.seq === p.cur.l.seq && p.next.m.plannedAt > now + 8 * H;
  })) {
    const p = posOf(s);
    const a = s.act.get(mkey(p.cur.l.seq, 'PICKED_UP'))!;
    const quiet = (8 + R() * 22) * H;
    a.at = q15(now - quiet - 1 * H);
    a.rec = a.at + 0.5 * H;
    s.planted.add('silent_truck');
    planted.push({ kind: 'silent_truck', shipmentId: s.id, ref: s.plan.ref, detail: `${p.cur.l.partyId} truck silent for ${Math.round(quiet / H)} h after pick-up` });
  }
  // e-way bill expires before the truck arrives (a late truck on an Indian road leg)
  for (const s of takeMoving(nTrack(0.8), (s) => {
    const p = posOf(s);
    return !!p.cur && p.cur.l.mode === 'road' && p.cur.m.code === 'PICKED_UP' && typeof p.cur.l.details.ewayExpiresAt === 'number' && !!p.next && p.next.m.plannedAt > now + 4 * H;
  })) {
    const p = posOf(s);
    const exp = Number(p.cur.l.details.ewayExpiresAt);
    const end = p.cur.l.milestones[p.cur.l.milestones.length - 1];
    const at = Math.max(end.plannedAt, exp) + 14 * H;
    s.est.push({ legSeq: p.cur.l.seq, code: end.code, at: q15(at), rec: now - 2 * H });
    s.planted.add('eway_expiry');
    planted.push({ kind: 'eway_expiry', shipmentId: s.id, ref: s.plan.ref, detail: `Truck now expected after the e-way bill's validity ends` });
  }
  // e-way bill missing on an Indian road leg that has not finished
  for (const s of takeMoving(nTrack(0.5), (s) => {
    const p = posOf(s);
    return s.plan.legs.some((l) => typeof l.details.ewayBill === 'string' && !p.flat.filter((x) => x.l.seq === l.seq).every((x) => (s.act.get(mkey(x.l.seq, x.m.code))?.rec ?? Infinity) <= now));
  })) {
    const p = posOf(s);
    const l = s.plan.legs.find((x) => typeof x.details.ewayBill === 'string' && !p.flat.filter((y) => y.l.seq === x.seq).every((y) => (s.act.get(mkey(y.l.seq, y.m.code))?.rec ?? Infinity) <= now))!;
    delete l.details.ewayBill;
    delete l.details.ewayExpiresAt;
    delete s.plan.refs['E-way bill'];
    s.planted.add('eway_missing');
    planted.push({ kind: 'eway_missing', shipmentId: s.id, ref: s.plan.ref, detail: `No e-way bill on the ${l.from} to ${l.to} road leg` });
  }
  // a milestone skipped in the carrier's data (a later one came through)
  for (const s of takeMoving(nTrack(1), (s) => {
    const p = posOf(s);
    return p.i >= 2 && p.flat[p.i - 1].l.mode !== 'warehouse';
  })) {
    const p = posOf(s);
    const gone = p.flat[p.i - 1];
    s.act.delete(mkey(gone.l.seq, gone.m.code));
    s.planted.add('skipped_milestone');
    planted.push({ kind: 'skipped_milestone', shipmentId: s.id, ref: s.plan.ref, detail: `${gone.m.code} never reported; ${p.cur.m.code} came through` });
  }
  // proof of delivery missing on delivered shipments (older than a week, so past every POD allowance)
  const deliveredOld = ships.filter((s) => s.delivered && s.deliveredAt! < now - 7 * D);
  const podStep = Math.max(1, Math.floor(1 / Math.max(rate.missingPod, 1e-6)));
  for (let k = Math.floor(R() * podStep); k < deliveredOld.length; k += podStep) {
    const s = deliveredOld[k];
    s.pod = false;
    s.planted.add('missing_pod');
    planted.push({ kind: 'missing_pod', shipmentId: s.id, ref: s.plan.ref, detail: 'Delivered, no proof of delivery received' });
  }

  // ---- shipment events ----
  for (const s of ships) {
    ev(`created:${s.id}`, s.id, s.id, s.createdAt, s.createdAt, { type: 'SHIPMENT_CREATED', plan: s.plan }, 'manual', 'synth-ops');
    const lastLeg = s.plan.legs[s.plan.legs.length - 1];
    for (const l of s.plan.legs) {
      const src: KernelEvent['source'] = PARTIES.find((p) => p.id === l.partyId)!.feed.startsWith('DCSA') || l.mode === 'air' ? 'edi' : 'csv';
      for (const m of l.milestones) {
        const a = s.act.get(mkey(l.seq, m.code));
        if (!a || a.rec > now) continue;
        const pod = l === lastLeg && m.code === 'DELIVERED' && s.pod;
        ev(`m:${s.id}:${l.seq}:${m.code}`, s.id, s.id, a.at, a.rec, { type: 'MILESTONE', classifier: 'ACT', code: m.code, legSeq: l.seq, at: a.at, locationId: m.locationId, ...(pod ? { pod: true } : {}) }, src, `carrier:${l.partyId}`);
      }
      // trucks on the road send a position and arrival estimate every few hours; vessels an ETA every two days
      const flat = l.milestones;
      const started = s.act.get(mkey(l.seq, flat[0].code));
      const ended = s.act.get(mkey(l.seq, flat[flat.length - 1].code));
      if (started && started.rec <= now && !(ended && ended.rec <= now) && !s.planted.has('silent_truck') && !s.planted.has('overdue_milestone')) {
        const endM = flat[flat.length - 1];
        // a delay the carrier has announced moves its later estimates too
        const shift = Math.max(0, ...s.est.filter((e) => e.legSeq <= l.seq).map((e) => e.at - s.plan.legs.find((x) => x.seq === e.legSeq)!.milestones.find((x) => x.code === e.code)!.plannedAt));
        const every = l.mode === 'road' ? 4 * H : l.mode === 'ocean' ? 48 * H : 0;
        if (every) for (let tt = started.at + every; tt <= now - 0.5 * H; tt += every) ev(`e:${s.id}:${l.seq}:${tt}`, s.id, s.id, tt, tt + 0.2 * H, { type: 'MILESTONE', classifier: 'EST', code: endM.code, legSeq: l.seq, at: (ended?.at ?? endM.plannedAt) + shift, locationId: endM.locationId }, src, `carrier:${l.partyId}`);
      }
    }
    for (const e of s.est) {
      const m = s.plan.legs.find((l) => l.seq === e.legSeq)!.milestones.find((x) => x.code === e.code)!;
      ev(`est:${s.id}:${e.legSeq}:${e.code}`, s.id, s.id, e.rec, e.rec, { type: 'MILESTONE', classifier: 'EST', code: e.code, legSeq: e.legSeq, at: e.at, locationId: m.locationId }, 'edi', `carrier:${s.plan.legs.find((l) => l.seq === e.legSeq)!.partyId}`);
    }
  }

  // ---- documents: a bill of lading or air waybill and a commercial invoice for a third of ocean and air shipments ----
  const docKinds: PlantKind[] = ['doc_weight', 'doc_pieces', 'doc_container', 'doc_consignee', 'doc_hs', 'doc_value', 'doc_pol'];
  let docN = 0;
  const docTexts: Synth['docTexts'] = [];
  for (const s of ships) {
    const main = s.plan.legs.find((l) => l.mode === 'ocean' || l.mode === 'air');
    if (!main) continue;
    const r = rng(Number.parseInt(hash(`d:${s.id}`).slice(0, 8), 36) >>> 0);
    if (r() > 0.34) continue;
    const dep = s.act.get(mkey(main.seq, 'DEPARTED'));
    if (!dep || dep.rec > now) continue;
    docN++;
    const plant: PlantKind | null = r() < rate.docs ? docKinds[docN % docKinds.length] : null;
    const client = CLIENTS.find((c) => c.id === s.plan.clientId)!;
    const exportFromIndia = isIndian(s.plan.origin);
    const party = PARTIES.find((p) => p.id === main.partyId)!;
    const air = main.mode === 'air';
    const sku = s.lane.sku[Math.floor(r() * s.lane.sku.length)];
    const value = Math.round((air ? 40 : 8) * s.plan.weightKg * (0.8 + r() * 0.6));
    const supplier = exportFromIndia ? '' : s.plan.origin === 'NLRTM' ? 'Hollandsche Machinefabriek BV' : s.plan.origin === 'MYPKG' ? 'Selangor Edible Oils Sdn Bhd' : 'Pearl River Electronics Co Ltd';
    const buyer = exportFromIndia ? (s.plan.destination === 'HAMC' ? 'Nordlicht Textilhandel GmbH' : s.plan.destination === 'NWK' ? 'Atlantic Home Goods Inc' : s.plan.destination === 'DTWC' ? 'Great Lakes Assembly Inc' : s.plan.destination === 'VNLC' ? 'Maas Pharma Distributie BV' : s.plan.destination === 'CHIC' ? 'Prairie Health Supply Inc' : 'Rhein Pharma Handel GmbH') : '';
    let shipper = exportFromIndia ? client.name : supplier;
    let consignee = exportFromIndia ? buyer : client.name;
    let w = s.plan.weightKg;
    let pcs = s.plan.pieces;
    let cont = s.plan.refs.Container;
    let hsInv = sku[2];
    let valInv = value;
    let pol = siteName(main.from);
    if (plant === 'doc_weight') w = Math.round(w * 1.06 + 90);
    if (plant === 'doc_pieces') pcs = pcs + 3 + Math.floor(r() * 9);
    if (plant === 'doc_container' && cont) cont = containerNo(party.code, digits(r, 6));
    if (plant === 'doc_consignee') {
      if (exportFromIndia) shipper = client.name.replace(/[A-Za-z]+ /, 'Sarvottam ');
      else consignee = client.name.split(' ')[0].slice(0, -1) + 'is Trading Co'; // a misspelt, wrong addressee
    }
    if (plant === 'doc_hs') hsInv = sku[2].slice(0, 4) + String((Number(sku[2].slice(4)) + 10) % 100).padStart(2, '0');
    if (plant === 'doc_value') valInv = value + 1250;
    if (plant === 'doc_pol') pol = air ? 'Bengaluru airport (BLR)' : 'Mundra';
    if (plant === 'doc_container' && !cont) continue;
    const ref = air ? `MAWB No: ${s.plan.refs.MAWB}\nHAWB No: ${s.plan.refs.HAWB}` : `B/L No: ${s.plan.refs.MBL}\nHBL No: ${s.plan.refs.HBL}`;
    const transport = `${air ? 'AIR WAYBILL' : 'BILL OF LADING'}
${ref}
Shipper: ${shipper}
Consignee: ${consignee}
Notify party: Meridian Chain Partners, Andheri East, Mumbai 400069
${air ? 'Airport of departure' : 'Port of loading'}: ${pol}
${air ? 'Airport of destination' : 'Port of discharge'}: ${siteName(main.to)}
${cont ? `Container: ${cont} ${main.details.equipment}\n` : ''}No. of packages: ${pcs}
Gross weight: ${w.toLocaleString('en-IN')} kg
Incoterms 2020: ${s.plan.incoterm}
HS code: ${sku[2].slice(0, 4)}.${sku[2].slice(4)}
Description of goods: ${sku[1]}
PO: ${s.plan.refs.PO}`;
    const invNo = `${exportFromIndia ? client.id : 'EXP'}/${digits(r, 5)}`;
    const commercial = `COMMERCIAL INVOICE
Invoice No: ${invNo}
Shipper / Exporter: ${exportFromIndia ? client.name : supplier}
Consignee: ${exportFromIndia ? buyer : client.name}
PO: ${s.plan.refs.PO}
Item: ${sku[0]} ${sku[1]}
HS code: ${hsInv.slice(0, 4)}.${hsInv.slice(4)}
Packages: ${s.plan.pieces}
Gross weight: ${s.plan.weightKg.toLocaleString('en-IN')} kg
Terms of delivery: ${s.plan.incoterm}
Country of origin: ${exportFromIndia ? 'India' : s.plan.origin === 'NLRTM' ? 'Netherlands' : s.plan.origin === 'MYPKG' ? 'Malaysia' : 'China'}
Total invoice value: USD ${valInv.toLocaleString('en-US')}.00${exportFromIndia ? `\nIRN: ${(hash(`irn1:${s.id}`) + hash(`irn2:${s.id}`) + hash(`irn3:${s.id}`) + hash(`irn4:${s.id}`) + hash(`irn5:${s.id}`) + hash(`irn6:${s.id}`) + hash(`irn7:${s.id}`)).replace(/[^0-9a-f]/g, '').padEnd(64, '0').slice(0, 64)}` : ''}`;
    const docs = [
      { name: `${air ? 'Air waybill' : 'Bill of lading'} ${s.plan.ref}`, text: transport },
      { name: `Commercial invoice ${invNo}`, text: commercial },
    ];
    // a bill of entry for imports into India, carrying the declared value
    if (!exportFromIndia) docs.push({ name: `Bill of entry ${s.plan.ref}`, text: `BILL OF ENTRY FOR HOME CONSUMPTION\nPort: ${siteName(main.to)}\nImporter: ${client.name}\nHS code: ${sku[2].slice(0, 4)}.${sku[2].slice(4)}\nAssessable value: USD ${value.toLocaleString('en-US')}.00\nGross weight: ${s.plan.weightKg.toLocaleString('en-IN')} kg` });
    else if (plant === 'doc_value') docs.push({ name: `Packing list ${s.plan.ref}`, text: `PACKING LIST\nShipper: ${client.name}\nTotal cartons: ${s.plan.pieces}\nGross weight: ${s.plan.weightKg.toLocaleString('en-IN')} kg\nDeclared value: USD ${value.toLocaleString('en-US')}.00` });
    const at = dep.at + 6 * H;
    for (const d of docs) {
      // read by the OS's own rule reader, as when a person attaches the file with no AI available
      const read = readDocByRules(d.text);
      const doc = { ...read, id: `doc_${hash(`${s.id}:${d.name}`)}`, name: d.name, sha256: hash(d.text) };
      docTexts.push({ shipmentId: s.id, docId: doc.id, name: d.name, text: d.text });
      ev(`doc:${s.id}:${d.name}`, s.id, s.id, at, Math.min(now, at + 2 * H), { type: 'DOC_ATTACHED', doc }, 'document', 'synth-ops');
    }
    if (plant) {
      s.planted.add(plant);
      planted.push({ kind: plant, shipmentId: s.id, ref: s.plan.ref, detail: `Planted ${plant.replace('doc_', '')} difference in the documents` });
    }
  }

  // ---- carrier invoices ----
  const invoices: Invoice[] = [];
  const cleanInvoices: string[] = [];
  let leakage = 0;
  let spend = 0;
  const pickPlant = (r: () => number, mode: Mode, roadIndia: boolean): PlantKind | null => {
    const x = r();
    if (x > rate.invoice) return null;
    const list: [PlantKind, number][] = [
      ['base_overcharge', 4],
      ['within_tolerance', 2],
      ['unexpected_charge', 3],
      ['rebilled_line', 1],
      ['bad_reference', 1],
      ...(mode === 'ocean' ? ([['demurrage_inflated', 2], ['wrong_equipment_rate', 2]] as [PlantKind, number][]) : []),
      
    ];
    return pickW(r, list);
  };
  const allRefs = new Set(ships.flatMap((x) => [x.plan.ref, ...Object.values(x.plan.refs), ...x.plan.legs.flatMap((l) => [String(l.details.lr ?? ''), String(l.details.container ?? '')])]));
  /** two digits swapped, as a clerk would type it, made sure to match nothing on record */
  const typo = (ref: string) => {
    const d = [...ref].map((c, i) => (/\d/.test(c) ? i : -1)).filter((i) => i >= 0);
    for (let k = d.length - 1; k > 0; k--) {
      const a = [...ref];
      [a[d[k]], a[d[k - 1]]] = [a[d[k - 1]], a[d[k]]];
      const t = a.join('');
      if (t !== ref && !allRefs.has(t)) return t;
    }
    return ref + '1';
  };
  type Line = InvoiceLine & { plant?: PlantKind; sid: string; inr: number };
  const expectedLines = (s: Ship, l: LegPlan): { lines: Omit<InvoiceLine, 'n'>[]; ccy: Ccy } => {
    const startAct = s.act.get(mkey(l.seq, l.milestones[0].code));
    const tStart = startAct?.at ?? l.milestones[0].plannedAt;
    const card = cardAt(l.partyId, l.from, l.to, tStart);
    const ref = String(l.details.container ?? (l.mode === 'air' ? s.plan.refs.MAWB : l.details.lr ?? s.plan.ref));
    const out: Omit<InvoiceLine, 'n'>[] = [];
    const add = (code: ChargeCode, description: string, amount: number) => out.push({ code, description, ref, amount: +amount.toFixed(2) });
    if (l.mode === 'ocean') {
      const eq = String(l.details.equipment);
      add('BASE', `Ocean freight ${eq} ${l.from}-${l.to}`, card.base[eq]);
      for (const c of card.charges) if (c.ccy === card.ccy) add(c.code, c.code === 'FUEL' ? 'Bunker adjustment factor' : 'B/L fee', c.amount);
    } else if (l.mode === 'air') {
      add('BASE', `Air freight ${s.plan.weightKg} kg ${l.from}-${l.to}`, card.base['*'] * s.plan.weightKg);
      add('FUEL', 'Fuel surcharge', 0.65 * s.plan.weightKg);
      add('DOC', 'AWB fee', 35);
    } else if (l.mode === 'warehouse') {
      const days = Math.max(1, Math.round((l.milestones[l.milestones.length - 1].plannedAt - l.milestones[0].plannedAt) / D));
      add('BASE', `Storage ${l.details.pallets} pallets × ${days} days`, card.base['*'] * Number(l.details.pallets) * days);
    } else {
      const eq = String(l.details.equipment ?? '');
      const base = card.base[eq] ?? card.base['*'];
      add('BASE', `Freight ${l.from}-${l.to} LR ${l.details.lr}${eq ? ` (${eq})` : ''}`, base);
      if (card.fuel) {
        const d = dieselAt(tStart);
        if (d != null) {
          const f = fuelSurcharge(card.fuel, d, base);
          if (f.amount > 0) add('FUEL', `Diesel surcharge ${f.pct}%`, f.amount);
        }
      }
    }
    return { lines: out, ccy: card.ccy };
  };
  const localLines = (s: Ship, l: LegPlan): Omit<InvoiceLine, 'n'>[] => {
    // local charges at an Indian port, billed in rupees by the line's agent
    const card = cardAt(l.partyId, l.from, l.to, l.milestones[0].plannedAt);
    const ref = String(l.details.container);
    const out: Omit<InvoiceLine, 'n'>[] = [];
    for (const c of card.charges) if (c.ccy === 'INR') out.push({ code: c.code, description: c.code === 'THC' ? 'Terminal handling charges' : 'Delivery order fee', ref, amount: c.amount });
    return out;
  };
  const demurrageDays = (s: Ship, l: LegPlan) => {
    const disc = s.act.get(mkey(l.seq, 'DISCHARGED'));
    const next = s.plan.legs.find((x) => x.seq === l.seq + 1);
    const out = next?.mode === 'road' ? s.act.get(mkey(next.seq, next.milestones[0].code)) : s.act.get(mkey(l.seq, 'AVAILABLE'));
    if (!disc || !out || disc.rec > now || out.rec > now) return null;
    return Math.max(0, Math.ceil((out.at - disc.at) / D) - 4);
  };
  const legDone = (s: Ship, l: LegPlan) => {
    const a = s.act.get(mkey(l.seq, l.milestones[l.milestones.length - 1].code));
    return a && a.rec <= now ? a : undefined;
  };
  const pushInvoice = (inv: Invoice, lines: Line[], plantedHere: PlantKind[]) => {
    inv.lines = lines.map(({ plant: _p, sid: _s, inr: _i, ...x }, k) => ({ ...x, n: k + 1 }));
    inv.total = +inv.lines.reduce((a, x) => a + x.amount, 0).toFixed(2);
    invoices.push(inv);
    spend += toInr(inv.total, inv.ccy);
    if (!plantedHere.length) cleanInvoices.push(inv.id);
  };

  // per-shipment invoices for ocean, air, abroad road and the warehouse; a monthly invoice for Indian road carriers
  const monthly = new Map<string, { party: string; month: string; items: { s: Ship; l: LegPlan; at: number }[] }>();
  for (const s of ships) {
    for (const l of s.plan.legs) {
      const done = legDone(s, l);
      const party = PARTIES.find((p) => p.id === l.partyId)!;
      const roadIndia = l.mode === 'road' && isIndian(l.from) && isIndian(l.to);
      if (roadIndia) {
        if (!done) continue;
        const d = new Date(done.at + 5.5 * H);
        const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
        const k = `${l.partyId}|${month}`;
        const m = monthly.get(k) ?? { party: l.partyId, month, items: [] };
        m.items.push({ s, l, at: done.at });
        monthly.set(k, m);
        continue;
      }
      const r = rng(Number.parseInt(hash(`i:${s.id}:${l.seq}`).slice(0, 8), 36) >>> 0);
      // billed before delivery: an ocean line bills on departure
      const dep = s.act.get(mkey(l.seq, 'DEPARTED'));
      const early = l.mode === 'ocean' && !done && dep && dep.rec <= now - 3 * D && r() < 0.06;
      if (!done && !early) continue;
      const date = early ? dep!.at + 2 * D : done!.at + (2 + r() * 8) * D;
      if (date > now) continue;
      const { lines: exp, ccy } = expectedLines(s, l);
      const lines: Line[] = exp.map((x, k) => ({ ...x, n: k + 1, sid: s.id, inr: 0 }));
      const plants: PlantKind[] = [];
      const id = `I${hash(`inv:${s.id}:${l.seq}`).slice(0, 9).toUpperCase()}`;
      const number = `${party.code}/${new Date(date).getUTCFullYear() % 100}/${digits(r, 6)}`;
      if (early) {
        plants.push('billed_before_delivery');
        planted.push({ kind: 'billed_before_delivery', shipmentId: s.id, ref: s.plan.ref, invoiceId: id, partyId: l.partyId, detail: `${party.name} billed ocean freight on departure, before delivery` });
      } else {
        const p = pickPlant(r, l.mode, false);
        const base = lines.find((x) => x.code === 'BASE')!;
        if (p === 'base_overcharge') {
          const f = 1.04 + r() * 0.1;
          const extra = +(base.amount * (f - 1)).toFixed(2);
          base.amount = +(base.amount + extra).toFixed(2);
          plants.push(p);
          planted.push({ kind: p, invoiceId: id, line: base.n, shipmentId: s.id, ref: s.plan.ref, partyId: l.partyId, inr: toInr(extra, ccy), detail: `Base freight billed ${Math.round((f - 1) * 100)}% over the card` });
          leakage += toInr(extra, ccy);
        } else if (p === 'within_tolerance') {
          base.amount = +(base.amount * 1.012).toFixed(2);
          planted.push({ kind: p, invoiceId: id, line: base.n, shipmentId: s.id, ref: s.plan.ref, partyId: l.partyId, detail: 'Base freight 1.2% over the card: inside the 2% tolerance, should pass' });
        } else if (p === 'unexpected_charge') {
          const [desc, amt] = l.mode === 'ocean' ? (['Peak season surcharge', 250] as const) : l.mode === 'air' ? (['Security screening surcharge', 0.12 * s.plan.weightKg] as const) : (['Waiting charges', ccy === 'EUR' ? 95 : 140] as const);
          lines.push({ n: lines.length + 1, code: 'OTHER', description: desc, ref: base.ref, amount: +amt.toFixed(2), sid: s.id, inr: 0 });
          plants.push(p);
          planted.push({ kind: p, invoiceId: id, line: lines.length, shipmentId: s.id, ref: s.plan.ref, partyId: l.partyId, inr: toInr(amt, ccy), detail: `${desc} not in the contract` });
          leakage += toInr(amt, ccy);
        } else if (p === 'wrong_equipment_rate' && l.details.equipment !== '40HC') {
          const card = cardAt(l.partyId, l.from, l.to, l.milestones[0].plannedAt);
          const extra = card.base['40HC'] - base.amount;
          base.amount = card.base['40HC'];
          base.description = base.description.replace(String(l.details.equipment), '40HC');
          plants.push(p);
          planted.push({ kind: p, invoiceId: id, line: base.n, shipmentId: s.id, ref: s.plan.ref, partyId: l.partyId, inr: toInr(extra, ccy), detail: `Billed the 40HC rate for a ${l.details.equipment}` });
          leakage += toInr(extra, ccy);
        } else if (p === 'bad_reference') {
          base.ref = typo(base.ref);
          plants.push(p);
          planted.push({ kind: p, invoiceId: id, line: base.n, shipmentId: s.id, ref: s.plan.ref, partyId: l.partyId, detail: `Line references ${base.ref}, which matches no shipment` });
        } else if (p === 'rebilled_line' && invoices.length > 3) {
          // a line already billed on an earlier invoice by this carrier comes back on this one
          const prior = invoices.filter((x) => x.partyId === l.partyId && x.ccy === ccy && x.date < date - 5 * D && x.lines.some((y) => y.code === 'BASE' && allRefs.has(y.ref))).slice(-3)[0];
          if (prior) {
            const pl = prior.lines.find((y) => y.code === 'BASE' && allRefs.has(y.ref))!;
            lines.push({ n: lines.length + 1, code: 'BASE', description: pl.description, ref: pl.ref, amount: pl.amount, sid: s.id, inr: 0 });
            plants.push(p);
            planted.push({ kind: p, invoiceId: id, line: lines.length, partyId: l.partyId, inr: toInr(pl.amount, ccy), detail: `Freight for ${pl.ref} billed again (first billed on ${prior.number})` });
            leakage += toInr(pl.amount, ccy);
          }
        } else if (p === 'demurrage_inflated') {
          // handled on the local-charges invoice below
          plants.push(p);
        }
      }
      if (!done && !s.pod) plants.push('billed_without_pod');
      if (done && !s.pod && l === s.plan.legs[s.plan.legs.length - 1]) {
        plants.push('billed_without_pod');
        planted.push({ kind: 'billed_without_pod', shipmentId: s.id, ref: s.plan.ref, invoiceId: id, partyId: l.partyId, detail: 'Last-leg carrier billed with no proof of delivery' });
      }
      const inflate = plants.includes('demurrage_inflated');
      pushInvoice({ id, partyId: l.partyId, number, date, ccy, lines: [], total: 0 }, lines, plants.filter((x) => x !== 'demurrage_inflated'));
      // local charges in India, with demurrage worked out from the events
      if (l.mode === 'ocean' && l.to.startsWith('IN') && done) {
        const loc: Line[] = localLines(s, l).map((x, k) => ({ ...x, n: k + 1, sid: s.id, inr: 0 }));
        const dd = demurrageDays(s, l);
        const lp: PlantKind[] = [];
        const lid = `I${hash(`loc:${s.id}:${l.seq}`).slice(0, 9).toUpperCase()}`;
        if (dd != null && (dd > 0 || inflate)) {
          const billedDays = dd + (inflate ? 2 + Math.floor(r() * 3) : 0);
          loc.push({ n: loc.length + 1, code: 'DEMURRAGE', description: `Demurrage ${billedDays} days`, ref: String(l.details.container), amount: +(billedDays * 85 * FX.USD).toFixed(2), sid: s.id, inr: 0 });
          if (inflate) {
            lp.push('demurrage_inflated');
            planted.push({ kind: 'demurrage_inflated', invoiceId: lid, line: loc.length, shipmentId: s.id, ref: s.plan.ref, partyId: l.partyId, inr: (billedDays - dd) * 85 * FX.USD, detail: `Demurrage billed for ${billedDays} days; the events show ${dd}` });
            leakage += (billedDays - dd) * 85 * FX.USD;
          }
        }
        pushInvoice({ id: lid, partyId: l.partyId, number: `${party.code}/LC/${digits(r, 6)}`, date: date + D, ccy: 'INR', lines: [], total: 0 }, loc, lp);
      }
    }
  }
  // monthly road invoices, with GST at 18% under forward charge (none from a reverse-charge carrier)
  for (const m of [...monthly.values()].sort((a, b) => (a.month < b.month ? -1 : 1))) {
    const party = PARTIES.find((p) => p.id === m.party)!;
    const [y, mo] = m.month.split('-').map(Number);
    const date = Date.UTC(y, mo, 3, 6); // the 3rd of the next month
    if (date > now) continue;
    const r = rng(Number.parseInt(hash(`mi:${m.party}:${m.month}`).slice(0, 8), 36) >>> 0);
    const id = `I${hash(`minv:${m.party}:${m.month}`).slice(0, 9).toUpperCase()}`;
    const lines: Line[] = [];
    const plants: PlantKind[] = [];
    for (const it of m.items.sort((a, b) => a.at - b.at)) {
      const { lines: exp } = expectedLines(it.s, it.l);
      for (const x of exp) lines.push({ ...x, n: lines.length + 1, sid: it.s.id, inr: 0 });
      const base = lines.filter((x) => x.sid === it.s.id && x.code === 'BASE').pop()!;
      const p = pickPlant(r, 'road', true);
      if (p === 'base_overcharge') {
        const extra = Math.round(base.amount * (0.05 + r() * 0.08));
        base.amount += extra;
        plants.push(p);
        planted.push({ kind: p, invoiceId: id, line: base.n, shipmentId: it.s.id, ref: it.s.plan.ref, partyId: m.party, inr: extra, detail: `Freight on LR ${base.ref} billed ₹${extra} over the card` });
        leakage += extra;
      } else if (p === 'within_tolerance') {
        base.amount += Math.min(400, Math.round(base.amount * 0.01));
        planted.push({ kind: p, invoiceId: id, line: base.n, shipmentId: it.s.id, ref: it.s.plan.ref, partyId: m.party, detail: 'Within tolerance: should pass' });
      } else if (p === 'unexpected_charge') {
        const amt = 1500 + Math.round(r() * 1500);
        lines.push({ n: lines.length + 1, code: 'LOADING', description: 'Loading charges', ref: base.ref, amount: amt, sid: it.s.id, inr: amt });
        plants.push(p);
        planted.push({ kind: p, invoiceId: id, line: lines.length, shipmentId: it.s.id, ref: it.s.plan.ref, partyId: m.party, inr: amt, detail: 'Loading charges the card does not allow' });
        leakage += amt;
      } else if (p === 'bad_reference') {
        base.ref = typo(base.ref);
        plants.push(p);
        planted.push({ kind: p, invoiceId: id, line: base.n, shipmentId: it.s.id, ref: it.s.plan.ref, partyId: m.party, detail: `LR typed as ${base.ref}` });
      } else if (p === 'rebilled_line') {
        const prior = invoices.filter((x) => x.partyId === m.party && x.date < date - 5 * D).pop();
        const pl = prior?.lines.find((y) => y.code === 'BASE' && allRefs.has(y.ref));
        if (pl) {
          lines.push({ n: lines.length + 1, code: 'BASE', description: pl.description, ref: pl.ref, amount: pl.amount, sid: it.s.id, inr: pl.amount });
          plants.push(p);
          planted.push({ kind: p, invoiceId: id, line: lines.length, partyId: m.party, inr: pl.amount, detail: `LR ${pl.ref} billed again (first on ${prior!.number})` });
          leakage += pl.amount;
        }
      }
      // fuel on the old diesel price: a clause carrier bills a step too many
      if (FUEL_CLAUSE[m.party] && r() < 0.1) {
        const f = lines.filter((x) => x.sid === it.s.id && x.code === 'FUEL').pop();
        if (f) {
          const extra = Math.round(base.amount * 0.015);
          f.amount += extra;
          plants.push('fuel_overbilled');
          planted.push({ kind: 'fuel_overbilled', invoiceId: id, line: f.n, shipmentId: it.s.id, ref: it.s.plan.ref, partyId: m.party, inr: extra, detail: 'Fuel surcharge three steps above the diesel price that week' });
          leakage += extra;
        }
      }
      // a carrier whose rate fell keeps billing the old rate
      const card = cardAt(it.l.partyId, it.l.from, it.l.to, it.l.milestones[0].plannedAt);
      if (card.version === 2 && m.party === 'BHFM' && r() < 0.35) {
        const old = cards.find((c) => c.id === card.id)!;
        const eq = String(it.l.details.equipment ?? '');
        const extra = (old.base[eq] ?? old.base['*']) - base.amount;
        if (extra > 0) {
          base.amount += extra;
          plants.push('old_rate_after_revision');
          planted.push({ kind: 'old_rate_after_revision', invoiceId: id, line: base.n, shipmentId: it.s.id, ref: it.s.plan.ref, partyId: m.party, inr: extra, detail: 'Billed the rate from before the revision' });
          leakage += extra;
        }
      }
      if (!it.s.pod && it.l === it.s.plan.legs[it.s.plan.legs.length - 1]) {
        plants.push('billed_without_pod');
        planted.push({ kind: 'billed_without_pod', shipmentId: it.s.id, ref: it.s.plan.ref, invoiceId: id, partyId: m.party, detail: 'Billed with no proof of delivery' });
      }
    }
    const sub = lines.reduce((a, x) => a + x.amount, 0);
    let pct = party.reverseCharge ? 0 : 18;
    let taxBase = sub;
    if (!party.reverseCharge && r() < 0.12) {
      taxBase = Math.round(sub * 1.1); // GST worked on a figure 10% above the freight billed
      plants.push('gst_wrong_amount');
      planted.push({ kind: 'gst_wrong_amount', invoiceId: id, partyId: m.party, inr: Math.round(sub * 0.018), detail: 'GST at 18% worked on a base 10% above the freight billed (19.8% effective)' });
      leakage += Math.round(sub * 0.018);
    }
    if (party.reverseCharge && r() < 0.5) {
      pct = 5;
      plants.push('gst_on_reverse_charge');
      planted.push({ kind: 'gst_on_reverse_charge', invoiceId: id, partyId: m.party, inr: Math.round(sub * 0.05), detail: 'A reverse-charge carrier billed GST; the team also owes it under reverse charge, so it would be paid twice' });
      leakage += Math.round(sub * 0.05);
    }
    if (pct) lines.push({ n: lines.length + 1, code: 'TAX', description: `IGST/CGST+SGST ${pct}% (GTA, forward charge)`, ref: m.items[0].l.details.lr as string, amount: Math.round(taxBase * pct) / 100, sid: m.items[0].s.id, inr: 0 });
    pushInvoice({ id, partyId: m.party, number: `${party.code}/${m.month.replace('-', '')}/${digits(r, 4)}`, date, ccy: 'INR', lines: [], total: 0 }, lines, plants);
  }
  // duplicate invoices: a carrier sends the same invoice again, same number, a few days later
  const dupFrom = invoices.filter((i) => cleanInvoices.includes(i.id) && i.date < now - 10 * D);
  const nDup = Math.round((invoices.length * rate.duplicatesPer100) / 100);
  const dupStep = Math.max(1, Math.floor(dupFrom.length / Math.max(1, nDup)));
  for (let k = 0; k < nDup && k * dupStep < dupFrom.length; k++) {
    const src = dupFrom[k * dupStep];
    const id = `I${hash(`dup:${src.id}`).slice(0, 9).toUpperCase()}`;
    invoices.push({ ...src, id, date: src.date + 4 * D, lines: src.lines.map((l) => ({ ...l })) });
    planted.push({ kind: 'duplicate_invoice', invoiceId: id, partyId: src.partyId, inr: toInr(src.total, src.ccy), detail: `Invoice ${src.number} received twice` });
    leakage += toInr(src.total, src.ccy);
  }
  invoices.sort((a, b) => a.date - b.date);
  for (const inv of invoices) ev(`inv:${inv.id}`, inv.id, inv.id, inv.date, inv.date + 3 * H, { type: 'INVOICE_RECEIVED', invoice: inv }, 'email', 'synth-finance');

  // ---- messy import files ----
  const files = messyFiles(ships, now, planted, shipIdx);

  events.sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
  return {
    now,
    start,
    events,
    cards: [...cards, ...revs.map((r) => r.card)],
    invoices,
    files,
    docTexts,
    truth: {
      planted,
      shipments: ships.map((s) => {
        const last = s.plan.legs[s.plan.legs.length - 1];
        const lateH = s.deliveredAt != null ? (s.deliveredAt - last.milestones[last.milestones.length - 1].plannedAt) / H : undefined;
        return { id: s.id, ref: s.plan.ref, lane: s.lane.id, clientId: s.plan.clientId, delivered: s.delivered, inFlight: s.inFlight, lateH, natural: s.natural };
      }),
      cleanInvoices,
      leakageInr: Math.round(leakage),
      spendInr: Math.round(spend),
    },
  };
}

const INDIAN = new Set(['INNSA', 'INMAA', 'INCCU', 'BOM', 'DEL', 'MAA', 'HYD', 'BHW', 'GGN', 'BLR', 'PNQ', 'CHN', 'AMDP', 'GNVP', 'TUPM', 'SNPP', 'KOLD', 'GAUD', 'INMUN']);
export const isIndian = (id: string) => INDIAN.has(id);
const NAMES: Record<string, string> = { INNSA: 'Nhava Sheva (JNPT)', INMAA: 'Chennai port', CNSHA: 'Shanghai', NLRTM: 'Rotterdam', DEHAM: 'Hamburg', BOM: 'Mumbai airport', FRA: 'Frankfurt airport', BHW: 'Bhiwandi DC', GGN: 'Gurugram DC', BLR: 'Bengaluru DC', PNQ: 'Pune plant', CHN: 'Sriperumbudur plant', DUS: 'Duisburg consignee', NWK: 'Newark consignee' };
export const siteName = (id: string) => NAMES[id] ?? SITES.find((s) => s.id === id)?.name ?? id;
/** 23:59 India time on the day holding `t` (an e-way bill is valid to midnight of its last day). */
function endOfDayIst(t: number) {
  const local = t + 5.5 * H;
  return Math.floor(local / D) * D + D - 60_000 - 5.5 * H;
}

// ---------------------------------------------------------------------------------------------------------------
// messy import files, as a new customer would send them

function messyFiles(ships: Ship[], now: number, planted: Planted[], _idx: Map<string, Ship>): SynthFile[] {
  const files: SynthFile[] = [];
  const bad = (f: SynthFile, row: number, why: string) => {
    f.badRows.push({ row, why });
    planted.push({ kind: 'import_row', file: f.name, row, detail: why });
  };

  // 1. the onboarding workbook: clients, carriers, sites and lanes
  const clients: SynthFile = { name: 'Clients', kind: 'workbook-sheet', badRows: [], rows: [['Client ID', 'Registered name', 'Short name', 'Service level', 'GSTIN', 'GST state', 'Reverse charge']] };
  for (const c of CLIENTS) clients.rows!.push([c.id, c.name, c.short, c.sla, c.gstin ?? '', '', c.reverseCharge ? 'yes' : 'no']);
  clients.rows!.push(['', 'Vasudha Agro Exports', 'Vasudha', 'gold', gstin('27', 'AABCV1010T').slice(0, 14) + 'X', '', 'no']);
  bad(clients, clients.rows!.length, 'unknown service level "gold" and a GSTIN with the wrong check character');
  clients.rows!.push(['', 'Tarang Beverages', 'Tarang', 'standard', gstin('29', 'AAGCT4521L'), 'Maharashtra', 'no']);
  bad(clients, clients.rows!.length, 'GSTIN registered in Karnataka, GST state given as Maharashtra');
  files.push(clients);

  const carriers: SynthFile = { name: 'Carriers', kind: 'workbook-sheet', badRows: [], rows: [['Carrier ID', 'Carrier name', 'Type', 'Code', 'Status data arrives as', 'GSTIN', 'GST state', 'Reverse charge']] };
  for (const p of PARTIES) carriers.rows!.push([p.id, p.name, p.kind, p.code, p.feed, p.gstin ?? '', '', p.reverseCharge ? 'yes' : 'no']);
  carriers.rows!.push(['', 'Shree Ram Packers', 'supplier', 'SRP', '', '', '', '']);
  bad(carriers, carriers.rows!.length, 'a supplier on the carriers sheet');
  carriers.rows!.push(['', 'Vayu Roadlines', 'rail', 'VAYU', '', '', '', '']);
  bad(carriers, carriers.rows!.length, 'unknown type "rail"');
  carriers.rows!.push(['', 'Mahalaxmi Transport', 'road', 'MLXT', 'Email status', '', '', 'yes']);
  bad(carriers, carriers.rows!.length, 'reverse charge with no GSTIN');
  files.push(carriers);

  const sites: SynthFile = { name: 'Sites', kind: 'workbook-sheet', badRows: [], rows: [['Site ID', 'Site name', 'Type', 'Code', 'Country', 'Latitude', 'Longitude', 'Time zone']] };
  for (const s of SITES) sites.rows!.push([s.id, s.name, s.kind === 'dc' ? 'distribution centre' : s.kind === 'customer' ? 'customer site' : s.kind, s.code, s.country, String(s.lat), String(s.lon), s.tz]);
  sites.rows!.push(['', 'Nagpur cross-dock', 'distribution centre', 'IN-NAG-01', 'IN', '', '79.09', 'Asia/Kolkata']);
  bad(sites, sites.rows!.length, 'no latitude');
  sites.rows!.push(['', 'Lucknow DC', 'distribution centre', 'IN-LKO-01', 'India', '26.85', '80.95', '']);
  bad(sites, sites.rows!.length, 'country written as "India", not a two-letter code');
  sites.rows!.push(['', 'Surat plant', 'plant', 'IN-STV-P1', 'IN', '72.83', '21.17', 'Asia/Kolkata']);
  bad(sites, sites.rows!.length, 'latitude and longitude swapped: the point is not in India');
  files.push(sites);

  const lanes: SynthFile = { name: 'Lanes', kind: 'workbook-sheet', badRows: [], rows: [['Lane ID', 'Lane name', 'Leg', 'Mode', 'From', 'To', 'Transit hours', 'Dwell hours', 'Customs', 'Clients']] };
  for (const l of LANES) l.legs.forEach((g, i) => lanes.rows!.push([l.id, l.label, String(i + 1), g.mode, g.from, g.to, g.mode === 'warehouse' ? '' : String(g.transitH), g.dwellH ? String(g.dwellH) : '', g.customs ? 'yes' : '', (l.clients ?? []).join(';')]));
  lanes.rows!.push(['MCP-X01', 'Nagpur to Raipur', '1', 'road', 'Nagpur', 'Raipur', '9', '', '', 'HIMF']);
  bad(lanes, lanes.rows!.length, 'places Nagpur and Raipur are not on record');
  lanes.rows!.push(['MCP-X02', 'Chennai to Colombo', '1', 'barge', 'INMAA', 'LKCMB', '30', '', '', '']);
  bad(lanes, lanes.rows!.length, 'unknown mode "barge"');
  files.push(lanes);

  // 2. a road transporter's status sheet, as typed by its branch staff
  const status: SynthFile = { name: 'shrw-status-export.csv', kind: 'status', badRows: [] };
  const rows: string[][] = [['LR No', 'Vehicle No', 'Status', 'Date', 'Time', 'Location', 'POD']];
  const shrw = ships.filter((s) => s.plan.legs.some((l) => l.partyId === 'SHRW' && l.mode === 'road')).slice(-60);
  const typo: Record<string, string> = { BHW: 'Bhiwandi W/H', GGN: 'Gurgaon', BLR: 'Bangalore', PNQ: 'Pune', CHN: 'Sriperumbudur', INNSA: 'JNPT', KOLD: 'Dankuni', SNPP: 'Sonipat' };
  for (const s of shrw) {
    const l = s.plan.legs.find((x) => x.partyId === 'SHRW' && x.mode === 'road')!;
    for (const m of l.milestones) {
      if (m.plannedAt > now - 2 * H) continue;
      rows.push([String(l.details.lr), String(l.details.vehicle), m.code === 'PICKED_UP' ? 'Dispatched' : m.code === 'DELIVERED' ? 'Delivered' : 'Reached', fmtDate(m.plannedAt), fmtTime(m.plannedAt), typo[m.locationId] ?? siteName(m.locationId), m.code === 'DELIVERED' ? 'Y' : '']);
    }
  }
  const addBad = (r: string[], why: string) => {
    rows.push(r);
    status.badRows.push({ row: rows.length, why });
    planted.push({ kind: 'import_row', file: status.name, row: rows.length, detail: why });
  };
  const anyLr = String(shrw[0]?.plan.legs.find((x) => x.partyId === 'SHRW')?.details.lr ?? 'SHR0000000');
  addBad(['SHR99999', 'MH04AB1234', 'Delivered', fmtDate(now - D), '10:30', 'Bangalore', 'Y'], 'LR number matches no shipment');
  addBad([anyLr, 'MH04AB1234', 'Halted - driver rest', fmtDate(now - D), '02:00', 'Hubli', ''], 'status the OS does not know ("Halted - driver rest")');
  addBad([anyLr, 'MH04AB1234', 'Reached', '31-13-2026', '11:00', 'Bangalore', ''], 'date that does not exist (month 13)');
  addBad([anyLr, 'MH04AB1234', 'Reached', '', '', 'Bangalore', ''], 'no date');
  // bad addresses: a place nobody can resolve
  addBad([anyLr, 'MH04AB1234', 'Reached', fmtDate(now - 2 * D), '18:00', 'Plot 14, MIDC Phase 2, near Shiv Mandir', ''], 'an address the OS cannot place (the status is accepted, the place should be left for a person)');
  status.text = rows.map((r) => r.map((c) => (/[,"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
  files.push(status);

  // 3. a client's order sheet
  const orders: SynthFile = { name: 'himalaya-orders-week.csv', kind: 'orders', badRows: [] };
  const o: string[][] = [['PO Number', 'Customer', 'Ship from', 'Deliver to', 'Cargo ready', 'Need by', 'Item code', 'Description', 'Qty', 'Gross weight kg', 'CBM']];
  for (let i = 0; i < 24; i++) {
    const dest = ['Dankuni DC (Kolkata)', 'Guwahati DC', 'Bhiwandi DC'][i % 3];
    o.push([`PO-HIMF-7${String(100 + i)}`, i % 5 === 0 ? 'Himalaya Fresh Foods' : 'HIMF', 'Sonipat plant', dest, fmtDate(now + (2 + (i % 5)) * D), fmtDate(now + (7 + (i % 5)) * D), 'HIM-BSC-01', 'Biscuits, cartons', String(400 + i * 10), String(6000 + i * 150), String(28 + (i % 6))]);
  }
  const ob = (r: string[], why: string) => {
    o.push(r);
    orders.badRows.push({ row: o.length, why });
    planted.push({ kind: 'import_row', file: orders.name, row: o.length, detail: why });
  };
  ob(['PO-HIMF-7900', 'Himalaya Fresh Foods', 'Sonipat plant', 'Patna DC', fmtDate(now + 3 * D), fmtDate(now + 9 * D), 'HIM-BSC-01', 'Biscuits, cartons', '400', '6200', '30'], 'destination Patna DC is not a known place');
  ob(['PO-HIMF-7901', 'Himalaya Fresh Foods', 'Sonipat plant', 'Guwahati DC', 'next week', fmtDate(now + 9 * D), 'HIM-BSC-01', 'Biscuits, cartons', '400', '6200', '30'], 'ready date "next week" cannot be read');
  ob(['PO-HIMF-7902', 'Himalaya Fresh Foods', 'Sonipat plant', 'Guwahati DC', fmtDate(now + 3 * D), fmtDate(now + 9 * D), 'HIM-BSC-01', 'Biscuits, cartons', '400', '6,2OO', '30'], 'weight "6,2OO" typed with letter O');
  ob(['PO-HIMF-7903', 'Himalaya Fresh Foods', 'Sonipat plant', 'Chennai port', fmtDate(now + 3 * D), fmtDate(now + 9 * D), 'HIM-BSC-01', 'Biscuits, cartons', '400', '6200', '30'], 'no lane from Sonipat to Chennai port');
  ob(['PO-HIMF-7904', 'Himalayan Foods Co', 'Sonipat plant', 'Guwahati DC', fmtDate(now + 3 * D), fmtDate(now + 9 * D), 'HIM-BSC-01', 'Biscuits, cartons', '400', '6200', '30'], 'client name that is not on record');
  orders.rows = o;
  files.push(orders);

  // 4. a rate sheet from a carrier, with a revision and some mistakes
  const rates: SynthFile = { name: 'ganga-transport-rates-fy27.csv', kind: 'rates', badRows: [] };
  const rr: string[][] = [['Carrier', 'From', 'To', 'Mode', 'Truck', 'Rate', 'Currency', 'Per', 'Valid from', 'Valid to']];
  rr.push(['Ganga Transport Co', 'Sonipat plant', 'Dankuni DC (Kolkata)', 'road', '32 ft MXL (15 t)', '74500', 'INR', 'trip', fmtDate(now), fmtDate(now + 180 * D)]);
  rr.push(['Ganga Transport Co', 'Sonipat plant', 'Guwahati DC', 'road', '32 ft MXL (15 t)', '96800', 'INR', 'trip', fmtDate(now), fmtDate(now + 180 * D)]);
  rr.push(['GNGT', 'Kolkata port (Syama Prasad Mookerjee)', 'Dankuni DC (Kolkata)', 'road', '', '8,500', 'INR', 'trip', fmtDate(now), fmtDate(now + 180 * D)]);
  const rb = (r: string[], why: string) => {
    rr.push(r);
    rates.badRows.push({ row: rr.length, why });
    planted.push({ kind: 'import_row', file: rates.name, row: rr.length, detail: why });
  };
  rb(['Ganga Transport Co', 'Sonipat plant', 'Siliguri', 'road', '32 ft MXL (15 t)', '81000', 'INR', 'trip', fmtDate(now), fmtDate(now + 180 * D)], 'Siliguri is not a known place');
  rb(['Ganga Transport Co', 'Sonipat plant', 'Dankuni DC (Kolkata)', 'road', '32 ft MXL (15 t)', 'on request', 'INR', 'trip', fmtDate(now), fmtDate(now + 180 * D)], 'rate "on request" is not a number');
  rb(['Gangaa Transports', 'Sonipat plant', 'Guwahati DC', 'road', '32 ft MXL (15 t)', '96000', 'INR', 'trip', fmtDate(now), fmtDate(now + 180 * D)], 'carrier name that is not on record');
  rb(['Ganga Transport Co', 'Sonipat plant', 'Dankuni DC (Kolkata)', 'road', '32 ft MXL (15 t)', '74500', 'INR', 'trip', fmtDate(now + 180 * D), fmtDate(now)], 'valid to before valid from');
  rates.rows = rr;
  files.push(rates);

  return files;
}
