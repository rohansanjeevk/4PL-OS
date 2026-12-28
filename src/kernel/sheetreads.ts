// Rows of an uploaded sheet to weekly diesel prices, market figures, tolls and tariff lines, each with every row's problems. Apart from
// the modules that use those figures, because they load at the start and a sheet is read only when somebody opens one (#1392).
import type { Ccy } from './orders';
import { checkedSheetDate, missingFields, sheetDate, toRecords, type RowError, type SheetMapping } from './sheets';
import { dateStyle, isAmbiguous } from './sheetclean';
import { LOC } from './ref';
import { locationProblem, resolveLocation } from './intake';
import { modeOfUnit, type IndexEntry } from './spend';
import { weekLabel, weekStart, type DieselPrice } from './surcharges';
import { marketRef, unitFromText } from './market';
import { placeName, tollErrors, tollKey, truckFromText, type TollEntry } from './shouldcost';
import { digits, fmtCode, lineErrors, type TariffLine } from './tariff';

const styleOf = (records: { row: number; r: Record<string, string> }[], mapping: SheetMapping, key: string) => {
  const d = dateStyle(records.map(({ row, r }) => ({ row, v: r[mapping[key]] ?? '' })));
  return d.state === 'known' ? d.style : undefined;
};
const dateProblem = (raw: string) => isAmbiguous(raw) ? `date "${raw}" could be day first or month first; choose the date order` : `unreadable date "${raw}"`;

/** Rows of weekly diesel prices. A date anywhere in a week stands for that week; a second row for a week is an error. */
export function readDiesel(rows: string[][], m: SheetMapping): { prices: DieselPrice[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const style = styleOf(records, m, 'week');
  const miss = missingFields(m, 'diesel');
  if (miss.length) return { prices: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const out = new Map<number | string, DieselPrice>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '') : '');
    const t = checkedSheetDate(g('week'), 'Asia/Kolkata', style);
    const v = Number(g('price').replace(/[,\s₹]/g, '').replace(/(inr|\/l|per litre|\/litre)$/i, ''));
    const err: string[] = [];
    if (t == null) err.push(dateProblem(g('week')));
    if (!(v >= 1 && v <= 1000)) err.push(`price "${g('price')}" is not ₹ per litre between 1 and 1,000`);
    if (err.length || t == null) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const ws = weekStart(t);
    // an optional place (#407): that place's own price for the should-cost estimate, not the fuel clauses' price
    const placeText = g('place').trim();
    const place = placeText ? resolveLocation(placeText) : undefined;
    if (placeText && !place) {
      errors.push({ row, msg: locationProblem(placeText) });
      continue;
    }
    const key = place ? `${place}|${ws}` : ws;
    if (out.has(key)) {
      errors.push({ row, msg: `a second price for the week of ${weekLabel(ws)}${place ? ` at ${LOC[place]?.name ?? place}` : ''}` });
      continue;
    }
    out.set(key, place ? { weekStart: ws, inrPerL: v, place } : { weekStart: ws, inrPerL: v });
  }
  return { prices: [...out.values()].sort((a, b) => a.weekStart - b.weekStart || (a.place ?? '').localeCompare(b.place ?? '')), errors, rows: records.length };
}

const CCYS: Ccy[] = ['INR', 'USD', 'EUR'];
/** Rows of a market sheet to figures, with every row's problems. Places by id, code or name; '*' (or all) for a trend index over every lane. */
export function readMarket(rows: string[][], m: SheetMapping): { entries: IndexEntry[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const style = styleOf(records, m, 'date');
  const miss = missingFields(m, 'market');
  if (miss.length) return { entries: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const place = (t: string) => resolveLocation(t);
  // the calendar day as written, at UTC midnight, as the hand-entry form stores it (so both give the same ref)
  const date = (t: string) => {
    const v = checkedSheetDate(t, 'Asia/Kolkata', style);
    if (v == null) return undefined;
    const d = new Date(v + 5.5 * 3600e3);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  };
  const out = new Map<string, IndexEntry>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const get = (k: string) => (m[k] ? (r[m[k]] ?? '') : '').trim();
    const err: string[] = [];
    const source = get('source');
    if (!source) err.push('no source name');
    const unit = unitFromText(get('unit'));
    if (!unit) err.push(`unit "${get('unit')}" is not 40ft container, 20ft container, kg, trip, tonne or index`);
    const all = (t: string) => /^(\*|all|any|every lane|india|national)$/i.test(t.trim());
    const fromRaw = get('origin');
    const toRaw = get('destination');
    const from = unit === 'index' && all(fromRaw || '*') ? '*' : place(fromRaw);
    const to = unit === 'index' && all(toRaw || '*') ? '*' : place(toRaw);
    if (!from) err.push(locationProblem(fromRaw));
    if (!to) err.push(locationProblem(toRaw));
    if ((from === '*') !== (to === '*')) err.push('a trend index is for one lane or for every lane, so give both places or neither');
    if (from === '*' && !get('mode')) err.push('a trend index for every lane needs its mode (ocean, air or road)');
    const value = Number(get('value').replace(/[,\s₹$€]/g, '').replace(/(inr|usd|eur)$/i, ''));
    if (!(value > 0)) err.push(`value "${get('value')}" is not a number above zero`);
    const ccyRaw = get('currency').toUpperCase();
    const ccy = (ccyRaw ? CCYS.find((x) => x === ccyRaw) : 'INR') as Ccy | undefined;
    if (!ccy) err.push(`currency "${get('currency')}" is not INR, USD or EUR`);
    const asOf = date(get('date'));
    if (asOf == null) err.push(dateProblem(get('date')));
    const modeRaw = get('mode').toLowerCase();
    const mode = modeRaw ? (['ocean', 'air', 'road'] as const).find((x) => x === modeRaw) : undefined;
    if (modeRaw && !mode) err.push(`mode "${get('mode')}" is not ocean, air or road`);
    if (unit && unit !== 'index' && mode && mode !== modeOfUnit({ unit })) err.push(`a figure per ${unit} is not for ${mode}`);
    const truck = get('truck');
    if (truck && unit && unit !== 'trip' && unit !== 'tonne' && unit !== 'index') err.push('a truck type goes with a figure per trip or per tonne');
    if (err.length || !unit || !from || !to || !ccy || asOf == null) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const e: IndexEntry = {
      ref: '',
      source,
      indexLane: get('indexLane'),
      from,
      to,
      value,
      ccy,
      unit,
      asOf,
      ...(truck ? { truck } : {}),
      ...(mode ? { mode } : unit === 'index' ? {} : { mode: modeOfUnit({ unit }) }),
      ...(get('basePeriod') ? { basePeriod: get('basePeriod') } : {}),
      via: 'sheet',
    };
    e.ref = marketRef(e);
    if (out.has(e.ref)) {
      errors.push({ row, msg: 'a second figure for the same source, lane, unit, truck and day' });
      continue;
    }
    out.set(e.ref, e);
  }
  return { entries: [...out.values()], errors, rows: records.length };
}

/** Rows of tolls per lane and truck. A second row for the same lane and truck is an error. */
export function readTolls(rows: string[][], m: SheetMapping): { tolls: TollEntry[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const style = styleOf(records, m, 'checked');
  const miss = missingFields(m, 'tolls');
  if (miss.length) return { tolls: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const out = new Map<string, TollEntry>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '') : '');
    const from = resolveLocation(g('from'));
    const to = resolveLocation(g('to'));
    const truck = truckFromText(g('truck'));
    const toll = Number(g('toll').replace(/[,\s₹]/g, '').replace(/(inr|rs\.?)$/i, ''));
    const pl = g('plazas').trim();
    const plazas = pl ? Number(pl) : undefined;
    const checkedAt = checkedSheetDate(g('checked'), 'Asia/Kolkata', style);
    const err: string[] = [];
    if (!from) err.push(locationProblem(g('from')));
    if (!to) err.push(locationProblem(g('to')));
    if (!truck) err.push(`unknown truck "${g('truck')}"; use Tata 407, 20 ft SXL or 32 ft MXL`);
    if (!(toll >= 0 && toll <= 1e6) || g('toll').trim() === '') err.push(`toll "${g('toll')}" is not ₹ a trip`);
    if (plazas != null && !(Number.isInteger(plazas) && plazas >= 0 && plazas <= 200)) err.push(`plazas "${pl}" is not a whole number`);
    if (checkedAt == null) err.push(dateProblem(g('checked')));
    if (err.length || !from || !to || !truck || checkedAt == null) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    const t: TollEntry = { from, to, truck, inrPerTrip: toll, checkedAt, ...(plazas != null ? { plazas } : {}) };
    const bad = tollErrors(t);
    if (bad.length) {
      errors.push(...bad.map((msg) => ({ row, msg })));
      continue;
    }
    const k = tollKey(from, to, truck);
    if (out.has(k)) {
      errors.push({ row, msg: `a second toll for ${placeName(from)} to ${placeName(to)}, ${truck}` });
      continue;
    }
    out.set(k, t);
  }
  return { tolls: [...out.values()], errors, rows: records.length };
}

/** A rate as the schedule writes it: "10%", "10", "Free", "Nil", "-" (none); a specific duty ("Rs. 20 per kg") is refused. */
export function readRate(raw: string): number | 'specific' | undefined | null {
  const t = raw.trim().toLowerCase();
  if (!t) return undefined;
  if (/^(free|nil|exempt|0)$/.test(t)) return 0;
  if (/rs\.?|₹|per\s|\/\s*(kg|kgs|u|unit|l|litre|tonne|t|pair|no|m)\b/.test(t)) return 'specific';
  const m = /^(\d+(?:\.\d+)?)\s*%?$/.exec(t.replace(/\s+/g, ''));
  if (!m) return null;
  return Number(m[1]) / 100;
}
const yes = (s: string): boolean | undefined => {
  const t = s.trim().toLowerCase();
  if (!t) return undefined;
  if (['y', 'yes', 'true', '1', 'applies', 'applicable'].includes(t)) return true;
  if (['n', 'no', 'false', '0', 'exempt', 'not applicable', 'na', 'n/a', 'nil'].includes(t)) return false;
  return undefined;
};

export interface TariffRead {
  lines: TariffLine[];
  errors: RowError[];
  rows: number;
  /** heading rows with no rate, left out without a problem */
  headings: number;
}

/** Tariff lines from the schedule's sheet: one row per tariff item; heading rows with no rate are skipped. */
export function readTariff(rows: string[][], m: SheetMapping): TariffRead {
  const { records } = toRecords(rows);
  const miss = missingFields(m, 'tariff');
  if (miss.length) return { lines: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length, headings: 0 };
  const out = new Map<string, TariffLine>();
  const errors: RowError[] = [];
  let headings = 0;
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '').trim() : '');
    const code = digits(g('code'));
    const bcdRaw = g('bcd');
    const igstRaw = g('igst');
    if (!code && !bcdRaw) continue;
    if (!bcdRaw && !igstRaw) {
      headings++;
      continue;
    }
    const err: string[] = [];
    const bcd = readRate(bcdRaw);
    const igst = readRate(igstRaw);
    if (bcd === 'specific') err.push(`basic duty "${bcdRaw}" is a specific duty (an amount per unit), which landed cost does not work out; enter the line by hand as a percentage only if you know the equivalent`);
    else if (bcd == null) err.push(bcd === undefined ? 'no basic duty' : `unreadable basic duty "${bcdRaw}"`);
    if (igst === 'specific' || igst === null) err.push(`unreadable IGST "${igstRaw}"`);
    else if (igst === undefined) err.push('no IGST');
    let sws = 0.1;
    const applies = g('swsApplies');
    if (applies) {
      const v = yes(applies);
      if (v === undefined) err.push(`"${applies}" under surcharge applies is not yes or no`);
      else if (!v) sws = 0;
    }
    const swsRaw = g('sws');
    if (swsRaw && sws > 0) {
      const v = readRate(swsRaw);
      if (typeof v !== 'number') err.push(`unreadable surcharge "${swsRaw}"`);
      else sws = v;
    }
    const line: TariffLine = { code, bcd: typeof bcd === 'number' ? bcd : 0, igst: typeof igst === 'number' ? igst : 0, sws };
    if (g('description')) line.description = g('description').slice(0, 200);
    if (g('unit')) line.unit = g('unit').slice(0, 20);
    if (!err.length) err.push(...lineErrors(line));
    if (!err.length && out.has(code)) err.push(`a second row for ${fmtCode(code)}`);
    if (err.length) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    out.set(code, line);
  }
  return { lines: [...out.values()], errors, rows: records.length, headings };
}

/** A schedule date typed in the import form: a date (dd-mm-yyyy, yyyy-mm-dd or 1 Feb 2026) at midnight India time. */
export function scheduleDate(raw: string): number | undefined {
  const t = raw.trim();
  if (!t) return undefined;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (iso) return Date.parse(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00+05:30`);
  return sheetDate(t, 'Asia/Kolkata');
}
