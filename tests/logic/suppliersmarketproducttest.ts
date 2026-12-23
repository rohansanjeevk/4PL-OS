// Uncovered stable exports of suppliers, market and product (#1129): supplier constants, labels, tier-1 and
// link keys, which disruptions are active and which suppliers they touch, and supplier names; market settings
// errors, series keys, the figure on a day, the unit for a basis and the latest lane figure; and product pack
// kinds, category errors, cleaning and comparing items, the memoised master and the sheet header/row.
// Behaviour already covered by suppliertest, markettest and productmastertest is not repeated here.
import { ok, done } from './_ok';
import {
  LOW_COVER_D,
  RECOVERY_D,
  SUPPLIER_EVENT_FAMILY,
  SUPPLIER_ROWS_HEADER,
  SUPPLY_KIND_LABEL,
  activeDisruption,
  activeDisruptions,
  isTier1,
  linkId,
  supplierName,
  tier1Key,
  tier1Site,
  touched,
  type AreaWarning,
  type Recorded,
  type SubSupplier,
  type SupplyDisruption,
  type SupplyKind,
  type SupplyMap,
} from '../../src/kernel/suppliers';
import {
  DEFAULT_MARKET,
  figureOn,
  laneFigure,
  marketSeries,
  marketSettingsErrors,
  seriesKey,
  unitFor,
  type MarketFigure,
  type MarketSeries,
  type MarketSettings,
} from '../../src/kernel/market';
import {
  PACK_KINDS,
  PRODUCT_EVENT_FAMILY,
  PRODUCT_HEADER,
  categoryErrors,
  cleanProduct,
  productMaster,
  productRow,
  sameProduct,
  type Category,
  type Product,
  type ProductEvent,
  type ProductRead,
} from '../../src/kernel/product';

const D = 864e5;
const now = Date.UTC(2026, 11, 19);

// ---------- suppliers: constants, labels, families, keys ----------
ok('recovery and low cover are both fourteen days', RECOVERY_D === 14 && LOW_COVER_D === 14);
const kinds: SupplyKind[] = ['strike', 'fire', 'closure', 'flood', 'sanctions', 'weather', 'other'];
ok(
  'every disruption kind has its plain label, and other reads as a disruption',
  kinds.every((k) => SUPPLY_KIND_LABEL[k].length > 0) &&
    Object.keys(SUPPLY_KIND_LABEL).length === kinds.length &&
    SUPPLY_KIND_LABEL.strike === 'Strike' &&
    SUPPLY_KIND_LABEL.sanctions === 'Sanctions' &&
    SUPPLY_KIND_LABEL.other === 'Disruption',
);
ok(
  'every supplier event sits in the reference family',
  Object.keys(SUPPLIER_EVENT_FAMILY).sort().join(',') === 'SUPPLIER_LINK_SET,SUPPLIER_NODE_SET,SUPPLY_DISRUPTION_SET' &&
    Object.values(SUPPLIER_EVENT_FAMILY).every((f) => f === 'reference'),
);
ok(
  'a tier 1 key is marked by its bar, and its site is what follows the first bar',
  isTier1(tier1Key('KES', 'PNQ')) &&
    !isTier1('mill') &&
    !isTier1('') &&
    tier1Site('KES|PNQ') === 'PNQ' &&
    tier1Site('KES|plant|west') === 'plant|west',
);
ok(
  'a link id names the client, the supplier and who it supplies',
  linkId({ clientId: 'KES', from: 'mill', to: 'cast' }) === 'KES:mill>cast' &&
    linkId({ clientId: 'KES', from: 'cast', to: 'KES|PNQ' }) === 'KES:cast>KES|PNQ' &&
    linkId({ clientId: 'XYZ', from: 'mill', to: 'cast' }) !== linkId({ clientId: 'KES', from: 'mill', to: 'cast' }),
);
ok('the supplier rows header is the six pasted columns', SUPPLIER_ROWS_HEADER.join('|') === 'Supplier|Country|Region|Makes|Supplies to|Items');

// ---------- suppliers: active disruptions ----------
ok(
  'an open-ended disruption is active, and one is over the day after its last day',
  activeDisruption({}, now) &&
    activeDisruption({ until: now + 10 * D }, now) &&
    activeDisruption({ until: now - D + 1 }, now) &&
    !activeDisruption({ until: now - D }, now) &&
    !activeDisruption({ until: now - 30 * D }, now),
);
const recorded = { at: now - D, by: 'u1', sample: false };
const node = (id: string, name: string, country: string, region?: string, clientId = 'KES'): SubSupplier & Recorded =>
  ({
    id,
    clientId,
    name,
    country,
    ...(region ? { region } : {}),
    ...recorded,
  }) as SubSupplier & Recorded;
const disruption = (d: Partial<SupplyDisruption> & { id: string }): SupplyDisruption & Recorded =>
  ({
    kind: 'closure' as SupplyKind,
    from: now - D,
    source: 'Supplier call',
    ...d,
    ...recorded,
  }) as SupplyDisruption & Recorded;
const supplyMap: SupplyMap = {
  nodes: new Map([
    ['mill', node('mill', 'Steel mill', 'IN', 'Jharkhand')],
    ['cast', node('cast', 'Precision castings', 'IN', 'Gujarat')],
    ['paint', node('paint', 'Paint shop', 'CN', 'Jiangsu')],
    ['other-cast', node('other-cast', 'Other castings', 'IN', 'Gujarat', 'XYZ')],
  ]),
  links: new Map(),
  disruptions: new Map([
    ['live', disruption({ id: 'live', supplier: 'cast', until: now + 5 * D })],
    ['ended', disruption({ id: 'ended', supplier: 'mill', from: now - 30 * D, until: now - 20 * D })],
    ['future', disruption({ id: 'future', country: 'IN', from: now + 7 * D, until: now + 9 * D })],
  ]),
  loops: 0,
  hasSample: false,
};
const warnings: AreaWarning[] = [
  { id: 'w1', label: 'Cyclone warning', country: 'in', region: 'Gujarat', from: now - D, until: now + 2 * D },
  { id: 'w2', label: 'Old warning', country: 'IN', from: now - 30 * D, until: now - 20 * D },
];
const active = activeDisruptions(supplyMap, now, warnings);
ok(
  'active disruptions keep the live and the coming ones, and drop the ended one',
  active.map((d) => d.id).join(',') === 'live,future,weather:w1',
);
ok(
  'a weather warning counts as a weather disruption for its country and region',
  active[2].kind === 'weather' && active[2].country === 'IN' && active[2].region === 'Gujarat' && active[2].source === 'Cyclone warning',
);
ok('without warnings only the map disruptions are active', activeDisruptions(supplyMap, now).map((d) => d.id).join(',') === 'live,future');

// ---------- suppliers: touched and supplierName ----------
const plain = (d: Partial<SupplyDisruption> & { id: string }): SupplyDisruption =>
  ({
    kind: 'flood' as SupplyKind,
    from: now,
    source: 'News report',
    ...d,
  }) as SupplyDisruption;
ok(
  'a disruption at a named supplier touches that supplier alone',
  touched(supplyMap, plain({ id: 'a', supplier: 'cast' }), ['KES|PNQ']).join(',') === 'cast' &&
    touched(supplyMap, plain({ id: 'b', supplier: 'KES|PNQ' }), []).join(',') === 'KES|PNQ',
);
ok('a disruption at a supplier not on the map touches nothing', touched(supplyMap, plain({ id: 'c', supplier: 'ghost' }), ['KES|PNQ']).length === 0);
ok(
  'a country disruption touches its suppliers and its tier 1 sites',
  touched(supplyMap, plain({ id: 'd', country: 'IN' }), ['KES|PNQ', 'KES|CHN']).sort().join(',') ===
    'KES|CHN,KES|PNQ,cast,mill,other-cast',
);
ok(
  'a region disruption narrows to the region, case aside, and reaches no tier 1 site',
  touched(supplyMap, plain({ id: 'e', country: 'IN', region: ' gujarat ' }), ['KES|PNQ']).sort().join(',') === 'cast,other-cast',
);
ok(
  'a disruption limited to one client stays on that client map',
  touched(supplyMap, plain({ id: 'f', country: 'IN', clientId: 'KES' }), ['KES|PNQ', 'XYZ|PNQ']).sort().join(',') === 'KES|PNQ,cast,mill',
);
ok(
  'supplier names come from the map, the partners list, the site, or the ref itself',
  supplierName(supplyMap, 'cast') === 'Precision castings' &&
    supplierName(supplyMap, 'ghost') === 'ghost' &&
    supplierName(supplyMap, 'KES|PNQ', new Map([['KES|PNQ', 'Pune works']])) === 'Pune works' &&
    supplierName(supplyMap, 'KES|PNQ') === 'Pune plant' &&
    supplierName(supplyMap, 'KES|NOWHERE') === 'NOWHERE',
);

// ---------- market: settings errors ----------
const settings = (s: Partial<MarketSettings>): MarketSettings => ({ ...DEFAULT_MARKET, ...s }) as MarketSettings;
ok(
  'the default settings and their bounds are accepted',
  marketSettingsErrors(DEFAULT_MARKET).length === 0 &&
    marketSettingsErrors(settings({ marginPct: 0, staleDays: 1 })).length === 0 &&
    marketSettingsErrors(settings({ marginPct: 100, staleDays: 365 })).length === 0,
);
ok(
  'a margin outside 0 to 100 is refused, nonsense included',
  marketSettingsErrors(settings({ marginPct: -1 })).length === 1 &&
    marketSettingsErrors(settings({ marginPct: 101 })).length === 1 &&
    marketSettingsErrors(settings({ marginPct: Number.NaN })).length === 1,
);
ok(
  'out of date after must be whole days from 1 to 365',
  marketSettingsErrors(settings({ staleDays: 0 })).length === 1 &&
    marketSettingsErrors(settings({ staleDays: 366 })).length === 1 &&
    marketSettingsErrors(settings({ staleDays: 1.5 })).length === 1 &&
    marketSettingsErrors(settings({ staleDays: Number.NaN })).length === 1,
);
ok(
  'both settings wrong gives both messages',
  marketSettingsErrors({ marginPct: -5, staleDays: 0 }).join(' ') ===
    'The margin must be between 0% and 100%. Out of date after must be a whole number of days from 1 to 365.',
);

// ---------- market: series keys ----------
const fig = (x: Partial<MarketFigure>): MarketFigure => ({
  ref: 'mk_x',
  source: 'Road index',
  indexLane: '',
  from: 'INNSA',
  to: 'BHW',
  value: 40000,
  ccy: 'INR' as const,
  unit: 'trip' as const,
  asOf: now - 3 * D,
  by: 'ana',
  at: now,
  ...x,
}) as MarketFigure;
ok('a series key is provider, source, lane, unit and truck', seriesKey(fig({})) === 'log|road index|INNSA|BHW|trip|');
ok(
  'a series key ignores source case and spacing, and reads truck names alike',
  seriesKey(fig({ source: '  ROAD Index ' })) === seriesKey(fig({})) &&
    seriesKey(fig({ truck: '32 ft MXL' })) === seriesKey(fig({ truck: '32ft multi axle' })) &&
    seriesKey(fig({ truck: '32 ft MXL' })).endsWith('|32MXL'),
);
ok(
  'a series key tells provider, lane, unit and truck apart',
  seriesKey(fig({ provider: 'feed' })) !== seriesKey(fig({})) &&
    seriesKey(fig({ to: 'GGN' })) !== seriesKey(fig({})) &&
    seriesKey(fig({ unit: 'tonne' })) !== seriesKey(fig({})) &&
    seriesKey(fig({ truck: '20 ft SXL' })) !== seriesKey(fig({ truck: '32 ft MXL' })),
);

// ---------- market: figureOn and laneFigure ----------
const series: MarketSeries[] = marketSeries(
  [
    fig({ value: 38000, asOf: now - 10 * D }),
    fig({ value: 40000, asOf: now - 2 * D }),
    fig({ source: 'Truck index', truck: '32 ft MXL', value: 39000, asOf: now - 5 * D }),
    fig({ source: 'Air index', unit: 'kg', value: 120, asOf: now - D }),
  ],
  now,
  DEFAULT_MARKET,
);
const road = series.find((s) => s.source === 'Road index')!;
const trucked = series.find((s) => s.source === 'Truck index')!;
ok(
  'the figure on a day is the latest on or before it, or none',
  figureOn(road, now - 2 * D)?.value === 40000 &&
    figureOn(road, now - 5 * D)?.value === 38000 &&
    figureOn(road, now + 30 * D)?.value === 40000 &&
    figureOn(road, now - 11 * D) === undefined,
);
ok(
  'the latest lane figure is the newest across sources, marked fresh or stale',
  laneFigure(series, 'INNSA', 'BHW', 'trip', now, DEFAULT_MARKET)?.figure.value === 40000 &&
    laneFigure(series, 'INNSA', 'BHW', 'trip', now, DEFAULT_MARKET)?.stale === false &&
    laneFigure(series, 'INNSA', 'BHW', 'trip', now + 40 * D, DEFAULT_MARKET)?.stale === true,
);
ok(
  'a lane figure on an earlier day uses the figures that held then',
  laneFigure(series, 'INNSA', 'BHW', 'trip', now - 6 * D, DEFAULT_MARKET)?.figure.value === 38000 &&
    laneFigure(series, 'INNSA', 'BHW', 'trip', now - 11 * D, DEFAULT_MARKET) === null,
);
ok(
  'a truck figure serves its truck type, any-truck equipment, or no equipment named',
  laneFigure([trucked], 'INNSA', 'BHW', 'trip', now, DEFAULT_MARKET, '32ft multi axle')?.figure.value === 39000 &&
    laneFigure([trucked], 'INNSA', 'BHW', 'trip', now, DEFAULT_MARKET, '*')?.figure.value === 39000 &&
    laneFigure([trucked], 'INNSA', 'BHW', 'trip', now, DEFAULT_MARKET)?.figure.value === 39000 &&
    laneFigure([trucked], 'INNSA', 'BHW', 'trip', now, DEFAULT_MARKET, '20 ft SXL') === null,
);
ok(
  'no figure for another lane or unit',
  laneFigure(series, 'INNSA', 'GGN', 'trip', now, DEFAULT_MARKET) === null &&
    laneFigure(series, 'INNSA', 'BHW', '40ft container', now, DEFAULT_MARKET) === null &&
    laneFigure([], 'INNSA', 'BHW', 'trip', now, DEFAULT_MARKET) === null,
);

// ---------- market: unitFor ----------
ok(
  'a container basis is per box, by size, and LCL has no market unit',
  unitFor('container', '20GP') === '20ft container' &&
    unitFor('container', '40HC') === '40ft container' &&
    unitFor('container') === '40ft container' &&
    unitFor('container', 'LCL') === null,
);
ok(
  'kg and trip bases keep their unit, and anything else has none',
  unitFor('kg') === 'kg' && unitFor('trip', '32 ft MXL') === 'trip' && unitFor('tonne') === null && unitFor('index') === null && unitFor('') === null,
);

// ---------- product: kinds, families, header and row ----------
ok('the pack kinds are the five package types', PACK_KINDS.join(',') === 'carton,pallet,drum pallet,rack,crate');
ok(
  'every product event sits in the reference family',
  Object.keys(PRODUCT_EVENT_FAMILY).sort().join(',') === 'PRODUCTS_IMPORTED,PRODUCT_CATEGORY_SET,PRODUCT_SET' &&
    Object.values(PRODUCT_EVENT_FAMILY).every((f) => f === 'reference'),
);
const full: Product = {
  sku: 'TV-55',
  clientId: 'KES',
  description: 'Television 55 in',
  category: 'appliances',
  pack: 'carton',
  l: 1.4,
  w: 0.2,
  h: 0.85,
  grossKg: 22,
  unitsPer: 1,
  maxStack: 1,
  thisSideUp: true,
  fragile: false,
};
ok(
  'the product header names every column a product row writes',
  PRODUCT_HEADER.length === productRow(full).length &&
    PRODUCT_HEADER[0] === 'SKU' &&
    PRODUCT_HEADER[PRODUCT_HEADER.length - 1] === 'Fragile',
);
ok(
  'a full product row writes each field, not stackable when one high',
  productRow(full).join('|') === 'TV-55|KES|Television 55 in|appliances|carton|1.4|0.2|0.85|22|1|no|1|yes|no',
);
ok(
  'a bare product row leaves the rest blank, and stacking above one is stackable',
  productRow({ sku: 'X-1' }).join('|') === 'X-1|||||||||||||' &&
    productRow({ sku: 'X-2', maxStack: 3 })[10] === 'yes' &&
    productRow({ sku: 'X-2', maxStack: 3 })[11] === '3',
);

// ---------- product: category errors ----------
const category = (c: Partial<Category>): Category => ({
  id: 'textiles',
  label: 'Textiles',
  kgPerCbm: 180,
  pack: { kind: 'carton' as const, l: 0.6, w: 0.4, h: 0.4, maxStack: 6 },
  ...c,
}) as Category;
ok(
  'a sound type of goods has no errors, bounds included',
  categoryErrors(category({})).length === 0 &&
    categoryErrors(category({ kgPerCbm: 20 })).length === 0 &&
    categoryErrors(category({ kgPerCbm: 3000 })).length === 0,
);
ok(
  'a type of goods id is lower-case letters, digits and dashes',
  categoryErrors(category({ id: 'Textiles' })).length === 1 &&
    categoryErrors(category({ id: 'home_textiles' })).length === 1 &&
    categoryErrors(category({ id: '' })).length === 1 &&
    categoryErrors(category({ id: 'a'.repeat(41) })).length === 1 &&
    categoryErrors(category({ id: 'a'.repeat(40) })).length === 0,
);
ok(
  'a type of goods needs a name of up to sixty characters and a density in range',
  categoryErrors(category({ label: '  ' })).length === 1 &&
    categoryErrors(category({ label: 'x'.repeat(61) })).length === 1 &&
    categoryErrors(category({ kgPerCbm: 19 })).length === 1 &&
    categoryErrors(category({ kgPerCbm: 3001 })).length === 1 &&
    categoryErrors(category({ kgPerCbm: Number.NaN })).length === 1,
);
ok(
  'the guessed package needs a kind, a size in range and a whole stacking height',
  categoryErrors(category({ pack: { kind: 'sack', l: 1, w: 1, h: 1, maxStack: 2 } as unknown as Category['pack'] })).length === 1 &&
    categoryErrors(category({ pack: { kind: 'crate', l: 0.01, w: 1, h: 1, maxStack: 2 } })).length === 1 &&
    categoryErrors(category({ pack: { kind: 'crate', l: 1, w: 1, h: 16, maxStack: 2 } })).length === 1 &&
    categoryErrors(category({ pack: { kind: 'crate', l: 1, w: 1, h: 1, maxStack: 0 } })).length === 1 &&
    categoryErrors(category({ pack: { kind: 'crate', l: 1, w: 1, h: 1, maxStack: 21 } })).length === 1 &&
    categoryErrors(category({ pack: { kind: 'crate', l: 1, w: 1, h: 1, maxStack: 1.5 } })).length === 1,
);

// ---------- product: clean, same and the memoised master ----------
const messy = { sku: ' TV-55 ', description: '  Television  ', clientId: '', category: undefined, fragile: false, unitsPer: 0 } as unknown as Product;
const cleaned = cleanProduct(messy);
ok(
  'cleaning drops empty fields, trims words and keeps false and zero',
  cleaned.sku === 'TV-55' &&
    cleaned.description === 'Television' &&
    !('clientId' in cleaned) &&
    !('category' in cleaned) &&
    cleaned.fragile === false &&
    cleaned.unitsPer === 0 &&
    messy.sku === ' TV-55 ',
);
ok(
  'two items are the same by what they say, order and empty fields aside',
  sameProduct(full, { ...full }) &&
    sameProduct({ sku: 'A', category: 'general' }, { category: 'general', sku: ' A ', description: '' }) &&
    !sameProduct(full, { ...full, grossKg: 23 }) &&
    !sameProduct({ sku: 'A', fragile: false }, { sku: 'A' }),
);
const productEvent: ProductEvent = { type: 'PRODUCT_SET', product: full };
const log: { type: string; recordedAt: number }[] = [{ ...productEvent, recordedAt: 1 }];
const master = productMaster(log, false);
ok(
  'the memoised master is kept while the log and workspace are the same',
  productMaster(log, false) === master && master.items.get('TV-55')?.grossKg === 22 && master.samples === false,
);
ok(
  'a different workspace or a new log rebuilds the master',
  productMaster(log, true) !== master && productMaster(log, true).samples === true && productMaster([...log], false) !== master,
);
const emptyRead: ProductRead = { products: [], errors: [], rows: 0, counts: { added: 0, changed: 0, unchanged: 0 } };
ok('an empty product read counts nothing', emptyRead.rows === 0 && emptyRead.counts.added === 0 && emptyRead.products.length === 0);

done();
