// True 3D loading with handling rules (#178). The column planner (loading.ts) stacks one kind of package into
// columns on a floor plan; this places every package as a box in three dimensions, so mixed sizes share a stack
// and each package's handling rules are kept:
//
//   - rotation: a package marked this side up may only turn on the floor (length and width swapped); any other
//     carton may also lie on a side or an end;
//   - weight on top: a package carries at most the weight its stacking limit implies (its own weight times one less
//     than the layers it may stand), shared among the packages under it by the area each supports;
//   - fragile: nothing goes on it, and it is loaded after the sturdy goods for the same stop;
//   - no stacking: nothing goes on it;
//   - support: a package off the floor rests on at least 75% of its base;
//   - unload order: with several delivery stops, the goods for the last stop go in first, so nothing for a later
//     stop stands between the goods for an earlier stop and the doors.
//
// Placement is a greedy extreme-point search: packages are taken by stop (last stop first), sturdy before fragile,
// larger (or taller) and heavier first, and each goes where its far end is nearest the front wall, then lowest,
// then leftmost, in a turn that fits. When nothing fits the unit closes and the next one opens. Two package orders
// and two tie-breaks are tried and the plan needing fewest units and least floor is kept. Each block is then moved
// across to centre its weight, and back from the front, as the column planner does, when that keeps a truck's front
// axle within its allowance or a
// container's weight nearer its middle. Centre of gravity, axle loads and the container balance rule are measured
// by the same function as the column planner (`measureStacks`).
//
// The handling rules for the demo SKUs are sample figures, like their package sizes. An item in the product master
// (#462) carries its own (this side up, fragile, stacking), which win. The stop order is taken from the orders' required dates (earliest first),
// which the plan states. `verify3d` checks a plan against every rule on its own, so the tests can hold the packer
// to them. Nothing here writes to the log.
import type { Equipment, Order } from './orders';
import type { ProductMaster } from './product';
import { assumedChecks, assumedItems, measureStacks, piecesOf, planPacking, unitSpec, type Check, type Pack, type PackingPlan, type Stack, type UnitPlan, type UnitSpec } from './loading';

// ---------- handling rules ----------
export interface Handling {
  thisSideUp: boolean;
  fragile: boolean;
  noStack: boolean;
}
/** Sample handling rules for the demo SKUs. Pallets, drum pallets, racks and crates always stand upright. */
export const HANDLING: Record<string, Partial<Handling>> = {
  'KES-RF-340': { thisSideUp: true, noStack: true },
  'KES-WM-7': { thisSideUp: true },
  'KES-AC-15': { thisSideUp: true },
  'KES-MW-25': { thisSideUp: true },
  'AUR-INJ-10': { fragile: true },
  'NWA-JKT-L': { noStack: true },
};
export function handlingOf(sku: string, pack: Pack): Handling {
  const h = HANDLING[sku] ?? {};
  return { thisSideUp: h.thisSideUp ?? pack.kind !== 'carton', fragile: h.fragile ?? false, noStack: h.noStack ?? false };
}
/** The most weight a package may carry on top: none when fragile or not for stacking, otherwise its own weight
 * times one less than the layers its stacking limit allows. */
export const topLoadOf = (h: Handling, pack: Pack, kg: number) => (h.fragile || h.noStack ? 0 : Math.max(0, pack.maxStack - 1) * kg);

/** The share of a package's base that must rest on the floor or on packages below it. */
export const MIN_SUPPORT = 0.75;
const EPS = 1e-6;

// ---------- boxes ----------
export interface Box {
  id: string;
  orderId: string;
  ref: string;
  sku: string;
  description: string;
  pack: Pack;
  handling: Handling;
  kg: number;
  topLoadKg: number;
  stop: number; // 1 = delivered first
}
/** One package as placed: where its corner nearest the front, left and floor stands, and its size as turned. */
export interface Placed {
  box: Box;
  step: number; // loading order within the unit, from 1
  x: number;
  y: number;
  z: number;
  l: number;
  w: number;
  h: number;
  turned: 'upright' | 'turned' | 'on its side' | 'on its end';
}

type StopOrder = Pick<Order, 'id' | 'ref' | 'lines'> & Partial<Pick<Order, 'destination' | 'requiredAt'>>;

export interface Stop {
  n: number;
  destination: string;
  orderIds: string[];
}
/** Delivery stops: one per destination, the earliest required date first, or in a planned trip's order (#388). Orders with no destination share one stop. */
export function stopsOf(orders: StopOrder[], order?: string[]): Stop[] {
  const by = new Map<string, { req: number; ids: string[] }>();
  for (const o of orders) {
    const d = o.destination ?? '';
    const cur = by.get(d) ?? { req: Infinity, ids: [] };
    cur.req = Math.min(cur.req, o.requiredAt ?? Infinity);
    cur.ids.push(o.id);
    by.set(d, cur);
  }
  const at = (d: string) => (order && order.includes(d) ? order.indexOf(d) : Infinity);
  return [...by.entries()].sort((a, b) => at(a[0]) - at(b[0]) || a[1].req - b[1].req || a[0].localeCompare(b[0])).map(([destination, v], i) => ({ n: i + 1, destination, orderIds: v.ids }));
}

export function boxesOf(orders: StopOrder[], stops = stopsOf(orders), master?: ProductMaster): Box[] {
  const stopOf = new Map(stops.flatMap((s) => s.orderIds.map((id) => [id, s.n] as const)));
  return piecesOf(orders, master).flatMap((g) => {
    // the product master's or the type of goods' rules (#462) over the sample rules
    const handling = g.handling ? { ...handlingOf(g.basis === 'sample' ? g.sku : '', g.pack), ...g.handling } : handlingOf(g.sku, g.pack);
    return Array.from({ length: g.n }, (_, i) => ({
      id: `${g.orderId}:${g.sku}:${i + 1}`,
      orderId: g.orderId,
      ref: g.ref,
      sku: g.sku,
      description: g.description,
      pack: g.pack,
      handling,
      kg: g.kgEach,
      topLoadKg: topLoadOf(handling, g.pack, g.kgEach),
      stop: stopOf.get(g.orderId) ?? 1,
    }));
  });
}

/** The turns a package may take: on the floor only when this side up, otherwise any face down. */
export function turnsOf(b: Box): { l: number; w: number; h: number; turned: Placed['turned'] }[] {
  const { l, w, h } = b.pack;
  const all: { l: number; w: number; h: number; turned: Placed['turned'] }[] = [
    { l, w, h, turned: 'upright' },
    { l: w, w: l, h, turned: 'turned' },
  ];
  if (!b.handling.thisSideUp)
    all.push({ l, w: h, h: w, turned: 'on its side' }, { l: h, w, h: l, turned: 'on its end' }, { l: w, w: h, h: l, turned: 'on its end' }, { l: h, w: l, h: w, turned: 'on its side' });
  const seen = new Set<string>();
  return all.filter((t) => {
    const k = `${t.l.toFixed(4)}|${t.w.toFixed(4)}|${t.h.toFixed(4)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ---------- geometry ----------
const overlap1 = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
const footprint = (a: { x: number; y: number; l: number; w: number }, b: { x: number; y: number; l: number; w: number }) => overlap1(a.x, a.x + a.l, b.x, b.x + b.l) * overlap1(a.y, a.y + a.w, b.y, b.y + b.w);
const clash = (a: Omit<Placed, 'box' | 'step' | 'turned'>, b: Omit<Placed, 'box' | 'step' | 'turned'>) =>
  overlap1(a.x, a.x + a.l, b.x, b.x + b.l) > EPS && overlap1(a.y, a.y + a.w, b.y, b.y + b.w) > EPS && overlap1(a.z, a.z + a.h, b.z, b.z + b.h) > EPS;
/** The boxes a box at height z rests on, with the area each supports. */
function supportsOf(p: Omit<Placed, 'box' | 'step' | 'turned'>, placed: Placed[]): { i: number; area: number }[] {
  if (p.z < EPS) return [];
  const out: { i: number; area: number }[] = [];
  placed.forEach((q, i) => {
    if (Math.abs(q.z + q.h - p.z) > 1e-4) return;
    const a = footprint(p, q);
    if (a > EPS) out.push({ i, area: a });
  });
  return out;
}

/** Weight resting on each placed box, passed down through the boxes under it by supported area. */
export function loadsOn(placed: Placed[]): number[] {
  const load = placed.map(() => 0);
  const sup = placed.map((p) => supportsOf(p, placed));
  // a box's supports stand lower, so pass weight down from the highest box to the lowest
  const total = placed.map((p) => p.box.kg);
  const order = placed.map((_, i) => i).sort((a, b) => placed[b].z - placed[a].z);
  for (const i of order) {
    const s = sup[i];
    const area = s.reduce((a, x) => a + x.area, 0);
    if (!area) continue;
    for (const x of s) {
      const share = (total[i] * x.area) / area;
      load[x.i] += share;
      total[x.i] += share;
    }
  }
  return load;
}

// ---------- packing ----------
/** True when a comes before b, comparing element by element. */
const lexLess = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-6) return a[i] < b[i];
  return false;
};
interface UnitState {
  placed: Placed[];
  points: { x: number; y: number; z: number }[];
  kg: number;
  load: number[]; // weight resting on each placed box
  sup: { i: number; area: number }[][];
}
const newUnit = (): UnitState => ({ placed: [], points: [{ x: 0, y: 0, z: 0 }], kg: 0, load: [], sup: [] });

/** The extra weight each box under a new one would carry, passed down; null when any would carry more than it may. */
function addLoad(u: UnitState, s: { i: number; area: number }[], kg: number): Map<number, number> | null {
  const add = new Map<number, number>();
  const pass = (supports: { i: number; area: number }[], w: number) => {
    const area = supports.reduce((a, x) => a + x.area, 0);
    if (!area) return;
    for (const x of supports) {
      const share = (w * x.area) / area;
      add.set(x.i, (add.get(x.i) ?? 0) + share);
      pass(u.sup[x.i], share);
    }
  };
  pass(s, kg);
  for (const [i, w] of add) if (u.load[i] + w > u.placed[i].box.topLoadKg + 0.5) return null;
  return add;
}

function fits(u: UnitState, b: Box, at: { x: number; y: number; z: number }, t: { l: number; w: number; h: number }, s: UnitSpec) {
  const p = { ...at, ...t };
  if (p.x + p.l > s.l + EPS || p.y + p.w > s.w + EPS || p.z + p.h > s.h + EPS) return null;
  for (const q of u.placed) if (clash(p, q)) return null;
  // nor under a box already placed: that box's weight was passed to what held it then
  for (const q of u.placed) if (Math.abs(q.z - (p.z + p.h)) < 1e-4 && footprint(p, q) > EPS) return null;
  // nothing for a later stop may stand between this box and the doors
  for (const q of u.placed) if (q.box.stop > b.stop && overlap1(p.y, p.y + p.w, q.y, q.y + q.w) > EPS && overlap1(p.z, p.z + p.h, q.z, q.z + q.h) > EPS && p.x < q.x + q.l - EPS) return null;
  const sup = supportsOf(p, u.placed);
  if (p.z > EPS) {
    const area = sup.reduce((a, x) => a + x.area, 0);
    if (area < MIN_SUPPORT * p.l * p.w - EPS) return null;
  }
  const add = addLoad(u, sup, b.kg);
  if (!add) return null;
  return { p, sup, add };
}

/** The highest top under a point, at or below z: where a corner set on that point would come to rest. */
function dropTo(u: UnitState, x: number, y: number, z: number): number {
  let best = 0;
  for (const q of u.placed) if (x >= q.x - EPS && x < q.x + q.l - EPS && y >= q.y - EPS && y < q.y + q.w - EPS && q.z + q.h <= z + EPS) best = Math.max(best, q.z + q.h);
  return best;
}

function place(u: UnitState, b: Box, s: UnitSpec, upFirst: boolean): boolean {
  if (u.kg + b.kg > s.payloadKg + 0.5) return false;
  const turns = turnsOf(b);
  const pts = [...u.points].sort(upFirst ? (a, c) => a.x - c.x || a.z - c.z || a.y - c.y : (a, c) => a.x - c.x || a.y - c.y || a.z - c.z);
  // the placement whose far end is nearest the front wins, then the lowest, then the leftmost (or the lowest
  // after the leftmost); points come in order of x, so none past the best far end can beat it
  type Cand = NonNullable<ReturnType<typeof fits>> & { t: (typeof turns)[number] };
  const key = (c: Cand) => (upFirst ? [c.p.x + c.p.l, c.p.z, c.p.y, c.p.h] : [c.p.x + c.p.l, c.p.y, c.p.z, c.p.h]);
  let best: Cand | null = null;
  for (const at of pts) {
    if (best && at.x >= best.p.x + best.p.l - EPS) break;
    for (const t of turns) {
      const f = fits(u, b, at, t, s);
      if (f && (!best || lexLess(key({ ...f, t }), key(best)))) best = { ...f, t };
    }
  }
  if (best) {
    const i = u.placed.length;
    u.placed.push({ box: b, step: i + 1, ...best.p, turned: best.t.turned });
    u.load.push(0);
    u.sup.push(best.sup);
    for (const [j, w] of best.add) u.load[j] += w;
    u.kg += b.kg;
    const { x, y, z, l, w, h } = best.p;
    const next = [
      { x: x + l, y, z: dropTo(u, x + l, y, z) },
      { x, y: y + w, z: dropTo(u, x, y + w, z) },
      { x, y, z: z + h },
    ];
    u.points = [...u.points, ...next].filter(
      (q, k, all) => q.x < s.l - EPS && q.y < s.w - EPS && q.z < s.h - EPS && !u.placed.some((r) => q.x > r.x - EPS && q.x < r.x + r.l - EPS && q.y > r.y - EPS && q.y < r.y + r.w - EPS && q.z > r.z - EPS && q.z < r.z + r.h - EPS) && all.findIndex((o) => Math.abs(o.x - q.x) < EPS && Math.abs(o.y - q.y) < EPS && Math.abs(o.z - q.z) < EPS) === k,
    );
    return true;
  }
  return false;
}

/** The ways of ordering packages the planner tries; the plan that needs fewest units and least floor is kept. */
export const ORDERS = ['largest first', 'tallest first'] as const;
export type BoxOrder = (typeof ORDERS)[number];
/** Loading order: last stop first; within a stop sturdy before fragile, then the largest (or the tallest) and
 * heaviest packages first. */
export function loadingOrder(boxes: Box[], how: BoxOrder = 'largest first'): Box[] {
  const vol = (b: Box) => b.pack.l * b.pack.w * b.pack.h;
  const size = how === 'tallest first' ? (b: Box) => b.pack.h * 100 + b.pack.l * b.pack.w : vol;
  return [...boxes].sort((a, b) => b.stop - a.stop || Number(a.handling.fragile) - Number(b.handling.fragile) || size(b) - size(a) || b.kg - a.kg || a.id.localeCompare(b.id));
}

export interface Unit3D extends UnitPlan {
  boxes: Placed[];
  shiftM: number; // how far the block was moved back from the front
}
export interface Plan3D extends Omit<PackingPlan, 'units'> {
  units: Unit3D[];
  stops: Stop[];
  boxes: number;
  order?: BoxOrder; // the package order that gave the plan kept
}

/** Above this many packages the 3D search is not run and the column plan stands, so the page stays quick. */
export const MAX_BOXES_3D = 2000;
/** Above this many packages the planner tries one packing order instead of four. */
export const ONE_TRY_ABOVE = 600;

const toStack = (p: Placed, dx: number, dy: number): Stack => ({ orderId: p.box.orderId, ref: p.box.ref, sku: p.box.sku, x: p.x + dx, y: p.y + dy, z: p.z, l: p.l, w: p.w, h: p.h, layers: 1, kg: p.box.kg });

/** Last delivery loads first. Each boundary leaves a prefix of the loading sequence
 * on board, at the original coordinates. Never re-pack or centre it after a drop. */
export function onwardLoads(unit: Pick<Unit3D, 'index' | 'boxes' | 'spec'>) {
  const legs = [];
  const { boxes, spec, index } = unit;
  for (let step = boxes.length - 1; step > 0; step--) {
    const stop = boxes[step].box.stop;
    const next = boxes[step - 1].box.stop;
    if (stop === next) continue;
    const remaining = boxes.slice(0, step).map(p => toStack(p, 0, 0));
    const { kg, cogX, cogY, checks } = measureStacks(index, remaining, spec, 0);
    legs.push({ stop, next, step, kg, cogX, cogY, checks });
  }
  return legs;
}

/** Moves the block back from the front the way the column planner does: a truck only as far as its front axle
 * needs, a container so its weight sits as near the middle as the free length allows. */
function shiftFor(probe: UnitPlan, s: UnitSpec): number {
  const free = s.l - probe.floorM;
  if (free <= 0 || probe.kg <= 0) return 0;
  if (s.axles) {
    const a = s.axles;
    const need = ((probe.kg - a.frontKg) * (a.rear - a.front)) / probe.kg + a.front - probe.cogX;
    return Math.min(Math.max(0, need), free);
  }
  return Math.min(Math.max(0, s.l / 2 - probe.cogX), free);
}

/** The 3D plan for some orders in an equipment type. Air and LCL have none, as in the column planner. */
export function plan3d(orders: StopOrder[], eq: Equipment, maxUnits = 40, stopOrder?: string[], master?: ProductMaster): Plan3D {
  const stops = stopsOf(orders, stopOrder);
  const boxes = boxesOf(orders, stops, master);
  const groups = piecesOf(orders, master);
  const assumed = assumedItems(groups);
  const assumedSkus = assumed.map((a) => a.sku);
  const packs = Object.fromEntries(groups.map((g) => [g.sku, g.pack]));
  const s = unitSpec(eq);
  const planned = eq.mode === 'air' ? 0 : eq.count;
  const base = { mode: eq.mode, type: eq.type, planned, unplaced: [] as PackingPlan['unplaced'], pieces: boxes.length, assumedSkus, assumed, packs, arrangement: '' as const, stops, boxes: boxes.length };
  if (!s) return { ...base, planned: eq.type === 'LCL' ? 0 : planned, units: [], checks: [{ level: 'ok', text: 'No container or truck to pack for this equipment.' }] };
  if (boxes.length > MAX_BOXES_3D) return { ...base, type: s.type, units: [], checks: [{ level: 'warn', text: `${boxes.length.toLocaleString('en-IN')} packages is more than the 3D planner takes (${MAX_BOXES_3D.toLocaleString('en-IN')}); the column plan stands.` }] };

  const run = (how: BoxOrder, upFirst: boolean) => {
    const units: UnitState[] = [];
    const unplacedBy = new Map<string, { n: number; why: string; box: Box }>();
    const skip = (b: Box, why: string) => {
      const k = `${b.orderId}|${b.sku}`;
      const cur = unplacedBy.get(k) ?? { n: 0, why, box: b };
      cur.n++;
      unplacedBy.set(k, cur);
    };
    let cur = newUnit();
    for (const b of loadingOrder(boxes, how)) {
      if (!turnsOf(b).some((t) => t.l <= s.l + EPS && t.w <= s.w + EPS && t.h <= s.h + EPS)) {
        skip(b, `a ${b.pack.kind} of ${b.pack.l}×${b.pack.w}×${b.pack.h} m does not fit inside a ${s.type}${b.handling.thisSideUp ? ' standing upright' : ''}`);
        continue;
      }
      if (b.kg > s.payloadKg) {
        skip(b, `one package weighs more than a ${s.type} carries`);
        continue;
      }
      if (place(cur, b, s, upFirst)) continue;
      if (cur.placed.length) {
        if (units.length + 1 >= maxUnits) {
          skip(b, `more than ${maxUnits} units would be needed`);
          continue;
        }
        units.push(cur);
        cur = newUnit();
        if (place(cur, b, s, upFirst)) continue;
      }
      skip(b, 'it found no place that keeps the handling rules');
    }
    if (cur.placed.length) units.push(cur);
    const planUnits: Unit3D[] = units.map((u, i) => {
      // across the width: move the block so its weight sits as near the middle as the free width allows
      const probe0 = measureStacks(i + 1, u.placed.map((p) => toStack(p, 0, 0)), s, 0);
      const usedW = u.placed.reduce((m, p) => Math.max(m, p.y + p.w), 0);
      const dy = Math.min(Math.max(0, s.w / 2 - probe0.cogY), s.w - usedW);
      const probe = measureStacks(i + 1, u.placed.map((p) => toStack(p, 0, dy)), s, 0);
      const dx = shiftFor(probe, s) > 0.05 ? shiftFor(probe, s) : 0;
      const m = dx ? measureStacks(i + 1, u.placed.map((p) => toStack(p, dx, dy)), s, dx) : probe;
      return { ...m, boxes: u.placed.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })), shiftM: dx };
    });
    return { how, upFirst, units: planUnits, unplacedBy };
  };
  // a large load tries one way only, so the page stays quick
  const tries = boxes.length > ONE_TRY_ABOVE ? [run('largest first', true)] : ORDERS.flatMap((how) => [run(how, true), run(how, false)]);
  const leftOf = (t: (typeof tries)[number]) => [...t.unplacedBy.values()].reduce((a, u) => a + u.n, 0);
  const score = (t: (typeof tries)[number]) => [leftOf(t), t.units.length, t.units.reduce((a, u) => a + (u.spec.axles ? Math.max(0, (u.axleFrontKg ?? 0) - u.spec.axles.frontKg) + Math.max(0, (u.axleRearKg ?? 0) - u.spec.axles.rearKg) : 0), 0), t.units.reduce((a, u) => a + u.floorM, 0)];
  const best = tries.reduce((a, t) => (lexLess(score(t), score(a)) ? t : a));
  const planUnits = best.units;
  const unplacedBy = best.unplacedBy;
  const groupOf = (b: Box) => groups.find((g) => g.orderId === b.orderId && g.sku === b.sku)!;
  const unplaced = [...unplacedBy.values()].map((u) => ({ group: groupOf(u.box), n: u.n, why: u.why }));
  const plan: Plan3D = { ...base, type: s.type, units: planUnits, unplaced, checks: [], order: best.how };
  const n = planUnits.length;
  const left = unplaced.reduce((a, u) => a + u.n, 0);
  if (left) plan.checks.push({ level: 'stop', text: `${left} package${left === 1 ? '' : 's'} could not be placed` });
  plan.checks.push(n > planned ? { level: 'warn', text: `Packs into ${n} × ${s.type}, against ${planned} planned by volume and weight` } : { level: 'ok', text: n < planned ? `Packs into ${n} × ${s.type}, fewer than the ${planned} planned` : `Packs into the ${n} × ${s.type} planned` });
  if (stops.length > 1) plan.checks.push({ level: 'ok', text: `${stops.length} delivery stops, taken in ${stopOrder?.length ? 'the order of the approved trip' : 'order of the earliest required date'}: the last stop’s goods go in first` });
  const worst = planUnits.flatMap((u) => u.checks).filter((c) => c.level !== 'ok');
  plan.checks.push(...worst.map((c) => ({ ...c })));
  const broken = verify3d(plan);
  if (broken.length) plan.checks.push({ level: 'stop', text: `Rule broken: ${broken[0]}` });
  plan.checks.push(...assumedChecks(assumed));
  return plan;
}

// ---------- checking ----------
/** Every rule a plan must keep, checked on its own from where the boxes stand. Returns what is broken, if anything. */
export function verify3d(plan: Plan3D): string[] {
  const out: string[] = [];
  const name = (p: Placed) => `${p.box.sku} ${p.box.id.split(':').pop()} (${p.box.ref})`;
  for (const u of plan.units) {
    const s = u.spec;
    const bx = u.boxes;
    const kg = bx.reduce((a, p) => a + p.box.kg, 0);
    if (kg > s.payloadKg + 0.5) out.push(`${s.type} ${u.index} carries ${Math.round(kg)} kg, over its payload`);
    bx.forEach((p, i) => {
      if (p.x < -EPS || p.y < -EPS || p.z < -EPS || p.x + p.l > s.l + EPS || p.y + p.w > s.w + EPS || p.z + p.h > s.h + EPS) out.push(`${name(p)} is outside ${s.type} ${u.index}`);
      const dims = [p.l, p.w, p.h].map((v) => v.toFixed(4)).sort().join();
      const own = [p.box.pack.l, p.box.pack.w, p.box.pack.h].map((v) => v.toFixed(4)).sort().join();
      if (dims !== own) out.push(`${name(p)} has the wrong size`);
      if (p.box.handling.thisSideUp && Math.abs(p.h - p.box.pack.h) > EPS) out.push(`${name(p)} is marked this side up but is not upright`);
      for (let j = i + 1; j < bx.length; j++) if (clash(p, bx[j])) out.push(`${name(p)} and ${name(bx[j])} overlap`);
      if (p.z > EPS) {
        const area = bx.filter((q) => Math.abs(q.z + q.h - p.z) < 1e-4).reduce((a, q) => a + footprint(p, q), 0);
        if (area < MIN_SUPPORT * p.l * p.w - 1e-4) out.push(`${name(p)} rests on ${Math.round((area / (p.l * p.w)) * 100)}% of its base`);
      }
      for (const q of bx) {
        if (q.box.stop > p.box.stop && overlap1(p.y, p.y + p.w, q.y, q.y + q.w) > EPS && overlap1(p.z, p.z + p.h, q.z, q.z + q.h) > EPS && p.x < q.x + q.l - EPS) out.push(`${name(q)} for stop ${q.box.stop} blocks ${name(p)} for stop ${p.box.stop}`);
      }
    });
    const load = loadsOn(bx);
    bx.forEach((p, i) => {
      if (load[i] > p.box.topLoadKg + 0.5) out.push(p.box.topLoadKg === 0 ? `${name(p)} is ${p.box.handling.fragile ? 'fragile' : 'not for stacking'} but has ${Math.round(load[i])} kg on it` : `${name(p)} carries ${Math.round(load[i])} kg, over the ${Math.round(p.box.topLoadKg)} kg it may`);
    });
  }
  return out;
}

// ---------- against the column planner ----------
export interface PlanChoice {
  d3: Plan3D;
  columns: PackingPlan;
  use: '3d' | 'columns';
  why: string;
  fill3d: number | null; // package volume over the inside volume of the units used, 0..1
  fillColumns: number | null;
  floor3d: number; // metres of floor used, summed over the units
  floorColumns: number;
}
const volFill = (units: UnitPlan[]) => (units.length ? units.reduce((a, u) => a + u.cbm, 0) / units.reduce((a, u) => a + u.spec.l * u.spec.w * u.spec.h, 0) : null);
const stops = (checks: Check[]) => checks.some((c) => c.level === 'stop');

/** Both plans, and which one to load by: the 3D plan when it places everything in no more units and breaks no
 * rule; otherwise the column plan, which stays the baseline. */
export function choosePlan(orders: StopOrder[], eq: Equipment, stopOrder?: string[], master?: ProductMaster): PlanChoice {
  const columns = planPacking(orders, eq, 40, master);
  const d3 = plan3d(orders, eq, 40, stopOrder, master);
  const fill3d = volFill(d3.units);
  const fillColumns = volFill(columns.units);
  const floor3d = d3.units.reduce((a, u) => a + u.floorM, 0);
  const floorColumns = columns.units.reduce((a, u) => a + u.floorM, 0);
  let use: PlanChoice['use'] = 'columns';
  let why: string;
  if (!d3.units.length) why = d3.checks[0]?.text ?? 'No 3D plan.';
  else if (d3.unplaced.length || stops(d3.checks.filter((c) => c.text.startsWith('Rule broken') || c.text.includes('could not be placed')))) why = 'The 3D plan could not place everything within the rules, so the column plan stands.';
  else if (d3.units.length > columns.units.length && !columns.unplaced.length) why = `The 3D plan needs ${d3.units.length} units against ${columns.units.length} for the column plan, so the column plan stands.`;
  else {
    use = '3d';
    const less = floorColumns - floor3d;
    why =
      d3.units.length < columns.units.length
        ? `The 3D plan needs ${d3.units.length} unit${d3.units.length === 1 ? '' : 's'} against ${columns.units.length} for the column plan.`
        : `The 3D plan keeps every handling rule in the same number of units${less > 0.05 ? `, on ${less.toFixed(1)} m less floor` : less < -0.05 ? `, on ${(-less).toFixed(1)} m more floor` : ''}.`;
  }
  return { d3, columns, use, why, fill3d, fillColumns, floor3d, floorColumns };
}
