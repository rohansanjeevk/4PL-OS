// The product master (#462): the real package of each item, and a guess by type of goods where an item has none.
//
// An item (SKU) carries its package type, outside length, width and height, gross weight per package, units per
// package, whether it may be stacked and how high, this side up and fragile. Items are typed in under Network →
// Master data → Items or imported from a spreadsheet, each write an event (PRODUCT_SET, PRODUCTS_IMPORTED), and the
// master is projected from those events like everything else.
//
// Where an item has no package size on file, the planners use the guess for its type of goods (PRODUCT_CATEGORY_SET,
// admin only): a density and a package per type. The starting types below are assumptions, said as such on every
// plan that uses them; an admin changes or removes them. Network design reads the same densities for a shipment that
// carries a weight but no volume. The fallback order (`packOf` in loading.ts): the item's own package, then (sandbox
// only) the simulator's sample sizes, then its type of goods, then the standard pallet.
//
// Nothing here reads the simulator. Sample items for "Try a sample file" are made only where the screen allows
// sample data (the sandbox).
import type { Pack } from './loading';
import { PACKAGING } from './loading';
import { hash } from './ids';
import type { RowError, SheetMapping } from './sheets';
import { missingFields, normHeader, sheetNum, toRecords } from './sheets';
import type { FamilyId } from './eventfamily';
import { MergedMap, mergedIds } from './mergedids';

export const PACK_KINDS: Pack['kind'][] = ['carton', 'pallet', 'drum pallet', 'rack', 'crate'];

export interface Product {
  sku: string;
  clientId?: string;
  description?: string;
  category?: string; // a type of goods id
  pack?: Pack['kind'];
  l?: number; // metres, outside
  w?: number;
  h?: number;
  grossKg?: number; // one package, goods and packing
  unitsPer?: number; // units of the item in one package
  maxStack?: number; // layers, counting the bottom one; 1 = not for stacking
  thisSideUp?: boolean;
  fragile?: boolean;
}
export interface Category {
  id: string;
  label: string;
  kgPerCbm: number; // assumed density of the goods as packed
  pack: Pack;
  thisSideUp?: boolean;
  fragile?: boolean;
}
export type ProductEvent =
  | { type: 'PRODUCT_SET'; product: Product; removed?: boolean; via?: string }
  | { type: 'PRODUCTS_IMPORTED'; products: Product[]; via: string }
  | { type: 'PRODUCT_CATEGORY_SET'; category: Category; removed?: boolean };

/** Security-pack family of each ProductEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const PRODUCT_EVENT_FAMILY: Record<ProductEvent['type'], FamilyId> = {
  PRODUCT_SET: 'reference',
  PRODUCTS_IMPORTED: 'reference',
  PRODUCT_CATEGORY_SET: 'reference',
};

/** Starting guesses by type of goods: assumptions, not measurements. An admin changes them under Master data → Items. */
export const STARTER_CATEGORIES: Category[] = [
  { id: 'general', label: 'General goods', kgPerCbm: 250, pack: { kind: 'pallet', l: 1.2, w: 0.8, h: 1.2, maxStack: 2 } },
  { id: 'appliances', label: 'Household appliances', kgPerCbm: 150, pack: { kind: 'carton', l: 0.7, w: 0.6, h: 0.9, maxStack: 3 }, thisSideUp: true },
  { id: 'pharma', label: 'Pharmaceuticals', kgPerCbm: 300, pack: { kind: 'pallet', l: 1.2, w: 1.0, h: 1.3, maxStack: 2 } },
  { id: 'apparel', label: 'Apparel in cartons', kgPerCbm: 200, pack: { kind: 'carton', l: 0.6, w: 0.4, h: 0.4, maxStack: 8 } },
  { id: 'auto-parts', label: 'Auto parts', kgPerCbm: 500, pack: { kind: 'crate', l: 1.2, w: 1.0, h: 0.8, maxStack: 3 } },
];

export interface ProductMaster {
  items: Map<string, Product>;
  categories: Map<string, Category>;
  /** items merged as duplicates (#744): a merged SKU -> the SKU it now reads as. `items` answers to both */
  merged?: ReadonlyMap<string, string>;
  /** the simulator's sample sizes count as items on file (the sandbox only) */
  samples: boolean;
}

// ---------- checks ----------
const inRange = (x: unknown, lo: number, hi: number) => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const isInt = (x: unknown, lo: number, hi: number) => inRange(x, lo, hi) && Number.isInteger(x);
/** True when the item gives a whole package size. */
export const hasSize = (p: Pick<Product, 'l' | 'w' | 'h'>) => p.l != null && p.w != null && p.h != null;

/** The queues the Items list filters by (#2066): needs attention is no package size on file (the
 *  planner packs it on a guess) or no gross weight; handling marked is this side up, fragile or
 *  not for stacking, the same facts each row states. Needs attention and size-and-weight-on-file
 *  partition the list, and an item can be both no size and no weight. */
export type ProductQueue = 'attention' | 'nosize' | 'noweight' | 'handling' | 'complete' | 'all';
export function filterProducts<T extends Pick<Product, 'l' | 'w' | 'h' | 'grossKg' | 'maxStack' | 'thisSideUp' | 'fragile'>>(items: readonly T[], queue: ProductQueue): T[] {
  if (queue === 'all') return [...items];
  return items.filter((p) => {
    const noSize = !hasSize(p);
    const noWeight = p.grossKg == null;
    switch (queue) {
      case 'attention':
        return noSize || noWeight;
      case 'nosize':
        return noSize;
      case 'noweight':
        return noWeight;
      case 'handling':
        return !!p.thisSideUp || !!p.fragile || p.maxStack === 1;
      case 'complete':
        return !noSize && !noWeight;
    }
  });
}

/** What is wrong with an item, in words; empty when it may be written. `categories` are the types of goods on file. */
export function productErrors(p: Product, categories?: ReadonlyMap<string, Category>): string[] {
  const e: string[] = [];
  if (!p || typeof p.sku !== 'string' || !p.sku.trim()) return ['an item needs a SKU'];
  if (p.sku.length > 64 || /[|\n]/.test(p.sku)) e.push(`SKU "${p.sku.slice(0, 20)}" is longer than 64 characters or holds | or a line break`);
  const dims = [p.l, p.w, p.h].filter((x) => x != null).length;
  if (dims > 0 && dims < 3) e.push('give length, width and height together, or none of them');
  for (const [k, v] of [['length', p.l], ['width', p.w], ['height', p.h]] as const) if (v != null && !inRange(v, 0.05, 15)) e.push(`${k} ${v} m is not between 0.05 and 15 m`);
  if (p.grossKg != null && !inRange(p.grossKg, 0.01, 40000)) e.push(`gross weight ${p.grossKg} kg is not between 0.01 and 40,000 kg a package`);
  if (p.unitsPer != null && !isInt(p.unitsPer, 1, 100000)) e.push(`units per package ${p.unitsPer} is not a whole number from 1 to 100,000`);
  if (p.maxStack != null && !isInt(p.maxStack, 1, 20)) e.push(`stacking ${p.maxStack} high is not a whole number from 1 to 20`);
  if (p.pack != null && !PACK_KINDS.includes(p.pack)) e.push(`package type "${p.pack}" is not one of ${PACK_KINDS.join(', ')}`);
  if (p.category != null && categories && !categories.has(p.category)) e.push(`type of goods "${p.category}" is not on file`);
  if (!hasSize(p) && !p.category) e.push('give a package size or a type of goods, or the item tells the planner nothing');
  if (p.description != null && p.description.length > 120) e.push('description is longer than 120 characters');
  return e;
}

export function categoryErrors(c: Category): string[] {
  const e: string[] = [];
  if (!c || typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(c.id)) e.push('a type of goods needs an id of lower-case letters, digits and dashes');
  if (!c?.label?.trim() || c.label.length > 60) e.push('a type of goods needs a name of up to 60 characters');
  if (!inRange(c?.kgPerCbm, 20, 3000)) e.push(`density ${c?.kgPerCbm} kg per cbm is not between 20 and 3,000`);
  const p = c?.pack;
  if (!p || !PACK_KINDS.includes(p.kind)) e.push('the guessed package needs a type');
  else {
    for (const [k, v] of [['length', p.l], ['width', p.w], ['height', p.h]] as const) if (!inRange(v, 0.05, 15)) e.push(`package ${k} ${v} m is not between 0.05 and 15 m`);
    if (!isInt(p.maxStack, 1, 20)) e.push(`stacking ${p.maxStack} high is not a whole number from 1 to 20`);
  }
  return e;
}

/** Drops empty fields so two records compare by what they say. */
export function cleanProduct(p: Product): Product {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== '') out[k] = typeof v === 'string' ? v.trim() : v;
  return out as unknown as Product;
}
const canon = (p: Product) => JSON.stringify(Object.entries(cleanProduct(p)).sort((x, y) => x[0].localeCompare(y[0])));
export const sameProduct = (a: Product, b: Product) => canon(a) === canon(b);

/** Why a merged SKU cannot be written: it reads as the item that stayed. */
export const mergedSkuNote = (sku: string, kept: string) => `${sku} was merged into ${kept}: change ${kept} instead`;

// ---------- projection ----------
type Ev = { type: string; recordedAt?: number };
/** The product master from the log, in recorded order: the latest write per SKU and per type of goods wins, each
 *  checked again (an item naming a type no longer on file keeps its size but loses the type). */
export function projectProducts(events: Iterable<Ev>, samples = false): ProductMaster {
  const all = [...events];
  const ids = mergedIds(all);
  const merged = new Map<string, string>();
  const categories = new Map(STARTER_CATEGORIES.map((c) => [c.id, c] as const));
  const items = new Map<string, Product>();
  const list = all.filter((e) => e.type === 'PRODUCT_SET' || e.type === 'PRODUCTS_IMPORTED' || e.type === 'PRODUCT_CATEGORY_SET');
  list.sort((a, b) => (a.recordedAt ?? 0) - (b.recordedAt ?? 0));
  const put = (p: Product | undefined, removed?: boolean) => {
    if (!p || typeof p.sku !== 'string') return;
    // a duplicate merged into another item is not an item of its own, whatever was written for it before or since
    const kept = ids.item(p.sku);
    if (kept !== p.sku) return void merged.set(p.sku, kept);
    if (removed) return void items.delete(p.sku);
    if (productErrors(p).length) return;
    items.set(p.sku, cleanProduct(p.clientId ? { ...p, clientId: ids.client(p.clientId) } : p));
  };
  for (const e of list) {
    const x = e as Ev & Partial<ProductEvent> & Record<string, unknown>;
    if (x.type === 'PRODUCT_CATEGORY_SET') {
      const c = x.category as Category | undefined;
      if (!c || categoryErrors(c).length) continue;
      if (x.removed) categories.delete(c.id);
      else categories.set(c.id, c);
    } else if (x.type === 'PRODUCT_SET') put(x.product as Product, x.removed as boolean | undefined);
    else if (Array.isArray(x.products)) for (const p of x.products as Product[]) put(p);
  }
  for (const [sku, p] of items)
    if (p.category && !categories.has(p.category)) {
      const { category: _gone, ...rest } = p;
      if (hasSize(rest)) items.set(sku, rest);
      else items.delete(sku);
    }
  return { items: ids.none ? items : new MergedMap(items, ids.item), categories, merged, samples };
}

let memo: { ev: unknown; samples: boolean; m: ProductMaster } | null = null;
/** `projectProducts`, kept while the log and the workspace are the same (screens call it on every render). */
export function productMaster(events: Ev[], samples: boolean): ProductMaster {
  if (memo?.ev !== events || memo.samples !== samples) memo = { ev: events, samples, m: projectProducts(events, samples) };
  return memo.m;
}

// ---------- density (network design) ----------
/** Density of the goods on some lines, kg per cbm: an item's own (gross weight over its package's outside volume),
 *  else its type of goods' guess; weighted by quantity. Null when no line's item is on file (the caller's default stands). */
export function densityOf(master: ProductMaster, lines: { sku: string; qty?: number }[] | undefined): { kgPerCbm: number; basis: 'master' | 'category' } | null {
  if (!lines?.length) return null;
  let w = 0;
  let sum = 0;
  let guessed = false;
  for (const l of lines) {
    const p = master.items.get(l.sku);
    if (!p) continue;
    let d: number | null = null;
    if (hasSize(p) && p.grossKg) d = p.grossKg / (p.l! * p.w! * p.h!);
    else if (p.category && master.categories.get(p.category)) {
      d = master.categories.get(p.category)!.kgPerCbm;
      guessed = true;
    }
    if (d == null) continue;
    const q = Math.max(1, l.qty ?? 1);
    w += q;
    sum += d * q;
  }
  return w ? { kgPerCbm: sum / w, basis: guessed ? 'category' : 'master' } : null;
}

// ---------- spreadsheet ----------
const yes = (s: string): boolean | undefined => {
  const t = s.trim().toLowerCase();
  if (!t) return undefined;
  if (['y', 'yes', 'true', '1', 'x', 'ja'].includes(t)) return true;
  if (['n', 'no', 'false', '0', 'nee'].includes(t)) return false;
  return undefined;
};
/** A length in metres; a column headed in cm or mm is read in those. */
const metres = (raw: string, header: string) => {
  const n = sheetNum(raw);
  if (!Number.isFinite(n)) return n;
  const h = normHeader(header);
  return /mm$|mm[^a-z]|millim/.test(h) ? n / 1000 : /cm$|cm[^a-z]|centim/.test(h) ? n / 100 : n;
};
const kindFrom = (s: string): Pack['kind'] | undefined => {
  const t = s.trim().toLowerCase();
  if (!t) return undefined;
  if (/drum/.test(t)) return 'drum pallet';
  if (/pallet|skid/.test(t)) return 'pallet';
  if (/carton|box|case/.test(t)) return 'carton';
  if (/rack|hang/.test(t)) return 'rack';
  if (/crate/.test(t)) return 'crate';
  return undefined;
};
const categoryFrom = (s: string, cats: ReadonlyMap<string, Category>): string | undefined | null => {
  const t = s.trim().toLowerCase();
  if (!t) return undefined;
  for (const c of cats.values()) if (c.id === t || c.label.toLowerCase() === t) return c.id;
  return null;
};

export interface ProductRead {
  products: Product[];
  errors: RowError[];
  rows: number;
  counts: { added: number; changed: number; unchanged: number };
}
/** Items from a sheet, one row per SKU, each checked. A row for an item already on file replaces it (fields the row
 *  leaves empty are kept); a row that says the same is left alone. */
export function readProducts(rows: string[][], m: SheetMapping, master: Pick<ProductMaster, 'items' | 'categories' | 'merged'>): ProductRead {
  const { records } = toRecords(rows);
  const miss = missingFields(m, 'products');
  const counts = { added: 0, changed: 0, unchanged: 0 };
  if (miss.length) return { products: [], errors: [{ row: 1, msg: `Missing columns: ${miss.join(', ')}` }], rows: records.length, counts };
  const out = new Map<string, Product>();
  const errors: RowError[] = [];
  for (const { row, r } of records) {
    const g = (k: string) => (m[k] ? (r[m[k]] ?? '').trim() : '');
    const err: string[] = [];
    const sku = g('sku');
    const n = (k: string) => (g(k) === '' ? undefined : sheetNum(g(k)));
    const len = (k: string) => (g(k) === '' ? undefined : metres(g(k), m[k]));
    const p: Product = { sku };
    if (g('client')) p.clientId = g('client').toUpperCase();
    if (g('description')) p.description = g('description');
    const cat = categoryFrom(g('category'), master.categories);
    if (cat === null) err.push(`unknown type of goods "${g('category')}"; add it under Types of goods first`);
    else if (cat) p.category = cat;
    const kind = kindFrom(g('pack'));
    if (g('pack') && !kind) err.push(`unknown package type "${g('pack')}"; use ${PACK_KINDS.join(', ')}`);
    else if (kind) p.pack = kind;
    for (const k of ['l', 'w', 'h'] as const) {
      const v = len(k);
      if (v !== undefined && !Number.isFinite(v)) err.push(`unreadable ${k === 'l' ? 'length' : k === 'w' ? 'width' : 'height'} "${g(k)}"`);
      else if (v !== undefined) p[k] = Math.round(v * 1000) / 1000;
    }
    for (const [k, f] of [['kg', 'grossKg'], ['units', 'unitsPer'], ['maxStack', 'maxStack']] as const) {
      const v = n(k);
      if (v !== undefined && !Number.isFinite(v)) err.push(`unreadable ${k === 'kg' ? 'gross weight' : k === 'units' ? 'units per package' : 'stacking height'} "${g(k)}"`);
      else if (v !== undefined) p[f] = v;
    }
    for (const [k, f] of [['stackable', 'stackable'], ['up', 'thisSideUp'], ['fragile', 'fragile']] as const) {
      if (!g(k)) continue;
      const v = yes(g(k));
      if (v === undefined) err.push(`"${g(k)}" under ${k === 'up' ? 'this side up' : k} is not yes or no`);
      else if (f === 'stackable') {
        if (!v) p.maxStack = 1;
        else if (p.maxStack === 1) err.push('marked stackable but only one high');
      } else p[f] = v;
    }
    if (!err.length && out.has(sku)) err.push(`a second row for SKU ${sku}`);
    const kept = master.merged?.get(sku);
    if (kept) err.push(mergedSkuNote(sku, kept));
    const prev = master.items.get(sku);
    const merged = cleanProduct(prev ? { ...prev, ...p } : p);
    if (!err.length) err.push(...productErrors(merged, master.categories));
    if (err.length) {
      errors.push(...err.map((msg) => ({ row, msg })));
      continue;
    }
    if (!prev) counts.added++;
    else if (sameProduct(prev, merged)) {
      counts.unchanged++;
      continue;
    } else counts.changed++;
    out.set(sku, merged);
  }
  return { products: [...out.values()], errors, rows: records.length, counts };
}

/** The import's events, 200 items to a document (CLAUDE.md: batch events into documents), each with its key. */
export function importBatches(products: Product[], via: string): { event: Extract<ProductEvent, { type: 'PRODUCTS_IMPORTED' }>; key: string }[] {
  const out: { event: Extract<ProductEvent, { type: 'PRODUCTS_IMPORTED' }>; key: string }[] = [];
  for (let i = 0; i < products.length; i += 200) {
    const part = products.slice(i, i + 200);
    out.push({ event: { type: 'PRODUCTS_IMPORTED', products: part, via: via.slice(0, 120) }, key: `imp:${hash(JSON.stringify(part))}` });
  }
  return out;
}

export const PRODUCT_HEADER = ['SKU', 'Client', 'Description', 'Type of goods', 'Package type', 'Length m', 'Width m', 'Height m', 'Gross weight kg', 'Units per package', 'Stackable', 'Stack height', 'This side up', 'Fragile'];
const yn = (b: boolean | undefined) => (b == null ? '' : b ? 'yes' : 'no');
export const productRow = (p: Product) => [p.sku, p.clientId ?? '', p.description ?? '', p.category ?? '', p.pack ?? '', String(p.l ?? ''), String(p.w ?? ''), String(p.h ?? ''), String(p.grossKg ?? ''), String(p.unitsPer ?? ''), p.maxStack == null ? '' : p.maxStack > 1 ? 'yes' : 'no', String(p.maxStack ?? ''), yn(p.thisSideUp), yn(p.fragile)];

/** Sample items for the sandbox's "Try a sample file" (the screen offers it only where sample data is allowed): the
 *  simulator's sample sizes, one item with only a type of goods, and one row with a problem. */
export function sampleProductRows(handling: Record<string, { thisSideUp?: boolean; fragile?: boolean; noStack?: boolean }>): string[][] {
  const rows = [PRODUCT_HEADER];
  for (const [sku, p] of Object.entries(PACKAGING)) {
    const h = handling[sku] ?? {};
    const kg = Math.round(p.l * p.w * p.h * 180);
    rows.push(productRow({ sku, clientId: sku.slice(0, 3), pack: p.kind, l: p.l, w: p.w, h: p.h, grossKg: kg, unitsPer: p.kind === 'carton' ? 1 : 20, maxStack: h.noStack ? 1 : p.maxStack, thisSideUp: h.thisSideUp, fragile: h.fragile }));
  }
  rows.push(productRow({ sku: 'KES-DW-12', clientId: 'KES', description: 'Dishwasher, size not measured yet', category: 'appliances' }));
  rows.push(['KES-TV-55', 'KES', 'Television 55 in', '', 'carton', '1.4', '0.2', '', '', '', '', '', 'yes', 'yes']);
  return rows;
}
