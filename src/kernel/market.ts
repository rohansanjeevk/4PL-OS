// Market rate benchmarks beside contracted rates (#398), built on #206's figures and `benchmark` (kernel/spend.ts).
// Internal: market figures never reach a client (they are not on the portal's allowlist, client exports or packs).
//
//   figures     every dated market figure, kept per source and lane: road truckload per trip by truck type and per
//               tonne, air per kg, ocean per container, and trend indices (a number against a base period). They
//               arrive through the market sources in kernel/sources.ts (`sources.market`): today the event log
//               (typed in, from a spreadsheet, practice figures in the sandbox); later a licensed feed (#400), the
//               team's own prices (#405) and others, each a MarketProvider
//   series      the figures of one source for one lane, unit and truck type, oldest first; the latest is current
//   out of date a figure older than the admin's limit (default 30 days) on the day it is used. It is shown, marked,
//               and never used for the flag
//   trend       a trend index applied to a contract rate: the rate × the index now ÷ the index when the card started.
//               An estimate: it assumes the rate moves with the index (rule 10), and it is never used for the flag
//   flag        a carrier whose current contract rate sits above the latest up-to-date market figure for the same
//               lane and unit by more than the admin's margin (default 10%). Only like-for-like rates count: a rate
//               worked out (per tonne from a trip rate) or a trend estimate does not
import type { KernelEvent, ShipmentState } from './types';
import { conv, unitsFor, type CardState, type InvoiceState } from './audit';
import type { LoadState } from './orders';
import type { RfqLane } from './rfq';
import { benchmark, cardMatch, gapToMarket, modeOfUnit, projectIndex, sameTruck, truckSpec, UNITS, type IndexEntry, type MarketUnit } from './spend';
import type { Ccy } from './orders';
import { hash } from './ids';
import { missingFields, sheetDate, toRecords, type RowError, type SheetMapping } from './sheets';
import { resolveLocation } from './intake';

const D = 864e5;
export type MarketFigure = IndexEntry & { by: string; at: number };

// ---------- settings ----------
export interface MarketSettings {
  marginPct: number; // a contract more than this far above the market is flagged
  staleDays: number; // a figure older than this is out of date
}
export const DEFAULT_MARKET: MarketSettings = { marginPct: 10, staleDays: 30 };
export const marketSettingsErrors = (s: MarketSettings) => [
  ...(!(s.marginPct >= 0 && s.marginPct <= 100) ? ['The margin must be between 0% and 100%.'] : []),
  ...(!(Number.isInteger(s.staleDays) && s.staleDays >= 1 && s.staleDays <= 365) ? ['Out of date after must be a whole number of days from 1 to 365.'] : []),
];
export function projectMarketSettings(events: KernelEvent[]): MarketSettings & { by?: string; at?: number } {
  let s: MarketSettings & { by?: string; at?: number } = { ...DEFAULT_MARKET };
  for (const e of events)
    if (e.type === 'MARKET_SETTINGS_SET') {
      const x = (e as Extract<KernelEvent, { type: 'MARKET_SETTINGS_SET' }>).settings;
      if (x && !marketSettingsErrors(x).length) s = { marginPct: x.marginPct, staleDays: x.staleDays, by: e.actor, at: e.recordedAt };
    }
  return s;
}

// ---------- the sources seam ----------
export interface MarketContext {
  events: KernelEvent[];
  now: number;
}
/** One source of market figures. Added to `sources.market` (kernel/sources.ts); every screen reads all of them. */
export interface MarketProvider {
  id: string;
  label: string;
  /** entered: figures people put in the log; feed: a licensed feed writing figures (via 'feed'); derived: worked out from the team's own records */
  kind: 'entered' | 'feed' | 'derived';
  simulated: boolean;
  figures(ctx: MarketContext): MarketFigure[];
}
/** Figures in the event log: typed in, imported from a sheet, practice figures in the sandbox, or written by a feed. */
export const logMarket: MarketProvider = {
  id: 'log',
  label: 'Figures in the log (typed in, from a spreadsheet or from a feed)',
  kind: 'entered',
  simulated: false,
  figures: ({ events }) => projectIndex(events).map((x) => ({ ...x, provider: x.provider ?? 'log' })),
};
export function marketFigures(providers: MarketProvider[], ctx: MarketContext): MarketFigure[] {
  return providers.flatMap((p) => p.figures(ctx).map((f) => ({ ...f, provider: f.provider ?? p.id }))).sort((a, b) => b.asOf - a.asOf);
}

// ---------- history ----------
const truckKey = (t?: string) => {
  if (!t?.trim()) return '';
  const x = truckSpec(t);
  return x.ft != null ? `${x.ft}${x.axle ?? ''}${x.body ?? ''}` : x.name;
};
export const seriesKey = (e: Pick<IndexEntry, 'provider' | 'source' | 'from' | 'to' | 'unit' | 'truck'>) => [e.provider ?? 'log', e.source.trim().toLowerCase(), e.from, e.to, e.unit, truckKey(e.truck)].join('|');
/** A figure's ref: the same source, lane, unit, truck and day replace the figure rather than add a second one. */
export const marketRef = (e: Pick<IndexEntry, 'provider' | 'source' | 'from' | 'to' | 'unit' | 'truck' | 'asOf'>) => `mk_${hash(`${seriesKey(e)}|${new Date(e.asOf).toISOString().slice(0, 10)}`)}`;
export const isStale = (f: Pick<IndexEntry, 'asOf'>, at: number, s: MarketSettings) => at - f.asOf > s.staleDays * D;

export interface MarketSeries {
  key: string;
  provider: string;
  source: string;
  from: string;
  to: string;
  unit: MarketUnit;
  truck?: string;
  mode?: 'ocean' | 'air' | 'road';
  points: MarketFigure[]; // oldest first
  latest: MarketFigure;
  stale: boolean; // the latest is out of date today
}
export function marketSeries(figs: MarketFigure[], now: number, s: MarketSettings): MarketSeries[] {
  const m = new Map<string, MarketFigure[]>();
  for (const f of figs) {
    const k = seriesKey(f);
    m.set(k, [...(m.get(k) ?? []), f]);
  }
  return [...m.entries()]
    .map(([key, pts]) => {
      const points = [...pts].filter((p) => p.asOf <= now).sort((a, b) => a.asOf - b.asOf);
      const all = points.length ? points : [...pts].sort((a, b) => a.asOf - b.asOf);
      const latest = all[all.length - 1];
      return { key, provider: latest.provider ?? 'log', source: latest.source, from: latest.from, to: latest.to, unit: latest.unit, truck: latest.truck, mode: modeOfUnit(latest), points: all, latest, stale: isStale(latest, now, s) };
    })
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.unit.localeCompare(b.unit) || a.source.localeCompare(b.source));
}
/** The figure of a series that held on a day: the latest on or before it, or none. */
export const figureOn = (sr: MarketSeries, at: number) => [...sr.points].reverse().find((p) => p.asOf <= at);

// ---------- a card beside the market ----------
export interface CardMarket {
  series: MarketSeries;
  figure: MarketFigure;
  stale: boolean;
  equipment: string;
  rate: number; // the card's rate per the figure's unit, card currency
  inMarketCcy: number;
  diffPct: number;
  estimate?: string;
  anyTruck?: boolean;
}
/** The latest figure of each series on the card's lane set against the card, through `benchmark`. */
export function cardMarket(card: CardState, series: MarketSeries[], now: number, s: MarketSettings): CardMarket[] {
  return series
    .filter((sr) => sr.unit !== 'index' && sr.from === card.from && sr.to === card.to)
    .flatMap((sr) => {
      const c = benchmark([sr.latest], [card])[0].contracts[0];
      if (!c) return [];
      return [{ series: sr, figure: sr.latest, stale: isStale(sr.latest, now, s), equipment: c.equipment, rate: c.rate, inMarketCcy: c.inIndexCcy, diffPct: c.diffPct, ...(c.estimate ? { estimate: c.estimate } : {}), ...(c.anyTruck ? { anyTruck: true } : {}) }];
    });
}

// ---------- trend indices ----------
export interface TrendEstimate {
  series: MarketSeries;
  /** the index when the card started, and now */
  then?: MarketFigure;
  now: MarketFigure;
  factor?: number;
  rates: { key: string; rate: number; atMarket: number }[]; // card currency
  ccy: Ccy;
  stale: boolean;
  assumption: string;
  /** why there is no estimate */
  missing?: string;
}
const dayLabel = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Each trend index for the card's lane (or every lane in its mode) applied to the card's base rates. */
export function trendFor(card: CardState, series: MarketSeries[], now: number, s: MarketSettings): TrendEstimate[] {
  return series
    .filter((sr) => sr.unit === 'index' && (sr.from === '*' || (sr.from === card.from && sr.to === card.to)) && (!sr.mode || sr.mode === card.mode))
    .map((sr) => {
      const then = figureOn(sr, card.validFrom);
      const base = { series: sr, now: sr.latest, ccy: card.ccy, stale: isStale(sr.latest, now, s) };
      if (!then)
        return { ...base, rates: [], assumption: '', missing: `no ${sr.source} figure on or before the card started (${dayLabel(card.validFrom)})` };
      const factor = sr.latest.value / then.value;
      return {
        ...base,
        then,
        factor,
        rates: Object.entries(card.base).map(([key, rate]) => ({ key, rate, atMarket: rate * factor })),
        assumption: `Assumes the rate moves with ${sr.source}: ${then.value} on ${dayLabel(then.asOf)}, when the card started, and ${sr.latest.value} on ${dayLabel(sr.latest.asOf)}.`,
      };
    });
}

// ---------- the flag ----------
export interface AboveMarket {
  carrier: string;
  cardId: string;
  from: string;
  to: string;
  unit: MarketUnit;
  truck?: string;
  equipment: string;
  rate: number;
  ccy: Ccy;
  figure: MarketFigure;
  inMarketCcy: number;
  diffPct: number;
  /** a road card with one rate for any truck, set against a figure for one truck type */
  anyTruck?: boolean;
}
/** Carriers whose current contract sits above an up-to-date market figure for the same lane and unit by more than the margin. */
export function aboveMarket(series: MarketSeries[], cards: Map<string, CardState> | CardState[], now: number, s: MarketSettings): { flags: AboveMarket[]; staleSkipped: MarketSeries[] } {
  const current = (Array.isArray(cards) ? cards : [...cards.values()]).filter((c) => c.validFrom <= now && now <= c.validTo);
  const flags: AboveMarket[] = [];
  const staleSkipped: MarketSeries[] = [];
  for (const sr of series) {
    if (sr.unit === 'index') continue;
    if (isStale(sr.latest, now, s)) {
      staleSkipped.push(sr);
      continue;
    }
    for (const c of benchmark([sr.latest], current)[0].contracts) {
      if (c.estimate || !(c.diffPct > s.marginPct / 100)) continue;
      flags.push({ carrier: c.carrier, cardId: c.cardId, from: sr.from, to: sr.to, unit: sr.unit, truck: sr.truck, equipment: c.equipment, rate: c.rate, ccy: c.ccy, figure: sr.latest, inMarketCcy: c.inIndexCcy, diffPct: c.diffPct, ...(c.anyTruck ? { anyTruck: true } : {}) });
    }
  }
  return { flags: flags.sort((a, b) => a.carrier.localeCompare(b.carrier) || b.diffPct - a.diffPct), staleSkipped };
}

// ---------- the unit a lane, leg or bid is priced in ----------
/** The market unit for a rate basis and equipment: per container (20ft or 40ft), per kg, or per trip. */
export function unitFor(basis: string, equipment?: string): MarketUnit | null {
  if (basis === 'container') return equipment === 'LCL' ? null : /^20/.test(equipment ?? '') ? '20ft container' : '40ft container';
  if (basis === 'kg') return 'kg';
  if (basis === 'trip') return 'trip';
  return null;
}
const truckFits = (sr: MarketSeries, equipment?: string) => !sr.truck || !equipment || equipment === '*' || sameTruck(sr.truck, equipment);
/** The latest figure for a lane and unit across every source: the newest up-to-date one, else the newest. */
export function laneFigure(series: MarketSeries[], from: string, to: string, unit: MarketUnit, at: number, s: MarketSettings, equipment?: string): { figure: MarketFigure; stale: boolean } | null {
  const pts = series
    .filter((sr) => sr.from === from && sr.to === to && sr.unit === unit && truckFits(sr, equipment))
    .map((sr) => figureOn(sr, at))
    .filter((f): f is MarketFigure => !!f)
    .sort((a, b) => b.asOf - a.asOf);
  if (!pts.length) return null;
  return { figure: pts[0], stale: isStale(pts[0], at, s) };
}

// ---------- lane tenders: each bid's gap to market ----------
export interface BidGap {
  figure: MarketFigure;
  stale: boolean;
  inMarketCcy: number;
  diffPct: number;
}
export function bidGap(lane: Pick<RfqLane, 'from' | 'to' | 'basis' | 'equipment'>, bid: { rate: number; ccy: Ccy }, series: MarketSeries[], now: number, s: MarketSettings): BidGap | null {
  const unit = unitFor(lane.basis, lane.equipment);
  if (!unit) return null;
  const f = laneFigure(series, lane.from, lane.to, unit, now, s, lane.equipment);
  if (!f) return null;
  const inMarketCcy = conv(bid.rate, bid.ccy, f.figure.ccy);
  return { ...f, inMarketCcy, diffPct: gapToMarket(inMarketCcy, f.figure.value) };
}

// ---------- freight audit: context, never a dispute reason ----------
export interface InvoiceMarketNote {
  n: number; // the invoice line
  figure: MarketFigure;
  units: number;
  unit: MarketUnit;
  marketTotal: number; // invoice currency
  diffPct: number;
}
/** Base-freight lines billed above the market for their leg by more than the margin, at the figure on the invoice date. */
export function invoiceMarketNotes(inv: InvoiceState, ships: Map<string, ShipmentState>, loadByShipment: Map<string, LoadState>, series: MarketSeries[], s: MarketSettings): InvoiceMarketNote[] {
  const out: InvoiceMarketNote[] = [];
  for (const m of inv.matches) {
    if (m.code !== 'BASE' || !m.shipmentId || m.legSeq == null || !(m.amount > 0)) continue;
    const sh = ships.get(m.shipmentId);
    const leg = sh?.legs.find((l) => l.seq === m.legSeq);
    if (!sh || !leg) continue;
    const load = loadByShipment.get(sh.id);
    const eq = String(leg.details?.equipment ?? load?.equipment.type ?? (leg.mode === 'ocean' ? '40HC' : '*'));
    const unit = leg.mode === 'ocean' ? unitFor('container', eq) : leg.mode === 'air' ? 'kg' : leg.mode === 'road' ? 'trip' : null;
    if (!unit) continue;
    const f = laneFigure(series, leg.from, leg.to, unit, inv.date, s, leg.mode === 'road' ? eq : undefined);
    if (!f || f.stale) continue;
    const units = unit === 'kg' ? sh.plan.weightKg : unitsFor(sh, load);
    if (!(units > 0)) continue;
    const marketTotal = conv(f.figure.value * units, f.figure.ccy, inv.ccy as Ccy);
    const diffPct = gapToMarket(m.amount, marketTotal);
    if (diffPct > s.marginPct / 100) out.push({ n: m.n, figure: f.figure, units, unit, marketTotal, diffPct });
  }
  return out;
}

// ---------- from a spreadsheet ----------
const CCYS: Ccy[] = ['INR', 'USD', 'EUR'];
const UNIT_WORDS: [RegExp, MarketUnit][] = [
  [/^(index|trend|points?)$/, 'index'],
  [/40|feu/, '40ft container'],
  [/20|teu/, '20ft container'],
  [/^(kg|kgs|kilo|kilogram)/, 'kg'],
  [/^(trip|truck|load|ftl|truckload|vehicle)/, 'trip'],
  [/^(tonne|tonnes|ton|tons|mt|t)$/, 'tonne'],
];
export function unitFromText(t: string): MarketUnit | undefined {
  const v = t.trim().toLowerCase().replace(/^per\s+/, '');
  if (!v) return undefined;
  if (UNITS.includes(v as MarketUnit)) return v as MarketUnit;
  return UNIT_WORDS.find(([re]) => re.test(v))?.[1];
}
/** Rows of a market sheet to figures, with every row's problems. Places by id, code or name; '*' (or all) for a trend index over every lane. */
export function readMarket(rows: string[][], m: SheetMapping): { entries: IndexEntry[]; errors: RowError[]; rows: number } {
  const { records } = toRecords(rows);
  const miss = missingFields(m, 'market');
  if (miss.length) return { entries: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length };
  const place = (t: string) => resolveLocation(t);
  // the calendar day as written, at UTC midnight, as the hand-entry form stores it (so both give the same ref)
  const date = (t: string) => {
    const v = sheetDate(t, 'Asia/Kolkata');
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
    if (!from) err.push(`unknown place "${fromRaw}"`);
    if (!to) err.push(`unknown place "${toRaw}"`);
    if ((from === '*') !== (to === '*')) err.push('a trend index is for one lane or for every lane, so give both places or neither');
    if (from === '*' && !get('mode')) err.push('a trend index for every lane needs its mode (ocean, air or road)');
    const value = Number(get('value').replace(/[,\s₹$€]/g, '').replace(/(inr|usd|eur)$/i, ''));
    if (!(value > 0)) err.push(`value "${get('value')}" is not a number above zero`);
    const ccyRaw = get('currency').toUpperCase();
    const ccy = (ccyRaw ? CCYS.find((x) => x === ccyRaw) : 'INR') as Ccy | undefined;
    if (!ccy) err.push(`currency "${get('currency')}" is not INR, USD or EUR`);
    const asOf = date(get('date'));
    if (asOf == null) err.push(`unreadable date "${get('date')}"`);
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

/** Practice market figures for the sandbox: one a week for 8 weeks for some of the given cards' lanes, about 5–15%
 *  below their rates, plus a road trend index. The screen gates the button on canSimulate; each row says it is practice. */
export function sampleMarketRows(cards: CardState[], now: number, seed = 1): string[][] {
  const rows: string[][] = [['Source', 'Origin', 'Destination', 'Mode', 'Unit', 'Truck type', 'Value', 'Currency', 'Date', 'Base period']];
  let x = seed;
  const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
  const pick = cards.filter((c) => c.basis === 'container' || c.basis === 'kg' || c.basis === 'trip').slice(0, 6);
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  for (const c of pick) {
    const m = c.basis === 'container' ? cardMatch({ unit: '40ft container' }, c) : c.basis === 'kg' ? cardMatch({ unit: 'kg' }, c) : cardMatch({ unit: 'trip' }, c);
    if (!m) continue;
    const unit = c.basis === 'container' ? '40ft container' : c.basis === 'kg' ? 'kg' : 'trip';
    let v = m.rate * (0.85 + rnd() * 0.1);
    for (let w = 7; w >= 0; w--) {
      v *= 0.98 + rnd() * 0.04;
      rows.push(['Practice index (simulated)', c.from, c.to, c.mode, unit, c.basis === 'trip' ? '32 ft MXL' : '', String(c.basis === 'kg' ? +v.toFixed(2) : Math.round(v)), c.ccy, day(now - w * 7 * D), '']);
    }
  }
  let ix = 100 + Math.round(rnd() * 10);
  for (let mth = 7; mth >= 0; mth--) {
    ix = +(ix * (0.99 + rnd() * 0.03)).toFixed(1);
    rows.push(['Practice road freight index (simulated)', '*', '*', 'road', 'index', '', String(ix), 'INR', day(now - mth * 30 * D), 'Apr 2025 = 100']);
  }
  return rows;
}
