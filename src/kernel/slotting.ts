// Slotting (#175): where each item should sit in a site's racks, from how often it is picked and what it is
// ordered with.
//
//   locations   every bay of the site's layout (whtwin.ts) at two levels: the floor, and an upper level that
//               takes items up to 20 kg a unit; an item whose weight is not known stays on the floor. One item per location. Walking distance from the dock as in the
//               twin; both levels of a bay share it
//   picks       picks a day per item at the site: its recent rate of dispatch (#127) at 12 units an order line
//               (the twin's assumption); items ordered together: pairs of items on the same order to the site
//               over the last 90 days
//   current     the slotting recorded for the site; with none recorded, items in item-code order from the
//               nearest location, which the screen says
//   proposal    items by picks a day, busiest to the nearest locations they are allowed in; an item's most
//               frequent partner, when the two share at least a fifth of its orders, goes in the next location
//               after it. Heavy items never go to an upper level, and items beyond the locations are left as they
//               are, which the screen says
//   walking     per order, out to its furthest item and back: twice the largest distance among its lines, over
//               the site's own orders of the last 90 days per day, as an estimate; and through the twin, as the
//               average walk to a pick
//   moves       a person approves the re-slot; approving records the instruction and nothing moves from the
//               page. A move becomes the current slotting when it is recorded as done
import type { KernelEvent } from './types';
import type { OrderState } from './orders';
import type { Position } from './inventory';
import type { WhLayout } from './whtwin';
import { UNITS_PER_LINE } from './whtwin';
import type { FamilyId } from './eventfamily';

const D = 864e5;
export const UPPER_MAX_KG = 20;
export const PAIR_SHARE = 0.2;
export const HISTORY_D = 90;

export interface Loc {
  id: string; // A03-B12-F or -U
  aisle: number;
  bay: number;
  upper: boolean;
  m: number;
}
/** Every location, nearest first; at the same distance the floor comes first. */
export function locations(l: WhLayout): Loc[] {
  const out: Loc[] = [];
  for (let a = 0; a < l.aisles; a++)
    for (let b = 0; b < l.bays; b++)
      for (const upper of [false, true]) out.push({ id: `A${String(a + 1).padStart(2, '0')}-B${String(b + 1).padStart(2, '0')}-${upper ? 'U' : 'F'}`, aisle: a, bay: b, upper, m: a * l.aisleM + (b + 0.5) * l.bayM + 4 });
  return out.sort((x, y) => x.m - y.m || Number(x.upper) - Number(y.upper) || x.id.localeCompare(y.id));
}

export interface Item {
  sku: string;
  description: string;
  picks: number; // a day
  unitKg?: number;
  heavy: boolean;
}
/** Items at the site with their picks a day and unit weight. */
export function itemsAt(site: string, positions: Position[], orders: Iterable<OrderState>): Item[] {
  const kg = new Map<string, { kg: number; units: number }>();
  for (const o of orders)
    if (o.destination === site)
      for (const l of o.lines) {
        if (!(l.qty > 0) || !(l.weightKg >= 0)) continue;
        const x = kg.get(l.sku) ?? { kg: 0, units: 0 };
        x.kg += l.weightKg;
        x.units += l.qty;
        kg.set(l.sku, x);
      }
  return positions
    .filter((p) => p.site === site)
    .map((p) => {
      const w = kg.get(p.sku);
      const unitKg = w && w.units ? w.kg / w.units : undefined;
      // an item whose weight is not known is kept on the floor, as if it were heavy
      return { sku: p.sku, description: p.description, picks: (p.daily ?? 0) / UNITS_PER_LINE, unitKg, heavy: unitKg == null || unitKg > UPPER_MAX_KG };
    })
    .sort((a, b) => b.picks - a.picks || a.sku.localeCompare(b.sku));
}
/** The item lists of the site's orders over the last 90 days, one per order. */
export function orderBaskets(site: string, orders: Iterable<OrderState>, now: number): string[][] {
  const out: string[][] = [];
  for (const o of orders) {
    if (o.destination !== site || o.status === 'Cancelled' || (o.createdAt ?? now) < now - HISTORY_D * D) continue;
    const skus = [...new Set(o.lines.map((l) => l.sku))];
    if (skus.length) out.push(skus);
  }
  return out;
}
/** For each item, the item it is most often ordered with and the share of its orders that include both. */
export function partners(baskets: string[][]): Map<string, { sku: string; share: number }> {
  const n = new Map<string, number>();
  const pair = new Map<string, number>();
  for (const b of baskets) {
    for (const x of b) n.set(x, (n.get(x) ?? 0) + 1);
    for (let i = 0; i < b.length; i++) for (let j = 0; j < b.length; j++) if (i !== j) pair.set(`${b[i]}|${b[j]}`, (pair.get(`${b[i]}|${b[j]}`) ?? 0) + 1);
  }
  const best = new Map<string, { sku: string; share: number }>();
  for (const [k, c] of pair) {
    const [a, b] = k.split('|');
    const share = c / n.get(a)!;
    const cur = best.get(a);
    if (!cur || share > cur.share || (share === cur.share && b < cur.sku)) best.set(a, { sku: b, share });
  }
  return best;
}

export type Slotting = Map<string, string>; // sku -> location id
const allowed = (it: Item | undefined, loc: Loc) => !(loc.upper && it?.heavy);
/** Items in item-code order from the nearest allowed location: what is assumed when no slotting is recorded. */
export function byCode(items: Item[], locs: Loc[]): Slotting {
  const out: Slotting = new Map();
  const free = [...locs];
  for (const it of [...items].sort((a, b) => a.sku.localeCompare(b.sku))) {
    const i = free.findIndex((l) => allowed(it, l));
    if (i < 0) continue;
    out.set(it.sku, free.splice(i, 1)[0].id);
  }
  return out;
}
/** The proposal: busiest items nearest, each frequent partner in the next location after its item. */
export function propose(items: Item[], locs: Loc[], pairs: Map<string, { sku: string; share: number }>, usePairs = true): Slotting {
  const out: Slotting = new Map();
  const free = [...locs];
  const bySku = new Map(items.map((i) => [i.sku, i]));
  const place = (it: Item) => {
    const i = free.findIndex((l) => allowed(it, l));
    if (i < 0) return false;
    out.set(it.sku, free.splice(i, 1)[0].id);
    return true;
  };
  for (const it of items) {
    if (out.has(it.sku) || !place(it)) continue;
    const p = usePairs ? pairs.get(it.sku) : undefined;
    const mate = p && p.share >= PAIR_SHARE ? bySku.get(p.sku) : undefined;
    if (mate && !out.has(mate.sku)) place(mate);
  }
  return out;
}
/** Walking per order: out to its furthest item and back. Items with no location count as the furthest one. */
export function walkPerOrder(baskets: string[][], slot: Slotting, locs: Loc[]): number {
  if (!baskets.length) return 0;
  const at = new Map(locs.map((l) => [l.id, l.m]));
  const far = locs.length ? locs[locs.length - 1].m : 0;
  return baskets.reduce((t, b) => t + 2 * Math.max(...b.map((s) => at.get(slot.get(s) ?? '') ?? far)), 0) / baskets.length;
}
/** The average walk from the dock to a pick, weighted by picks: what the twin uses. */
export function pickDistanceOf(items: Item[], slot: Slotting, locs: Loc[]): number {
  const at = new Map(locs.map((l) => [l.id, l.m]));
  const far = locs.length ? locs[locs.length - 1].m : 0;
  const tot = items.reduce((a, i) => a + i.picks, 0);
  return tot ? items.reduce((a, i) => a + i.picks * (at.get(slot.get(i.sku) ?? '') ?? far), 0) / tot : 0;
}

export interface Move {
  sku: string;
  from?: string;
  to: string;
}
/** The moves from one slotting to another; a swap shows as two moves. */
export function movesBetween(from: Slotting, to: Slotting): Move[] {
  const out: Move[] = [];
  for (const [sku, loc] of to) if (from.get(sku) !== loc) out.push({ sku, from: from.get(sku), to: loc });
  return out.sort((a, b) => a.to.localeCompare(b.to));
}

export type MoveQueue = 'unslotted' | 'heavy' | 'paired' | 'all';
/** The moves in one queue (#1942): not slotted yet (no place to move from), heavy or weight not known (floor
 *  only, as the row states), or ordered most with a partner at the share the row names. An item no longer at
 *  the site is in no queue but all. Order is kept. */
export function filterMoves(moves: Move[], items: Pick<Item, 'sku' | 'heavy'>[], pairs: Map<string, { share: number }>, queue: MoveQueue): Move[] {
  if (queue === 'all') return moves;
  const heavy = new Map(items.map((i) => [i.sku, i.heavy]));
  return moves.filter((m) =>
    queue === 'unslotted' ? !m.from : queue === 'heavy' ? heavy.get(m.sku) === true : (pairs.get(m.sku)?.share ?? 0) >= PAIR_SHARE,
  );
}

export type SlotEvent =
  | { type: 'SLOTS_RECORDED'; site: string; slots: Record<string, string>; sample?: boolean }
  | { type: 'SLOTTING_APPROVED'; site: string; ref: string; moves: Move[] }
  | { type: 'SLOTTING_CLOSED'; site: string; ref: string; outcome: 'done' | 'cancelled' };

/** Security-pack family of each SlotEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const SLOT_EVENT_FAMILY: Record<SlotEvent['type'], FamilyId> = {
  SLOTS_RECORDED: 'warehouse',
  SLOTTING_APPROVED: 'warehouse',
  SLOTTING_CLOSED: 'warehouse',
};

export interface SlotState {
  current: Map<string, Slotting>; // site -> recorded slotting
  pending: Map<string, { ref: string; moves: Move[]; by: string; at: number }>; // site -> approved, not yet done
  hasSample: boolean;
}
type Ev<T extends SlotEvent['type']> = Extract<KernelEvent, { type: T }>;
export function projectSlots(events: KernelEvent[]): SlotState {
  const st: SlotState = { current: new Map(), pending: new Map(), hasSample: false };
  for (const e of events) {
    if (e.type === 'SLOTS_RECORDED') {
      const x = e as Ev<'SLOTS_RECORDED'>;
      if (!x.site || !x.slots) continue;
      if (x.sample) st.hasSample = true;
      st.current.set(x.site, new Map(Object.entries(x.slots).filter(([k, v]) => k && typeof v === 'string')));
    } else if (e.type === 'SLOTTING_APPROVED') {
      const x = e as Ev<'SLOTTING_APPROVED'>;
      if (!x.site || !x.ref || !Array.isArray(x.moves) || !x.moves.length || st.pending.has(x.site)) continue;
      st.pending.set(x.site, { ref: x.ref, moves: x.moves.filter((m) => m?.sku && m.to), by: e.actor, at: e.recordedAt });
    } else if (e.type === 'SLOTTING_CLOSED') {
      const x = e as Ev<'SLOTTING_CLOSED'>;
      const p = st.pending.get(x.site);
      if (!p || p.ref !== x.ref) continue;
      if (x.outcome === 'done') {
        const cur = new Map(st.current.get(x.site) ?? []);
        for (const m of p.moves) cur.set(m.sku, m.to);
        st.current.set(x.site, cur);
      }
      st.pending.delete(x.site);
    }
  }
  return st;
}
/** Why a slotting cannot be recorded: two items in one location, an unknown location, or a heavy item upstairs. */
export function slottingErrors(slot: Slotting, locs: Loc[], items: Item[]): string[] {
  const byId = new Map(locs.map((l) => [l.id, l]));
  const bySku = new Map(items.map((i) => [i.sku, i]));
  const seen = new Map<string, string>();
  const err: string[] = [];
  for (const [sku, id] of slot) {
    const l = byId.get(id);
    if (!l) err.push(`${sku}: there is no location ${id} in this layout.`);
    else if (!allowed(bySku.get(sku), l)) err.push(`${sku} is over ${UPPER_MAX_KG} kg a unit and cannot go on an upper level (${id}).`);
    if (seen.has(id)) err.push(`${sku} and ${seen.get(id)} are both in ${id}.`);
    seen.set(id, sku);
  }
  return err;
}

/** A made-up current slotting for practice: items scattered over the locations. Sandbox only; the caller gates it. */
export function sampleSlots(items: Item[], locs: Loc[], seed = 5): Slotting {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const free = [...locs];
  const out: Slotting = new Map();
  for (const it of [...items].sort((x, y) => x.sku.localeCompare(y.sku))) {
    const ok = free.map((l, i) => [l, i] as const).filter(([l]) => allowed(it, l));
    if (!ok.length) continue;
    const [, i] = ok[Math.floor(r() * ok.length)];
    out.set(it.sku, free.splice(i, 1)[0].id);
  }
  return out;
}
