// Stock at risk: what a late shipment means at the receiving end.
//
// A shipment carries order lines (item, quantity, need-by date, receiving site). When the shipment will
// arrive, or did arrive, is set against each line's need-by date, so a delay reads as "these items run
// short at this site from this date" and not only "shipment late". When it arrives is taken, in order of
// preference, from the delivery itself, from the twin's futures (which give a chance of missing the date),
// or from the shipment's predicted ETA.
//
// Order-line OTIF: a line counts as on time when its shipment was delivered on or before the line's
// need-by date, and in full when the quantity received was at least the quantity ordered. In full is
// known only where a receipt was recorded; a line without one is never assumed to be complete.
import type { ShipmentState } from './types';
import type { OrderState } from './orders';
import { primaryMode, type Filter } from './analytics';
import { delayLimitH } from './sla';
import { wilson } from './stats';
import type { FamilyId } from './eventfamily';

const H = 36e5;

export interface PlanLine {
  sku: string;
  description: string;
  qty: number;
  needBy: number; // epoch ms: when the receiving site needs it
  site?: string; // receiving location id; the shipment's destination when not given
  po?: string; // purchase order reference
  lotId?: string; // the lot or batch recorded for this line (#2339); absent means not recorded
}

/** A lot id as recorded, trimmed; undefined when none was given or it cannot be read as one (#2339).
 *  A missing lot is unknown — it is never filled in from the SKU, dates or neighbouring lines. */
export function recordedLotId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const lot = value.trim();
  return lot && lot.length <= 64 && !/[|\n\r]/.test(lot) ? lot : undefined;
}
/** Quantities received against a shipment's lines, as counted at the site. A later record replaces an earlier one. */
export type StockEvent = { type: 'LINES_RECEIVED'; lines: { sku: string; po?: string; qty: number }[]; note?: string };

/** Security-pack family of each StockEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const STOCK_EVENT_FAMILY: Record<StockEvent['type'], FamilyId> = {
  LINES_RECEIVED: 'warehouse',
};

export const lineKey = (l: { sku: string; po?: string }) => `${l.po ?? ''}|${l.sku}`;

/** The order lines a shipment carries: its own, or those of the orders booked onto it. */
export function linesOf(s: ShipmentState, ordersByShipment?: Map<string, OrderState[]>): PlanLine[] {
  if (s.plan.lines?.length) return s.plan.lines;
  const os = ordersByShipment?.get(s.id) ?? [];
  return os.flatMap((o) => o.lines.map((l) => ({ sku: l.sku, description: l.description, qty: l.qty, needBy: o.requiredAt, site: o.destination, po: o.ref, ...(recordedLotId(l.lotId) ? { lotId: recordedLotId(l.lotId) } : {}) })));
}
export function ordersByShipment(orders: Map<string, OrderState>): Map<string, OrderState[]> {
  const m = new Map<string, OrderState[]>();
  for (const o of orders.values()) {
    if (!o.shipmentId || o.status === 'Cancelled') continue;
    const a = m.get(o.shipmentId);
    if (a) a.push(o);
    else m.set(o.shipmentId, [o]);
  }
  return m;
}
/** Quantity received per line, from the latest receipt recorded on the shipment. */
export function receivedOf(s: ShipmentState): Map<string, { qty: number; at: number }> | null {
  let last: { at: number; lines: { sku: string; po?: string; qty: number }[] } | null = null;
  for (const e of s.events) if (e.type === 'LINES_RECEIVED' && (!last || e.recordedAt >= last.at)) last = { at: e.recordedAt, lines: e.lines };
  if (!last) return null;
  const m = new Map<string, { qty: number; at: number }>();
  for (const l of last.lines) { const k = lineKey(l); m.set(k, { qty: (m.get(k)?.qty ?? 0) + l.qty, at: last.at }); }
  return m;
}

// ---------- when it arrives ----------
/** The twin's futures for one shipment: delay at delivery against plan, in hours, at every 5% (21 values). */
export type Forecast = Map<string, number[]>;
export type Basis = 'delivered' | 'twin' | 'eta';
export interface Arrival {
  at: number; // delivered, or the middle of the twin's futures, or the predicted ETA
  basis: Basis;
  grid?: number[];
}
export function arrivalOf(s: ShipmentState, fc?: Forecast): Arrival {
  if (s.actualDelivery) return { at: s.actualDelivery, basis: 'delivered' };
  const g = fc?.get(s.id);
  if (g?.length === 21) return { at: s.plannedEta + g[10] * H, basis: 'twin', grid: g };
  return { at: s.predictedEta, basis: 'eta' };
}
/** The chance, from the twin's futures, that delivery comes after `by`. */
export function chanceAfter(grid: number[], plannedEta: number, by: number): number {
  const x = (by - plannedEta) / H;
  if (x < grid[0]) return 1;
  if (x >= grid[20]) return 0;
  for (let i = 1; i <= 20; i++)
    if (x < grid[i]) {
      const f = grid[i] === grid[i - 1] ? 1 : (x - grid[i - 1]) / (grid[i] - grid[i - 1]);
      return 1 - (i - 1 + f) / 20;
    }
  return 0;
}

// ---------- each line ----------
export type LineState = 'short' | 'at risk' | 'covered' | 'arrived late' | 'arrived on time' | 'unconfirmed';
/**
 * A shipment more than this long past its planned delivery with nothing heard for as long is not read as
 * short: its delivery was most likely never reported, and the site may well have the goods. It is listed
 * apart, as a delivery to confirm.
 */
export const UNCONFIRMED_D = 3;
/** When the carrier last said anything about the freight: an actual or a revised time. Work on exceptions does not count. */
export const lastHeard = (s: ShipmentState) => s.events.reduce((a, e) => (e.type === 'MILESTONE' && e.recordedAt > a ? e.recordedAt : a), s.createdAt);
export const unconfirmed = (s: ShipmentState, now: number) => !s.actualDelivery && now - s.plannedEta > UNCONFIRMED_D * 864e5 && now - lastHeard(s) > UNCONFIRMED_D * 864e5;
/** With the twin: short when it more likely than not arrives after the need-by date, at risk from this chance. */
export const AT_RISK_CHANCE = 0.2;
export interface LineView extends PlanLine {
  key: string;
  sid: string;
  ref: string;
  clientId: string;
  site: string;
  arrival: Arrival;
  gapH: number; // arrival minus need-by: positive is how long the site goes without it
  state: LineState;
  chance?: number; // with the twin: the chance it arrives after its need-by date
  received?: number | null; // quantity counted at the site; null = no receipt recorded yet
}
export function lineViews(s: ShipmentState, fc?: Forecast, ordersByShip?: Map<string, OrderState[]>, now?: number): LineView[] {
  const lines = linesOf(s, ordersByShip);
  if (!lines.length) return [];
  const arrival = arrivalOf(s, fc);
  const quiet = now != null && unconfirmed(s, now);
  const rec = s.actualDelivery ? receivedOf(s) : null;
  const margin = delayLimitH(primaryMode(s)) * H;
  return lines.map((l) => {
    const gapH = (arrival.at - l.needBy) / H;
    let state: LineState;
    let chance: number | undefined;
    if (arrival.basis === 'delivered') state = arrival.at > l.needBy ? 'arrived late' : 'arrived on time';
    else if (quiet) state = 'unconfirmed';
    else if (arrival.basis === 'twin') {
      chance = chanceAfter(arrival.grid!, s.plannedEta, l.needBy);
      state = chance >= 0.5 ? 'short' : chance >= AT_RISK_CHANCE ? 'at risk' : 'covered';
    } else state = arrival.at > l.needBy ? 'short' : arrival.at > l.needBy - margin ? 'at risk' : 'covered';
    const key = lineKey(l);
    return { ...l, key, sid: s.id, ref: s.plan.ref, clientId: s.plan.clientId, site: l.site ?? s.plan.destination, arrival, gapH, state, chance, received: s.actualDelivery ? (rec?.get(key)?.qty ?? null) : undefined };
  });
}

// ---------- across the book ----------
export interface SiteRisk {
  key: string;
  clientId: string;
  site: string;
  lines: LineView[]; // short first, then by need-by date
  short: number;
  atRisk: number;
  units: number; // units on the lines that are short or at risk
  firstNeedBy: number; // the earliest need-by date among them
  worstGapH: number;
  shipments: number;
}
export interface StockAtRisk {
  basis: Basis; // what the arrival times rest on: 'twin' when a forecast was given, else 'eta'
  open: number; // order lines on shipments not yet delivered
  shipmentsWithLines: number;
  shipmentsWithout: number; // undelivered shipments with no order lines recorded
  unconfirmed: LineView[]; // lines on shipments long overdue and silent: delivery to confirm, not counted as short
  lines: LineView[]; // short or at risk, most urgent first
  sites: SiteRisk[]; // most urgent first
}
const urgency = (a: LineView, b: LineView) => (a.state === b.state ? a.needBy - b.needBy : a.state === 'short' ? -1 : b.state === 'short' ? 1 : a.needBy - b.needBy);
export function stockAtRisk(ships: Iterable<ShipmentState>, now: number, fc?: Forecast, ordersByShip?: Map<string, OrderState[]>, client?: string): StockAtRisk {
  let open = 0,
    withLines = 0,
    without = 0;
  const risky: LineView[] = [];
  const quiet: LineView[] = [];
  for (const s of ships) {
    if (s.actualDelivery || (client && s.plan.clientId !== client)) continue;
    const v = lineViews(s, fc, ordersByShip, now);
    if (!v.length) {
      without++;
      continue;
    }
    withLines++;
    open += v.length;
    for (const l of v)
      if (l.state === 'short' || l.state === 'at risk') risky.push(l);
      else if (l.state === 'unconfirmed') quiet.push(l);
  }
  risky.sort(urgency);
  const by = new Map<string, LineView[]>();
  for (const l of risky) {
    const k = `${l.clientId}|${l.site}`;
    const a = by.get(k);
    if (a) a.push(l);
    else by.set(k, [l]);
  }
  const sites: SiteRisk[] = [...by].map(([key, ls]) => ({
    key,
    clientId: ls[0].clientId,
    site: ls[0].site,
    lines: ls,
    short: ls.filter((l) => l.state === 'short').length,
    atRisk: ls.filter((l) => l.state === 'at risk').length,
    units: ls.reduce((a, l) => a + l.qty, 0),
    firstNeedBy: Math.min(...ls.map((l) => l.needBy)),
    worstGapH: Math.max(...ls.map((l) => l.gapH)),
    shipments: new Set(ls.map((l) => l.sid)).size,
  }));
  sites.sort((a, b) => (b.short > 0 ? 1 : 0) - (a.short > 0 ? 1 : 0) || a.firstNeedBy - b.firstNeedBy);
  quiet.sort((a, b) => a.needBy - b.needBy);
  return { basis: fc ? 'twin' : 'eta', open, shipmentsWithLines: withLines, shipmentsWithout: without, unconfirmed: quiet, lines: risky, sites };
}


export type SiteQueue = 'short' | 'at-risk-only' | 'all';
/** The sites in one queue (#1946): a site with a short line, a site with only at-risk lines (none short), or
 *  all sites, using the same short/at-risk counts each site row states. Order is kept. */
export function filterSites<T extends Pick<SiteRisk, 'short' | 'atRisk'>>(sites: T[], queue: SiteQueue): T[] {
  if (queue === 'all') return sites;
  return sites.filter((s) => (queue === 'short' ? s.short > 0 : s.short === 0 && s.atRisk > 0));
}

// ---------- order-line OTIF ----------
export interface Rate {
  k: number;
  n: number;
  rate: number;
  lo: number;
  hi: number;
}
const rate = (k: number, n: number): Rate => {
  const [lo, hi] = wilson(k, n);
  return { k, n, rate: n ? k / n : NaN, lo, hi };
};
export interface LineOtif {
  lines: number; // order lines on shipments delivered in the period
  shipments: number;
  onTime: Rate; // of all lines
  recorded: number; // lines with a receipt recorded
  inFull: Rate; // of the recorded lines
  otif: Rate; // on time and in full, of the recorded lines
  shortUnits: number; // units missing on the recorded lines
  views: LineView[];
}
export function lineOtif(f: Filter, ships: Iterable<ShipmentState>, ordersByShip?: Map<string, OrderState[]>): LineOtif {
  const views: LineView[] = [];
  let shipments = 0;
  for (const s of ships) {
    if (!s.actualDelivery || s.actualDelivery < f.from || s.actualDelivery >= f.to) continue;
    if (f.client && s.plan.clientId !== f.client) continue;
    if (f.mode && !s.modes.includes(f.mode)) continue;
    const v = lineViews(s, undefined, ordersByShip);
    if (v.length) shipments++;
    views.push(...v);
  }
  const rec = views.filter((l) => l.received != null);
  const full = rec.filter((l) => l.received! >= l.qty);
  return {
    lines: views.length,
    shipments,
    onTime: rate(views.filter((l) => l.state === 'arrived on time').length, views.length),
    recorded: rec.length,
    inFull: rate(full.length, rec.length),
    otif: rate(full.filter((l) => l.state === 'arrived on time').length, rec.length),
    shortUnits: rec.reduce((a, l) => a + Math.max(0, l.qty - l.received!), 0),
    views,
  };
}
