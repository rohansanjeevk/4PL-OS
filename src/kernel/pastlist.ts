// A company's own shipment list (#1405): one row a shipment, with the day it was promised and the day it came. It says which
// shipments arrived after the promised day, and on any past day how many were overdue.
//
// Pure, and held in memory only: nothing here writes an event, reads the store, calls Claude or the network.
//
// What a list like this can and cannot show is the whole point of this file:
//   - late means after the promised day, by the dates as the file has them: times and time zones are dropped, nothing is allowed for
//   - it does not say what anybody knew on a day, so nothing here speaks of a warning
//   - a shipment with no delivery date is not known to be late: it is asked about, and never in the late figure
//   - where the file itself argues against a reading, the shipment is left out with its reason, or the person is asked
import { change, lateRows, PAST_PROMISED, type Cell } from './metrics';
import { carrierKey, placeKey, refKey } from './prospect';
import { joinHeadings } from './prospectwide';
import { guessMapping, missingFields, toRecords, type Field, type RowError, type SheetMapping } from './sheets';
import { medianRange } from './stats';

const DAY = 864e5;
/** below this many judged shipments a carrier or a route is shown and not compared */
export const LIST_MIN = 30;
/** a delivery this many days from its promise, either way, is more likely a wrong year or month than a real one */
export const FAR_DAYS = 180;
/** from this many shipments, if more than half came on exactly the promised day, the promise may have been rewritten */
const SAME_MIN = 10;
/** rows with one reference this far apart look like a number used again, as a container's is, and not parts of one shipment */
const REUSED_DAYS = 45;

export const LIST_FIELDS: Field[] = [
  { key: 'ref', label: 'Shipment reference', required: true, aliases: ['shipment', 'shipment no', 'shipment number', 'shipment id', 'shipment reference', 'reference', 'reference no', 'ref', 'ref no', 'consignment', 'consignment no', 'consignment number', 'lr', 'lr no', 'lr number', 'docket', 'docket no', 'awb', 'awb no', 'bl', 'bl no', 'container', 'container no', 'job no', 'order no', 'order number', 'delivery no', 'tracking no', 'tracking number', 'trip no', 'trip id', 'trip'] },
  { key: 'promised', label: 'Promised delivery date', required: true, aliases: ['promised', 'promised date', 'promised delivery', 'promised delivery date', 'committed date', 'committed delivery', 'committed delivery date', 'commit date', 'due date', 'due', 'delivery due', 'delivery due date', 'required date', 'required delivery date', 'required by', 'rdd', 'requested delivery date', 'planned delivery', 'planned delivery date', 'scheduled delivery', 'scheduled delivery date', 'target date', 'target delivery date', 'expected delivery', 'expected delivery date', 'expected date', 'estimated delivery', 'estimated delivery date', 'edd', 'eta', 'revised eta', 'latest eta', 'planned arrival'], hint: 'the day first agreed' },
  { key: 'delivered', label: 'Actual delivery date', required: true, aliases: ['delivered', 'delivered on', 'delivered date', 'delivered at', 'actual delivery', 'actual delivery date', 'actual delivered date', 'date delivered', 'date of delivery', 'pod date', 'actual arrival', 'actual arrival date', 'ata', 'actual date', 'received date', 'received on'] },
  { key: 'pickup', label: 'Day picked up or sent', aliases: ['pickup', 'pickup date', 'pick up date', 'picked up', 'dispatch date', 'dispatched', 'dispatched on', 'despatch date', 'ship date', 'shipped date', 'shipped on', 'departure date', 'departed', 'atd', 'lr date', 'booking date', 'invoice date'] },
  { key: 'carrier', label: 'Carrier', aliases: ['carrier', 'carrier name', 'transporter', 'transporter name', 'vendor', 'courier', 'shipping line', 'airline', 'line', 'haulier', 'forwarder', 'service provider', 'lsp'] },
  { key: 'origin', label: 'From', aliases: ['from', 'origin', 'origin city', 'pol', 'pickup city', 'source', 'from city', 'ship from', 'dispatch from'] },
  { key: 'destination', label: 'To', aliases: ['to', 'destination', 'destination city', 'pod', 'dest', 'delivery city', 'to city', 'ship to', 'ship to city'] },
  { key: 'status', label: 'Status', aliases: ['status', 'shipment status', 'current status', 'delivery status', 'order status', 'parcel status', 'consignment status', 'tracking status', 'docket status'], hint: 'returned and cancelled shipments are left out' },
];
const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

type Rec = { row: number; r: Record<string, string> };
/** The heading row and the rows under it; report titles above are passed over, and a heading over two rows is read as one. */
export function listTable(given: string[][]): { headers: string[]; records: Rec[] } {
  const rows = joinHeadings(given, LIST_FIELDS);
  const found = rows.slice(0, 15).map((r) => Object.values(listColumns(r.map((x) => String(x ?? '').trim()))).filter(Boolean).length);
  const best = Math.max(0, ...found);
  return toRecords(rows, best >= 2 ? found.indexOf(best) : undefined);
}

// what a heading means by its words, where it is not one of the names above: "dt" is a date, and "parcel_state" is two words
const wordsOf = (h: string) => ` ${h.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(?:dt|dte)\b/g, 'date').replace(/\b(?:dlvy|dlvry|delvy|delv|deliv)\b/g, 'delivery').replace(/\bact\b/g, 'actual').trim()} `;
const ELSE_DATE = /\b(?:pick ?up|picked|dispatch\w*|despatch\w*|loading|loaded|depart\w*|booking|booked|invoice|bill|payment|paid|amount|order|created|expiry|valid|return\w*|rto|cancel\w*|ship|shipped|lr|eway|e way|appointment)\b/;
const PROMISE = /\b(?:promis\w*|commit\w*|agreed|due|sla|tat|target|required|rdd|requested|scheduled|sched|planned|plan|deadline|contracted|original)\b/;
const GUESS = /\b(?:eta|edd|expected|estimated|est|revised|latest)\b/;
const ARRIVED = /\b(?:actual|delivered|pod|reached|arrived|arrival|received|completed|completion|handed over|unloaded|ata)\b/;
const PLAIN = /^ (?:date of |customer |final )?(?:delivery|arrival)(?: date| date time| on| time)? $/;
const REFS = [/\b(?:consignment|shipment|docket|lr|gr|awb|waybill|tracking|parcel|airway bill|con note|cnote)\b/, /\b(?:trip|load|job|container|booking|bl|challan)\b/, /\b(?:order|po|ref|reference|delivery|invoice)\b/];
const NOT_REF = /\b(?:date|time|status|state|type|name|qty|quantity|weight|wt|value|amount|partner|by|city|address|phone|mobile|pin|line|sr|sl|remark\w*|mode|size)\b/;
const CARRIES = /\b(?:carrier|transporter|transport|courier|fleet|haulier|haulage|lsp|3pl|forwarder|shipping line|airline|delivery partner|logistics partner|partner|agency)\b/;
const NOT_NAME = /\b(?:no|number|id|code|phone|mobile|gst|gstin|date|status|rate|type|charge\w*|remark\w*|vehicle|truck)\b/;
const STATUS = /\b(?:status|state|stage|outcome|disposition|result|remarks?|comments?|reason|condition|situation)\b/;
/** What comes back or is called off on an ordinary delivery: the empty container, the signed papers, the pallets, a booked slot. */
const PAPERS = 'empt(?:y|ies)|pod|pods|documents?|docs?|papers|packing|slots?|appointments?';
/** Load carriers are packaging when they come back, and the load itself when they are refused or go back to whoever sent them. */
const CARRIERS = 'crates?|pallets?|packaging|dunnage|bins?|drums?|cylinders?|trolleys?|roll ?cages?|totes?';
const THINGS = `${PAPERS}|${CARRIERS}`;
/** A column about the papers, the empty box or the pallets, and not about the shipment. */
const ofThing = (h: string) => new RegExp(`\\b(?:${THINGS})\\b`).exec(wordsOf(h))?.[0];
const IS_DATE = (c: string) => dayOf(c, 'dmy') != null || dayOf(c, 'mdy') != null;
const share = (cells: string[], f: (c: string) => boolean) => { const x = cells.filter((c) => c && !NONE.test(c)); return x.length ? x.filter(f).length / x.length : 0; };
/** A word a status column has in it, whatever the column is called. */
const STATUS_WORD = /^(?:not |un)?(?:deliver\w*|dlvd?\b|pod\b|in[ -_]?transit|pending|ofd\b|out for|return\w*|rto\b|rt[dsnv]\b|cancel\w*|cnc?l\b|cxl\b|refus\w*|reject\w*|complete\w*|closed|booked|picked|dispatched|on hold|lost|arrived|reached|en[ -]?route|attempt\w*)/i;
const saysStatus = (cells: string[]) => share(cells, (c) => STATUS_WORD.test(c)) >= 0.5;

/**
 * Which column is which. A promise by its own name comes before an estimate, and "Delivery date" is whichever of the two the file does
 * not name better. With the rows at hand a date column has to hold dates, so "Delivered: yes" is not one.
 */
export function listColumns(headers: string[], records?: readonly Rec[]): SheetMapping {
  const some = records?.slice(0, 400);
  const col = (h: string) => (some ?? []).map(({ r }) => (r[h] ?? '').trim());
  const dated = (h: string) => !some || !some.length || share(col(h), IS_DATE) >= 0.5;
  const named = (h: string) => !some || !some.length || share(col(h), IS_DATE) < 0.5;
  const map = guessMapping(headers, LIST_FIELDS);
  for (const k of ['promised', 'delivered', 'pickup']) if (map[k] && !dated(map[k])) map[k] = '';
  for (const k of ['ref', 'carrier', 'origin', 'destination', 'status']) if (map[k] && !named(map[k])) map[k] = '';
  const free = (k: string) => headers.filter((h) => h && (map[k] === h || !Object.values(map).includes(h)));
  for (const f of LIST_FIELDS.slice(1, 3)) {
    const names = f.aliases.map(key);
    const best = free(f.key).filter((h) => names.includes(key(h)) && dated(h)).sort((a, b) => names.indexOf(key(a)) - names.indexOf(key(b)))[0];
    if (best) map[f.key] = best;
  }
  const first = (k: string, test: (w: string, h: string) => boolean) => { if (!map[k]) map[k] = free(k).find((h) => test(wordsOf(h), h)) ?? ''; };
  first('delivered', (w, h) => ARRIVED.test(w) && !PROMISE.test(w) && !GUESS.test(w) && !ELSE_DATE.test(w) && dated(h) && !/\b(?:status|by|name)\b/.test(w));
  first('promised', (w, h) => PROMISE.test(w) && !ELSE_DATE.test(w) && !ARRIVED.test(w) && dated(h));
  first(map.delivered ? 'promised' : 'delivered', (w, h) => PLAIN.test(w) && dated(h));
  first('promised', (w, h) => PLAIN.test(w) && dated(h));
  first('promised', (w, h) => GUESS.test(w) && !ELSE_DATE.test(w) && dated(h));
  for (const re of REFS) first('ref', (w, h) => re.test(w) && !NOT_REF.test(w) && named(h));
  first('carrier', (w, h) => CARRIES.test(w) && !NOT_NAME.test(w) && named(h));
  // "State" may be Maharashtra: a status is known by what is in it
  if (some?.length && map.status && !STATUS.test(wordsOf(map.status).replace(/\bstate\b/, ''))) if (!saysStatus(col(map.status))) map.status = '';
  if (some?.length) first('status', (_w, h) => !ofThing(h) && saysStatus(col(h)));
  first('status', (w, h) => STATUS.test(w) && !ofThing(h) && !/\bstate\b/.test(w) && named(h));
  return map;
}
/** The columns of a file as it was found, before a person changes any. */
export const listGuess = (rows: string[][]): SheetMapping => { const t = listTable(rows); return listColumns(t.headers, t.records); };

/** What a file is, when it is no list of shipments: said before anybody is asked for a column it does not have. */
export function notList(rows: string[][]): { looksLike?: string; why: string; bring: string } | undefined {
  const { headers, records } = listTable(rows);
  const m = listColumns(headers, records);
  const w = headers.map(wordsOf);
  const bring = 'Bring a list with one row for each shipment, its promised delivery date and its actual delivery date. Most transport, courier and ERP systems export one.';
  const step = headers.find((_h, i) => /\b(?:milestone|event|step|activity|scan|checkpoint)\b/.test(w[i]) && !/\b(?:date|time|no|id)\b/.test(w[i]));
  const refs = m.ref ? new Set(records.map(({ r }) => refKey(r[m.ref] ?? ''))).size : 0;
  if (step && refs && records.length >= refs * 1.5 && new Set(records.map(({ r }) => r[step])).size > 1)
    return { looksLike: 'a tracking history', why: 'It has a row for each update and not one for each shipment.', bring };
  const any = (re: RegExp) => w.some((x) => re.test(x));
  // "Due date" and "Received on" are on a list of bills too, where they are about the money
  const toPay = !/deliver|arriv|destination|promis|commit|agreed/.test(wordsOf(m.promised ?? '')) && (!m.ref || /\b(?:bill|invoice)\b/.test(wordsOf(m.ref)));
  if (toPay && any(/\b(?:invoice|bill)\b/) && any(/\b(?:amount|total|taxable|gst|igst|cgst)\b/)) return { looksLike: 'a list of bills', why: 'It has amounts to pay, and no day a delivery was promised.', bring };
  if (any(/\b(?:stock|sku|on hand|inventory|reorder|closing balance|opening balance|batch|uom)\b/) && !(m.ref && !/\b(?:item|sku|stock|batch|order|po)\b/.test(wordsOf(m.ref)) && m.promised)) return { looksLike: 'a list of goods in stock', why: 'It counts goods, and has no day a delivery was promised.', bring };
  if (m.promised && m.delivered) return undefined;
  const dates = headers.filter((h) => h && share(records.slice(0, 400).map(({ r }) => (r[h] ?? '').trim()), IS_DATE) >= 0.5).length;
  if (any(/\b(?:rate|tariff)\b/) && any(/\b(?:origin|from|lane|route)\b/) && !m.promised && !m.delivered) return { looksLike: 'a list of rates', why: 'It has prices, and no promised or actual delivery dates.', bring };
  if (dates < 2) return { why: dates ? 'Only one of its columns holds dates, and both the promised and the actual delivery date are needed.' : 'None of its columns holds dates.', bring };
  return undefined;
}
/** Every sheet of a file is offered; the one whose headings say most is read. */
export function listSheet(sheets: readonly { name: string; rows: string[][] }[]): { name: string; rows: string[][] } | undefined {
  const known = (rows: string[][]) => Object.values(listGuess(rows)).filter(Boolean).length;
  return [...sheets].filter((s) => s.rows.length > 1).sort((a, b) => known(b.rows) - known(a.rows) || b.rows.length - a.rows.length)[0];
}

// ---------------------------------------------------------------------------------------------------------------
// dates, as days: 14 August is 14 August wherever the file was made

const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export type Order = 'dmy' | 'mdy';
const dayNo = (y: number, m: number, d: number): number | undefined => {
  const t = Date.UTC(y, m - 1, d);
  const c = new Date(t);
  return y > 1990 && y < 2100 && c.getUTCMonth() === m - 1 && c.getUTCDate() === d ? t / DAY : undefined;
};
const year = (s: string) => (s.length === 2 ? 2000 + +s : +s);
const TIME = /[T ,]+\d{1,2}[:.]\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:[ap]\.?m\.?)?\s*(?:z|utc|gmt|ist|[+-]\d{2}:?\d{2})?$/i;
const SLASHED = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/;
/** A cell with a date in it, as a day number; `order` is how 03/04/2026 is read. */
export function dayOf(raw: string, order: Order): number | undefined {
  const s = raw.trim().replace(TIME, '').trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) return +s > 32874 && +s < 73051 ? Math.floor(+s) - 25569 : undefined; // a spreadsheet's own day count
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return dayNo(+m[1], +m[2], +m[3]);
  m = SLASHED.exec(s);
  if (m) return order === 'dmy' ? dayNo(year(m[3]), +m[2], +m[1]) : dayNo(year(m[3]), +m[1], +m[2]);
  m = /^(\d{1,2})(?:st|nd|rd|th)?[ \-/]*([a-z]{3})[a-z]*\.?[ \-/,]*(\d{4}|\d{2})$/i.exec(s);
  if (m) return dayNo(year(m[3]), MON.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = /^([a-z]{3})[a-z]*\.?[ \-/]+(\d{1,2})(?:st|nd|rd|th)?[ \-/,]+(\d{4}|\d{2})$/i.exec(s);
  return m ? dayNo(year(m[3]), MON.indexOf(m[1].toLowerCase()) + 1, +m[2]) : undefined;
}
/** What the slashed dates of a file say about their order: a day above 12 settles it; both ways round argues with itself. */
export function dateOrder(cells: Iterable<string>): { order?: Order; mixed?: true; example?: string } {
  let d = false, m = false, example: string | undefined;
  for (const c of cells) {
    const x = SLASHED.exec(c.trim().replace(TIME, '').trim());
    if (!x) continue;
    if (+x[1] > 12) d = true;
    else if (+x[2] > 12) m = true;
    else if (x[1] !== x[2]) example ??= `${x[1]}/${x[2]}/${x[3]}`;
  }
  if (d && m) return { mixed: true, example };
  return d ? { order: 'dmy' } : m ? { order: 'mdy' } : example ? { example } : { order: 'dmy' };
}

// ---------------------------------------------------------------------------------------------------------------
// reading

/** What the person has said about the file, where the file does not settle it. */
/** Said beside the choice of the delivery column, always: with no such date in the file there is no answer, whatever is chosen. */
export const NO_DATE = 'If your list has no delivery date, it can’t show what came late.';
export interface ListAnswers {
  order?: Order;
  /** is the promised column the day first promised? */
  promise?: 'first' | 'latest' | 'unsure';
  /** is the delivered column the day each shipment arrived, when its heading says otherwise? */
  arrived?: 'yes' | 'no' | 'unsure';
  /** is the promised column a promise, when its heading says otherwise? */
  due?: 'yes' | 'no' | 'unsure';
  /** rows with one reference and different promised days */
  rows?: 'separate' | 'one' | 'unsure';
  /** were the delivered ones that mention a return sent back? */
  returns?: 'yes' | 'no';
  /** the person says it is a list of shipments, whatever it looks like */
  list?: 'yes';
}
export type LeftOut = 'noPromise' | 'repeated' | 'cancelled' | 'returned' | 'onTheWay' | 'beforePickup' | 'future' | 'far' | 'unreadable';
export const LEFT_OUT: Record<LeftOut, string> = {
  noPromise: 'No promised date',
  repeated: 'One reference on several rows with different promised days',
  cancelled: 'Cancelled, by what its row says',
  returned: 'Returned or refused, by what its row says',
  onTheWay: 'Has a delivery date, but its status says it has not arrived',
  beforePickup: 'Delivered before it was picked up',
  future: 'Has a delivery date that is still to come',
  far: `Delivered more than ${FAR_DAYS} days from its promised date, so one of the dates is likely wrong`,
  unreadable: 'A date that can’t be read',
};
export interface Listed {
  ref: string;
  /** the file's own rows */
  rows: number[];
  carrier: string;
  origin: string;
  destination: string;
  promised: number;
  delivered: number;
  /** days after the promised day; zero or less is on time */
  after: number;
}
export interface Question {
  id: keyof ListAnswers;
  /** no late figure is shown until it is answered */
  holds: boolean;
  why: string;
  ask: string;
  answers: [string, string][];
  /** the shipments it is about */
  list?: { ref: string; text: string }[];
  /** set when the answer given means no late figure can be shown */
  stuck?: string;
}
export interface ListRead {
  /** rows with anything in them */
  rows: number;
  shipments: number;
  /** rows that are more of a shipment already counted */
  folded: number;
  carriers: number;
  judged: Listed[];
  left: { ref: string; rows: number[]; why: LeftOut; /** it came after its promised day all the same */ late?: true }[];
  /** the promised day has passed by the end of the file and there is no delivery date: late, or a gap in the list */
  open: { ref: string; rows: number[]; carrier: string; promised: number }[];
  /** no delivery date, and the promised day is not before the end of the file */
  notDue: number;
  questions: Question[];
  errors: RowError[];
  /** said beside the figure: what may make it too high or too low */
  notes: string[];
  /** something in the file that no answer puts right: no late figure can be shown */
  trouble?: string;
  /** the last day anything was delivered: where the file ends */
  end: number | null;
}
const NONE = /^(?:-+|–|—|n\.?a\.?|n\/a|nil|null|none|pending|tbd|tba|awaited|not delivered|in transit|0|0000-00-00)$/i;
/** What is only denied ("not returned") is taken out before a row is read for these words. */
const DENIED = /\b(?:not|no|non|never|without|nor)[ -]+(?:been |yet |to be )?(?:returned?|returns|cancell?ed|cancellations?|rejected|rejections?|refused|refusal|rto)\b/gi;
const TO_SENDER = ' to (?:the )?(?:origin|sender|shipper|consignor|seller|vendor|hub|depot|warehouse)';
const OF_THINGS = new RegExp(
  [
    `\\b(?:${PAPERS})\\b(?: (?!to (?:origin|sender|shipper))[\\w-]+){0,2} (?:returned|return|sent back|cancell?ed|rejected|refused)\\b`,
    `\\b(?:returned|return of|return|cancell?ed)(?: (?:the|all|of|\\d+|first|our|old))* (?:${PAPERS})\\b`,
    `\\b(?:${CARRIERS})\\b(?: (?!to (?:origin|sender|shipper))[\\w-]+){0,2} (?:returned|return|sent back)\\b(?!${TO_SENDER})`,
    `\\b(?:returned|return of|return)(?: (?:the|all|of|\\d+|our|old))* (?:${CARRIERS})\\b(?!${TO_SENDER})`,
  ].join('|'),
  'gi',
);
const CANCELLED = /\b(?:cancell?ed|cancell?ation|cancel|voided|void)\b/i;
const RETURNED = /\b(?:rto(?! (?:charge|fine|tax|permit|check|fee|office|paper)\w*)|returned|return(?:ing)? to (?:origin|sender|shipper|consignor|warehouse|hub|depot|seller|vendor)|delivered (?:back )?to (?:origin|sender|shipper|consignor|seller)|return (?:initiated|received|delivered|in transit|completed?|accepted)|refused|refusal|rejected|rejection|sent back|brought back)\b/i;
/** A cell that is nothing but a code. */
const CODE: [RegExp, Taken][] = [[/^(?:rto|rts|rtd|rtv|rtn|rtnd|rej|rejd)$/i, 'returned'], [/^(?:cnl|cncl|cnld|cxl|cxld|canc)$/i, 'cancelled']];
/** Codes that are also other things (CAN is Canada), so only in a status. */
const STATUS_CODE: [RegExp, Taken][] = [[/^(?:ret|return|returns|ref)$/i, 'returned'], [/^can$/i, 'cancelled']];
/** A status that begins by saying it arrived. "RTO delivered" and "Delivered to shipper" do not. */
const ARRIVED_SAID = /^(?:successfully |order |shipment |consignment |goods )?(?:delivered(?! (?:back )?to (?:origin|sender|shipper|consignor|seller))|dlvd?\b|dld\b|del$|completed?\b|closed\b|pod (?:received|recd|rcvd|uploaded|ok|done|collected|submitted|attached|signed)|received|arrived|reached|signed)/i;
/** Some of the load and not the shipment: "2 cartons damaged and returned", "1 pc rejected", "partly refused". */
const PART = /\b(?:partial(?:ly)?|partly|in part|some|few)\b|(?<!\b(?:all|entire|full|whole|total)(?: of)?(?: the)? )\b(?:\d+|one|two|three|four|five|a|an)(?: \w+)? (?:cartons?|ctns?|crtns?|pcs?|pieces?|box(?:es)?|units?|bags?|cases?|items?|nos?|packets?|pkts?|pkgs?|rolls?|bottles?|kgs?|bundles?|sets?|pallets?|crates?|drums?)\b/i;
const NO = /^(?:n|no|false|f|0)$/i;
/** The signed delivery paper is in, so it arrived, whatever the column is called. */
const POD_IN = /^(?:pod )?(?:y|yes|received|recd|rcvd|uploaded|ok|done|collected|submitted|attached|signed|available)\b/i;
const YES = /^(?:y|yes|true|t|x|✓|✔|1)$/i;
type Taken = 'returned' | 'cancelled';
const clean = (c: string) => c.replace(/_+/g, ' ').replace(DENIED, ' ').replace(OF_THINGS, ' ').trim();
const wordsSay = (c: string): Taken | undefined => {
  const t = c.replace(/_+/g, ' ').trim();
  for (const [re, x] of CODE) if (re.test(t)) return x;
  const said = clean(c);
  return RETURNED.test(said) ? 'returned' : CANCELLED.test(said) ? 'cancelled' : undefined;
};
/** A column that is about the shipment and nothing but this: "Returned?", "RTO date", "Cancelled". Not "POD returned", "Returned crates"
 *  or "E-way bill cancelled": that paper can be cancelled and made again while the goods travel. */
const flagOf = (h: string): { of: Taken; sure: boolean } | undefined => {
  const w = wordsOf(h);
  if (new RegExp(`\\b(?:${THINGS}|containers?|boxes|cartons?|package|assets?|material|returnable|charges?|amount|cost|fee|value|policy|window|by|due|address|reason|load|trip|vehicle|truck|invoice|payment|remarks?|status|e ?way|ewb)\\b`).test(w)) return undefined;
  // "Return date" is often the day the empty box went back, and a count is of pieces: these are asked about, and decide nothing
  const sure = !/\breturn\b|\b(?:qty|quantity|units?|pcs|pieces|items|count|weight|number|no)\b/.test(w);
  return /\b(?:return|returned|returns|rto|refused|rejected)\b/.test(w) ? { of: 'returned', sure } : /\bcancell?\w*\b/.test(w) ? { of: 'cancelled', sure } : undefined;
};
/** A status that says plainly what became of the shipment; any other is named beside the figure. */
const KNOWN = /\b(?:deliver\w*|dlvd?|del|dld|pod|complet\w*|closed?|ok|done|received|arrived|reached|signed|success\w*|late|delay\w*|on[ -]?time|early|unloaded|handed|accepted|short|damaged?|partial\w*)\b/i;
const ON_THE_WAY = /\b(?:in[ -]?transit|on the way|out for delivery|not (?:yet )?delivered|undelivered|pending|booked|planned|awaiting|yet to|dispatched|en route|departed|picked up|lost|ofd|attempt(?:ed)?)\b/i;
const ESTIMATE = (h: string) => /\b(?:eta|edd|est|estimated?|expected|revised|latest|updated|current)\b/.test(wordsOf(h)) && !/\b(?:original|first|initial|agreed|promis\w*|commit\w*)\b/.test(wordsOf(h));

// what a heading chosen for the delivery date says the date is of, when it is not the day a shipment arrived (#2160)
const OTHER_DAY: [RegExp, string][] = [
  [/\b(?:eta|etd|edd|est|estimated?|expected|planned|plan|scheduled?|sched|promis\w*|commit\w*|due|sla|tat|target|required|rdd|requested|deadline|revised)\b/, 'a day that was planned'],
  [/\b(?:sent|send|book(?:ed|ing)?|dispatch\w*|despatch\w*|disp|desp|ship(?:ped|ping)?|pick ?up|pick|picked|load(?:ed|ing)?|depart\w*|atd|etd|collected|collection|out for delivery)\b|\b(?:shipment|consignment|lr|gr|docket|bilty|awb|bl|waybill|challan) date\b/, 'the day a shipment was booked, picked up or sent'],
  [/\b(?:invoiced?|invoicing|bill(?:ed|ing)?|payment|paid|created?|creation|order(?:ed)?|po|indent)\b/, 'the day of an order or a bill'],
  [/\b(?:return\w*|rto|cancel\w*)\b/, 'the day a shipment was returned or cancelled'],
];
const partsOf = (heading: string) => heading.split(/[/&+,;|()[\]]|\s-\s|\b(?:and|or)\b/i).map((p) => wordsOf(p)).filter((w) => w.trim() && !/^ (?:date|time|on|at|day)(?: (?:date|time))? $/.test(w));
/** "Delivery date" and "order delivery" name a delivery; "delivery order" and "delivery booked" name something else. */
const namesDelivery = (w: string) => !/\bout for delivery\b/.test(w) && (/\b(?:delivery|arrival) (?:date|time|day|on)\b|\b(?:date|day|time) of (?:delivery|arrival)\b(?! (?:order|invoice|booking|bill|challan)\b)/.test(w) || /\b(?:delivery|arrival) $/.test(w));
/**
 * What a heading chosen for the delivery date names instead, or undefined when it may well be the day of arrival. Each part of
 * "Dispatched / delivered on" is read by itself, and one that means arrival is enough. Within a part "delivered" settles it; "delivery"
 * does as "delivery date" or "order delivery", and not as "delivery order" or "delivery booked".
 */
export function otherDay(heading: string): string | undefined {
  const said = partsOf(heading).map((w) => {
    const other = OTHER_DAY.find(([re]) => re.test(w))?.[1];
    if (!other) return { arrival: ARRIVED.test(w) || PLAIN.test(w) || /\bdelivery\b/.test(w), other };
    const planned = other === OTHER_DAY[0][1];
    const arrived = /\bactual (?:delivery|arrival)\b/.test(w) || (/\b(?:delivered|arrived|ata|pod|reached|unloaded|handed over|shipped goods received)\b/.test(w) && !/\b(?:not|un) ?delivered\b|\bto be delivered\b/.test(w) && !planned);
    return { arrival: arrived || (!planned && namesDelivery(w)), other };
  });
  return said.some((x) => x.arrival) ? undefined : said.find((x) => x.other)?.other;
}

/**
 * What a heading chosen for the promised date names instead, or undefined when it may well be the promise. "Delivery date" may be, and
 * so may an estimate, which has a question of its own; "promised dispatch" is a promise of another day.
 */
export function otherPromise(heading: string): string | undefined {
  const said = partsOf(heading).map((w) => {
    const promise = PROMISE.test(w) || GUESS.test(w);
    if (!promise && /\b(?:actual|delivered|arrived|ata|pod|reached|unloaded|handed over)\b/.test(w)) return { ok: false, other: 'the day a shipment arrived' };
    const other = OTHER_DAY.slice(1).find(([re]) => re.test(w))?.[1];
    if (!other) return { ok: promise || PLAIN.test(w) || /\bdelivery\b/.test(w), other: !promise && /\breceived\b/.test(w) ? 'the day a shipment arrived' : undefined };
    // made at the booking: the promise is what the day is of
    if (namesDelivery(w) || /\bpromis\w*(?: date)? at booking\b/.test(w)) return { ok: true, other };
    // an order has a promised day; a bill's due day is for the money, and a promised dispatch is no delivery
    const fine = promise && !/\b(?:invoiced?|bill(?:ed|ing)?|payment|paid|sent|dispatch\w*|despatch\w*|disp|desp|ship(?:ped|ping)?|pick ?up|pick|picked|load(?:ed|ing)?|depart\w*|collected|collection|return\w*|rto|etd)\b/.test(w) && !/\b(?:book(?:ed|ing)?|created?|creation) (?:date |on )?$/.test(w);
    return { ok: fine, other };
  });
  return said.some((x) => x.ok) ? undefined : said.find((x) => x.other)?.other;
}

/** "Delivered, POD pending" has arrived; "Not delivered" has not. */
const stillOut = (s: string) => { const t = s.replace(/_/g, ' '); return ON_THE_WAY.test(t) && !/\bpod\b|\bdelivered\b/i.test(t.replace(/not (?:yet )?delivered|undelivered/gi, '')); };

interface Row {
  row: number;
  ref: string;
  carrier: string;
  origin: string;
  destination: string;
  status: string;
  taken?: Taken;
  /** it arrived, and its row also speaks of a return or a cancellation: the words */
  mentions?: string;
  /** it arrived by what its status or its paper says, and not only by having a date */
  marked?: true;
  promised?: number;
  delivered?: number;
  pickup?: number;
  bad?: true;
}

const TOTALS = /^(?:(?:sub|grand|overall|page|monthly|month)[ -]*)?totals?\b(?![ -]*[a-z]*\d)/i;

/** `today`: the day the check is run, as a day number: nothing has been delivered after it. */
export function readList(rows: string[][], m: SheetMapping, answers: ListAnswers, today: number): ListRead {
  const out: ListRead = { rows: 0, shipments: 0, folded: 0, carriers: 0, judged: [], left: [], open: [], notDue: 0, questions: [], errors: [], notes: [], end: null };
  const { headers, records } = listTable(rows);
  const stop = (msg: string) => (out.errors.push({ row: 1, msg }), out);
  const twice = headers.find((h, i) => h && headers.indexOf(h) !== i && Object.values(m).includes(h));
  if (twice) return stop(`Repeated column heading "${twice}"; rename the columns so each has a distinct name.`);
  const miss = missingFields(m, LIST_FIELDS);
  if (miss.length) return stop(`Missing columns: ${miss.join(', ')}`);
  const g = (r: Record<string, string>, k: string) => (m[k] ? (r[m[k]] ?? '').trim() : '');

  // ---- what a row says of itself, by the file's own columns, so that no choice of a column can lose it
  const auto = listColumns(headers, records);
  const names = new Set(['ref', 'carrier', 'origin', 'destination', 'promised', 'delivered', 'pickup'].map((k) => auto[k]).filter(Boolean));
  const texts = headers.filter((h) => h && !names.has(h));
  const cellsOf = (h: string) => records.map(({ r }) => (r[h] ?? '').trim());
  const flags = texts.flatMap((h) => {
    const f = flagOf(h);
    // filled on most rows it is no list of exceptions, whatever it is called
    return f ? [{ h, of: f.of, sure: f.sure && cellsOf(h).filter((c) => YES.test(c) || IS_DATE(c)).length * 2 <= records.length }] : [];
  });
  const full = (h: string) => cellsOf(h).filter(Boolean).length * 2 > records.length;
  const isStatus = (h: string) => !ofThing(h) && ((/\b(?:status|state)\b/.test(wordsOf(h)) && !new RegExp(`\\b(?:${THINGS}|payment|invoice|billing|bill|gst|claim)\\b`).test(wordsOf(h))) || (full(h) && saysStatus(cellsOf(h))));
  const statuses = [...new Set([...texts.filter((h) => !flags.some((f) => f.h === h) && isStatus(h)), ...(m.status && !flags.some((f) => f.h === m.status) ? [m.status] : [])])];
  const firm = new Set(statuses.filter(isStatus));
  /** What the row says became of the shipment. A status wins over a remark, and a remark decides only where nothing says it arrived. */
  const fate = (r: Record<string, string>, arrived: boolean): Pick<Row, 'taken' | 'mentions' | 'marked'> => {
    const at = (h: string) => (r[h] ?? '').trim();
    for (const f of flags) if (f.sure && (YES.test(at(f.h)) || IS_DATE(at(f.h)))) return { taken: f.of };
    let delivered = false;
    let back: Taken | undefined, words = '', weak = true;
    for (const h of statuses) {
      const c = at(h);
      const said = STATUS_CODE.find(([re]) => re.test(c))?.[1] ?? wordsSay(c);
      if (said && PART.test(c) && !ARRIVED_SAID.test(c)) {
        words ||= c;
        continue;
      }
      if (ARRIVED_SAID.test(c.replace(/_+/g, ' '))) {
        delivered = true;
        if (said) words ||= c;
      } else if (said) {
        back ??= said;
        words ||= c;
        if (firm.has(h)) weak = false;
      }
    }
    const paper = texts.some((h) => /^pods?$/.test(ofThing(h) ?? '') && !/\bpending\b/.test(wordsOf(h)) && POD_IN.test(at(h)));
    // a status against it stands; a remark that stands in for a status gives way to the signed paper
    if (back && !delivered && !(paper && weak)) return { taken: back };
    if (paper) delivered = true;
    // "Returned?" says no: then a remark about something that went back is about something else
    const denied = flags.some((f) => f.sure && f.of === 'returned' && NO.test(at(f.h)));
    let remark: Taken | undefined;
    for (const h of texts) {
      if (statuses.includes(h) || flags.some((f) => f.h === h)) continue;
      const c = at(h);
      const said = c && !/^[\d.,]+$/.test(c) ? wordsSay(ofThing(h) ? `${ofThing(h)} ${c}` : c) : undefined;
      if (!said || (denied && said === 'returned')) continue;
      if (!PART.test(c)) remark ??= said;
      words ||= c;
    }
    for (const f of flags) if ((!f.sure || Number(at(f.h)) > 1) && (YES.test(at(f.h)) || Number(at(f.h)) > 0) && !IS_DATE(at(f.h))) words ||= `${f.h}: ${at(f.h)}`;
    if (remark && !delivered && !arrived) return { taken: remark };
    return words ? { mentions: words.slice(0, 80), ...(delivered ? { marked: true as const } : {}) } : {};
  };
  const statusOf = (r: Record<string, string>) => [...new Set([auto.status, m.status].filter(Boolean).map((h) => (r[h] ?? '').trim()).filter(Boolean))].join('; ');

  // ---- which way round the dates are
  const cells = records.flatMap(({ r }) => [g(r, 'promised'), g(r, 'delivered'), g(r, 'pickup')]);
  const said = dateOrder(cells);
  if (!said.order) {
    const ex = said.example ?? '';
    const [a, b, y] = ex.split('/');
    const as = (d: string, mo: string) => `${+d} ${MON[+mo - 1]?.replace(/^./, (x) => x.toUpperCase())} ${year(y)}`;
    out.questions.push({
      id: 'order',
      holds: !answers.order,
      why: said.mixed ? 'Some dates in this file have the day first and some have the month first.' : 'The dates in this file can be read two ways.',
      ask: ex ? `What day is ${ex}?` : 'Which comes first, the day or the month?',
      answers: ex ? [['dmy', as(a, b)], ['mdy', as(b, a)]] : [['dmy', 'The day'], ['mdy', 'The month']],
    });
  }
  const order = said.order ?? answers.order ?? 'dmy';

  // a spreadsheet program that reads dates the other way round turns 03/04 into a date of its own and leaves 25/04 as text
  for (const k of ['promised', 'delivered'] as const) {
    const col = records.map(({ r }) => g(r, k).replace(TIME, '').trim());
    const text = col.filter((c) => SLASHED.test(c)), real = col.filter((c) => /^\d{4}-\d{2}-\d{2}$/.test(c));
    if (text.length >= 3 && real.length >= 3 && text.every((c) => { const x = SLASHED.exec(c)!; return +x[1] > 12 || +x[2] > 12; }) && real.every((c) => +c.slice(8) <= 12))
      out.trouble = `The dates in “${m[k]}” look changed by a spreadsheet program: every day up to the 12th is a date and every later one is text, so day and month are likely swapped in some. Export the list again and choose it without opening it first.`;
  }

  // ---- the rows
  const all: Row[] = [];
  for (const { row, r } of records) {
    const ref = g(r, 'ref');
    const dates = ['promised', 'delivered', 'pickup'].map((k) => g(r, k));
    // the file's own totals, whichever column says so
    if (TOTALS.test(ref) || (Object.values(r).some((v) => TOTALS.test(v.trim())) && !(dayOf(dates[0], 'dmy') ?? dayOf(dates[0], 'mdy')))) continue;
    out.rows++;
    if (!ref) {
      out.errors.push({ row, msg: 'no shipment reference' });
      continue;
    }
    const x: Row = { row, ref, carrier: g(r, 'carrier'), origin: g(r, 'origin'), destination: g(r, 'destination'), status: statusOf(r) };
    (['promised', 'delivered', 'pickup'] as const).forEach((k, i) => {
      if (!dates[i] || NONE.test(dates[i])) return;
      const d = dayOf(dates[i], order);
      if (d != null) x[k] = d;
      else if (k !== 'pickup') {
        x.bad = true;
        out.errors.push({ row, msg: `unreadable ${k === 'promised' ? 'promised' : 'delivery'} date "${dates[i]}"` });
      }
    });
    Object.assign(x, fate(r, x.delivered != null));
    all.push(x);
  }

  // ---- one shipment from its rows: counted once however many lines, containers or legs it has
  const by = new Map<string, Row[]>();
  const separate = answers.rows === 'separate';
  for (const x of all) {
    // separate deliveries under one number are told apart by the day each was promised; what was promised together is still one
    const k = separate ? `${refKey(x.ref)}|${x.promised ?? `on ${x.delivered ?? ''}`}` : refKey(x.ref);
    (by.get(k) ?? by.set(k, []).get(k)!).push(x);
  }
  const reused: string[] = [];
  const merged: { x: Row; rows: number[]; clash?: true }[] = [];
  for (const every of by.values()) {
    // a part that was cancelled is no part of the shipment, unless all of it was
    const live = every.filter((r) => r.taken !== 'cancelled');
    const rs = live.length ? live : every;
    const rows = rs.map((r) => r.row);
    const given = (k: 'promised' | 'delivered' | 'pickup') => rs.map((r) => r[k]).filter((d): d is number => d != null);
    // different promised days may be four weekly deliveries on one order, or the legs of one journey: only the person knows. And a
    // number used again, as a container's is, may have no promise on one of its rows
    const far = given('delivered').length > 1 ? Math.max(...given('delivered')) - Math.min(...given('delivered')) : 0;
    if (!separate && (new Set(given('promised')).size > 1 || far > REUSED_DAYS)) {
      reused.push(rs[0].ref);
      if (answers.rows !== 'one') {
        merged.push({ x: rs[0], rows, clash: true });
        continue;
      }
    }
    // one shipment, however many items, containers or legs: it has arrived when its last part has, and the last promise counts
    out.folded += every.length - 1;
    const last = rs.reduce((p, r) => ((r.delivered ?? -1) >= (p.delivered ?? -1) ? r : p));
    const one = (f: (r: Row) => string) => (new Set(rs.map((r) => carrierKey(f(r)))).size === 1 ? f(rs[0]) : '');
    merged.push({
      rows,
      x: {
        row: rs[0].row, ref: rs[0].ref, carrier: one((r) => r.carrier), origin: rs[0].origin, destination: last.destination,
        status: rs.find((r) => stillOut(r.status))?.status ?? last.status, taken: rs.find((r) => r.taken)?.taken, mentions: rs.find((r) => r.mentions)?.mentions,
        ...(rs.every((r) => !r.mentions || r.marked) ? { marked: true as const } : {}),
        ...(rs.some((r) => r.bad) ? { bad: true as const } : {}),
        promised: given('promised').length ? Math.max(...given('promised')) : undefined,
        delivered: given('delivered').length === rs.length ? Math.max(...given('delivered')) : undefined,
        pickup: given('pickup').length ? Math.min(...given('pickup')) : undefined,
      },
    });
  }
  out.shipments = merged.length;
  out.carriers = new Set(merged.map(({ x }) => x.carrier && carrierKey(x.carrier)).filter(Boolean)).size;
  if (reused.length || separate) {
    const some = reused.length;
    const is = some === 1;
    out.questions.push({
      id: 'rows',
      // with many of them left out, what is left says little about the list
      holds: !answers.rows && some * 10 > merged.length,
      why: some ? `${some.toLocaleString('en-IN')} reference${is ? ' is' : 's are'} on several rows with different promised days, such as ${reused[0]}.${answers.rows === 'one' ? '' : ` ${is ? 'It is' : 'They are'} not judged until you say.`}` : 'Some references are on several rows with different promised days.',
      ask: 'What are the rows with one reference?',
      answers: [['separate', 'Separate deliveries'], ['one', 'Legs or parts of one shipment'], ['unsure', 'Not sure']],
    });
  }

  // ---- what each can be used for
  const ends = merged.filter(({ x, clash: c }) => !c && x.delivered != null && x.delivered <= today && !(x.promised != null && Math.abs(x.delivered - x.promised) > FAR_DAYS)).map(({ x }) => x.delivered!);
  out.end = ends.reduce<number | null>((a, d) => (a == null || d > a ? d : a), null);
  for (const { x, rows: at, clash: c } of merged) {
    const late = c ? all.some((r) => at.includes(r.row) && r.promised != null && r.delivered != null && r.delivered > r.promised) : x.promised != null && x.delivered != null && x.delivered > x.promised && x.delivered <= today && x.delivered - x.promised <= FAR_DAYS;
    const leave = (why: LeftOut) => void out.left.push({ ref: x.ref, rows: at, why, ...(late ? { late: true as const } : {}) });
    if (x.taken) leave(x.taken);
    else if (x.mentions && answers.returns === 'yes') leave(wordsSay(x.mentions) === 'cancelled' ? 'cancelled' : 'returned');
    else if (c) leave('repeated');
    else if (x.bad) leave('unreadable');
    else if (x.promised == null) leave('noPromise');
    else if (x.delivered == null) {
      if (out.end != null && x.promised < out.end) out.open.push({ ref: x.ref, rows: at, carrier: x.carrier, promised: x.promised });
      else out.notDue++;
    } else if (x.delivered > today) leave('future');
    else if (stillOut(x.status)) leave('onTheWay');
    else if (x.pickup != null && x.delivered < x.pickup) leave('beforePickup');
    else if (Math.abs(x.delivered - x.promised) > FAR_DAYS) leave('far');
    else out.judged.push({ ref: x.ref, rows: at, carrier: x.carrier, origin: x.origin, destination: x.destination, promised: x.promised, delivered: x.delivered, after: x.delivered - x.promised });
  }

  // ---- marked delivered, and the row speaks of a return: judged, and asked
  const told = merged.filter(({ x, clash: c }) => x.mentions && !x.taken && !c && x.delivered != null);
  if (told.length)
    out.questions.push({
      id: 'returns',
      holds: false,
      why: `${told.length.toLocaleString('en-IN')} shipment${told.length === 1 ? '' : 's'} ${told.every(({ x }) => x.marked) ? 'marked delivered' : 'with a delivery date'} also mention${told.length === 1 ? 's' : ''} a return or a cancellation. ${answers.returns === 'yes' ? `${told.length === 1 ? 'It is' : 'They are'} left out.` : `${told.length === 1 ? 'It is' : 'They are'} judged as delivered.`}`,
      ask: told.length === 1 ? 'Was it returned or cancelled?' : 'Were they returned or cancelled?',
      answers: [['no', told.length === 1 ? 'No, it arrived' : 'No, they arrived'], ['yes', told.length === 1 ? 'Yes, leave it out' : 'Yes, leave them out']],
      list: told.map(({ x }) => ({ ref: x.ref, text: `says “${x.mentions}”` })),
    });

  // ---- is it a promise at all
  const exact = out.judged.filter((x) => x.after === 0).length;
  const notDue = otherPromise(m.promised);
  const named = ESTIMATE(m.promised);
  const same = out.judged.length >= SAME_MIN && exact * 2 > out.judged.length;
  if ((named || same) && (!notDue || answers.due === 'yes')) {
    const a = answers.promise;
    // a good carrier arrives on the day too, so many exact days are a note and not a stop
    const holds = a === 'latest' || (named && a !== 'first');
    out.questions.unshift({
      id: 'promise',
      holds,
      why: named ? `“${m.promised}” sounds like an estimate, which may have been updated along the way.` : `${exact.toLocaleString('en-IN')} of ${out.judged.length.toLocaleString('en-IN')} shipments arrived on exactly the day in “${m.promised}”. That is good service, or a date that was updated along the way. If it was updated, more shipments were late than this shows.`,
      ask: `Is “${m.promised}” the day first promised?`,
      answers: [['first', 'Yes, as first promised'], ['latest', 'No, the latest estimate'], ['unsure', 'Not sure']],
      ...(holds && a ? { stuck: 'Against a date that moves, a late shipment looks on time. So no late figure is shown. Choose the column with the day first promised, if the file has one.' } : {}),
    });
  }

  // ---- is it the day it arrived at all
  const other = otherDay(m.delivered);
  if (m.delivered === m.promised) out.trouble ??= `“${m.delivered}” is chosen for both the promised and the delivery date, so nothing could look late. Choose another column for one of them. ${NO_DATE}`;
  else if (other) {
    const a = answers.arrived;
    out.questions.unshift({
      id: 'arrived',
      holds: a !== 'yes',
      why: `“${m.delivered}” sounds like ${other}, not the day it arrived.`,
      ask: `Is “${m.delivered}” the day each shipment was delivered?`,
      answers: [['yes', 'Yes, the day it was delivered'], ['no', 'No'], ['unsure', 'Not sure']],
      ...(a && a !== 'yes' ? { stuck: `Without the day each shipment arrived, no late figure is shown. Choose the column with the delivery date, if the file has one. ${NO_DATE}` } : {}),
    });
  }

  if (notDue && m.delivered !== m.promised) {
    const a = answers.due;
    out.questions.unshift({
      id: 'due',
      holds: a !== 'yes',
      why: `“${m.promised}” sounds like ${notDue}, not the day it was promised.`,
      ask: `Is “${m.promised}” the day each delivery was promised?`,
      answers: [['yes', 'Yes, the promised day'], ['no', 'No'], ['unsure', 'Not sure']],
      ...(a && a !== 'yes' ? { stuck: 'Without the day each delivery was promised, no late figure is shown. Choose the column with the promised date, if the file has one. If your list has no promised date, it can’t show what came late.' } : {}),
    });
  }

  // ---- what may make the figure wrong, said beside it
  const remarks = statuses.length > 0 || texts.some((h) => STATUS.test(wordsOf(h)) && !/\bstate\b/.test(wordsOf(h)) && records.some(({ r }) => (r[h] ?? '').trim()));
  if (!auto.status && !m.status && !flags.length && !remarks) out.notes.push('We found no status column, so returned or cancelled shipments may be counted.');
  const judgedRows = new Set(out.judged.flatMap((x) => x.rows));
  const unknown = new Map<string, number>();
  for (const x of all) if (judgedRows.has(x.row) && x.status && !KNOWN.test(x.status.replace(/_/g, ' ')) && x.status.length <= 24) unknown.set(x.status, (unknown.get(x.status) ?? 0) + 1);
  if (unknown.size) {
    const top = [...unknown].sort((a, b) => b[1] - a[1]);
    out.notes.push(`We don’t know what ${top.length === 1 ? 'this status means' : 'these statuses mean'}: ${top.slice(0, 4).map(([t, k]) => `“${t}” (${k.toLocaleString('en-IN')})`).join(', ')}${top.length > 4 ? ` and ${top.length - 4} more` : ''}. If any means returned or cancelled, those shipments are counted.`);
  }
  return out;
}
/** Whether an answer is still needed before any late figure can be shown. */
export const held = (r: ListRead) => !!r.trouble || r.questions.some((q) => q.holds);

// ---------------------------------------------------------------------------------------------------------------
// the answer

export interface Group {
  name: string;
  late: number;
  cell: Cell;
  /** against all the others: said only when it is more than chance, over as many comparisons as are made */
  verdict: 'better' | 'worse' | 'unclear' | 'few';
}
export interface ListScore {
  judged: number;
  late: number;
  cell: Cell;
  /** of the late ones, the middle number of days after the promised day, with its range */
  middle: number | null;
  /** the same in words: "half of them by 5 days or more", or "most by 1 day" where the middle is also the least */
  halfBy: { most: boolean; days: number; orMore: boolean } | null;
  middleRange: [number, number] | null;
  worst: number;
  carriers: Group[];
  routes: Group[];
}
function groups(js: readonly Listed[], of: (x: Listed) => { key: string; name: string } | null): Group[] {
  const by = new Map<string, { name: string; js: Set<Listed> }>();
  for (const x of js) {
    const k = of(x);
    if (k) (by.get(k.key) ?? by.set(k.key, { name: k.name, js: new Set() }).get(k.key)!).js.add(x);
  }
  const big = [...by.values()].filter((g) => g.js.size >= LIST_MIN && js.length - g.js.size >= LIST_MIN).length;
  return [...by.values()]
    .map(({ name, js: mine }): Group => {
      const a = lateRows([...mine].map((x) => x.after > 0));
      const rest = lateRows(js.filter((x) => !mine.has(x)).map((x) => x.after > 0));
      const late = [...mine].filter((x) => x.after > 0).length;
      const cell = PAST_PROMISED.calc(a);
      if (a.length < LIST_MIN || rest.length < LIST_MIN) return { name, late, cell, verdict: 'few' };
      const c = change(PAST_PROMISED, a, rest);
      const sure = c.p != null && c.p * big < 0.05 && (c.verdict === 'better' || c.verdict === 'worse');
      return { name, late, cell, verdict: sure ? (c.verdict as 'better' | 'worse') : 'unclear' };
    })
    .sort((a, b) => b.late - a.late || b.cell.n - a.cell.n || (a.name < b.name ? -1 : 1));
}
export function scoreList(js: readonly Listed[]): ListScore {
  const days = js.filter((x) => x.after > 0).map((x) => x.after).sort((a, b) => a - b);
  const n = days.length;
  return {
    judged: js.length,
    late: n,
    cell: PAST_PROMISED.calc(lateRows(js.map((x) => x.after > 0))),
    middle: n ? (days[(n - 1) >> 1] + days[n >> 1]) / 2 : null,
    halfBy: !n ? null : days[n >> 1] === days[0] ? { most: days.filter((d) => d === days[0]).length * 2 > n, days: days[0], orMore: false } : { most: false, days: days[n >> 1], orMore: true },
    middleRange: medianRange(days),
    worst: n ? days[n - 1] : 0,
    carriers: groups(js, (x) => (x.carrier ? { key: carrierKey(x.carrier), name: x.carrier } : null)),
    routes: groups(js, (x) => (x.origin && x.destination ? { key: `${placeKey(x.origin)}|${placeKey(x.destination)}`, name: `${x.origin} to ${x.destination}` } : null)),
  };
}

/**
 * The shipments past their promised day at the end of a day and not yet arrived, looking back with the whole list in hand. It is
 * what happened, and not what anybody knew that day.
 */
export const overdueOn = (js: readonly Listed[], day: number) => js.filter((x) => x.promised < day && x.delivered > day).sort((a, b) => a.promised - b.promised);
/** That count for every day of the list. */
export function overdueByDay(js: readonly Listed[]): { from: number; counts: number[] } | null {
  if (!js.length) return null;
  const from = js.reduce((a, x) => Math.min(a, x.promised), Infinity);
  const to = js.reduce((a, x) => Math.max(a, x.delivered), -Infinity);
  if (to < from) return null;
  const step = new Int32Array(to - from + 2);
  for (const x of js)
    if (x.after > 1) {
      step[x.promised + 1 - from]++;
      step[x.delivered - from]--;
    }
  const counts: number[] = [];
  let n = 0;
  for (let i = 0; i <= to - from; i++) counts.push((n += step[i]));
  return { from, counts };
}

// ---------------------------------------------------------------------------------------------------------------
// in words

const n0 = (x: number) => x.toLocaleString('en-IN');
const many = (x: number, one: string) => `${n0(x)} ${one}${x === 1 ? '' : 's'}`;
export const dayText = (d: number, withYear = true) => new Date(d * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
const monthText = (d: number, withYear: boolean) => new Date(d * DAY).toLocaleDateString('en-GB', { month: 'long', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' });
export function readText(r: ListRead): string {
  if (!r.shipments) return 'No shipment could be read.';
  const ds = [...r.judged, ...r.open].map((x) => x.promised);
  const [a, b] = ds.length ? [ds.reduce((x, y) => Math.min(x, y)), ds.reduce((x, y) => Math.max(x, y))] : [];
  const when = a == null || b == null ? '' : monthText(a, true) === monthText(b, true) ? `, ${monthText(a, true)}` : `, ${monthText(a, monthText(a, true).slice(-4) !== monthText(b, true).slice(-4))} to ${monthText(b, true)}`;
  return `${many(r.shipments, 'shipment')}${r.carriers ? ` from ${many(r.carriers, 'carrier')}` : ''}${when}. ${n0(r.judged.length)} ${r.judged.length === 1 ? 'has' : 'have'} both dates and can be judged.`;
}
/**
 * `left`: what was left out and came late all the same. "None was late" is never said without it; and where a word in the file left a
 * late one out, that is said beside the count as well, so no list of words has to be complete.
 */
export function listHeadline(s: ListScore, left: ListRead['left'] = []): string {
  const gone = left.filter((x) => x.late && (!s.late || BY_WORDS.includes(x.why)));
  const also = gone.length ? ` ${n0(gone.length)} that did ${gone.length === 1 ? 'was' : 'were'} left out: ${(Object.keys(LEFT_OUT) as LeftOut[]).flatMap((why) => { const k = gone.filter((x) => x.why === why).length; return k ? [`${n0(k)} ${GONE[why]}`] : []; }).join(', ')}.` : '';
  if (!s.judged) return `No shipment in this list could be judged.${also.replace(' that did ', ' that came after the promised day ')}`;
  if (s.judged === 1) return `The one shipment that could be judged arrived ${s.late ? `${many(s.worst, 'day')} after` : 'by'} the promised day.${also.replace(' that did ', ' that came after it ')}`;
  if (!s.late) return `None of the ${many(s.judged, 'shipment')} ${gone.length ? 'judged ' : ''}arrived after the promised day.${also}`;
  return `${n0(s.late)} of ${many(s.judged, 'shipment')} arrived after the promised day${s.late > 2 ? `, ${s.halfBy!.most ? 'most' : 'half of them'} by ${many(s.halfBy!.days, 'day')}${s.halfBy!.orMore ? ' or more' : ''}` : ''}.${also.replace(' that did ', ' more that did ')}`;
}
/** Left out for what its row says. */
const BY_WORDS: LeftOut[] = ['returned', 'cancelled', 'onTheWay'];
const GONE: Record<LeftOut, string> = { noPromise: 'with no promised date', repeated: 'under a reference used more than once', cancelled: 'marked cancelled', returned: 'marked returned or refused', onTheWay: 'still on the way by its status', beforePickup: 'delivered before pickup', future: 'dated in the future', far: 'with a date likely wrong', unreadable: 'with a date that can’t be read' };
