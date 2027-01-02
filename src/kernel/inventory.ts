// Inventory across sites (#127): what is held where, how long it lasts, what is on its way, and what to move.
//
//   position      per item and site: the latest count, plus receipts and less dispatches recorded after it.
//                 Receipts are the quantities counted in on delivered shipments (stock.ts LINES_RECEIVED) and
//                 receipts recorded here; dispatches are recorded here. With no count on record the position
//                 rests on movements alone and says so; a negative position asks for a recount
//   daily use     dispatches over the last whole weeks on record (up to four), per day, with the slowest and
//                 fastest of those weeks as the range. Under a week of history gives no rate
//   days of cover on hand divided by daily use, with the range the weekly rates give. Measured
//   inbound       order lines on shipments not yet delivered, each with when it should arrive: the middle of
//                 the twin's futures and its 10% to 90% range where the twin has run, the predicted ETA
//                 otherwise. Lines delivered with no receipt recorded are listed apart and not counted as stock
//   cover with    the days until the item first runs out if dispatches continue at the recent rate and
//   inbound       each inbound line lands at the middle of its range; and the same if each lands at the late
//                 end. An estimate, capped at 90 days
//   suggestions   where cover with inbound is under 14 days: move stock from a site in the same country holding
//                 more than 30 days of its own use (a transfer), and order the rest (a replenishment), to
//                 reach 30 days, or to last until what is on its way lands where that is the larger need. A
//                 person approves each; approving records the instruction and nothing is ordered or moved
//                 from the page. An approved action counts as on order until it is recorded as moved
//   capacity      units held against the units a site can hold (entered), with what is booked to arrive in
//                 14 days and what would leave at the recent rate shown beside it, never added in
import type { ShipmentState } from './types';
import type { OrderState } from './orders';
import { lineKey, linesOf, receivedOf } from './stock';
import { LOC } from './ref';
import { HORIZON_D, MIN_COVER_D, TARGET_COVER_D, TARGET_COVER_DEFAULT, pkey, runOut, shortBy, type Inventory, type InventoryEvent, type Position, type StockAction } from './inventoryseam';
export { CAPACITY_WINDOW_D, HORIZON_D, INVENTORY_EVENT_FAMILY, MIN_COVER_D, TARGET_COVER_D, projectInventory, runOut, shortBy, type Inbound, type Inventory, type InventoryEvent, type OpenAction, type Position, type SiteCapacity, type StockAction } from './inventoryseam';

const D = 864e5;
const H = 36e5;

/** The queues the Stock by site positions list can be filtered to (#1868): needs attention is a
 *  recount, out of stock or under the minimum cover; covered and no-rate-yet are the rest, in the
 *  same state meanings each row shows. Filtering changes only what is shown; it never counts,
 *  moves, orders or approves stock. */
export type StockQueue = 'attention' | 'recount' | 'short' | 'covered' | 'no-rate' | 'all';
export function filterStockPositions<T extends Pick<Position, 'state'>>(positions: readonly T[], queue: StockQueue): T[] {
  if (queue === 'all') return [...positions];
  if (queue === 'attention') return positions.filter((p) => p.state === 'recount' || p.state === 'out' || p.state === 'low');
  if (queue === 'short') return positions.filter((p) => p.state === 'out' || p.state === 'low');
  if (queue === 'covered') return positions.filter((p) => p.state === 'ok');
  if (queue === 'no-rate') return positions.filter((p) => p.state === 'no rate');
  return positions.filter((p) => p.state === 'recount');
}

/** The fixed rule: what to move or order so that every item under 14 days of cover (a setting) reaches 30 (a setting), stock already held elsewhere first. Weighing by cost is in transfercost.ts (#421). */
export function suggest(inv: Inventory, now: number, cfg: { minCoverD: number; targetCoverD: number } = { minCoverD: MIN_COVER_D, targetCoverD: TARGET_COVER_D }): StockAction[] {
  const { minCoverD: MIN_COVER_D, targetCoverD: TARGET_COVER_D } = cfg; // kept as settings (#421)
  const out: StockAction[] = [];
  const day = new Date(now).toISOString().slice(0, 10); // an idea keeps its id for the day, so approving it twice is refused
  const spare = spareStock(inv.positions, TARGET_COVER_D);
  for (const p of inv.positions) {
    if (p.daily == null || p.daily <= 0 || p.outInD == null || p.outInD >= MIN_COVER_D || p.state === 'recount') continue;
    const within = p.inbound.filter((x) => (x.at - now) / D <= TARGET_COVER_D).reduce((a, x) => a + x.qty, 0);
    // enough to reach 30 days of cover, or, where plenty is coming but too late, enough to last until it lands
    const toTarget = Math.ceil(p.daily * TARGET_COVER_D - Math.max(0, p.onHand - p.reserved) - within - p.onOrder);
    const bridge = shortBy(p.onHand - p.reserved, p.daily, p.inbound, now, MIN_COVER_D) - p.onOrder;
    let need = Math.max(toTarget, bridge);
    if (need <= 0) continue;
    const why = `${p.outInD < 1 ? 'Runs out within a day' : `Runs out in ${Math.floor(p.outInD)} day${Math.floor(p.outInD) === 1 ? '' : 's'}`} at ${p.daily.toFixed(1)} a day, counting what is on its way; ${toTarget >= bridge ? `this reaches ${TARGET_COVER_D} days of cover` : 'this lasts until what is on its way lands'}`;
    const country = LOC[p.site]?.country;
    const sources = inv.positions.filter((q) => q.sku === p.sku && q.site !== p.site && (spare.get(q.key) ?? 0) > 0 && (!country || !LOC[q.site]?.country || LOC[q.site].country === country)).sort((a, b) => (spare.get(b.key) ?? 0) - (spare.get(a.key) ?? 0));
    for (const q of sources) {
      if (need <= 0) break;
      const qty = Math.min(need, spare.get(q.key)!);
      spare.set(q.key, spare.get(q.key)! - qty);
      need -= qty;
      out.push({ id: `tr:${p.sku}:${q.site}:${p.site}:${day}`, kind: 'transfer', sku: p.sku, from: q.site, to: p.site, qty, why: `${why}; the sending site holds more than ${TARGET_COVER_D} days of its own use` });
    }
    if (need > 0) out.push({ id: `rp:${p.sku}:${p.site}:${day}`, kind: 'replenish', sku: p.sku, to: p.site, qty: need, why: `${why}${sources.length ? '; other sites cannot spare the rest' : '; no other site can spare it'}` });
  }
  return out;
}

/** Why an action cannot be approved as it stands. */
export function actionErrors(inv: Inventory, a: StockAction): string[] {
  const err: string[] = [];
  if (!(a.qty > 0)) err.push('The quantity must be more than zero.');
  if (inv.actions.some((x) => x.id === a.id)) err.push('This has already been approved.');
  if (a.kind === 'transfer') {
    const src = inv.positions.find((p) => p.site === a.from && p.sku === a.sku);
    const free = src ? src.onHand - src.reserved : 0;
    if (!src || a.qty > free) err.push(`${a.from} has ${Math.max(0, Math.floor(free))} units free of ${a.sku}, fewer than the ${a.qty} to move.`);
  }
  return err;
}

// ---------- sample stock for the sandbox ----------
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/**
 * Made-up stock records for practice: a count five weeks ago for every item and site on the shipments' order
 * lines, dispatches since, and a capacity per site. Sandbox only; the caller gates it and the events say `sample`.
 */
export function sampleStock(ships: Iterable<ShipmentState>, now: number, seed = 7, ordersByShip?: Map<string, OrderState[]>): InventoryEvent[] {
  const r = rng(seed);
  const keys = new Map<string, { site: string; sku: string; description: string; qty: number; got: number }>();
  for (const s of ships) {
    const got = s.actualDelivery ? receivedOf(s) : null;
    for (const l of linesOf(s, ordersByShip)) {
      const site = l.site ?? s.plan.destination;
      const k = pkey(site, l.sku);
      const cur = keys.get(k) ?? { site, sku: l.sku, description: l.description, qty: 0, got: 0 };
      cur.qty = Math.max(cur.qty, l.qty);
      const rec = got?.get(lineKey(l));
      if (rec && rec.at > now - 35 * D) cur.got += rec.qty;
      keys.set(k, cur);
    }
  }
  const at = now - 35 * D;
  const counts: Extract<InventoryEvent, { type: 'STOCK_COUNTED' }>['counts'] = [];
  const moves: Extract<InventoryEvent, { type: 'STOCK_MOVED' }>['moves'] = [];
  const perSite = new Map<string, number>();
  let i = 0;
  for (const x of [...keys.values()].sort((a, b) => pkey(a.site, a.sku).localeCompare(pkey(b.site, b.sku)))) {
    // one item in five is slow-moving and well stocked (something to transfer); one in five is running low
    const kind = i++ % 5;
    const base = Math.max(2, Math.round((x.got / 35) * (0.9 + r() * 0.5) + x.qty / (18 + r() * 20)));
    const daily = kind === 0 ? Math.max(1, Math.round(base / 2)) : base;
    let out = 0;
    for (let d = 34; d >= 0; d -= 2) {
      const qty = Math.max(1, Math.round(daily * 2 * (0.6 + r() * 0.8)));
      out += qty;
      moves.push({ site: x.site, sku: x.sku, qty, at: now - d * D - Math.floor(r() * 6 * H) });
    }
    // the count five weeks ago is set so that today's position is this many days of use
    const coverD = kind === 0 ? 150 + r() * 60 : kind === 1 ? 2 + r() * 4 : 14 + r() * 26;
    const opening = Math.max(0, out - x.got) + Math.round(daily * coverD);
    counts.push({ site: x.site, sku: x.sku, qty: opening, description: x.description });
    perSite.set(x.site, (perSite.get(x.site) ?? 0) + opening + x.got);
  }
  if (!counts.length) return [];
  return [
    { type: 'STOCK_COUNTED', at, counts, note: 'Sample count for practice', sample: true },
    { type: 'STOCK_MOVED', kind: 'dispatch', moves, note: 'Sample dispatches for practice', sample: true },
    { type: 'SITE_CAPACITY_SET', caps: [...perSite].map(([site, n], j) => ({ site, units: Math.round((n * (j % 3 === 0 ? 0.85 : 1.4)) / 50) * 50 + 50 })), sample: true },
  ];
}

function spareStock(positions: readonly Position[], TARGET_COVER_D = TARGET_COVER_DEFAULT) {
  // what each possible source can spare: beyond 30 days of its own use and anything already promised
  const spare = new Map<string, number>();
  for (const p of positions) {
    if (p.noCount || p.onHand <= 0 || p.daily == null || p.weeks < 4) continue; // a source needs a count and four weeks of history
    const s = Math.floor(p.onHand - p.reserved - p.daily * TARGET_COVER_D);
    if (s > 0 && (p.outInD ?? HORIZON_D) >= TARGET_COVER_D) spare.set(p.key, s);
  }
  return spare;
}

/** Shift just one shipment. Compare the peak deficit through its delayed arrival,
 * leaving unrelated inbound, reservations and the selected shipment's lines intact. */
export function shipmentImpact(positions: readonly Position[], sid: string, hours: number, now: number) {
  if (!sid || !Number.isFinite(hours) || hours < 0 || hours > HORIZON_D * 24) return [];
  const affected = positions.filter((p) => p.inbound.some((a) => a.sid === sid));
  const other = positions.filter((p) => !affected.includes(p) && p.state !== 'recount');
  const spare = spareStock(other);
  return affected.map((p) => {
    const shifted = p.inbound.map((a) => a.sid === sid ? { ...a, at: a.at + hours * H } : a);
    const lines = shifted.filter((a) => a.sid === sid);
    const end = Math.min(HORIZON_D, Math.max(...lines.map((a) => (a.at - now) / D)));
    const sources = other.filter((q) => q.sku === p.sku && q.site !== p.site && spare.has(q.key))
      .map((q) => ({ site: q.site, units: spare.get(q.key)! }))
      .sort((a, b) => b.units - a.units || a.site.localeCompare(b.site));
    if (p.noCount || p.state === 'recount' || p.daily == null || p.daily <= 0 || p.outInD == null)
      return { p, lines, impact: null };
    const free = Math.max(0, p.onHand - p.reserved);
    const after = runOut(free, p.daily, shifted, now);
    const beforeGap = shortBy(free, p.daily, p.inbound, now, end);
    const gap = shortBy(free, p.daily, shifted, now, end);
    return { p, lines, impact: { before: p.outInD, after, beforeGap, gap, sources, end } };
  }).sort((a, b) => (a.impact?.after ?? Infinity) - (b.impact?.after ?? Infinity));
}
