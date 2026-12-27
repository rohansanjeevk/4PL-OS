// The product master (#462): import and its checks, the projection from events, the fallback order in packOf,
// plans listing the items packed on a guess, handling rules from the master, and network design's density.
import { ok, done } from './_ok';
import { DEFAULT_PACK, PACKAGING, packOf, piecesOfLine, planPacking } from '../../src/kernel/loading';
import { boxesOf, choosePlan } from '../../src/kernel/pack3d';
import { labelsFor } from '../../src/kernel/cartonlabels';
import { densityOf, importBatches, productErrors, projectProducts, readProducts, sampleProductRows, STARTER_CATEGORIES, type Product, type ProductMaster } from '../../src/kernel/product';
import { guessMapping, toRecords } from '../../src/kernel/sheets';
import { HANDLING } from '../../src/kernel/pack3d';
import type { Equipment, OrderLine } from '../../src/kernel/orders';
import type { ShipmentState } from '../../src/kernel/types';

const eq = (type: string, mode: Equipment['mode'] = 'ocean'): Equipment => ({ mode, type, count: 1, utilVol: 0, utilWt: 0, label: `1 × ${type}` });
const line = (sku: string, volumeCbm: number, weightKg: number, qty = 1): OrderLine => ({ sku, description: sku, qty, volumeCbm, weightKg });
const order = (id: string, lines: OrderLine[]) => ({ id, ref: `PO-${id}`, lines });
let t = 1000;
const ev = (e: { type: string } & Record<string, unknown>) => ({ ...e, recordedAt: t++ });
const read = (rows: string[][], master: Pick<ProductMaster, 'items' | 'categories'>) => readProducts(rows, guessMapping(toRecords(rows).headers, 'products'), master);

// ---- import and validation
const empty = projectProducts([]);
ok('the starting types of goods are on file', STARTER_CATEGORIES.every((c) => empty.categories.has(c.id)) && empty.items.size === 0);
const rows = [
  ['SKU', 'Description', 'Type of goods', 'Package type', 'Length cm', 'Width cm', 'Height cm', 'Gross weight kg', 'Units per package', 'Stackable', 'Stack height', 'This side up', 'Fragile'],
  ['TV-55', 'Television 55 in', 'appliances', 'carton', '140', '20', '85', '22', '1', 'no', '', 'yes', 'yes'],
  ['DW-12', 'Dishwasher', 'Household appliances', '', '', '', '', '', '', '', '', '', ''],
  ['BAD-1', 'Half a size', '', 'carton', '50', '40', '', '', '', '', '', '', ''],
  ['BAD-2', 'Unknown type', 'spaceships', '', '', '', '', '', '', '', '', '', ''],
  ['BAD-3', 'Nothing useful', '', '', '', '', '', '', '', '', '', '', ''],
  ['BAD-4', 'Bad flag', '', 'carton', '50', '40', '30', '', '', 'maybe', '', '', ''],
  ['BAD-5', 'Too big', '', 'crate', '2000', '40', '30', '', '', '', '', '', ''],
  ['TV-55', 'Second row', 'appliances', '', '', '', '', '', '', '', '', '', ''],
];
const r = read(rows, empty);
ok('good rows import', r.products.length === 2 && r.counts.added === 2, JSON.stringify(r.products));
const tv = r.products.find((p) => p.sku === 'TV-55')!;
ok('a column headed cm is read in centimetres', tv.l === 1.4 && tv.w === 0.2 && tv.h === 0.85);
ok('not stackable means one high', tv.maxStack === 1 && tv.thisSideUp === true && tv.fragile === true);
ok('a type of goods matches by its name', r.products.find((p) => p.sku === 'DW-12')?.category === 'appliances');
const rowsWithErr = new Set(r.errors.map((e) => e.row));
ok('half a size is refused', rowsWithErr.has(4));
ok('an unknown type of goods is refused', r.errors.some((e) => e.row === 5 && /unknown type of goods/.test(e.msg)));
ok('an item with neither size nor type is refused', r.errors.some((e) => e.row === 6 && /package size or a type of goods/.test(e.msg)));
ok('a yes/no that is neither is refused', r.errors.some((e) => e.row === 7 && /not yes or no/.test(e.msg)));
ok('a size out of range is refused', r.errors.some((e) => e.row === 8 && /between 0.05 and 15 m/.test(e.msg)));
ok('a second row for one SKU is refused', r.errors.some((e) => e.row === 9 && /second row/.test(e.msg)));
ok('a missing SKU column stops the import', readProducts(rows, {}, empty).errors[0]?.msg.startsWith('Missing columns'));
ok('productErrors refuses a bad stacking height', productErrors({ sku: 'X', l: 1, w: 1, h: 1, maxStack: 0.5 }).length > 0);
ok('the sample file reads with one row refused', (() => {
  const s = read(sampleProductRows(HANDLING), empty);
  return s.products.length === Object.keys(PACKAGING).length + 1 && s.errors.length >= 1;
})());

// ---- projection
const batches = importBatches(r.products, 'Spreadsheet: test.xlsx');
ok('an import is batched into documents', batches.length === 1 && batches[0].event.products.length === 2);
const big = importBatches(Array.from({ length: 450 }, (_, i) => ({ sku: `S${i}`, category: 'general' })), 'x');
ok('450 items go in three documents', big.length === 3 && new Set(big.map((b) => b.key)).size === 3);
const log = [ev(batches[0].event)];
let m = projectProducts(log);
ok('imported items are projected', m.items.get('TV-55')?.l === 1.4 && m.items.has('DW-12'));
const again = read(rows.slice(0, 3), m);
ok('the same rows again change nothing', again.products.length === 0 && again.counts.unchanged === 2);
const change = read([rows[0], ['TV-55', '', '', '', '', '', '', '25', '', '', '', '', '']], m);
ok('a row changing one field keeps the rest', change.counts.changed === 1 && change.products[0].grossKg === 25 && change.products[0].l === 1.4);
log.push(ev({ type: 'PRODUCT_SET', product: { sku: 'TV-55', l: 1.3, w: 0.2, h: 0.8, pack: 'carton', maxStack: 2 } }));
m = projectProducts(log);
ok('a later edit wins', m.items.get('TV-55')?.l === 1.3 && m.items.get('TV-55')?.thisSideUp === undefined);
log.push(ev({ type: 'PRODUCT_SET', product: { sku: 'BROKEN', l: 1 } }));
ok('an invalid item event is ignored', !projectProducts(log).items.has('BROKEN'));

// ---- fallback order
const cat = (label: string) => STARTER_CATEGORIES.find((c) => c.label === label)!;
const master = (items: Product[], samples = false): ProductMaster => projectProducts([ev({ type: 'PRODUCTS_IMPORTED', products: items, via: 't' })], samples);
const mm = master([{ sku: 'KES-RF-340', pack: 'carton', l: 0.8, w: 0.8, h: 1.9, maxStack: 1, unitsPer: 1 }, { sku: 'GUESS-1', category: 'apparel' }]);
ok('an item on file packs at its own size', packOf('KES-RF-340', mm).basis === 'master' && packOf('KES-RF-340', mm).pack.l === 0.8 && !packOf('KES-RF-340', mm).assumed);
ok('an item with only a type of goods takes its guess', packOf('GUESS-1', mm).basis === 'category' && packOf('GUESS-1', mm).pack === cat('Apparel in cartons').pack && packOf('GUESS-1', mm).assumed);
ok('an unknown item takes the standard pallet', packOf('ZZZ', mm).basis === 'default' && packOf('ZZZ', mm).pack === DEFAULT_PACK);
ok('sample sizes are used only where the master allows samples (sandbox)', packOf('KES-WM-7', mm).basis === 'default' && packOf('KES-WM-7', master([], true)).basis === 'sample');
ok('the master wins over a sample size in the sandbox', packOf('KES-RF-340', master(mm.items.size ? [...mm.items.values()] : [], true)).basis === 'master');
ok('with no master passed the old behaviour stands', packOf('KES-WM-7').basis === 'sample' && packOf('ZZZ').pack === DEFAULT_PACK);
const removedCat = projectProducts([ev({ type: 'PRODUCTS_IMPORTED', products: [{ sku: 'G2', category: 'apparel' }], via: 't' }), ev({ type: 'PRODUCT_CATEGORY_SET', category: cat('Apparel in cartons'), removed: true })]);
ok('removing a type of goods drops items that rest only on it', !removedCat.items.has('G2') && packOf('G2', removedCat).basis === 'default');
const denser = projectProducts([ev({ type: 'PRODUCT_CATEGORY_SET', category: { ...cat('General goods'), kgPerCbm: 400 } })]);
ok('an admin can change a guess', denser.categories.get('general')?.kgPerCbm === 400);
ok('a bad type of goods event is ignored', projectProducts([ev({ type: 'PRODUCT_CATEGORY_SET', category: { ...cat('General goods'), kgPerCbm: 1 } })]).categories.get('general')?.kgPerCbm === 250);

// ---- units per package, plans list assumed items
ok('units per package decide the package count', piecesOfLine('o', 'p', line('KES-RF-340', 0.1, 600, 10), mm).n === 10);
const plan = planPacking([order('a', [line('KES-RF-340', 12, 600, 10), line('GUESS-1', 2, 200), line('ZZZ-9', 2, 400)])], eq('40GP'), 40, mm);
ok('the plan lists both items packed on a guess with their basis', plan.assumed.length === 2 && plan.assumed.find((a) => a.sku === 'GUESS-1')?.basis === 'category' && plan.assumed.find((a) => a.sku === 'ZZZ-9')?.basis === 'default');
ok('the plan says which guess each rests on', plan.checks.some((c) => /GUESS-1: packed as the guess for Apparel in cartons/.test(c.text)) && plan.checks.some((c) => /ZZZ-9: taken as a 1.2 × 0.8 × 1.2 m pallet/.test(c.text)));
ok('an item on file is not listed as assumed', !plan.assumedSkus.includes('KES-RF-340') && plan.packs['KES-RF-340'].l === 0.8);
const choice = choosePlan([order('a', [line('GUESS-1', 2, 200)])], eq('20GP'), undefined, mm);
ok('the 3D plan lists the guess too', choice.d3.assumed[0]?.basis === 'category' && choice.columns.assumed[0]?.basis === 'category');

// ---- handling from the master
const hm = master([{ sku: 'H1', pack: 'carton', l: 0.5, w: 0.5, h: 0.5, maxStack: 1, fragile: true, thisSideUp: true }]);
const box = boxesOf([order('h', [line('H1', 0.125, 10)])], undefined, hm)[0];
ok('handling rules come from the master', box.handling.fragile && box.handling.thisSideUp && box.handling.noStack && box.topLoadKg === 0);

// ---- carton labels follow the master
const ship = { id: 'S1', plan: { ref: 'R1', destination: 'X', refs: {}, pieces: 0 } } as unknown as ShipmentState;
const lb = labelsFor(ship, [{ ...order('a', [line('KES-RF-340', 1, 600, 10)]), destination: 'X' }], mm);
ok('carton labels count the master’s packages', lb.labels.length === 10 && lb.labels[0].kind === 'carton');

// ---- network design density
const dm = master([{ sku: 'D1', pack: 'carton', l: 1, w: 1, h: 1, grossKg: 100 }, { sku: 'D2', category: 'auto-parts' }]);
ok('density from an item on file', densityOf(dm, [{ sku: 'D1', qty: 1 }])?.kgPerCbm === 100 && densityOf(dm, [{ sku: 'D1' }])?.basis === 'master');
ok('density from a type of goods is marked as a guess', densityOf(dm, [{ sku: 'D2' }])?.kgPerCbm === 500 && densityOf(dm, [{ sku: 'D2' }])?.basis === 'category');
ok('no item on file gives no density (the assumed default stands)', densityOf(dm, [{ sku: 'Q' }]) === null && densityOf(dm, undefined) === null);

done();
