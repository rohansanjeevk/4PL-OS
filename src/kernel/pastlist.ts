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
  { key: 'ref', label: 'Shipment reference', required: true, aliases: ['shipment', 'shipment no', 'shipment number', 'shipment id', 'shipment reference', 'reference', 'reference no', 'ref', 'ref no', 'consignment', 'consignment no', 'consignment number', 'lr', 'lr no', 'lr number', 'docket', 'docket no', 'awb', 'awb no', 'bl', 'bl no', 'container', 'container no', 'job no', 'order no', 'order number', 'delivery no', 'tracking no', 'tracking number'] },
  { key: 'promised', label: 'Promised delivery date', required: true, aliases: ['promised', 'promised date', 'promised delivery', 'promised delivery date', 'committed date', 'committed delivery', 'committed delivery date', 'commit date', 'due date', 'due', 'delivery due', 'delivery due date', 'required date', 'required delivery date', 'required by', 'rdd', 'requested delivery date', 'planned delivery', 'planned delivery date', 'scheduled delivery', 'scheduled delivery date', 'target date', 'target delivery date', 'expected delivery', 'expected delivery date', 'expected date', 'estimated delivery', 'estimated delivery date', 'edd', 'eta', 'revised eta', 'latest eta', 'planned arrival'], hint: 'the day first agreed' },
  { key: 'delivered', label: 'Actual delivery date', required: true, aliases: ['delivered', 'delivered on', 'delivered date', 'delivered at', 'actual delivery', 'actual delivery date', 'actual delivered date', 'date delivered', 'date of delivery', 'pod date', 'actual arrival', 'actual arrival date', 'ata', 'actual date', 'received date', 'received on'] },
  { key: 'pickup', label: 'Picked up or sent', aliases: ['pickup', 'pickup date', 'pick up date', 'picked up', 'dispatch date', 'dispatched', 'dispatched on', 'despatch date', 'ship date', 'shipped date', 'shipped on', 'departure date', 'departed', 'atd', 'lr date', 'booking date', 'invoice date'] },
  { key: 'carrier', label: 'Carrier', aliases: ['carrier', 'carrier name', 'transporter', 'transporter name', 'vendor', 'courier', 'shipping line', 'airline', 'line', 'haulier', 'forwarder', 'service provider', 'lsp'] },
  { key: 'origin', label: 'From', aliases: ['from', 'origin', 'origin city', 'pol', 'pickup city', 'source', 'from city', 'ship from', 'dispatch from'] },
  { key: 'destination', label: 'To', aliases: ['to', 'destination', 'destination city', 'pod', 'dest', 'delivery city', 'to city', 'ship to', 'ship to city'] },
  { key: 'status', label: 'Status', aliases: ['status', 'shipment status', 'current status', 'delivery status', 'state'] },
];
const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The heading row and the rows under it; report titles above the headings are passed over. */
export function listTable(rows: string[][]) {
  const found = rows.slice(0, 15).map((r) => Object.values(listColumns(r.map((x) => String(x ?? '').trim()))).filter(Boolean).length);
  const best = Math.max(0, ...found);
  return toRecords(rows, best >= 2 ? found.indexOf(best) : undefined);
}
/** A promise by its own name comes before an estimate, and "Delivery date" is whichever of the two the file does not name better. */
export function listColumns(headers: string[]): SheetMapping {
  const map = guessMapping(headers, LIST_FIELDS);
  const used = () => new Set(Object.values(map).filter(Boolean));
  for (const f of LIST_FIELDS.slice(1, 3)) {
    const names = f.aliases.map(key);
    const best = headers.filter((h) => h && names.includes(key(h)) && (!used().has(h) || map[f.key] === h)).sort((a, b) => names.indexOf(key(a)) - names.indexOf(key(b)))[0];
    if (best) map[f.key] = best;
  }
  const plain = headers.find((h) => /^(date of )?(delivery|arrival)( date)?$/.test(key(h)) && !used().has(h));
  if (plain && !map.delivered) map.delivered = plain;
  else if (plain && !map.promised) map.promised = plain;
  return map;
}
/** Every sheet of a file is offered; the one whose headings say most is read. */
export function listSheet(sheets: readonly { name: string; rows: string[][] }[]): { name: string; rows: string[][] } | undefined {
  const known = (rows: string[][]) => Object.values(listColumns(listTable(rows).headers)).filter(Boolean).length;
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
export interface ListAnswers {
  order?: Order;
  /** is the promised column the day first promised? */
  promise?: 'first' | 'latest' | 'unsure';
  /** rows with one reference, weeks apart */
  rows?: 'separate' | 'one' | 'unsure';
}
export type LeftOut = 'noPromise' | 'repeated' | 'cancelled' | 'returned' | 'onTheWay' | 'beforePickup' | 'future' | 'far' | 'unreadable';
export const LEFT_OUT: Record<LeftOut, string> = {
  noPromise: 'No promised date',
  repeated: `One reference on rows more than ${REUSED_DAYS} days apart`,
  cancelled: 'Cancelled, by its status',
  returned: 'Returned or refused, by its status',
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
  left: { ref: string; rows: number[]; why: LeftOut }[];
  /** the promised day has passed by the end of the file and there is no delivery date: late, or a gap in the list */
  open: { ref: string; rows: number[]; carrier: string; promised: number }[];
  /** no delivery date, and the promised day is not before the end of the file */
  notDue: number;
  questions: Question[];
  errors: RowError[];
  /** something in the file that no answer puts right: no late figure can be shown */
  trouble?: string;
  /** the last day anything was delivered: where the file ends */
  end: number | null;
}
const NONE = /^(?:-+|–|—|n\.?a\.?|n\/a|nil|null|none|pending|tbd|tba|awaited|not delivered|in transit|0|0000-00-00)$/i;
const CANCELLED = /\b(?:cancel\w*|void\w*)\b/i;
const RETURNED = /\b(?:rto|rts|return\w*|reject\w*|refused)\b/i;
const ON_THE_WAY = /\b(?:in[ -]?transit|on the way|out for delivery|not (?:yet )?delivered|undelivered|pending|booked|planned|awaiting|yet to|dispatched|en route|departed|picked up)\b/i;
const ESTIMATE = /\b(?:eta|edd|estimated?|expected|revised|latest|updated|current)\b/i;

/** "Delivered, POD pending" has arrived; "Not delivered" has not. */
const stillOut = (s: string) => ON_THE_WAY.test(s) && !/\bpod\b|\bdelivered\b/i.test(s.replace(/not (?:yet )?delivered|undelivered/gi, ''));

interface Row {
  row: number;
  ref: string;
  carrier: string;
  origin: string;
  destination: string;
  status: string;
  promised?: number;
  delivered?: number;
  pickup?: number;
  bad?: true;
}

/** `today`: the day the check is run, as a day number: nothing has been delivered after it. */
export function readList(rows: string[][], m: SheetMapping, answers: ListAnswers, today: number): ListRead {
  const out: ListRead = { rows: 0, shipments: 0, folded: 0, carriers: 0, judged: [], left: [], open: [], notDue: 0, questions: [], errors: [], end: null };
  const { headers, records } = listTable(rows);
  const stop = (msg: string) => (out.errors.push({ row: 1, msg }), out);
  const twice = headers.find((h, i) => h && headers.indexOf(h) !== i && Object.values(m).includes(h));
  if (twice) return stop(`Repeated column heading "${twice}"; rename the columns so each has a distinct name.`);
  const miss = missingFields(m, LIST_FIELDS);
  if (miss.length) return stop(`Missing columns: ${miss.join(', ')}`);
  const g = (r: Record<string, string>, k: string) => (m[k] ? (r[m[k]] ?? '').trim() : '');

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
    if (!ref && /^(?:sub ?-?total|grand total|total)\b/i.test(Object.values(r).find((v) => v.trim()) ?? '')) continue;
    out.rows++;
    if (!ref) {
      out.errors.push({ row, msg: 'no shipment reference' });
      continue;
    }
    const x: Row = { row, ref, carrier: g(r, 'carrier'), origin: g(r, 'origin'), destination: g(r, 'destination'), status: g(r, 'status') };
    (['promised', 'delivered', 'pickup'] as const).forEach((k, i) => {
      if (!dates[i] || NONE.test(dates[i])) return;
      const d = dayOf(dates[i], order);
      if (d != null) x[k] = d;
      else if (k !== 'pickup') {
        x.bad = true;
        out.errors.push({ row, msg: `unreadable ${k === 'promised' ? 'promised' : 'delivery'} date "${dates[i]}"` });
      }
    });
    all.push(x);
  }

  // ---- one shipment from its rows: counted once however many lines, containers or legs it has
  const by = new Map<string, Row[]>();
  const separate = answers.rows === 'separate';
  for (const x of all) {
    // rows that agree on everything are one shipment even then
    const k = separate ? `${refKey(x.ref)}|${x.promised}|${x.delivered ?? ''}` : refKey(x.ref);
    (by.get(k) ?? by.set(k, []).get(k)!).push(x);
  }
  const reused: string[] = [];
  const merged: { x: Row; rows: number[]; clash?: true }[] = [];
  for (const every of by.values()) {
    // a part that was cancelled is no part of the shipment, unless all of it was
    const live = every.filter((r) => !CANCELLED.test(r.status));
    const rs = live.length ? live : every;
    const rows = every.map((r) => r.row);
    const given = (k: 'promised' | 'delivered' | 'pickup') => rs.map((r) => r[k]).filter((d): d is number => d != null);
    const when = given('promised').length ? given('promised') : given('delivered');
    const spread = when.length > 1 ? Math.max(...when) - Math.min(...when) : 0;
    if (spread > REUSED_DAYS) {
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
        status: rs.find((r) => RETURNED.test(r.status))?.status ?? rs.find((r) => stillOut(r.status))?.status ?? last.status,
        ...(rs.some((r) => r.bad) ? { bad: true as const } : {}),
        promised: given('promised').length ? Math.max(...given('promised')) : undefined,
        delivered: given('delivered').length === rs.length ? Math.max(...given('delivered')) : undefined,
        pickup: given('pickup').length ? Math.min(...given('pickup')) : undefined,
      },
    });
  }
  out.shipments = merged.length;
  out.carriers = new Set(merged.map(({ x }) => x.carrier && carrierKey(x.carrier)).filter(Boolean)).size;
  if (reused.length || separate)
    out.questions.push({
      id: 'rows',
      holds: false,
      why: reused.length ? `${reused.length.toLocaleString('en-IN')} reference${reused.length === 1 ? ' is' : 's are'} on rows more than ${REUSED_DAYS} days apart, such as ${reused[0]}.${answers.rows === 'one' ? '' : ` ${reused.length === 1 ? 'It is' : 'They are'} left out until you say.`}` : `Some references are on rows more than ${REUSED_DAYS} days apart.`,
      ask: 'What are the rows with one reference?',
      answers: [['separate', 'Separate shipments'], ['one', 'Legs or parts of one shipment'], ['unsure', 'Not sure']],
    });

  // ---- what each can be used for
  const ends = merged.filter(({ x, clash: c }) => !c && x.delivered != null && x.delivered <= today && !(x.promised != null && Math.abs(x.delivered - x.promised) > FAR_DAYS)).map(({ x }) => x.delivered!);
  out.end = ends.reduce<number | null>((a, d) => (a == null || d > a ? d : a), null);
  for (const { x, rows: at, clash: c } of merged) {
    const leave = (why: LeftOut) => void out.left.push({ ref: x.ref, rows: at, why });
    if (CANCELLED.test(x.status)) leave('cancelled');
    else if (RETURNED.test(x.status)) leave('returned');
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

  // ---- is it a promise at all
  const exact = out.judged.filter((x) => x.after === 0).length;
  const named = ESTIMATE.test(m.promised.replace(/[_-]+/g, ' '));
  const same = out.judged.length >= SAME_MIN && exact * 2 > out.judged.length;
  if (named || same) {
    const a = answers.promise;
    out.questions.unshift({
      id: 'promise',
      holds: a !== 'first',
      why: same ? `${exact.toLocaleString('en-IN')} of ${out.judged.length.toLocaleString('en-IN')} shipments were delivered on exactly the day in “${m.promised}”. That happens when the date is updated along the way.` : `“${m.promised}” sounds like an estimate, which may have been updated along the way.`,
      ask: `Is “${m.promised}” the day first promised?`,
      answers: [['first', 'Yes, as first promised'], ['latest', 'No, the latest estimate'], ['unsure', 'Not sure']],
      ...(a === 'latest' || a === 'unsure' ? { stuck: 'Against a date that moves, a late shipment looks on time. So no late figure is shown. Choose the column with the day first promised, if the file has one.' } : {}),
    });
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
    middle: n ? days[(n - 1) >> 1] : null,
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
export function listHeadline(s: ListScore): string {
  if (!s.judged) return 'No shipment in this list could be judged.';
  if (s.judged === 1) return `The one shipment that could be judged arrived ${s.late ? `${many(s.worst, 'day')} after` : 'by'} the promised day.`;
  if (!s.late) return `None of the ${many(s.judged, 'shipment')} arrived after the promised day.`;
  return `${n0(s.late)} of ${many(s.judged, 'shipment')} arrived after the promised day${s.late > 2 ? `, half of them by ${many(s.middle!, 'day')} or more` : ''}.`;
}
