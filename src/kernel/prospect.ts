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
import { CHARGE_LABEL, chargeFromText, conv, matchInvoices, money, projectAudit, toleranceFor, totalGap, type ChargeCode, type Invoice, type InvoiceLine, type LineMatch, type RateCard, type RateCharge } from './audit';
import { fxRate, type Ccy, type LoadState } from './orders';
import type { ExtraCharge } from './surcharges';
import { resolveLocation } from './intake';
import { guessMapping, missingFields, sheetDate, sheetNum, toRecords, type Col, type Field, type RowError, type SheetMapping, type SheetSpec } from './sheets';
import { rateText, wilson } from './metrics';
import { hash } from './ids';

const D = 24 * 3600_000;

// ---------------------------------------------------------------------------------------------------------------
// the three files and their columns (matched by name, as the spreadsheet importer does)

export type ProspectFile = 'invoices' | 'rates' | 'shipments';
export const PROSPECT_FIELDS: Record<ProspectFile, { label: string; help: string; fields: Field[] }> = {
  invoices: {
    label: 'Carrier invoices',
    help: 'Spreadsheets need one row per invoice line: the invoice number, carrier, date, the shipment reference (container, LR, air waybill or bill of lading), the lane, the charge and its amount. Rows with the same carrier, invoice number and date make one invoice. PDFs are read into the same rows, which you confirm.',
    fields: [
      { key: 'invoice', label: 'Invoice number', required: true, aliases: ['invoice', 'invoice no', 'invoice number', 'inv no', 'bill no', 'bill number', 'document no', 'document number', 'voucher no'] },
      { key: 'carrier', label: 'Carrier', required: true, aliases: ['carrier', 'vendor', 'supplier', 'transporter', 'provider', 'party', 'vendor name', 'carrier name'] },
      { key: 'date', label: 'Invoice date', required: true, aliases: ['invoice date', 'date', 'bill date', 'document date', 'inv date'] },
      { key: 'ref', label: 'Shipment reference', required: true, aliases: ['reference', 'ref', 'container', 'container no', 'lr', 'lr no', 'awb', 'mawb', 'bl', 'bl no', 'b/l', 'shipment', 'shipment no', 'consignment', 'docket', 'docket no', 'booking'] },
      { key: 'origin', label: 'Origin', required: true, aliases: ['origin', 'from', 'pol', 'origin city', 'loading', 'pickup'] },
      { key: 'destination', label: 'Destination', required: true, aliases: ['destination', 'to', 'pod', 'destination city', 'delivery', 'unloading'] },
      { key: 'charge', label: 'Charge', required: true, aliases: ['charge', 'charge description', 'description', 'charge type', 'charge head', 'particulars', 'item', 'narration'] },
      { key: 'amount', label: 'Amount', required: true, aliases: ['amount', 'line amount', 'charge amount', 'net amount', 'value', 'taxable value', 'line total', 'freight amount', 'amt'] },
      { key: 'currency', label: 'Currency', aliases: ['currency', 'ccy', 'cur', 'currency code'], hint: 'INR, USD or EUR; INR when left out' },
      { key: 'mode', label: 'Mode', aliases: ['mode', 'transport mode'], hint: 'ocean, air or road; taken from the rate card or the equipment when left out' },
      { key: 'equipment', label: 'Equipment', aliases: ['equipment', 'container type', 'equipment type', 'vehicle', 'truck', 'truck type', 'vehicle type'], hint: '20GP, 40HC or a truck type' },
      { key: 'qty', label: 'Quantity', aliases: ['quantity', 'qty', 'containers', 'no of containers', 'units', 'trucks', 'pallet days'], hint: 'containers, trucks or pallet-days the line charges for; 1 when left out' },
      { key: 'weight', label: 'Weight kg', aliases: ['weight kg', 'weight', 'chargeable weight', 'gross weight', 'kg', 'chargeable weight kg', 'weight mt', 'weight in mt', 'weight tonne', 'weight tonnes', 'weight in tonnes', 'mt', 'tonnes'], hint: 'needed for charges by the kg; a weight in metric tonnes is read as kg' },
      { key: 'unitRate', label: 'Unit rate', aliases: ['unit rate', 'rate', 'unit price', 'rate per unit', 'price'], hint: 'checked against the quantity and the amount' },
      { key: 'total', label: 'Invoice total', aliases: ['invoice total', 'invoice amount', 'total', 'grand total', 'invoice value', 'total amount'], hint: 'checked against the sum of the invoice’s lines' },
      { key: 'serviceDate', label: 'Service date', aliases: ['service date', 'shipment date', 'pickup date', 'departure', 'sailing date', 'dispatch date', 'lr date'], hint: 'the date the rate applies to; the invoice date when left out' },
    ],
  },
  rates: {
    label: 'Rate cards and contracts',
    help: 'One row per carrier, lane and rate. Leave Charge blank (or write freight) for the base rate; a row with a charge such as fuel, THC, documentation, loading or demurrage is a surcharge the contract allows. A charge the contract allows without stating its amount is written with Per as clause, and is listed as not checked, as is one priced by equipment or in steps. PDFs are read into the same rows, which you confirm. Rows for a later period of the same lane make a new version.',
    fields: [
      { key: 'carrier', label: 'Carrier', required: true, aliases: ['carrier', 'vendor', 'supplier', 'transporter', 'provider', 'party'] },
      { key: 'origin', label: 'Origin', required: true, aliases: ['origin', 'from', 'pol', 'lane from'] },
      { key: 'destination', label: 'Destination', required: true, aliases: ['destination', 'to', 'pod', 'lane to'] },
      { key: 'rate', label: 'Rate', required: true, aliases: ['rate', 'base rate', 'price', 'amount', 'amt', 'freight', 'freight amount', 'tariff'] },
      { key: 'charge', label: 'Charge', aliases: ['charge', 'charge type', 'charge head', 'surcharge', 'component', 'description'], hint: 'blank or freight for the base rate' },
      { key: 'per', label: 'Per', aliases: ['per', 'basis', 'charged per', 'unit', 'uom'], hint: 'container, kg, trip, shipment, day, hour, stop, tonne or pallet-day; clause for a charge allowed without a stated amount or a fuel surcharge by the diesel price, or a fuel rate written as a percentage of base freight' },
      { key: 'equipment', label: 'Equipment', aliases: ['equipment', 'container', 'container type', 'vehicle', 'truck', 'truck type'], hint: 'any when left out' },
      { key: 'currency', label: 'Currency', aliases: ['currency', 'ccy', 'cur', 'currency code'], hint: 'INR, USD or EUR; INR when left out' },
      { key: 'mode', label: 'Mode', aliases: ['mode', 'transport mode'] },
      { key: 'validFrom', label: 'Valid from', aliases: ['valid from', 'effective', 'effective from', 'start'] },
      { key: 'validTo', label: 'Valid to', aliases: ['valid to', 'valid until', 'expiry', 'expires', 'end'] },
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
export function prospectTable(rows: string[][], file: ProspectFile) {
  const fields = PROSPECT_FIELDS[file].fields;
  const required = fields.filter(f => f.required).length;
  const scored = rows.slice(0, 10).map((r, i) => ({ i, missing: missingFields(guessMapping(r, fields), fields).length }));
  const complete = scored.filter(c => c.missing === 0);
  const candidates = complete.length ? complete : required >= 3 ? scored.filter(c => c.missing === 1) : [];
  const table = toRecords(rows, candidates.length === 1 ? candidates[0].i : undefined);
  return { ...table, ambiguous: candidates.length > 1 };
}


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
export interface ProspectRead<T> {
  items: T[];
  errors: RowError[];
  rows: number;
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

export function readProspectInvoices(rows: string[][], m: SheetMapping): ProspectRead<ProspectLine> {
  const { headers, records, ambiguous } = prospectTable(rows, 'invoices');
  if (ambiguous) return { items: [], errors: [{ row: 1, msg: 'More than one possible header row; leave one header row in the file.' }], rows: records.length };
  const duplicate = duplicateHeaderError(rows, headers);
  if (duplicate) return { items: [], errors: [duplicate], rows: records.length };
  const miss = missingFields(m, PROSPECT_FIELDS.invoices.fields);
  if (miss.length) return { items: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const items: ProspectLine[] = [];
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => get(r, m, k);
    // Do not interpret a subtotal as a charge or guess missing invoice details.
    const summary = Object.values(r).some(v => /^(?:sub[ -]*total|grand total|total)\s*:?$/i.test(v.trim()));
    if (summary && (!g('invoice') || !g('carrier') || !g('date') || !g('ref') || !g('charge'))) {
      errors.push({ row, msg: 'This looks like a total or subtotal row. Remove the summary row from the file and choose it again.' });
      continue;
    }
    const err: string[] = [];
    const amount = amountNum(g('amount'));
    if (!Number.isFinite(amount)) err.push(numberIssue(g('amount'), `amount "${g('amount')}" is not a number`));
    const date = dateOf(g('date'));
    if (date == null) err.push(`unreadable date "${g('date')}"`);
    const { ccy, error: ccyError } = resolveCcy(g('amount'), g('currency'));
    if (!ccy) err.push(ccyError ?? `currency "${g('currency')}" is not INR, USD or EUR`);
    for (const k of ['invoice', 'carrier', 'origin', 'destination', 'charge'] as const) if (!g(k)) err.push(`no ${PROSPECT_FIELDS.invoices.fields.find((f) => f.key === k)!.label.toLowerCase()}`);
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
      continue;
    }
    const charge = g('charge');
    items.push({ row, invoice: g('invoice'), carrier: g('carrier'), date, ref: g('ref'), origin: g('origin'), destination: g('destination'), charge, code: chargeFromText(charge), amount, ccy, mode: modeOf(g('mode')), equipment: g('equipment') || undefined, qty, weightKg, unitRate, total, serviceDate });
  }
  return { items, errors, rows: records.length };
}

/** The charge name that says other charges are allowed though the agreement does not list them; Per is clause (#1402). */
export const ANY_CHARGE = 'Any other charge';
const PER_WORDS: [RegExp, string][] = [
  [/%|percent|pct/, 'percent'],
  [/clause|diesel|variable|index/, 'clause'],
  [/pallet/, 'pallet-day'],
  [/container|box|teu|feu|unit|cntr/, 'container'],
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

export function readProspectRates(rows: string[][], m: SheetMapping): ProspectRead<ProspectRate> {
  const { headers, records, ambiguous } = prospectTable(rows, 'rates');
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
    for (const k of ['carrier', 'origin', 'destination'] as const) if (!g(k)) err.push(`no ${k}`);
    const chargeText = g('charge');
    const code: ChargeCode = !chargeText || /^(base|freight|base freight|basic freight|ocean freight|air freight|line ?haul|rate)$/i.test(chargeText) ? 'BASE' : chargeFromText(chargeText);
    const per = perOf(g('per'));
    if (per == null) err.push(`"${g('per')}" is not a unit the audit knows (container, kg, trip, shipment, day, hour, stop, tonne, pallet-day or clause)`);
    const rateRaw = g('rate');
    // A fuel surcharge is often a percentage of base freight ("12.5%", "12.5% of base freight"),
    // or the percentage sits in the Per column. It is not a flat amount (#1343).
    const pctMatch = code === 'FUEL' ? /^\s*([\d.,]+)\s*%(?:\s+of\s+(?:the\s+)?(?:base\s+)?freight)?\s*$/i.exec(rateRaw) : null;
    const pct = pctMatch ? prospectNum(pctMatch[1]) : per === 'percent' && code === 'FUEL' ? amountNum(rateRaw) : undefined;
    const rate = pct == null && rateRaw ? amountNum(rateRaw) : undefined;
    const clause = per === 'clause' || (code === 'FUEL' && rateRaw && /clause|diesel|variable|as per/i.test(rateRaw));
    if (per === 'percent' && code !== 'FUEL') err.push('a percentage rate is only read for a fuel surcharge');
    else if (pct != null && !(pct > 0)) err.push(numberIssue(rateRaw, `fuel percentage "${rateRaw}" is not a number above zero`));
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
    items.push({ row, ...(min ? { min } : {}), carrier: g('carrier'), origin: g('origin'), destination: g('destination'), code, ...(chargeText ? { name: chargeText } : {}), per: clause ? 'clause' : per, rate: rate != null && Number.isFinite(rate) && rate > 0 ? rate : undefined, ...(pct != null && pct > 0 ? { pct } : {}), equipment: g('equipment'), ccy, mode: modeOf(g('mode')), validFrom: vf, validTo: vt, free, reverseCharge: g('reverseCharge') ? yes(g('reverseCharge')) : undefined });
  }
  return { items, errors, rows: records.length };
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
}
export interface Query {
  id: string;
  kind: 'near-duplicate' | 'hold';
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
  byCarrier: { carrier: string; invoices: number; lines: number; billedInr: number; recoverableInr: number }[];
  assumptions: string[];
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
 * one), or two that the audit has no code of their own for (a seal fee and a security charge), would be checked against
 * whichever row came first. So would freight with two rates for one lane, equipment and period (weight breaks). Those count as allowed with no amount instead: not checked, and never a finding (#1402).
 */
function oneAmountEach(rates: ProspectRate[]): ProspectRate[] {
  const key = (r: ProspectRate) => [carrierKey(r.carrier), placeKey(r.origin), placeKey(r.destination), r.validFrom ?? '', r.validTo ?? '', r.code, r.code === 'BASE' ? normEquipment(r.equipment) : ''].join('|');
  const by = new Map<string, ProspectRate[]>();
  for (const r of rates) if (r.per !== 'clause') by.set(key(r), [...(by.get(key(r)) ?? []), r]);
  const kinds = (r: ProspectRate) => `${normEquipment(r.equipment)}|${r.code === 'OTHER' ? (r.name ?? '').toLowerCase() : ''}`;
  const mixed = new Set([...by].filter(([, rs]) => (rs[0].code === 'BASE' || new Set(rs.map(kinds)).size > 1) && new Set(rs.map((r) => `${r.rate}|${r.pct}|${r.ccy}|${r.per}|${r.code === 'BASE' ? '' : `${r.free}|${JSON.stringify(r.min)}`}`)).size > 1).map(([k]) => k));
  if (!mixed.size) return rates;
  return rates.map((r) => (r.per !== 'clause' && mixed.has(key(r)) ? { ...r, per: 'clause', rate: undefined, pct: undefined } : r));
}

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

/** Run the freight audit over a prospect's files. Nothing is written anywhere. */
export function auditProspect(pack: ProspectPack, now: number): ProspectReport {
  const parties = new Map<string, Party>();
  const party = (name: string) => {
    const key = carrierKey(name);
    if (!parties.has(key)) parties.set(key, { key, name: name.trim() });
    return parties.get(key)!;
  };
  for (const l of pack.lines) party(l.carrier);
  for (const r of pack.rates) party(r.carrier);
  for (const g of pack.legs) party(g.carrier);
  pack = { ...pack, rates: oneAmountEach(pack.rates) };
  const { cards, byId } = buildCards(pack.rates, parties);
  const cardFor = (carrier: string, from: string, to: string) => byId.get(`rc:${carrierKey(carrier)}:${placeKey(from)}:${placeKey(to)}`);
  // a warehouse bills its storage as the base charge: "storage" on a line for a card priced by the pallet-day is base freight
  pack = { ...pack, lines: pack.lines.map((l) => (l.code === 'STORAGE' && (l.mode === 'warehouse' || cardFor(l.carrier, l.origin, l.destination)?.[0]?.basis === 'pallet-day') ? { ...l, code: 'BASE' as ChargeCode } : l)) };
  // charges a version allows without stating the amount (Per is clause, #1402): what a carrier bills for one is not checked,
  // and never reported as having no basis. Fuel by the diesel price has its own place on the card.
  const openOf = new Map<RateCard, { code: ChargeCode; name: string; equipment: string }[]>();
  const minOf = new Map<RateCard, { r: ProspectRate; min: NonNullable<ProspectRate['min']> }[]>();
  for (const r of pack.rates) {
    const open = r.per === 'clause' && r.code !== 'FUEL';
    if (!open && !r.min) continue;
    for (const c of cardFor(r.carrier, r.origin, r.destination) ?? []) {
      if (c.validFrom !== (r.validFrom ?? 0) || c.validTo !== (r.validTo ?? 8.64e15)) continue;
      if (open) openOf.set(c, [...(openOf.get(c) ?? []), { code: r.code, name: r.name ?? '', equipment: normEquipment(r.equipment) }]);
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

  // ---- invoices: rows with the same carrier, number and date; a second currency on one invoice is kept apart ----
  type Group = { key: string; carrier: string; number: string; date: number; ccy: Ccy; lines: ProspectLine[] };
  const groups = new Map<string, Group>();
  for (const l of pack.lines) {
    const day = Math.floor(l.date / D);
    const key = `${carrierKey(l.carrier)}|${refKey(l.invoice)}|${day}|${l.ccy}`;
    const g = groups.get(key) ?? { key, carrier: l.carrier, number: l.invoice.trim(), date: l.date, ccy: l.ccy, lines: [] };
    g.lines.push(l);
    groups.set(key, g);
  }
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
  const lineOf = new Map<string, ProspectLine>(); // invoice id | n -> row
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
  const flaggedLines = new Set<string>();
  const nameOf = (id: string) => parties.get(id)?.name ?? id;
  const inr = (v: number, c: Ccy) => toInr(v, c);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  for (const inv of matched.invoices) {
    const g = groupOf.get(inv.id)!;
    const seen = new Map<string, number>(); // identical lines on one invoice
    for (const m of inv.matches) {
      const pl = lineOf.get(`${inv.id}|${m.n}`)!;
      const common = { carrier: g.carrier.trim(), invoice: g.number, ref: pl.ref.trim(), row: pl.row, charge: pl.charge, ccy: inv.ccy };
      const add = (kind: FindingKind, recoverable: number, evidence: string, expected?: number, basis: Finding['basis'] = 'contract') => {
        flaggedLines.add(`${inv.id}|${m.n}`);
        findings.push({ id: `${inv.id}:${m.n}:${kind}`, kind, basis, ...common, date: inv.date, billed: m.amount, ...(expected != null ? { expected: r2(expected) } : {}), recoverable: r2(recoverable), recoverableInr: Math.round(inr(recoverable, inv.ccy)), evidence });
      };
      const skip = (reason: string, expected?: number) => unchecked.push({ ...common, amount: m.amount, amountInr: Math.round(inr(m.amount, inv.ccy)), reason, ...(expected != null ? { expected: r2(expected) } : {}) });
      const carried = m.shipmentId ? shipments.get(m.shipmentId)?.legs.find((l) => l.partyId === inv.partyId) : undefined;
      const card = versionAt(cardFor(pl.carrier, pl.origin, pl.destination), carried?.milestones[0]?.act ?? carried?.milestones[0]?.plannedAt ?? pl.serviceDate ?? pl.date);
      const floor = floorOf(card, m.code, pl.charge, String(carried?.details.equipment ?? ''), loads.get(`pl:${refKey(pl.ref)}`)?.equipment.count ?? 1, inv.ccy);
      // the same line twice on one invoice (same reference, charge and amount): the second is billed twice
      const sameKey = `${refKey(pl.ref)}|${m.code}|${pl.charge.toLowerCase()}|${m.amount}`;
      const firstN = seen.get(sameKey);
      if (firstN != null && m.amount > 0 && m.code !== 'TAX' && m.status !== 'duplicate') {
        checkedLines++;
        checkedInr += inr(m.amount, inv.ccy);
        add('duplicate', m.amount, `The same line (${pl.ref}, ${pl.charge}, ${money(m.amount, inv.ccy)}) appears twice on invoice ${g.number}; the first is row ${lineOf.get(`${inv.id}|${firstN}`)!.row}`);
        continue;
      }
      if (firstN == null) seen.set(sameKey, m.n);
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
          skip(NO_SINGLE_RATE);
          continue;
        }
        if (v && !(eq && eq in v.base) && !('*' in v.base) && !(eq === 'LCL' && 'LCL' in v.base)) {
          skip(Object.keys(v.base).length ? `The rate card has no rate for ${pl.equipment ?? 'this equipment'} (it has ${Object.keys(v.base).join(', ')})` : 'The rate card has no base rate for this lane');
          continue;
        }
        if (v && v.basis === 'kg' && !(shipments.get(m.shipmentId!)?.plan.weightKg ?? 0)) {
          skip('The rate is by the kg and the line gives no weight');
          continue;
        }
      }
      // nothing is claimed on a charge the contract allows without one amount to hold it to
      if ((m.status === 'over' || m.status === 'included' || m.status === 'unexpected') && m.code !== 'TAX' && m.shipmentId && allowsOpen(card, m, pl.charge, m.status !== 'unexpected')) {
        skip(NO_SINGLE_AMOUNT);
        continue;
      }
      switch (m.status) {
        case 'duplicate':
          checkedLines++;
          checkedInr += inr(m.amount, inv.ccy);
          add('duplicate', m.amount, inv.duplicateOf ? `Invoice number ${g.number} from ${g.carrier.trim()} was already received${dupDate(matched.invoices, inv.duplicateOf)}` : m.why);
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
          add(kind, Math.max(0, m.variance), `${m.why}. Billed ${money(m.amount, inv.ccy)}, the contract supports ${money(m.expected ?? 0, inv.ccy)}`, m.expected);
          break;
        }
        case 'unexpected':
          checkedLines++;
          checkedInr += inr(m.amount, inv.ccy);
          if (m.code === 'TAX') add('gst', Math.max(0, m.variance), m.why, 0);
          else add('nobasis', Math.max(0, m.variance), m.why, 0, 'ratesheet');
          break;
        case 'no-evidence':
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
      if (pl.unitRate != null && pl.qty != null && !flaggedLines.has(`${inv.id}|${m.n}`) && m.status !== 'no-evidence' && m.status !== 'unmatched') {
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
    if (stated != null && !inv.duplicateOf) {
      const sum = g.lines.reduce((a, l) => a + l.amount, 0);
      const diff = totalGap(stated, g.lines, inv.ccy) ?? 0; // the audit's own rule (#1423)
      if (diff > 0) {
        findings.push({ id: `${inv.id}:total`, kind: 'arithmetic', basis: 'contract', carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref: '', row: g.lines[0].row, charge: 'Invoice total', ccy: inv.ccy, billed: stated, expected: r2(sum), recoverable: r2(diff), recoverableInr: Math.round(inr(diff, inv.ccy)), evidence: `The invoice total is ${money(stated, inv.ccy)}; its lines add up to ${money(sum, inv.ccy)}` });
      }
    }
    // holds: only where the prospect's own shipment export gives delivery and proof of delivery
    for (const h of inv.holds) {
      const ref = h.split(':')[0];
      if (!allExported.has(refKey(ref))) continue;
      const row = g.lines.find(l => refKey(l.ref) === refKey(ref))?.row;
      queries.push({ id: `${inv.id}:hold:${hash(h)}`, kind: 'hold', carrier: g.carrier.trim(), invoice: g.number, date: inv.date, ref, row, ccy: inv.ccy, amount: 0, amountInr: 0, why: holdText(h) });
    }
  }

  // ---- near duplicates: another invoice number from the same carrier for the same references and the same total ----
  const live = matched.invoices.filter((i) => !i.duplicateOf);
  const sig = (i: (typeof live)[number]) => `${i.partyId}|${i.ccy}|${[...new Set(i.lines.map((l) => refKey(l.ref)).filter(Boolean))].sort().join(',')}`;
  const bySig = new Map<string, typeof live>();
  for (const i of live) if (i.total > 0 && i.lines.some((l) => l.ref)) bySig.set(sig(i), [...(bySig.get(sig(i)) ?? []), i]);
  for (const list of bySig.values()) {
    const sorted = list.slice().sort((a, b) => a.date - b.date);
    for (let j = 1; j < sorted.length; j++) {
      const a = sorted.find((x, k) => k < j && Math.abs(x.total - sorted[j].total) <= Math.max(1, Math.abs(x.total) * 0.005) && sorted[j].date - x.date <= 90 * D);
      if (!a) continue;
      const i = sorted[j];
      if (i.matches.every((m) => m.status === 'duplicate')) continue; // every line already found billed twice
      const g = groupOf.get(i.id)!;
      const ga = groupOf.get(a.id)!;
      queries.push({ id: `${i.id}:near`, kind: 'near-duplicate', carrier: g.carrier.trim(), invoice: g.number, date: i.date, ref: [...new Set(i.lines.map((l) => l.ref).filter(Boolean))].slice(0, 3).join(', '), row: g.lines[0].row, ccy: i.ccy, amount: i.total, amountInr: Math.round(inr(i.total, i.ccy)), why: `Same references and the same total (${money(i.total, i.ccy)}) as invoice ${ga.number} of ${dayText(a.date)}, under another number` });
    }
  }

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
    queriesInr: near.reduce((a, q) => a + q.amountInr, 0),
    unchecked,
    uncheckedByReason: [...reasons].map(([reason, x]) => ({ reason, ...x })).sort((a, b) => b.inr - a.inr),
    lineErrors: { k: flagged, n: checkedLines, range, text: rateText(flagged, checkedLines) },
    byCarrier: [...carriers.values()].map((c) => ({ ...c, billedInr: Math.round(c.billedInr) })).sort((a, b) => b.billedInr - a.billedInr),
    assumptions: assumptions(pack),
    coverage: [
      `${pack.lines.length.toLocaleString('en-IN')} invoice lines on ${matched.invoices.length.toLocaleString('en-IN')} invoices from ${carriers.size} carriers, against ${cards.length} rate card versions${pack.legs.length ? ` and ${pack.legs.length.toLocaleString('en-IN')} rows of the shipment export` : ''}.`,
      `${checkedLines.toLocaleString('en-IN')} lines were checked against the contract; ${unchecked.length.toLocaleString('en-IN')} could not be, listed with the reason.${underLines ? ` ${underLines.toLocaleString('en-IN')} were billed below the contract; nothing is claimed back for them.` : ''}`,
    ],
  };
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
  if (/no rate for|no base rate/.test(reason)) return 'No contract rate for the equipment';
  return reason;
}
function assumptions(pack: ProspectPack): string[] {
  const out = [
    `Amounts in other currencies are shown in rupees at ${rateMoney(fxRate('USD'), 'INR')} a US dollar and ${rateMoney(fxRate('EUR'), 'INR')} a euro.`,
    'The recoverable amount is what the rate cards and the invoices themselves support. Differences inside the audit’s tolerance (base freight within 2%, or ₹500 on a larger line — the fixed amount is capped at 5% of the line; surcharges within 3 to 5%) are not counted.',
    'Charges the contract does not allow assume the rate sheet lists every charge the contract allows; that part is shown on its own.',
    'GST is checked against 5, 12 and 18% of the freight on each rupee invoice; a carrier marked reverse charge should bill none.',
    'Invoices that look like another under a different number are worth asking about, and are not added to the recoverable amount.',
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
const DATA_LINE = 'The prospect’s own files, read in this browser and not stored by 4PL OS.';
/** `from` says where each row was read when the invoices came as PDFs (#1349): their row numbers mean little without it. */
export function reportSheets(r: ProspectReport, who: string, from?: Record<number, string>): SheetSpec[] {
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
    { item: 'Recoverable on the contract', n: r.findings.length, inr: r.recoverableInr },
    ...r.byKind.filter((k) => k.n).map((k) => ({ item: `   ${k.label}`, n: k.n, inr: k.inr })),
    { item: '   of which rests on the rate sheet listing every allowed charge', n: r.findings.filter((f) => f.basis === 'ratesheet').length, inr: r.recoverableRateSheetInr },
    { item: 'Worth asking about, not added above', n: r.queries.filter((q) => q.kind === 'near-duplicate').length, inr: r.queriesInr },
    ...r.assumptions.map((a) => ({ item: a })),
  ];
  return [
    { ...common, title: 'Recovery summary', note: `Invoice audit for ${who}, ${period}. Lines with a finding: ${r.lineErrors.text}.`, columns: summaryCols, rows: summary },
    {
      ...common,
      title: 'Findings',
      note: 'Each line the contract shows was billed above what it supports, with the evidence.',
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
        { key: 'recoverable', label: 'Recoverable', type: 'money', dp: 2 },
        { key: 'recoverableInr', label: 'Recoverable ₹', type: 'money' },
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
      note: 'Not added to the recoverable amount.',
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
      rows: r.queries.map((q) => ({ ...at(q), date: invoiceDayForExport(q.date), kind: q.kind === 'near-duplicate' ? 'Possible duplicate' : 'Hold' })),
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
export function headline(r: ProspectReport) {
  return `${money(r.recoverableInr, 'INR')} recoverable on ${money(r.billedInr, 'INR')} billed`;
}
