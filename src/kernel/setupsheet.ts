// A sheet whose headings nobody has seen before (#1384). The words at the top of a column differ from company to
// company; what stands under them does not: two columns of towns, a column of dates, a number that never repeats.
// This reads the cells, proposes what the sheet is and which column is which, and the crew puts that to a person as one
// question. Nothing proposed here is used before the person says yes.
import { fold, type Gazetteer } from './places';
import { column, readDate, plainNumber, type Table } from './sheetclean';
import type { SheetMapping } from './sheets';
import type { TableKind } from './setuptables';

export interface Block {
  rows: string[][];
  /** the sheet's own row number of each row */
  from: number[];
  /** lines of one cell that stand below the table, or between its rows */
  notes: { row: number; text: string }[];
}
const filled = (r: string[]) => r.filter((c) => c.trim());
/** A bare figure is never taken for a day here: 47800 is a price far more often than it is a spreadsheet's number for a day. */
const isDate = (v: string) => !/^\d+(?:\.\d+)?$/.test(v.trim()) && !!(readDate(v, 'dmy').iso ?? readDate(v, 'mdy').iso);
const isNumber = (v: string) => Number.isFinite(plainNumber(v.replace(/^(?:rs\.?|inr|usd|eur)\s*/i, '').replace(/\s*(?:kgs?|kilos?|mt|t|tonnes?)\.?$/i, '')));
const LAKH = /^(?:rs\.?\s*|₹\s*|inr\s*)?(\d+(?:\.\d+)?)\s*(lakhs?|lacs?|crores?|cr)\.?$/i;
/** Ways of writing an amount that say exactly one thing: "Rs. 14,200/-" and "1.12 lakh". */
export function plainCell(v: string): string {
  const m = LAKH.exec(v.trim());
  if (m) return String(Math.round(Number(m[1]) * (/^c/i.test(m[2]) ? 1e7 : 1e5)));
  return /^(?:rs\.?|₹|inr)?\s*[\d,.]+\s*\/-$/i.test(v.trim()) ? v.trim().replace(/\s*\/-$/, '').replace(/^rs\.\s*/i, 'Rs ') : v;
}
/** Commas that group no way anybody groups: "1,3500". A digit is missing or misplaced, so the figure is asked. */
export const badGrouping = (v: string) => { const m = /\d[\d,]*,\d[\d,]*/.exec(v)?.[0]; return !!m && !/^\d{1,3}(?:,\d{3})+$|^\d{1,2}(?:,\d{2})*,\d{3}$|^\d+,\d{1,2}$/.test(m); };

/** A row that could be the top of a table: several short cells, all different, with neither dates nor figures in them. */
const headLike = (r: string[] | undefined) => {
  const c = filled(r ?? []);
  return c.length >= 2 && new Set(c.map(fold)).size === c.length && c.every((x) => x.length <= 45 && !isDate(x) && !isNumber(x));
};
/** One sheet can hold several tables under each other. They are cut at an empty row where a new row of headings follows. */
export function blocksOf(rows: string[][]): Block[] {
  const out: Block[] = [];
  let cur: Block = { rows: [], from: [], notes: [] };
  let gap = false;
  let body = 0;
  rows.forEach((r, i) => {
    const n = filled(r).length;
    if (!n) return void (gap = true, cur.rows.push([]), cur.from.push(i + 1));
    const next = rows.slice(i + 1).find((x) => filled(x).length);
    // a title line belongs to the table under it
    const starts = gap && body > 1 && sameShape(cur.rows) && (n === 1 ? headLike(next) && !isBody(next, rows, i) : headLike(r) && differs(r, next));
    if (starts) {
      out.push(cur);
      cur = { rows: [], from: [], notes: [] };
      body = 0;
    }
    gap = false;
    if (n === 1 && body > 1 && sameShape(cur.rows)) return void (cur.notes.push({ row: i + 1, text: filled(r)[0] }), cur.rows.push([]), cur.from.push(i + 1));
    if (n > 1) body++;
    cur.rows.push(r.map(plainCell));
    cur.from.push(i + 1);
  });
  out.push(cur);
  return out;
}
/** Two rows filled in the same places: a table. Lines of notes above one are each filled their own way. */
const sameShape = (rows: string[][]) => { const seen = rows.map((r) => r.map((c, j) => (c.trim() ? j : '')).filter((x) => x !== '').join()).filter((x) => x.includes(',')); return new Set(seen).size < seen.length; };
const isBody = (r: string[] | undefined, rows: string[][], i: number) => { const at = r ? rows.indexOf(r, i) : -1; const next = at < 0 ? undefined : rows.slice(at + 1).find((x) => filled(x).length); return !differs(r ?? [], next); };
/** The row below holds a figure, a date or a code where this one holds a word. */
const differs = (r: string[], next?: string[]) => !!next && filled(next).length > 1 && r.some((c, j) => c.trim() && !/\d/.test(c) && /\d/.test(next[j] ?? ''));

// ---------------- what stands in a column ----------------
const KINDS = String.raw`(?:hc|hq|gp|dv|dc|std|rf|ot|fr|mxl|sxl|reefer|dry|open(?: body| top)?|closed(?: body)?|container(?: body)?|trailer|truck|lorry|box|flat ?bed|curtain ?sider|tautliner|high cube|standard)`;
/** A truck or container, wherever it stands in a heading or a line: "32 ft MXL", "20' container", "14 tonne truck", "mega trailer". */
export const SIZE = new RegExp(String.raw`(?:\b(?:trailer|truck|container)\s\d{1,2}(?:\.\d{1,2})?\s?(?:m|ft|metres?)\b|\b\d{1,2}(?:\.\d{1,2})?\s?(?:m|metre)\s(?:trailer|truck)\b|\b\d{2}(?:\.\d)?\s?(?:ft|feet|foot|'|’)(?:\s?-?\s?${KINDS}\b)*|\b\d{1,2}(?:\.\d)?\s?-?(?:mt|t|ton(?:ne)?s?)\b(?:\s${KINDS}\b)*|\b\d{1,2}[- ]?wheel(?:er|s)?\b|\b(?:(?:mega|box|reefer|frigo|curtain|open|closed|flat ?bed|semi|full|standard)[- ]?)+(?:trailer|truck|container)s?\b|\b(?:flat ?bed|curtain ?sider|tautliner)(?:\s\d{2}\s?(?:ft|feet|'))?)`, 'i');
export const sizeWords = (s: string) => SIZE.exec(s)?.[0].trim() ?? '';
let names: { gaz: Gazetteer; set: Set<string> } | null = null;
const placeNames = (gaz: Gazetteer) => {
  if (names?.gaz !== gaz) names = { gaz, set: new Set(gaz.places.flatMap((p) => [fold(p.name), ...(p.alt ? [fold(p.alt)] : [])])) };
  return names.set;
};
const codes = new WeakMap<Gazetteer, Set<string>>();
/** Airport and port codes: "BLR-AMS" is a lane. */
const codesOf = (gaz: Gazetteer) => { if (!codes.has(gaz)) codes.set(gaz, new Set(gaz.places.filter((p) => p.kind !== 'city' && p.code).map((p) => p.code.slice(-3)))); return codes.get(gaz)!; };
const EXTRA = new Set(['nhava sheva', 'jnpt', 'port klang', 'mundra', 'new york', 'bengaluru', 'bangalore']);
export type Holds = 'date' | 'place' | 'pair' | 'number' | 'code' | 'text';
export const PAIR = /^(.{3,40}?)\s*(?:\s[-–—]\s|\s[Tt][Oo]\s|→|>|(?<=[A-Za-z])[-–—/](?=[A-Z]))\s*(.{3,40})$/;
export function holds(cells: string[], gaz: Gazetteer): Holds {
  const v = cells.filter((c) => c.trim());
  if (!v.length) return 'text';
  const set = placeNames(gaz);
  const known = (x: string) => { const f = fold(x.replace(/,.*$/, '')); return f.length > 2 && (set.has(f) || EXTRA.has(f) || (/^[A-Z]{3}$/.test(x.trim()) && codesOf(gaz).has(x.trim()))); };
  const share = (t: (x: string) => boolean) => v.filter(t).length / v.length;
  if (share(isDate) >= 0.6) return 'date';
  if (share((x) => isNumber(x)) >= 0.7) return 'number';
  if (share((x) => { const m = PAIR.exec(x); return !!m && known(m[1]) && known(m[2]); }) >= 0.6) return 'pair';
  if (share(known) >= 0.6) return 'place';
  if (new Set(v).size === v.length && v.every((x) => /\d/.test(x) && /^[A-Za-z0-9][A-Za-z0-9 /_.-]{2,30}$/.test(x))) return 'code';
  return 'text';
}
/** "Karnal - Kandla" in one column as two columns, From and To, when no other column names a place. */
export function splitPairs(rows: string[][], at: number, gaz: Gazetteer): string[][] | null {
  const head = rows[at] ?? [];
  const cells = (j: number) => rows.slice(at + 1).map((r) => r[j] ?? '').filter((c) => c.trim());
  const what = head.map((h, j) => (h.trim() ? holds(cells(j), gaz) : 'text'));
  const j = what.indexOf('pair');
  if (j < 0 || what.filter((w) => w === 'place').length > 1) return null;
  return rows.map((r, i) => {
    if (i < at || !filled(r).length) return r;
    const m = i === at ? [null, 'Origin', 'Destination'] : (PAIR.exec(r[j] ?? '') ?? [null, r[j] ?? '', '']);
    return [...r.slice(0, j), m[1]!.trim(), m[2]!.trim(), ...r.slice(j + 1)];
  });
}

export interface Proposal {
  kind: TableKind;
  map: SheetMapping;
}
const MONEY_HEAD = /\b(?:rate|rates|freight|price|prices|tariff|cost|all[- ]?in|charges?|amount|quoted?|quote|rs|inr|usd|eur|₹)\b/i;
const HEAVY = /\b(?:kgs?|kilos?|mt|tonnes?|tons?|weight|wt|gross|mass)\b|\bg\.?\s?w\b/i;
const NOT_THE_MOVE = /\b(?:valid|e-?way|expiry|expires?|invoice|bill|booked|created|entered|issued|updated|po date|order date)\b/i;
const REMARK = /\b(?:remarks?|rem|rmk|notes?|comments?|memo|info|tag|free text|conditions?|result|made up)\b/i;
/** What a sheet looks like by its cells, or null. `words` gives the columns whose headings do say what they are. */
export function propose(t: Table, words: (k: TableKind) => SheetMapping, gaz: Gazetteer, only?: TableKind): Proposal | null {
  const heads = t.headers.filter(Boolean);
  const cells = (h: string) => column(t, h).map((x) => x.v);
  const rows = t.rows.filter((r, i) => i >= t.headerRow && r.length).length;
  if (rows < 1 || heads.length < 2) return null;
  const all = heads.filter((h) => !REMARK.test(h) && !/^(?:sr?\.?|sl\.?|s\/n|s\.? ?no\.?|no\.?|#|srl)$/i.test(h.trim())).map((h) => ({ h, is: holds(cells(h), gaz), v: cells(h) }));
  const of = (is: Holds) => all.filter((x) => x.is === is).map((x) => x.h);
  const [dates, places, numbers, codes] = [of('date').filter((h) => !NOT_THE_MOVE.test(h)), of('place'), of('number'), of('code').filter((h) => !cells(h).every((v) => sizeWords(v)))];
  const texts = all.filter((x) => x.is === 'text' && x.v.length >= rows * 0.8);
  // a company does several of the jobs, so its name comes back; a name that never does is a site or a customer, and a truck
  // or container size that comes back is no company
  const company = (known: SheetMapping) => known.carrier || [...texts].filter((x) => x.v.some((v) => v.trim().includes(' ')) && !x.v.every((v) => sizeWords(v))).sort((a, b) => new Set(a.v).size - new Set(b.v).size || heads.indexOf(a.h) - heads.indexOf(b.h)).find((x) => new Set(x.v).size < x.v.length)?.h;
  const ends = (known: SheetMapping) => ({ origin: known.origin && places.includes(known.origin) ? known.origin : places[0], destination: known.destination && places.includes(known.destination) && known.destination !== places[0] ? known.destination : places[1] });
  const try1 = (kind: TableKind): SheetMapping | null => {
    const known = words(kind);
    const carrier = company(known);
    if (kind === 'rates') {
      const priced = numbers.filter((h) => MONEY_HEAD.test(h) && !/\b(?:min|minimum|old|previous|change|%)\b/i.test(h));
      // one column of figures in the hundreds or more, beside two towns and a company: its heading may be a word nobody listed
      const figures = numbers.filter((h) => cells(h).every((v) => plainNumber(v.replace(/^\D+/, '')) >= 100) && !HEAVY.test(h) && !/\b(?:kms?|distance|pin|zip|qty|quantity|boxes|bags|pallets|cartons|pcs|pieces|crates|code)\b/i.test(h));
      const rate = known.rate && numbers.includes(known.rate) ? known.rate : priced.length === 1 ? priced[0] : !priced.length && figures.length === 1 ? figures[0] : undefined;
      if (places.length < 2 || !rate || !carrier) return null;
      return { ...known, ...ends(known), rate, carrier, ...(dates.length === 2 ? { validFrom: dates[0], validTo: dates[1] } : {}) };
    }
    if (kind === 'shipments') {
      if (!dates.length || (places.length < 2 && !(places.length === 1 && dates.length === 2 && (known.ref || codes[0])))) return null;
      if (places.length < 2) return { ...known, destination: places[0], ...(carrier ? { carrier } : {}), ref: known.ref || codes[0], depart: dates[0], arrive: dates[1] };
      const [a, b] = dates.length === 2 ? dates : [known.depart, known.arrive];
      return { ...known, ...ends(known), ...(carrier ? { carrier } : {}), ...(known.ref || codes[0] ? { ref: known.ref || codes[0] } : {}), ...(a ? { depart: a } : {}), ...(b ? { arrive: b } : {}) };
    }
    if (kind === 'orders') {
      const heavy = numbers.filter((h) => HEAVY.test(h) && !/\bper\b|\/|\btare\b|\bchargeable\b|\beach\b|\bunit\b/i.test(h));
      const gross = heavy.filter((h) => /\bgross\b|\bgr\b|\bg\.?w\b/i.test(h));
      const w = known.weight && heavy.includes(known.weight) ? known.weight : gross.length === 1 ? gross[0] : heavy.length === 1 ? heavy[0] : undefined;
      const po = known.po || codes[0];
      return po && (w || numbers.length) ? { ...known, po, ...(w ? { weight: w } : {}), ...(dates.length === 1 && !known.ready && !known.required ? { required: dates[0] } : {}) } : null;
    }
    if (kind === 'sites') {
      const name = known.name || texts.find((x) => new Set(x.v).size === x.v.length && x.v.some((v) => v.trim().includes(' ')))?.h;
      return name && places.length ? { ...known, name, city: known.city || places[0] } : null;
    }
    return null;
  };
  // a column of money beside two columns of towns is a price list, whatever else stands in it
  const priceList = places.length > 1 && numbers.some((h) => MONEY_HEAD.test(h)) && !codes.length;
  const order: TableKind[] = only ? [only] : [...(priceList ? (['rates'] as const) : []), ...(codes.length || words('shipments').ref ? (['shipments', 'orders'] as const) : []), 'rates', 'shipments', 'orders', 'sites'];
  for (const kind of order) {
    if (kind === 'shipments' && !only && numbers.some((h) => MONEY_HEAD.test(h))) continue;
    if (kind === 'sites' && !only && (dates.length || codes.length > 1 || numbers.filter((h) => cells(h).every((v) => plainNumber(v.replace(/^\D+/, '')) >= 100)).length > 1)) continue;
    const map = try1(kind);
    if (map) return { kind, map: Object.fromEntries(Object.entries(map).filter(([, v]) => v)) as SheetMapping };
  }
  return null;
}

// ---------------- an agreement set out as a table ----------------
const TERM_WORDS = /\b(?:credit|payment|pay|paid|invoice|pod|proof of delivery|on[- ]time|late|penalt\w*|deduct\w*|notice|starts?|ends?|runs?|commences?|validity|term|exit|claims?)\b/i;
/** A sheet of terms ("Credit period | 30 days | 35 days"), as lines of text; '' when it is not one. An old column is left out. */
export function termsSheet(rows: string[][]): string {
  const body = rows.filter((r) => filled(r).length >= 2);
  if (body.length < 4) return '';
  const label = body.filter((r) => TERM_WORDS.test(r[0] ?? '') && filled(r.slice(1)).some((c) => /\d/.test(c)));
  if (label.length < Math.max(3, body.length * 0.5)) return '';
  const head = body[0];
  const wide = Math.max(...body.map((r) => r.length));
  const cols = Array.from({ length: wide - 1 }, (_, j) => j + 1).filter((j) => body.slice(1).some((r) => /\d/.test(r[j] ?? '')));
  const now = cols.filter((j) => !/\b(?:old|previous|former|current|till now|was|before)\b/i.test(head[j] ?? ''));
  if (now.length !== 1) return '';
  // each row keeps its line, so a passage still points at the row it stands on
  return rows.map((r) => (filled(r).length >= 2 && r !== head ? `${r[0].trim()}: ${(r[now[0]] ?? '').trim()}` : filled(r).join(' '))).join('\n');
}
