// Carrier invoices that arrive as PDFs, for the free invoice audit (#1349): the text of each page with its place on the
// page (docscan.ts readPdfPlaced, in the browser) is read by rules into the same rows a prospect's Excel file would hold.
//
// Two kinds of thing are read. What the invoice says once (number, carrier, date, lane, container, total) is its head;
// each charge is a line. A line's own cell wins over the head, so an invoice with one lane and four charges and a
// monthly transporter invoice with a lane on every line come out the same way as their spreadsheets.
//
// Reading a PDF is a guess at a layout, so nothing here reaches the audit by itself: the screen shows every row beside
// the words it came from, a person corrects and confirms them, and only then do `pdfRows` make the table the audit's own
// reader (`readProspectInvoices`) takes. What is not on the page stays empty and is asked for, never filled in.
// Pure, no AI, nothing sent anywhere.
import { chargeFromText } from './audit';
import { hash } from './ids';
import { resolveLocation } from './intake';
import { PROSPECT_FIELDS, readProspectInvoices, refKey, type ProspectLine } from './prospect';
import { guessMapping, type Field, type SheetMapping } from './sheets';

/** A piece of text and its place: x from the left, y from the top (its baseline), in points. */
export interface PlacedText {
  s: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** how sure OCR was, 0 to 1; missing for a PDF's own text */
  conf?: number;
}
export interface PlacedPage {
  page: number;
  via: 'pdf-text' | 'ocr';
  items: PlacedText[];
}

/** The invoice file's own fields (prospect.ts), so a PDF and a spreadsheet can never drift apart. */
export type PdfKey = 'invoice' | 'carrier' | 'date' | 'ref' | 'origin' | 'destination' | 'charge' | 'amount' | 'currency' | 'mode' | 'equipment' | 'qty' | 'weight' | 'unitRate' | 'total' | 'serviceDate';
export type Cells = Partial<Record<PdfKey, string>>;
/** What an invoice says once, in the order the screen asks for it. */
export const HEAD_KEYS: PdfKey[] = ['carrier', 'invoice', 'date', 'currency', 'total', 'ref', 'origin', 'destination', 'equipment', 'weight', 'serviceDate'];

export interface PdfLine {
  id: string;
  page: number;
  /** the words on the page this row was read from */
  text: string;
  cells: Cells;
  use: boolean;
  /** why a person should look twice */
  unsure?: string;
}
export interface PdfInvoice {
  id: string;
  file: string;
  pages: number[];
  head: Cells;
  lines: PdfLine[];
  /** what a person must look at */
  notes: string[];
  /** how something was found, where that is worth knowing */
  hints: string[];
  /** several currencies are named and none is stated for the amounts, so a person has to say */
  askCurrency?: boolean;
  /** a person's choice to audit the stated total although the lines do not add up to it */
  useTotal?: boolean;
}
export interface PdfFile {
  id: string;
  name: string;
  /** the same for two copies of one document */
  print: string;
  invoices: PdfInvoice[];
  notes: string[];
  /** why nothing could be read, when nothing could */
  refused?: string;
}

// ---------------------------------------------------------------------------------------------------------------
// lines and cells from placed text

export interface Cell {
  s: string;
  x0: number;
  x1: number;
  h: number;
  conf?: number;
}
export interface Line {
  page: number;
  y: number;
  h: number;
  cells: Cell[];
  text: string;
}
export const minConf = (a?: number, b?: number) => (a == null ? b : b == null ? a : Math.min(a, b));

/** A page's lines, top to bottom, each cut into cells where there is a gap wider than a space. */
export function linesOf(p: PlacedPage): Line[] {
  const parts: PlacedText[] = [];
  for (const it of p.items) {
    // a whole table row written as one string keeps its columns apart with runs of spaces
    const per = it.w / Math.max(1, it.s.length);
    for (const m of it.s.matchAll(/\S+(?:\s\S+)*/g)) parts.push({ ...it, s: m[0], x: it.x + m.index * per, w: m[0].length * per });
  }
  parts.sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: PlacedText[][] = [];
  for (const it of parts) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0].y - it.y) <= Math.max(2, Math.min(row[0].h, it.h) * 0.45)) row.push(it);
    else rows.push([it]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    const cells: Cell[] = [];
    for (const it of row) {
      const last = cells[cells.length - 1];
      const gap = last ? it.x - last.x1 : Infinity;
      const h = Math.max(last?.h ?? 0, it.h);
      if (last && gap <= h * 0.85) {
        last.s += `${gap > h * 0.12 ? ' ' : ''}${it.s}`;
        last.x1 = Math.max(last.x1, it.x + it.w);
        last.h = h;
        last.conf = minConf(last.conf, it.conf);
      } else cells.push({ s: it.s, x0: it.x, x1: it.x + it.w, h: it.h, conf: it.conf });
    }
    return { page: p.page, y: row[0].y, h: Math.max(...row.map((x) => x.h)), cells, text: cells.map((c) => c.s).join('  ') };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// small readers

const AMOUNT = /^[-+(]?\s*(?:INR|USD|EUR|Rs\.?|US\$|₹|\$|€)?\s*[-(]?\s*\d[\d,]*(?:\.\d+)?\s*\)?\s*(?:\/-)?\s*\)?\s*(?:INR|USD|EUR)?\s*(?:cr|dr)?\.?$/i;
export const isAmount = (s: string) => AMOUNT.test(s.trim());
/** An amount that could not be a count or a serial number: it has paise or cents, a thousands comma, or a currency. */
export const isMoney = (s: string) => isAmount(s) && /\.\d{2}\b|,\d{3}|\/-|INR|USD|EUR|Rs|[₹$€]/i.test(s);
const zero = (s: string) => /^[^1-9]*$/.test(s);

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec';
/** The first date in some text, in a form the audit's reader takes; "December 5, 2026" is turned round, nothing else is changed. */
export function dateIn(s: string): string | undefined {
  const m = new RegExp(String.raw`\b(\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2}|\d{1,2}(?:st|nd|rd|th)?[ \-/]*(?:${MONTHS})[a-z]*\.?[ \-/,]*\d{2,4})\b`, 'i').exec(s);
  if (m) return m[1].replace(/^(\d{1,2})(?:st|nd|rd|th)/i, '$1').replace(new RegExp(String.raw`^(\d{1,2})[ \-/]*((?:${MONTHS})[a-z]*)\.?[ \-/,]*(\d{2,4})$`, 'i'), '$1 $2 $3');
  const us = new RegExp(String.raw`\b((?:${MONTHS})[a-z]*)\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b`, 'i').exec(s);
  return us ? `${us[2]} ${us[1]} ${us[3]}` : undefined;
}
const CCY: [RegExp, string][] = [
  [/₹|\bRs\.?(?=[\s\d)]|$)|\bINR\b|\brupees?\b/i, 'INR'],
  [/\$|\bUSD\b|\bUS dollars?\b/i, 'USD'],
  [/€|\bEUR\b|\beuros?\b/i, 'EUR'],
];
export const ccysIn = (s: string) => CCY.filter(([re]) => re.test(s)).map(([, c]) => c);

/** "Nhava Sheva to Pune", "Freight Nhava Sheva to Pune" or "Nhava Sheva - Pune": both ends, when a lane is what it says. */
function laneIn(s: string, sure: boolean): [string, string] | undefined {
  const t = s.replace(/^\s*(?:(?:road|ocean|air|basic|base)\s+)?(?:freight|transport(?:ation)?|haulage)(?:\s+charges?)?\s*(?:[:-]|for|from)?\s*/i, '');
  const m = /^(.{2,40}?)\s+(?:to|->|→)\s+(.{2,40})$/i.exec(t) ?? (sure ? /^(.{2,40}?)\s*[-–/]\s*(.{2,40})$/.exec(t) : null);
  if (!m) return undefined;
  const ends: [string, string] = [m[1].trim(), m[2].trim()];
  return sure || ends.every((x) => resolveLocation(x)) ? ends : undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// what the invoice says once

type Mark = PdfKey | 'container' | 'lr' | 'awb' | 'bl' | 'booking' | 'shipment' | 'lane' | 'other';
const ref = (v: string) => /^(?=[A-Z0-9 /_.-]*\d)[A-Z0-9][A-Z0-9/_.-]{2,30}(?: ?\d[A-Z0-9-]*)?/i.exec(v)?.[0].replace(/[.\-/]+$/, '');
const place = (v: string) => (v.length <= 60 && /[a-z]{2}/i.test(v) ? v.replace(/^[\s:,-]+|[\s,;]+$/g, '') : undefined);
const NO = String.raw`\s*(?:no\.?s?|number|num\.?|#)`;
/** Labels in order of how plainly they name the field; the first number is that order (higher wins). */
const LABELS: { key: Mark; re: string; rank: number; take: (v: string, label: string) => string | undefined }[] = [
  // named so that they are not taken for the ones below
  { key: 'other', re: String.raw`(?:due|payment|po|order|e-?way bill|irn|ack(?:nowledgement)?)\s*date|(?:original|against|ref(?:erence)?)\s*(?:tax\s*)?invoice(?:${NO})?(?:\s*date)?|po${NO}|purchase order(?:${NO})?|gstin(?:\s*no\.?)?|pan(?:\s*no\.?)?|e-?way bill(?:${NO})?|bill(?:ed)? to|ship to|customer|client|consignee|consignor|shipper|sold to|account${NO}|a\/c${NO}|ifsc(?:\s*code)?|place of supply|page|vessel(?:\s*name)?|voyage(?:${NO})?|terms`, rank: 0, take: () => undefined },
  { key: 'invoice', re: String.raw`(?:tax\s*|freight\s*|carrier\s*)?(?:invoice|inv\.?)${NO}|(?:credit|debit)\s*note${NO}`, rank: 3, take: ref },
  { key: 'invoice', re: String.raw`(?:freight\s*)?bill${NO}|(?:document|voucher)${NO}`, rank: 2, take: ref },
  { key: 'date', re: String.raw`(?:tax\s*)?(?:invoice|inv\.?|bill|(?:credit|debit)\s*note)\s*(?:date|dt\.?)|date of (?:issue|invoice)`, rank: 3, take: dateIn },
  { key: 'date', re: String.raw`dated?|issued(?: on)?`, rank: 1, take: dateIn },
  { key: 'carrier', re: String.raw`carrier(?:\s*name)?|transporter(?:\s*name)?|vendor(?:\s*name)?|supplier(?:\s*name)?`, rank: 3, take: (v) => (/[a-z]{3}/i.test(v) && v.length <= 80 ? v : undefined) },
  { key: 'container', re: String.raw`container(?:s)?(?:${NO})?(?:\(s\))?`, rank: 3, take: (v) => /\b[A-Z]{4}\s?\d{6}\s?-?\d\b/i.exec(v)?.[0] },
  { key: 'lr', re: String.raw`(?:lr|gr|l\.r\.|lorry receipt|docket|consignment(?:\s*note)?|bilty)(?:${NO})`, rank: 3, take: ref },
  { key: 'awb', re: String.raw`(?:m?awb|hawb|air ?waybill)(?:${NO})?`, rank: 3, take: (v) => /\b\d{3}[- ]?\d{4} ?\d{4}\b/.exec(v)?.[0] ?? ref(v) },
  { key: 'bl', re: String.raw`(?:m?b\/l|mbl|hbl|bl|bill of lading|sea ?waybill)(?:${NO})?`, rank: 3, take: ref },
  { key: 'booking', re: String.raw`booking(?:\s*ref(?:erence)?)?(?:${NO})?`, rank: 3, take: ref },
  { key: 'shipment', re: String.raw`(?:shipment|job|our|your)?\s*(?:ref(?:erence)?|shipment|job)(?:${NO})?`, rank: 2, take: ref },
  { key: 'origin', re: String.raw`port of loading(?:\s*\(pol\))?|pol|origin(?:\s*(?:city|port|airport))?|place of (?:receipt|loading)|loading (?:point|place|station)|airport of departure|pick-?up (?:location|city|point)`, rank: 3, take: place },
  { key: 'destination', re: String.raw`port of discharge(?:\s*\(pod\))?|pod|(?:final\s*)?destination(?:\s*(?:city|port|airport))?|place of delivery|unloading (?:point|place|station)|airport of (?:destination|arrival)|delivery (?:location|city|point)`, rank: 3, take: place },
  // a bare From or To is as often an address block as a lane, so it must name a place the OS knows
  { key: 'origin', re: 'from', rank: 1, take: (v) => (resolveLocation(v) ? place(v) : undefined) },
  { key: 'destination', re: 'to', rank: 1, take: (v) => (resolveLocation(v) ? place(v) : undefined) },
  { key: 'lane', re: 'lane|route|sector', rank: 2, take: (v) => (laneIn(v, true) ? v : undefined) },
  { key: 'equipment', re: String.raw`equipment(?:\s*type)?|container (?:type|size)|(?:vehicle|truck) type|type of (?:vehicle|truck|container)`, rank: 3, take: (v) => (v.length <= 30 ? v : undefined) },
  {
    key: 'weight',
    re: String.raw`(?:chargeable|charged)\s*(?:weight|wt\.?)(?:\s*\((?:kgs?|mt|tonnes?)\))?`,
    rank: 3,
    take: weightIn,
  },
  { key: 'weight', re: String.raw`(?:gross\s*)?(?:weight|wt\.?)(?:\s*\((?:kgs?|mt|tonnes?)\))?`, rank: 2, take: weightIn },
  { key: 'currency', re: String.raw`(?:invoice\s*|billing\s*)?currency(?:\s*code)?|(?:all\s*)?amounts? (?:are\s*)?in`, rank: 3, take: (v) => (ccysIn(v.slice(0, 20)).length === 1 ? ccysIn(v.slice(0, 20))[0] : undefined) },
  { key: 'serviceDate', re: String.raw`service date|shipment date|sail(?:ing|ed)(?: date| on)?|etd|shipped on board(?: date)?|(?:date of )?departure(?: date)?|dispatch date|(?:lr|awb|pick-?up|flight) date`, rank: 3, take: dateIn },
  { key: 'mode', re: String.raw`(?:transport\s*)?mode(?: of transport)?`, rank: 3, take: (v) => (/^(?:ocean|sea|air|road|surface|truck)\b/i.test(v) ? v : undefined) },
];
function weightIn(v: string, label: string): string | undefined {
  const m = /^([\d,]+(?:\.\d+)?)\s*(kgs?|kilograms?|mt|tonnes?)?\b/i.exec(v);
  if (!m) return undefined;
  const unit = m[2] ?? /\((kgs?|mt|tonnes?)\)/i.exec(label)?.[1];
  return unit ? `${m[1]} ${unit}` : m[1];
}
const COMPILED = LABELS.map((l) => ({ ...l, start: new RegExp(String.raw`^(?:${l.re})(?![a-z0-9])`, 'i'), inside: new RegExp(String.raw`(?:^|[\s|,;(])((?:${l.re}))\s*[:#]`, 'gi') }));

interface Hit {
  key: Mark;
  rank: number;
  value: string;
  page: number;
}
const TOTAL_STRONG = /^(?:grand total|invoice total|total (?:invoice )?(?:amount|value)(?: (?:due|payable))?|total (?:due|payable)|(?:net )?amount (?:due|payable)|net (?:payable|total)|balance due|total)(?=$|[\s:(])/i;
const NOT_TOTAL = /sub ?-?total|taxable|before tax|excl|tax amount|total (?:tax|gst|weight|packages?|pieces|qty|quantity|kg|page)|page total|in words/i;

/** Labelled values on lines outside the table: after the label, in the next cell, or in the cell below. */
export function labelled(lines: Line[]): Hit[] {
  const out: Hit[] = [];
  lines.forEach((ln, li) => {
    ln.cells.forEach((c, ci) => {
      const marks: { at: number; end: number; l: (typeof COMPILED)[number]; colon: boolean }[] = [];
      for (const l of COMPILED) {
        const m = l.start.exec(c.s);
        if (m) marks.push({ at: 0, end: m[0].length, l, colon: /^\s*[:#]/.test(c.s.slice(m[0].length)) });
        for (const x of c.s.matchAll(l.inside)) {
          const at = x.index + x[0].indexOf(x[1]);
          if (at) marks.push({ at, end: at + x[1].length, l, colon: true });
        }
      }
      // the longest label at a place is the one meant: "Invoice date" is not an "Invoice"
      const kept = marks.filter((m) => !marks.some((o) => o !== m && ((o.at < m.at && o.end > m.at) || (o.at === m.at && (o.end > m.end || (o.end === m.end && o.l.rank > m.l.rank)))))).sort((a, b) => a.at - b.at);
      kept.forEach((m, i) => {
        const rest = c.s.slice(m.end, kept[i + 1]?.at ?? c.s.length).replace(/^[\s:.#–-]+/, '').trim();
        const label = c.s.slice(m.at, m.end);
        const tryValue = (v: string | undefined) => (v ? m.l.take(v.trim(), label) : undefined);
        let value: string | undefined;
        if (rest) {
          value = tryValue(rest);
          // with no colon, a sentence that begins with the word is not a label
          if (value && !m.colon && ['origin', 'destination', 'carrier', 'equipment', 'lane'].includes(m.l.key) && !resolveLocation(rest)) value = undefined;
        } else {
          const starts = (s: string) => COMPILED.some((l) => l.start.test(s) && !(l.start.exec(s)![0].length < s.length && l.take(s, '') != null));
          const right = ln.cells[ci + 1];
          if (right && !starts(right.s)) value = tryValue(right.s.replace(/^[\s:.-]+/, ''));
          if (!value) {
            const below = lines[li + 1];
            const under = below && below.page === ln.page && below.y - ln.y < ln.h * 3.2 ? below.cells.find((b) => b.x0 < c.x1 && b.x1 > c.x0) : undefined;
            if (under && !starts(under.s)) value = tryValue(under.s);
          }
        }
        if (value) out.push({ key: m.l.key, rank: m.l.rank, value, page: ln.page });
      });
      const t = TOTAL_STRONG.exec(c.s.trim());
      if (t && !NOT_TOTAL.test(ln.text)) {
        const amt = [...ln.cells.slice(ci + 1).map((x) => x.s), c.s.trim().slice(t[0].length).replace(/^[\s:]*(?:\((?:INR|USD|EUR|Rs\.?|₹|\$|€)\))?[\s:]*/i, '')].reverse().find((v) => isAmount(v) && /\d/.test(v));
        if (amt) out.push({ key: 'total', rank: /^total$/i.test(t[0]) ? 1 : 2, value: amt, page: ln.page });
      }
    });
  });
  return out.filter((h) => h.key !== 'other');
}
const best = (hits: Hit[], key: Mark, last = false) => {
  const own = hits.filter((h) => h.key === key);
  const top = Math.max(...own.map((h) => h.rank));
  const pick = own.filter((h) => h.rank === top);
  return pick[last ? pick.length - 1 : 0]?.value;
};

export const COMPANY = /\b(?:ltd|limited|llp|inc|corp|gmbh|b\.?v|lines?|logistics|roadways|carriers?|cargo|shipping|transport(?:s|ers?)?|freight|express|movers|airways|airlines)\b\.?/i;
const TITLE = /invoice|original|duplicate|triplicate|\bcopy\b|\bpage\b|statement|bill of supply|gstin|sample|made up|simulated|credit note|debit note|e-?mail|www\.|@|phone|tel\b/i;
/** The carrier from the invoice's letterhead: the largest name above the charges on its first page. */
export function letterhead(above: Line[], lines: Line[]): string | undefined {
  const mine = above.filter((l) => l.page === above[0].page);
  const usual = [...mine].map((l) => l.h).sort((a, b) => a - b)[Math.floor(mine.length / 2)] ?? 0;
  const top: Cell[] = [];
  for (const l of mine.slice(0, 8)) {
    if (/^(?:bill(?:ed)? to|ship to|customer|consignee|to[:,]?$)/i.test(l.text)) break;
    top.push(...l.cells.filter((c) => /[a-z]{3}/i.test(c.s) && c.s.length <= 70 && !TITLE.test(c.s) && !COMPILED.some((x) => x.start.test(c.s))));
  }
  const good = top.filter((c) => COMPANY.test(c.s) || c.h > usual * 1.15);
  const name = good.sort((a, b) => b.h - a.h)[0]?.s;
  if (name) return name.trim();
  // or who signs it: "For Konkan Roadways Pvt Ltd"
  for (const l of lines) for (const c of l.cells) {
    const m = /^for\s+(?:and on behalf of\s+)?(.{3,60})$/i.exec(c.s);
    if (m && COMPANY.test(m[1])) return m[1].replace(/[,;.\s]+$/, '');
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// the table of charges

const extra: Partial<Record<PdfKey, string[]>> = {
  charge: ['description of charges', 'description of services', 'description of service', 'charge details', 'charges', 'service', 'services', 'details', 'charge head', 'nature of charge', 'freight details'],
  ref: ['lr number', 'gr no', 'container number', 'docket number', 'awb no', 'consignment note', 'lr no.', 'cn no'],
  serviceDate: ['date', 'lr dt', 'trip date', 'dt'],
  unitRate: ['rate per kg', 'rate per container', 'price per unit'],
  equipment: ['size', 'container size', 'type'],
  weight: ['chg wt', 'charged weight', 'wt', 'wt kg', 'weight kgs'],
};
const TABLE_FIELDS: Field[] = (['charge', 'invoice', 'ref', 'origin', 'destination', 'equipment', 'qty', 'weight', 'unitRate', 'amount', 'currency', 'serviceDate', 'mode'] as PdfKey[]).map((k) => {
  const f = PROSPECT_FIELDS.invoices.fields.find((x) => x.key === k)!;
  return { ...f, aliases: [...f.aliases, ...(extra[k] ?? [])] };
});
const SERIAL = /^(?:s\.? ?no\.?|sr\.? ?(?:no\.?)?|sl\.? ?(?:no\.?)?|#|no\.?|line|item no\.?)$/i;
const TAX_COL = /^(?:c|s|i|ut)gst\b|^gst\b|^vat\b/i;
const LANE_COL = /^(?:lane|route|sector|from ?[-/] ?to|from to)$/i;

interface Col {
  x0: number;
  x1: number;
  name: string;
  key?: PdfKey | 'lane';
  /** its heading is itself a charge ("Freight", "Loading"), so each amount in it is a line */
  charge?: boolean;
  tax?: boolean;
}
interface Table {
  cols: Col[];
  ccy?: string;
  score: number;
  /** the only amount per line is one with its tax in it */
  withTax: boolean;
}
function tableFrom(cells: Cell[]): Table | undefined {
  if (cells.length < 2 || cells.some((c) => isMoney(c.s))) return undefined;
  const ccys = cells.flatMap((c) => (/\(|\bin\b/i.test(c.s) ? ccysIn(c.s) : []));
  const names = cells.map((c) => c.s.replace(/\(\s*(?:in\s*)?(?:INR|USD|EUR|Rs\.?|₹|\$|€|US\$)\s*\)|\bin (?:INR|USD|EUR|Rs\.?)$/gi, '').trim());
  const m = guessMapping(names, TABLE_FIELDS);
  const cols: Col[] = cells.map((c, i) => ({ x0: c.x0, x1: c.x1, name: names[i], key: TABLE_FIELDS.find((f) => m[f.key] === names[i])?.key as PdfKey | undefined }));
  // the amount before tax is the charge; the one with tax in it is not
  const taxable = cols.find((c) => /^taxable (?:value|amount)$/i.test(c.name));
  if (taxable && taxable.key !== 'amount') {
    for (const c of cols) if (c.key === 'amount') c.key = undefined;
    taxable.key = 'amount';
  }
  for (const c of cols) {
    if (c.key) continue;
    if (LANE_COL.test(c.name)) c.key = 'lane';
    else if (TAX_COL.test(c.name)) c.tax = !/%|rate/i.test(c.name);
  }
  const has = (k: PdfKey) => cols.some((c) => c.key === k);
  let guessed = 0; // columns taken for want of a better one count for less, so a fuller heading wins
  if (!has('charge')) {
    const amount = cols.find((c) => c.key === 'amount');
    // one column per charge, as transporters bill: Freight, Loading, Detention
    for (const c of cols) if ((!c.key || c.key === 'amount') && !c.tax && !SERIAL.test(c.name) && /freight|charge|loading|toll|detention|surcharge|fuel|demurrage|haulage/i.test(c.name) && chargeFromText(c.name) !== 'OTHER') c.charge = true;
    if (cols.some((c) => c.charge)) {
      if (amount) amount.key = undefined;
    } else {
      const words = cols.find((c) => !c.key && !SERIAL.test(c.name) && !c.tax && !/total|hsn|sac|%/i.test(c.name));
      if (words) {
        words.key = 'charge';
        guessed++;
      }
    }
  }
  if (!has('amount') && !cols.some((c) => c.charge)) {
    const tot = cols.find((c) => /^(?:line )?total(?: amount)?$/i.test(c.name));
    if (tot) {
      tot.key = 'amount';
      guessed++;
    }
  }
  const pays = has('amount') || cols.some((c) => c.charge);
  const known = cols.filter((c) => c.key || c.charge).length;
  if (!pays || known < 2) return undefined;
  return { cols, ccy: new Set(ccys).size === 1 ? ccys[0] : undefined, score: known - guessed / 2, withTax: guessed > 0 && cols.some((c) => c.tax) && cols.some((c) => c.key === 'amount' && /total/i.test(c.name)) };
}
/** A heading over two printed lines ("Chargeable" over "weight"), put together. */
function stacked(a: Line, b: Line): Cell[] {
  const used = new Set<Cell>();
  const out = a.cells.map((c) => {
    const under = b.cells.filter((d) => !used.has(d) && d.x0 < c.x1 && d.x1 > c.x0);
    under.forEach((d) => used.add(d));
    return { ...c, s: [c.s, ...under.map((d) => d.s)].join(' '), x0: Math.min(c.x0, ...under.map((d) => d.x0)), x1: Math.max(c.x1, ...under.map((d) => d.x1)) };
  });
  return [...out, ...b.cells.filter((d) => !used.has(d))].sort((x, y) => x.x0 - y.x0);
}
/** Which column a cell belongs to: the heading it stands under, by the edge or the middle they share. */
export function columnOf<C extends { x0: number; x1: number }>(c: Cell, cols: C[]): C {
  const off = (k: C) => Math.min(Math.abs(c.x0 - k.x0), Math.abs(c.x1 - k.x1), Math.abs((c.x0 + c.x1) / 2 - (k.x0 + k.x1) / 2));
  const under = cols.filter((k) => c.x0 < k.x1 && c.x1 > k.x0);
  return (under.length ? under : cols).slice().sort((a, b) => off(a) - off(b))[0];
}

const SUMMARY = /^(?:sub ?-?total|total|grand total|net total|page total|taxable (?:value|amount)|amount (?:in words|payable|due|chargeable)|balance|net (?:payable|amount)|(?:carried|brought) (?:over|forward)|c\/f|b\/f|round(?:ed|ing)? ?-?off|less\b|advance\b)/i;
const TAX_WORDS = /\b(?:c|s|i|ut)?gst\b|\bvat\b/i;

type Raw = Omit<PdfLine, 'id' | 'use'> & { conf?: number };
interface Read {
  lines: Raw[];
  /** lines that are not charges: where the head and the totals are */
  rest: Line[];
  ccy?: string;
  withTax: boolean;
}

function readTable(lines: Line[]): Read {
  const out: Raw[] = [];
  const rest: Line[] = [];
  const taxes = new Map<string, { sum: number; page: number; text: string }>();
  let table: Table | undefined;
  let withTax = false;
  let open = false;
  let ccy: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    // a heading row, on one line or two
    const one = tableFrom(ln.cells);
    const next = lines[i + 1];
    const two = next && next.page === ln.page && next.y - ln.y < ln.h * 2.2 && !next.cells.some((c) => isAmount(c.s)) ? tableFrom(stacked(ln, next)) : undefined;
    // not when the second line is a whole heading by itself, under some other line
    const t = two && two.score > (one ? one.score : (tableFrom(next.cells)?.score ?? 0)) ? two : one;
    if (t) {
      table = t;
      open = true;
      withTax ||= t.withTax;
      ccy ??= t.ccy;
      if (t === two) i++;
      continue;
    }
    const first = ln.cells[0].s.trim();
    const tax = TAX_WORDS.test(ln.text) && !/gstin|total/i.test(ln.text);
    if (!table || !open || (!tax && ln.cells.some((c) => SUMMARY.test(c.s) || TOTAL_STRONG.test(c.s)))) {
      if (table && open && !/^(?:page total|carried|brought|c\/f|b\/f)/i.test(first)) open = false;
      rest.push(ln);
      continue;
    }
    const cells: Cells & { lane?: string } = {};
    const amounts: { charge: string; amount: string }[] = [];
    const taxHere: [string, string][] = [];
    for (const c of ln.cells) {
      const col = columnOf(c, table.cols);
      if (col.charge) {
        if (isAmount(c.s) && !zero(c.s)) amounts.push({ charge: col.name, amount: c.s });
      } else if (col.tax) {
        if (!table.withTax && isAmount(c.s) && !zero(c.s)) taxHere.push([col.name, c.s]);
      } else if (col.key) cells[col.key as PdfKey] = cells[col.key as PdfKey] ? `${cells[col.key as PdfKey]} ${c.s}` : c.s;
    }
    if (cells.amount && isAmount(cells.amount)) {
      if (!zero(cells.amount)) amounts.push({ charge: cells.charge ?? '', amount: cells.amount });
    } else if (!amounts.length) {
      // no amount: the rest of a description that ran on to a second line, or something under the table
      const prev = out[out.length - 1];
      const only = Object.keys(cells);
      if (prev && prev.page === ln.page && only.length === 1 && only[0] === 'charge' && !TITLE.test(ln.text) && cells.charge!.length < 60 && !tax) {
        prev.cells.charge = `${prev.cells.charge ?? ''} ${cells.charge}`.trim();
        prev.text += ` / ${ln.text}`;
      } else rest.push(ln);
      continue;
    }
    for (const [name, v] of taxHere) {
      const had = taxes.get(name) ?? { sum: 0, page: ln.page, text: `Added up from the ${name} column` };
      taxes.set(name, { ...had, sum: had.sum + Number(v.replace(/[^\d.-]/g, '')) });
    }
    if (cells.lane) {
      const l = laneIn(cells.lane, true);
      if (l) [cells.origin, cells.destination] = l;
      delete cells.lane;
    }
    if (cells.serviceDate) cells.serviceDate = dateIn(cells.serviceDate) ?? cells.serviceDate;
    // in a list of several invoices the date beside the number is the invoice's
    if (cells.invoice && cells.serviceDate && !cells.date) {
      cells.date = cells.serviceDate;
      delete cells.serviceDate;
    }
    const conf = ln.cells.reduce<number | undefined>((a, c) => minConf(a, c.conf), undefined);
    for (const a of amounts) out.push({ page: ln.page, text: ln.text, cells: { ...cells, charge: a.charge, amount: a.amount }, conf });
  }
  for (const [name, t] of taxes) if (t.sum) out.push({ page: t.page, text: t.text, cells: { charge: name, amount: t.sum.toFixed(2) } });
  return { lines: out, rest, ccy, withTax };
}

/** An invoice with no table heading: a line of words that ends in an amount is a charge. */
function readLoose(lines: Line[]): { lines: Raw[]; rest: Line[] } {
  const out: Raw[] = [];
  const rest: Line[] = [];
  for (const ln of lines) {
    const last = ln.cells[ln.cells.length - 1];
    const m = ln.cells.length === 1 ? /^(.*?[a-z)].*?)\s+((?:INR|USD|EUR|Rs\.?|₹|\$|€)?\s*[\d,]+\.\d\d)$/i.exec(last.s) : null;
    const words = m ? m[1] : ln.cells.slice(0, -1).map((c) => c.s).filter((s) => /[a-z]{2}/i.test(s)).join(' ');
    const amt = m ? m[2] : last.s;
    if (!words || !isMoney(amt) || SUMMARY.test(words) || TOTAL_STRONG.test(words) || TITLE.test(words) || COMPILED.some((l) => l.start.test(words) && l.key !== 'shipment')) {
      rest.push(ln);
      continue;
    }
    if (!zero(amt)) out.push({ page: ln.page, text: ln.text, cells: { charge: words.replace(/[\s:.-]+$/, ''), amount: amt }, conf: minConf(last.conf, ln.cells[0].conf) });
  }
  return { lines: out, rest };
}

/** GST below the table: "IGST 18%  5,130.00". A line that only sums other tax lines is used when it is the only one. */
function taxLines(rest: Line[]): Raw[] {
  const read = (total: boolean) =>
    rest.flatMap((ln): Raw[] => {
      if (!TAX_WORDS.test(ln.text) || /gstin|taxable|registration|excl|before|under reverse/i.test(ln.text) || /\btotal\b/i.test(ln.text) !== total || /\b(?:grand|invoice) total\b|total (?:amount|incl)/i.test(ln.text)) return [];
      const last = ln.cells[ln.cells.length - 1];
      const m = ln.cells.length === 1 ? /^(.*?)\s+([\d,]+\.\d\d)$/.exec(last.s) : null;
      const amount = m ? m[2] : last.s;
      const charge = (m ? m[1] : ln.cells.slice(0, -1).map((c) => c.s).filter((s) => !isMoney(s)).join(' ')).replace(/[\s:]+$/, '');
      if (!isMoney(amount) || zero(amount) || !TAX_WORDS.test(charge)) return [];
      return [{ page: ln.page, text: ln.text, cells: { charge, amount }, conf: minConf(last.conf, ln.cells[0].conf) }];
    });
  const own = read(false);
  return own.length ? own : read(true);
}

const negative = (s: string) => /^\s*[-(]|cr\.?$/i.test(s) || /-\s*\d/.test(s);

function readInvoice(lines: Line[], file: PdfFile, n: number): PdfInvoice | undefined {
  const t = readTable(lines);
  let raw = t.lines;
  let rest = t.rest;
  if (!raw.length) {
    const loose = readLoose(lines);
    raw = loose.lines;
    rest = loose.rest;
  }
  if (!raw.some((r) => r.cells.charge && TAX_WORDS.test(r.cells.charge))) raw = [...raw, ...taxLines(rest)];
  if (!raw.length) return undefined;
  const hits = labelled(rest);
  const notes: string[] = [];
  const hints: string[] = [];
  if (t.withTax) notes.push('The amounts here have tax in them. Enter each charge before tax, and the tax on a line of its own.');
  const head: Cells = {};
  for (const k of ['invoice', 'date', 'carrier', 'origin', 'destination', 'equipment', 'weight', 'currency', 'serviceDate', 'mode'] as const) {
    const v = best(hits, k);
    if (v) head[k] = v;
  }
  const total = best(hits, 'total', true);
  if (total) head.total = total;
  const lane = best(hits, 'lane');
  if (lane && !(head.origin && head.destination)) [head.origin, head.destination] = laneIn(lane, true)!;
  // one container is the shipment; an invoice for several is known by its bill of lading
  const boxes = [...new Set(hits.filter((h) => h.key === 'container').map((h) => refKey(h.value)))];
  const r = (boxes.length === 1 ? best(hits, 'container') : undefined) ?? best(hits, 'lr') ?? best(hits, 'awb') ?? best(hits, 'bl') ?? best(hits, 'container') ?? best(hits, 'booking') ?? best(hits, 'shipment');
  if (r && refKey(r) !== refKey(head.invoice ?? '')) head.ref = r;
  if (!head.carrier) {
    const charges = new Set(raw.map((x) => x.text));
    const from = lines.findIndex((l) => charges.has(l.text));
    const name = letterhead(rest.filter((l) => from < 0 || lines.indexOf(l) < from), rest);
    if (name) {
      head.carrier = name;
      hints.push('The carrier’s name was taken from the top of the page.');
    }
  }
  const numbers = [...new Map(hits.filter((h) => h.key === 'invoice' && h.rank === 3).map((h) => [refKey(h.value), h.value])).values()];
  if (numbers.length > 1) notes.push(`More than one invoice number is named (${numbers.slice(0, 3).join(', ')}). Check which charges belong to which.`);
  // the currency: stated, or the only one named
  let askCurrency = false;
  if (!head.currency) {
    const inAmounts = [...new Set(raw.flatMap((x) => ccysIn(x.cells.amount ?? '')))];
    const named = [...new Set([...(t.ccy ? [t.ccy] : []), ...inAmounts, ...ccysIn(head.total ?? '')])];
    const anywhere = [...new Set(lines.flatMap((l) => ccysIn(l.text)))];
    if (named.length === 1) head.currency = named[0];
    else if (!named.length && anywhere.length === 1) head.currency = anywhere[0];
    else if (anywhere.length > 1) askCurrency = raw.some((x) => !x.cells.currency && !ccysIn(x.cells.amount ?? '').length);
  }
  // each amount carries its own currency: nothing to state once for all
  if (head.currency && raw.some((x) => { const own = ccysIn(x.cells.amount ?? ''); return own.length === 1 && own[0] !== head.currency; })) delete head.currency;
  const credit = lines.slice(0, 12).some((l) => /\bcredit note\b/i.test(l.text)) && !lines.slice(0, 12).some((l) => /\btax invoice\b/i.test(l.text));
  if (credit) {
    notes.push('This is a credit note, so its amounts are entered as credits.');
    for (const x of raw) if (x.cells.amount && !negative(x.cells.amount)) x.cells.amount = `-${x.cells.amount}`;
    if (head.total && !negative(head.total)) head.total = `-${head.total}`;
  }
  const id = `${file.id}-${n}`;
  const out: PdfLine[] = raw.map((x, i) => {
    const cells = { ...x.cells };
    if (!cells.origin && !cells.destination && !(head.origin && head.destination) && cells.charge) {
      const l = laneIn(cells.charge, false);
      if (l) [cells.origin, cells.destination] = l;
    }
    return { id: `${id}-${i + 1}`, page: x.page, text: x.text, cells, use: true, ...(x.conf != null && x.conf < 0.7 ? { unsure: `The scan was hard to read here (${Math.round(x.conf * 100)}% sure). Check it against the page.` } : {}) };
  });
  return { id, file: file.name, pages: [...new Set(lines.map((l) => l.page))], head, lines: out, notes, hints, ...(askCurrency ? { askCurrency } : {}) };
}

export const NOT_AN_INVOICE = 'No charges with amounts were found in this PDF. If it is an invoice, type its charges into an Excel or CSV file instead.';
export const POOR_SCAN = 'This scan is too poor to read. Ask for a clearer copy or the original PDF, or type its charges into an Excel or CSV file instead.';
/** Below this mean OCR confidence a scan is refused rather than shown as rows to correct. */
export const SCAN_FLOOR = 0.55;

/** Reads one PDF into its invoices. A file may hold several: a page that names another invoice number starts a new one. */
export function readInvoicePdf(name: string, pages: PlacedPage[], notes: string[] = []): PdfFile {
  const text = pages.map((p) => p.items.map((i) => i.s).join(' ')).join('\n').replace(/\s+/g, ' ').trim();
  const print = hash(text);
  const file: PdfFile = { id: `pdf-${hash(`${name}|${text}`)}`, name, print, invoices: [], notes: [...notes] };
  const scanned = pages.flatMap((p) => (p.via === 'ocr' ? p.items : []));
  if (pages.every((p) => p.via === 'ocr')) {
    const mean = scanned.reduce((a, x) => a + (x.conf ?? 0), 0) / (scanned.length || 1);
    if (!scanned.length || mean < SCAN_FLOOR) return { ...file, refused: POOR_SCAN };
  }
  if (scanned.length) file.notes.push('Some of this file is a scan, read by its picture. Check every row against the page.');
  const groups: { no?: string; lines: Line[] }[] = [];
  for (const p of pages) {
    const lines = linesOf(p);
    if (!lines.length) continue;
    const no = best(labelled(lines), 'invoice');
    const cur = groups[groups.length - 1];
    if (!cur || (no && cur.no && refKey(no) !== refKey(cur.no))) groups.push({ no, lines });
    else {
      cur.lines.push(...lines);
      cur.no ??= no;
    }
  }
  groups.forEach((g, i) => {
    const inv = readInvoice(g.lines, file, i + 1);
    if (inv) file.invoices.push(inv);
    else if (groups.length > 1) file.notes.push(`No charges were found on page ${[...new Set(g.lines.map((l) => l.page))].join(', ')}${g.no ? ` (invoice ${g.no})` : ''}.`);
  });
  if (!file.invoices.length) file.refused = NOT_AN_INVOICE;
  return file;
}

/** Adds files to those already read. A second copy of the same document is left out: it is a copy, not a second bill. */
export function addPdfFiles(have: PdfFile[], more: PdfFile[]): PdfFile[] {
  const out = [...have];
  for (const f of more) {
    const twin = !f.refused ? out.find((x) => !x.refused && x.print === f.print) : undefined;
    if (twin) out.push({ ...f, id: `${f.id}-copy${out.length}`, invoices: [], refused: `This is the same document as ${twin.name}, so it is counted once.` });
    else out.push(f);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// what a person checks, and the rows it becomes

const FIELDS = PROSPECT_FIELDS.invoices.fields;
export const PDF_LABEL = Object.fromEntries(FIELDS.map((f) => [f.key, f.label])) as Record<PdfKey, string>;
const HEADERS = FIELDS.map((f) => f.label);
const isTax = (l: PdfLine) => chargeFromText(l.cells.charge ?? '') === 'TAX';

/** A line's value for a field: its own, else the invoice's. A tax line with no lane takes its invoice's first. */
export function cellOf(inv: PdfInvoice, l: PdfLine, k: PdfKey): string {
  const v = l.cells[k] ?? inv.head[k] ?? '';
  if (v || (k !== 'origin' && k !== 'destination') || !isTax(l)) return v;
  return inv.lines.find((x) => x.cells[k])?.cells[k] ?? '';
}

export interface PdfTable {
  /** the invoice table, headings first, as the audit's reader takes it */
  rows: string[][];
  map: SheetMapping;
  /** for each row of the table (the heading is row 1), where it was read from */
  from: Record<number, string>;
}
/** The rows a person has confirmed, and only those with a tick. */
export function pdfRows(invoices: PdfInvoice[]): PdfTable {
  const rows: string[][] = [HEADERS];
  const from: Record<number, string> = {};
  for (const inv of invoices) {
    const total = totalUsed(inv);
    for (const l of inv.lines) {
      if (!l.use) continue;
      rows.push(FIELDS.map((f) => (f.key === 'total' ? total : cellOf(inv, l, f.key as PdfKey)).trim()));
      from[rows.length] = `${inv.file}, page ${l.page}`;
    }
  }
  return { rows, map: guessMapping(HEADERS, FIELDS), from };
}

export interface PdfCheck {
  /** what stops the invoice being confirmed, once for the whole invoice */
  head: string[];
  /** and by line id */
  lines: Record<string, string[]>;
  used: number;
  sum?: number;
  total?: number;
  /** the ticked lines add up to the stated total; undefined when that cannot be said */
  adds?: boolean;
}
const problem = (msg: string) => {
  const none = /^no (.+)$/.exec(msg);
  if (none) return `Enter the ${none[1]}.`;
  const date = /^unreadable (service )?date "(.*)"$/.exec(msg);
  if (date) return date[2] ? `The ${date[1] ?? ''}date "${date[2]}" cannot be read. Write it as 21 Dec 2026.` : 'Enter the invoice date.';
  if (/^amount "" /.test(msg)) return 'Enter the amount.';
  return `${msg.replace(/^./, (c) => c.toUpperCase()).replace(/\.$/, '')}.`;
};
/** Runs the audit's own reader over an invoice's rows, so what it would refuse is put right before anyone confirms. */
export function checkPdf(inv: PdfInvoice): PdfCheck {
  const had = checked.get(inv);
  if (had) return had;
  const out = check(inv);
  checked.set(inv, out);
  return out;
}
/** An invoice is never changed in place, so its check stands as long as it does: with a hundred files open, typing in one checks one. */
const checked = new WeakMap<PdfInvoice, PdfCheck>();
function check(inv: PdfInvoice): PdfCheck {
  const used = inv.lines.filter((l) => l.use);
  const out: PdfCheck = { head: [], lines: {}, used: used.length };
  if (!used.length) return out;
  const map = guessMapping(HEADERS, FIELDS);
  const rows = [HEADERS, ...used.map((l) => FIELDS.map((f) => cellOf(inv, l, f.key as PdfKey).trim()))];
  const read = readProspectInvoices(rows, map);
  const n = new Map<string, number>();
  // a spreadsheet may leave the route out; a PDF nearly always has it, so a person is asked for what was not found
  const missing = (['origin', 'destination'] as const).flatMap((k) => used.flatMap((l, i) => (cellOf(inv, l, k).trim() ? [] : [{ row: i + 2, msg: `no ${k}` }])));
  const errors = [...read.errors, ...missing];
  for (const e of errors) n.set(e.msg, (n.get(e.msg) ?? 0) + 1);
  for (const e of errors) {
    const text = problem(e.msg);
    // the same thing wrong on every line is wrong with the invoice
    if (n.get(e.msg) === used.length && !/charge|amount "/.test(e.msg)) {
      if (!out.head.includes(text)) out.head.push(text);
    } else (out.lines[used[e.row - 2].id] ??= []).push(text);
  }
  if (inv.askCurrency && !inv.head.currency) out.head.push('The PDF names more than one currency. Enter the one the amounts are in.');
  const one = new Set(read.items.map((x: ProspectLine) => x.ccy)).size === 1;
  if (one && read.items.length === used.length) {
    out.sum = Math.round(read.items.reduce((a, x) => a + x.amount, 0) * 100) / 100;
    out.total = read.items[0].total;
    // the same allowance the audit gives a stated total, both ways: a missed line and a line read twice both show
    if (out.total != null) out.adds = Math.abs(out.total - out.sum) <= Math.max(1, Math.abs(out.sum) * 0.001);
  }
  return out;
}
/** The total the audit gets: none when a line was left out, or when the lines do not add up and nobody has said they are right. */
export function totalUsed(inv: PdfInvoice): string {
  if (inv.lines.some((l) => !l.use)) return '';
  return (inv.useTotal ?? checkPdf(inv).adds) ? (inv.head.total ?? '') : '';
}
/** Whether an invoice wants a person's eye before the rest: something missing, unsure, or lines and total that do not agree. */
export function needsLook(inv: PdfInvoice): boolean {
  const c = checkPdf(inv);
  return !!(inv.notes.length || c.head.length || Object.keys(c.lines).length || !c.adds || inv.lines.some((l) => l.unsure));
}
export const canConfirm = (invoices: PdfInvoice[]) => {
  const checks = invoices.map(checkPdf);
  return checks.some((c) => c.used) && checks.every((c) => !c.used || (!c.head.length && !Object.keys(c.lines).length));
};
/** A blank line for a charge the reader missed, for a person to fill in. */
export const blankLine = (inv: PdfInvoice): PdfLine => ({ id: `${inv.id}-m${inv.lines.length + 1}`, page: inv.pages[0] ?? 1, text: 'Added by you', cells: {}, use: true });
