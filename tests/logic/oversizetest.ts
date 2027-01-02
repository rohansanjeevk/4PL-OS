// Oversize readiness (#2321): a waiting road order whose largest known package will not fit
// the standard truck is flagged; a guessed package size is never guessed into a flag, and
// piece weight is checked only where a gross weight is on file. Suggestions only.
import { ok, done } from './_ok';
import { oversizeChecks } from '../../src/kernel/oversize';
import type { OrderState } from '../../src/kernel/orders';
import type { Product, ProductMaster } from '../../src/kernel/product';

const now = Date.UTC(2027, 0, 2);
const order = (extra: Record<string, unknown> = {}): OrderState =>
  ({
    id: 'o1',
    ref: 'o1',
    clientId: 'c1',
    origin: 'BHW',
    destination: 'GGN',
    readyAt: now,
    requiredAt: now + 7 * 24 * 3600_000,
    incoterm: 'DAP',
    lines: [{ sku: 'BIG-1', description: 'Press frame', qty: 1, weightKg: 9000, volumeCbm: 30 }],
    weightKg: 9000,
    volumeCbm: 30,
    status: 'Open',
    ...extra,
  }) as unknown as OrderState;

const master = (items: Product[], samples = false): ProductMaster => ({
  items: new Map(items.map((p) => [p.sku, p])),
  categories: new Map([
    ['heavy', { id: 'heavy', label: 'Heavy plant', kgPerCbm: 800, pack: { kind: 'crate' as const, l: 14, w: 3, h: 3, maxStack: 1 } }],
  ]),
  samples,
});

const big = master([{ sku: 'BIG-1', pack: 'crate', l: 10.5, w: 2.2, h: 2.4, grossKg: 9000 }]);
const flagged = oversizeChecks([order()], big);
ok('a known piece longer than the standard truck is flagged', flagged[0]?.piece?.sku === 'BIG-1' && flagged[0].piece.breaks.join() === 'length');
ok('the envelope named is the domestic standard truck', flagged[0]?.piece?.envelope === '32 ft MXL (15 t)');
// only a planned road move is checked against a truck: an ocean or air lane, or no lane
// at all, is not checked however big the known piece is
ok('an order planned by ocean is not checked', oversizeChecks([order({ origin: 'CNSHA', destination: 'BHW' })], big).length === 0);
ok('an order planned by air is not checked', oversizeChecks([order({ origin: 'CHN', destination: 'DUS' })], big).length === 0);
ok('an order with no lane is not checked', oversizeChecks([order({ destination: 'AEJEA' })], big).length === 0);

// a piece may turn on the floor: short and very wide fits turned, length and width swapped
const turned = master([{ sku: 'BIG-1', pack: 'crate', l: 2.2, w: 9.5, h: 2.4 }]);
ok('a piece that fits turned on the floor is not flagged', oversizeChecks([order()], turned)[0]?.piece === null);
// and one too wide even turned is named by its better orientation, not the worse one
const stillWide = master([{ sku: 'BIG-1', pack: 'crate', l: 2.2, w: 10.5, h: 2.4 }]);
ok('a piece too long even turned breaks length only', oversizeChecks([order()], stillWide)[0]?.piece?.breaks.join() === 'length');

const wide = master([{ sku: 'BIG-1', pack: 'crate', l: 4, w: 2.6, h: 2.9, grossKg: 16000 }]);
ok('width, height and a gross weight on file each break the envelope', oversizeChecks([order()], wide)[0]?.piece?.breaks.join() === 'width,height,weight');

// weight is optional and never derived: no gross weight on file, no weight flag, however
// heavy the line is in total
const noGross = master([{ sku: 'BIG-1', pack: 'crate', l: 4, w: 2, h: 2 }]);
ok('no gross weight on file means weight is not checked, never shared out', oversizeChecks([order({ weightKg: 40000 })], noGross)[0]?.piece === null);

// a guessed size never flags: the category guess here is enormous, and still only unchecked
const guessed = master([{ sku: 'BIG-1', category: 'heavy' }]);
const unchecked = oversizeChecks([order()], guessed);
ok('a guessed package size is not checked, however big the guess', unchecked[0]?.piece === null && unchecked[0].uncheckedSkus.join() === 'BIG-1');
ok('no size on file at all is likewise unchecked, not taken as a standard pallet', oversizeChecks([order()], master([]))[0]?.uncheckedSkus.join() === 'BIG-1');

// the largest breaking piece is the one named
const two = master([
  { sku: 'BIG-1', pack: 'crate', l: 10.5, w: 2.2, h: 2.4 },
  { sku: 'BIG-2', pack: 'crate', l: 4, w: 3.6, h: 2.4 },
]);
const both = oversizeChecks(
  [order({ lines: [
    { sku: 'BIG-1', description: 'Press frame', qty: 1, weightKg: 9000, volumeCbm: 30 },
    { sku: 'BIG-2', description: 'Tank', qty: 1, weightKg: 5000, volumeCbm: 20 },
  ] })],
  two,
);
ok('the piece furthest past the envelope is named', both[0]?.piece?.sku === 'BIG-2');

// sandbox sample sizes are known sizes there, and the demo SKUs fit a standard truck
const sample = oversizeChecks(
  [order({ lines: [{ sku: 'KES-RF-340', description: 'Refrigerator', qty: 10, weightKg: 800, volumeCbm: 11 }] })],
  master([], true),
);
ok('a sample size that fits is checked and not flagged', sample[0]?.piece === null && sample[0].uncheckedSkus.length === 0);

ok('an order that is not open is not checked', oversizeChecks([order({ status: 'Planned' })], big).length === 0);

done();
