// Free invoice audit for a prospect (#486): the way into a sale. A prospect hands over about six months of carrier
// invoices and their rate cards (and, if they have one, a shipment export), and gets back a recovery report: what was
// billed above the contract, billed twice, billed with no contract basis, or taxed wrongly, line by line with the
// evidence, what could not be checked and why, and the assumptions.
//
// The prospect has no shipments in 4PL OS, and their data must never touch a team's workspace before a contract. So
// nothing here writes an event or reads the store: the prospect's files are turned into rate cards, invoices and
// shipments held only in memory, and the freight audit's own match (`projectAudit` and `matchInvoices`, audit.ts) is
// run over them, unchanged. The checks that need shipments the prospect does not have (delivery, proof of delivery,
// port dates) are listed as not checked unless a shipment export supplies them.
//
// Pure: the screen (ui/ProspectAudit.tsx) reads the files with the spreadsheet importer and shows the report.
import type { KernelEvent, LegState, MilestoneCode, Mode, ShipmentState } from './types';
import { exactMoney, rateMoney } from './intl';
import { CHARGE_LABEL, chargeFromText, conv, GST_RATES, gstRatesOn, gstWay, matchInvoices, money, projectAudit, toleranceFor, totalGap, type ChargeCode, type Invoice, type InvoiceLine, type LineMatch, type RateCard, type RateCharge } from './audit';
import { fxRate, type Ccy, type LoadState } from './orders';
import type { ExtraCharge } from './surcharges';
import { resolveLocation } from './intake';
import { guessMapping, missingFields, sheetDate, sheetNum, toRecords, type Col, type Field, type RowError, type SheetMapping, type SheetSpec } from './sheets';
import { rateText, wilson } from './metrics';
import { canon, doubtsIn, type DoubtRow } from './prospectdoubt';
import { CELL_KEY, joinHeadings, nameTaxColumns, notNumbers, onlyPart, moneyColumns, type Table, GAP_KEYS, ROW_KEYS, looksLikeCharge, NOT_SPLIT, perIn, splitRoute, accountsList, unfoldInvoices, unfoldRates, type ReadAs } from './prospectwide';
import { notBills, notBillsText, type NotBills } from './prospectkinds';
import { hash } from './ids';
import * as clock from './clock';

const D = 24 * 3600_000;

// ---------------------------------------------------------------------------------------------------------------
// the three files and their columns (matched by name, as the spreadsheet importer does)

export type ProspectFile = 'invoices' | 'rates' | 'shipments';
export const PROSPECT_FIELDS: Record<ProspectFile, { label: string; help: string; fields: Field[] }> = {
  invoices: {
    label: 'Carrier invoices',
    help: 'One row a bill with a column for each charge, or one row a charge: both are read. The file needs the carrier, bill number, date and an amount. With the route and the charges, prices are checked too; without them, bills received twice, sums and tax are. Rows with the same carrier, bill number and date make one bill. PDFs are read into the same rows, which you confirm.',
    fields: [
      { key: 'invoice', label: 'Invoice number', required: true, aliases: ['invoice', 'invoice no', 'invoice number', 'invoice id', 'inv no', 'bill no', 'bill number', 'bill', 'document no', 'document number', 'voucher no', 'voucher number', 'supplier invoice no', 'supplier invoice number', 'supplier bill no'] },
      { key: 'carrier', label: 'Carrier', required: true, aliases: ['carrier', 'vendor', 'supplier', 'transporter', 'provider', 'party', 'transporter name', 'shipping line', 'line', 'airline', 'airline agent', 'haulier', 'forwarder', 'supplier name', 'party name', 'vendor name', 'carrier name', 'name 1', 'party a/c name'] },
      { key: 'date', label: 'Invoice date', required: true, aliases: ['invoice date', 'date', 'bill date', 'document date', 'inv date'] },
      { key: 'ref', label: 'Shipment reference', aliases: ['reference', 'ref', 'container', 'container no', 'lr', 'lr no', 'lr number', 'lr number(s)', 'lr numbers', 'gr no', 'consignment no', 'awb', 'awb no', 'mawb', 'mawb no', 'hawb', 'bl', 'bl no', 'b/l', 'b/l no', 'container number', 'bol', 'shipment', 'shipment no', 'consignment', 'docket', 'docket no', 'booking'] },
      { key: 'origin', label: 'Origin', aliases: ['origin', 'from', 'pol', 'origin city', 'loading', 'pickup'], hint: 'without a route, prices are not checked' },
      { key: 'destination', label: 'Destination', aliases: ['destination', 'to', 'pod', 'destination city', 'delivery', 'unloading'] },
      { key: 'charge', label: 'Charge', hint: 'freight, loading and so on; without it only the bill as a whole is checked', aliases: ['charge', 'charge description', 'description', 'charge type', 'charge head', 'particulars', 'item', 'narration', 'charge name', 'item description', 'item & description'] },
      { key: 'amount', label: 'Amount', required: true, aliases: ['amount', 'line amount', 'charge amount', 'net amount', 'value', 'taxable value', 'taxable amount', 'taxable amt', 'taxable', 'line total', 'freight amount', 'amt', 'basic', 'basic amount', 'basic value', 'base amount', 'assessable value'] },
      { key: 'currency', label: 'Currency', aliases: ['currency', 'ccy', 'cur', 'currency code', 'local currency'], hint: 'INR, USD or EUR; INR when left out' },
      { key: 'mode', label: 'Mode', aliases: ['mode', 'transport mode'], hint: 'ocean, air or road; taken from the rate card or the equipment when left out' },
      { key: 'equipment', label: 'Equipment', aliases: ['equipment', 'container type', 'container size', 'equipment type', 'vehicle', 'truck', 'truck type', 'vehicle type', 'truck size', 'vehicle size'], hint: '20GP, 40HC or a truck type' },
      { key: 'qty', label: 'Quantity', aliases: ['quantity', 'qty', 'containers', 'no of containers', 'units', 'trucks', 'no of trucks', 'trips', 'no of trips', 'number of trips', 'no of vehicles', 'nos', 'pallet days'], hint: 'containers, trucks or pallet-days the line charges for; 1 when left out' },
      { key: 'weight', label: 'Weight kg', aliases: ['weight kg', 'weight', 'chargeable weight', 'gross weight', 'kg', 'chargeable weight kg', 'weight mt', 'weight in mt', 'weight tonne', 'weight tonnes', 'weight in tonnes', 'mt', 'tonnes', 'chargeable wt', 'charged weight', 'charged wt'], hint: 'needed for charges by the kg; a weight in metric tonnes is read as kg' },
      { key: 'unitRate', label: 'Unit rate', aliases: ['unit rate', 'rate', 'unit price', 'rate per unit', 'price', 'rate per kg', 'rate kg', 'rate per mt', 'rate mt', 'rate pmt', 'rate per tonne', 'rate per ton'], hint: 'checked against the quantity and the amount' },
      { key: 'total', label: 'Invoice total', aliases: ['invoice total', 'invoice amount', 'bill total', 'bill amount', 'bill value', 'gross total', 'total', 'grand total', 'invoice value', 'total amount'], hint: 'checked against the sum of the invoice’s lines' },
      { key: 'serviceDate', label: 'Service date', aliases: ['service date', 'shipment date', 'pickup date', 'departure', 'sailing date', 'dispatch date', 'lr date'], hint: 'the date the rate applies to; the invoice date when left out' },
    ],
  },
  rates: {
    label: 'Rate cards and contracts',
    help: 'One row per carrier, lane and rate. Leave Charge blank (or write freight) for the base rate; a row with a charge such as fuel, THC, documentation, loading or demurrage is a surcharge the contract allows. A charge the contract allows without stating its amount is written with Per as clause, and is listed as not checked, as is one priced by equipment or in steps. PDFs are read into the same rows, which you confirm. Rows for a later period of the same lane make a new version.',
    fields: [
      { key: 'carrier', label: 'Carrier', required: true, aliases: ['carrier', 'vendor', 'supplier', 'transporter', 'provider', 'party', 'transporter name', 'shipping line', 'line', 'airline', 'airline agent', 'haulier', 'forwarder', 'supplier name', 'party name', 'vendor name', 'carrier name'] },
      { key: 'origin', label: 'Origin', required: true, aliases: ['origin', 'from', 'pol', 'lane from', 'from place', 'origin city', 'origin port', 'origin location', 'loading point', 'pickup'] },
      { key: 'destination', label: 'Destination', required: true, aliases: ['destination', 'to', 'pod', 'lane to', 'to place', 'destination city', 'destination port', 'destination location', 'delivery', 'unloading point'] },
      { key: 'rate', label: 'Rate', required: true, aliases: ['rate', 'base rate', 'price', 'amount', 'amt', 'freight', 'freight amount', 'freight rate', 'rate per trip', 'trip rate', 'all in rate', 'agreed rate', 'contract rate', 'tariff'] },
      { key: 'charge', label: 'Charge', aliases: ['charge', 'charge name', 'charge description', 'charge type', 'charge head', 'surcharge', 'component', 'description', 'particulars', 'item', 'narration'], hint: 'blank or freight for the base rate' },
      { key: 'per', label: 'Per', aliases: ['per', 'basis', 'charged per', 'unit', 'uom', 'tariff per', 'rate basis', 'charge basis'], hint: 'container, kg, trip, shipment, day, hour, stop, tonne or pallet-day; clause for a charge allowed without a stated amount or a fuel surcharge by the diesel price, or a fuel rate written as a percentage of base freight' },
      { key: 'equipment', label: 'Equipment', aliases: ['equipment', 'container', 'container type', 'container size', 'equipment type', 'vehicle', 'truck', 'truck type', 'vehicle type', 'truck size', 'vehicle size'], hint: 'any when left out' },
      { key: 'currency', label: 'Currency', aliases: ['currency', 'ccy', 'cur', 'currency code'], hint: 'INR, USD or EUR; INR when left out' },
      { key: 'mode', label: 'Mode', aliases: ['mode', 'transport mode'] },
      { key: 'validFrom', label: 'Valid from', aliases: ['valid from', 'effective', 'effective from', 'start', 'from date', 'wef', 'with effect from', 'effective date'] },
      { key: 'validTo', label: 'Valid to', aliases: ['valid to', 'valid until', 'valid till', 'expiry', 'expiry date', 'expires', 'end', 'to date'] },
      { key: 'free', label: 'Free time', aliases: ['free time', 'free days', 'free', 'free hours'], hint: 'days, or hours for a charge per hour' },
      { key: 'min', label: 'Minimum charge', aliases: ['minimum', 'min', 'minimum charge', 'min charge', 'min chg', 'minimum amount', 'minimum freight', 'min freight'], hint: 'the least the carrier bills for this charge on a shipment, in the row’s currency; unknown when there is one and its amount is not known' },
      { key: 'reverseCharge', label: 'Reverse charge', aliases: ['reverse charge', 'rcm', 'gta reverse charge'], hint: 'yes for a carrier that bills no GST' },
    ],
  },
  shipments: {
    label: 'Shipment export (optional)',
    help: 'One row per shipment and carrier, from the prospect’s own system. With it, the audit also checks billing before delivery, missing proof of delivery and demurrage against the port dates.',
    fields: [
      { key: 'ref', label: 'Shipment reference', required: true, aliases: ['reference', 'ref', 'container', 'container no', 'lr', 'lr no', 'awb', 'bl', 'shipment', 'shipment no', 'consignment', 'docket'] },
      { key: 'carrier', label: 'Carrier', required: true, aliases: ['carrier', 'vendor', 'transporter', 'provider'] },
      { key: 'origin', label: 'Origin', aliases: ['origin', 'from', 'pol'] },
      { key: 'destination', label: 'Destination', aliases: ['destination', 'to', 'pod'] },
      { key: 'mode', label: 'Mode', aliases: ['mode', 'transport mode'] },
      { key: 'equipment', label: 'Equipment', aliases: ['equipment', 'container type', 'truck type', 'vehicle'] },
      { key: 'count', label: 'Containers or trucks', aliases: ['containers', 'trucks', 'count', 'units', 'quantity', 'qty'] },
      { key: 'weight', label: 'Weight kg', aliases: ['weight kg', 'weight', 'chargeable weight', 'gross weight', 'kg', 'weight mt', 'weight in mt', 'weight tonne', 'weight tonnes', 'weight in tonnes', 'mt', 'tonnes'] },
      { key: 'pickup', label: 'Picked up or sailed', aliases: ['pickup', 'picked up', 'departed', 'departure', 'sailed', 'loaded', 'dispatched'] },
      { key: 'discharged', label: 'Discharged or arrived', aliases: ['discharged', 'discharge', 'arrived', 'arrival', 'arrived port'] },
      { key: 'gateOut', label: 'Gate out', aliases: ['gate out', 'out gate', 'collected', 'released', 'release'] },
      { key: 'delivered', label: 'Delivered', aliases: ['delivered', 'delivery date', 'delivered on', 'pod date'] },
      { key: 'pod', label: 'Proof of delivery', aliases: ['pod', 'proof of delivery', 'pod received'], hint: 'yes or no' },
    ],
  },
};

// ---------------------------------------------------------------------------------------------------------------
// what the files hold, read

// A report may have merged group headings above its column headings. Allow one missing
// required name only when the other headings identify a unique row; a person still maps it.
/** A file as it stands, under its own headings, and as the check reads it: a row a charge, under names of ours. */
interface ProspectTable {
  headers: string[];
  records: { row: number; r: Record<string, string> }[];
  ambiguous: boolean;
  inner?: Table;
  abroad?: Table['foreign'];
}
/** Each file's reading, kept with its rows: the page and the readers ask for it a dozen times over. Neither the rows nor a reading is ever changed in place. */
const readings = new WeakMap<string[][], Map<string, ProspectTable>>();
export function prospectTable(given: string[][], file: ProspectFile, currencyColumn?: string): ProspectTable {
  const known = readings.get(given) ?? new Map<string, ProspectTable>();
  readings.set(given, known);
  const key = `${file}|${currencyColumn ?? ''}`;
  const table = known.get(key) ?? readTable(given, file, currencyColumn);
  known.set(key, table);
  return table;
}
function readTable(given: string[][], file: ProspectFile, currencyColumn?: string): ProspectTable {
  const fields = PROSPECT_FIELDS[file].fields;
  const rows = file === 'invoices' ? nameTaxColumns(joinHeadings(given, fields)) : joinHeadings(given, fields);
  const required = fields.filter(f => f.required).length;
  const scored = rows.slice(0, 10).map((r, i) => ({ i, missing: missingFields(guessMapping(r, fields), fields).length }));
  const complete = scored.filter(c => c.missing === 0);
  const candidates = complete.length ? complete : required >= 3 ? scored.filter(c => c.missing === 1) : [];
  // a register has its charges as headings and may name the lane in one column, so the usual names are not all there
  const register = candidates.length ? undefined : rows.slice(0, 10).findIndex((r) => r.filter((c) => c.trim() && !/\d{3}/.test(c)).length >= 4 && missingFields(guessMapping(r, fields), fields).length < required - 1);
  const plain = toRecords(rows, candidates.length === 1 ? candidates[0].i : register != null && register >= 0 ? register : undefined);
  let table: Table = plain;
  let foreign: Table['foreign'];
  if (candidates.length <= 1 && file !== 'shipments') {
    const f = (key: string) => fields.find((x) => x.key === key)!;
    // rows read from a PDF and confirmed by a person already stand under the check's own headings
    if (file === 'invoices' && table.headers.join() !== fields.map((x) => x.label).join()) table = accountsList(table, fields, currencyColumn);
    foreign = table.foreign;
    table = splitRoute(table, f('origin'), f('destination'));
    table = file === 'invoices' ? unfoldInvoices(table, fields) : unfoldRates(table, fields);
  }
  if (table === plain || candidates.length > 1) return { ...plain, ambiguous: candidates.length > 1 };
  // a person may still choose any column of the file's own
  const raw = new Map(plain.records.map((x) => [x.row, x.r]));
  return { ...plain, ambiguous: false, ...(foreign ? { abroad: foreign } : {}), inner: { ...table, records: table.records.map((x) => ({ ...x, r: { ...raw.get(x.row), ...x.r } })) } };
}
/** The columns the check found by itself, each under the file's own heading: what the page shows beside each field before anyone changes it. */
export function prospectColumns(rows: string[][], file: ProspectFile): { headers: string[]; map: SheetMapping } {
  const t = prospectTable(rows, file);
  const fields = PROSPECT_FIELDS[file].fields;
  const auto = guessMapping((t.inner ?? t).headers, fields);
  const mine = (h: string) => { const o = t.inner?.from?.[h] ?? h; return t.headers.includes(o) ? o : ''; };
  return { headers: t.headers.filter(Boolean), map: Object.fromEntries(Object.entries(auto).map(([k, h]) => [k, h && mine(h)])) };
}
/** The rows and columns to read by: what the check found, with whatever a person chose instead. */
function chosen(rows: string[][], file: ProspectFile, m: SheetMapping): { headers: string[]; records: ProspectTable['records']; map: SheetMapping; ambiguous: boolean; readAs?: ReadAs; changed: Set<string>; foreign?: boolean } {
  let t = prospectTable(rows, file);
  const fields = PROSPECT_FIELDS[file].fields;
  const plain = guessMapping(t.headers, fields);
  const shown = prospectColumns(rows, file).map;
  const changed = new Set(fields.map((f) => f.key).filter((k) => (m[k] ?? '') !== plain[k] && (m[k] ?? '') !== shown[k]));
  // a currency column picked by a person is looked at with the amounts beside it, as one found by its name is
  if (changed.has('currency') && m.currency) {
    t = prospectTable(rows, file, m.currency);
    changed.delete('currency');
  }
  if (!t.inner) return { ...t, map: m, changed };
  // another charge or amount column is another way to read the whole file: then it is read as it stands
  if (changed.has('charge') || changed.has('amount') || changed.has('rate')) {
    const f = (key: string) => fields.find((x) => x.key === key)!;
    const split = splitRoute({ headers: t.headers, records: t.records }, f('origin'), f('destination'));
    const lane = guessMapping(split.headers, fields);
    // the column in another currency is in that currency, and the total in rupees is not its total
    const abroad = t.abroad && m.amount === t.abroad.amount ? { ...(changed.has('currency') ? {} : { currency: t.abroad.currency }), ...(changed.has('total') ? {} : { total: '' }) } : {};
    return { ...t, records: split.records, map: { ...m, ...Object.fromEntries(fields.map((x) => [x.key, changed.has(x.key) ? (m[x.key] ?? '') : split.from && (x.key === 'origin' || x.key === 'destination') ? lane[x.key] : shown[x.key]])), ...abroad }, changed, foreign: !!t.abroad && m.amount === t.abroad.amount };
  }
  const auto = guessMapping(t.inner.headers, fields);
  return { headers: t.headers, records: t.inner.records, readAs: t.inner.readAs, ambiguous: false, changed, map: { ...m, ...Object.fromEntries(fields.map((f) => [f.key, changed.has(f.key) ? (m[f.key] ?? '') : auto[f.key]])) } };
}
/** The fields a file still needs a column for, by their labels. */
export const prospectMissing = (rows: string[][], file: ProspectFile, m: SheetMapping) => missingFields(chosen(rows, file, m).map, PROSPECT_FIELDS[file].fields);


export interface ProspectLine {
  row: number;
  invoice: string;
  carrier: string;
  date: number;
  ref: string;
  origin: string;
  destination: string;
  charge: string;
  code: ChargeCode;
  amount: number;
  ccy: Ccy;
  mode?: Mode;
  equipment?: string;
  qty?: number;
  weightKg?: number;
  unitRate?: number;
  total?: number;
  serviceDate?: number;
  /** how far the bill's stated total is from the columns read, and the column that is exactly that much, where one is */
  gap?: { amount: number; column?: string };
  /** the tax rate the row names, in a column or in the heading over the tax */
  taxSaid?: number;
  /** the rate stands in the column's heading, and not on the row */
  taxSaidAbove?: true;
  /** a credit note that the file has as a plus: it says so, and is a credit here; or its text or its number only points to one, and it stays a plus */
  plusCredit?: 'said' | 'mentioned' | 'number';
  /** the amount in another currency and its rate, where they don't give the rupees on the same row */
  fx?: { foreign: number; ccy: string; rate: number; rupees: number };
  /** marked as under reverse charge, where the tax is for the customer to pay */
  reverseCharge?: true;
  /** the heading of the company's own entry number, where the file has no number of the carrier's */
  entryNumber?: string;
  /** passed on without tax: the file's tax is a usual rate of its other charges */
  atCost?: true;
  /** a column chosen that can't be what it was chosen for: the whole reading is in doubt, and nothing is claimed from it */
  misread?: { field: string; cause: string; fix: string };
  /** what in the file argues against taking this for a bill sent twice, in words */
  doubt?: string[];
  /** rows of the file that may take this bill back, by their amount or its number, whatever columns were chosen */
  beside?: DoubtRow[];
}
export interface ProspectRate {
  row: number;
  carrier: string;
  origin: string;
  destination: string;
  /** BASE for the base rate */
  code: ChargeCode;
  /** the charge as the file names it, where it has a name */
  name?: string;
  per: string;
  /** missing only for a fuel clause or a fuel percentage */
  rate?: number;
  /** fuel surcharge as a percentage of base freight, where the card writes it that way */
  pct?: number;
  equipment: string;
  ccy: Ccy;
  mode?: Mode;
  validFrom?: number;
  validTo?: number;
  free?: number;
  reverseCharge?: boolean;
  /** the agreement says it lists every charge, so one it leaves out has no basis */
  complete?: boolean;
  /** the unit in the file's own word, where it gives one: "seal", "B/L", "MT" */
  given?: string;
  /** the price it was read from, where one price is for two sizes ("40' GP/HC") */
  cell?: string;
  /** the unit as the file gives it, where the audit cannot price by it: "per tonne per km" */
  unit?: string;
  /** the least the carrier bills for this charge on a shipment */
  min?: { amount: number; ccy: Ccy } | 'unknown';
}
export interface ProspectLeg {
  row: number;
  ref: string;
  carrier: string;
  origin?: string;
  destination?: string;
  mode?: Mode;
  equipment?: string;
  count?: number;
  weightKg?: number;
  pickup?: number;
  discharged?: number;
  gateOut?: number;
  delivered?: number;
  pod?: boolean;
}
export interface Refused {
  column: string;
  /** the field it was chosen for, by its key */
  field: string;
  why: string;
}
export interface ProspectRead<T> {
  items: T[];
  errors: RowError[];
  rows: number;
  /** what an invoice file was read as, where its layout was turned into one row a charge */
  readAs?: ReadAs;
  /** the column that cannot be what it was chosen for, and why: nothing is read until it is changed */
  refused?: Refused;
  /** the file is something else than a list of bills: what it looks like, and which one to bring */
  notBills?: NotBills;
  /** the rate file lists only freight for some carrier: ask whether it lists every charge that was agreed */
  askListsAll?: boolean;
}

const get = (rec: Record<string, string>, m: SheetMapping, key: string) => (m[key] ? (rec[m[key]] ?? '').trim() : '');
const CCY_WORDS: [RegExp, Ccy][] = [
  [/^(inr|rs\.?|₹|rupees?)$/i, 'INR'],
  [/^(usd|us\$|\$|dollars?)$/i, 'USD'],
  [/^(eur|€|euros?)$/i, 'EUR'],
];
function ccyOf(raw: string): Ccy | undefined {
  const t = raw.trim();
  if (!t) return 'INR';
  return CCY_WORDS.find(([re]) => re.test(t))?.[1];
}
// An amount often carries its own currency ("$1,700", "1700 USD") and the file has no currency column:
// that sign or code is the currency, not decoration to strip and then default to rupees (#1311).
const CCY_IN_AMOUNT: [RegExp, Ccy][] = [
  [/₹|\brs\.?(?=[\s\d(+-])|inr(?![a-z])/i, 'INR'],
  [/\$|usd(?![a-z])/i, 'USD'],
  [/€|eur(?![a-z])/i, 'EUR'],
];
function resolveCcy(amountRaw: string, currencyRaw: string): { ccy?: Ccy; error?: string } {
  const explicit = currencyRaw.trim() ? ccyOf(currencyRaw) : undefined;
  if (currencyRaw.trim() && !explicit) return {};
  const inAmount = [...new Set(CCY_IN_AMOUNT.filter(([re]) => re.test(amountRaw)).map(([, c]) => c))];
  if (inAmount.length > 1) return { error: `amount "${amountRaw}" names more than one currency` };
  if (explicit && inAmount[0] && explicit !== inAmount[0]) return { error: `amount "${amountRaw}" is in ${inAmount[0]} but the currency column says ${explicit}` };
  return { ccy: explicit ?? inAmount[0] ?? 'INR' };
}
export function modeOf(raw: string): Mode | undefined {
  const t = raw.trim().toLowerCase();
  if (!t) return undefined;
  if (/ocean|sea|fcl|lcl|ship/.test(t)) return 'ocean';
  if (/air/.test(t)) return 'air';
  if (/road|truck|ftl|ptl|surface|land|lorry/.test(t)) return 'road';
  if (/warehouse|storage|ware/.test(t)) return 'warehouse';
  return undefined;
}
const yes = (raw: string) => /^(y|yes|true|1|rcm)$/i.test(raw.trim());
// Commas are accepted only as complete thousands groups; a comma decimal cannot be read safely.
function badSeparators(raw: string) {
  const value = raw.replace(/[^0-9.,]/g, '');
  if (!value.includes(',')) return false;
  const [integer, ...decimals] = value.split('.');
  if (decimals.length > 1 || decimals.some(d => !/^\d+$/.test(d))) return true;
  return !/^(?:\d{1,3}(?:,\d{3})+|\d{1,3}(?:,\d{2})*,\d{3})$/.test(integer);
}
const prospectNum = (raw: string) => badSeparators(raw) ? NaN : sheetNum(raw);
// A currency code at either end of an amount ("USD 1,700") is read by resolveCcy; strip it for the number.
// A weight often carries its unit ("1,200 kg", "10 MT"); PTL files also put the unit in the
// heading ("Weight (MT)") over plain numbers. Metric tonnes read as kg; any other unit is refused.
const weightNum = (raw: string, header = '') => {
  const t = raw.trim();
  const tonnes = /\s*(?:mt|metric tonnes?|tonnes?|tons?)\.?$/i;
  if (tonnes.test(t)) return prospectNum(t.replace(tonnes, '')) * 1000;
  const v = prospectNum(t.replace(/\s*(?:kg|kgs|kilograms?)\.?$/i, ''));
  return /\bmt\b|tonnes?/i.test(header) && !/(?:kg|kgs|kilograms?)\.?$/i.test(t) ? v * 1000 : v;
};
// An accounting export marks a credit with a trailing Cr and a debit with Dr ("12,000 Cr" is -12000).
const amountNum = (raw: string) => {
  const t = raw.trim();
  // some ledgers put the minus behind: "47,200.00-"
  if (/\d\s*-$/.test(t)) return -Math.abs(prospectNum(t.replace(/\s*-$/, '')));
  const credit = /\bcr\.?$/i.test(t);
  const v = prospectNum(t.replace(/\s*\b(?:cr|dr)\.?$/i, '').replace(/(?:inr|usd|eur|rs\.?)(?![a-z])/gi, ''));
  return credit && Number.isFinite(v) ? -Math.abs(v) : v;
};
const numberIssue = (raw: string, ordinary: string) => badSeparators(raw)
  ? `"${raw}" has ambiguous number separators; use a decimal point and complete thousands groups (for example 1,200.50).`
  : ordinary;

// Do not let the general intake parser silently accept a valid prefix followed by unrelated text.
export const dateOf = (raw: string) => {
  const s = raw.trim();
  const numeric = /^\d+(?:\.\d+)?$/;
  const iso = /^\d{4}-\d{2}-\d{2}(?:[ T](?:\d{1,2}:\d{2}|\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:[zZ]|[+-]\d{2}:?\d{2})))?$/;
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (parts) {
    const [year, month, day] = parts.slice(1).map(Number);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return undefined;
  }
  const dayFirst = /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}(?:[ T,]+\d{1,2}[:.]\d{2})?$/;
  const monthName = /^\d{1,2}[ \-/][A-Za-z]{3,}\.?[ \-/,]+(?:\d{2}|\d{4})(?:[ T,]+\d{1,2}[:.]\d{2})?$/;
  return s && (numeric.test(s) || iso.test(s) || dayFirst.test(s) || monthName.test(s)) ? sheetDate(s) : undefined;
};

/** Container and truck types in one spelling, so 40' HC on a rate card and 40HC on an invoice are the same box. */
export function normEquipment(raw?: string): string {
  const t = (raw ?? '').trim();
  if (!t) return '';
  const u = t.toUpperCase().replace(/[’'"`]/g, '').replace(/\s+/g, ' ').trim();
  if (/^LCL\b/.test(u)) return 'LCL';
  const box = /^(20|40|45)\s*(?:FT|FEET|FOOT)?\s*(HC|HQ|HIGH ?CUBE|GP|DV|DC|STD|STANDARD|DRY|GENERAL|RF|RH|REEFER)?(?:\s*(?:CONTAINER|BOX))?$/.exec(u);
  if (box) {
    const kind = box[2] ?? 'GP';
    return `${box[1]}${/HC|HQ|HIGH/.test(kind) ? 'HC' : /RF|RH|REEFER/.test(kind) ? 'RF' : 'GP'}`;
  }
  return u.toLowerCase().replace(/[^a-z0-9]/g, '');
}
const SUFFIX = /\b(private limited|pvt\.? ltd\.?|pvt|ltd\.?|limited|llp|inc\.?|co\.?|corp\.?|gmbh|b\.?v\.?)\b/g;
/** A carrier's key, the same however its name is written across the files ("ABC Logistics Pvt Ltd" and "ABC Logistics"). */
export const carrierKey = (name: string) => `p:${name.toLowerCase().replace(SUFFIX, ' ').replace(/[^a-z0-9]/g, '')}`;
/** A place's key: the OS's own place when it knows the name or code, otherwise the name as written. */
export const placeKey = (name: string) => resolveLocation(name) ?? `x:${name.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
/** A shipment reference as the audit compares it: no spaces or dashes, any case. */
export const refKey = (ref: string) => ref.toUpperCase().replace(/[\s-]/g, '');

/** Refuse headings that would overwrite a different column when keyed by name. */
function duplicateHeaderError(rows: string[][], headers: string[]): RowError | undefined {
  const seen = new Set<string>();
  const duplicate = headers.find(h => {
    if (!h) return false;
    if (seen.has(h)) return true;
    seen.add(h);
    return false;
  });
  if (!duplicate) return undefined;
  const index = rows.findIndex(r => r.length === headers.length && r.every((h, i) => String(h ?? '').trim() === headers[i]));
  return { row: index < 0 ? 1 : index + 1, msg: `Repeated column heading "${duplicate}"; rename the columns so each has a distinct name.` };
}
/** A vehicle's registration number, which says nothing about its size. */
const PLATE = /^[A-Z]{2}[\s-]?\d{1,2}[\s-]?[A-Z]{0,3}[\s-]?\d{4}$/i;
/** Why the chosen columns cannot be right, in words: a column of trucks chosen as the charge must never become a claim (#1628). */
function wrongColumn(records: { row: number; r: Record<string, string> }[], m: SheetMapping, fields: Field[], foreign = false): Refused | undefined {
  const label = (key: string) => fields.find((f) => f.key === key)!.label;
  const used = new Map<string, string>();
  for (const f of fields) {
    if (!m[f.key]) continue;
    const other = used.get(m[f.key]);
    if (other) return { column: m[f.key], field: f.key, why: `“${m[f.key]}” is chosen for both ${label(other)} and ${f.label}. Choose a different column for one of them.` };
    used.set(m[f.key], f.key);
  }
  const cell = (r: Record<string, string>, key: string) => (r[m[key]] ?? '').trim();
  const charges = records.map(({ r }) => cell(r, 'charge')).filter(Boolean);
  if (charges.length && charges.filter((c) => c === NOT_SPLIT || looksLikeCharge(c)).length * 2 < charges.length) {
    const some = [...new Set(charges.filter((c) => !looksLikeCharge(c)))].slice(0, 2).map((c) => `“${c}”`);
    return { column: m.charge, field: 'charge', why: `“${m.charge}” holds ${some.join(' and ')}, which ${some.length > 1 ? 'are not charges' : 'is not a charge'}. Choose the column that names each charge, such as freight or loading.` };
  }
  // one figure on every line of a bill that has several different charges is the bill's total
  const bills = new Map<string, { charges: Set<string>; amounts: Set<string> }>();
  for (const { r } of records) {
    const key = `${cell(r, 'carrier')}|${cell(r, 'invoice')}`;
    const b = bills.get(key) ?? { charges: new Set(), amounts: new Set() };
    b.charges.add(cell(r, 'charge').toLowerCase());
    b.amounts.add(cell(r, 'amount'));
    bills.set(key, b);
  }
  const several = [...bills.values()].filter((b) => b.charges.size > 1);
  const same = several.filter((b) => b.amounts.size === 1).length;
  if (several.length && same * 2 > several.length && (/total|invoice|bill|gross/i.test(m.amount) || same >= 3)) return { column: m.amount, field: 'amount', why: `“${m.amount}” is the same on every charge of a bill, so it is ${foreign ? 'the bill’s amount in another currency' : 'the bill’s total'} and not each charge’s amount. Choose the column with the amount of each charge.` };
  return undefined;
}

/** A column a person chose that by its heading or its cells is something else: for the bill number, and for the amount. */
function misreadOf(headers: string[], records: { r: Record<string, string> }[], m: SheetMapping, changed: Set<string>): ProspectLine['misread'] {
  const why = changed.has('invoice') && m.invoice ? notNumbers(m.invoice, records.map(({ r }) => ({ value: r[m.invoice] ?? '', carrier: r[m.carrier] ?? '', date: r[m.date] ?? '' }))) : undefined;
  if (why) return { field: 'invoice', cause: `${why}.`, fix: 'Which column has the number of each bill?' };
  const ref = changed.has('ref') && m.ref ? notNumbers(m.ref, records.map(({ r }) => ({ value: r[m.ref] ?? '', carrier: '', date: '' })), 'shipment references') : undefined;
  if (ref) return { field: 'ref', cause: `${ref}.`, fix: 'Which column has the shipment reference? If the file has none, choose “Not in the file”.' };
  const part = changed.has('amount') && m.amount ? onlyPart(m.amount) : undefined;
  const others = headers.filter((h) => h && h !== m.amount && !onlyPart(h) && records.some(({ r }) => amountNum(r[h] ?? '') > 0));
  return part && moneyColumns([[''], ...records.map(({ r }) => others.map((h) => r[h] ?? ''))], records.map((_, i) => i + 2), others).length ? { field: 'amount', cause: `“${m.amount}” is ${part === 'the tax' ? 'the tax on a bill' : 'one of the charges on a bill'} by its heading, not what the bill comes to.`, fix: 'Which column has the amount of the bill?' } : undefined;
}
const fxOf = (raw: string) => { const [foreign, ccy, rate, rupees] = raw.split('|'); return { foreign: Number(foreign), ccy, rate: Number(rate), rupees: Number(rupees) }; };
/** A row that says the tax is under reverse charge: in a column of its own, or in its text. */
const underReverseCharge = (r: Record<string, string>) => Object.entries(r).some(([h, c]) => (/reverse charge|\brcm\b/i.test(h) ? /^(?:y|yes|true|rcm|reverse charge|applicable)$/i.test(c.trim()) : /\b(?:reverse charge|rcm)\b/i.test(c) && !/\b(?:no|not|nil|without|non)\b/i.test(c)));

/** How a credit note's number starts. */
const CREDIT_START = /^\s*(?:cn|c\/n|crn|cr|cdn|credit)/i;

/** Said of a file with hardly any of the columns every bill has. */
export const NOT_INVOICES = 'This doesn’t look like a list of invoices. It needs a column each for the carrier, the bill number, the date and the amount.';
/** `bills`: the person has said this is a list of bills. What a file looks like is advice, and they have the last word. */
export function readProspectInvoices(rows: string[][], picked: SheetMapping, { bills = false }: { bills?: boolean } = {}): ProspectRead<ProspectLine> {
  const { headers, records, ambiguous, readAs, map: m, changed, foreign = false } = chosen(rows, 'invoices', picked);
  if (ambiguous) return { items: [], errors: [{ row: 1, msg: 'More than one possible header row; leave one header row in the file.' }], rows: records.length };
  const duplicate = duplicateHeaderError(rows, headers);
  if (duplicate) return { items: [], errors: [duplicate], rows: records.length };
  const wrong = changed.size || !missingFields(m, PROSPECT_FIELDS.invoices.fields).length ? wrongColumn(records, m, PROSPECT_FIELDS.invoices.fields, foreign) : undefined;
  if (wrong) return { items: [], errors: [{ row: 1, msg: wrong.why }], rows: records.length, refused: wrong };
  // a bill's date is not before 2000 nor more than about a year ahead: a column full of such dates holds something else
  const noBillDate = (d: number) => d < Date.UTC(2000, 0, 1) || d > clock.now() + 400 * D;
  if (m.date && records.length) {
    const cells = records.map(({ r }) => (r[m.date] ?? '').trim()).filter(Boolean), dates = cells.map(dateOf).filter((d): d is number => d != null);
    const far = dates.filter(noBillDate);
    const j = headers.indexOf(m.date), isMoney = j >= 0 && !/date|\bdt\b|\bday\b/i.test(m.date) && cells.every((c) => Number.isFinite(amountNum(c))) && moneyColumns(cells.map((c) => [c]), cells.map((_, i) => i + 1), [m.date]).length > 0;
    if (dates.length && (isMoney || far.length * 2 > dates.length)) {
      const years = far.map((d) => new Date(d).getUTCFullYear()).sort((a, b) => a - b);
      const why = isMoney ? `“${m.date}” holds amounts, not dates. Choose the column with the date of each bill.` : `“${m.date}” gives dates in ${years[0] === years[years.length - 1] ? years[0] : `${years[0]} to ${years[years.length - 1]}`}, so it is not the date of the bills. Choose the column with the date of each bill.`;
      return { items: [], errors: [{ row: 1, msg: why }], rows: records.length, refused: { column: m.date, field: 'date', why } };
    }
  }
  const misread = misreadOf(headers, records, m, changed);
  const miss = missingFields(m, PROSPECT_FIELDS.invoices.fields);
  const other = bills || (changed.size && !miss.length) ? undefined : notBills(rows, miss.length);
  if (other) return { items: [], errors: [{ row: 1, msg: notBillsText(other) }], rows: records.length, notBills: other };
  if (miss.length > 2 && !bills) return { items: [], errors: [{ row: 1, msg: NOT_INVOICES }], rows: records.length };
  if (miss.length) return { items: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const summaries = new Set<number>();
  const unused = new Set<number>();
  const doubtsOf = (r: Record<string, string>): { doubt?: string[] } => {
    return r[ROW_KEYS.doubt] ? { doubt: [r[ROW_KEYS.doubt]] } : {};
  };
  const items: ProspectLine[] = [];
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k);
    // Do not interpret a subtotal as a charge or guess missing invoice details.
    const summary = Object.values(r).some(v => /^(?:sub[ -]*total|grand total|total)\s*:?$/i.test(v.trim()));
    if (summary && (['invoice', 'carrier', 'date', 'ref', 'charge'].some((k) => (m[k] || k === 'invoice') && !g(k)))) {
      summaries.add(row); // the file's own total: left out, and nothing for a person to do
      continue;
    }
    const err: string[] = [];
    const amount = amountNum(g('amount'));
    if (!Number.isFinite(amount)) err.push(numberIssue(g('amount'), `amount "${g('amount')}" is not a number`));
    const date = dateOf(g('date'));
    if (date == null) err.push(`unreadable date "${g('date')}"`);
    else if (noBillDate(date)) err.push(`the date "${g('date')}" is too far off to be a bill’s`);
    const { ccy, error: ccyError } = resolveCcy(g('amount'), g('currency'));
    if (!ccy) err.push(ccyError ?? `currency "${g('currency')}" is not INR, USD or EUR`);
    for (const k of ['invoice', 'carrier', 'charge'] as const) if (!g(k) && (k !== 'charge' || m.charge)) err.push(`no ${PROSPECT_FIELDS.invoices.fields.find((f) => f.key === k)!.label.toLowerCase()}`);
    const opt = (k: string) => {
      if (!g(k)) return undefined;
      const v = k === 'unitRate' || k === 'total' ? amountNum(g(k)) : k === 'weight' ? weightNum(g(k), m.weight) : prospectNum(g(k));
      if (!Number.isFinite(v)) err.push(numberIssue(g(k), `${k === 'qty' ? 'quantity' : k === 'unitRate' ? 'unit rate' : k === 'total' ? 'invoice total' : 'weight'} "${g(k)}" is not a number`));
      return v;
    };
    const qty = opt('qty');
    const weightKg = opt('weight');
    const unitRate = opt('unitRate');
    const total = opt('total');
    const serviceDate = g('serviceDate') ? dateOf(g('serviceDate')) : undefined;
    if (g('serviceDate') && serviceDate == null) err.push(`unreadable service date "${g('serviceDate')}"`);
    if (err.length || date == null || !ccy) {
      errors.push(...err.map((msg) => ({ row, msg })));
      unused.add(row);
      continue;
    }
    const charge = g('charge') || NOT_SPLIT;
    items.push({ row, invoice: g('invoice'), carrier: g('carrier'), date, ref: g('ref'), origin: g('origin'), destination: g('destination'), charge, code: chargeFromText(charge), amount, ccy, mode: modeOf(g('mode')), equipment: PLATE.test(g('equipment')) ? undefined : g('equipment') || undefined, qty, weightKg, unitRate, total, serviceDate, ...(Number(r[GAP_KEYS.gap]) ? { gap: { amount: Number(r[GAP_KEYS.gap]), ...(r[GAP_KEYS.column] ? { column: r[GAP_KEYS.column] } : {}) } } : {}), ...(parseFloat(r[ROW_KEYS.said]) ? { taxSaid: parseFloat(r[ROW_KEYS.said]), ...(/heading/.test(r[ROW_KEYS.said]) ? { taxSaidAbove: true as const } : {}) } : {}), ...(r[ROW_KEYS.plus] ? { plusCredit: r[ROW_KEYS.plus] as 'said' } : {}), ...(r[ROW_KEYS.fx] ? { fx: fxOf(r[ROW_KEYS.fx]) } : {}), ...(underReverseCharge(r) ? { reverseCharge: true as const } : {}), ...(readAs?.entryNumber && !changed.has('invoice') ? { entryNumber: readAs.billNumber } : {}), ...doubtsOf(r), ...(r[ROW_KEYS.atCost] ? { atCost: true as const } : {}), ...(misread ? { misread } : {}) });
  }
  // from the file's own rows and headings, so that the same rows count against a claim whichever columns were chosen
  const own = prospectTable(rows, 'invoices');
  const doubts = doubtsIn(rows, own.headers, own.records, prospectColumns(rows, 'invoices').map, dateOf, unused, carrierKey);
  const near = new Map<string, DoubtRow[]>();
  for (const l of items) {
    const key = `${l.row}|${l.invoice}`;
    if (!near.has(key)) near.set(key, doubts.near(l.row, l.invoice));
    if (near.get(key)!.length) l.beside = near.get(key);
  }
  const notes = [...(readAs?.notes ?? []), ...(summaries.size ? [`${count(summaries.size, 'total row')} left out.`] : [])];
  return { items, errors, rows: records.length - summaries.size, ...(readAs ? { readAs: { ...readAs, bills: items.length ? countBills(items) : readAs.bills, ...(notes.length ? { notes } : {}) } } : {}) };
}

/** The charge name that says other charges are allowed though the agreement does not list them; Per is clause (#1402). */
export const ANY_CHARGE = 'Any other charge';
const PER_WORDS: [RegExp, string][] = [
  // units the audit has no figure for: allowed, never priced, and never called without basis (#1628)
  [/\bkms?\b|kilomet|\bmiles?\b|\bcbm\b|cubic|\bw\/?m\b|revenue ton|\blitre/, 'unpriced'],
  [/%|percent|pct/, 'percent'],
  [/clause|diesel|variable|index/, 'clause'],
  [/pallet/, 'pallet-day'],
  [/container|box|teu|feu|unit|cntr|seal/, 'container'],
  [/\bkg|kilo|chargeable weight/, 'kg'],
  [/tonne|\bton\b|\bmt\b/, 'tonne'],
  [/trip|truck|vehicle|load/, 'trip'],
  [/hour|\bhr/, 'hour'],
  [/stop|drop|point/, 'stop'],
  [/day/, 'day'],
  [/shipment|consignment|invoice|b\/?l|awb|lr|document|set|job|flat|lump/, 'shipment'],
];
const MIN_UNKNOWN = /^(?:unknown|not known|not stated|yes|applies|applicable|\?)$/i;
const perOf = (raw: string) => {
  const t = raw.trim().toLowerCase().replace(/^per\s+/, '');
  if (!t) return '';
  return PER_WORDS.find(([re]) => re.test(t))?.[1];
};

/** The column in which an agreement read from a PDF says it allows no charge it does not list. */
export const LISTS_ALL = 'Lists every charge';
/** A unit the audit cannot price by, in words: "MT per km" is "per tonne per km". */
const unitText = (raw: string) => `per ${raw.trim().toLowerCase().replace(/^per\s+/, '').replace(/\s*[/-]\s*(?=km|mile)/g, ' per ').replace(/\bmt\b/g, 'tonne')}`;

export function readProspectRates(rows: string[][], picked: SheetMapping): ProspectRead<ProspectRate> {
  const { headers, records, ambiguous, map: m } = chosen(rows, 'rates', picked);
  if (ambiguous) return { items: [], errors: [{ row: 1, msg: 'More than one possible header row; leave one header row in the file.' }], rows: records.length };
  const duplicate = duplicateHeaderError(rows, headers);
  if (duplicate) return { items: [], errors: [duplicate], rows: records.length };
  const miss = missingFields(m, PROSPECT_FIELDS.rates.fields);
  if (miss.length) return { items: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const items: ProspectRate[] = [];
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k);
    const err: string[] = [];
    const chargeText = g('charge');
    const code: ChargeCode = !chargeText || /^(base|freight|base freight|basic freight|ocean freight|air freight|line ?haul|rate)$/i.test(chargeText) ? 'BASE' : chargeFromText(chargeText);
    // a port's own charges name one end of the lane and hold on every lane from it; freight needs both
    for (const k of ['carrier', 'origin', 'destination'] as const) if (!g(k) && (k === 'carrier' || code === 'BASE' || (!g('origin') && !g('destination')))) err.push(`no ${k}`);
    const perText = g('per') || (m.per ? '' : perIn(m.rate));
    const unit = perOf(perText);
    const per = unit === 'unpriced' || (unit === 'percent' && code !== 'FUEL') ? 'clause' : unit;
    if (per == null) err.push(`"${perText}" is not a unit the audit knows (container, kg, trip, shipment, day, hour, stop, tonne, pallet-day or clause)`);
    const rateRaw = g('rate');
    // A fuel surcharge is often a percentage of base freight ("12.5%", "12.5% of base freight"),
    // or the percentage sits in the Per column. It is not a flat amount (#1343).
    const pctMatch = code === 'FUEL' ? /^\s*([\d.,]+)\s*%(?:\s+of\s+(?:the\s+)?(?:base\s+)?freight)?\s*$/i.exec(rateRaw) : null;
    const pct = pctMatch ? prospectNum(pctMatch[1]) : per === 'percent' && code === 'FUEL' ? amountNum(rateRaw) : undefined;
    const rate = pct == null && rateRaw ? amountNum(rateRaw) : undefined;
    const clause = per === 'clause' || (code === 'FUEL' && rateRaw && /clause|diesel|variable|as per/i.test(rateRaw));
    if (pct != null && !(pct > 0)) err.push(numberIssue(rateRaw, `fuel percentage "${rateRaw}" is not a number above zero`));
    else if (!clause && pct == null && !(rate != null && rate > 0)) err.push(numberIssue(rateRaw, `rate "${rateRaw}" is not a number above zero`));
    const { ccy, error: ccyError } = resolveCcy(rateRaw, g('currency'));
    if (!ccy) err.push(ccyError ?? `currency "${g('currency')}" is not INR, USD or EUR`);
    const vf = g('validFrom') ? dateOf(g('validFrom')) : undefined;
    const vt = g('validTo') ? dateOf(g('validTo')) : undefined;
    if (g('validFrom') && vf == null) err.push(`unreadable date "${g('validFrom')}"`);
    if (g('validTo') && vt == null) err.push(`unreadable date "${g('validTo')}"`);
    if (vf != null && vt != null && vt <= vf) err.push('valid to is not after valid from');
    const free = g('free') ? prospectNum(g('free')) : undefined;
    if (free != null && !(free >= 0)) err.push(numberIssue(g('free'), `free time "${g('free')}" is not a number`));
    // a minimum with no amount is still a minimum: it stops a claim the agreement may not support
    const minRaw = g('min');
    const minCcy = [...new Set(CCY_IN_AMOUNT.filter(([re]) => re.test(minRaw)).map(([, c]) => c))];
    const minN = minRaw && !MIN_UNKNOWN.test(minRaw) ? amountNum(minRaw) : undefined;
    if (minN != null && !(minN >= 0 && minCcy.length < 2)) err.push(numberIssue(minRaw, `minimum charge "${minRaw}" is not a number, or unknown`));
    if (err.length || !ccy || per == null) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const min: ProspectRate['min'] = MIN_UNKNOWN.test(minRaw) ? 'unknown' : minN ? { amount: minN, ccy: minCcy[0] ?? ccy } : undefined;
    items.push({ row, ...(min ? { min } : {}), carrier: g('carrier'), origin: g('origin'), destination: g('destination'), code, ...(chargeText ? { name: chargeText } : {}), per: clause ? 'clause' : per, ...(unit === 'unpriced' ? { unit: unitText(perText) } : unit === 'percent' && code !== 'FUEL' ? { unit: 'as a percentage' } : {}), rate: rate != null && Number.isFinite(rate) && rate > 0 ? rate : undefined, ...(pct != null && pct > 0 ? { pct } : {}), equipment: g('equipment'), ccy, mode: modeOf(g('mode')), validFrom: vf, validTo: vt, free, reverseCharge: g('reverseCharge') ? yes(g('reverseCharge')) : undefined, ...(yes(g(LISTS_ALL)) ? { complete: true } : {}), ...(perText ? { given: perText.trim().replace(/^per\s+/i, '') } : {}), ...(r[CELL_KEY] ? { cell: `${row}|${r[CELL_KEY]}` } : {}) });
  }
  const others = new Set(items.filter((r) => r.code !== 'BASE' || r.complete).map((r) => carrierKey(r.carrier)));
  return { items, errors, rows: records.length, ...(items.some((r) => !others.has(carrierKey(r.carrier))) ? { askListsAll: true } : {}) };
}

export function readProspectShipments(rows: string[][], m: SheetMapping): ProspectRead<ProspectLeg> {
  const { headers, records, ambiguous } = prospectTable(rows, 'shipments');
  if (ambiguous) return { items: [], errors: [{ row: 1, msg: 'More than one possible header row; leave one header row in the file.' }], rows: records.length };
  const duplicate = duplicateHeaderError(rows, headers);
  if (duplicate) return { items: [], errors: [duplicate], rows: records.length };
  const miss = missingFields(m, PROSPECT_FIELDS.shipments.fields);
  if (miss.length) return { items: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const items: ProspectLeg[] = [];
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k);
    const err: string[] = [];
    if (!g('ref')) err.push('no shipment reference');
    if (!g('carrier')) err.push('no carrier');
    // a date with no time: the start of the day for when a stay began, its end for when it ended, so the carrier
    // gets the longest stay the dates allow and a day-only export never overstates what can be recovered
    const when = (k: string, end = false) => {
      if (!g(k)) return undefined;
      const t = dateOf(g(k));
      if (t == null) err.push(`unreadable date "${g(k)}"`);
      return t != null && end && !/\d{1,2}:\d{2}/.test(g(k)) ? t + D - 60_000 : t;
    };
    const n = (k: string) => {
      if (!g(k)) return undefined;
      const v = k === 'weight' ? weightNum(g(k), m.weight) : prospectNum(g(k));
      if (!(v >= 0)) err.push(numberIssue(g(k), `"${g(k)}" is not a number`));
      return v;
    };
    const leg: ProspectLeg = { row, ref: g('ref'), carrier: g('carrier'), origin: g('origin') || undefined, destination: g('destination') || undefined, mode: modeOf(g('mode')), equipment: g('equipment') || undefined, count: n('count'), weightKg: n('weight'), pickup: when('pickup'), discharged: when('discharged'), gateOut: when('gateOut', true), delivered: when('delivered', true), pod: g('pod') ? yes(g('pod')) : undefined };
    if (err.length) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    items.push(leg);
  }
  return { items, errors, rows: records.length };
}

/** Reads the three files with the columns guessed from their headers: for the sample pack and the tests. */
export function guessProspect(files: { invoices: string[][]; rates: string[][]; shipments?: string[][] }, simulated: boolean, names: string[] = []): ProspectPack & { errors: Record<ProspectFile, RowError[]> } {
  const map = (rows: string[][], f: ProspectFile) => guessMapping(prospectTable(rows, f).headers, PROSPECT_FIELDS[f].fields);
  const inv = readProspectInvoices(files.invoices, map(files.invoices, 'invoices'));
  const rates = readProspectRates(files.rates, map(files.rates, 'rates'));
  const legs = files.shipments ? readProspectShipments(files.shipments, map(files.shipments, 'shipments')) : { items: [], errors: [], rows: 0 };
  return { lines: inv.items, rates: rates.items, legs: legs.items, simulated, files: names, errors: { invoices: inv.errors, rates: rates.errors, shipments: legs.errors } };
}

// ---------------------------------------------------------------------------------------------------------------
// the audit

export interface ProspectPack {
  lines: ProspectLine[];
  rates: ProspectRate[];
  legs: ProspectLeg[];
  /** true for the sandbox's sample pack: made-up figures (rule 8) */
  simulated: boolean;
  /** the files' names, for the report */
  files: string[];
  /** the person has said the rate file lists every charge they agreed: only then does a charge it leaves out have no basis */
  listsAll?: 'yes' | 'no' | 'unsure';
}

export type FindingKind = 'duplicate' | 'rate' | 'surcharge' | 'nobasis' | 'time' | 'gst' | 'arithmetic';
export const FINDING_LABEL: Record<FindingKind, string> = {
  duplicate: 'Billed twice',
  rate: 'Base freight above the contract rate',
  surcharge: 'Surcharges above the contract',
  nobasis: 'Charges the contract does not allow',
  time: 'Demurrage or storage beyond what the dates show',
  gst: 'GST errors',
  arithmetic: 'Invoice arithmetic',
};
export interface Finding {
  id: string;
  kind: FindingKind;
  /** contract: the contract or the invoice itself proves it; ratesheet: holds if the rate sheet lists every charge the contract allows */
  basis: 'contract' | 'ratesheet';
  carrier: string;
  invoice: string;
  date: number;
  ref: string;
  /** the invoice file's row; for an invoice-level finding, its first row */
  row: number;
  charge: string;
  ccy: Ccy;
  billed: number;
  /** what the contract supports, in the invoice currency, where there is a figure */
  expected?: number;
  recoverable: number;
  recoverableInr: number;
  evidence: string;
  /** for a whole bill sent again: every row of it in the file */
  rows?: number[];
}
export interface Query {
  id: string;
  kind: 'near-duplicate' | 'hold' | 'sent-twice' | 'rate' | 'nobasis' | 'gst' | 'total' | 'odd' | 'two-ways' | 'credit' | 'own-sum';
  carrier: string;
  invoice: string;
  date: number;
  ref: string;
  /** Source invoice row, when the matching shipment line can be found. */
  row?: number;
  ccy: Ccy;
  amount: number;
  amountInr: number;
  why: string;
  /** for a question about many bills at once: the numbers of all of them */
  bills?: string[];
}
export interface Unchecked {
  row: number;
  carrier: string;
  invoice: string;
  ref: string;
  charge: string;
  ccy: Ccy;
  amount: number;
  amountInr: number;
  reason: string;
  /** what the rate alone came to, where it was worked out and could not be relied on */
  expected?: number;
}
export interface ProspectReport {
  simulated: boolean;
  files: string[];
  generatedAt: number;
  period: { from: number; to: number } | null;
  counts: { invoices: number; lines: number; carriers: number; shipments: number; cards: number };
  billedInr: number;
  checkedInr: number;
  uncheckedInr: number;
  /** what the contract supports recovering; the queries below are separate and never added to it (rule 10) */
  recoverableInr: number;
  /** the part that rests on the rate sheet listing every charge the contract allows */
  recoverableRateSheetInr: number;
  byKind: { kind: FindingKind; label: string; n: number; inr: number }[];
  findings: Finding[];
  queries: Query[];
  /** money on the near-duplicate invoices, worth asking about; not added to the recoverable amount */
  queriesInr: number;
  unchecked: Unchecked[];
  uncheckedByReason: { reason: string; n: number; inr: number }[];
  /** lines checked, and those with a finding: a share with its range */
  lineErrors: { k: number; n: number; range: [number, number]; text: string };
  /** why the result cannot be right yet, and what to try. While it is set, no finding and no amount to claim is in the report at all */
  held?: { cause: string; fix?: string };
  /** how many bills each thing was really tested on */
  tested?: { bills: number; prices: number; tax: number; totals: number; /** quantity times rate */ sums: number; /** weight times rate */ weights: number; /** false when the only number is the company's own, new for each entry */ repeats: boolean };
  /** kinds of finding above an agreed price that are on a large part of the bills: claimed, with this to say beside the amount */
  common?: { kind: FindingKind; bills: number; of: number; /** how far above, where most are the same */ pct?: number; text: string }[];
  /** set when nothing was found and no price could be checked: why that is no clean bill of health, in one sentence */
  cannotSay?: string;
  byCarrier: { carrier: string; invoices: number; lines: number; billedInr: number; recoverableInr: number }[];
  assumptions: string[];
  /** lines whose route was read from the description, because it is a lane in the rates */
  routes?: { row: number; invoice: string; route: string }[];
  /** what was checked against what, in words */
  coverage: string[];
}

/** The figures in the report are in INR at these rates, the app's own (finance's latest where entered). */
const toInr = (v: number, c: Ccy) => conv(v, c, 'INR');

interface Party {
  key: string;
  name: string;
  reverseCharge?: boolean;
}
/**
 * A card holds one amount for each kind of surcharge. One priced by equipment (loading at 600 a small truck and 900 a big
 * one) would be checked against whichever row came first. So would freight with two rates for one lane, equipment and period (weight breaks). Those count as allowed with no amount instead (#1402); `rateFor` below still finds the row for the bill's own equipment (#1628).
 */
function oneAmountEach(rates: ProspectRate[]): ProspectRate[] {
  const key = (r: ProspectRate) => [carrierKey(r.carrier), placeKey(r.origin), placeKey(r.destination), r.validFrom ?? '', r.validTo ?? '', r.code, r.code === 'BASE' ? normEquipment(r.equipment) : r.code === 'OTHER' ? nameKey(r.name) : ''].join('|');
  const by = new Map<string, ProspectRate[]>();
  for (const r of rates) if (r.per !== 'clause') by.set(key(r), [...(by.get(key(r)) ?? []), r]);
  const kinds = (r: ProspectRate) => normEquipment(r.equipment);
  const mixed = new Set([...by].filter(([, rs]) => (rs[0].code === 'BASE' || new Set(rs.map(kinds)).size > 1) && new Set(rs.map((r) => `${r.rate}|${r.pct}|${r.ccy}|${r.per}|${r.code === 'BASE' ? '' : `${r.free}|${JSON.stringify(r.min)}`}`)).size > 1).map(([k]) => k));
  if (!mixed.size) return rates;
  return rates.map((r) => (r.per !== 'clause' && mixed.has(key(r)) ? { ...r, per: 'clause', rate: undefined, pct: undefined } : r));
}

const nameKey = (name?: string) => (name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Charges given for a port or one end of a lane, written out for each lane of that carrier from it, in the dates of the lane's own freight. */
function onEveryLane(rates: ProspectRate[], lines: ProspectLine[]): ProspectRate[] {
  const open = (p: string) => !p.trim() || /^(?:any|all|\*)$/i.test(p.trim());
  const wide = rates.filter((r) => open(r.origin) || open(r.destination));
  if (!wide.length) return rates;
  const own = rates.filter((r) => !wide.includes(r));
  const out = [...own];
  const ends = [
    ...own.filter((r) => r.code === 'BASE').map((r) => ({ carrier: r.carrier, origin: r.origin, destination: r.destination, from: r.validFrom, to: r.validTo, dated: true })),
    ...lines.map((l) => ({ carrier: l.carrier, origin: l.origin, destination: l.destination, from: undefined, to: undefined, dated: false })),
  ];
  for (const w of wide) {
    const lanes = new Map<string, (typeof ends)[number]>();
    const known = new Set<string>();
    for (const x of ends) {
      if (carrierKey(x.carrier) !== carrierKey(w.carrier)) continue;
      if ((!open(w.origin) && placeKey(x.origin) !== placeKey(w.origin)) || (!open(w.destination) && placeKey(x.destination) !== placeKey(w.destination))) continue;
      const lane = `${placeKey(x.origin)}|${placeKey(x.destination)}`;
      if (!x.dated && known.has(lane)) continue; // the freight's own dates are known
      known.add(lane);
      lanes.set(`${lane}|${x.from ?? ''}|${x.to ?? ''}`, x);
    }
    for (const l of lanes.values()) {
      const f = l.dated ? l.from : w.validFrom, t = l.dated ? l.to : w.validTo;
      if ((w.validTo ?? Infinity) < (f ?? -Infinity) || (w.validFrom ?? -Infinity) > (t ?? Infinity)) continue;
      // in force for only part of the freight's dates: allowed, and not held to an amount
      const part = (w.validFrom ?? -Infinity) > (f ?? -Infinity) || (w.validTo ?? Infinity) < (t ?? Infinity);
      out.push({ ...w, origin: l.origin, destination: l.destination, validFrom: f, validTo: t, ...(part ? { per: 'clause', rate: undefined, pct: undefined } : {}) });
    }
  }
  return out;
}

/** How many references one cell holds, where a bill names several consignments ("LR9001, LR9002"). */
const refsIn = (ref: string) => {
  const parts = ref.split(/\s*[,;&+\n]\s*|\s+and\s+/i).map((x) => x.trim()).filter(Boolean);
  return parts.length > 1 && parts.every((x) => /\d{3}/.test(x)) ? parts.length : 1;
};

/** The prospect's own card and its versions, from the rate rows. */
function buildCards(rates: ProspectRate[], parties: Map<string, Party>): { cards: RateCard[]; byId: Map<string, RateCard[]> } {
  const groups = new Map<string, ProspectRate[]>();
  for (const r of rates) {
    const id = `rc:${carrierKey(r.carrier)}:${placeKey(r.origin)}:${placeKey(r.destination)}`;
    groups.set(id, [...(groups.get(id) ?? []), r]);
  }
  const cards: RateCard[] = [];
  const byId = new Map<string, RateCard[]>();
  for (const [id, rows] of groups) {
    const windows = new Map<string, ProspectRate[]>();
    for (const r of rows) {
      const w = `${r.validFrom ?? ''}|${r.validTo ?? ''}`;
      windows.set(w, [...(windows.get(w) ?? []), r]);
    }
    const versions = [...windows.values()].sort((a, b) => (a[0].validFrom ?? -Infinity) - (b[0].validFrom ?? -Infinity));
    const list: RateCard[] = [];
    versions.forEach((vr, i) => {
      const first = vr.find((r) => r.code === 'BASE') ?? vr[0];
      const mode: Mode = vr.find((r) => r.mode)?.mode ?? inferMode(undefined, first.equipment, first.per);
      // A base rate per tonne is priced by weight, as a per-kg rate at a thousandth of the figure (#1345);
      // reading it as per trip would report a correct PTL invoice as billed many times over.
      const basis: RateCard['basis'] = first.code === 'BASE' && first.per === 'tonne' ? 'kg' : first.code === 'BASE' && (first.per === 'container' || first.per === 'kg' || first.per === 'trip' || first.per === 'pallet-day') ? first.per : mode === 'ocean' ? 'container' : mode === 'air' ? 'kg' : mode === 'warehouse' ? 'pallet-day' : 'trip';
      const card: RateCard = { id, version: i + 1, partyId: carrierKey(first.carrier), from: placeKey(first.origin), to: placeKey(first.destination), mode, ccy: first.ccy, basis, base: {}, charges: [], validFrom: first.validFrom ?? 0, validTo: first.validTo ?? 8.64e15, source: 'Prospect rate sheet' };
      const extras: ExtraCharge[] = [];
      for (const r of vr) {
        if (r.code === 'BASE') {
          if (r.rate != null) card.base[normEquipment(r.equipment) || '*'] = r.per === 'tonne' ? r.rate / 1000 : r.rate;
          continue;
        }
        if (r.code === 'FUEL' && r.pct != null) {
          // A percentage of base freight can be priced only where this version has one base
          // figure. With several equipment bases it is allowed but not checked, as a diesel
          // clause is, rather than priced off the wrong box (#1343).
          const bases = [...new Map(vr.filter((x) => x.code === 'BASE' && x.rate != null).map((x) => [`${x.rate}|${x.ccy}|${x.per}`, x])).values()];
          if (bases.length === 1) card.charges.push({ code: 'FUEL', amount: bases[0].rate! / (bases[0].per === 'tonne' ? 1000 : 1) * r.pct / 100, ccy: bases[0].ccy, per: bases[0].per === 'kg' || bases[0].per === 'tonne' ? 'kg' : bases[0].per === 'container' || bases[0].per === 'trip' ? 'container' : 'shipment' });
          else card.fuel = { baseInrPerL: 0, stepInr: 1, pctPerStep: 0 };
          continue;
        }
        if (r.code === 'FUEL' && r.per === 'clause') {
          // a fuel surcharge by the diesel price: allowed, its amount needs the diesel prices (not in a prospect's files)
          card.fuel = { baseInrPerL: r.rate ?? 0, stepInr: 1, pctPerStep: 0 };
          continue;
        }
        if (r.rate == null) continue;
        if (r.code === 'OTHER') continue; // a charge with no code of its own is held to the rate of the same name, by `rateFor` (#1628)
        if (r.code === 'DEMURRAGE' && (r.per === 'day' || r.per === 'container')) card.demurrage = { freeDays: r.free ?? 0, perDay: r.rate, ccy: r.ccy };
        else if (r.code === 'STORAGE' && (r.per === 'day' || r.per === 'kg')) card.storage = { freeHours: (r.free ?? 2) * 24, perKgDay: r.rate, ccy: r.ccy };
        else if (r.per === 'hour') extras.push({ code: r.code, unit: 'hour', rate: r.rate, ccy: r.ccy, ...(r.free != null ? { freeH: r.free } : {}) });
        else if (r.code === 'DETENTION' && r.per === 'day') extras.push({ code: 'DETENTION', unit: 'hour', rate: r.rate / 24, ccy: r.ccy, freeH: (r.free ?? 0) * 24 });
        else if (r.per === 'stop') extras.push({ code: r.code, unit: 'stop', rate: r.rate, ccy: r.ccy });
        else if (r.per === 'tonne') extras.push({ code: r.code, unit: 'tonne', rate: r.rate, ccy: r.ccy });
        else card.charges.push({ code: r.code, amount: r.rate, ccy: r.ccy, per: r.per === 'container' ? 'container' : r.per === 'kg' ? 'kg' : 'shipment' } satisfies RateCharge);
      }
      if (extras.length) card.extras = extras;
      list.push(card);
    });
    byId.set(id, list);
    cards.push(...list);
    const p = parties.get(carrierKey(rows[0].carrier));
    if (p && rows.some((r) => r.reverseCharge)) p.reverseCharge = true;
  }
  return { cards, byId };
}

/** The mode of a line when the file does not say: from its equipment, then its unit. */
export function inferMode(mode: Mode | undefined, equipment?: string, per?: string): Mode {
  if (mode) return mode;
  const e = normEquipment(equipment);
  if (/^(20|40|45)(GP|HC|RF)$|^LCL$/.test(e)) return 'ocean';
  if (per === 'kg') return 'air';
  if (per === 'pallet-day') return 'warehouse';
  return 'road';
}

const MS: Record<Mode, MilestoneCode[]> = {
  ocean: ['DEPARTED', 'DISCHARGED', 'AVAILABLE'],
  air: ['DEPARTED', 'ARRIVED', 'AVAILABLE'],
  road: ['PICKED_UP', 'DELIVERED'],
  warehouse: ['WH_IN', 'WH_OUT'],
} as Record<Mode, MilestoneCode[]>;

interface LegIn {
  carrier: string;
  from: string;
  to: string;
  mode: Mode;
  equipment: string;
  start: number;
  qty?: number;
  pickup?: number;
  discharged?: number;
  gateOut?: number;
  delivered?: number;
  exported: boolean;
}

/** A line as the audit runs it: one with no reference has a key of its own, so two of them are never one shipment, and it is never shown. */
type Placed = ProspectLine & { noRef?: true; at: number };
const refOf = (l: Placed) => (l.noRef ? '' : l.ref.trim());
/** Words a description may have before a route and still be about that route and nothing else. */
const ABOUT_FREIGHT = /^(?:(?:freight|charges?|being|road|transport(?:ation)?|haulage|cartage|basic|trip|truck|lorry|vehicle|hire|ocean|sea|air|from|for|towards|route|lane)\b[\s:,.()-]*)+/i;
/**
 * The lines with what the files say about where they went: the shipment export's lane for the reference, else a route named in the
 * description, when the whole of it is a lane that carrier has in the rates. "Bhiwandi to Nashik Road" is not Bhiwandi to Nashik.
 */
function placed(pack: ProspectPack): { lines: Placed[]; routes: { row: number; invoice: string; route: string }[]; rowsEach: Map<string, number> } {
  const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const lanes = new Map<string, { origin: string; destination: string }[]>();
  for (const r of pack.rates) if (r.origin && r.destination) lanes.set(carrierKey(r.carrier), [...(lanes.get(carrierKey(r.carrier)) ?? []), r]);
  const legs = new Map(pack.legs.filter((g) => g.origin && g.destination).map((g) => [`${carrierKey(g.carrier)}|${refKey(g.ref)}`, g]));
  const routes: { row: number; invoice: string; route: string }[] = [];
  const rows = new Map<string, Set<number>>();
  const lines = pack.lines.map((l, at): Placed => {
    const bill = billKey(l);
    rows.set(bill, (rows.get(bill) ?? new Set()).add(l.row));
    let { origin, destination } = l;
    if (!(origin && destination) && l.code !== 'TAX' && l.charge !== NOT_SPLIT) {
      const leg = l.ref.trim() ? legs.get(`${carrierKey(l.carrier)}|${refKey(l.ref)}`) : undefined;
      const said = /^(.*?\S)\s*(?:\bto\b|→|–|—|-|>)\s*(\S.*)$/i.exec(l.charge.trim().replace(ABOUT_FREIGHT, ''));
      const lane = leg ?? (said ? lanes.get(carrierKey(l.carrier))?.find((x) => flat(x.origin) === flat(said[1]) && flat(x.destination) === flat(said[2])) : undefined);
      if (lane) {
        origin = lane.origin!;
        destination = lane.destination!;
        if (!leg) routes.push({ row: l.row, invoice: l.invoice.trim(), route: `${origin} to ${destination}` });
      }
    }
    return { ...l, at, origin, destination, ...(!l.ref.trim() && l.code !== 'TAX' ? { ref: `NO REF ROW ${l.row}`, noRef: true as const } : {}) };
  });
  return { lines, routes, rowsEach: new Map([...rows].map(([k, v]) => [k, v.size])) };
}
/**
 * An entry and its reversal are no bill: what is booked, booked back and booked again is one. Opposite amounts under one number from one
 * carrier are taken out in pairs, the same charge first, before anything is looked for.
 */
function netOff(lines: ProspectLine[]): { lines: ProspectLine[]; reversed: number } {
  const open = new Map<string, ProspectLine[]>();
  const key = (l: ProspectLine) => `${carrierKey(l.carrier)}|${refKey(l.invoice)}|${l.ccy}|${Math.abs(l.amount).toFixed(2)}`;
  for (const l of lines) if (l.amount > 0) open.set(key(l), [...(open.get(key(l)) ?? []), l]);
  const out = new Set<ProspectLine>();
  let reversed = 0;
  for (const l of lines) {
    if (!(l.amount < 0)) continue;
    const list = (open.get(key(l)) ?? []).filter((x) => !out.has(x));
    const same = list.filter((x) => x.charge.toLowerCase() === l.charge.toLowerCase());
    const pick = (xs: ProspectLine[]) => xs.filter((x) => x.row < l.row).pop() ?? xs[0];
    const x = pick(same.length ? same : list);
    if (!x) continue;
    out.add(x).add(l);
    reversed++;
  }
  return { lines: lines.filter((l) => !out.has(l)), reversed };
}
const billKey = (l: ProspectLine) => `${carrierKey(l.carrier)}|${refKey(l.invoice)}|${Math.floor(l.date / D)}`;

type Group = { key: string; carrier: string; number: string; date: number; ccy: Ccy; lines: Placed[]; again?: true };
/** The bills in a file, the one way everything counts them: a carrier, a number and a date, with each copy of a bill a bill of its own. */
function billsOf(lines: Placed[], rowsEach: Map<string, number>): { groups: Map<string, Group>; repeatedRow: (l: Placed) => boolean } {
  // most other bills in the file have one row each, so a second row with the same number is the bill again
  const single = [...rowsEach.values()].filter((v) => v === 1).length;
  const repeatedRow = (l: Placed) => single > 0 && single * 5 >= rowsEach.size * 4 - 4 && (rowsEach.get(billKey(l)) ?? 1) > 1;
  const groups = new Map<string, Group>();
  for (const l of lines) {
    const day = Math.floor(l.date / D);
    const key = `${carrierKey(l.carrier)}|${refKey(l.invoice)}|${day}|${l.ccy}`;
    const g = groups.get(key) ?? { key, carrier: l.carrier, number: l.invoice.trim(), date: l.date, ccy: l.ccy, lines: [] };
    g.lines.push(l);
    groups.set(key, g);
  }
  // the same bill in the file more than once, line for line: each copy is a bill of its own, and all but the first were sent again
  for (const g of [...groups.values()]) {
    const sig = g.lines.map((l) => `${refOf(l)}|${l.charge.toLowerCase()}|${l.amount}`);
    let k = sig.length;
    while (k > 1 && !(sig.length % k === 0 && sig.every((x, i) => x === sig[i % (sig.length / k)]))) k--;
    const size = sig.length / k;
    if (k < 2 || !(g.lines.reduce((a, l) => a + l.amount, 0) > 0) || (g.lines.some((l) => l.noRef) && !repeatedRow(g.lines[0]))) continue;
    const sum = g.lines.slice(0, size).reduce((a, l) => a + l.amount, 0);
    const near = (a: number) => Math.abs(a - sum) <= 1.5;
    for (let c = 0; c < k; c++) {
      const key = c ? `${g.key}|again ${c}` : g.key;
      // a stated total is the bill's own, or was added up over the copies
      const lines = g.lines.slice(c * size, (c + 1) * size).map((l): Placed => (l.total == null || near(l.total) ? l : { ...l, total: l.total / k, gap: near(l.total / k) || !l.gap ? undefined : { ...l.gap, amount: l.gap.amount / k } }));
      groups.set(key, { ...g, key, lines, ...(c ? { again: true } : {}) });
    }
  }
  return { groups, repeatedRow };
}
/**
 * The lines that stand: entries taken back are out, by their number first. An entry may also be taken back under another reference
 * ("cancels entry 12"), so a minus that is the whole of a bill there is more than one of takes one of them with it. Where there is only one
 * such bill the minus stays a credit beside it, and the bill is still held to its rates.
 */
function standing(pack: ProspectPack): ReturnType<typeof placed> & { reversed: number } {
  const first = netOff(pack.lines);
  const p = placed({ ...pack, lines: first.lines });
  const entries = [...billsOf(p.lines, p.rowsEach).groups.values()].map((g) => ({ g, total: g.lines.reduce((a, l) => a + l.amount, 0) }));
  const gone = new Set<Group>();
  let more = 0;
  for (const minus of entries) {
    if (!(minus.total < 0)) continue;
    const same = entries.filter((x) => !gone.has(x.g) && carrierKey(x.g.carrier) === carrierKey(minus.g.carrier) && x.g.ccy === minus.g.ccy && Math.abs(x.total + minus.total) < 0.01);
    const twice = same.filter((x) => same.some((y) => y !== x && refKey(y.g.number) === refKey(x.g.number)));
    const x = twice.filter((y) => y.g.lines[0].row < minus.g.lines[0].row).pop() ?? twice[0];
    if (!x) continue;
    gone.add(x.g).add(minus.g);
    more++;
  }
  if (!more) return { ...p, reversed: first.reversed };
  const drop = new Set([...gone].flatMap((g) => g.lines.map((l) => l.at)));
  const kept = first.lines.filter((_, i) => !drop.has(i));
  return { ...placed({ ...pack, lines: kept }), reversed: first.reversed + more };
}
/** How many bills the report will count in these lines. */
export function countBills(lines: readonly ProspectLine[]): number {
  const s = standing({ lines: [...lines], rates: [], legs: [], simulated: false, files: [] });
  return billsOf(s.lines, s.rowsEach).groups.size;
}

/** Run the freight audit over a prospect's files. Nothing is written anywhere. */
export function auditProspect(pack: ProspectPack, now: number): ProspectReport {
  const allLines = pack.lines;
  const { lines: prepared, routes, rowsEach, reversed } = standing(pack);
  pack = { ...pack, lines: prepared };
  const parties = new Map<string, Party>();
  const party = (name: string) => {
    const key = carrierKey(name);
    if (!parties.has(key)) parties.set(key, { key, name: name.trim() });
    return parties.get(key)!;
  };
  for (const l of pack.lines) party(l.carrier);
  for (const r of pack.rates) party(r.carrier);
  for (const g of pack.legs) party(g.carrier);
  const rateRows = pricesIn(pack.rates);
  const listed = onEveryLane(pack.rates, pack.lines);
  pack = { ...pack, rates: oneAmountEach(listed) };
  // a file that lists only freight for a carrier does not say its other charges were not agreed
  const listsOthers = new Set(listed.filter((r) => r.code !== 'BASE' || r.complete).map((r) => carrierKey(r.carrier)));
  const hasNoBasis = (carrier: string) => pack.listsAll === 'yes' || (pack.listsAll !== 'no' && listsOthers.has(carrierKey(carrier)));
  const rowsOf = new Map<string, ProspectRate[]>();
  for (const r of listed) {
    const id = `rc:${carrierKey(r.carrier)}:${placeKey(r.origin)}:${placeKey(r.destination)}|${r.validFrom ?? 0}|${r.validTo ?? 8.64e15}`;
    rowsOf.set(id, [...(rowsOf.get(id) ?? []), r]);
  }
  const { cards, byId } = buildCards(pack.rates, parties);
  const cardFor = (carrier: string, from: string, to: string) => byId.get(`rc:${carrierKey(carrier)}:${placeKey(from)}:${placeKey(to)}`);
  // a warehouse bills its storage as the base charge: "storage" on a line for a card priced by the pallet-day is base freight
  pack = { ...pack, lines: pack.lines.map((l) => (l.code === 'STORAGE' && (l.mode === 'warehouse' || cardFor(l.carrier, l.origin, l.destination)?.[0]?.basis === 'pallet-day') ? { ...l, code: 'BASE' as ChargeCode } : l)) };
  // charges a version allows without stating the amount (Per is clause, #1402): what a carrier bills for one is not checked,
  // and never reported as having no basis. Fuel by the diesel price has its own place on the card.
  const openOf = new Map<RateCard, { code: ChargeCode; name: string; equipment: string; unit?: string }[]>();
  const minOf = new Map<RateCard, { r: ProspectRate; min: NonNullable<ProspectRate['min']> }[]>();
  for (const r of pack.rates) {
    const open = r.per === 'clause' && r.code !== 'FUEL';
    if (!open && !r.min) continue;
    for (const c of cardFor(r.carrier, r.origin, r.destination) ?? []) {
      if (c.validFrom !== (r.validFrom ?? 0) || c.validTo !== (r.validTo ?? 8.64e15)) continue;
      if (open) openOf.set(c, [...(openOf.get(c) ?? []), { code: r.code, name: r.name ?? '', equipment: normEquipment(r.equipment), unit: r.unit }]);
      if (r.min) minOf.set(c, [...(minOf.get(c) ?? []), { r, min: r.min }]);
    }
  }
  /** the charge is allowed by name with no amount, or, when the card does not price it at all, any charge is */
  const allowsOpen = (card: RateCard | undefined, m: LineMatch, charge: string, priced: boolean) => !!card && (openOf.get(card) ?? []).some((o) => (o.name === ANY_CHARGE ? !priced && m.code !== 'BASE' : o.code === m.code && (o.code !== 'OTHER' || sameCharge(o.name, charge))));
  /** the least a card lets its carrier bill for a charge, in a currency: 0 for none, undefined when there is one of unknown amount */
  const floorOf = (card: RateCard | undefined, code: ChargeCode, charge: string, equipment: string, count: number, ccy: Ccy): number | undefined => {
    const all = (card && minOf.get(card) ? minOf.get(card)! : []).filter(({ r }) => r.code === code && (code !== 'OTHER' || !r.name || sameCharge(r.name, charge) || r.name === ANY_CHARGE));
    const own = all.filter(({ r }) => normEquipment(r.equipment) === equipment);
    const use = code !== 'BASE' ? all : own.length ? own : all.filter(({ r }) => !normEquipment(r.equipment));
    if (use.some((x) => x.min === 'unknown')) return undefined;
    // a minimum beside a rate per container or trip may be for each one, so the carrier gets the larger reading
    return Math.max(0, ...use.map(({ r, min }) => (min === 'unknown' ? 0 : conv(min.amount, min.ccy, ccy) * (r.per === 'container' || r.per === 'trip' ? count : 1))));
  };
  /**
   * The one rate a version gives a charge that its card cannot hold by itself: one priced by equipment, by the bill's equipment, and
   * one with no code of its own, by its name. Undefined when no row fits; 'many' when the rows that fit disagree or are no plain amount.
   */
  const rateFor = (card: RateCard, code: ChargeCode, charge: string, equipment: string): ProspectRate | 'many' | undefined => {
    const here = (rowsOf.get(`${card.id}|${card.validFrom}|${card.validTo}`) ?? []).filter((r) => r.code === code && r.name !== ANY_CHARGE);
    const exact = here.filter((r) => nameKey(r.name) === nameKey(charge));
    const byName = code !== 'OTHER' ? here : exact.length ? exact : here.filter((r) => sameCharge(r.name ?? '', charge));
    if (!byName.length) return undefined;
    const sized = equipment ? byName.filter((r) => normEquipment(r.equipment) === equipment) : [];
    const use = sized.length ? sized : byName.filter((r) => !normEquipment(r.equipment));
    const first = use[0];
    if (!first || first.rate == null || use.some((r) => r.rate !== first.rate || r.per !== first.per || r.ccy !== first.ccy) || !['container', 'trip', 'shipment', 'kg', 'tonne', ''].includes(first.per)) return 'many';
    return first;
  };
  const versionAt = (list: RateCard[] | undefined, t: number) => list?.filter((c) => c.validFrom <= t && t <= c.validTo).sort((a, b) => b.version - a.version)[0];

  // ---- shipments, one per reference, with a leg for each carrier that billed it ----
  const byRef = new Map<string, ProspectLine[]>();
  for (const l of pack.lines) if (l.ref.trim() && l.code !== 'TAX') byRef.set(refKey(l.ref), [...(byRef.get(refKey(l.ref)) ?? []), l]);
  const exportBy = new Map<string, ProspectLeg[]>();
  for (const g of pack.legs) exportBy.set(refKey(g.ref), [...(exportBy.get(refKey(g.ref)) ?? []), g]);
  const shipments = new Map<string, ShipmentState>();
  const loads = new Map<string, LoadState>();
  const allExported = new Set<string>();
  const gateOuts = new Map<string, number>(); // only explicit gate-out dates from the imported shipment export
  /** legs whose bill names no equipment, held to the only one the agreement has: a question, never a claim */
  const assumed = new Set<string>();
  for (const [rk, lines] of byRef) {
    const legsIn: LegIn[] = [];
    const exp = (exportBy.get(rk) ?? []).slice().sort((a, b) => (a.pickup ?? a.discharged ?? a.delivered ?? 0) - (b.pickup ?? b.discharged ?? b.delivered ?? 0) || a.row - b.row);
    for (const g of exp) {
      const theirs = lines.filter((l) => carrierKey(l.carrier) === carrierKey(g.carrier));
      const b = theirs.find((l) => l.code === 'BASE') ?? theirs[0];
      const from = g.origin ?? b?.origin ?? '';
      const to = g.destination ?? b?.destination ?? '';
      const card = cardFor(g.carrier, from, to)?.[0];
      legsIn.push({ carrier: g.carrier, from, to, mode: g.mode ?? b?.mode ?? card?.mode ?? inferMode(undefined, g.equipment ?? b?.equipment), equipment: normEquipment(g.equipment ?? b?.equipment), start: g.pickup ?? b?.serviceDate ?? b?.date ?? now, qty: (g.mode ?? b?.mode) === 'warehouse' ? (b?.qty ?? g.count) : (g.count ?? b?.qty), pickup: g.pickup, discharged: g.discharged, gateOut: g.gateOut, delivered: g.delivered, exported: true });
    }
    // carriers that billed the reference but are not in the export: a leg from their own lines
    const carriers = [...new Set(lines.slice().sort((a, b) => (a.serviceDate ?? a.date) - (b.serviceDate ?? b.date)).map((l) => carrierKey(l.carrier)))];
    for (const ck of carriers) {
      if (legsIn.some((x) => carrierKey(x.carrier) === ck)) continue;
      const theirs = lines.filter((l) => carrierKey(l.carrier) === ck);
      const b = theirs.find((l) => l.code === 'BASE') ?? theirs[0];
      const card = cardFor(b.carrier, b.origin, b.destination)?.[0];
      legsIn.push({ carrier: b.carrier, from: b.origin, to: b.destination, mode: b.mode ?? card?.mode ?? inferMode(undefined, b.equipment, card?.basis === 'kg' ? 'kg' : undefined), equipment: normEquipment(b.equipment), start: Math.min(...theirs.map((l) => l.serviceDate ?? l.date)), qty: b.qty, exported: false });
    }
    if (exp.length && legsIn.every((x) => x.exported)) allExported.add(rk);
    const sid = `ps:${rk}`;
    for (const x of legsIn) {
      if (x.equipment) continue;
      const sizes = Object.keys(versionAt(cardFor(x.carrier, x.from, x.to), x.start)?.base ?? {});
      if (sizes.length !== 1 || sizes[0] === '*') continue;
      x.equipment = sizes[0];
      assumed.add(`${sid}|${carrierKey(x.carrier)}`);
    }
    const ref = lines[0].ref.trim();
    const weight = exp.find((g) => g.weightKg)?.weightKg ?? lines.find((l) => l.weightKg)?.weightKg ?? lines.find((l) => l.code === 'BASE' && l.qty && (l.mode ?? cardFor(l.carrier, l.origin, l.destination)?.[0]?.mode) === 'air')?.qty ?? 0;
    const legs: LegState[] = legsIn.map((x, i) => {
      const codes = MS[x.mode] ?? MS.road;
      const acts: (number | undefined)[] = x.mode === 'ocean' || x.mode === 'air' ? [x.pickup, x.discharged, x.gateOut ?? x.delivered] : [x.pickup, x.delivered];
      const from = placeKey(x.from);
      const to = placeKey(x.to);
      return {
        seq: i + 1,
        mode: x.mode,
        partyId: carrierKey(x.carrier),
        from,
        to,
        details: { equipment: x.equipment || undefined, pallets: x.mode === 'warehouse' ? (x.qty ?? 1) : undefined },
        milestones: codes.map((code, j) => ({ code, plannedAt: x.start, locationId: j === 0 ? from : to, ...(acts[j] != null ? { act: acts[j] } : {}) })),
        status: acts[acts.length - 1] != null ? 'done' : 'active',
      };
    });
    legsIn.forEach((x, i) => { if (x.mode === 'ocean' && x.gateOut != null) gateOuts.set(sid + ':' + (i + 1), x.gateOut); });
    const last = legsIn[legsIn.length - 1];
    const first = legsIn[0];
    // the units a card per container or per trip multiplies by: the export's count, else the first such line's quantity
    const unitLine = lines.find((l) => l.code === 'BASE' && carrierKey(l.carrier) === carrierKey(first.carrier));
    const count = Math.max(1, Math.round(exp[0]?.count ?? (first.mode === 'ocean' || first.mode === 'road' ? (unitLine?.qty ?? 1) : 1)));
    const delivered = last.exported ? last.delivered : undefined;
    const podKnown = exp.find((g) => carrierKey(g.carrier) === carrierKey(last.carrier))?.pod;
    shipments.set(sid, {
      id: sid,
      plan: { ref, clientId: 'prospect', origin: legs[0].from, destination: legs[legs.length - 1].to, incoterm: '', refs: {}, legs: legs.map(({ status: _s, ...l }) => ({ ...l, milestones: l.milestones.map((m) => ({ code: m.code, plannedAt: m.plannedAt, locationId: m.locationId })) })), weightKg: weight, pieces: 0 },
      createdAt: first.start,
      legs,
      status: delivered ? 'Delivered' : 'In transit',
      currentLeg: legs.length,
      plannedEta: last.start,
      predictedEta: last.start,
      ...(delivered ? { actualDelivery: delivered } : {}),
      driftH: 0,
      lastEventAt: last.start,
      modes: legs.map((l) => l.mode),
      events: [],
      disruptions: [],
      podUploaded: podKnown ?? true,
    });
    loads.set(`pl:${rk}`, { id: `pl:${rk}`, ref, clientId: 'prospect', orderIds: [], equipment: { mode: first.mode, type: first.equipment || '*', count, utilVol: 0, utilWt: 0, label: '' }, legs: [], weightKg: weight, volumeCbm: 0, shipmentId: sid } as unknown as LoadState);
  }

  // ---- invoices: a second currency on one invoice is kept apart ----
  const { groups, repeatedRow } = billsOf(pack.lines as Placed[], rowsEach);
  const ordered = [...groups.values()].sort((a, b) => a.date - b.date || a.lines[0].row - b.lines[0].row);
  const ccysOf = new Map<string, Ccy[]>();
  for (const g of ordered) {
    const k = `${carrierKey(g.carrier)}|${refKey(g.number)}|${Math.floor(g.date / D)}`;
    ccysOf.set(k, [...new Set([...(ccysOf.get(k) ?? []), g.ccy])]);
  }
  const events: KernelEvent[] = [];
  let seq = 0;
  const base = (agg: string) => ({ id: `prospect:${hash(`${agg}:${seq}`)}:${seq}`, aggregateId: agg, shipmentId: agg, occurredAt: seq, recordedAt: ++seq, source: 'manual' as const, actor: 'prospect' });
  for (const c of cards) events.push({ ...base(c.id), type: 'RATECARD_PUBLISHED', card: c } as KernelEvent);
  const lineOf = new Map<string, Placed>(); // invoice id | n -> row
  const groupOf = new Map<string, Group>();
  for (const g of ordered) {
    const k = `${carrierKey(g.carrier)}|${refKey(g.number)}|${Math.floor(g.date / D)}`;
    const split = (ccysOf.get(k) ?? []).length > 1 && ccysOf.get(k)![0] !== g.ccy;
    const id = `PI${hash(g.key).slice(0, 10).toUpperCase()}`;
    const lines: InvoiceLine[] = g.lines.map((l, i) => ({ n: i + 1, code: l.code, description: l.charge, ref: l.code === 'TAX' && !l.ref.trim() ? '' : l.ref.trim(), amount: l.amount }));
    g.lines.forEach((l, i) => lineOf.set(`${id}|${i + 1}`, l));
    groupOf.set(id, g);
    const inv: Invoice = { id, partyId: carrierKey(g.carrier), number: split ? `${g.number} (${g.ccy})` : g.number, date: g.date, ccy: g.ccy, lines, total: +lines.reduce((a, x) => a + x.amount, 0).toFixed(2) };
    events.push({ ...base(id), type: 'INVOICE_RECEIVED', invoice: inv } as KernelEvent);
  }

  // ---- the freight audit's own match ----
  const projected = projectAudit(events, shipments, loads, undefined, false, gateOuts);
  const matched = matchInvoices(projected, { party: (id) => parties.get(id) });

  // ---- what each line came to ----
  const findings: Finding[] = [];
  const queries: Query[] = [];
  const unchecked: Unchecked[] = [];
  let checkedInr = 0;
  let checkedLines = 0;
  let underLines = 0;
  let pricedLines = 0; // held to an agreed price, whatever came of it
  const on = { prices: new Set<string>(), tax: new Set<string>(), totals: new Set<string>(), sums: new Set<string>(), weights: new Set<string>() };
  /** freight against its agreed rate, by carrier: how many times the rate each line was billed at */
  const times = new Map<string, number[]>();
  let freightLines = 0;
  let freightWithRate = 0;
  // charges with no code of their own, by carrier and shipment, with when their invoice came
  const uncoded = new Map<string, { charge: string; at: number }[]>();
  for (const inv of matched.invoices) for (const m of inv.matches) if (m.code === 'OTHER' && m.shipmentId && !inv.duplicateOf) uncoded.set(`${inv.partyId}|${m.shipmentId}`, [...(uncoded.get(`${inv.partyId}|${m.shipmentId}`) ?? []), { charge: m.description, at: inv.receivedAt }]);
  const flaggedLines = new Set<string>();
  const taxed = pack.lines.some((l) => l.code === 'TAX');
  const nameOf = (id: string) => parties.get(id)?.name ?? id;
  const inr = (v: number, c: Ccy) => toInr(v, c);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  // a total above its lines by a usual tax, where the file shows none on the bill, is the tax and not a mistake
  const shown = (g: Group) => g.lines.find((l) => l.total != null)?.total;
  const over = (g: Group) => (shown(g) ?? 0) - g.lines.reduce((a, l) => a + l.amount, 0);
  const hidesTax = (g: Group) => g.ccy === 'INR' && !g.lines.some((l) => l.code === 'TAX') && over(g) > 1.5 && !!gstWay([...g.lines, { code: 'TAX', amount: over(g) }], g.date, 1.5);
  const priced = [...groupOf.values()].filter((g) => shown(g) != null && Math.abs(over(g)) > 1.5);
  const taxInTotals = !pack.lines.some((l) => l.code === 'TAX') && priced.filter(hidesTax).length * 2 > priced.length;
  // quantity times rate is held against the amount only where it gives the amount on most rows that have both
  const sums = pack.lines.filter((l) => l.code !== 'TAX' && l.qty && l.unitRate && l.amount > 0);
  const gives = (l: ProspectLine) => Math.abs(l.qty! * l.unitRate! - l.amount) <= Math.max(1, l.amount * 0.005);
  const sumsHold = sums.length === 1 || sums.filter(gives).length * 2 >= sums.length;
  // weight times rate, per kg or per tonne, where that gives the amount on nearly every row
  const heavy = pack.lines.filter((l) => l.code !== 'TAX' && l.weightKg && l.unitRate && l.amount > 0 && !(sumsHold && l.qty));
  const byWeight = [{ per: 1, unit: 'kg' }, { per: 1000, unit: 'tonnes' }].find(({ per }) => { const k = heavy.filter((l) => Math.abs((l.weightKg! / per) * l.unitRate! - l.amount) <= Math.max(1, l.amount * 0.005)).length; return k > 3 && k * 5 >= heavy.length * 4; });
  const middle = byWeight ? heavy.map((l) => (l.weightKg! / byWeight.per) * l.unitRate!).sort((a, b) => a - b)[heavy.length >> 1] : 0;
  const overWeight = (l: ProspectLine, amount: number, add: (kind: FindingKind, recoverable: number, evidence: string, expected?: number) => void, ask: (kind: Query['kind'], amount: number, why: string) => void) => {
    if (!byWeight || !heavy.includes(l)) return false;
    on.weights.add(billKey(l));
    const weight = l.weightKg! / byWeight.per, worked = weight * l.unitRate!, over = amount - worked;
    if (over <= Math.max(1, worked * 0.005) || (!taxed && GST_RATES.some((p) => Math.abs((over / worked) * 100 - p) < 0.06))) return false;
    // one amount on several light loads is the carrier's minimum
    if (worked < middle && heavy.some((x) => x !== l && Math.abs(x.amount - amount) < 0.01 && x.weightKg !== l.weightKg && carrierKey(x.carrier) === carrierKey(l.carrier))) return false;
    const why = `${+weight.toFixed(3)} ${byWeight.unit} × ${rateMoney(l.unitRate!, l.ccy)} is ${exactMoney(worked, l.ccy)}; the line says ${exactMoney(amount, l.ccy)}`;
    if (worked < middle || over > worked) {
      ask('own-sum', over, `${why}. Is there a minimum charge, or is the weight charged another one?`);
      return false;
    }
    checkedLines++;
    checkedInr += toInr(amount, l.ccy);
    add('arithmetic', over, why, worked);
    return true;
  };
  const overSum = (l: ProspectLine, amount: number, add: (kind: FindingKind, recoverable: number, evidence: string, expected?: number) => void) => {
    if (!sumsHold || !l.qty || !l.unitRate) return false;
    on.sums.add(billKey(l));
    const worked = l.qty * l.unitRate, over = amount - worked;
    // a usual tax on top is tax the file does not show, and more than twice the sum is another quantity or another rate
    if (over > worked || over <= Math.max(1, Math.abs(worked) * 0.005) || (!taxed && GST_RATES.some((p) => Math.abs((over / worked) * 100 - p) < 0.06))) return false;
    checkedLines++;
    checkedInr += toInr(amount, l.ccy);
    add('arithmetic', over, `${l.qty.toLocaleString('en-IN')} × ${rateMoney(l.unitRate, l.ccy)} is ${exactMoney(worked, l.ccy)}; the line says ${exactMoney(amount, l.ccy)}`, worked);
    return true;
  };
  // how many bills under reverse charge carry tax, and how many don't
  const asideTax = { with: 0, without: 0 };
  for (const g of groupOf.values()) if (g.lines.some((l) => l.reverseCharge)) asideTax[g.lines.some((l) => l.code === 'TAX' && l.amount > 0) ? 'with' : 'without']++;
  for (const inv of matched.invoices) {
    const g = groupOf.get(inv.id)!;
    const seen = new Map<string, number>(); // identical lines on one invoice
    // one amount a bill does not say that the charges are the same: that stays a question
    const again = inv.repeatOf && !g.lines.some((l) => l.charge === NOT_SPLIT) ? inv.repeatOf : undefined;
    if ((inv.duplicateOf || again) && inv.total > 0) {
      // one finding for the whole bill, with its tax: what would be paid twice, never more than the bill, and nothing in it counted again
      const first = groupOf.get((inv.duplicateOf ?? again)!)!;
      const rows = [...new Set(g.lines.map((l) => l.row))];
      for (const m of inv.matches) flaggedLines.add(`${inv.id}|${m.n}`);
      checkedLines += inv.matches.length;
      checkedInr += inr(inv.total, inv.ccy);
      const same = `Invoice number ${g.number} from ${g.carrier.trim()} was already received`;
      const evidence = again
        ? `Already billed on invoice ${first.number}: every charge${g.lines.some((l) => l.code === 'TAX') ? ' and the tax' : ''} is the same`
        : g.again ? `${same}: the same bill is in the file twice, at row ${first.lines[0].row} and row ${rows[0]}` : `${same}${dupDate(matched.invoices, inv.duplicateOf!)}`;
      findings.push({ id: `${inv.id}:bill:duplicate`, kind: 'duplicate', basis: 'contract', carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref: [...new Set(g.lines.map(refOf).filter(Boolean))].slice(0, 3).join(', '), row: rows[0], rows, charge: 'The whole bill', ccy: inv.ccy, billed: inv.total, recoverable: inv.total, recoverableInr: Math.round(inr(inv.total, inv.ccy)), evidence });
      continue;
    }
    // duty and other sums passed on carry no tax: it is held to the charges that do
    const atCost = g.lines.some((l) => l.atCost) && !!gstWay(g.lines.filter((l) => !l.atCost), inv.date);
    for (const found of inv.matches) {
      let m: LineMatch = atCost && found.code === 'TAX' && found.status !== 'duplicate' ? { ...found, status: 'ok', expected: found.amount, variance: 0 } : found;
      const pl = lineOf.get(`${inv.id}|${m.n}`)!;
      const common = { carrier: g.carrier.trim(), invoice: g.number, ref: refOf(pl), row: pl.row, charge: pl.charge, ccy: inv.ccy };
      const plain = (text: string) => {
        const since = card && (cardFor(pl.carrier, pl.origin, pl.destination)?.length ?? 0) > 1 && card.validFrom ? ` from ${dayText(card.validFrom)}` : '';
        // a tonne rate is held per kg inside, and shown as it was given
        const tonne = m.code === 'BASE' && card?.basis === 'kg' ? listed.find((r) => r.code === 'BASE' && r.per === 'tonne' && carrierKey(r.carrier) === card.partyId && placeKey(r.origin) === card.from && placeKey(r.destination) === card.to && (r.validFrom ?? 0) === card.validFrom && (!r.equipment || normEquipment(r.equipment) === String(carried?.details.equipment ?? ''))) : undefined;
        const kg = m.shipmentId ? (shipments.get(m.shipmentId)?.plan.weightKg ?? 0) : 0;
        const row = card && m.code !== 'BASE' && m.code !== 'TAX' ? rateFor(card, m.code, pl.charge, String(carried?.details.equipment ?? '')) : undefined;
        return text
          .replace(/Rate card v\d+: [^×.]*(?:\.\d+)?[^×.]* per kg × [\d,.]*\d/, (all) => (tonne ? `Rate card v0: ${rateMoney(tonne.rate!, tonne.ccy)} per tonne × ${(kg / 1000).toLocaleString('en-IN')}` : all))
          .replace(/(Rate card v\d+: \S+) per (?:shipment|container)\b/, (all, head: string) => (row && row !== 'many' && m.code !== 'BASE' ? `${head}${row.given ? ` per ${row.given}` : ''}` : all))
          .replace(/Rate card v\d+:/, `Agreed rate${since}:`)
          .replace(/: rate card v\d+ allows/, ': the agreed rates allow')
          .replace(/Prospect rate sheet v\d+\.\s*/, '');
      };
      const add = (kind: FindingKind, recoverable: number, evidence: string, expected?: number, basis: Finding['basis'] = 'contract') => {
        flaggedLines.add(`${inv.id}|${m.n}`);
        findings.push({ id: `${inv.id}:${m.n}:${kind}`, kind, basis, ...common, date: inv.date, billed: m.amount, ...(expected != null ? { expected: r2(expected) } : {}), recoverable: r2(recoverable), recoverableInr: Math.round(inr(recoverable, inv.ccy)), evidence: plain(evidence) });
      };
      const skip = (reason: string, expected?: number) => unchecked.push({ ...common, amount: m.amount, amountInr: Math.round(inr(m.amount, inv.ccy)), reason, ...(expected != null ? { expected: r2(expected) } : {}) });
      const carried = m.shipmentId ? shipments.get(m.shipmentId)?.legs.find((l) => l.partyId === inv.partyId) : undefined;
      const card = versionAt(cardFor(pl.carrier, pl.origin, pl.destination), carried?.milestones[0]?.act ?? carried?.milestones[0]?.plannedAt ?? pl.serviceDate ?? pl.date);
      const floor = floorOf(card, m.code, pl.charge, String(carried?.details.equipment ?? ''), loads.get(`pl:${refKey(pl.ref)}`)?.equipment.count ?? 1, inv.ccy);
      const ask = (kind: Query['kind'], amount: number, why: string) => queries.push({ id: `${inv.id}:${m.n}:${kind}`, kind, carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref: refOf(pl), row: pl.row, ccy: inv.ccy, amount: r2(amount), amountInr: Math.round(inr(amount, inv.ccy)), why });
      const equipment = String(carried?.details.equipment ?? '');
      const noRoute = !(pl.origin && pl.destination);
      if (pl.code === 'BASE' && !inv.duplicateOf && !noRoute) {
        freightLines++;
        if (card) freightWithRate++;
      }
      // a charge with no code of its own, or one priced by equipment: held to the agreement's own row for it
      if (pl.charge !== NOT_SPLIT && m.shipmentId && carried && card && m.amount > 0 && !inv.duplicateOf && m.code !== 'BASE' && m.code !== 'TAX') {
        const before = (uncoded.get(`${inv.partyId}|${m.shipmentId}`) ?? []).filter((x) => x.at < inv.receivedAt);
        // two charges without a code are the same charge only when their names say so
        const again = m.status === 'duplicate' && (m.code !== 'OTHER' || before.some((x) => sameCharge(x.charge, pl.charge) || nameKey(x.charge) === nameKey(pl.charge)));
        const own = rateFor(card, m.code, pl.charge, equipment);
        const row = m.code === 'OTHER' || (own && own !== 'many' && !own.given && (loads.get(`pl:${refKey(pl.ref)}`)?.equipment.count ?? 1) > 1) || (openOf.get(card) ?? []).some((o) => o.code === m.code && !o.unit) ? rateFor(card, m.code, pl.charge, equipment) : undefined;
        if (!again && row && row !== 'many') {
          const count = loads.get(`pl:${refKey(pl.ref)}`)?.equipment.count ?? 1;
          const kg = shipments.get(m.shipmentId)?.plan.weightKg ?? 0;
          if ((row.per === 'kg' || row.per === 'tonne') && !kg) {
            skip('The rate is by weight and the line gives no weight');
            continue;
          }
          // a price with no unit may be for each container: the carrier gets the larger reading
          const each = !row.given && row.per !== 'kg' && row.per !== 'tonne' && m.amount > conv(row.rate!, row.ccy, inv.ccy) + 1;
          const units = each ? count : row.per === 'kg' ? kg : row.per === 'tonne' ? kg / 1000 : row.per === 'container' || row.per === 'trip' ? count : 1;
          const due = conv(row.rate! * units, row.ccy, inv.ccy);
          const over = m.amount - due;
          const slack = Math.max(conv(toleranceFor(m.code, inr(due, inv.ccy)), 'INR', inv.ccy), 0.5);
          m = { ...m, status: Math.abs(over) <= slack ? 'ok' : over > 0 ? 'over' : 'under', expected: due, variance: over, why: `The agreement has “${row.name ?? CHARGE_LABEL[m.code]}” at ${rateMoney(row.rate!, row.ccy)}${row.given ? ` per ${row.given}` : ''}${units !== 1 ? ` × ${units.toLocaleString('en-IN')}` : ''}` };
        } else if (!again && m.status === 'no-evidence' && !row && !(rowsOf.get(`${card.id}|${card.validFrom}|${card.validTo}`) ?? []).some((r) => r.code === m.code || r.name === ANY_CHARGE)) {
          // no dates would settle it: the agreement has no such charge at all
          m = { ...m, status: 'unexpected', expected: 0, variance: m.amount, why: `The agreement has no ${CHARGE_LABEL[m.code].toLowerCase()}` };
        } else if (!again && m.code === 'OTHER') m = { ...m, status: 'unexpected', expected: 0, variance: m.amount, why: `The agreement has no “${pl.charge}”` };
      }
      // the same line twice on one invoice (same reference, charge and amount): the second is billed twice
      // with no reference, two equal rows on a bill may be two trips; they are one bill twice only in a file with a row a bill
      const sameKey = `${pl.noRef ? (repeatedRow(pl) ? '' : pl.row) : refKey(pl.ref)}|${m.code}|${pl.charge.toLowerCase()}|${m.amount}`;
      const firstN = seen.get(sameKey);
      if (firstN != null && m.amount > 0 && m.code !== 'TAX' && m.status !== 'duplicate') {
        checkedLines++;
        checkedInr += inr(m.amount, inv.ccy);
        add('duplicate', m.amount, `The same line (${[refOf(pl), pl.charge, money(m.amount, inv.ccy)].filter(Boolean).join(', ')}) appears twice on invoice ${g.number}; the first is row ${lineOf.get(`${inv.id}|${firstN}`)!.row}. Only this line is repeated, so the amount is before tax`);
        continue;
      }
      if (firstN == null) seen.set(sameKey, m.n);
      if (pl.charge === NOT_SPLIT && !inv.duplicateOf) {
        if (!overSum(pl, m.amount, add) && !overWeight(pl, m.amount, add, ask) && m.amount > 0) skip(BILL_ONLY);
        continue;
      }
      if (noRoute && m.code !== 'TAX' && !inv.duplicateOf && m.amount > 0) {
        // no price to hold it to, but its own sum can still be wrong
        if (!overSum(pl, m.amount, add) && !overWeight(pl, m.amount, add, ask)) skip(NO_ROUTE);
        continue;
      }
      // a charge with no agreed price is still held to its own sum
      if (m.code !== 'TAX' && m.amount > 0 && m.expected == null && m.status !== 'duplicate' && (overSum(pl, m.amount, add) || overWeight(pl, m.amount, add, ask))) continue;
      if (refsIn(pl.ref) > 1 && pl.qty == null && m.code !== 'TAX' && m.status !== 'duplicate') {
        skip(`One amount covers ${refsIn(pl.ref)} references, so it can’t be held to one rate`);
        continue;
      }
      // a base rate the audit cannot price: no rate card in force on the date, no rate for the equipment, no weight for a rate by the kg
      if (m.code === 'BASE' && m.status !== 'duplicate') {
        const list = cardFor(pl.carrier, pl.origin, pl.destination);
        const leg = m.shipmentId ? shipments.get(m.shipmentId)?.legs.find((l) => l.partyId === inv.partyId) : undefined;
        const t = leg?.milestones[0]?.act ?? leg?.milestones[0]?.plannedAt ?? pl.serviceDate ?? pl.date;
        const v = versionAt(list, t);
        const eq = String(leg?.details.equipment ?? '');
        if (list?.length && !v) {
          skip(`No rate card for ${pl.carrier.trim()} on this lane was in force on ${dayText(t)}`);
          continue;
        }
        const steps = (v && openOf.get(v) ? openOf.get(v)! : []).filter((o) => o.code === 'BASE');
        if (steps.some((o) => o.equipment === eq) || (!(eq && v && eq in v.base) && steps.some((o) => !o.equipment))) {
          const unit = steps.find((o) => o.unit)?.unit;
          skip(unit ? unpriced(unit) : NO_SINGLE_RATE);
          continue;
        }
        if (v && !(eq && eq in v.base) && !('*' in v.base) && !(eq === 'LCL' && 'LCL' in v.base)) {
          const sizes = Object.keys(v.base).length;
          skip(!eq && sizes > 1 ? `The bill doesn’t say which vehicle or container, and the agreement has ${sizes} rates for this lane` : sizes ? `The rate card has no rate for ${pl.equipment ?? 'this equipment'} (it has ${Object.keys(v.base).join(', ')})` : 'The rate card has no base rate for this lane');
          continue;
        }
        if (v && v.basis === 'kg' && !(shipments.get(m.shipmentId!)?.plan.weightKg ?? 0)) {
          skip('The rate is by the kg and the line gives no weight');
          continue;
        }
      }
      // nothing is claimed on a charge the contract allows without one amount to hold it to
      if ((m.status === 'over' || m.status === 'included' || m.status === 'unexpected') && m.code !== 'TAX' && m.shipmentId && allowsOpen(card, m, pl.charge, m.status !== 'unexpected')) {
        const unit = (openOf.get(card!) ?? []).find((o) => o.code === m.code && o.unit && (o.code !== 'OTHER' || sameCharge(o.name, pl.charge)))?.unit;
        const own = rateFor(card!, m.code, pl.charge, equipment);
        if (!own || own === 'many' || m.expected == null || m.status === 'unexpected') {
          skip(unit ? unpriced(unit) : NO_SINGLE_AMOUNT);
          continue;
        }
      }
      if (m.code !== 'TAX' && m.expected != null && m.amount > 0 && m.status !== 'no-evidence' && m.status !== 'duplicate') {
        pricedLines++;
        on.prices.add(inv.id);
      }
      if (m.code === 'TAX' && inv.ccy === 'INR' && inv.total > 0 && m.status !== 'duplicate' && !/^No freight/.test(m.why)) on.tax.add(inv.id);
      if (m.code === 'BASE' && m.expected && m.amount > 0) times.set(g.carrier.trim(), [...(times.get(g.carrier.trim()) ?? []), m.amount / m.expected]);
      if (m.status === 'unexpected' && m.code !== 'TAX' && (pl.atCost || !hasNoBasis(pl.carrier))) {
        skip(`${NOT_MENTIONED} “${pl.charge.trim()}”`);
        continue;
      }
      switch (m.status) {
        case 'duplicate':
          checkedLines++;
          checkedInr += inr(m.amount, inv.ccy);
          add('duplicate', m.amount, `${m.why}. The rest of the two bills differs, so this is the line alone, before tax`);
          break;
        case 'over':
        case 'included': {
          if (m.code !== 'TAX' && floor == null) {
            skip(MINIMUM_UNKNOWN, m.expected ?? 0);
            break;
          }
          checkedLines++;
          checkedInr += inr(m.amount, inv.ccy);
          const kind: FindingKind = m.code === 'TAX' ? 'gst' : m.code === 'BASE' ? 'rate' : m.code === 'DEMURRAGE' || m.code === 'STORAGE' ? 'time' : 'surcharge';
          const least = m.code === 'TAX' ? 0 : (floor ?? 0);
          if (least > (m.expected ?? 0)) {
            // the contract supports the larger of the two, with the audit's own tolerance on it
            const above = m.amount - least;
            if (above > conv(toleranceFor(m.code, inr(least, inv.ccy)), 'INR', inv.ccy)) add(kind, above, `${m.why}, which is ${money(m.expected ?? 0, inv.ccy)}; the minimum charge is ${money(least, inv.ccy)}. Billed ${money(m.amount, inv.ccy)}, the contract supports ${money(least, inv.ccy)}`, least);
            break;
          }
          // no tax anywhere in the file, and exactly the rate with a usual tax on it: the amount may hold the tax
          const withTax = kind === 'rate' && inv.ccy === 'INR' && !taxed && !parties.get(inv.partyId)?.reverseCharge && m.expected ? gstRatesOn(inv.date).find((p) => Math.abs(m.amount / m.expected! - 1 - p / 100) < 0.0005) : undefined;
          if (withTax) {
            ask('rate', m.variance, `Billed ${exactMoney(m.amount, inv.ccy)}, which is the agreed ${exactMoney(m.expected ?? 0, inv.ccy)} with ${withTax}% on it. The file shows no tax: does the amount include GST?`);
            break;
          }
          if (kind === 'rate' && assumed.has(`${m.shipmentId}|${inv.partyId}`)) {
            ask('rate', m.variance, `Billed ${exactMoney(m.amount, inv.ccy)}. The bill doesn’t say which vehicle or container it was. ${g.carrier.trim()} has one rate for this lane, ${exactMoney(m.expected ?? 0, inv.ccy)} for ${sizeName(listed, card, equipment)}: was it that one?`);
            break;
          }
          add(kind, Math.max(0, m.variance), `${m.why}. Billed ${money(m.amount, inv.ccy)}, the contract supports ${money(m.expected ?? 0, inv.ccy)}${kind === 'rate' ? '. Was a special price agreed for this load?' : ''}`, m.expected);
          break;
        }
        case 'unexpected':
          checkedLines++;
          checkedInr += inr(m.amount, inv.ccy);
          if (m.code === 'TAX') add('gst', Math.max(0, m.variance), m.why, 0);
          else add('nobasis', Math.max(0, m.variance), m.why, 0, 'ratesheet');
          break;
        case 'no-evidence':
          if (m.code === 'TAX') {
            checkedLines++;
            checkedInr += inr(m.amount, inv.ccy);
            ask('gst', Math.abs(m.variance), m.why);
            break;
          }
          skip(noEvidenceReason(m, pl, cardFor(pl.carrier, pl.origin, pl.destination)?.[0]));
          break;
        case 'unmatched':
          skip('No shipment reference on the line');
          break;
        case 'pass':
          if (inv.ccy !== 'INR' && m.code === 'TAX') {
            skip('Tax on a foreign currency invoice is not GST and is not checked');
            break;
          }
          checkedLines++;
          checkedInr += inr(m.amount, inv.ccy);
          break;
        case 'under':
          underLines++;
          checkedLines++;
          checkedInr += inr(m.amount, inv.ccy);
          break;
        default:
          checkedLines++;
          checkedInr += inr(m.amount, inv.ccy);
      }
      // a line's own arithmetic: quantity times unit rate, where both are given and the line has no other finding
      if (sumsHold && pl.unitRate != null && pl.qty != null && m.code !== 'TAX') on.sums.add(billKey(pl));
      if (sumsHold && pl.unitRate != null && pl.qty != null && !flaggedLines.has(`${inv.id}|${m.n}`) && m.status !== 'no-evidence' && m.status !== 'unmatched') {
        const worked = pl.unitRate * pl.qty;
        const should = Math.max(worked, floor ?? 0);
        const diff = m.amount - should;
        const off = diff > Math.max(1, Math.abs(should) * 0.005);
        if (off && floor == null) {
          // it was counted as checked above; the minimum takes that back
          checkedLines--;
          checkedInr -= inr(m.amount, inv.ccy);
          skip(MINIMUM_UNKNOWN, worked);
        } else if (off && should > worked) add('arithmetic', diff, `${pl.qty.toLocaleString('en-IN')} × ${rateMoney(pl.unitRate, inv.ccy)} is ${exactMoney(worked, inv.ccy)} and the minimum charge is ${exactMoney(should, inv.ccy)}; the line says ${exactMoney(m.amount, inv.ccy)}`, should);
        else if (off) add('arithmetic', diff, `${pl.qty.toLocaleString('en-IN')} × ${rateMoney(pl.unitRate, inv.ccy)} is ${exactMoney(should, inv.ccy)}; the line says ${exactMoney(m.amount, inv.ccy)}`, should);
      }
    }
    // the invoice's own total against its lines
    const stated = g.lines.find((l) => l.total != null)?.total;
    if (stated != null && !inv.duplicateOf && !inv.repeatOf && !taxInTotals && !hidesTax(g)) {
      if (inv.total > 0) on.totals.add(inv.id);
      const sum = g.lines.reduce((a, l) => a + l.amount, 0);
      const diff = totalGap(stated, g.lines, inv.ccy) ?? 0; // the audit's own rule (#1423)
      const column = g.lines.find((l) => l.gap?.column)?.gap?.column;
      if (diff > 0 && column) {
        queries.push({ id: `${inv.id}:total`, kind: 'total', carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref: '', row: g.lines[0].row, ccy: inv.ccy, amount: r2(diff), amountInr: Math.round(inr(diff, inv.ccy)), why: `The total is ${exactMoney(diff, inv.ccy)} more than the charges read, which is what “${column}” holds. Is that a charge?` });
      } else if (diff > 0) {
        findings.push({ id: `${inv.id}:total`, kind: 'arithmetic', basis: 'contract', carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref: '', row: g.lines[0].row, charge: 'Invoice total', ccy: inv.ccy, billed: stated, expected: r2(sum), recoverable: r2(diff), recoverableInr: Math.round(inr(diff, inv.ccy)), evidence: `The invoice total is ${money(stated, inv.ccy)}; its lines add up to ${money(sum, inv.ccy)}` });
      }
    }
    const ofRow = (l: Placed) => { const rows = g.lines.filter((x) => x.row === l.row); return { net: rows.reduce((a, x) => a + (x.code === 'TAX' ? 0 : x.amount), 0), tax: rows.reduce((a, x) => a + (x.code === 'TAX' ? x.amount : 0), 0) }; };
    // less than the heading's rate may be a charge with no tax on it; more is never that
    const said = g.lines.find((l) => { if (!l.taxSaid) return false; const { net, tax } = ofRow(l); if (net > 0) on.tax.add(inv.id); const off = (tax / net) * 100 - l.taxSaid; return net > 0 && Math.abs(tax - (net * l.taxSaid) / 100) > 1.5 && (l.taxSaidAbove ? off : Math.abs(off)) > 0.3; });
    if (said && !inv.duplicateOf && !inv.repeatOf && ![...findings, ...queries].some((x) => x.id.startsWith(`${inv.id}:`) && x.kind === 'gst')) {
      const { net, tax } = ofRow(said);
      const off = Math.abs(tax - (net * said.taxSaid!) / 100);
      queries.push({ id: `${inv.id}:said:gst`, kind: 'gst', carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref: refOf(said), row: said.row, ccy: inv.ccy, amount: r2(off), amountInr: Math.round(inr(off, inv.ccy)), why: `The ${said.taxSaidAbove ? 'heading' : 'row'} names a tax rate of ${said.taxSaid}% and charges ${exactMoney(tax, inv.ccy)}, which is ${+((tax / net) * 100).toFixed(2)}% of ${exactMoney(net, inv.ccy)}. Either may be the right one` });
    }
    // tax on a bill under reverse charge: asked about only where it is in what the bill asks for, not where the books keep it aside
    const billedTax = g.lines.reduce((a, l) => a + (l.code === 'TAX' ? l.amount : 0), 0);
    if (g.lines.some((l) => l.reverseCharge) && billedTax > 1.5 && inv.ccy === 'INR' && !inv.duplicateOf && !inv.repeatOf && (stated != null ? Math.abs(stated - inv.total) <= 1.5 : asideTax.without > asideTax.with * 3) && !queries.some((q) => q.id.startsWith(`${inv.id}:`) && q.kind === 'gst')) queries.push({ id: `${inv.id}:reverse:gst`, kind: 'gst', carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref: '', row: g.lines[0].row, ccy: inv.ccy, amount: r2(billedTax), amountInr: Math.round(billedTax), why: `This is marked as under reverse charge, where you pay the tax to the government yourself, and the bill charges ${exactMoney(billedTax, 'INR')} of GST as well. Paying both would pay the tax twice` });
    for (const l of new Map(g.lines.filter((x) => x.fx).map((x) => [x.row, x])).values()) {
      const { foreign, ccy, rate, rupees } = l.fx!, due = foreign * rate;
      queries.push({ id: `${inv.id}:${l.row}:own-sum`, kind: 'own-sum', carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref: refOf(l), row: l.row, ccy: 'INR', amount: r2(Math.max(0, rupees - due)), amountInr: Math.round(Math.max(0, rupees - due)), why: `${ccy} ${foreign.toLocaleString('en-IN')} at ${rate.toLocaleString('en-IN')} is ${exactMoney(due, 'INR')}; the row says ${exactMoney(rupees, 'INR')}` });
    }
    // holds: only where the prospect's own shipment export gives delivery and proof of delivery
    for (const h of inv.holds) {
      const ref = h.split(':')[0];
      if (!allExported.has(refKey(ref))) continue;
      const row = g.lines.find(l => refKey(l.ref) === refKey(ref))?.row;
      queries.push({ id: `${inv.id}:hold:${hash(h)}`, kind: 'hold', carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref, row, ccy: inv.ccy, amount: 0, amountInr: 0, why: holdText(h) });
    }
  }

  // ---- credit notes entered as a plus, one for each row, whether or not it took its bill with it ----
  for (const l of new Map(allLines.filter((x) => x.plusCredit).reverse().map((x) => [x.row, x])).values()) {
    const rows = allLines.filter((x) => x.row === l.row), sum = exactMoney(Math.abs(rows.reduce((a, x) => a + x.amount, 0)), l.ccy);
    const start = CREDIT_START.exec(l.invoice)?.[0] ?? '';
    const why = l.plusCredit === 'said' ? `This is marked as a credit note of ${sum} but entered as a plus, so it may be added to what is owed and not taken off. It is taken off here`
      : `${l.plusCredit === 'number' ? `The number starts with “${start}”, as a credit note’s does` : 'The row speaks of a credit note'}, and ${sum} is entered as a plus. If it is one, it comes off what is owed. It is counted as a bill here`;
    queries.push({ id: `row${l.row}:credit`, kind: 'credit', carrier: l.carrier.trim(), invoice: l.invoice.trim(), date: l.date, ref: '', row: l.row, ccy: l.ccy, amount: 0, amountInr: 0, why });
  }

  // ---- totals that hold a tax the file never shows: one that is out of step with nearly all the others ----
  if (taxInTotals) {
    const share = (g: Group) => (over(g) / g.lines.reduce((a, l) => a + l.amount, 0)) * 100;
    const usual = GST_RATES.map((p) => ({ p, k: priced.filter((g) => Math.abs(share(g) - p) < 0.1).length })).sort((a, b) => b.k - a.k)[0];
    if (usual.k > 3 && usual.k * 5 >= priced.length * 4)
      for (const [id, g] of groupOf) {
        const extra = over(g) - ((shown(g) ?? 0) - over(g)) * (usual.p / 100);
        if (!priced.includes(g) || hidesTax(g) || extra <= 1.5) continue;
        const sum = (shown(g) ?? 0) - over(g);
        queries.push({ id: `${id}:total`, kind: 'total', carrier: g.carrier.trim(), invoice: g.number, date: g.date, ref: '', row: g.lines[0].row, ccy: g.ccy, amount: r2(extra), amountInr: Math.round(inr(extra, g.ccy)), why: `The total is ${exactMoney(shown(g)!, g.ccy)} on ${exactMoney(sum, g.ccy)}, ${+share(g).toFixed(2)}% more. On the other bills it is ${usual.p}% more, which would be ${exactMoney(sum * (1 + usual.p / 100), g.ccy)}` });
      }
  }

  // ---- near duplicates: another invoice number from the same carrier for the same references and the same total ----
  const live = matched.invoices.filter((i) => !i.duplicateOf && (!i.repeatOf || groupOf.get(i.id)!.lines.some((l) => l.charge === NOT_SPLIT)));
  // with no references, only the same day, and then only a look with no amount: two equal trips on one day are ordinary
  const blank = (i: (typeof live)[number]) => groupOf.get(i.id)!.lines.every((l) => l.noRef || !l.ref.trim());
  const sig = (i: (typeof live)[number]) => `${i.partyId}|${i.ccy}|${blank(i) ? `on ${Math.floor(i.date / D)}` : [...new Set(i.lines.map((l) => refKey(l.ref)).filter(Boolean))].sort().join(',')}`;
  const bySig = new Map<string, typeof live>();
  for (const i of live) if (i.total > 0) bySig.set(sig(i), [...(bySig.get(sig(i)) ?? []), i]);
  for (const list of bySig.values()) {
    const sorted = list.slice().sort((a, b) => a.date - b.date || groupOf.get(a.id)!.lines[0].row - groupOf.get(b.id)!.lines[0].row);
    for (let j = 1; j < sorted.length; j++) {
      const a = sorted.find((x, k) => k < j && Math.abs(x.total - sorted[j].total) <= Math.max(1, Math.abs(x.total) * 0.005) && sorted[j].date - x.date <= 90 * D);
      if (!a) continue;
      const i = sorted[j];
      if (i.matches.filter((m) => m.code !== 'TAX').every((m) => findings.some((f) => f.id === `${i.id}:${m.n}:duplicate`))) continue; // every line already found billed twice
      const g = groupOf.get(i.id)!;
      const ga = groupOf.get(a.id)!;
      queries.push({ id: `${i.id}:near`, kind: 'near-duplicate', carrier: g.carrier.trim(), invoice: g.number, date: i.date, ref: [...new Set(g.lines.map(refOf).filter(Boolean))].slice(0, 3).join(', '), row: g.lines[0].row, ccy: i.ccy, amount: blank(i) ? 0 : i.total, amountInr: blank(i) ? 0 : Math.round(inr(i.total, i.ccy)), why: blank(i) ? `Same carrier, day and total (${exactMoney(i.total, i.ccy)}) as invoice ${ga.number}. The file has no shipment reference to tell them apart: they may be two trips` : `Same references and the same total (${money(i.total, i.ccy)}) as invoice ${ga.number} of ${dayText(a.date)}, under another number` });
    }
  }

  // ---- one number written two ways: AB/07/0031 and AB-07-31 ----
  const byNumber = new Map<string, typeof live>();
  for (const i of live) if (i.total > 0) byNumber.set(`${i.partyId}|${i.ccy}|${canon(i.number).replace(/ /g, '')}`, [...(byNumber.get(`${i.partyId}|${i.ccy}|${canon(i.number).replace(/ /g, '')}`) ?? []), i]);
  for (const list of byNumber.values()) {
    const sorted = list.slice().sort((a, b) => a.date - b.date || groupOf.get(a.id)!.lines[0].row - groupOf.get(b.id)!.lines[0].row);
    sorted.forEach((i, k) => {
      const a = sorted.slice(0, k).find((x) => refKey(x.number) !== refKey(i.number) && Math.abs(x.total - i.total) <= 1);
      if (!a || i.matches.filter((m) => m.code !== 'TAX').every((m) => findings.some((f) => f.id === `${i.id}:${m.n}:duplicate`))) return;
      // the stronger of two reasons to look at one bill
      for (let q = queries.length - 1; q >= 0; q--) if (queries[q].id === `${i.id}:near`) queries.splice(q, 1);
      const g = groupOf.get(i.id)!;
      queries.push({ id: `${i.id}:two-ways`, kind: 'two-ways', carrier: g.carrier.trim(), invoice: g.number, date: i.date, ref: '', row: g.lines[0].row, ccy: i.ccy, amount: i.total, amountInr: Math.round(inr(i.total, i.ccy)), why: `“${g.number}” and “${groupOf.get(a.id)!.number}” may be one number written two ways, at the same amount (${exactMoney(i.total, i.ccy)})` });
    });
  }

  // ---- does the result look right? A wrong column, unit or currency must never become a claim (#1628) ----
  let held: ProspectReport['held'];
  const hold = (cause: string, fix: string) => {
    held ??= { cause, fix };
  };
  const misread = pack.lines.find((l) => l.misread)?.misread;
  if (misread) hold(misread.cause, misread.fix);
  const noNumber = misread?.field === 'invoice' || misread?.field === 'ref';
  const nLines = (n: number) => `${n.toLocaleString('en-IN')} freight line${n === 1 ? '' : 's'}`;
  const withTotal = [...groupOf.values()].filter((g) => g.lines.some((l) => l.total != null));
  const off = withTotal.filter((g) => g.lines.some((l) => l.gap) && !taxInTotals && !hidesTax(g));
  const extra = off.flatMap((g) => g.lines.flatMap((l) => l.gap?.column ?? []))[0];
  if (off.length && off.length * 2 >= withTotal.length && (extra || off.length > 1))
    hold(`On ${off.length} of ${withTotal.length} bills the charges and tax don’t add up to the bill’s total.${extra ? ` The difference is what “${extra}” holds.` : ''}`, extra ? `Is “${extra}” a charge? If so, rename the column “${extra} charge” and choose the file again.` : 'Is a charge missing from the columns, or is the total another column?');
  for (const [carrier, xs] of times) {
    const high = xs.filter((x) => x >= FAR_FROM_RATE).sort((a, b) => a - b), low = xs.filter((x) => x <= 1 / FAR_FROM_RATE);
    const said = (k: number) => `${carrier}: ${k < xs.length ? `${k} of ${nLines(xs.length)}` : k === 1 ? 'the freight line' : k === 2 ? 'both freight lines' : `all ${nLines(k)}`} ${k === 1 ? 'is' : 'are'} billed at`;
    const mid = high[high.length >> 1];
    if (high.length * 2 > xs.length) hold(`${said(high.length)} about ${mid < 10 ? +mid.toFixed(1) : Math.round(mid)} times the agreed rate.`, 'Is one of the files in another currency or unit, or is the amount a total?');
    else if (low.length * 2 > xs.length) hold(`${said(low.length)} half the agreed rate or less.`, 'Is one of the files in another currency or unit?');
  }
  if (freightLines && !freightWithRate && pack.rates.length) hold(`None of the ${nLines(freightLines)} found a rate for the same carrier and lane.`, 'Are carriers and places written the same way in both files?');
  const noBasis = findings.filter((f) => f.kind === 'nobasis');
  const netInr = pack.lines.reduce((a, l) => a + (l.code === 'TAX' ? 0 : inr(l.amount, l.ccy)), 0);
  const noBasisShare = netInr > 0 ? noBasis.reduce((a, f) => a + f.recoverableInr, 0) / netInr : 0;
  if (noBasisShare >= NO_BASIS_SHARE) {
    // on a few bills one real charge can be a large share: with the freight right and the sums right, it is asked about instead
    const freight = [...times.values()].flat();
    if (matched.invoices.length <= FEW_BILLS && freightLines > 0 && freight.length === freightLines && freight.every((x) => x > 0.9 && x < 1.1) && !off.length) {
      for (const f of noBasis) {
        findings.splice(findings.indexOf(f), 1);
        queries.push({ id: f.id, kind: 'nobasis', carrier: f.carrier, invoice: f.invoice, date: f.date, ref: f.ref, row: f.row, ccy: f.ccy, amount: f.recoverable, amountInr: f.recoverableInr, why: `${f.evidence}. Was it agreed separately?` });
      }
    } else hold(`${Math.round(noBasisShare * 100)}% of the money billed before tax is for charges the rate file doesn’t have.`, 'Is the charge column the right one, and does the rate file list every charge?');
  }
  if (held) {
    // only a bill sent twice stands without the rates: it is listed to check, with no total
    for (const f of findings.splice(0)) if (f.kind === 'duplicate' && !noNumber) queries.push({ id: f.id, kind: 'sent-twice', carrier: f.carrier, invoice: f.invoice, date: f.date, ref: f.ref, row: f.row, ccy: f.ccy, amount: f.billed, amountInr: f.recoverableInr, why: f.evidence });
    for (let i = queries.length - 1; i >= 0; i--) if (queries[i].kind !== 'sent-twice' && queries[i].kind !== 'near-duplicate') queries.splice(i, 1);
    // by a number that is none, no two bills are alike either
    if (noNumber) queries.splice(0);
    flaggedLines.clear();
  }

  // ---- never money on a minus entry ----
  const minus = new Set([...groupOf].filter(([, g]) => g.lines.reduce((a, l) => a + l.amount, 0) <= 0 || g.lines.some((l) => (l.total ?? 0) < 0)).map(([id]) => id));
  const billId = (id: string) => id.split(':')[0];
  for (let i = findings.length - 1; i >= 0; i--) if (minus.has(billId(findings[i].id))) findings.splice(i, 1);
  for (let i = queries.length - 1; i >= 0; i--) if (minus.has(billId(queries[i].id)) && queries[i].kind !== 'credit') queries.splice(i, 1);

  // ---- a bill sent twice is claimed only when nothing in the file argues against it; else it is worth a look, with no amount ----
  const credits = [...groupOf.values()].flatMap((g) => {
    const total = g.lines.reduce((a, l) => a + l.amount, 0);
    return [...(total < 0 ? [{ g, amount: total }] : []), ...g.lines.filter((l) => l.amount < 0).map((l) => ({ g, amount: l.amount }))];
  });
  const fiscalYear = (t: number) => { const d = new Date(t + 5.5 * 3600_000); return d.getUTCFullYear() - (d.getUTCMonth() < 3 ? 1 : 0); };
  const numberKey = (carrier: string, number: string) => `${carrierKey(carrier)}|${canon(number)}`;
  const doubts = new Map<string, string[]>();
  // the minus that took a bill back has done what its words say; any other row of the number still speaks
  const standingRows = new Set(prepared.map((l) => l.row));
  const used = new Set(allLines.filter((l) => l.amount < 0 && !standingRows.has(l.row)).map((l) => l.row));
  const doubtsOn = (l: ProspectLine) => [...(l.doubt ?? []), ...(l.beside ?? []).filter((x) => !used.has(x.row)).map((x) => x.why)];
  for (const l of allLines) if (doubtsOn(l).length && !used.has(l.row)) doubts.set(numberKey(l.carrier, l.invoice), [...(doubts.get(numberKey(l.carrier, l.invoice)) ?? []), ...doubtsOn(l)]);
  const against = (f: Finding): string | undefined => {
    const g = groupOf.get(billId(f.id))!;
    const inv = matched.invoices.find((i) => i.id === billId(f.id))!;
    const before = inv.duplicateOf ?? inv.repeatOf;
    const first = before ? groupOf.get(before) : undefined;
    const sum = (x: Group) => x.lines.reduce((a, l) => a + l.amount, 0), net = (x: Group) => x.lines.reduce((a, l) => a + (l.code === 'TAX' ? 0 : l.amount), 0);
    const sizes = [f.billed, ...(f.id.endsWith(':bill:duplicate') ? [net(g)] : [])];
    const near = (x: number, y: number) => Math.abs(Math.abs(x) - Math.abs(y)) <= Math.abs(y) * 0.05;
    const taken = credits.find((c) => carrierKey(c.g.carrier) === carrierKey(f.carrier) && sizes.some((y) => near(c.amount, y)));
    if (taken) return `${f.carrier} also has a minus entry of about this amount (${exactMoney(taken.amount, taken.g.ccy)}, ${taken.g.number}), which may take one of them back`;
    if (first && inv.duplicateOf && Math.abs(sum(first) - sum(g)) > Math.max(1.5, Math.abs(sum(first)) * 0.005)) return `the number is the same but the amount is not (${exactMoney(sum(first), first.ccy)} before), so this may be a second part or a supplementary bill`;
    if (first && inv.duplicateOf && fiscalYear(first.date) !== fiscalYear(g.date)) return 'the two are in different financial years, and carriers often start their numbers again each April';
    // any row of that number, read or not, standing or taken back
    return [g, ...(first ? [first] : [])].flatMap((x) => doubts.get(numberKey(x.carrier, x.number)) ?? [])[0];
  };
  const repeats = findings.filter((x) => x.kind === 'duplicate');
  // one pair in doubt puts the number in doubt: nothing is claimed on it
  const inDoubt = new Map<string, string>();
  for (const f of repeats) { const why = against(f); if (why && !inDoubt.has(numberKey(f.carrier, f.invoice))) inDoubt.set(numberKey(f.carrier, f.invoice), why); }
  for (const f of repeats) {
    const before = matched.invoices.find((i) => i.id === billId(f.id))?.repeatOf;
    const why = inDoubt.get(numberKey(f.carrier, f.invoice)) ?? (before ? inDoubt.get(numberKey(f.carrier, groupOf.get(before)!.number)) : undefined);
    if (!why) continue;
    findings.splice(findings.indexOf(f), 1);
    queries.push({ id: `${f.id}:look`, kind: 'sent-twice', carrier: f.carrier, invoice: f.invoice, date: f.date, ref: f.ref, row: f.row, ccy: f.ccy, amount: 0, amountInr: 0, why: `${f.evidence.replace(/\.$/, '')}. No amount is given, because ${why}` });
  }

  // ---- one kind of finding on a large part of the bills is more often a column read wrongly than that many mistakes ----
  const odd: Partial<Record<FindingKind, string>> = {
    duplicate: 'Is the column read as the bill number really the bill number?',
    nobasis: 'Is the charge column the right one, and does the rate file list every charge?',
    gst: 'Is the tax read from the right column?',
    arithmetic: 'Are the quantity, the rate and the amount read from the right columns?',
  };
  /** the bills' numbers, as they come in the file */
  const numbersOf = (ids: string[]) => [...new Set([...new Set(ids)].map((id) => groupOf.get(id)!).sort((a, b) => a.lines[0].row - b.lines[0].row).map((g) => g.number))];
  const common: NonNullable<ProspectReport['common']> = [];
  const isTotal = (f: Finding) => f.id.endsWith(':total');
  for (const [kind, totals] of [...(Object.keys(FINDING_LABEL) as FindingKind[]).map((k) => [k, false] as const), ['arithmetic', true] as const]) {
    const of = findings.filter((f) => f.kind === kind && isTotal(f) === totals);
    // a repeat that is only worth a look counts here too: a number on many bills is not a bill number
    const looks = kind === 'duplicate' ? queries.filter((q) => q.id.endsWith(':look')) : [];
    const n = new Set([...of, ...looks].map((f) => billId(f.id))).size;
    const all = matched.invoices.length;
    if (n <= ODD_BILLS || n <= all * (totals ? ODD_TOTALS : ODD_SHARE)) continue;
    if (kind === 'rate' || kind === 'surcharge') {
      // above an agreed price on most bills is what a carrier still on an old rate looks like: the amount stands, and the dates are to be checked
      const by = of.flatMap((f) => (f.expected ? [(f.billed / f.expected - 1) * 100] : [])).sort((a, b) => a - b);
      const mid = by[by.length >> 1] ?? 0;
      const same = by.length > 2 && by.filter((x) => Math.abs(x - mid) <= 0.5).length * 2 > by.length;
      common.push({ kind, bills: n, of: all, ...(same ? { pct: +mid.toFixed(1) } : {}), text: `On ${n.toLocaleString('en-IN')} of ${all.toLocaleString('en-IN')} bills. Check that these rates were in force on those dates.${same ? ` The difference is about ${+mid.toFixed(1)}% on most of them, which points to an old rate or a fuel clause.` : ''}` });
      continue;
    }
    const bills = numbersOf([...of, ...looks].map((f) => billId(f.id)));
    for (const f of of) findings.splice(findings.indexOf(f), 1);
    for (const q of looks) queries.splice(queries.indexOf(q), 1);
    queries.push({ id: `odd:${kind}${totals ? ':total' : ''}`, kind: 'odd', carrier: '', invoice: '', date: Math.max(...pack.lines.map((l) => l.date)), ref: '', ccy: 'INR', amount: 0, amountInr: 0, why: `${totals ? 'A total that is more than the lines' : FINDING_LABEL[kind]} came up on ${n} of ${all} bills, too many to be taken as it stands, so no amount is given for it. ${totals ? 'Do these bills have charges that the file doesn’t show, or is the total another column?' : (odd[kind] ?? 'Are the columns read rightly?')} ${listOf(bills)}`, bills });
  }
  // the same doubt about the tax on a large part of the bills is a doubt about the column
  const taxAsked = queries.filter((q) => q.kind === 'gst');
  const taxBills = new Set(taxAsked.map((q) => billId(q.id)));
  if (taxBills.size > ODD_BILLS && taxBills.size > matched.invoices.length * ODD_SHARE) {
    for (const q of taxAsked) queries.splice(queries.indexOf(q), 1);
    const bills = numbersOf([...taxBills]);
    queries.push({ id: 'odd:gst:asked', kind: 'odd', carrier: '', invoice: '', date: Math.max(...pack.lines.map((l) => l.date)), ref: '', ccy: 'INR', amount: 0, amountInr: 0, why: `The tax looks unusual on ${bills.length} of ${matched.invoices.length} bills, too many to be a mistake on each. Is the tax read from the right column, and is there a second tax column? ${listOf(bills)}`, bills });
  }
  flaggedLines.clear();
  for (const f of findings) for (const inv of matched.invoices) if (f.id.startsWith(`${inv.id}:`)) for (const m of inv.matches) if (f.id.endsWith(':bill:duplicate') || f.id.startsWith(`${inv.id}:${m.n}:`)) flaggedLines.add(`${inv.id}|${m.n}`);

  // our own entry number is new each time: it can show no repeat, unless one is there all the same
  const entry = pack.lines.every((l) => l.entryNumber) && !matched.invoices.some((i) => i.duplicateOf) ? pack.lines[0]?.entryNumber : undefined;
  const noRepeats = entry ? `“${entry}” looks like your own entry number, a new one each time, so a bill sent twice can’t show by it. Add the carrier’s own bill number to look for repeats.` : '';
  const tested = { bills: matched.invoices.filter((i) => i.total > 0).length, prices: on.prices.size, tax: on.tax.size, totals: on.totals.size, sums: on.sums.size, weights: on.weights.size, repeats: !entry && !noNumber };

  // ---- the report ----
  const billedInr = pack.lines.reduce((a, l) => a + inr(l.amount, l.ccy), 0);
  const uncheckedInr = unchecked.reduce((a, u) => a + u.amountInr, 0);
  const byKind = (Object.keys(FINDING_LABEL) as FindingKind[]).map((kind) => {
    const fs = findings.filter((f) => f.kind === kind);
    return { kind, label: FINDING_LABEL[kind], n: fs.length, inr: fs.reduce((a, f) => a + f.recoverableInr, 0) };
  });
  const reasons = new Map<string, { n: number; inr: number }>();
  for (const u of unchecked) {
    const r = reasonGroup(u.reason);
    const x = reasons.get(r) ?? { n: 0, inr: 0 };
    reasons.set(r, { n: x.n + 1, inr: x.inr + u.amountInr });
  }
  const carriers = new Map<string, ProspectReport['byCarrier'][number]>();
  for (const inv of matched.invoices) {
    const name = nameOf(inv.partyId);
    const c = carriers.get(name) ?? { carrier: name, invoices: 0, lines: 0, billedInr: 0, recoverableInr: 0 };
    c.invoices++;
    c.lines += inv.lines.length;
    c.billedInr += inr(inv.total, inv.ccy);
    carriers.set(name, c);
  }
  for (const f of findings) {
    const c = [...carriers.values()].find((x) => carrierKey(x.carrier) === carrierKey(f.carrier));
    if (c) c.recoverableInr += f.recoverableInr;
  }
  const dates = pack.lines.map((l) => l.date);
  const flagged = flaggedLines.size;
  const range = wilson(flagged, checkedLines);
  const recoverableInr = findings.reduce((a, f) => a + f.recoverableInr, 0);
  const near = queries.filter((q) => q.kind === 'near-duplicate');
  return {
    simulated: pack.simulated,
    files: pack.files,
    generatedAt: now,
    period: dates.length ? { from: Math.min(...dates), to: Math.max(...dates) } : null,
    counts: { invoices: matched.invoices.length, lines: pack.lines.length, carriers: carriers.size, shipments: shipments.size, cards: cards.length },
    billedInr: Math.round(billedInr),
    checkedInr: Math.round(checkedInr),
    uncheckedInr: Math.round(uncheckedInr),
    recoverableInr,
    recoverableRateSheetInr: findings.filter((f) => f.basis === 'ratesheet').reduce((a, f) => a + f.recoverableInr, 0),
    byKind,
    findings: findings.sort((a, b) => b.recoverableInr - a.recoverableInr),
    queries,
    queriesInr: held ? 0 : near.reduce((a, q) => a + q.amountInr, 0),
    unchecked,
    uncheckedByReason: [...reasons].map(([reason, x]) => ({ reason: reason === NOT_MENTIONED ? `${reason} ${unnamed(unchecked)}` : reason, ...x })).sort((a, b) => b.inr - a.inr),
    lineErrors: { k: flagged, n: checkedLines, range, text: linesText(flagged, checkedLines, pack.lines.length) },
    ...(held ? { held } : {}),
    ...(common.length ? { common } : {}),
    tested,
    ...(!held && !findings.length && !pricedLines ? { cannotSay: cannotSay(tested, noRepeats) } : {}),
    byCarrier: [...carriers.values()].map((c) => ({ ...c, billedInr: Math.round(c.billedInr) })).sort((a, b) => b.billedInr - a.billedInr),
    ...(routes.length ? { routes } : {}),
    assumptions: assumptions(pack),
    coverage: [
      `${count(pack.lines.length, 'invoice line')} on ${count(matched.invoices.length, 'invoice')} from ${count(carriers.size, 'carrier')}, against ${count(rateRows, 'agreed rate')}${pack.legs.length ? ` and ${count(pack.legs.length, 'row')} of the shipment export` : ''}.`,
      `${were(checkedLines, 'line')} checked against the contract; ${unchecked.length.toLocaleString('en-IN')} could not be, listed with the reason.${underLines ? ` ${were(underLines, 'line')} billed below the contract; nothing is claimed back for ${underLines === 1 ? 'it' : 'them'}.` : ''}`,
      ...common.map((c) => `${FINDING_LABEL[c.kind]}: ${c.text.replace(/^On/, 'on')}`),
      ...(reversed ? [`${reversed === 1 ? '1 entry was' : `${reversed.toLocaleString('en-IN')} entries were`} reversed in the file: ${reversed === 1 ? 'it is' : 'each is'} left out with its reversal.`] : []),
      ...(noRepeats ? [noRepeats] : []),
      ...(taxInTotals ? ['The bill totals hold tax that the file doesn’t show, so the bill totals could not be checked.'] : []),
      ...(routes.length ? [`The route of ${count(routes.length, 'line')} was read from the description, because it is a lane in the rates: ${routes.slice(0, 5).map((x) => `invoice ${x.invoice}, ${x.route}`).join('; ')}${routes.length > 5 ? ` and ${routes.length - 5} more` : ''}.`] : []),
    ],
  };
}

/**
 * No amount to claim when charges without a basis are this share of what was billed before tax, or more. Files read rightly came to 0 to 4%
 * (the made-up files, the sample pack and three outside sets); a list said to be complete that held only freight came to 33%.
 */
export const NO_BASIS_SHARE = 0.15;
/** Freight at this many times the agreed rate, or one part in this many, on most of a carrier's lines is a wrong unit or currency. */
export const FAR_FROM_RATE = 2;
/** Up to this many bills, a share says little about whether the columns are right. */
export const FEW_BILLS = 4;
/** How many prices a rate file gives: one for two sizes is one price. */
export const pricesIn = (rates: readonly ProspectRate[]) => new Set(rates.map((r, i) => r.cell ?? i)).size;
/** What finding nothing means when no price was checked: only what was really tested in this file, and on how many bills. */
function cannotSay(t: NonNullable<ProspectReport['tested']>, noRepeats: string): string {
  const on = (n: number) => (n === t.bills ? (n === 1 ? 'on it' : 'on all of them') : `on ${n.toLocaleString('en-IN')}`);
  const also = [t.tax ? `check the tax ${on(t.tax)}` : '', t.totals ? `add up the total ${on(t.totals)}` : '', t.sums ? `check quantity times rate ${on(t.sums)}` : '', t.weights ? `check weight times rate ${on(t.weights)}` : ''].filter(Boolean);
  const all = also.length > 1 ? `${also.slice(0, -1).join(', ')} and ${also[also.length - 1]}` : also[0];
  if (noRepeats) return `${noRepeats} ${all ? `On ${t.bills === 1 ? 'this bill' : `these ${t.bills.toLocaleString('en-IN')} bills`} we could only ${all}` : 'Nothing else could be tested'}. No price was checked, so this doesn’t say the bills are right.`;
  const list = also.length > 1 ? `, ${also.slice(0, -1).join(', ')} and ${also[also.length - 1]}` : also.length ? ` and ${also[0]}` : '';
  return `We could only look for repeats in ${t.bills === 1 ? 'this bill' : `these ${t.bills.toLocaleString('en-IN')} bills`}${list}. No price was checked, so this doesn’t say the bills are right.`;
}
const NO_ROUTE = 'The file has no route, so the price can’t be checked';
const NOT_MENTIONED = 'Your rate file doesn’t mention';
/** The charges a rate file leaves out, by the bill's own names, since those are what a person has to look up. */
function unnamed(unchecked: Unchecked[]) {
  const names = [...new Map(unchecked.filter((u) => u.reason.startsWith(NOT_MENTIONED)).map((u) => [u.charge.trim().toLowerCase(), `“${u.charge.trim()}”`])).values()];
  return `${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}`;
}
/**
 * One kind of finding on more bills than this, and on more than this share of them, is asked about and not claimed; a price above the agreed
 * one is claimed all the same, with a word to check the dates (`common`). In the sample pack and
 * three outside sets with planted errors the most any kind reaches is 11% of the bills; a column read wrongly puts it on half or more.
 */
export const ODD_BILLS = 3;
export const ODD_SHARE = 0.25;
/** For totals and sums: a list that leaves some charges out has totals above its lines on those bills, and is no list of mistakes. */
export const ODD_TOTALS = 0.05;
/** The bills a question is about, the first ten by number, so a person can open a few and see. */
const listOf = (bills: string[]) => `The bills: ${bills.slice(0, 10).join(', ')}${bills.length > 10 ? ` and ${bills.length - 10} more` : ''}.`;
const BILL_ONLY = 'The file gives one amount for the bill, not the charges in it';
const unpriced = (unit: string) => `The agreement prices this ${unit}, which this check can’t work out`;
/** The agreement's own words for a size. */
const sizeName = (rates: ProspectRate[], card: RateCard | undefined, size: string) => rates.find((r) => r.code === 'BASE' && normEquipment(r.equipment) === size && card?.partyId === carrierKey(r.carrier))?.equipment ?? size;
const count = (n: number, what: string) => `${n.toLocaleString('en-IN')} ${what}${n === 1 ? '' : 's'}`;
const were = (n: number, what: string) => `${count(n, what)} ${n === 1 ? 'was' : 'were'}`;
/** How many of the lines checked have a finding, and how many could not be checked, in one sentence. */
function linesText(k: number, n: number, all: number) {
  const rest = all - n;
  const left = rest > 0 ? `; ${rest.toLocaleString('en-IN')} of ${all.toLocaleString('en-IN')} lines could not be checked` : '';
  return n >= 20 ? `${rateText(k, n)}${left}` : `${k.toLocaleString('en-IN')} of the ${n.toLocaleString('en-IN')} line${n === 1 ? '' : 's'} checked${left}`;
}

const NO_SINGLE_AMOUNT = 'The contract allows this charge but gives no single amount to check it against';
const NO_SINGLE_RATE = 'The contract gives this freight no single rate to check it against, as with weight breaks';
export const MINIMUM_UNKNOWN = 'This agreement has a minimum charge we could not apply';

/** Two names for a charge the audit has no code of its own for: the same when they share a word that says what it is. */
const PLAIN = /^(?:charges?|surcharges?|fees?|cost|costs|the|and|for|per|extra|other|additional)$/;
function sameCharge(a: string, b: string): boolean {
  const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !PLAIN.test(w));
  const other = new Set(words(b));
  return words(a).some((w) => other.has(w));
}

function dayText(t: number) {
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}
function dupDate(list: { id: string; date: number }[], id: string) {
  const d = list.find((x) => x.id === id)?.date;
  return d != null ? ` on an invoice dated ${dayText(d)}` : '';
}
function holdText(h: string) {
  if (/before delivery/.test(h)) return 'Base freight billed before the shipment export shows it delivered';
  if (/proof of delivery/.test(h)) return 'Billed by the last carrier while the shipment export shows no proof of delivery';
  return h;
}
function noEvidenceReason(m: LineMatch, pl: ProspectLine, card: RateCard | undefined): string {
  if (!card) return `No rate card for ${pl.carrier.trim()}, ${pl.origin.trim()} to ${pl.destination.trim()}`;
  if (m.code === 'FUEL' && card.fuel) return 'The contract links fuel to the diesel price; diesel prices are not in the files';
  if (m.code === 'DEMURRAGE') return 'Demurrage needs the discharge and gate-out dates: add a shipment export';
  if (m.code === 'STORAGE') return 'Storage needs the arrival and release dates: add a shipment export';
  if (m.code === 'DETENTION') return 'Detention needs gate times, which the files do not have';
  if (m.code === 'STOP') return 'Extra stops need the number of drops, which the files do not have';
  return `${CHARGE_LABEL[m.code]} needs evidence the files do not have`;
}
/** Reasons grouped for the summary: one line per kind of gap, not per carrier or lane. */
function reasonGroup(reason: string) {
  if (/^No rate card for .* was in force/.test(reason)) return 'No rate card in force on the date';
  if (/^No rate card for/.test(reason)) return 'No rate card for the carrier and lane';
  if (reason.startsWith(NOT_MENTIONED)) return NOT_MENTIONED;
  if (/^One amount covers/.test(reason)) return 'One amount covers several references';
  if (/doesn’t say which vehicle/.test(reason)) return 'The bill doesn’t say which vehicle or container';
  if (/no rate for|no base rate/.test(reason)) return 'No contract rate for the equipment';
  return reason;
}
function assumptions(pack: ProspectPack): string[] {
  const out = [
    ...(pack.lines.some((l) => l.ccy !== 'INR') ? [`Amounts in other currencies are shown in rupees at ${rateMoney(fxRate('USD'), 'INR')} a US dollar and ${rateMoney(fxRate('EUR'), 'INR')} a euro.`] : []),
    'The amounts are what the rate cards and the invoices themselves support. Differences inside the audit’s tolerance (base freight within 2%, or ₹500 on a larger line — the fixed amount is capped at 5% of the line; surcharges within 3 to 5%) are not counted.',
    'Charges the contract does not allow assume the rate sheet lists every charge the contract allows; that part is shown on its own.',
    'GST on a rupee bill is taken as right when it is 5 or 18% of everything, or 5% of the freight and 18% of the other charges, or 12% on a bill before 22 September 2025. Tax above 18% of everything is a finding; any other amount is asked about. A carrier marked reverse charge should bill none.',
    'Invoices that look like another under a different number are worth asking about, and are not added to that amount.',
  ];
  if (pack.rates.some((r) => r.min)) out.push('Where an agreement has a minimum charge, a line is held to the larger of the minimum and the worked-out amount. Where the amount of the minimum is not known, a line billed above the worked-out amount is not checked and nothing is claimed on it.');
  if (!pack.legs.length) out.push('Without a shipment export, billing before delivery, missing proof of delivery and demurrage against the port dates are not checked.');
  else out.push('Where the shipment export gives a date with no time, a stay is read from the start of its first day to the end of its last, the longest those dates allow.');
  if (pack.simulated) out.push('Sample data: every figure here is made up for practice and is not a real carrier, invoice or rate.');
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// the report as a workbook (the screen prints it as a page too)

// Invoice dates are India calendar dates. Represent that day at UTC midnight for an Excel date cell,
// so the UTC date format cannot shift the displayed day back to the previous date.
function invoiceDayForExport(t: number): number {
  const d = new Date(t + 5.5 * 3600_000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
/** What an amount found is called. The page passes its own words in: the public check says "to ask about". */
export interface ReportWords {
  /** a column or a figure's name: "Recoverable" */
  amount: string;
  /** the same in a sentence: "the recoverable amount" */
  theAmount: string;
  title: string;
}
export const REPORT_WORDS: ReportWords = { amount: 'Recoverable', theAmount: 'the recoverable amount', title: 'Recovery summary' };
export const NOT_RIGHT = 'This doesn’t look right yet';
export const QUERY_LABEL: Record<Query['kind'], string> = { 'near-duplicate': 'Possible duplicate', hold: 'Hold', 'sent-twice': 'Sent twice', rate: 'Which vehicle or container?', nobasis: 'Charge not in the rate file', gst: 'Unusual tax', total: 'Total above the charges', odd: 'Too many to be right', 'two-ways': 'One number written two ways?', credit: 'Credit note entered as a plus', 'own-sum': 'Doesn’t match its own row' };
const DATA_LINE = 'The prospect’s own files, read in this browser and not stored by 4PL OS.';
/** `from` says where each row was read when the invoices came as PDFs (#1349): their row numbers mean little without it. */
export function reportSheets(r: ProspectReport, who: string, from?: Record<number, string>, words: ReportWords = REPORT_WORDS): SheetSpec[] {
  const place: Col[] = from ? [{ key: 'from', label: 'PDF and page' }] : [];
  const at = <T extends { row?: number }>(x: T) => (from ? { ...x, from: (x.row != null && from[x.row]) || '' } : x);
  const audience = 'client' as const;
  const common = { audience, simulated: r.simulated, dataLine: DATA_LINE };
  const period = r.period ? `${dayText(r.period.from)} to ${dayText(r.period.to)}` : 'no dates';
  const summaryCols: Col[] = [
    { key: 'item', label: 'Item' },
    { key: 'n', label: 'Lines', type: 'number' },
    { key: 'inr', label: 'Amount ₹', type: 'money' },
  ];
  const summary: Record<string, unknown>[] = [
    { item: 'Billed', n: r.counts.lines, inr: r.billedInr },
    { item: 'Checked against the contract', n: r.lineErrors.n, inr: r.checkedInr },
    { item: 'Not checked (see that sheet)', n: r.unchecked.length, inr: r.uncheckedInr },
    ...(r.held ? [{ item: NOT_RIGHT }, { item: `   ${r.held.cause}` }, ...(r.held.fix ? [{ item: `   ${r.held.fix}` }] : [])] : [{ item: `${words.amount} on the contract`, n: r.findings.length, inr: r.recoverableInr }]),
    ...r.byKind.filter((k) => k.n).flatMap((k) => [{ item: `   ${k.label}`, n: k.n, inr: k.inr }, ...(r.common ?? []).filter((c) => c.kind === k.kind).map((c) => ({ item: `      ${c.text}` }))]),
    ...(r.held
      ? []
      : [
          { item: '   of which rests on the rate sheet listing every allowed charge', n: r.findings.filter((f) => f.basis === 'ratesheet').length, inr: r.recoverableRateSheetInr },
          { item: 'Worth asking about, not added above', n: r.queries.length },
        ]),
    ...r.assumptions.map((a) => ({ item: a })),
  ];
  return [
    { ...common, title: words.title, note: `Invoice audit for ${who}, ${period}. ${r.held ? `${NOT_RIGHT}. ${r.held.cause}` : `Lines with a finding: ${r.lineErrors.text}.`}`, columns: summaryCols, rows: summary },
    {
      ...common,
      title: 'Findings',
      note: r.held ? `${NOT_RIGHT}, so no finding is given. The summary says why.` : 'Each line the contract shows was billed above what it supports, with the evidence.',
      columns: [
        { key: 'kind', label: 'Finding' },
        { key: 'carrier', label: 'Carrier' },
        { key: 'invoice', label: 'Invoice' },
        { key: 'date', label: 'Invoice date (India)', type: 'date' },
        { key: 'ref', label: 'Reference' },
        { key: 'charge', label: 'Charge' },
        { key: 'ccy', label: 'Currency' },
        { key: 'billed', label: 'Billed', type: 'money', dp: 2 },
        { key: 'expected', label: 'Contract amount', type: 'money', dp: 2 },
        { key: 'recoverable', label: words.amount, type: 'money', dp: 2 },
        { key: 'recoverableInr', label: `${words.amount} ₹`, type: 'money' },
        { key: 'basis', label: 'Rests on' },
        { key: 'evidence', label: 'Evidence' },
        { key: 'row', label: 'Row in the invoice file', type: 'number' },
        ...place,
      ],
      rows: r.findings.map((f) => ({ ...at(f), date: invoiceDayForExport(f.date), kind: FINDING_LABEL[f.kind], basis: f.basis === 'contract' ? 'The contract or the invoice' : 'The rate sheet being complete' })),
    },
    {
      ...common,
      title: 'Worth asking about',
      note: `Not added to ${words.theAmount}.`,
      columns: [
        { key: 'kind', label: 'What' },
        { key: 'carrier', label: 'Carrier' },
        { key: 'invoice', label: 'Invoice' },
        { key: 'date', label: 'Invoice date (India)', type: 'date' },
        { key: 'ref', label: 'Reference' },
        { key: 'ccy', label: 'Currency' },
        { key: 'amount', label: 'Amount', type: 'money', dp: 2 },
        { key: 'why', label: 'Why' },
        { key: 'row', label: 'Row in the invoice file', type: 'number' },
        ...place,
      ],
      rows: r.queries.map((q) => ({ ...at(q), ...(q.bills && q.bills.length > 10 ? { why: q.why.replace(/The bills: [^]*$/, `The bills: ${q.bills.join(', ')}.`) } : {}), date: invoiceDayForExport(q.date), kind: QUERY_LABEL[q.kind] })),
    },
    {
      ...common,
      title: 'Not checked',
      note: 'Lines the audit could not check, and why.',
      columns: [
        { key: 'carrier', label: 'Carrier' },
        { key: 'invoice', label: 'Invoice' },
        { key: 'ref', label: 'Reference' },
        { key: 'charge', label: 'Charge' },
        { key: 'ccy', label: 'Currency' },
        { key: 'amount', label: 'Amount', type: 'money', dp: 2 },
        { key: 'expected', label: 'Worked out from the rate alone', type: 'money', dp: 2 },
        { key: 'reason', label: 'Why not checked' },
        { key: 'row', label: 'Row in the invoice file', type: 'number' },
        ...place,
      ],
      rows: r.unchecked.map((u) => ({ ...at(u) })),
    },
  ];
}

/** Total recoverable in words, for the report's first line. */
export function headline(r: ProspectReport, words: ReportWords = REPORT_WORDS) {
  if (r.held) return NOT_RIGHT;
  if (r.cannotSay) return r.cannotSay;
  return `${money(r.recoverableInr, 'INR')} ${words.amount.toLowerCase()} on ${money(r.billedInr, 'INR')} billed`;
}
