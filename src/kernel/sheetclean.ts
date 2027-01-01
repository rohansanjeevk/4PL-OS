// Reading an unfamiliar spreadsheet (#1204): what stands between a file as someone sent it and the checked readers in
// sheets.ts and shipsheet.ts. It finds the header under title rows, names every column once, suggests which column is
// which (the names `guessMapping` knows, then names that are close, then nothing), and works out how the file writes
// its dates, weights and currency. What the file itself settles is used; what it leaves open comes back as a question
// for a person (03/04 is asked, never guessed). `cleanRows` then rewrites those cells in one plain form (ISO dates,
// kilograms, plain numbers), so the readers behind it need to know nothing about the file's habits.
//
// Pure: no React, no store, and SheetJS is passed in.
import type * as XLSXNS from 'xlsx';
import { ambiguousSheetHeader, guessMapping, normHeader, sheetRows, type Field, type SheetMapping } from './sheets';

// ---------------- the table inside a sheet ----------------
/**
 * A worksheet as rows of text for this reader: a value merged over several cells is given to each of them (a client's
 * name merged down its shipments), and a cell that Excel holds as a date is written yyyy-mm-dd, so it can never be
 * mistaken for a date somebody typed as text.
 */
export function sheetTable(X: typeof XLSXNS, ws: XLSXNS.WorkSheet): string[][] {
  const rows = sheetRows(X, ws, { iso: true });
  for (const m of ws?.['!merges'] ?? []) {
    const v = rows[m.s.r]?.[m.s.c];
    if (!v) continue;
    for (let r = m.s.r; r <= Math.min(m.e.r, rows.length - 1); r++) for (let c = m.s.c; c <= m.e.c && c < rows[r].length; c++) if (!rows[r][c]) rows[r][c] = v;
  }
  return rows;
}

const STOP = new Set(['no', 'nos', 'number', 'num', 'nr', 'ref', 'reference', 'name', 'code', 'the', 'of', 'in', 'local', 'lt', 'time', 'date', 'value', 'details', 'id']);
const words = (s: string) => s.toLowerCase().replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^a-z0-9%]+/).filter(Boolean);
const core = (s: string) => {
  const w = words(s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '));
  const c = w.filter((x) => x.length > 1 && !STOP.has(x)); // "Customer A/c" is a customer
  return c.length ? c : w;
};
/** "ETD (planned)" and "Job #" are names the OS knows with a note beside them; a note that says "actual" changes the meaning. */
const plain = (h: string) => (/\((?:[^)]*\b)?(actual|revised|old)\b/i.test(h) ? h : h.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/#/g, ' no '));
/** How close a header is to a field's names: 1 the same words, less when the header says more, 0 when unrelated. */
function closeness(header: string, f: Field): number {
  const h = core(header);
  let best = 0;
  for (const a of [f.label, ...f.aliases]) {
    const w = core(a);
    if (!w.length || w.join('').length < 3) continue;
    if (w.every((x) => h.includes(x))) best = Math.max(best, w.length / h.length);
  }
  return best;
}

export interface Table {
  /** the header's row number in the spreadsheet (1 is the first row) */
  headerRow: number;
  headers: string[];
  /** the sheet with one clean header row and nothing above it; row numbers are the spreadsheet's own */
  rows: string[][];
  /** rows that are not records: totals and repeated headers */
  skipped: { row: number; why: string }[];
  records: number;
}
/** The best header row for these fields, how many of its cells name one, and the rows under it. */
export function findTable(raw: string[][], fields: Field[]): Table & { score: number } {
  const known = new Set(fields.flatMap((f) => [f.label, ...f.aliases]).map(normHeader));
  const filled = (r: string[] | undefined) => (r ?? []).filter((c) => c.trim()).length;
  let at = -1;
  let score = 0;
  raw.slice(0, 10).forEach((r, i) => {
    const cells = [...new Set((r ?? []).filter((c) => c.trim()))];
    const s = cells.reduce((n, c) => n + (known.has(normHeader(plain(c))) ? 1 : fields.some((f) => closeness(c, f) >= 0.5) ? 0.5 : 0), 0);
    if (s > score) [score, at] = [s, i];
  });
  // nothing recognised: the first row with several different cells
  if (at < 0) at = Math.max(0, raw.slice(0, 10).findIndex((r) => new Set((r ?? []).filter((c) => c.trim())).size >= 2));
  const own = (raw[at] ?? []).map((h) => h.replace(/\s+/g, ' ').trim());
  const above = at > 0 ? raw[at - 1] : [];
  const count = new Map<string, number>();
  for (const h of own) if (h) count.set(h, (count.get(h) ?? 0) + 1);
  const seen = new Map<string, number>();
  const headers = own.map((h, j) => {
    if (!h) return '';
    // two columns called "Date" under "Departure" and "Arrival": the group's name tells them apart
    let name = (count.get(h) ?? 0) > 1 && above[j]?.trim() && above[j].trim() !== h ? `${above[j].trim()} ${h}` : h;
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    if (n > 1) name = `${name} (${n})`;
    return name;
  });
  const skipped: Table['skipped'] = [];
  let records = 0;
  const rows = raw.map((r, i) => {
    if (i < at) return [];
    if (i === at) return headers;
    if (!filled(r)) return [];
    const first = r.find((c) => c.trim()) ?? '';
    if (/^(grand |sub)?\s*-?total\b/i.test(first)) {
      skipped.push({ row: i + 1, why: 'a total, not a record' });
      return [];
    }
    if (filled(r) >= 2 && r.every((c, j) => !c.trim() || c.trim() === (raw[at][j] ?? '').trim())) {
      skipped.push({ row: i + 1, why: 'the header again' });
      return [];
    }
    records++;
    return headers.map((_, j) => (r[j] ?? '').trim());
  });
  return { headerRow: at + 1, headers, rows, skipped, records, score };
}
export const column = (t: Pick<Table, 'headers' | 'rows' | 'headerRow'>, name: string): { row: number; v: string }[] => {
  const j = t.headers.indexOf(name);
  return j < 0 ? [] : t.rows.flatMap((r, i) => (i >= t.headerRow && r.length && r[j] ? [{ row: i + 1, v: r[j] }] : []));
};

// ---------------- dates ----------------
export type DateStyle = 'dmy' | 'mdy';
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NUMERIC = /^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4}|\d{2})\b/;
const p2 = (n: number | string) => String(n).padStart(2, '0');
const year = (y: string) => (y.length === 2 ? `20${y}` : y);
export const isAmbiguous = (raw: string) => {
  const m = NUMERIC.exec(raw.trim());
  return !!m && +m[1] <= 12 && +m[2] <= 12 && +m[1] !== +m[2];
};

export interface DateRead {
  /** yyyy-mm-dd, with hh:mm when the cell has a time */
  iso?: string;
  hasTime?: boolean;
  /** read either way round, and nothing says which */
  ambiguous?: boolean;
}
const DAYS_IN = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const validDay = (y: number, mo: number, d: number) =>
  mo >= 1 && mo <= 12 && d >= 1 && d <= DAYS_IN[mo - 1] + (mo === 2 && y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 1 : 0) && y >= 2000 && y <= 2100;
const digit = (s: string, i: number) => s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57;
const sep = (s: string, i: number) => s[i] === '-' || s[i] === '/' || s[i] === '.';
/** Excel's own day number to the minute, by arithmetic: the same day `new Date(...).toISOString()` gave. */
const excelDay = (v: number): DateRead => {
  const minutes = Math.round((v - 25569) * 1440);
  const days = Math.floor(minutes / 1440);
  const mins = minutes - days * 1440;
  // civil from days since 1970-01-01 (Howard Hinnant's algorithm)
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const mo = mp + (mp < 10 ? 3 : -9);
  const y = yoe + era * 400 + (mo <= 2 ? 1 : 0);
  const iso = `${String(y).padStart(4, '0')}-${p2(mo)}-${p2(d)}`;
  return { iso: iso + (mins ? ` ${p2(Math.floor(mins / 60))}:${p2(mins % 60)}` : ''), hasTime: !!mins };
};

/** One date cell in a plain form. Without a style, a date that could be read two ways is returned as ambiguous. */
export function readDate(raw: string, style?: DateStyle): DateRead {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  // The shapes a sheet writes most, read without the regex chain below (#1472: a 10,000-row sheet's
  // date cells are read again by the column check, the order check and the cleaning, and the chain
  // cost about 0.9 µs a cell). Anything else falls through to the chain, unchanged.
  if (digit(trimmed, 0)) {
    const s = trimmed;
    if (s.length === 10 && sep(s, 4) && sep(s, 7) && digit(s, 1) && digit(s, 2) && digit(s, 3) && digit(s, 5) && digit(s, 6) && digit(s, 8) && digit(s, 9)) {
      const y = +s.slice(0, 4), mo = +s.slice(5, 7), d = +s.slice(8, 10);
      return validDay(y, mo, d) ? { iso: `${s.slice(0, 4)}-${s.slice(5, 7)}-${s.slice(8, 10)}` } : {};
    }
    if (s.length === 10 && sep(s, 2) && sep(s, 5) && digit(s, 1) && digit(s, 3) && digit(s, 4) && digit(s, 6) && digit(s, 7) && digit(s, 8) && digit(s, 9)) {
      const a = +s.slice(0, 2), b = +s.slice(3, 5), y = +s.slice(6, 10);
      if (!style && a <= 12 && b <= 12 && a !== b) return { ambiguous: true };
      // 13/04 can only be the 13th of April, whatever the rest of the column does
      const us = a > 12 ? false : b > 12 ? true : style === 'mdy';
      const mo = us ? a : b, d = us ? b : a;
      return validDay(y, mo, d) ? { iso: `${s.slice(6, 10)}-${p2(mo)}-${p2(d)}` } : {};
    }
    if (/^\d{5}(\.\d+)?$/.test(s)) return +s > 20000 && +s < 80000 ? excelDay(+s) : {};
    // 3 Dec 2026 / 03 Dec 2026
    const monAt = s[1] === ' ' ? 2 : s[2] === ' ' ? 3 : -1;
    if (monAt > 0 && s.length === monAt + 8 && s[monAt + 3] === ' ' && digit(s, monAt + 4) && digit(s, monAt + 5) && digit(s, monAt + 6) && digit(s, monAt + 7)) {
      const mo = MON.indexOf(s.slice(monAt, monAt + 3).toLowerCase()) + 1;
      if (mo > 0) {
        const d = +s.slice(0, monAt - 1), y = +s.slice(monAt + 4);
        return validDay(y, mo, d) ? { iso: `${s.slice(monAt + 4)}-${p2(mo)}-${p2(d)}` } : {};
      }
    }
    // 2026-12-03 14:30 / 03/12/2026 14:30, the date shapes above with a plain time after them
    if (s.length === 16 && (s[10] === ' ' || s[10] === 'T') && s[13] === ':' && digit(s, 11) && digit(s, 12) && digit(s, 14) && digit(s, 15)) {
      const head = readDate(s.slice(0, 10), style);
      if (!head.iso) return head;
      const h = +s.slice(11, 13), min = +s.slice(14, 16);
      return h <= 23 && min <= 59 ? { iso: `${head.iso} ${s.slice(11, 16)}`, hasTime: true } : {};
    }
  } else {
    // a date starts with a digit, a month or a weekday; any other word is not a date
    const head = trimmed.slice(0, 3).toLowerCase();
    if (!MON.includes(head) && !['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(head)) return {};
  }
  const s = trimmed.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*[,\s]+/i, '');
  if (!s) return {};
  let y = '', mo = 0, d = 0, rest = '';
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(.*)$/.exec(s))) [y, mo, d, rest] = [m[1], +m[2], +m[3], m[4]];
  else if ((m = /^(\d{4})(\d\d)(\d\d)(?:[T ]?(\d\d)(\d\d))?$/.exec(s))) [y, mo, d, rest] = [m[1], +m[2], +m[3], m[4] ? ` ${m[4]}:${m[5]}` : ''];
  else if ((m = /^(\d{1,2})(?:st|nd|rd|th)?[ \-/.]*([A-Za-z]{3})[a-z]*\.?[ \-/,.]*(\d{4}|\d{2})\b(.*)$/i.exec(s)) && MON.includes(m[2].toLowerCase())) [y, mo, d, rest] = [year(m[3]), MON.indexOf(m[2].toLowerCase()) + 1, +m[1], m[4]];
  else if ((m = /^([A-Za-z]{3})[a-z]*\.?[ \-/]*(\d{1,2})(?:st|nd|rd|th)?[ \-/,]+(\d{4}|\d{2})\b(.*)$/i.exec(s)) && MON.includes(m[1].toLowerCase())) [y, mo, d, rest] = [year(m[3]), MON.indexOf(m[1].toLowerCase()) + 1, +m[2], m[4]];
  else if ((m = NUMERIC.exec(s))) {
    const [a, b] = [+m[1], +m[2]];
    if (!style && isAmbiguous(s)) return { ambiguous: true };
    // 13/04 can only be the 13th of April, whatever the rest of the column does
    const us = a > 12 ? false : b > 12 ? true : style === 'mdy';
    [y, mo, d, rest] = [year(m[3]), us ? a : b, us ? b : a, s.slice(m[0].length)];
  } else if (/^\d{5}(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) {
    return excelDay(+s);
  } else return {};
  if (!validDay(+y, mo, d)) return {};
  const iso = `${y}-${p2(mo)}-${p2(d)}`;
  const t = /^[T,\s]*(\d{1,2})[:.](\d\d)(?::\d\d(?:\.\d+)?)?\s*(am|pm)?\s*(z|utc|gmt|[+-]\d\d:?\d\d)?\s*(?:hrs?|lt|local)?\s*$/i.exec(rest);
  if (!t) return rest.trim() && !/^[T,\s]*(hrs?|lt|local)?$/i.test(rest) ? {} : { iso };
  let h = +t[1];
  if (t[3]) h = (h % 12) + (/pm/i.test(t[3]) ? 12 : 0);
  if (h > 23 || +t[2] > 59) return {};
  const zone = t[4] ? (/^(z|utc|gmt)$/i.test(t[4]) ? 'Z' : t[4]) : '';
  return { iso: `${iso} ${p2(h)}:${t[2]}${zone}`, hasTime: true };
}

export type ColumnDates = { state: 'clear' } | { state: 'known'; style: DateStyle; row: number; example: string } | { state: 'ask'; example: string; row: number } | { state: 'mixed'; dmy: string; mdy: string };
/** What a column's own cells say about its dates. One date that fits only one way settles the column; two that contradict each other leave it mixed. */
export function dateStyle(cells: { row: number; v: string }[]): ColumnDates {
  let dmy: { row: number; v: string } | undefined, mdy: typeof dmy, open: typeof dmy;
  for (const c of cells) {
    const m = NUMERIC.exec(c.v.trim());
    if (!m) continue;
    if (+m[1] > 12 && +m[2] <= 12) dmy ??= c;
    else if (+m[2] > 12 && +m[1] <= 12) mdy ??= c;
    else if (isAmbiguous(c.v)) open ??= c;
  }
  if (dmy && mdy) return { state: 'mixed', dmy: dmy.v, mdy: mdy.v };
  if (dmy || mdy) return { state: 'known', style: dmy ? 'dmy' : 'mdy', row: (dmy ?? mdy)!.row, example: (dmy ?? mdy)!.v };
  return open ? { state: 'ask', example: open.v, row: open.row } : { state: 'clear' };
}
const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "03/04/2026" said both ways, for the question. */
export const bothWays = (example: string): Record<DateStyle, string> => {
  const m = NUMERIC.exec(example.trim());
  if (!m) return { dmy: 'Day first', mdy: 'Month first' };
  return { dmy: `${+m[1]} ${LONG[+m[2] - 1]} (day first)`, mdy: `${+m[2]} ${LONG[+m[1] - 1]} (month first)` };
};

// ---------------- numbers, weights, currency ----------------
/** A number as people type it: 8,400 and 1,23,456 are thousands, 12,5 is twelve and a half; `comma` says the column writes decimals with a comma. */
export function plainNumber(raw: string, comma = false): number {
  const s = raw.replace(/[\s\u00a0₹$€']/g, '');
  if (!/\d/.test(s) || !/^[-+]?[\d.,]+$/.test(s)) return NaN;
  const lastC = s.lastIndexOf(','), lastD = s.lastIndexOf('.');
  const decimalComma = lastC > lastD && (lastD >= 0 || !/,\d{3}$/.test(s)) && (s.match(/,/g) ?? []).length === 1;
  if (decimalComma || (comma && lastC < 0 && /\.\d{3}$/.test(s))) return Number(s.replace(/\./g, '').replace(',', '.'));
  return Number(s.replace(/,/g, ''));
}
const decimalCommas = (vs: string[]) => vs.some((v) => /\d\.\d{3},\d|^\D*\d+,\d{1,2}\D*$/.test(v));

export type WeightUnit = 'kg' | 't' | 'lb' | 'ston';
export const WEIGHT_UNIT: Record<WeightUnit, { label: string; kg: number }> = {
  kg: { label: 'Kilograms', kg: 1 },
  t: { label: 'Tonnes (1,000 kg)', kg: 1000 },
  lb: { label: 'Pounds', kg: 0.45359237 },
  ston: { label: 'US short tons (907 kg)', kg: 907.18474 },
};
/** The unit a text names. "Ton" is left open: it is 1,000 kg in most places and 907 kg in the US. */
export function unitIn(text: string): WeightUnit | undefined {
  const w = words(text.replace(/(\d)([a-z])/gi, '$1 $2'));
  if (w.some((x) => /^(kgs?|kilos?|kilograms?|kilogrammes?)$/.test(x))) return 'kg';
  if (w.some((x) => /^(mt|mts|tonnes?|t)$/.test(x))) return 't';
  if (w.some((x) => /^(lbs?|pounds?)$/.test(x))) return 'lb';
  return undefined;
}
export const CCYS = ['INR', 'USD', 'EUR'] as const;
const ccyIn = (text: string): string | undefined => (/₹|\binr\b|\brs\b/i.test(text) ? 'INR' : /\busd\b|us\$|\$/i.test(text) ? 'USD' : /€|\beur\b/i.test(text) ? 'EUR' : undefined);

// ---------------- which column is which ----------------
export type MatchHow = 'remembered' | 'name' | 'similar' | 'none';
export interface Match {
  field: Field;
  column: string;
  how: MatchHow;
  sample: string;
  /** why a person should look at it */
  doubt?: string;
}
/** What each kind of field's cells should look like, so a match by name is checked against what is in the column. */
export interface FieldKinds {
  dates: string[];
  numbers: string[];
}
const looks = (key: string, kinds: FieldKinds, cells: string[]): string | undefined => {
  const some = cells.slice(0, 40);
  if (!some.length) return undefined;
  const share = (test: (v: string) => boolean) => some.filter(test).length / some.length;
  if (kinds.dates.includes(key) && share((v) => !!readDate(v, 'dmy').iso || !!readDate(v, 'mdy').iso || /^(tb[acd]|n\/?a|-)$/i.test(v)) < 0.5) return 'most of its cells are not dates';
  if (kinds.numbers.includes(key) && share((v) => /\d/.test(v)) < 0.5) return 'most of its cells are not numbers';
  if (!kinds.dates.includes(key) && share((v) => /[-/. ]/.test(v) && !!(readDate(v, 'dmy').iso || readDate(v, 'mdy').iso)) > 0.5) return 'most of its cells are dates';
  return undefined;
};
/** The first suggestion for every field: what was confirmed for this source before, then the names the OS knows, then a name that is close, for a person to check. */
export function suggestMatches(t: Table, fields: Field[], kinds: FieldKinds, remembered: SheetMapping = {}): Match[] {
  const headers = t.headers.filter(Boolean);
  const got = new Map<string, { column: string; how: MatchHow; doubt?: string }>();
  const used = new Set<string>();
  const cells = (c: string) => column(t, c).map((x) => x.v);
  const take = (key: string, col: string, how: MatchHow) => {
    used.add(col);
    got.set(key, { column: col, how, doubt: looks(key, kinds, cells(col)) ?? (how === 'similar' ? 'the name is close, not the same' : undefined) });
  };
  for (const f of fields) if (remembered[f.key] && headers.includes(remembered[f.key]) && !used.has(remembered[f.key])) take(f.key, remembered[f.key], 'remembered');
  const open = () => fields.filter((f) => !got.has(f.key));
  const byName = guessMapping(headers.filter((h) => !used.has(h)), open());
  for (const [key, col] of Object.entries(byName)) if (col) take(key, col, 'name');
  for (const f of open()) {
    const names = new Set([f.label, ...f.aliases].map(normHeader));
    const h = headers.find((x) => !used.has(x) && names.has(normHeader(plain(x))) && !ambiguousSheetHeader(plain(x), f, fields, headers));
    if (h) take(f.key, h, 'name');
  }
  const pairs = open().flatMap((f) => headers.filter((h) => !used.has(h) && !ambiguousSheetHeader(plain(h), f, fields, headers)).map((h) => ({ f, h, s: closeness(h, f) }))).filter((p) => p.s >= 0.5).sort((a, b) => b.s - a.s || Number(!!b.f.required) - Number(!!a.f.required));
  for (const p of pairs) if (!got.has(p.f.key) && !used.has(p.h) && !looks(p.f.key, kinds, cells(p.h))) take(p.f.key, p.h, 'similar');
  return fields.map((field) => {
    const g = got.get(field.key);
    return { field, column: g?.column ?? '', how: g?.how ?? 'none', sample: g ? (cells(g.column)[0] ?? '') : '', doubt: g?.doubt };
  });
}

// ---------------- what the file leaves open ----------------
export interface Question {
  /** `date:<column>`, `unit` or `currency` */
  id: string;
  ask: string;
  detail: string;
  options: { value: string; label: string }[];
}
export type Answers = Record<string, string>;
export interface CleanSpec extends FieldKinds {
  /** the weight field and, where the file has one, the field holding its unit */
  weight?: string;
  unitField?: string;
  currency?: string;
}
const dateAnswer = (t: Table, col: string, a: Answers): { style?: DateStyle; facts: ColumnDates } => {
  const facts = dateStyle(column(t, col));
  const v = a[`date:${col}`];
  return { facts, style: v === 'dmy' || v === 'mdy' ? v : facts.state === 'known' ? facts.style : undefined };
};
/** Every question a person has to answer before the rows can be read, answered ones included, in the order of the columns. */
export function questions(t: Table, m: SheetMapping, spec: CleanSpec): Question[] {
  const out: Question[] = [];
  const cols = [...new Set(spec.dates.map((k) => m[k]).filter(Boolean))];
  for (const c of cols) {
    const f = dateStyle(column(t, c));
    if (f.state !== 'ask') continue;
    const w = bothWays(f.example);
    out.push({ id: `date:${c}`, ask: `In “${c}”, what day is ${f.example}?`, detail: `Every date in this column could be read either way (row ${f.row} is one), so the file cannot settle it.`, options: [{ value: 'dmy', label: w.dmy }, { value: 'mdy', label: w.mdy }] });
  }
  const wc = spec.weight ? m[spec.weight] : '';
  if (wc && !unitIn(wc)) {
    const uc = spec.unitField ? m[spec.unitField] : '';
    const units = new Map(uc ? column(t, uc).map((x) => [x.row, x.v]) : []);
    const bare = column(t, wc).filter((x) => /\d/.test(x.v) && !unitIn(x.v) && !unitIn(units.get(x.row) ?? ''));
    if (bare.length)
      out.push({ id: 'unit', ask: `What unit is “${wc}” in?`, detail: `Row ${bare[0].row} says ${bare[0].v}${units.get(bare[0].row) ? ` ${units.get(bare[0].row)}` : ''}, with no unit the OS can be sure of${bare.length < column(t, wc).length ? '. Rows that name their unit keep it' : ''}.`, options: (Object.keys(WEIGHT_UNIT) as WeightUnit[]).map((u) => ({ value: u, label: WEIGHT_UNIT[u].label })) });
  }
  if (spec.currency) {
    const cc = m[spec.currency];
    const rate = m.rate ?? '';
    const have = new Set(cc ? column(t, cc).map((x) => x.row) : []);
    const bare = column(t, rate).filter((x) => !have.has(x.row) && !ccyIn(x.v));
    if (bare.length && !ccyIn(rate)) out.push({ id: 'currency', ask: 'What currency are the rates in?', detail: `${bare.length === 1 ? `Row ${bare[0].row} does` : `${bare.length} rows do`} not say.`, options: CCYS.map((c) => ({ value: c, label: { INR: 'Indian rupees (INR)', USD: 'US dollars (USD)', EUR: 'Euros (EUR)' }[c] })) });
  }
  return out;
}
/** How each date column was read, for the screen, the import's log and feed health (#1205). */
export function dateNotes(t: Table, m: SheetMapping, spec: CleanSpec, a: Answers): { column: string; style?: DateStyle; text: string }[] {
  return [...new Set(spec.dates.map((k) => m[k]).filter(Boolean))].flatMap((c) => {
    const { facts, style } = dateAnswer(t, c, a);
    const how = style === 'mdy' ? 'month first' : 'day first';
    if (style && a[`date:${c}`] === style) return [{ column: c, style, text: `“${c}” is ${how}, as you said.` }];
    if (facts.state === 'known') return [{ column: c, style, text: `“${c}” is ${how}: ${facts.example} in row ${facts.row} fits only that way.` }];
    if (facts.state === 'mixed') return [{ column: c, text: `“${c}” mixes day first (${facts.dmy}) and month first (${facts.mdy}). A date that could be either is refused.` }];
    if (facts.state === 'ask' && style) return [{ column: c, style, text: `“${c}” is ${how}, as you said.` }];
    return [];
  });
}

export interface Clean {
  rows: string[][];
  /** cells that could not be read, by spreadsheet row and OS field */
  bad: { row: number; field: string; msg: string }[];
  /** spreadsheet row -> date fields whose cell had no time of day */
  noTime: Map<number, Set<string>>;
}
/** The table with its dates, weights, numbers and currency in one plain form, as the checked readers expect them. */
export function cleanRows(t: Table, m: SheetMapping, spec: CleanSpec, a: Answers): Clean {
  const rows = t.rows.map((r) => [...r]);
  const bad: Clean['bad'] = [];
  const noTime: Clean['noTime'] = new Map();
  const at = (key?: string) => (key && m[key] ? t.headers.indexOf(m[key]) : -1);
  const each = (key: string, f: (row: number, cells: string[], j: number) => void) => {
    const j = at(key);
    if (j >= 0) rows.forEach((r, i) => i >= t.headerRow && r.length && f(i + 1, r, j));
  };
  const dateCols = new Set<string>();
  for (const key of spec.dates) {
    const col = m[key];
    if (!col) continue;
    const { facts, style } = dateAnswer(t, col, a);
    const first = !dateCols.has(col);
    dateCols.add(col);
    each(key, (row, r, j) => {
      const raw = t.rows[row - 1][j];
      if (!raw) return;
      if (/^(tb[acd]|n\/?a|nil|none|-+|0)$/i.test(raw)) return void (r[j] = '');
      const d = readDate(raw, style);
      if (d.iso) {
        if (first) r[j] = d.iso;
        if (!d.hasTime) noTime.set(row, (noTime.get(row) ?? new Set()).add(key));
      } else if (first) {
        r[j] = '';
        bad.push({ row, field: key, msg: d.ambiguous ? (facts.state === 'mixed' ? `“${raw}” in “${col}” could be two dates, and this column writes dates both ways` : `“${raw}” in “${col}” could be two dates`) : `“${raw}” in “${col}” is not a date the OS can read` });
      }
    });
  }
  for (const key of spec.numbers) {
    const col = m[key];
    if (!col) continue;
    const comma = decimalCommas(column(t, col).map((x) => x.v));
    const weight = key === spec.weight;
    const uj = weight ? at(spec.unitField) : -1;
    const headUnit = unitIn(col);
    const stated = a.unit in WEIGHT_UNIT ? (a.unit as WeightUnit) : undefined;
    each(key, (row, r, j) => {
      const raw = t.rows[row - 1][j];
      if (!raw) return;
      const unit = weight ? (unitIn(raw) ?? (uj >= 0 ? unitIn(t.rows[row - 1][uj]) : undefined) ?? headUnit ?? stated) : 'kg';
      const n = plainNumber(raw.replace(/[a-z%³²/.]+\s*$/i, (x) => (/[a-z%]/i.test(x) ? '' : x)).replace(/^\s*(rs\.?|inr|usd|eur|us)\s*/i, ''), comma);
      if (Number.isNaN(n)) {
        r[j] = '';
        bad.push({ row, field: key, msg: `“${raw}” in “${col}” is not a number` });
      } else if (!unit) {
        r[j] = '';
        bad.push({ row, field: key, msg: `the unit of ${raw} in “${col}” is not known` });
      } else r[j] = String(weight ? +(n * WEIGHT_UNIT[unit as WeightUnit].kg).toFixed(3) : n);
    });
  }
  return { rows, bad, noTime };
}
/** The currency column filled in where the file left it out: from a sign in the cell or the header, then from the person's answer. */
export function withCurrency(t: Table, rows: string[][], m: SheetMapping, a: Answers): { rows: string[][]; mapping: SheetMapping } {
  const rj = t.headers.indexOf(m.rate ?? '');
  if (rj < 0) return { rows, mapping: m };
  const cj = m.currency ? t.headers.indexOf(m.currency) : -1;
  const col = 'Currency (read by the OS)';
  const head = ccyIn(m.rate);
  return {
    rows: rows.map((r, i) => (i === t.headerRow - 1 ? [...r, col] : !r.length ? r : [...r, (cj >= 0 && r[cj]) || ccyIn(t.rows[i][rj]) || head || a.currency || ''])),
    mapping: { ...m, currency: col },
  };
}
