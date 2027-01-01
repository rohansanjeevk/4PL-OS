// Freight spend breakdown and market benchmark (#206). Internal: never shown to a client.
//
//   spend       what was approved on carrier invoices (Approved or Exported), in INR at the app's exchange rates,
//               split over the invoice's lines in proportion to their billed amounts, so the parts add up to
//               the approved amounts exactly. Each line goes by carrier (the invoice's party), charge type,
//               month of the invoice date, and lane and mode from the shipment the line matched; a line
//               matched to no shipment counts under "not matched"
//   leakage     approved lines with no contract basis (the audit found no charge for them on the rate card, or
//               the line was accepted by a person over that), and the part above the contract on lines billed
//               over it that were accepted. Leakage is part of spend, never added to it
//   benchmark   a market index a person types in (for example a weekly container index for a trade lane),
//               with its source and date, set against the contract rate for one of our lanes. Nothing is
//               fetched; the figure is exactly what was entered until a licensed feed exists
import type { KernelEvent, ShipmentState } from './types';
import type { CardState, ChargeCode, InvoiceState } from './audit';
import { conv } from './audit';
import type { Ccy } from './orders';
import type { FamilyId } from './eventfamily';

export type SpendDim = 'carrier' | 'lane' | 'mode' | 'charge' | 'month';
export interface SpendLine {
  invoiceId: string;
  invoiceNumber: string;
  carrier: string;
  code: ChargeCode;
  description: string;
  month: string; // YYYY-MM
  date: number;
  sid?: string;
  lane: string; // 'from→to' or 'not matched'
  mode: string;
  inr: number; // approved spend for the line
  leak: 'no contract basis' | 'over contract' | null;
  leakInr: number; // the part of `inr` that is leakage
}
export const UNMATCHED = 'not matched';
const monthOf = (t: number) => new Date(t).toISOString().slice(0, 7);

export function spendLines(invoices: InvoiceState[], ships: Map<string, ShipmentState>): SpendLine[] {
  const out: SpendLine[] = [];
  for (const inv of invoices) {
    if (inv.status !== 'Approved' && inv.status !== 'Exported') continue;
    const approved = inv.approvedAmount ?? inv.total;
    const billed = inv.matches.reduce((a, m) => a + m.amount, 0);
    if (!(billed > 0) || !(approved > 0)) continue;
    const k = approved / billed; // a disputed invoice approved for less scales every line down
    for (const m of inv.matches) {
      const s = m.shipmentId ? ships.get(m.shipmentId) : undefined;
      const leg = s && m.legSeq != null ? s.plan.legs.find((l) => l.seq === m.legSeq) : undefined;
      const inr = conv(m.amount * k, inv.ccy as Ccy, 'INR');
      const noBasis = m.status === 'unexpected' || (m.status === 'accepted' && m.expected === 0);
      const over = !noBasis && (m.status === 'over' || m.status === 'accepted') && (m.expected ?? 0) > 0 && m.amount > (m.expected ?? 0);
      const leakInr = noBasis ? inr : over ? conv((m.amount - (m.expected ?? 0)) * k, inv.ccy as Ccy, 'INR') : 0;
      out.push({
        invoiceId: inv.id,
        invoiceNumber: inv.number,
        carrier: inv.partyId,
        code: m.code,
        description: m.description,
        month: monthOf(inv.date),
        date: inv.date,
        sid: s?.id,
        lane: leg ? `${leg.from}→${leg.to}` : s ? `${s.plan.origin}→${s.plan.destination}` : UNMATCHED,
        mode: leg?.mode ?? (s ? s.plan.legs[0]?.mode : undefined) ?? UNMATCHED,
        inr,
        leak: noBasis ? 'no contract basis' : over ? 'over contract' : null,
        leakInr,
      });
    }
  }
  return out;
}
export const approvedTotalInr = (invoices: InvoiceState[]) =>
  invoices.filter((i) => i.status === 'Approved' || i.status === 'Exported').reduce((a, i) => a + conv(i.approvedAmount ?? i.total, i.ccy as Ccy, 'INR'), 0);

const keyOf = (l: SpendLine, d: SpendDim) => (d === 'charge' ? l.code : l[d]);
export interface SpendGroup {
  key: string;
  inr: number;
  leakInr: number;
  lines: number;
  byMonth: Record<string, number>;
}
export function groupSpend(lines: SpendLine[], d: SpendDim): SpendGroup[] {
  const m = new Map<string, SpendGroup>();
  for (const l of lines) {
    const k = keyOf(l, d);
    const g = m.get(k) ?? { key: k, inr: 0, leakInr: 0, lines: 0, byMonth: {} };
    g.inr += l.inr;
    g.leakInr += l.leakInr;
    g.lines++;
    g.byMonth[l.month] = (g.byMonth[l.month] ?? 0) + l.inr;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.inr - a.inr);
}

/** The breakdown queues (#2028): a group needs attention when it carries leakage or is the not-matched group,
 *  by the same leakage figure and key each row states; with-leakage and no-leakage partition the list. */
export type SpendQueue = 'attention' | 'leakage' | 'unmatched' | 'clean' | 'all';
export function filterSpendGroups<T extends Pick<SpendGroup, 'key' | 'leakInr'>>(list: readonly T[], queue: SpendQueue): T[] {
  if (queue === 'all') return [...list];
  if (queue === 'leakage') return list.filter((g) => g.leakInr > 0);
  if (queue === 'unmatched') return list.filter((g) => g.key === UNMATCHED);
  if (queue === 'clean') return list.filter((g) => !(g.leakInr > 0));
  return list.filter((g) => g.leakInr > 0 || g.key === UNMATCHED);
}

// ---------- the market benchmark, typed in ----------
// #398 widens it: road truckload per trip by truck type and per tonne, and trend indices (unit 'index', a number
// against a base period). The history, staleness, trend estimates, the above-market flag and the sources seam are in
// kernel/market.ts; the comparison of one figure with the rate cards stays here, in `benchmark`.
export type MarketUnit = '40ft container' | '20ft container' | 'kg' | 'trip' | 'tonne' | 'index';
export interface IndexEntry {
  ref: string;
  source: string; // the index's name, as the person gives it
  indexLane: string; // the index's own lane name
  from: string; // our lane it is compared with; '*' (with to '*') for a trend index over every lane in its mode
  to: string;
  value: number; // a price per unit, or for unit 'index' the index number
  ccy: Ccy; // not used for unit 'index'
  unit: MarketUnit;
  asOf: number; // the date the index figure is for
  /** road: the truck type the figure is for, as given ("32 ft MXL closed"); left out for any truck */
  truck?: string;
  /** the mode it is for; read from the unit when left out (container: ocean, kg: air, trip and tonne: road) */
  mode?: 'ocean' | 'air' | 'road';
  /** unit 'index': the period the index is measured against (for example "Apr 2023 = 100") */
  basePeriod?: string;
  /** how it arrived: typed in, from a spreadsheet, a practice figure (sandbox), a feed (#400), or a transporter's rate request link (#406) */
  via?: 'manual' | 'sheet' | 'sample' | 'feed' | 'link';
  /** the market source it belongs to (sources.market); 'log' for figures in the event log */
  provider?: string;
}
export type SpendEvent =
  | { type: 'MARKET_INDEX_ENTERED'; entry: IndexEntry }
  | { type: 'MARKET_INDEX_REMOVED'; ref: string }
  /** many figures at once, from a spreadsheet or a feed (#398); each entry is as MARKET_INDEX_ENTERED's */
  | { type: 'MARKET_FIGURES_IMPORTED'; entries: IndexEntry[]; label: string }
  /** admin: how far above the market a contract may sit before it is flagged, and when a figure is out of date (#398) */
  | { type: 'MARKET_SETTINGS_SET'; settings: { marginPct: number; staleDays: number } };

/** Security-pack family of each SpendEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SPEND_EVENT_FAMILY: Record<SpendEvent['type'], FamilyId> = {
  MARKET_INDEX_ENTERED: 'terms',
  MARKET_INDEX_REMOVED: 'terms',
  MARKET_FIGURES_IMPORTED: 'terms',
  MARKET_SETTINGS_SET: 'terms',
};

type Ev<T extends SpendEvent['type']> = Extract<KernelEvent, { type: T }>;
export const UNITS: MarketUnit[] = ['40ft container', '20ft container', 'kg', 'trip', 'tonne', 'index'];
export const modeOfUnit = (e: Pick<IndexEntry, 'unit' | 'mode'>): 'ocean' | 'air' | 'road' | undefined =>
  e.mode ?? (e.unit === 'kg' ? 'air' : e.unit === 'trip' || e.unit === 'tonne' ? 'road' : e.unit === 'index' ? undefined : 'ocean');
const okEntry = (x: IndexEntry | undefined): x is IndexEntry =>
  !!x && !!x.ref && !!x.source?.trim() && !!x.from && !!x.to && x.value > 0 && Number.isFinite(x.asOf) && (!x.unit || UNITS.includes(x.unit)) && ((x.from !== '*' && x.to !== '*') || x.unit === 'index');
export function projectIndex(events: KernelEvent[]): (IndexEntry & { by: string; at: number })[] {
  const m = new Map<string, IndexEntry & { by: string; at: number }>();
  for (const e of events) {
    if (e.type === 'MARKET_INDEX_ENTERED') {
      const x = (e as Ev<'MARKET_INDEX_ENTERED'>).entry;
      if (!okEntry(x)) continue;
      m.set(x.ref, { ...x, by: e.actor, at: e.recordedAt });
    } else if (e.type === 'MARKET_FIGURES_IMPORTED') {
      for (const x of (e as Ev<'MARKET_FIGURES_IMPORTED'>).entries ?? []) if (okEntry(x)) m.set(x.ref, { ...x, by: e.actor, at: e.recordedAt });
    } else if (e.type === 'MARKET_INDEX_REMOVED') m.delete((e as Ev<'MARKET_INDEX_REMOVED'>).ref);
  }
  return [...m.values()].sort((a, b) => b.asOf - a.asOf);
}

// ---------- truck types ----------
// People write one truck many ways ("32 ft MXL (15 t)", "32ft multi axle", "32' MXL closed"). Two names are the same
// truck when their lengths match and, where both give them, the axles and the body (open or closed) match too.
export interface TruckSpec {
  ft?: number;
  axle?: 'SXL' | 'MXL' | 'TXL';
  body?: 'open' | 'closed';
  t?: number; // payload in tonnes, when the name gives it
  name: string;
}
export function truckSpec(s: string): TruckSpec {
  const v = s.toLowerCase();
  const ft = /(\d{2})\s*(?:ft|feet|foot|'|’)/.exec(v);
  const t = /\((\d+(?:\.\d+)?)\s*(?:t|ton|tons|tonne|tonnes|mt)\)/.exec(v) ?? /(\d+(?:\.\d+)?)\s*(?:ton|tons|tonne|tonnes|mt)\b/.exec(v);
  const axle = /\bsxl\b|single/.test(v) ? 'SXL' : /\bmxl\b|multi/.test(v) ? 'MXL' : /\btxl\b|triple/.test(v) ? 'TXL' : undefined;
  const body = /\bopen\b/.test(v) ? 'open' : /\bclosed\b|\bcontainer|\bbox\b/.test(v) ? 'closed' : undefined;
  return { ft: ft ? Number(ft[1]) : undefined, axle, body, t: t ? Number(t[1]) : undefined, name: v.replace(/[^a-z0-9]/g, '') };
}
export function sameTruck(a: string, b: string): boolean {
  const x = truckSpec(a);
  const y = truckSpec(b);
  if (x.ft == null || y.ft == null) return x.name === y.name;
  return x.ft === y.ft && (!x.axle || !y.axle || x.axle === y.axle) && (!x.body || !y.body || x.body === y.body);
}
// the usual payload where a name gives none: a figure per tonne set against a trip rate assumes a full load of this
const PAYLOAD_T: Record<string, number> = { '14': 4, '17': 5, '19': 7, '20': 7, '22': 8, '24': 9, '32 SXL': 9, '32 MXL': 15, '32 TXL': 21, '32': 9, '40': 25 };
export function truckTonnes(s: string): number | null {
  const x = truckSpec(s);
  if (x.t) return x.t;
  if (x.ft == null) return null;
  return PAYLOAD_T[`${x.ft} ${x.axle ?? ''}`.trim()] ?? PAYLOAD_T[String(x.ft)] ?? null;
}

// ---------- which rate on a card a figure is compared with ----------
const UNIT_KEY: Record<'40ft container' | '20ft container', string[]> = { '40ft container': ['40HC', '40GP'], '20ft container': ['20GP'] };
export interface CardMatch {
  key: string; // the card's equipment key the rate is from ('*' for any)
  rate: number; // per the figure's unit, in the card's currency
  /** set when the rate is worked out rather than read off the card: the assumption, in words (rule 10) */
  estimate?: string;
  /** a road card with one rate for any truck, set against a figure for one truck type */
  anyTruck?: boolean;
}
/** The rate on a card that a market figure is like for like with: same mode and basis (a per-kg figure never meets a
 *  per-trip card), the same box or truck type. A per-tonne figure meets a per-trip card only as an estimate, the trip
 *  rate over a full load of the truck. A trend index has no rate to compare (see market.ts trendFor). */
export function cardMatch(entry: Pick<IndexEntry, 'unit' | 'mode' | 'truck'>, c: Pick<CardState, 'mode' | 'basis' | 'base'>): CardMatch | null {
  const mode = modeOfUnit(entry);
  if (entry.unit === 'index' || (mode && c.mode !== mode)) return null;
  if (entry.unit === '40ft container' || entry.unit === '20ft container') {
    if (c.basis !== 'container') return null;
    const key = UNIT_KEY[entry.unit].find((u) => c.base[u] != null && c.base[u] > 0);
    return key ? { key, rate: c.base[key] } : null;
  }
  if (entry.unit === 'kg') {
    if (c.basis !== 'kg') return null;
    const key = c.base['*'] != null ? '*' : Object.keys(c.base)[0];
    return key && c.base[key] > 0 ? { key, rate: c.base[key] } : null;
  }
  if (c.basis !== 'trip') return null;
  // trip or tonne: the card's rate for the same truck; a card with one rate for any truck also counts, said so
  const truck = entry.truck?.trim();
  const exact = truck ? Object.keys(c.base).find((k) => k !== '*' && sameTruck(k, truck)) : undefined;
  const key = exact ?? (c.base['*'] != null ? '*' : undefined);
  if (!key || !(c.base[key] > 0)) return null;
  const anyTruck = key === '*' && !!truck;
  if (entry.unit === 'trip') return { key, rate: c.base[key], anyTruck };
  const t = truckTonnes(key === '*' ? (truck ?? '') : key);
  if (!t) return null;
  return { key, rate: c.base[key] / t, anyTruck, estimate: `per tonne worked out from the trip rate for a full ${t} t load` };
}
/** How far a contract rate sits from the market: (contract − market) ÷ market, both in the market figure's currency. */
export const gapToMarket = (rateInMarketCcy: number, market: number) => (rateInMarketCcy - market) / market;

export interface Benchmark {
  entry: IndexEntry & { by: string; at: number };
  contracts: { carrier: string; cardId: string; rate: number; ccy: Ccy; inIndexCcy: number; diffPct: number; valid: boolean; equipment: string; estimate?: string; anyTruck?: boolean }[];
}
/** Each entered index figure set against the like-for-like rate on every current rate card for that lane and unit. */
export function benchmark(entries: (IndexEntry & { by: string; at: number })[], cards: Map<string, CardState> | CardState[]): Benchmark[] {
  const list = Array.isArray(cards) ? cards : [...cards.values()];
  return entries.map((entry) => ({
    entry,
    contracts: list
      .filter((c) => c.from === entry.from && c.to === entry.to)
      .flatMap((c) => {
        const m = cardMatch(entry, c);
        if (!m) return [];
        const inIndexCcy = conv(m.rate, c.ccy, entry.ccy);
        return [{ carrier: c.partyId, cardId: c.id, rate: m.rate, ccy: c.ccy, inIndexCcy, diffPct: gapToMarket(inIndexCcy, entry.value), valid: entry.asOf >= c.validFrom && entry.asOf <= c.validTo, equipment: m.key, ...(m.estimate ? { estimate: m.estimate } : {}), ...(m.anyTruck ? { anyTruck: true } : {}) }];
      })
      .sort((a, b) => a.diffPct - b.diffPct),
  }));
}
