// Own market index (#405): the prices transporters asked for or were paid on our own lanes, collected from the
// event log, so the team has a benchmark it owns outright, with no licence and no outside account. Internal:
// never in the client portal, client exports or report packs (rule 11).
//
//   prices      three series, kept apart and never added together (a bid is an offer, an invoice is what was paid):
//                 bid       every carrier's current bid on a lane tender (kernel/rfq.ts), per unit of the lane's basis
//                 quote     every load tender a carrier accepted (kernel/orders.ts), divided by the load's units
//                           (containers or trucks) or, for air, its chargeable weight, as the load builder prices it
//                 invoice   the base freight line of every carrier invoice approved in freight audit, matched to a
//                           leg, scaled as approved like freight spend (kernel/spend.ts) and divided by the leg's
//                           units, or the shipment's weight for air (as the audit counts a per-kg card). Fuel,
//                           extras and every other charge are left out (#387)
//   unit        20ft container, 40ft container (40GP and 40HC), kg (air) or one trip of a named truck type (road).
//               LCL, warehouse storage and anything without a known unit are left out
//   cell        one series, lane (mode, from, to), unit and ISO week (Monday to Sunday, UTC): the median price in
//               INR with its range (`medianRange` from metrics.ts from 6 prices; below that the lowest to highest),
//               the count of prices and of carriers behind it
//   thin        a cell with fewer than 3 prices, or with prices from fewer than 2 carriers, is "too few prices":
//               shown, never used for a comparison
//
// The index reads only the workspace it is given: the kernel filters the log to the current workspace before
// projecting, and `ownIndexFromLog` filters again, so a sandbox price never enters the live index (rule 6).
import type { KernelEvent, Mode, ShipmentState } from './types';
import type { CardState, InvoiceState } from './audit';
import { conv, matchInvoices, projectAudit } from './audit';
import type { Ccy, LoadState } from './orders';
import { projectOrders } from './orders';
import { projectRfqs, type RfqState } from './rfq';
import { benchmark, type Benchmark, type IndexEntry } from './spend';
import { medianRange } from './stats';
import { inWorkspace, type Workspace } from './work';

export type PriceSeries = 'bid' | 'quote' | 'invoice';
export const SERIES: PriceSeries[] = ['bid', 'quote', 'invoice'];
export const SERIES_LABEL: Record<PriceSeries, string> = { bid: 'Tender bids', quote: 'Load tenders accepted', invoice: 'Invoices paid' };
/** the name under which the own index is offered beside typed-in market figures (#398) */
export const OWN_INDEX_SOURCE = 'Own index (team prices)';
export const THIN_MIN_PRICES = 3;
export const THIN_MIN_CARRIERS = 2;
/** the air chargeable weight factor the load builder uses (kg per cubic metre) */
const AIR_KG_PER_CBM = 167;

export interface PricePoint {
  series: PriceSeries;
  mode: Mode;
  from: string;
  to: string;
  unit: string; // '20ft container' | '40ft container' | 'kg' | 'trip: <truck type>'
  carrier: string;
  at: number; // when the price was given or paid
  inr: number; // per unit
  ref: string; // the bid, tender or invoice line it came from
}

/** The unit a price is per, or null when it has none the index groups by. */
export function unitOf(mode: Mode, equipment: string | undefined, basis?: string): string | null {
  if (mode === 'air') return 'kg';
  if (mode === 'ocean') {
    if (basis && basis !== 'container') return null;
    const t = (equipment ?? '').toUpperCase().replace(/\s/g, '');
    if (t.startsWith('20')) return '20ft container';
    if (t.startsWith('40') || t.startsWith('45')) return '40ft container';
    return null; // LCL, or any container type
  }
  if (mode === 'road') {
    if (basis && basis !== 'trip') return null;
    const t = (equipment ?? '').trim();
    return `trip: ${!t || t === '*' ? 'any truck type' : t}`;
  }
  return null;
}
export const unitText = (u: string) => (u.startsWith('trip: ') ? `trip (${u.slice(6)})` : u);

/** ISO week key, e.g. 2026-W51, and the Monday it starts on (00:00 UTC). */
export function isoWeek(t: number): { key: string; start: number } {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7; // Monday 0
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day);
  const thu = new Date(start + 3 * 864e5);
  const y = thu.getUTCFullYear();
  const w = 1 + Math.floor((thu.getTime() - Date.UTC(y, 0, 1)) / (7 * 864e5));
  return { key: `${y}-W${String(w).padStart(2, '0')}`, start };
}

export interface PriceInputs {
  rfqs: Iterable<RfqState>;
  loads: Iterable<LoadState>;
  invoices: Iterable<InvoiceState>;
  shipments: Map<string, ShipmentState>;
}
/** Every price the three series hold, from the projected tenders, loads and audited invoices of one workspace. */
export function collectPrices(x: PriceInputs): PricePoint[] {
  const out: PricePoint[] = [];
  const toInr = (v: number, c: Ccy) => conv(v, c, 'INR');
  for (const r of x.rfqs)
    for (const b of r.bids) {
      const lane = r.lanes.find((l) => l.key === b.laneKey);
      if (!lane || !(b.rate > 0)) continue;
      const unit = unitOf(lane.mode, lane.equipment, lane.basis);
      if (!unit) continue;
      out.push({ series: 'bid', mode: lane.mode, from: lane.from, to: lane.to, unit, carrier: b.partyId, at: b.at, inr: toInr(b.rate, b.ccy), ref: b.id });
    }
  const loadByShipment = new Map<string, LoadState>();
  for (const l of x.loads) {
    if (l.shipmentId) loadByShipment.set(l.shipmentId, l);
    for (const leg of l.legs) {
      const t = leg.tenders.find((y) => y.status === 'accepted');
      if (!t || !(t.rate > 0)) continue;
      const unit = unitOf(leg.mode, l.equipment.type);
      if (!unit) continue;
      const qty = leg.mode === 'air' ? Math.max(l.weightKg, l.volumeCbm * AIR_KG_PER_CBM) : leg.mode === l.equipment.mode ? Math.max(1, l.equipment.count) : 1;
      if (!(qty > 0)) continue;
      out.push({ series: 'quote', mode: leg.mode, from: leg.from, to: leg.to, unit, carrier: t.partyId, at: t.respondedAt ?? t.sentAt, inr: toInr(t.rate, t.ccy) / qty, ref: t.id });
    }
  }
  for (const inv of x.invoices) {
    if (inv.status !== 'Approved' && inv.status !== 'Exported') continue;
    const approved = inv.approvedAmount ?? inv.total;
    const billed = inv.matches.reduce((a, m) => a + m.amount, 0);
    if (!(billed > 0) || !(approved > 0)) continue;
    const k = approved / billed;
    for (const m of inv.matches) {
      if (m.code !== 'BASE' || !m.shipmentId || m.legSeq == null || !(m.amount > 0)) continue;
      const s = x.shipments.get(m.shipmentId);
      const leg = s?.plan.legs.find((l) => l.seq === m.legSeq);
      if (!s || !leg) continue;
      const load = loadByShipment.get(s.id);
      const eq = String(leg.details.equipment ?? load?.equipment.type ?? (leg.mode === 'ocean' ? '40HC' : ''));
      const unit = unitOf(leg.mode, eq);
      if (!unit) continue;
      const qty = leg.mode === 'air' ? s.plan.weightKg : load && load.equipment.mode === leg.mode ? Math.max(1, load.equipment.count) : 1;
      if (!(qty > 0)) continue;
      out.push({ series: 'invoice', mode: leg.mode, from: leg.from, to: leg.to, unit, carrier: inv.partyId, at: inv.date, inr: toInr(m.amount * k, inv.ccy as Ccy) / qty, ref: `${inv.id}:${m.n}` });
    }
  }
  return out;
}

export interface IndexCell {
  series: PriceSeries;
  mode: Mode;
  from: string;
  to: string;
  lane: string; // mode|from|to
  unit: string;
  week: string;
  weekStart: number;
  n: number;
  carriers: number;
  median: number; // INR per unit
  lo: number;
  hi: number;
  /** the range is the median's (6 prices or more) or the lowest to highest */
  rangeKind: 'median' | 'spread';
  thin: boolean;
}
const medianOf = (s: number[]) => (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2);
export const isThin = (n: number, carriers: number) => n < THIN_MIN_PRICES || carriers < THIN_MIN_CARRIERS;

export interface Period {
  from: number;
  to: number;
}
/** Weekly cells per series, lane and unit; prices outside the period are left out. Newest week first. */
export function ownIndex(points: PricePoint[], period?: Period): IndexCell[] {
  const groups = new Map<string, PricePoint[]>();
  for (const p of points) {
    if (!(p.inr > 0) || !Number.isFinite(p.inr)) continue;
    if (period && (p.at < period.from || p.at >= period.to)) continue;
    const k = `${p.series}§${p.mode}|${p.from}|${p.to}§${p.unit}§${isoWeek(p.at).key}`;
    const g = groups.get(k);
    if (g) g.push(p);
    else groups.set(k, [p]);
  }
  const out: IndexCell[] = [];
  for (const [k, g] of groups) {
    const [series, lane, unit, week] = k.split('§');
    const s = g.map((p) => p.inr).sort((a, b) => a - b);
    const carriers = new Set(g.map((p) => p.carrier)).size;
    const r = medianRange(s);
    out.push({
      series: series as PriceSeries,
      mode: g[0].mode,
      from: g[0].from,
      to: g[0].to,
      lane,
      unit,
      week,
      weekStart: isoWeek(g[0].at).start,
      n: s.length,
      carriers,
      median: medianOf(s),
      lo: r ? r[0] : s[0],
      hi: r ? r[1] : s[s.length - 1],
      rangeKind: r ? 'median' : 'spread',
      thin: isThin(s.length, carriers),
    });
  }
  return out.sort((a, b) => b.weekStart - a.weekStart || a.lane.localeCompare(b.lane) || a.unit.localeCompare(b.unit) || SERIES.indexOf(a.series) - SERIES.indexOf(b.series));
}

export type IndexRowQueue = 'attention' | 'thin' | 'usable' | 'all';
/** Lane-week rows by queue (#2048), over the series currently shown: needs attention is a week with no usable
 * series, too few prices is a week with a thin series, usable is a week with a series that is not thin. Needs
 * attention and usable partition the rows; a week can be both too few prices and usable. The thin fact each
 * cell states is the only meaning used, so the filter and the rows never disagree. */
export function filterIndexRows<T extends { by: Partial<Record<PriceSeries, IndexCell>> }>(rows: readonly T[], queue: IndexRowQueue, series: readonly PriceSeries[] = SERIES): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((r) => {
    const cells = series.map((s) => r.by[s]).filter((c): c is IndexCell => !!c);
    if (queue === 'thin') return cells.some((c) => c.thin);
    const usable = cells.some((c) => !c.thin);
    return queue === 'usable' ? usable : !usable;
  });
}

/** The prices of one workspace's log, filtered here as well as by the kernel, so the live index holds live prices only. */
export function pricesFromLog(events: KernelEvent[], ws: Workspace, shipments: Map<string, ShipmentState>, now: number): PricePoint[] {
  const evs = events.filter((e) => inWorkspace(e, ws));
  const ord = projectOrders(evs, shipments, now);
  const audit = matchInvoices(projectAudit(evs, shipments, ord.loads));
  return collectPrices({ rfqs: projectRfqs(evs).values(), loads: ord.loads.values(), invoices: audit.invoices, shipments });
}
export const ownIndexFromLog = (events: KernelEvent[], ws: Workspace, shipments: Map<string, ShipmentState>, now: number, period?: Period) =>
  ownIndex(pricesFromLog(events, ws, shipments, now), period);

/** For comparisons: per series, lane and unit, the newest week that is not thin. Thin cells are never offered. */
export function latestUsable(cells: IndexCell[], series?: PriceSeries): IndexCell[] {
  const seen = new Map<string, IndexCell>();
  for (const c of cells) {
    if (c.thin || (series && c.series !== series)) continue;
    const k = `${c.series}§${c.lane}§${c.unit}`;
    const had = seen.get(k);
    if (!had || c.weekStart > had.weekStart) seen.set(k, c);
  }
  return [...seen.values()];
}

const ENTRY_UNIT: Record<string, IndexEntry['unit'] | undefined> = { '20ft container': '20ft container', '40ft container': '40ft container', kg: 'kg' };
/**
 * The own index as market figures, in the shape `benchmark()` (kernel/spend.ts, #206) compares with rate cards,
 * named `OWN_INDEX_SOURCE`. Only units a typed-in figure has today (containers and kg) go through; road trips by
 * truck type wait for #398's road units. Each figure is dated the Monday of its week.
 */
export function asIndexEntries(cells: IndexCell[], now: number): (IndexEntry & { by: string; at: number })[] {
  return cells.flatMap((c) => {
    const unit = ENTRY_UNIT[c.unit];
    if (!unit || c.thin) return [];
    return [{ ref: `own:${c.series}:${c.lane}:${c.unit}:${c.week}`, source: OWN_INDEX_SOURCE, indexLane: `${SERIES_LABEL[c.series]}, week ${c.week}, median of ${c.n} prices from ${c.carriers} carriers`, from: c.from, to: c.to, value: c.median, ccy: 'INR' as Ccy, unit, ...(c.mode === 'ocean' || c.mode === 'air' || c.mode === 'road' ? { mode: c.mode } : {}), asOf: c.weekStart, by: 'own index', at: now }];
  });
}
/** Contracted rates against the own index, through the one comparison there is (`benchmark`). */
export function compareWithCards(cells: IndexCell[], cards: Map<string, CardState> | CardState[], now: number, series?: PriceSeries): Benchmark[] {
  return benchmark(asIndexEntries(latestUsable(cells, series), now), cards).filter((b) => b.contracts.length);
}
