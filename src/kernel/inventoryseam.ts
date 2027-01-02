// Stock positions as the kernel reads them (#2123): the stock types, the event family and
// the position projection, moved unchanged from inventory.ts so the move/order suggestions,
// the approval check, the sample stock and the shipment-impact walk there stay off the first
// screen. inventory.ts re-exports these, so its screens and tests are unchanged; do not
// import inventory.ts statically from anything the entry reaches.
import type { KernelEvent, ShipmentState } from './types';
import type { OrderState } from './orders';
import { arrivalOf, lineKey, linesOf, receivedOf, unconfirmed, type Forecast } from './stock';
import type { FamilyId } from './eventfamily';

const D = 864e5;
const H = 36e5;
export const MIN_COVER_D = 14;
export const TARGET_COVER_D = 30;
export const TARGET_COVER_DEFAULT = TARGET_COVER_D;
export const HORIZON_D = 90;
export const CAPACITY_WINDOW_D = 14;

export interface StockAction {
  id: string;
  kind: 'transfer' | 'replenish';
  sku: string;
  from?: string; // the site stock leaves, for a transfer
  to: string;
  qty: number;
  why: string;
}
export type InventoryEvent =
  | { type: 'STOCK_COUNTED'; at: number; counts: { site: string; sku: string; qty: number; description?: string }[]; note?: string; sample?: boolean }
  | { type: 'STOCK_MOVED'; kind: 'dispatch' | 'receipt'; moves: { site: string; sku: string; qty: number; at: number }[]; ref?: string; note?: string; sample?: boolean }
  | { type: 'SITE_CAPACITY_SET'; caps: { site: string; units: number | null }[]; sample?: boolean }
  | { type: 'STOCK_ACTION_APPROVED'; action: StockAction }
  | { type: 'STOCK_ACTION_CLOSED'; actionId: string; outcome: 'moved' | 'cancelled' };

/** Security-pack family of each InventoryEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const INVENTORY_EVENT_FAMILY: Record<InventoryEvent['type'], FamilyId> = {
  STOCK_COUNTED: 'warehouse',
  STOCK_MOVED: 'warehouse',
  SITE_CAPACITY_SET: 'warehouse',
  STOCK_ACTION_APPROVED: 'warehouse',
  STOCK_ACTION_CLOSED: 'warehouse',
};

export interface Inbound {
  po?: string;
  needBy?: number;
  sid: string;
  ref: string;
  qty: number;
  at: number; // middle
  lo?: number; // 10% and 90% of the twin's futures
  hi?: number;
  basis: 'twin' | 'eta';
}
export interface Position {
  key: string;
  site: string;
  sku: string;
  description: string;
  onHand: number;
  countedAt?: number;
  /** nothing counted: the figure is movements only */
  noCount: boolean;
  received: number; // since the count
  dispatched: number;
  daily?: number; // units per day
  dailyLo?: number;
  dailyHi?: number;
  weeks: number; // whole weeks the rate rests on
  coverD?: number;
  coverLoD?: number;
  coverHiD?: number;
  inbound: Inbound[];
  inboundQty: number;
  /** approved actions not yet recorded as moved */
  onOrder: number;
  reserved: number; // approved transfers out, not yet moved
  awaitingReceipt: number; // delivered, no receipt recorded: not counted as stock
  /** days until it first runs out, counting inbound at the middle of its range; HORIZON_D when it does not within the horizon */
  outInD?: number;
  outInLateD?: number;
  state: 'recount' | 'out' | 'low' | 'ok' | 'no rate';
}

export interface OpenAction extends StockAction {
  by: string;
  at: number;
}
export interface SiteCapacity {
  site: string;
  units?: number;
  used: number;
  arriving: number; // booked to arrive within the window (middle of the range)
  leaving?: number; // at the recent rate, an estimate
  /** what is held and what is booked to arrive do not fit together */
  tight: boolean;
}
export interface Inventory {
  positions: Position[];
  actions: OpenAction[];
  sites: SiteCapacity[];
  hasSample: boolean;
}

type Ev<T extends InventoryEvent['type']> = Extract<KernelEvent, { type: T }>;
export const pkey = (site: string, sku: string) => `${site}|${sku}`;
const okQty = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e9;

/** Days until stock first runs out at `daily` use, with arrivals landing at the given times; HORIZON_D if it lasts. */
// Arrivals already in time order (a position's inbound list is) are read as they stand (#1472)
const byArrival = (arrivals: { at: number; qty: number }[]) => {
  for (let i = 1; i < arrivals.length; i++) if (arrivals[i].at < arrivals[i - 1].at) return [...arrivals].sort((x, y) => x.at - y.at);
  return arrivals;
};

export function runOut(onHand: number, daily: number, arrivals: { at: number; qty: number }[], now: number): number {
  if (daily <= 0) return HORIZON_D;
  let s = Math.max(0, onHand),
    t = 0; // days from now
  for (const a of byArrival(arrivals)) {
    const d = Math.max(0, (a.at - now) / D);
    if (d >= HORIZON_D) break;
    if (s - daily * (d - t) < 0) return t + s / daily;
    s -= daily * (d - t);
    t = d;
    s += a.qty;
  }
  return Math.min(HORIZON_D, t + s / daily);
}

/** The most by which stock falls short at any moment in the next `days`, at `daily` use with arrivals at the given times. */
export function shortBy(onHand: number, daily: number, arrivals: { at: number; qty: number }[], now: number, days: number): number {
  let worst = 0,
    got = 0;
  const check = (d: number) => (worst = Math.max(worst, daily * d - Math.max(0, onHand) - got));
  for (const a of byArrival(arrivals)) {
    const d = Math.max(0, (a.at - now) / D);
    if (d >= days) break;
    check(d);
    got += a.qty;
  }
  check(days);
  return Math.max(0, Math.ceil(worst));
}

export function projectInventory(events: KernelEvent[], ships: Iterable<ShipmentState>, now: number, fc?: Forecast, ordersByShip?: Map<string, OrderState[]>): Inventory {
  const counts = new Map<string, { at: number; qty: number }>();
  const desc = new Map<string, string>();
  type Move = { qty: number; at: number; kind: 'dispatch' | 'receipt' };
  const movesByKey = new Map<string, Move[]>(); // grouped as found (#1472): filtering every move per position is quadratic in the book
  const addMove = (key: string, m: Move) => { const a = movesByKey.get(key); if (a) a.push(m); else movesByKey.set(key, [m]); };
  const caps = new Map<string, number>();
  const actions = new Map<string, OpenAction>();
  const earliest = new Map<string, number>(); // the first count on record, for how far back the history goes
  const parts = new Map<string, { site: string; sku: string }>();
  const keyOf = new Map<string, Map<string, string>>(); // site -> sku -> position key, built once per pair (#1472)
  let hasSample = false;
  const touch = (site: string, sku: string, d?: string) => {
    let bySku = keyOf.get(site);
    if (!bySku) keyOf.set(site, (bySku = new Map()));
    let k = bySku.get(sku);
    if (!k) {
      k = pkey(site, sku);
      bySku.set(sku, k);
      parts.set(k, { site, sku });
    }
    if (d && !desc.has(sku)) desc.set(sku, d);
    return k;
  };
  for (const e of events) {
    if (e.type === 'STOCK_COUNTED') {
      const c = e as Ev<'STOCK_COUNTED'>;
      if (c.sample) hasSample = true;
      for (const x of c.counts ?? []) {
        if (!x?.site || !x.sku || !okQty(x.qty)) continue;
        const k = touch(x.site, x.sku, x.description);
        const cur = counts.get(k);
        if (!cur || c.at >= cur.at) counts.set(k, { at: c.at, qty: x.qty });
        if (Number.isFinite(c.at)) earliest.set(k, Math.min(earliest.get(k) ?? Infinity, c.at));
      }
    } else if (e.type === 'STOCK_MOVED') {
      const m = e as Ev<'STOCK_MOVED'>;
      if (m.sample) hasSample = true;
      for (const x of m.moves ?? []) if (x?.site && x.sku && okQty(x.qty) && x.qty > 0 && Number.isFinite(x.at)) addMove(touch(x.site, x.sku), { qty: x.qty, at: x.at, kind: m.kind === 'receipt' ? 'receipt' : 'dispatch' });
    } else if (e.type === 'SITE_CAPACITY_SET') {
      for (const x of (e as Ev<'SITE_CAPACITY_SET'>).caps ?? []) {
        if (!x?.site) continue;
        if (x.units == null) caps.delete(x.site);
        else if (okQty(x.units) && x.units > 0) caps.set(x.site, x.units);
      }
    } else if (e.type === 'STOCK_ACTION_APPROVED') {
      const a = (e as Ev<'STOCK_ACTION_APPROVED'>).action;
      if (a?.id && a.sku && a.to && okQty(a.qty) && a.qty > 0 && (a.kind === 'replenish' || (a.kind === 'transfer' && a.from && a.from !== a.to)) && !actions.has(a.id)) actions.set(a.id, { ...a, by: e.actor, at: e.recordedAt });
    } else if (e.type === 'STOCK_ACTION_CLOSED') actions.delete((e as Ev<'STOCK_ACTION_CLOSED'>).actionId);
  }
  // receipts counted in on delivered shipments, inbound on open ones
  const inbound = new Map<string, Inbound[]>();
  const awaiting = new Map<string, number>();
  for (const s of ships) {
    const lines = linesOf(s, ordersByShip);
    if (!lines.length) continue;
    if (s.actualDelivery) {
      // the latest receipt record, matched line by line (#1472): building receivedOf's map for
      // every delivered shipment dominated at 10,000. The map stays for many lines, and where a
      // PO or SKU holds the line-key separator, so line keys can collide as they did before
      type Receipt = { recordedAt: number; lines: { sku: string; po?: string; qty: number }[] };
      let last: Receipt | null = null;
      for (const e of s.events) if (e.type === 'LINES_RECEIVED' && (!last || e.recordedAt >= last.recordedAt)) last = e as unknown as Receipt;
      const bar = (x: { sku: string; po?: string }) => x.sku.includes('|') || !!x.po?.includes('|');
      const got = last && (lines.length * last.lines.length > 256 || lines.some(bar) || last.lines.some(bar)) ? receivedOf(s) : null;
      for (const l of lines) {
        const k = touch(l.site ?? s.plan.destination, l.sku, l.description);
        if (!last) awaiting.set(k, (awaiting.get(k) ?? 0) + l.qty);
        else if (got) {
          const r = got.get(lineKey(l));
          if (r && r.qty > 0) addMove(k, { qty: r.qty, at: r.at, kind: 'receipt' });
        } else {
          let qty = 0,
            found = false;
          for (const r of last.lines)
            if (r.sku === l.sku && (r.po ?? '') === (l.po ?? '')) {
              qty += r.qty;
              found = true;
            }
          if (found && qty > 0) addMove(k, { qty, at: last.recordedAt, kind: 'receipt' });
        }
      }
    } else if (!unconfirmed(s, now)) {
      const a = arrivalOf(s, fc);
      for (const l of lines) {
        const k = touch(l.site ?? s.plan.destination, l.sku, l.description);
        const row: Inbound = { po: l.po, needBy: l.needBy, sid: s.id, ref: s.plan.ref, qty: l.qty, at: Math.max(now, a.at), basis: a.basis === 'twin' ? 'twin' : 'eta' };
        if (a.grid) {
          row.lo = Math.max(now, s.plannedEta + a.grid[2] * H);
          row.hi = Math.max(now, s.plannedEta + a.grid[18] * H);
        }
        const list = inbound.get(k);
        if (list) list.push(row);
        else inbound.set(k, [row]);
      }
    }
  }
  for (const a of actions.values()) {
    touch(a.to, a.sku);
    if (a.from) touch(a.from, a.sku);
  }
  const open = [...actions.values()];
  const onOrderBy = new Map<string, number>(), reservedBy = new Map<string, number>();
  for (const a of open) {
    onOrderBy.set(pkey(a.to, a.sku), (onOrderBy.get(pkey(a.to, a.sku)) ?? 0) + a.qty);
    if (a.from) reservedBy.set(pkey(a.from, a.sku), (reservedBy.get(pkey(a.from, a.sku)) ?? 0) + a.qty);
  }
  const positions: Position[] = [];
  for (const [k, { site, sku }] of parts) {
    const c = counts.get(k);
    const since = c?.at ?? -Infinity;
    let received = 0,
      dispatched = 0,
      first = earliest.get(k) ?? Infinity;
    const mine = movesByKey.get(k) ?? [];
    const weekly = [0, 0, 0, 0]; // dispatches in each of the last four whole weeks, read in the same scan (#1472)
    for (const m of mine) {
      first = Math.min(first, m.at);
      if (m.kind === 'dispatch' && m.at <= now) {
        const i = Math.floor((now - m.at) / (7 * D));
        if (i < 4) weekly[i] += m.qty;
      }
      if (m.at <= since || m.at > now) continue;
      if (m.kind === 'receipt') received += m.qty;
      else dispatched += m.qty;
    }
    const onHand = (c?.qty ?? 0) + received - dispatched;
    // the rate: whole weeks back from now, up to four, as far as the record goes
    const weeks = Math.min(4, Math.floor((now - first) / (7 * D)));
    let daily: number | undefined, dailyLo: number | undefined, dailyHi: number | undefined;
    if (weeks >= 1) {
      let total = 0,
        lo = Infinity,
        hi = -Infinity;
      for (let i = 0; i < weeks; i++) {
        total += weekly[i];
        lo = Math.min(lo, weekly[i]);
        hi = Math.max(hi, weekly[i]);
      }
      daily = total / (7 * weeks);
      if (weeks >= 2) (dailyLo = lo / 7), (dailyHi = hi / 7);
    }
    const inb = (inbound.get(k) ?? []).sort((a, b) => a.at - b.at);
    const onOrder = onOrderBy.get(k) ?? 0;
    const reserved = reservedBy.get(k) ?? 0;
    const p: Position = { key: k, site, sku, description: desc.get(sku) ?? '', onHand, countedAt: c?.at, noCount: !c, received, dispatched, daily, dailyLo, dailyHi, weeks: Math.max(0, weeks), inbound: inb, inboundQty: inb.reduce((a, x) => a + x.qty, 0), onOrder, reserved, awaitingReceipt: awaiting.get(k) ?? 0, state: 'no rate' };
    if (onHand < 0) p.state = 'recount';
    else if (daily != null && daily > 0) {
      p.coverD = onHand / daily;
      if (dailyHi != null && dailyHi > 0) p.coverLoD = onHand / dailyHi;
      if (dailyLo != null && dailyLo > 0) p.coverHiD = onHand / dailyLo;
      const free = Math.max(0, onHand - reserved);
      p.outInD = runOut(free, daily, inb, now);
      p.outInLateD = runOut(
        free,
        daily,
        inb.map((x) => ({ at: x.hi ?? x.at, qty: x.qty })),
        now,
      );
      p.state = onHand === 0 ? 'out' : p.outInD < MIN_COVER_D ? 'low' : 'ok';
    } else if (daily === 0) p.state = 'ok';
    positions.push(p);
  }
  const rank = { recount: 0, out: 1, low: 2, 'no rate': 3, ok: 4 } as const;
  positions.sort((a, b) => rank[a.state] - rank[b.state] || (a.outInD ?? 999) - (b.outInD ?? 999) || a.site.localeCompare(b.site) || a.sku.localeCompare(b.sku));
  const siteIds = new Set([...positions.map((p) => p.site), ...caps.keys()]);
  const sites: SiteCapacity[] = [...siteIds].sort().map((site) => {
    const ps = positions.filter((p) => p.site === site);
    const used = ps.reduce((a, p) => a + Math.max(0, p.onHand), 0);
    const arriving = ps.reduce((a, p) => a + p.inbound.filter((x) => x.at <= now + CAPACITY_WINDOW_D * D).reduce((b, x) => b + x.qty, 0), 0);
    const rated = ps.filter((p) => p.daily != null);
    const leaving = rated.length ? Math.round(rated.reduce((a, p) => a + Math.min(Math.max(0, p.onHand), p.daily! * CAPACITY_WINDOW_D), 0)) : undefined;
    const units = caps.get(site);
    return { site, units, used, arriving, leaving, tight: units != null && used + arriving > units };
  });
  return { positions, actions: [...actions.values()].sort((a, b) => b.at - a.at), sites, hasSample };
}
