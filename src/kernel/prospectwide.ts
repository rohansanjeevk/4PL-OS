// Freight files as companies keep them (#1628): one row a bill with a column for each charge, one Route column, tax inside
// each line, a tariff with a column for each container size. The prospect audit reads one row a charge, so these are turned
// into that before the columns are matched. The file's own sums decide which column is the total and whether an amount
// already holds the tax: nothing is assumed from a heading alone where the figures can settle it.
//
// Pure, and only about the shape of a table: no figure is changed, and a row that cannot be read stays as it was.
import { headerMatchKey, sheetNum, type Field } from './sheets';

export interface TableRow {
  row: number;
  r: Record<string, string>;
}
/** What the file was read as, for the page to say: "Read as 5 bills, up to 4 charges each". */
export interface ReadAs {
  bills: number;
  /** the most charges on one row; 1 for a file with a row for each charge, and for one amount a bill */
  chargesEach: number;
  /** the columns read as a charge each; none when the file gives one amount for the whole bill */
  charges: string[];
  tax: string[];
  /** money columns read as neither a charge nor a tax: advance, balance, TDS */
  leftOut: string[];
  /** the column the bill number was read from, by the file's own heading */
  billNumber?: string;
  /** set when that is the company's own entry number, new for each row, so a bill sent twice can't show by it */
  entryNumber?: true;
  /** the bill's total, by the file's own sums */
  total?: string;
  /** anything done to the file as a whole that a person should know: signs turned round, payments left out */
  notes?: string[];
}
export interface Table {
  headers: string[];
  records: TableRow[];
  readAs?: ReadAs;
  /** for a column under a name of ours, the file's own heading it stands for */
  from?: Record<string, string>;
  /** the file's own headings of an amount in another currency and of that currency, where the rupees beside it are read */
  foreign?: { amount: string; currency: string };
}

/** The charge of a file that gives one amount for the whole bill. */
export const NOT_SPLIT = 'Bill amount, not split into charges';
/** The columns this file adds, named as the fields they are for, with a mark that keeps them apart from a heading of the file's own. */
const own = (name: string) => `${name}\u200b`;
const CHARGE = own('Charge'), AMOUNT = own('Amount'), TOTAL = own('Invoice total'), GROSS = own('Gross amount'), CURRENCY = own('Currency'), GAP = 'Difference from the total', GAP_COLUMN = 'Column that explains it', CELL = 'Column it came from';
export const CELL_KEY = CELL;
/** Marks on a row for the audit: a credit note that was entered as a plus, and the tax rate a row names where it charges another. */
const PLUS = own('Credit as a plus'), SAID = own('Tax rate named'), DOUBT = own('What argues against it'), FX = own('Foreign amount in rupees'), AT_COST = own('Passed on without tax');
export const ROW_KEYS = { plus: PLUS, said: SAID, doubt: DOUBT, fx: FX, atCost: AT_COST };
/** An entry that takes another back by its words: "void", "cancellation of 12". Not one that only speaks of it, or that replaces what was cancelled. */
const TAKES_BACK = /\b(?:void(?:ed)?|cancel(?:led|ed|lation|ation|s)?|reversal|reversed|reverses|storno|contra entry)\b/i;
const ONLY_SPEAKS = /\b(?:again|re-?sent|re-?issued?|re-?entered|re-?entry|replac\w*|instead|pending|request\w*|not|awaiting|after|new|fresh|corrected|revised)\b/i;
/** A credit note by what a row says of itself, by a mention of one, and a mention that says there is none yet or that it was settled. */
const CREDIT_ROW = /^(?:being |towards |by |to )?(?:an? |the |our |your |supplier |vendor |carrier )?credit (?:note|memo)\b/i, CREDIT_SAID = /\bcredit (?:note|memo)\b/i;
const CREDIT_LATER = /\b(?:no|not|without|after|less|if|net of|against|adjust\w*|await\w*|request\w*|expect\w*|pending|raise|claim\w*|asked for)\b[^.;]*\bcredit (?:note|memo)|\bcredit (?:note|memo)\b[^.;]*\b(?:await\w*|pending|expected|request\w*|to (?:be|come|follow)|due(?! to)|will|claimed|adjusted|settled|not)\b/i;
/** How a credit note's number starts, here and in most accounting software. A carrier may also number its consignment notes CN. */
const CREDIT_NUMBER = /^\s*(?:cn|c\/n|crn|cr|cdn|credit)(?![a-z])/i;
/** Whose number a heading names. */
const PARTY = / (vendor|supplier|party|carrier|transporter|haulier|creditor|forwarder) /, BILL_NUMBER = / (invoice|bill) /, OURS = / (voucher|document|entry|our|internal|journal|posting|grn|system|erp|transaction|inward) /;
const NOT_BILL_NUMBER = / (date|amount|value|type|total|text|name|currency|tax|gst|gstin|code|status|city|state|rate|weight|terms|quantity|address|e way|eway|way|airway|lading|of entry|lr|to|by|period|month|count) /;
export const GAP_KEYS = { gap: GAP, column: GAP_COLUMN };

const words = (h: string) => ` ${h.toLowerCase().replace(/[^a-z0-9%₹]+/g, ' ').trim()} `;
/** A cell as a number: a minus may stand behind it, and an amount marked Cr is the other side, as the audit's own reader has it. */
export const cellNum = (raw: string): number => (/\d\s*-$/.test(raw.trim()) ? -cellNum(raw.trim().replace(/\s*-$/, '')) : /\d\s*cr\.?$/i.test(raw.trim()) ? -Math.abs(cellPlain(raw)) : cellPlain(raw));
const cellPlain = (raw: string) => sheetNum(raw.trim().replace(/\s*\b(?:cr|dr)\.?$/i, '').replace(/^(?:inr|usd|eur|rs\.?|us\$|[₹$€])\s*/i, '').replace(/(?:inr|usd|eur|\/-)$/i, ''));
/** Short forms and field names of accounting software, written out. */
const LONG: Record<string, string> = { inv: 'invoice', dt: 'date', amt: 'amount', amnt: 'amount', vch: 'voucher', vou: 'voucher', doc: 'document', supp: 'supplier', vend: 'vendor', vndr: 'vendor', no: 'number', num: 'number', nr: 'number', nbr: 'number', ref: 'reference', curr: 'currency', cur: 'currency', crcy: 'currency', loc: 'local', lc: 'local currency', fc: 'currency', qty: 'quantity', xblnr: 'reference number', belnr: 'document number', lifnr: 'vendor number', name1: 'vendor name', bldat: 'document date', budat: 'posting date', dmbtr: 'amount in local currency', wrbtr: 'amount in document currency', waers: 'currency', blart: 'document type', sgtxt: 'description' };
const long = (h: string) => ` ${words(h.replace(/#/g, ' number ')).trim().split(' ').map((w) => LONG[w] ?? w).join(' ')} `;
const DATE_LIKE = /^\d{1,4}[-/. ][\w]{1,9}[-/. ]\d{2,4}(?:\s|$)/;
const CODES = /^(?:INR|USD|EUR|GBP|AED|SGD|JPY|CNY|AUD|CAD|CHF|SAR|QAR|OMR|KWD|BHD|HKD|THB|MYR|LKR|BDT|NPR|ZAR|SEK|NOK|DKK|RS\.?|₹|\$|US\$|€)$/i;
const NOT_MONEY = / (rate|rates|%|pct|percent|per|terms?|type|mode|status|no|number|date|weight|wt|wgt|kg|kgs|mt|ton|tons|tonnes?|qty|quantity|km|kms|distance|days?|hours?|hrs|hsn|sac|code|by|to|packages?|pkgs?|pieces|pcs|volume|cbm|name|place|point|port|city|station|address|remarks?|basis|unit|class|zip|zip3|id) /;
const CHARGE_WORD = / (freight|linehaul|line haul|haulage|cartage|hamali|bilty|builty|loading|unloading|detention|halting|toll|tolls|fastag|fuel|fsc|baf|bunker|diesel|thc|dthc|othc|terminal|documentation|demurrage|storage|ground rent|seal|muc|ssc|myc|caf|pss|handling|surcharge|surcharges|charge|charges|chgs?|fee|fees|x ray|screening|fumigation|lashing|crane|warai|mathadi|octroi|green tax|door delivery|door collection|local delivery) /;
const TAX_WORD = / (cgst|sgst|utgst|igst|gst|service tax|vat|tax|taxes) /;
const NOT_CHARGE = / (tds|tcs|advance|balance|payable|paid|receivable|received|deduction|deductions|deducted|shortage|damage|round off|rounding|roundoff|net|gross|total|subtotal|sub total|taxable|value|bill amount|invoice amount|gstin|declared|goods|cod|min|minimum|free) /;
const TOTAL_WORD = / (total|bill amount|invoice amount|invoice value|bill value|gross|gross amount|grand total|amount|net amount|value) /;

/** A charge as a person would name one: used to refuse a column of trucks or towns chosen as the charge. */
export const looksLikeCharge = (text: string) => {
  const w = words(text);
  return (CHARGE_WORD.test(w) || TAX_WORD.test(w) || / (base|basic|transport|transportation|trucking|carriage|lumper|liftgate|do|delivery order|b l|bl|awb|ets|fueleu|emissions?|clause|repositioning|imbalance|congestion|security|insurance|stop|stops|stop off|drop|waiting|penalty|adjustment|credit|discount|tax|accessorial|residential|appointment|notify|notification|inside|signature|escort|permit|hazmat|imo|reefer|plug in|cleaning|repair|survey|weighment|kata|parking|entry|gate|bond|customs|clearance|agency|service|services|postage|courier|cost|costs|rent|labour|labor|warehousing|ocean|air|sea|road|minimum) /.test(w)) && !/^\s*\d+(\.\d+)?\s*$/.test(text);
};

const filled = (records: TableRow[], h: string) => records.map((x) => (x.r[h] ?? '').trim()).filter(Boolean);
/** A column whose filled cells are amounts. */
const isNumeric = (records: TableRow[], h: string) => {
  const cells = filled(records, h).filter((c) => !/^(?:-|nil|na|n\/a)$/i.test(c));
  return cells.length > 0 && cells.filter((c) => Number.isFinite(cellNum(c))).length >= cells.length * 0.8;
};
const n = (raw: string | undefined) => {
  const v = cellNum(raw ?? '');
  return Number.isFinite(v) && (raw ?? '').trim() ? v : 0;
};
const isPercent = (records: TableRow[], h: string) => filled(records, h).every((c) => Math.abs(n(c)) <= 28);
const named = (f: Field | undefined, headers: string[]) => (f ? headers.find((h) => !!h && [f.label, ...f.aliases].some((a) => headerMatchKey(a) === headerMatchKey(h))) : undefined);
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1.5, Math.abs(b) * 0.0001);
const money = (v: number) => String(Math.round(v * 100) / 100);

/** The columns of a file, by their place, that hold money: by their headings where those say, and by their cells. Not a rate, a weight or a number of something. */
export function moneyColumns(rows: string[][], at: number[], headers: string[]): number[] {
  return headers.flatMap((h, j) => {
    const w = words(h), cells = at.map((r) => String(rows[r - 1]?.[j] ?? '').trim()).filter((c) => c && !/^(?:-|nil|na|n\/a)$/i.test(c));
    const numbers = cells.filter((c) => Number.isFinite(cellNum(c)));
    if (!cells.length || numbers.length * 2 < cells.length || cells.filter((c) => DATE_LIKE.test(c)).length * 2 > cells.length) return [];
    if (/ (rate|rates|%|pct|percent) /.test(w)) return [];
    const says = TOTAL_WORD.test(w) || / (amt|debit|credit|net|taxable|inr|usd|eur|rs) /.test(w) || CHARGE_WORD.test(w);
    if (!says && (NOT_MONEY.test(w) || / (ref|reference|bill|invoice|inv|document|doc|voucher|vch|lr|gr|awb|bl|container|vehicle|truck|trips?|units?|nos|sr|sl|serial|pin|year|month) /.test(w))) return [];
    // whole numbers of one length under a heading that says nothing are codes: a vendor's, an account's
    const codes = numbers.length > 1 && numbers.every((c) => /^\d{4,}$/.test(c) && c.length === numbers[0].length);
    return says || (!codes && numbers.some((c) => Math.abs(cellNum(c)) > 28)) ? [j] : [];
  });
}
/** Why a column chosen as the bill number can't be one: it holds amounts, words, or the same few values on everyone's bills. */
export function notNumbers(h: string, rows: { value: string; carrier: string; date: string }[], what = 'bill numbers'): string | undefined {
  const w = words(h), cells = rows.filter((x) => x.value.trim() && !/^(?:-|–|nil|na|n\/a)$/i.test(x.value.trim()));
  if (!cells.length) return undefined;
  const numbers = cells.filter((x) => Number.isFinite(cellNum(x.value)));
  const named = (/ (no|number|nos|num|id|ref|reference|code|document|doc|voucher|vch) /.test(w) || (/ (invoice|bill) /.test(w) && !TAX_WORD.test(w) && !CHARGE_WORD.test(w))) && !TOTAL_WORD.test(w);
  const most = (k: number, of = cells.length) => k * 5 >= of * 4;
  if (most(numbers.length)) {
    const v = numbers.map((x) => x.value.trim());
    const pennies = v.filter((c) => /\.\d{1,2}\s*(?:-|cr|dr)?$|\d,\d{2,3}\b|[₹$€]/i.test(c)).length;
    const heading = !named && (TOTAL_WORD.test(w) || CHARGE_WORD.test(w) || TAX_WORD.test(w) || NOT_MONEY.test(w) || / (debit|credit|net|taxable|amt|hire) /.test(w));
    const round = !named && new Set(v).size > 2 && most(v.filter((c) => cellNum(c) % 50 === 0).length, v.length);
    if (pennies * 2 > v.length || heading || round) return `“${h}” looks like amounts, not ${what}`;
  }
  if (named) return undefined;
  if (most(cells.filter((x) => !/\d/.test(x.value)).length)) return `“${h}” holds words, not ${what}`;
  // one shipment may well be on many bills
  if (what !== 'bill numbers') return undefined;
  // one bill has one carrier, and not three dates
  const by = new Map<string, typeof cells>();
  for (const x of cells) by.set(x.value.trim().toLowerCase(), [...(by.get(x.value.trim().toLowerCase()) ?? []), x]);
  const shared = [...by.values()].filter((g) => new Set(g.map((x) => x.carrier.trim().toLowerCase())).size > 1 || new Set(g.map((x) => x.date.trim())).size > 2).reduce((a, g) => a + g.length, 0);
  return shared > 3 && shared * 2 > cells.length ? `“${h}” has the same few values on many bills, so it is not the bill number` : undefined;
}
/** What a column chosen as the amount is by its heading, where that is only a part of a bill: its tax, or one charge beside the freight. */
export function onlyPart(h: string): string | undefined {
  const w = words(h);
  if (TAX_WORD.test(w) && !/ (taxable|excl|excluding|before|incl|including|with|without|plus|net|gross|total) /.test(w)) return 'the tax';
  return CHARGE_WORD.test(w) && !/ (freight|linehaul|line haul|haulage|cartage|amount|total|charges|net|gross|value) /.test(w) ? 'one charge' : undefined;
}
/** The columns that hold a charge each, and those that hold tax. A heading alone is not enough: "Loading" may be a place. */
export function chargeColumns(headers: string[], records: TableRow[], fields: Field[] = []): { charges: string[]; taxes: string[] } {
  const charges: string[] = [];
  const taxes: string[] = [];
  // a column that already is something else (a minimum charge, free time) is not a charge; a place or an amount may be
  const other = new Set(fields.filter((f) => !['origin', 'destination', 'charge', 'amount', 'rate'].includes(f.key)).flatMap((f) => [f.label, ...f.aliases]).map(headerMatchKey));
  for (const h of headers) {
    if (!h || other.has(headerMatchKey(h))) continue;
    const w = words(h);
    if (TAX_WORD.test(w) && !/ (gstin|no|number|by|taxable|on|payable by|type|state|rate|code|excl|excluding|before|deducted|withholding|tds|incl|including|with) /.test(w)) {
      if (isNumeric(records, h) && !isPercent(records, h)) taxes.push(h);
    } else if (CHARGE_WORD.test(w) && !NOT_CHARGE.test(w) && !NOT_MONEY.test(w.replace(/ to pay /, ' ')) && isNumeric(records, h)) charges.push(h);
  }
  // a GST column beside CGST and SGST is their sum, not a tax of its own
  const sums = taxes.filter((h) => { const rest = taxes.filter((x) => x !== h); return rest.length > 1 && records.every((x) => near(n(x.r[h]), rest.reduce((a, y) => a + n(x.r[y]), 0))); });
  return { charges, taxes: taxes.filter((h) => !sums.includes(h)) };
}

/** Two columns of tax under one heading, as CGST and SGST are under "GST": the second, with the same heading or none, gets a name of its own. */
export function nameTaxColumns(rows: string[][]): string[][] {
  const cell = (r: string[] | undefined, j: number) => String(r?.[j] ?? '').trim();
  const isTax = (h: string) => TAX_WORD.test(words(h)) && !/ (gstin|no|number|type|rate|code|taxable) /.test(words(h));
  for (let i = 0; i < Math.min(rows.length - 1, 10); i++) {
    const head = rows[i], below = rows.slice(i + 1, i + 41).filter((r) => r.filter((c) => String(c ?? '').trim()).length > 3);
    if (head.filter((c) => String(c ?? '').trim()).length < 4 || !below.length) continue;
    const both = (j: number, same: boolean) => below.filter((r) => cell(r, j) && Number.isFinite(cellNum(cell(r, j))) && (!same || cellNum(cell(r, j)) === cellNum(cell(r, j - 1)))).length * 5 >= below.length * 4;
    const named = head.slice();
    for (let j = 1; j < Math.max(head.length, ...below.map((r) => r.length)); j++) {
      if (cell(named, j) && !(isTax(cell(head, j)) && head.slice(0, j).some((c) => String(c ?? '').trim() === cell(head, j)))) continue;
      const of = cell(head, j) || cell(head, j - 1);
      if (isTax(of) && both(j, !cell(head, j))) named[j] = `${of} (column ${head.slice(0, j).filter((c) => String(c ?? '').trim() === of).length + 1})`;
    }
    if (named.some((c, j) => c !== head[j])) return rows.map((r, k) => (k === i ? Array.from(named, (c) => c ?? '') : r));
  }
  return rows;
}
/**
 * Headings on two rows, a group above and its columns below ("Consignment" over "Day" and "Ref"), as one row: the lower word where it says
 * enough by itself and is there once, and both where it does not. The row numbers stay as they are in the file.
 */
export function joinHeadings(rows: string[][], fields: Field[]): string[][] {
  const cell = (r: string[] | undefined, j: number) => String(r?.[j] ?? '').trim();
  const wordy = (r: string[] | undefined) => (r ?? []).every((c) => !/\d{2}/.test(String(c ?? '').replace(/\d{1,2}\s*%/g, '')));
  const known = new Set(fields.flatMap((f) => [f.label, ...f.aliases]).map(headerMatchKey));
  for (let i = 0; i < Math.min(rows.length - 2, 9); i++) {
    const top = rows[i], sub = rows[i + 1];
    const subs = sub.map((_, j) => cell(sub, j)).filter(Boolean);
    const width = Math.max(top.length, sub.length);
    const group = Array.from({ length: width }, (_, j) => { let k = j; while (k > 0 && !cell(top, k)) k--; return cell(top, k); });
    // a group stands over two columns or more, and the row under the headings holds figures
    const over = Array.from({ length: width }, (_, j) => j).filter((j) => j > 0 && cell(sub, j) && cell(sub, j - 1) && group[j] && group[j] === group[j - 1]).length;
    if (subs.length < 3 || !over || top.filter((c) => String(c ?? '').trim()).length < 2 || !wordy(top) || !wordy(sub) || wordy(rows[i + 2])) continue;
    // a title line has its words at the left, and groups reach across
    if (top.reduce((a, c, j) => (String(c ?? '').trim() ? j : a), 0) < width / 2) continue;
    const count = (w: string) => subs.filter((x) => headerMatchKey(x) === headerMatchKey(w)).length;
    const joined = Array.from({ length: width }, (_, j) => {
      const low = cell(sub, j);
      if (!low) return cell(top, j);
      return (known.has(headerMatchKey(low)) && count(low) === 1) || !group[j] || group[j] === low ? low : `${group[j]} ${low}`;
    });
    return rows.map((r, k) => (k === i ? r.map(() => '') : k === i + 1 ? joined : r));
  }
  return rows;
}

const ROUTE = /^ (route|lane|sector|from to|origin destination|movement|trip route) $/;
/** One Route column ("Pune to Chennai") as an origin and a destination, where every filled cell splits in two. */
export function splitRoute(t: Table, origin: Field, destination: Field): Table {
  // "Loading" over amounts is a charge and not where the goods were loaded
  const placed = t.headers.filter((h) => !!h && !isNumeric(t.records, h));
  if (named(origin, placed) || named(destination, placed)) return t;
  const h = t.headers.find((x) => ROUTE.test(words(x)));
  if (!h) return t;
  const parts = (s: string) => {
    for (const by of [/\s+to\s+/i, /\s*(?:→|–|—|>|\/)\s*/, /\s+-\s+/, /\s*-\s*/]) {
      const p = s.split(by).map((x) => x.trim()).filter(Boolean);
      if (p.length === 2) return p;
    }
    return ['', ''];
  };
  return { ...t, headers: [own('Origin'), own('Destination'), ...t.headers], from: { ...t.from, [own('Origin')]: h, [own('Destination')]: h }, records: t.records.map((x) => { const [a, b] = parts((x.r[h] ?? '').trim()); return { ...x, r: { ...x.r, [own('Origin')]: a, [own('Destination')]: b } }; }) };
}

const PURE = / (freight|charges?|loading|unloading|detention|toll|fuel|handling|surcharge|fee|documentation|gst|tax|for|and|of|the|on|basic|road|ocean|air|hamali|storage|demurrage|terminal|seal) /g;
/** A charge and nothing else, so "Loading charges" and not "Larkspur Freight Pvt Ltd". */
const pureCharge = (s: string) => !words(s).replace(/ /g, '  ').replace(PURE, '').trim();
/**
 * A list from the accounts side, with its columns under the names the check looks for: Tally's register has the supplier under
 * Particulars and its own number beside the supplier's; SAP's vendor items have the supplier's number under Reference, what is
 * owed as a negative, and payments among the bills.
 */
export function accountsList(t: Table, fields: Field[], currencyColumn?: string): Table {
  let { headers, records } = t;
  if (!records.length) return t;
  const f = (key: string) => fields.find((x) => x.key === key);
  const at = (re: RegExp) => headers.find((h) => !!h && re.test(long(h)));
  const was = new Map<string, string>();
  const rename = (from: string, to: string) => {
    was.set(to, was.get(from) ?? from);
    headers = headers.map((h) => (h === from ? to : h));
    records = records.map((x) => { const { [from]: v, ...r } = x.r; return { ...x, r: { ...r, [to]: v ?? '' } }; });
  };
  const first = (h?: string) => { if (h) headers = [h, ...headers.filter((x) => x !== h)]; };
  const notes: string[] = [];
  const party = at(/^ particulars $/);
  if (party && !named(f('carrier'), headers) && named(f('invoice'), headers) && filled(records, party).filter(pureCharge).length * 2 < filled(records, party).length) rename(party, own('Carrier'));
  // a column is judged by what it holds: "Invoice" over 640.00 is an amount, and the number is then under Ref
  const isAmount = (h: string) => { const c = filled(records, h); return isNumeric(records, h) && c.filter((x) => /[.,]\d{2}\s*(?:-|cr|dr)?$/i.test(x)).length * 2 > c.length; };
  // the carrier's own number is the one that can come twice; ours is new each time
  const numbers = headers.filter((h) => !!h && !NOT_BILL_NUMBER.test(long(h)) && !isAmount(h) && filled(records, h).some((c) => /\d/.test(c)) && !filled(records, h).every((c) => DATE_LIKE.test(c)));
  const now = named(f('invoice'), headers);
  const nameCol = named(f('carrier'), headers);
  /** one run of numbers, always going up, across more than one carrier: our own count of entries */
  const series = (h?: string) => {
    const v = h ? filled(records, h).map((c) => /^(.*?)(\d+)$/.exec(c)) : [];
    return v.length > 3 && !!nameCol && new Set(filled(records, nameCol).map((c) => c.toLowerCase())).size > 1 && v.every((m, i) => !!m && m[1] === v[0]![1] && (i === 0 || Number(m[2]) > Number(v[i - 1]![2])));
  };
  // a bill has one date: a value on three dates, for most rows, is a code of the carrier's and no number of a bill
  const dateCol = named(f('date'), headers) ?? headers.find((h) => !!h && / date /.test(long(h)) && filled(records, h).some((c) => DATE_LIKE.test(c)));
  const code = (h: string) => {
    const by = new Map<string, { rows: number; dates: Set<string>; from: Set<string> }>();
    for (const x of records) {
      const v = (x.r[h] ?? '').trim().toLowerCase();
      if (!v) continue;
      const g = by.get(v) ?? { rows: 0, dates: new Set(), from: new Set() };
      g.rows++; g.dates.add(dateCol ? (x.r[dateCol] ?? '').trim() : String(x.row)); g.from.add(nameCol ? (x.r[nameCol] ?? '').trim().toLowerCase() : '');
      by.set(v, g);
    }
    const all = [...by.values()], rows = all.reduce((a, g) => a + g.rows, 0);
    return rows > 3 && all.filter((g) => g.dates.size > 2 || g.from.size > 1).reduce((a, g) => a + g.rows, 0) * 2 > rows;
  };
  const theirs = numbers.filter((h) => !code(h) && !/ (invoice|bill) (vendor|supplier|party|carrier|transporter) $/.test(long(h)) && PARTY.test(long(h)) && (BILL_NUMBER.test(long(h)) || / document /.test(long(h)) || (/ reference /.test(long(h)) && !/ (carrier|transporter|haulier|forwarder) /.test(long(h)) && (!now || OURS.test(long(now)) || series(now)))));
  const full = (h: string) => filled(records, h).length * 2 >= records.length;
  // a system's list of documents has the carrier's number under Reference, beside its own document number
  const system = headers.some((h) => !!h && / document number /.test(long(h))) && headers.some((h) => !!h && / (document type|posting date|company code|fiscal year|year|invoice party|vendor code|vendor number|supplier code|plant|purchasing document) /.test(long(h)));
  const unlike = (h: string) => new Set(filled(records, h).map((c) => c.toLowerCase())).size * 5 >= filled(records, h).length * 4;
  const referred = system && (!now || OURS.test(long(now))) ? numbers.find((h) => h !== now && / reference $/.test(long(h)) && full(h) && !code(h) && unlike(h)) : undefined;
  const best = theirs.find(full) ?? referred ?? (now && !OURS.test(long(now)) ? undefined : (numbers.find((h) => h !== now && BILL_NUMBER.test(long(h)) && !OURS.test(long(h)) && !/ (vendor|supplier|party|carrier|transporter) $/.test(long(h)) && !code(h) && full(h)) ?? (now ? undefined : theirs[0])));
  if (best && best !== now) {
    // a row with none of theirs keeps ours, so the bill is still read
    if (now) records = records.map((x) => ((x.r[best] ?? '').trim() ? x : { ...x, r: { ...x.r, [best]: x.r[now] ?? '' } }));
    rename(best, own('Invoice number'));
    first(own('Invoice number'));
  }
  const amountNamed = named(f('amount'), headers) ?? headers.find((h) => !!h && TOTAL_WORD.test(words(h)) && isNumeric(records, h));
  for (const h of headers.filter((x) => !!x && named(f('invoice'), [x]))) {
    if (!isAmount(h) && !(/^ (invoice|bill) $/.test(words(h)) && !amountNamed && isNumeric(records, h))) continue;
    rename(h, amountNamed ? own(`${h} (an amount)`) : GROSS);
  }
  if (!named(f('invoice'), headers)) {
    // 1, 2, 3 down the page counts the rows
    const serial = (h: string) => { const v = filled(records, h).map(Number); return v.length > 1 && v.every((x, i) => Number.isInteger(x) && x === v[0] + i) && v[0] <= 1; };
    const number = headers.find((h) => !!h && !serial(h) && /^ (ref|reference|ref no|reference no|no|number|doc|doc no|document|voucher|vch no|entry no) $/.test(words(h)) && !isAmount(h) && filled(records, h).length * 2 > records.length && !filled(records, h).every((c) => /^\d{1,2}[-/. ][\w]{1,9}[-/. ]\d{2,4}$/.test(c)));
    if (number) rename(number, own('Invoice number'));
  }
  const local = at(/^ (?:amount (?:in )?(?:local|document|company code) ?(?:currency)?|(?:local|document) currency amount) $/);
  const reference = at(/^ (?:vendor |supplier )?reference(?: document)?(?: number)? $/);
  if (local && reference) {
    rename(reference, own('Invoice number'));
    first(own('Invoice number'));
  }
  first(at(/^ (vendor|supplier) name $/) ?? (local ? at(/^ name 1 $/) : undefined));
  // the four every bill has, by what a heading means when its name is not one we list, and by what stands under it
  const most = (h: string, ok: (c: string) => boolean) => { const c = filled(records, h); return c.length > 0 && c.filter(ok).length >= c.length * 0.8; };
  const pick = (want: RegExp[], not: RegExp, holds: (h: string) => boolean) => { for (const re of want) { const h = headers.find((x) => !!x && re.test(long(x)) && !not.test(long(x)) && holds(x)); if (h) return h; } return undefined; };
  const meant: [string, string, RegExp[], RegExp, (h: string) => boolean][] = [
    ['invoice', 'Invoice number', [/ (invoice|bill) /, / reference /, / (document|voucher|challan) /], / (vendor|supplier|party|carrier|transporter|year|date|amount|value|type|total|text|name|currency|tax|gst) /, (h) => !isAmount(h) && !code(h) && !most(h, (c) => DATE_LIKE.test(c))],
    ['carrier', 'Carrier', [/ (name|names) of (the )?(vendor|supplier|party|transporter|creditor|carrier) /, / (vendor|supplier|party|transporter|carrier|creditor|haulier|payee|forwarder) .*name /, / (vendor|supplier|party|transporter|carrier|creditor|haulier|payee|forwarder) /, / (account|ledger) name /], / (number|code|date|amount|gstin|gst|pan|reference|invoice|bill|type|city|state|group) /, (h) => !isNumeric(records, h)],
    ['date', 'Invoice date', [/ (invoice|bill) date /, / document date /, / date of (invoice|bill) /, / voucher date /, / posting date /, / date /], / (due|delivery|payment|paid|pickup|dispatch|lr|entry|clearing|baseline|eway|from|to) /, (h) => most(h, (c) => DATE_LIKE.test(c) || /^\d{5}(\.\d+)?$/.test(c))],
  ];
  for (const [key, name, want, not, holds] of meant) {
    if (named(f(key), headers)) continue;
    const h = pick(want, not, holds);
    if (h) { rename(h, own(name)); first(own(name)); }
  }
  if (!local && !named(f('amount'), headers) && !headers.some((h) => !!h && / (total|bill|invoice|grand|gross) /.test(words(h)) && TOTAL_WORD.test(words(h)) && isNumeric(records, h))) {
    const money = (h: string) => isNumeric(records, h) && !isPercent(records, h);
    const not = / (tax|cgst|sgst|igst|gst|tds|balance|paid|advance|quantity|rate|number|date) /;
    const net = pick([/ (taxable|basic|net|assessable) (amount|value) /, / (taxable|basic|net|assessable) /], not, money);
    const all = net ?? pick([/ (amount|value|gross|total) /, / (debit|credit) /], not, money);
    if (all) rename(all, net ? AMOUNT : GROSS);
  }
  // a currency column by any name, and never the document's beside an amount in our own currency
  const inOurs = !!local && / (local|company code) /.test(long(local));
  if (!named(f('currency'), headers) || inOurs) {
    const had = named(f('currency'), headers);
    const c = headers.find((h) => !!h && most(h, (x) => CODES.test(x)) && (!inOurs || / local /.test(long(h))));
    if (currencyColumn && headers.includes(currencyColumn)) { rename(currencyColumn, CURRENCY); first(CURRENCY); }
    else if (c && c !== had) { rename(c, CURRENCY); first(CURRENCY); }
    else if (inOurs && had && !/ local /.test(long(had))) rename(had, own(`${had} (the document’s)`));
  }
  // a file with the foreign amount and the rupee one: the currency is the foreign one's, and the rupees are rupees
  // the weight and the price for it, in a file that says "Charged" under "Weight (MT)" and "Rs. / tonne" under "Rate"
  const unitOf = (h: string) => (/ (mt|pmt|ton|tons|tonne|tonnes) /.test(words(h)) ? 'mt' : / (kg|kgs) /.test(words(h)) ? 'kg' : '');
  if (f('weight') && !named(f('weight'), headers)) {
    const h = pick([/ (charged|chargeable|billed) .*(weight|wt|wgt) | (weight|wt|wgt) .*(charged|chargeable|billed) /, / (weight|wt|wgt) /], / (rate|amount|slab|minimum|min|inr|rs|type|unit|per) /, (x) => isNumeric(records, x));
    if (h) rename(h, own(unitOf(h) === 'mt' ? 'Weight MT' : 'Weight kg'));
  }
  if (f('unitRate') && !named(f('unitRate'), headers)) {
    const h = headers.find((x) => !!x && !!unitOf(x) && (/ rate /.test(words(x)) || (/ (rs|inr|rupees) /.test(words(x)) || /₹/.test(x))) && isNumeric(records, x));
    if (h) rename(h, own('Unit rate'));
  }
  const inCol = named(f('currency'), headers);
  const chargeCol = named(f('charge'), headers);
  const abroad = inCol ? records.filter((x) => { const c = (x.r[inCol] ?? '').trim(); return !!c && !/^(?:inr|rs\.?|₹|rupees?)$/i.test(c); }) : [];
  let doubtful = '';
  let foreignCols: Table['foreign'];
  if (inCol && abroad.length) {
    const cols = headers.filter((h) => !!h && h !== inCol && isNumeric(abroad, h) && (!isPercent(records, h) || / (amount|value|total) /.test(long(h))) && !most(h, (c) => DATE_LIKE.test(c)) && !named(f('invoice'), [h]) && !named(f('ref'), [h])).slice(0, 12);
    const rates = headers.filter((h) => !!h && h !== inCol && isNumeric(abroad, h)).slice(0, 14);
    const sample = abroad.slice(0, 40);
    const worth = (r: string, a: string, x: string) => sample.filter((y) => n(y.r[x]) > 1.5 && n(y.r[a]) && Math.abs(n(y.r[a]) * n(y.r[x]) - n(y.r[r])) <= Math.max(1, Math.abs(n(y.r[r])) * 0.01)).length * 2 > sample.length;
    let three: { rupees: string; foreign: string; rate: string } | undefined;
    for (const r of cols) for (const a of cols) for (const x of rates) if (!three && r !== a && r !== x && a !== x && !TAX_WORD.test(words(r)) && worth(r, a, x)) three = { rupees: r, foreign: a, rate: x };
    const says = (h: string) => / (inr|rs|rupees?|₹|home|base|functional|company code) /.test(words(h).replace(/₹/g, ' ₹ ')) || / local /.test(long(h));
    const bySay = three ? undefined : cols.find((h) => says(h) && !TAX_WORD.test(words(h)) && !/ rate /.test(words(h)));
    const rupees = three?.rupees ?? bySay;
    if (rupees) {
      const foreign = three?.foreign ?? cols.find((h) => h !== rupees && !TAX_WORD.test(words(h)) && / (amount|value|total|currency) /.test(long(h)));
      if (foreign) {
        foreignCols = { amount: was.get(foreign) ?? foreign, currency: was.get(inCol) ?? inCol };
        // the row's own sum: what it says in the other currency, at the rate it gives, should be what it says in rupees
        if (three) records = records.map((x) => { const a = n(x.r[foreign]), at = n(x.r[three!.rate]), said = n(x.r[rupees]), due = a * at; return abroad.some((y) => y.row === x.row) && a && at > 1.5 && said && Math.abs(due - said) > Math.max(1, Math.abs(due) * 0.01) ? { ...x, r: { ...x.r, [FX]: [a, (x.r[inCol] ?? '').trim(), at, said].join('|') } } : x; });
        // a row in rupees may have its amount under the foreign heading only
        records = records.map((x) => ((x.r[rupees] ?? '').trim() ? x : { ...x, r: { ...x.r, [rupees]: x.r[foreign] ?? '' } }));
        notes.push(`Amounts are in rupees, from “${was.get(rupees) ?? rupees}”. “${was.get(foreign) ?? foreign}” is in another currency.`);
        rename(foreign, own('In another currency'));
      }
      if (three) rename(three.rate, own(`${three.rate} (exchange rate)`));
      rename(inCol, own(`${inCol} (foreign)`));
      if (named(f('amount'), headers) !== rupees && !/ (total|bill|invoice|grand|gross) /.test(words(rupees))) rename(rupees, headers.some((h) => !!h && TAX_WORD.test(words(h)) && isNumeric(records, h)) || (!!chargeCol && filled(records, chargeCol).filter(looksLikeCharge).length * 2 > filled(records, chargeCol).length) ? AMOUNT : GROSS);
    } else if (cols.some((a) => cols.some((r) => { const v = sample.map((x) => n(x.r[r]) / (n(x.r[a]) || NaN)).filter(Number.isFinite).sort((x, y) => x - y); const mid = v[v.length >> 1]; return v.length > 1 && mid > 15 && v.every((x) => Math.abs(x / mid - 1) < 0.15); })))
      // one column is always about the same many times another, as rupees are of dollars
      doubtful = 'the file has amounts in more than one currency, and it is not clear which column is in which';
  }
  // payments, receipts and transfers are not bills
  const type = at(/^ (document type|document ty|type|voucher type|transaction type|txn type|entry type) $/);
  const paid = type ? records.filter((x) => /^(kz|zp|zv|payment|receipt|contra|bank|pmt|pymt)/i.test((x.r[type] ?? '').trim())) : [];
  if (paid.length && paid.length < records.length) {
    notes.push(`${paid.length} payment row${paid.length === 1 ? '' : 's'} left out.`);
    records = records.filter((x) => !paid.includes(x));
  }
  // where most bills are negative, that is the side they are on: every money column is turned round with them
  const main = local ?? named(f('amount'), headers) ?? at(/^ gross amount $/) ?? headers.find((h) => !!h && TOTAL_WORD.test(words(h)) && isNumeric(records, h));
  const bills = type ? records.filter((x) => /^(kr|re|rn|purchase|invoice|bill)/i.test((x.r[type] ?? '').trim())) : [];
  const numberCol = named(f('invoice'), headers);
  // judged a bill at a time, and only over a few of them unless the file says which rows are bills: a credit note by itself is a credit
  const owed = (h: string, rows: TableRow[]) => {
    const sums = new Map<string, number>();
    for (const x of rows) { const k = numberCol ? (x.r[numberCol] ?? '').trim() : String(x.row); sums.set(k, (sums.get(k) ?? 0) + n(x.r[h])); }
    const v = [...sums.values()].filter(Boolean);
    return v.length > (bills.length ? 0 : 2) && v.filter((x) => x < 0).length * 2 > v.length;
  };
  const below = (h: string, rows: TableRow[]) => { const v = rows.map((x) => n(x.r[h])).filter(Boolean); return v.filter((x) => x < 0).length * 2 > v.length; };
  if (main && owed(main, bills.length ? bills : records)) {
    const turn = headers.filter((h) => !!h && isNumeric(records, h) && (h === main || below(h, records)));
    notes.push('Bills are negative in this list, as what is owed, so the signs were turned round.');
    records = records.map((x) => ({ ...x, r: { ...x.r, ...Object.fromEntries(turn.filter((h) => (x.r[h] ?? '').trim() && Number.isFinite(cellNum(x.r[h]))).map((h) => [h, money(-n(x.r[h]))])) } }));
  }
  // a balance runs on from row to row: each is the one before with another column added or taken off
  if (main) {
    const at = records.map((x) => n(x.r[main]));
    const step = at.length > 3 && headers.some((h) => !!h && h !== main && isNumeric(records, h) && records.slice(1).filter((x, i) => n(x.r[h]) && near(Math.abs(at[i + 1] - at[i]), Math.abs(n(x.r[h])))).length >= (at.length - 1) * 0.8);
    if (step || / (balance|outstanding|closing|running|cumulative) /.test(words(was.get(main) ?? main))) doubtful ||= `“${was.get(main) ?? main}” behaves like a running balance`;
  }
  if (doubtful) records = records.map((x) => ({ ...x, r: { ...x.r, [DOUBT]: doubtful } }));
  // a credit note entered as a plus is a credit all the same
  const texts = headers.filter((h) => !!h && !isNumeric(records, h));
  const kinds = texts.filter((h) => / (type|category|kind|nature|class) /.test(long(h)));
  // "Credit" alone is a credit note only beside rows called invoices; on every row it is the side of the ledger
  const isKind = (h: string, c: string) => /^(?:kg|rg|cn|c\/n|crn|cr ?note|cr\.? ?note|crnote|sales return|purchase return)$|credit (?:note|memo)|debit note \(?supplier/i.test(c) || (/^(?:credit|cr\.?)$/i.test(c) && records.some((y) => /^(?:inv|bill|purchase|re$|kr$)/i.test((y.r[h] ?? '').trim())));
  const isCredit = (x: TableRow) => kinds.some((h) => isKind(h, (x.r[h] ?? '').trim())) || texts.some((h) => CREDIT_ROW.test((x.r[h] ?? '').trim()) && !CREDIT_LATER.test(x.r[h] ?? ''));
  if (main) {
    const cols = headers.filter((h) => !!h && isNumeric(records, h) && (h === main || TAX_WORD.test(words(h)) || TOTAL_WORD.test(words(h)) || CHARGE_WORD.test(words(h))) && !isPercent(records, h));
    const count = (ok: (x: TableRow) => boolean) => records.filter(ok).length;
    const from = (x: TableRow) => (nameCol ? (x.r[nameCol] ?? '').trim().toLowerCase() : '');
    // its number alone only says what it may be, and only where the carrier's other numbers start otherwise
    const byNumber = (x: TableRow) => !!numberCol && CREDIT_NUMBER.test(x.r[numberCol] ?? '') && count((y) => from(y) === from(x) && CREDIT_NUMBER.test(y.r[numberCol] ?? '')) * 3 <= count((y) => from(y) === from(x));
    records = records.map((x) => {
      if (!(n(x.r[main]) > 0)) return x;
      if (isCredit(x)) return { ...x, r: { ...x.r, ...Object.fromEntries(cols.filter((h) => n(x.r[h])).map((h) => [h, money(-Math.abs(n(x.r[h])))])), [PLUS]: 'said' } };
      const as = texts.some((h) => CREDIT_SAID.test(x.r[h] ?? '') && !CREDIT_LATER.test(x.r[h] ?? '')) ? 'mentioned' : byNumber(x) ? 'number' : '';
      return as ? { ...x, r: { ...x.r, [PLUS]: as } } : x;
    });
  }
  // an entry that says it takes another back does, though it was typed as a plus
  if (main) {
    const cols = headers.filter((h) => !!h && isNumeric(records, h) && (h === main || TAX_WORD.test(words(h)) || TOTAL_WORD.test(words(h)) || CHARGE_WORD.test(words(h))) && !isPercent(records, h));
    const back = (x: TableRow) => texts.some((h) => TAKES_BACK.test(x.r[h] ?? '') && !ONLY_SPEAKS.test(x.r[h] ?? ''));
    records = records.map((x) => (n(x.r[main]) > 0 && back(x) ? { ...x, r: { ...x.r, ...Object.fromEntries(cols.filter((h) => n(x.r[h])).map((h) => [h, money(-Math.abs(n(x.r[h])))])) } } : x));
  }
  if (main) {
    const taxed = headers.filter((h) => !!h && h !== main && TAX_WORD.test(words(h)) && isNumeric(records, h) && !isPercent(records, h));
    records = records.map((x) => (n(x.r[main]) < 0 && taxed.some((h) => n(x.r[h]) > 0) ? { ...x, r: { ...x.r, ...Object.fromEntries(taxed.filter((h) => n(x.r[h]) > 0).map((h) => [h, money(-n(x.r[h]))])) } } : x));
  }
  if (local) {
    rename(local, GROSS);
  }
  const number = named(f('invoice'), headers);
  const heading = number ? long(was.get(number) ?? number) : '';
  const entry = !!number && !PARTY.test(heading) && ((OURS.test(heading) && !BILL_NUMBER.test(heading)) || / (our|internal|system) /.test(heading) || series(number));
  return { headers, records, from: { ...t.from, ...Object.fromEntries(was) }, ...(foreignCols ? { foreign: foreignCols } : {}), readAs: { bills: 0, chargesEach: 0, charges: [], tax: [], leftOut: [], ...(entry ? { entryNumber: true as const } : {}), ...(number ? { billNumber: was.get(number) ?? number } : {}), ...(notes.length ? { notes } : {}) } };
}

/** Invoice rows with a column for each charge, or with the tax inside each line, as one row for each charge. */
export function unfoldInvoices(t: Table, fields: Field[]): Table {
  const { headers, records } = t;
  if (!records.length || new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length) return t;
  const notes = { ...(t.readAs?.billNumber ? { billNumber: t.readAs.billNumber } : {}), ...(t.readAs?.entryNumber ? { entryNumber: true as const } : {}), ...(t.readAs?.notes?.length ? { notes: t.readAs.notes } : {}) };
  const f = (key: string) => fields.find((x) => x.key === key);
  const chargeCol = named(f('charge'), headers);
  const { charges, taxes } = chargeColumns(headers, records, fields);
  const usual = (tax: number, base: number) => base > 0 && [5, 12, 18].some((p) => Math.abs((tax / base) * 100 - p) < 0.06);
  const invoiceCol = named(f('invoice'), headers);
  const carrierCol = named(f('carrier'), headers), dateCol = named(f('date'), headers);
  // two carriers may use one number, and one number on two dates is two bills
  const billOf = (x: TableRow) => (invoiceCol ? [invoiceCol, carrierCol, dateCol].map((h) => (h ? (x.r[h] ?? '').trim().toLowerCase() : '')).join('|') : String(x.row));
  const bills = new Set(records.map(billOf)).size;
  // a column of goods ("Item") is not a list of charges when the charges have columns of their own
  // nor is one left blank on most rows
  const listed = !!chargeCol && filled(records, chargeCol).length * 2 >= records.length && filled(records, chargeCol).filter(looksLikeCharge).length * 2 >= filled(records, chargeCol).length;
  const totals = headers.filter((h) => h && TOTAL_WORD.test(words(h)) && !/ (tds|taxable|paid|payable|advance|balance|declared|goods|weight|wt|qty|no) /.test(words(h)) && !charges.includes(h) && !taxes.includes(h) && isNumeric(records, h));

  const groups = new Map<string, TableRow[]>();
  for (const x of records) groups.set(billOf(x), [...(groups.get(billOf(x)) ?? []), x]);
  const round = headers.find((h) => / (round off|rounding|roundoff) /.test(words(h)));
  const roundOf = (x: TableRow) => (round ? n(x.r[round]) : 0);
  /** The column that is each row's sum, or the same on every row of a bill and the bill's sum; and what each bill says it comes to. */
  const totalOf = (sumOf: (x: TableRow) => number, from: string[]) => {
    const byRow = (h: string) => records.filter((x) => near(n(x.r[h]), sumOf(x) + roundOf(x))).length / records.length;
    const oneTotal = (h: string, g: TableRow[]) => g.length > 1 && g.every((x) => n(x.r[h]) === n(g[0].r[h]));
    const byBill = (h: string) => [...groups.values()].filter((g) => oneTotal(h, g) && near(n(g[0].r[h]), g.reduce((a, x) => a + sumOf(x) + roundOf(x), 0))).length / groups.size;
    const full = from.filter((h) => !/ net /.test(words(h)));
    const rowTotal = full.map((h) => ({ h, s: byRow(h) })).sort((a, b) => b.s - a.s)[0];
    const billTotal = full.map((h) => ({ h, s: byBill(h) })).sort((a, b) => b.s - a.s)[0];
    const perBill = !!billTotal && billTotal.s > (rowTotal?.s ?? 0);
    // a total that never agrees is still the total where its heading says so
    const total = perBill ? billTotal.h : rowTotal && (rowTotal.s > 0 || / (total|bill|invoice|grand) /.test(words(rowTotal.h))) ? rowTotal.h : undefined;
    const stated = new Map([...groups].map(([k, g]) => [k, total ? (perBill ? n(g[0].r[total]) : g.reduce((a, x) => a + n(x.r[total]), 0)) - g.reduce((a, x) => a + roundOf(x), 0) : undefined] as const));
    return { total, stated };
  };

  // a column no heading explains is tax when its amounts are: a usual rate of the row's own amount, on nearly every row that has one
  const amountName = named(f('amount'), headers.filter((h) => !/total/i.test(h)));
  const beforeTax = (x: TableRow) => (listed || !charges.length ? (amountName ? n(x.r[amountName]) : 0) : charges.reduce((a, h) => a + n(x.r[h]), 0));
  const known = new Set(fields.flatMap((x) => [x.label, ...x.aliases]).map(headerMatchKey));
  if (!taxes.length)
    for (const h of headers) {
      if (!h || h === amountName || charges.includes(h) || known.has(headerMatchKey(h)) || totals.includes(h) || NOT_CHARGE.test(words(h)) || !isNumeric(records, h) || isPercent(records, h)) continue;
      const some = records.filter((x) => n(x.r[h]) > 0);
      if (some.length > 1 && some.filter((x) => usual(n(x.r[h]), beforeTax(x))).length >= some.length * 0.8) taxes.push(h);
    }
  // the tax of a bill may stand on each of its lines: it is then one tax, counted on the first. The sums say which it is
  const rowTax = (x: TableRow) => taxes.reduce((a, h) => a + n(x.r[h]), 0);
  const agrees = (x: TableRow, base: number, tax: number) => usual(tax, base) || totals.some((h) => h !== amountName && near(n(x.r[h]), base + tax));
  const several = [...groups.values()].filter((g) => g.length > 1 && rowTax(g[0]) && g.every((x) => rowTax(x) === rowTax(g[0])));
  const perBill = several.filter((g) => agrees(g[0], g.reduce((a, x) => a + beforeTax(x), 0), rowTax(g[0]))).length;
  const perLine = several.filter((g) => g.every((x) => agrees(x, beforeTax(x), rowTax(x)))).length;
  const once = perBill > perLine;
  // a rate named on the row ("GST %" 5) beside another charged
  const pct = (raw: string | undefined) => { const v = Number((raw ?? '').replace(/%/g, '').trim() || NaN); return Number.isFinite(v) ? v : 0; };
  const rateCols = headers.filter((h) => !!h && !taxes.includes(h) && TAX_WORD.test(words(h)) && !/ (gstin|number|no|type|state|by) /.test(words(h)) && filled(records, h).length > 0 && filled(records, h).every((c) => /^\d{1,2}(?:\.\d+)?\s*%?$/.test(c)));
  const saidOf = (x: TableRow, base: number) => {
    if (once || !(base > 0) || !(rowTax(x) > 0)) return {};
    const said = rateCols.reduce((a, h) => a + pct(x.r[h]), 0);
    if (said > 0) return { [SAID]: String(said) };
    // "GST 5%" over the amount names the rate too: one such column, or the two halves of one tax
    const used = taxes.filter((h) => n(x.r[h]));
    const rates = used.map((h) => Number(/(\d{1,2}(?:\.\d+)?)\s*%/.exec(h)?.[1] ?? 0));
    const halves = used.length === 2 && used.some((h) => / cgst /.test(words(h))) && used.some((h) => / (sgst|utgst) /.test(words(h)));
    return rates.every(Boolean) && (used.length === 1 || halves) ? { [SAID]: `${+rates.reduce((a, r) => a + r, 0).toFixed(3)} in the heading` } : {};
  };
  const taxCell = (x: TableRow, h: string) => (once && groups.get(billOf(x))![0] !== x ? 0 : n(x.r[h]));
  const taxOf = (x: TableRow) => taxes.reduce((a, h) => a + taxCell(x, h), 0);
  const passed = new Set<string>();
  const marks = (x: TableRow): Record<string, string> => ({ ...(x.r[PLUS] ? { [PLUS]: x.r[PLUS] } : {}), ...(x.r[DOUBT] ? { [DOUBT]: x.r[DOUBT] } : {}), ...(x.r[FX] ? { [FX]: x.r[FX] } : {}) });
  if (listed || !charges.length) {
    const amountCol = named(f('amount'), headers.filter((h) => !/total/i.test(h)));
    // an amount for each charge named, and no tax beside it: the file is already as it is read, but for a tax the amount may hold
    const asIs = { headers, records, from: t.from, readAs: { bills, chargesEach: Math.max(...[...groups.values()].map((g) => g.length)), charges: [], tax: [], leftOut: [], ...notes } };
    if (listed && !taxes.length && amountCol) return asIs;
    const from = amountCol ?? totals.find((h) => / (total|bill|invoice|grand|gross) /.test(words(h)));
    if (!from) return { headers, records, from: t.from };
    const qty = named(f('qty'), headers), rate = named(f('unitRate'), headers);
    const votes = records.map((x) => {
      const a = n(x.r[from]), tax = taxOf(x);
      if (!a || !tax || once) return 0;
      const worked = qty && rate ? n(x.r[qty]) * n(x.r[rate]) : 0;
      if (worked && near(a, worked)) return -1;
      if (worked && near(a, worked + tax)) return 1;
      return usual(tax, a) ? -1 : usual(tax, a - tax) ? 1 : 0;
    });
    const holdsTax = votes.reduce((a: number, b) => a + b, 0) > 0;
    const net = (x: TableRow) => n(x.r[from]) - (holdsTax ? taxOf(x) : 0);
    const { total, stated } = totalOf((x) => net(x) + taxOf(x), taxes.length ? totals.filter((h) => h !== from) : []);
    // the charge is named only where the column names charges and the tax beside it says the amount is the charge's own
    const split = listed && taxes.length > 0;
    const mine = [AMOUNT, ...(split ? [] : [CHARGE]), ...(total ? [TOTAL] : [])];
    const keep = headers.filter((h) => h && h !== from && h !== total && !taxes.includes(h) && !mine.includes(h));
    const chargeName = split ? chargeCol! : CHARGE;
    return {
      from: { ...t.from, [AMOUNT]: t.from?.[from] ?? from, ...(total ? { [TOTAL]: total } : {}) },
      headers: [...mine, ...keep],
      records: records.flatMap((x) => {
        const base: Record<string, string> = { ...Object.fromEntries(keep.map((h) => [h, x.r[h] ?? ''])), ...marks(x) };
        const said = stated.get(billOf(x));
        if (said != null) base[TOTAL] = money(said);
        const raw = x.r[from] ?? '';
        const own = { row: x.row, r: { ...base, [chargeName]: split ? base[chargeName] : NOT_SPLIT, [AMOUNT]: holdsTax && raw.trim() && Number.isFinite(cellNum(raw)) ? money(net(x)) : raw } };
        const extra = taxes.filter((h) => taxCell(x, h)).map((h) => ({ row: x.row, r: { ...base, ...(qty ? { [qty]: '' } : {}), ...(rate ? { [rate]: '' } : {}), ...saidOf(x, net(x)), [chargeName]: h, [AMOUNT]: x.r[h] } }));
        return [own, ...extra];
      }),
      readAs: { bills, chargesEach: 1, charges: [], tax: taxes, leftOut: [], ...(split ? {} : { total: total ?? t.from?.[from] ?? from }), ...notes },
    };
  }

  // sums paid for the customer and passed on (duty, port dues): columns that together are what nearly every bill's total has over the charges
  const pick2 = totalOf((x) => charges.reduce((a, h) => a + n(x.r[h]), 0) + taxOf(x), totals);
  if (pick2.total) {
    const own2 = new Set(fields.filter((x) => !['amount', 'total', 'charge'].includes(x.key)).flatMap((x) => [x.label, ...x.aliases]).map(headerMatchKey));
    const spare = headers.filter((h) => h && h !== pick2.total && !own2.has(headerMatchKey(h)) && !charges.includes(h) && !taxes.includes(h) && !/ (tds|tcs|round off|rounding|roundoff|balance|gross|total|subtotal|taxable|net|declared) /.test(words(h)) && isNumeric(records, h) && !/ (rate|rates|%|pct|percent|no|number|date|weight|wt|wgt|kg|kgs|mt|ton|tons|tonnes?|qty|quantity|km|kms|days?|hours?|hsn|sac|code|pin|id|packages?|year) /.test(words(h))).slice(0, 8);
    const list = [...groups].map(([k, g]) => ({ gap: (pick2.stated.get(k) ?? 0) - g.reduce((a, x) => a + charges.reduce((b, h) => b + n(x.r[h]), 0) + taxOf(x), 0), g })).slice(0, 200);
    if (list.length > 2 && list.filter((x) => x.gap > 1.5).length * 2 >= list.length)
      for (let m = (1 << spare.length) - 1; m > 0; m--) {
        const some = spare.filter((_, i) => m & (1 << i));
        if (some.length < 2 || list.filter((x) => near(x.g.reduce((a, y) => a + some.reduce((b, h) => b + n(y.r[h]), 0), 0), x.gap)).length * 5 < list.length * 4) continue;
        charges.push(...some);
        break;
      }
  }
  // where the tax is a usual rate of only some of the charges on nearly every bill, the others were passed on without it
  const taxedRows = taxes.length ? records.filter((x) => taxOf(x) > 0).slice(0, 200) : [];
  const fits = (on: string[]) => taxedRows.filter((x) => usual(taxOf(x), on.reduce((a, h) => a + n(x.r[h]), 0))).length * 5 >= taxedRows.length * 4;
  if (!once && taxedRows.length > 3 && charges.length > 1 && charges.length < 11 && !fits(charges)) {
    const ways = Array.from({ length: (1 << charges.length) - 2 }, (_, i) => charges.filter((_h, j) => (i + 1) & (1 << j))).sort((a, b) => b.length - a.length);
    const on = ways.find(fits);
    if (on) for (const h of charges) if (!on.includes(h)) passed.add(h);
  }

  // one row a bill (or a consignment), a column for each charge
  const sumOf = (x: TableRow) => charges.reduce((a, h) => a + n(x.r[h]), 0) + taxOf(x);
  const { total, stated } = totalOf(sumOf, totals);
  // a number that is a reference, a place code or a weight is kept for its own field, never taken for money
  const isField = new Set(fields.filter((x) => !['amount', 'total', 'charge'].includes(x.key)).flatMap((x) => [x.label, ...x.aliases]).map(headerMatchKey));
  const others = headers.filter((h) => h && h !== total && !isField.has(headerMatchKey(h)) && !charges.includes(h) && !taxes.includes(h) && isNumeric(records, h) && !NOT_MONEY.test(words(h)));
  const unread = others.filter((h) => !NOT_CHARGE.test(words(h)));
  const keep = headers.filter((h) => h && !charges.includes(h) && !taxes.includes(h) && !others.includes(h) && h !== total && ![CHARGE, AMOUNT, TOTAL].includes(h));
  const unit = named(f('unitRate'), keep);
  return {
    from: { ...t.from, ...(total ? { [TOTAL]: total } : {}) },
    headers: [CHARGE, AMOUNT, ...(total ? [TOTAL] : []), ...keep],
    records: records.flatMap((x) => {
      const g = groups.get(billOf(x))!;
      const s = stated.get(billOf(x));
      const gap = s == null ? 0 : s - g.reduce((a, y) => a + sumOf(y), 0);
      const why = gap > 1.5 ? unread.find((h) => near(g.reduce((a, y) => a + n(y.r[h]), 0), gap)) : undefined;
      const base: Record<string, string> = { ...Object.fromEntries(keep.map((h) => [h, x.r[h] ?? ''])), ...marks(x) };
      if (s != null) base[TOTAL] = money(s);
      if (Math.abs(gap) > 1.5) base[GAP] = money(gap);
      if (why) base[GAP_COLUMN] = why;
      const cells = [...charges, ...taxes.filter((h) => taxCell(x, h))].filter((h) => (x.r[h] ?? '').trim() && !(n(x.r[h]) === 0 && Number.isFinite(cellNum(x.r[h]))) && !/^(?:-|nil|na|n\/a)$/i.test(x.r[h].trim()));
      return cells.map((h, i) => ({ row: x.row, r: { ...base, ...(unit && i ? { [unit]: '' } : {}), ...(taxes.includes(h) ? saidOf(x, beforeTax(x) - [...passed].reduce((a, y) => a + n(x.r[y]), 0)) : {}), ...(passed.has(h) ? { [AT_COST]: 'yes' } : {}), [CHARGE]: h, [AMOUNT]: x.r[h] } }));
    }),
    readAs: { bills, chargesEach: Math.max(...records.map((x) => charges.filter((h) => n(x.r[h])).length)), charges, tax: taxes, leftOut: others, ...(total ? { total } : {}), ...notes },
  };
}

const RATE = own('Rate'), PER = own('Per');
const SIZE = /^(?:rate\s*)?(?:(20|40|45)\s*(?:'|ft|feet|foot)?\s*((?:gp|dv|dc|std|hc|hq|rf|reefer)?(?:\s*\/\s*(?:gp|dv|dc|hc|hq))?)|(\d+(?:\.\d+)?\s*(?:ft|feet|mt|ton|tonne)s?\s*(?:mxl|sxl|xl|open|closed|container|truck)?))$/i;
/** A heading that names a container or truck size, as the equipment it is for ("40' GP/HC" is two). */
function sizesOf(h: string): string[] {
  const m = SIZE.exec(h.replace(/[’`"]/g, "'").replace(/\(([^)]*)\)/g, ' ').replace(/\b(?:inr|usd|eur|rs\.?|rate|container)\b/gi, ' ').replace(/\s+/g, ' ').trim());
  if (!m) return [];
  if (m[3]) return [m[3]];
  const kinds = m[2].split('/').map((k) => k.trim()).filter(Boolean);
  return (kinds.length ? kinds : ['GP']).map((k) => m[1] + k.toUpperCase());
}
const ccyIn = (h: string) => (/\busd\b|us\$|\$/i.test(h) ? 'USD' : /\beur\b|€/i.test(h) ? 'EUR' : /\binr\b|₹|\brs\b/i.test(h) ? 'INR' : '');
/** What a rate heading says the rate is per ("Rate per MT per km", "Rate/kg"). */
export const perIn = (h: string) => /(?:\bper\s+|\/\s*)(.+?)\s*\)?$/i.exec(h.replace(/\((?:inr|usd|eur|rs\.?|₹)\)/gi, '').trim())?.[1].trim() ?? '';

/** Rate rows with a column for each size, or for each charge, as one row for each rate. */
export function unfoldRates(t: Table, fields: Field[]): Table {
  const { records } = t;
  let headers = t.headers;
  if (!records.length || new Set(headers.filter(Boolean)).size !== headers.filter(Boolean).length) return t;
  const f = (key: string) => fields.find((x) => x.key === key);
  // From and To are places here unless their cells are dates
  let rows = records;
  const from: Record<string, string> = { ...t.from };
  const rename = (a: string, to: string) => {
    from[to] = a;
    headers = headers.map((h) => (h === a ? to : h));
    rows = rows.map((x) => { const { [a]: v, ...r } = x.r; return { ...x, r: { ...r, [to]: v ?? '' } }; });
  };
  for (const [key, place] of [['from', 'From place'], ['to', 'To place'], ['loading', 'From place'], ['unloading', 'To place']] as const) {
    const h = headers.includes(own(place)) ? undefined : headers.find((x) => headerMatchKey(x) === key);
    const cells = h ? filled(rows, h) : [];
    if (h && cells.length && cells.every((c) => /[a-z]{3}/i.test(c) && !/\d{4}|\d[-/ ]/.test(c))) rename(h, own(place));
  }
  // a port's own charges apply on every lane out of it
  const port = headers.find((h) => / (port|sys port|port name|load port|loading port) $/.test(words(h)));
  if (port && !named(f('origin'), headers)) rename(port, own('Origin'));
  if (named(f('origin'), headers) && !named(f('destination'), headers) && port) {
    headers = [...headers, own('Destination')];
    rows = rows.map((x) => ({ ...x, r: { ...x.r, [own('Destination')]: '' } }));
  }
  const chargeCol = named(f('charge'), headers);
  const sizes = headers.filter((h) => h && sizesOf(h).length && isNumeric(rows, h));
  const equipmentCol = named(f('equipment'), headers) ?? own('Equipment');
  const currencyCol = named(f('currency'), headers);
  if (sizes.length) {
    const keep = headers.filter((h) => !sizes.includes(h));
    const out = rows.flatMap((x) => sizes.filter((h) => (x.r[h] ?? '').trim() && !/^(?:-|nil|na|n\/a)$/i.test(x.r[h].trim())).flatMap((h) => sizesOf(h).map((e) => ({ row: x.row, r: { ...x.r, [RATE]: x.r[h], [equipmentCol]: e, [CELL]: h, ...(!currencyCol && ccyIn(h) ? { [CURRENCY]: ccyIn(h) } : {}) } as Record<string, string> }))));
    return { from, headers: [...new Set([RATE, equipmentCol, ...(!currencyCol && sizes.some(ccyIn) ? [CURRENCY] : []), ...keep])], records: out };
  }
  if (chargeCol) return { ...t, from, headers, records: rows };
  const { charges } = chargeColumns(headers, rows, fields);
  const pct = headers.filter((h) => / (fuel|fsc|diesel|baf) /.test(words(h)) && isNumeric(rows, h) && (/%|pct|percent/i.test(h) || filled(rows, h).every((c) => /%/.test(c))));
  const rateCol = headers.find((h) => named(f('rate'), [h]) && isNumeric(rows, h)) ?? headers.find((h) => /^ (rate|price|tariff|base rate|basic freight|freight rate|freight) /.test(words(h)) && !pct.includes(h) && isNumeric(rows, h));
  if (!rateCol) return { ...t, from, headers, records: rows };
  const extra = [...charges.filter((h) => h !== rateCol && !pct.includes(h)), ...pct];
  const perCol = named(f('per'), headers);
  const per = perCol ? '' : perIn(rateCol);
  if (!extra.length && !per && rateCol === named(f('rate'), headers)) return { ...t, from, headers, records: rows };
  const keep = headers.filter((h) => !extra.includes(h) && h !== rateCol);
  return {
    from: { ...from, [RATE]: rateCol },
    headers: [RATE, CHARGE, ...(perCol ? [perCol] : [PER]), ...keep.filter((h) => h !== perCol)],
    records: rows.flatMap((x) => {
      const base = Object.fromEntries(keep.map((h) => [h, x.r[h] ?? '']));
      const first = { row: x.row, r: { ...base, [RATE]: x.r[rateCol] ?? '', [CHARGE]: '', [perCol ?? PER]: perCol ? (x.r[perCol] ?? '') : per } };
      const rest = extra.filter((h) => (x.r[h] ?? '').trim() && !(n(x.r[h]) === 0 && Number.isFinite(cellNum(x.r[h])))).map((h) => {
        // a charge by time needs its free time, which a column of its own does not give; fuel in a bare column may be a percentage
        const open = / (detention|halting|demurrage|storage) /.test(words(h));
        return { row: x.row, r: { ...base, [RATE]: open ? '' : pct.includes(h) ? `${x.r[h].replace(/%/g, '').trim()}%` : x.r[h], [CHARGE]: h.replace(/%/g, '').trim(), [perCol ?? PER]: open ? 'clause' : pct.includes(h) ? 'percent' : perIn(h) || 'shipment' } };
      });
      return [first, ...rest];
    }),
  };
}
