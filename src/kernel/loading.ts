// Container and truck loading (#128): how the goods on a load sit in the box.
//
// An order line carries a weight and a volume, not the size of its packages. Each SKU here is given a
// package (a carton, a pallet, a drum pallet, a rack) with its outside size and how many may be stacked.
// The sizes come from the product master (#462, product.ts) when the caller passes it; the sizes for the demo
// SKUs are sample figures, used only in the sandbox once a master is passed. A SKU with no package on file takes
// the guess for its type of goods, else a standard pallet, and the plan lists which items rest on which
// assumption. A line becomes as many packages as its units need (where the master gives units per package) or
// its volume needs, each carrying an equal share of the line's weight.
//
// Packing is a floor plan, not a full 3D search: packages of one kind are stacked into columns (no more
// layers than the package allows or the unit's height takes, and never one kind on another), columns
// stand in rows across the width, and rows fill the length from the front. A unit closes when its length
// or its payload runs out. Three row orders are tried (heaviest first, order by order, heaviest in the
// middle), and the plan that needs fewest units and best keeps within the axle or balance limits wins.
//
// Limits checked: payload by weight, height by stacking, and balance. A truck's cargo weight is shared
// between its front and rear axles by moments; a semi-trailer's between the kingpin and its axle group.
// The axle figures are sample allowances for cargo (legal axle limit less the vehicle's own weight on
// that axle), not a vehicle's certificate. A container on a ship has no axles: the rule used is that
// neither half of its length should carry more than 60% of the cargo, with the centre of gravity across
// the width within 5% of the middle.
//
// Nothing here writes to the log. It reads orders and an equipment plan, and a person still plans and
// tenders the load as before.
import type { Equipment, Order, OrderLine } from './orders';
import type { Candidate } from './consolidate';
import { buildEquipment } from './orders';
import type { ProductMaster } from './product';

// ---------- packages ----------
export interface Pack {
  kind: 'carton' | 'pallet' | 'drum pallet' | 'rack' | 'crate';
  l: number; // metres, outside
  w: number;
  h: number;
  maxStack: number; // layers, counting the bottom one
}
/** Sample packages for the demo SKUs: used with no master passed, and in the sandbox. Live uses the product master (#462). */
export const PACKAGING: Record<string, Pack> = {
  'KES-RF-340': { kind: 'carton', l: 0.7, w: 0.72, h: 1.85, maxStack: 1 },
  'KES-WM-7': { kind: 'carton', l: 0.62, w: 0.62, h: 0.9, maxStack: 3 },
  'KES-AC-15': { kind: 'carton', l: 0.95, w: 0.4, h: 0.65, maxStack: 4 },
  'KES-MW-25': { kind: 'carton', l: 0.55, w: 0.45, h: 0.35, maxStack: 6 },
  'AUR-API-22': { kind: 'drum pallet', l: 1.2, w: 1.0, h: 1.05, maxStack: 2 },
  'AUR-TAB-500': { kind: 'pallet', l: 1.2, w: 1.0, h: 1.4, maxStack: 2 },
  'AUR-INJ-10': { kind: 'pallet', l: 1.2, w: 1.0, h: 1.2, maxStack: 1 },
  'NWA-DNM-32': { kind: 'carton', l: 0.6, w: 0.4, h: 0.4, maxStack: 8 },
  'NWA-TEE-M': { kind: 'carton', l: 0.6, w: 0.4, h: 0.35, maxStack: 8 },
  'NWA-JKT-L': { kind: 'rack', l: 1.2, w: 0.6, h: 1.8, maxStack: 1 },
  'VEL-BRK-01': { kind: 'crate', l: 1.2, w: 1.0, h: 0.8, maxStack: 3 },
  'VEL-ALT-12': { kind: 'pallet', l: 1.2, w: 1.0, h: 0.9, maxStack: 3 },
  'VEL-CLU-06': { kind: 'pallet', l: 1.2, w: 1.0, h: 0.7, maxStack: 3 },
  // the practice shipper's plants (#494, practiceshipper.ts)
  'HAL-CP-15': { kind: 'crate', l: 1.1, w: 0.6, h: 0.7, maxStack: 2 },
  'HAL-CP-30': { kind: 'crate', l: 1.4, w: 0.8, h: 0.9, maxStack: 2 },
  'HAL-SP-KIT': { kind: 'carton', l: 0.6, w: 0.4, h: 0.4, maxStack: 6 },
  'HAL-MT-11': { kind: 'crate', l: 0.9, w: 0.6, h: 0.6, maxStack: 2 },
  'HAL-MT-22': { kind: 'crate', l: 1.1, w: 0.7, h: 0.7, maxStack: 2 },
  'HAL-VFD-22': { kind: 'carton', l: 0.7, w: 0.5, h: 0.9, maxStack: 3 },
  'HAL-SUB-5': { kind: 'carton', l: 1.3, w: 0.25, h: 0.25, maxStack: 8 },
  'HAL-SUB-7': { kind: 'carton', l: 1.5, w: 0.3, h: 0.3, maxStack: 8 },
  'HAL-PNL-01': { kind: 'carton', l: 0.6, w: 0.3, h: 0.8, maxStack: 4 },
};
/** Taken for a SKU with no package on file: a standard pallet, double-stacked. */
export const DEFAULT_PACK: Pack = { kind: 'pallet', l: 1.2, w: 0.8, h: 1.2, maxStack: 2 };
/** Where a package size came from: the product master, the sandbox's sample sizes, the guess for the item's type of
 *  goods, or the standard pallet. The last two are assumptions. */
export type PackBasis = 'master' | 'sample' | 'category' | 'default';
export interface PackFound {
  pack: Pack;
  assumed: boolean;
  basis: PackBasis;
  category?: string; // the type of goods' name, when its guess was used
  handling?: { thisSideUp?: boolean; fragile?: boolean; noStack?: boolean };
  unitsPer?: number;
}
/** The package for a SKU. With no master (tests, old callers): the sample sizes, else the standard pallet. With the
 *  projected master: the item's own size; then, where the master allows samples (the sandbox), the sample sizes; then
 *  the guess for the item's type of goods; then the standard pallet. Pure: the master is passed in. */
export function packOf(sku: string, master?: ProductMaster): PackFound {
  if (!master) return PACKAGING[sku] ? { pack: PACKAGING[sku], assumed: false, basis: 'sample' } : { pack: DEFAULT_PACK, assumed: true, basis: 'default' };
  sku = master.merged?.get(sku) ?? sku; // a merged duplicate is packed as the item it was merged into (#744)
  const p = master.items.get(sku);
  if (p && p.l != null && p.w != null && p.h != null) {
    const handling = { ...(p.thisSideUp != null ? { thisSideUp: p.thisSideUp } : {}), ...(p.fragile != null ? { fragile: p.fragile } : {}), ...(p.maxStack === 1 ? { noStack: true } : {}) };
    return { pack: { kind: p.pack ?? 'carton', l: p.l, w: p.w, h: p.h, maxStack: p.maxStack ?? 1 }, assumed: false, basis: 'master', handling, ...(p.unitsPer ? { unitsPer: p.unitsPer } : {}) };
  }
  if (master.samples && PACKAGING[sku]) return { pack: PACKAGING[sku], assumed: false, basis: 'sample' };
  const c = p?.category ? master.categories.get(p.category) : undefined;
  if (c) return { pack: c.pack, assumed: true, basis: 'category', category: c.label, handling: { ...(c.thisSideUp != null ? { thisSideUp: c.thisSideUp } : {}), ...(c.fragile != null ? { fragile: c.fragile } : {}) } };
  return { pack: DEFAULT_PACK, assumed: true, basis: 'default' };
}
/** An item a plan packs on an assumption, and which one. */
export interface AssumedItem {
  sku: string;
  basis: 'category' | 'default';
  category?: string;
  pack: Pack;
}
const dims = (p: Pack) => `${p.l} × ${p.w} × ${p.h} m`;
/** The items resting on a guess, one entry per SKU. */
export function assumedItems(groups: PieceGroup[]): AssumedItem[] {
  const out = new Map<string, AssumedItem>();
  for (const g of groups) if (g.assumed && !out.has(g.sku)) out.set(g.sku, { sku: g.sku, basis: g.basis === 'category' ? 'category' : 'default', ...(g.category ? { category: g.category } : {}), pack: g.pack });
  return [...out.values()];
}
/** The plan's warnings for items packed on a guess: one per type of goods, and one for the standard pallet. */
export function assumedChecks(items: AssumedItem[]): Check[] {
  const out: Check[] = [];
  const byCat = new Map<string, AssumedItem[]>();
  for (const a of items) if (a.basis === 'category') byCat.set(a.category ?? '', [...(byCat.get(a.category ?? '') ?? []), a]);
  for (const [cat, xs] of byCat) out.push({ level: 'warn', text: `No package size on file for ${xs.map((x) => x.sku).join(', ')}: packed as the guess for ${cat || 'its type of goods'}, a ${xs[0].pack.kind} of ${dims(xs[0].pack)}, ${xs[0].pack.maxStack} high (an assumption)` });
  const def = items.filter((a) => a.basis === 'default');
  if (def.length) out.push({ level: 'warn', text: `No package size on file for ${def.map((x) => x.sku).join(', ')}: taken as a 1.2 × 0.8 × 1.2 m pallet, two high` });
  return out;
}
const packVol = (p: Pack) => p.l * p.w * p.h;

// ---------- units ----------
export interface Axles {
  kind: 'truck' | 'semi';
  front: number; // metres from the front of the load space: the front axle (truck, negative: under the cab) or the kingpin (semi)
  rear: number; // the rear axle or axle group
  frontKg: number; // cargo allowance on the front axle or kingpin
  rearKg: number;
}
export interface UnitSpec {
  type: string;
  mode: 'ocean' | 'road';
  l: number; // inside, metres
  w: number;
  h: number;
  payloadKg: number;
  axles?: Axles;
}
/** Inside dimensions and payloads (payloads as in orders.ts). Axle allowances are sample figures. */
export const UNIT_SPECS: Record<string, UnitSpec> = {
  '20GP': { type: '20GP', mode: 'ocean', l: 5.9, w: 2.35, h: 2.39, payloadKg: 21700 },
  '40GP': { type: '40GP', mode: 'ocean', l: 12.03, w: 2.35, h: 2.39, payloadKg: 26500 },
  '40HC': { type: '40HC', mode: 'ocean', l: 12.03, w: 2.35, h: 2.69, payloadKg: 26500 },
  'Tata 407 (2.5 t)': { type: 'Tata 407 (2.5 t)', mode: 'road', l: 3.6, w: 2.0, h: 1.95, payloadKg: 2500, axles: { kind: 'truck', front: -1.2, rear: 2.4, frontKg: 900, rearKg: 2300 } },
  '20 ft SXL (7 t)': { type: '20 ft SXL (7 t)', mode: 'road', l: 6.1, w: 2.4, h: 2.2, payloadKg: 7000, axles: { kind: 'truck', front: -1.4, rear: 4.3, frontKg: 2400, rearKg: 6200 } },
  '32 ft MXL (15 t)': { type: '32 ft MXL (15 t)', mode: 'road', l: 9.75, w: 2.4, h: 2.65, payloadKg: 15000, axles: { kind: 'truck', front: -1.5, rear: 6.9, frontKg: 4400, rearKg: 12800 } },
  '13.6 m trailer': { type: '13.6 m trailer', mode: 'road', l: 13.6, w: 2.45, h: 2.7, payloadKg: 24000, axles: { kind: 'semi', front: 1.0, rear: 11.0, frontKg: 11500, rearKg: 15500 } },
};
export const unitSpec = (eq: Equipment): UnitSpec | null => (eq.mode === 'air' ? null : UNIT_SPECS[eq.type] ?? null);
/** Neither half of a container's length should carry more than this share of its cargo. */
export const HALF_LIMIT = 0.6;
/** The centre of gravity across a container's width should be within this share of the width from the middle. */
export const SIDE_LIMIT = 0.05;

// ---------- pieces ----------
export interface PieceGroup {
  orderId: string;
  ref: string;
  sku: string;
  description: string;
  pack: Pack;
  assumed: boolean;
  basis: PackBasis;
  category?: string;
  handling?: PackFound['handling']; // from the product master or the type of goods; pack3d's sample rules otherwise
  n: number; // packages
  kgEach: number;
}
type LoadOrder = Pick<Order, 'id' | 'ref' | 'lines'>;
/** The packages a line becomes: as many as its volume needs, sharing its weight equally. */
export function piecesOfLine(orderId: string, ref: string, line: OrderLine, master?: ProductMaster): PieceGroup {
  const f = packOf(line.sku, master);
  const byUnits = f.unitsPer && line.qty > 0 ? Math.ceil(line.qty / f.unitsPer - 1e-9) : 0;
  const n = Math.max(1, byUnits || Math.ceil(line.volumeCbm / packVol(f.pack) - 1e-9));
  return { orderId, ref, sku: line.sku, description: line.description, pack: f.pack, assumed: f.assumed, basis: f.basis, ...(f.category ? { category: f.category } : {}), ...(f.handling ? { handling: f.handling } : {}), n, kgEach: line.weightKg / n };
}
export const piecesOf = (orders: LoadOrder[], master?: ProductMaster): PieceGroup[] => orders.flatMap((o) => o.lines.map((l) => piecesOfLine(o.id, o.ref, l, master)));

// ---------- plans ----------
export interface Stack {
  orderId: string;
  ref: string;
  sku: string;
  x: number; // from the front of the load space, metres
  y: number; // from the left side
  l: number; // along the length
  w: number; // across
  h: number; // height of the column
  layers: number;
  kg: number;
  z?: number; // 3D plans (pack3d.ts): height of the box's bottom above the floor; columns stand on the floor
}
export type CheckLevel = 'ok' | 'warn' | 'stop';
export interface Check {
  level: CheckLevel;
  text: string;
}
export interface UnitPlan {
  index: number;
  spec: UnitSpec;
  stacks: Stack[];
  pieces: number;
  kg: number;
  cbm: number; // outside volume of the packages
  fillVol: number; // cbm over the inside volume
  fillWt: number; // kg over the payload
  floorM: number; // length of floor used from the front
  cogX: number; // centre of gravity along the length, from the front
  cogY: number; // across, from the left side
  axleFrontKg?: number;
  axleRearKg?: number;
  halfFrontKg?: number; // containers: cargo in the front and back halves
  halfBackKg?: number;
  checks: Check[];
}
export interface PackingPlan {
  mode: Equipment['mode'];
  type: string;
  planned: number; // units in the equipment plan
  units: UnitPlan[];
  unplaced: { group: PieceGroup; n: number; why: string }[];
  pieces: number;
  assumedSkus: string[]; // SKUs packed on a guess (their type of goods or the standard pallet) because no package is on file
  assumed: AssumedItem[]; // the same SKUs, each with the guess it rests on
  packs: Record<string, Pack>; // the package each SKU was packed as
  arrangement: 'heaviest first' | 'order by order' | 'heaviest in the middle' | '';
  checks: Check[];
}

interface Column {
  g: PieceGroup;
  across: number;
  along: number;
  layers: number;
}
interface Row {
  depth: number;
  used: number; // width used
  stacks: { c: Column; y: number }[];
}

/** Columns for a group in a unit: the floor orientation that uses most of the width, and the layers the height and the package allow. */
function columnsOf(g: PieceGroup, s: UnitSpec): { across: number; along: number; perColumn: number } | null {
  const layers = Math.min(g.pack.maxStack, Math.floor(s.h / g.pack.h + 1e-9));
  if (layers < 1) return null;
  const opts = [
    { across: g.pack.w, along: g.pack.l },
    { across: g.pack.l, along: g.pack.w },
  ].filter((o) => o.across <= s.w + 1e-9 && o.along <= s.l + 1e-9);
  if (!opts.length) return null;
  const use = (o: { across: number }) => (Math.floor(s.w / o.across + 1e-9) * o.across) / s.w;
  opts.sort((a, b) => use(b) - use(a) || a.along - b.along);
  return { ...opts[0], perColumn: layers };
}

/** Packs the groups in this order into as many units of the spec as needed: rows of columns from the front. */
function packInto(groups: PieceGroup[], s: UnitSpec, maxUnits: number) {
  const units: Row[][] = [];
  const unitKg: number[] = [];
  const unplaced: PackingPlan['unplaced'] = [];
  let rows: Row[] = [];
  let lengthUsed = 0;
  let kg = 0;
  const close = () => {
    if (rows.length) {
      units.push(rows);
      unitKg.push(kg);
    }
    rows = [];
    lengthUsed = 0;
    kg = 0;
  };
  for (const g of groups) {
    const col = columnsOf(g, s);
    if (!col) {
      unplaced.push({ group: g, n: g.n, why: `a ${g.pack.kind} of ${g.pack.l}×${g.pack.w}×${g.pack.h} m does not fit inside a ${s.type}` });
      continue;
    }
    if (g.kgEach > s.payloadKg) {
      unplaced.push({ group: g, n: g.n, why: `one package weighs more than a ${s.type} carries` });
      continue;
    }
    let left = g.n;
    while (left > 0) {
      if (units.length >= maxUnits) {
        unplaced.push({ group: g, n: left, why: `more than ${maxUnits} units would be needed` });
        left = 0;
        break;
      }
      const room = s.payloadKg - kg;
      const layers = Math.min(col.perColumn, left, Math.floor(room / g.kgEach + 1e-9));
      if (layers < 1) {
        close();
        continue;
      }
      // the current row takes the column if it is as deep or deeper and has width left
      let row = rows[rows.length - 1];
      if (!row || row.used + col.across > s.w + 1e-9 || col.along > row.depth + 1e-9) {
        if (lengthUsed + col.along > s.l + 1e-9) {
          close();
          continue;
        }
        row = { depth: col.along, used: 0, stacks: [] };
        rows.push(row);
        lengthUsed += col.along;
      }
      row.stacks.push({ c: { g, across: col.across, along: col.along, layers }, y: row.used });
      row.used += col.across;
      kg += layers * g.kgEach;
      left -= layers;
    }
  }
  close();
  return { units, unplaced };
}

const rowKg = (r: Row) => r.stacks.reduce((a, st) => a + st.c.layers * st.c.g.kgEach, 0);

/** Lays rows out along the length (from `start`), centring each row across the width, and measures the unit. */
function measure(index: number, rows: Row[], s: UnitSpec, start: number): UnitPlan {
  const stacks: Stack[] = [];
  let x = start;
  for (const r of rows) {
    const off = (s.w - r.used) / 2;
    for (const st of r.stacks)
      stacks.push({
        orderId: st.c.g.orderId,
        ref: st.c.g.ref,
        sku: st.c.g.sku,
        x,
        y: off + st.y,
        l: st.c.along,
        w: st.c.across,
        h: st.c.layers * st.c.g.pack.h,
        layers: st.c.layers,
        kg: st.c.layers * st.c.g.kgEach,
      });
    x += r.depth;
  }
  return measureStacks(index, stacks, s, start);
}

/** Measures a unit from where its stacks or boxes stand: weight, volume, fill, centre of gravity, and the axle or
 * balance checks. Shared by the column planner and the 3D planner (pack3d.ts); `start` is how far the cargo was
 * moved back from the front, for the bracing note. */
export function measureStacks(index: number, stacks: Stack[], s: UnitSpec, start: number): UnitPlan {
  const kg = stacks.reduce((a, st) => a + st.kg, 0);
  const cbm = stacks.reduce((a, st) => a + st.l * st.w * st.h, 0);
  const pieces = stacks.reduce((a, st) => a + st.layers, 0);
  const cogX = kg ? stacks.reduce((a, st) => a + st.kg * (st.x + st.l / 2), 0) / kg : 0;
  const cogY = kg ? stacks.reduce((a, st) => a + st.kg * (st.y + st.w / 2), 0) / kg : s.w / 2;
  const u: UnitPlan = {
    index,
    spec: s,
    stacks,
    pieces,
    kg,
    cbm,
    fillVol: cbm / (s.l * s.w * s.h),
    fillWt: kg / s.payloadKg,
    floorM: stacks.reduce((a, st) => Math.max(a, st.x + st.l), 0),
    cogX,
    cogY,
    checks: [],
  };
  const t = (n: number) => `${Math.round(n).toLocaleString('en-IN')} kg`;
  u.checks.push({ level: 'ok', text: `${t(kg)} of ${t(s.payloadKg)} payload` });
  if (s.axles) {
    const a = s.axles;
    u.axleRearKg = (kg * (cogX - a.front)) / (a.rear - a.front);
    u.axleFrontKg = kg - u.axleRearKg;
    const fName = a.kind === 'semi' ? 'Kingpin' : 'Front axle';
    const rName = a.kind === 'semi' ? 'Trailer axles' : 'Rear axle';
    for (const [name, got, cap] of [
      [fName, u.axleFrontKg, a.frontKg],
      [rName, u.axleRearKg, a.rearKg],
    ] as const)
      u.checks.push(got > cap + 0.5 ? { level: 'stop', text: `${name} over by ${t(got - cap)} (${t(got)} of ${t(cap)} cargo allowance)` } : { level: 'ok', text: `${name} ${t(got)} of ${t(cap)} cargo allowance` });
  } else {
    // container: weight in each half of the length, a stack split where it crosses the middle
    const mid = s.l / 2;
    let front = 0;
    for (const st of stacks) front += st.kg * Math.min(1, Math.max(0, (mid - st.x) / st.l));
    u.halfFrontKg = front;
    u.halfBackKg = kg - front;
    const heavy = Math.max(front, kg - front);
    if (kg > 0 && heavy > HALF_LIMIT * kg + 0.5) u.checks.push({ level: 'warn', text: `${Math.round((heavy / kg) * 100)}% of the weight is in the ${front > kg - front ? 'front' : 'door'} half (keep each half under ${Math.round(HALF_LIMIT * 100)}%)` });
    else u.checks.push({ level: 'ok', text: `Weight split ${Math.round((front / (kg || 1)) * 100)}/${Math.round(((kg - front) / (kg || 1)) * 100)} between front and door halves` });
  }
  if (start > 0.05) u.checks.push({ level: 'ok', text: `Cargo starts ${start.toFixed(1)} m from the ${s.axles ? 'headboard to keep the front axle within its allowance' : 'front wall to centre the weight'}: brace the gap` });
  if (Math.abs(cogY - s.w / 2) > SIDE_LIMIT * s.w) u.checks.push({ level: 'warn', text: `Centre of gravity ${(cogY - s.w / 2).toFixed(2)} m off the middle across the width` });
  return u;
}

/** One of the row orders tried: the heaviest rows in the middle of the block, which pulls the weight off the rear axle and the door. */
function arrange(rows: Row[], how: PackingPlan['arrangement']): Row[] {
  if (how !== 'heaviest in the middle') return rows;
  // heaviest rows in the middle, lighter ones alternately before and after
  const sorted = [...rows].sort((a, b) => rowKg(b) - rowKg(a));
  const out: Row[] = [];
  sorted.forEach((r, i) => (i % 2 ? out.unshift(r) : out.push(r)));
  return out;
}

function sortGroups(groups: PieceGroup[], how: PackingPlan['arrangement']): PieceGroup[] {
  const density = (g: PieceGroup) => g.kgEach / (g.pack.l * g.pack.w);
  if (how === 'order by order') return [...groups];
  // deepest packages first keeps rows square; the heavier per square metre first within that
  return [...groups].sort((a, b) => density(b) - density(a) || Math.max(b.pack.l, b.pack.w) - Math.max(a.pack.l, a.pack.w));
}

/** True when a comes before b, comparing element by element. */
const lexLess = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 1e-6) return a[i] < b[i];
  return false;
};

const penalty = (u: UnitPlan) => {
  if (u.spec.axles) return Math.max(0, (u.axleFrontKg ?? 0) - u.spec.axles.frontKg) + Math.max(0, (u.axleRearKg ?? 0) - u.spec.axles.rearKg);
  return Math.max(0, Math.max(u.halfFrontKg ?? 0, u.halfBackKg ?? 0) - HALF_LIMIT * u.kg);
};

/** The packing plan for some orders in an equipment type. Air has none: it flies loose or on the airline's pallets. */
export function planPacking(orders: LoadOrder[], eq: Equipment, maxUnits = 40, master?: ProductMaster): PackingPlan {
  const groups = piecesOf(orders, master);
  const pieces = groups.reduce((a, g) => a + g.n, 0);
  const assumed = assumedItems(groups);
  const assumedSkus = assumed.map((a) => a.sku);
  const packs = Object.fromEntries(groups.map((g) => [g.sku, g.pack]));
  const s = unitSpec(eq);
  const planned = eq.mode === 'air' ? 0 : eq.count;
  if (!s) {
    const lcl = eq.mode === 'ocean' && eq.type === 'LCL';
    const why = eq.mode === 'air' ? 'Air cargo flies loose or on the airline’s pallets, so there is no container or truck to pack.' : lcl ? 'LCL goes in a container the consolidator packs with other shippers’ goods, so there is no box to plan.' : `No inside dimensions on file for ${eq.type}.`;
    return { mode: eq.mode, type: eq.type, planned: lcl ? 0 : planned, units: [], unplaced: [], pieces, assumedSkus, assumed, packs, arrangement: '', checks: [{ level: eq.mode === 'air' || lcl ? 'ok' : 'warn', text: why }] };
  }
  let best: PackingPlan | null = null;
  let bestScore: number[] = [];
  for (const how of ['heaviest first', 'order by order', 'heaviest in the middle'] as const) {
    const { units, unplaced } = packInto(sortGroups(groups, how), s, maxUnits);
    const plans = units.map((rows, i) => {
      const ordered = arrange(rows, how);
      const probe = measure(i + 1, ordered, s, 0);
      const free = s.l - probe.floorM;
      let startAt: number;
      if (s.axles) {
        // a truck: load against the headboard unless that overloads the front axle; then slide the block back
        // just far enough that the rear axle takes kg − front allowance, if the free length allows it
        const a = s.axles;
        const need = probe.kg > 0 ? ((probe.kg - a.frontKg) * (a.rear - a.front)) / probe.kg + a.front - probe.cogX : 0;
        startAt = Math.min(Math.max(0, need), free);
      } else {
        // a container: slide the block so its weight sits as near the middle as the free length allows
        startAt = Math.min(Math.max(0, s.l / 2 - probe.cogX), free);
      }
      return startAt > 0.05 ? measure(i + 1, ordered, s, startAt) : probe;
    });
    const plan: PackingPlan = { mode: eq.mode, type: s.type, planned, units: plans, unplaced, pieces, assumedSkus, assumed, packs, arrangement: how, checks: [] };
    const score = [unplaced.reduce((a, u) => a + u.n, 0), plans.length, plans.reduce((a, u) => a + penalty(u), 0), plans.reduce((a, u) => a + Math.abs(u.cogX - u.spec.l / 2), 0)];
    const better = !best || lexLess(score, bestScore);
    if (better) {
      best = plan;
      bestScore = score;
    }
  }
  const plan = best!;
  const n = plan.units.length;
  if (plan.unplaced.length) plan.checks.push({ level: 'stop', text: `${plan.unplaced.reduce((a, u) => a + u.n, 0)} package${plan.unplaced.reduce((a, u) => a + u.n, 0) === 1 ? '' : 's'} could not be placed` });
  if (n > planned) plan.checks.push({ level: 'warn', text: `Packs into ${n} × ${s.type}, against ${planned} planned by volume and weight: packages leave gaps the planner does not count` });
  else if (n < planned) plan.checks.push({ level: 'ok', text: `Packs into ${n} × ${s.type}, fewer than the ${planned} planned` });
  else plan.checks.push({ level: 'ok', text: `Packs into the ${n} × ${s.type} planned` });
  const worst = plan.units.flatMap((u) => u.checks).filter((c) => c.level !== 'ok');
  if (worst.length) plan.checks.push(...worst.map((c) => ({ ...c })));
  plan.checks.push(...assumedChecks(assumed));
  return plan;
}

// ---------- summary figures ----------
export interface Spread {
  low: number;
  high: number;
  mean: number; // weighted by unit: the total over the total capacity
}
/** Fill by volume and by weight, and floor used, across the units: lowest, highest and the load as a whole. */
export function fillOf(plan: PackingPlan): { vol: Spread; wt: Spread; floor: Spread } | null {
  const u = plan.units;
  if (!u.length) return null;
  const s = u[0].spec;
  const spread = (f: (x: UnitPlan) => number, whole: number): Spread => ({ low: Math.min(...u.map(f)), high: Math.max(...u.map(f)), mean: whole });
  return {
    vol: spread((x) => x.fillVol, u.reduce((a, x) => a + x.cbm, 0) / (u.length * s.l * s.w * s.h)),
    wt: spread((x) => x.fillWt, u.reduce((a, x) => a + x.kg, 0) / (u.length * s.payloadKg)),
    floor: spread((x) => x.floorM / s.l, u.reduce((a, x) => a + x.floorM, 0) / (u.length * s.l)),
  };
}

export interface FitCheck {
  together: PackingPlan;
  separately: PackingPlan[]; // each member order on its own, in the equipment the finder gave it
  unitsTogether: number;
  unitsSeparately: number;
  fitsAsPriced: boolean; // the group packs into the units the finder priced
  pieces: number;
  cbm: number;
  perPieceSeparately: number; // rupees
  perPieceTogether: number;
  perCbmSeparately: number;
  perCbmTogether: number;
  /** nobody has an agreed rate for the group, so the costs above are not known (#1514) */
  noRate?: boolean;
}
/** What fits if a consolidation group travels together, and the cost of a package and a cbm before and after. */
export function combineFit(c: Candidate, master?: ProductMaster): FitCheck {
  const orders = c.members.map((m) => m.order);
  const together = planPacking(orders, c.together, 40, master);
  const separately = orders.map((o, i) => planPacking([o], c.separately[i] ?? buildEquipment(c.laneId, o.weightKg, o.volumeCbm), 40, master));
  const pieces = together.pieces;
  const cbm = c.volumeCbm;
  const units = (p: PackingPlan) => (p.mode === 'air' || p.type === 'LCL' ? 0 : Math.max(p.units.length, p.planned));
  return {
    together,
    separately,
    unitsTogether: units(together),
    unitsSeparately: separately.reduce((a, p) => a + units(p), 0),
    fitsAsPriced: together.mode === 'air' || (together.units.length <= together.planned && !together.unplaced.length),
    pieces,
    cbm,
    perPieceSeparately: pieces ? c.costSeparately / pieces : 0,
    perPieceTogether: pieces ? c.costTogether / pieces : 0,
    perCbmSeparately: cbm ? c.costSeparately / cbm : 0,
    perCbmTogether: cbm ? c.costTogether / cbm : 0,
    ...(c.noRate ? { noRate: true } : {}),
  };
}
