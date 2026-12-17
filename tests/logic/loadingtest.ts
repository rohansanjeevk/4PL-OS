// Container and truck loading (#128): packages from order lines, the floor plan, weight, height,
// axle and balance limits, the fit of a consolidation group, and the figures' definitions.
import { ok, done } from './_ok';
import { buildEquipment, type Equipment, type OrderLine, type OrderState } from '../../src/kernel/orders';
import { DEFAULT_PACK, HALF_LIMIT, PACKAGING, UNIT_SPECS, combineFit, fillOf, packOf, piecesOfLine, planPacking, unitSpec } from '../../src/kernel/loading';
import { SAMPLE_SKUS } from '../../src/kernel/ref';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { Candidate } from '../../src/kernel/consolidate';

const eq = (type: string, mode: Equipment['mode'] = 'ocean', count = 1): Equipment => ({ mode, type, count, utilVol: 0, utilWt: 0, label: `${count} × ${type}` });
const line = (sku: string, volumeCbm: number, weightKg: number): OrderLine => ({ sku, description: sku, qty: 1, volumeCbm, weightKg });
const order = (id: string, lines: OrderLine[]) => ({ id, ref: `PO-${id}`, lines });

// ---- packages
ok('every demo SKU has a package on file', Object.values(SAMPLE_SKUS).flat().every(([sku]) => !!PACKAGING[sku]));
ok('an unknown SKU is taken as the standard pallet and marked assumed', packOf('ZZZ-1').assumed && packOf('ZZZ-1').pack === DEFAULT_PACK);
const denim = piecesOfLine('o1', 'PO-1', line('NWA-DNM-32', 9.6, 960));
ok('a line becomes as many packages as its volume needs', denim.n === 100, String(denim.n)); // 0.6 × 0.4 × 0.4 = 0.096 cbm
ok('each package carries an equal share of the line weight', Math.abs(denim.kgEach - 9.6) < 1e-9);
ok('a tiny line is still one package', piecesOfLine('o', 'p', line('NWA-DNM-32', 0.01, 1)).n === 1);
ok('every unit type in the planner has inside dimensions', ['20GP', '40GP', '40HC', 'Tata 407 (2.5 t)', '20 ft SXL (7 t)', '32 ft MXL (15 t)', '13.6 m trailer'].every((t) => !!UNIT_SPECS[t]));
ok('air has no unit to pack', unitSpec(eq('Loose', 'air')) === null);

// ---- stacking and height
const fridges = planPacking([order('f', [line('KES-RF-340', 0.7 * 0.72 * 1.85 * 30, 30 * 60)])], eq('40GP'));
const f1 = fridges.units[0];
ok('fridges are never stacked (max one high)', f1.stacks.every((s) => s.layers === 1));
ok('no column is taller than the unit inside', fridges.units.every((u) => u.stacks.every((s) => s.h <= u.spec.h + 1e-9)));
const cartons = planPacking([order('c', [line('NWA-DNM-32', 9.6, 960)])], eq('20GP'));
ok('cartons stack as high as the box allows (5 in a 2.39 m 20GP, under their limit of 8)', cartons.units[0].stacks.every((s) => s.layers <= 5) && cartons.units[0].stacks.some((s) => s.layers === 5));
ok('all packages are placed', cartons.units.reduce((a, u) => a + u.pieces, 0) === 100 && !cartons.unplaced.length);
ok('nothing sticks out of the floor', [...fridges.units, ...cartons.units].every((u) => u.stacks.every((s) => s.x >= -1e-9 && s.y >= -1e-9 && s.x + s.l <= u.spec.l + 1e-9 && s.y + s.w <= u.spec.w + 1e-9)));
const overlap = (u: (typeof cartons.units)[0]) => u.stacks.some((a, i) => u.stacks.some((b, j) => j > i && a.x < b.x + b.l - 1e-9 && b.x < a.x + a.l - 1e-9 && a.y < b.y + b.w - 1e-9 && b.y < a.y + a.w - 1e-9));
ok('no two columns share floor', ![...fridges.units, ...cartons.units].some(overlap));

// ---- volume and weight limits
const many = planPacking([order('m', [line('KES-RF-340', 0.7 * 0.72 * 1.85 * 80, 80 * 60)])], eq('40GP'));
ok('unstackable goods need more units than their volume suggests', many.units.length === 2, String(many.units.length));
ok('the plan says so against the units planned', many.checks.some((c) => c.level === 'warn' && /Packs into 2 × 40GP, against 1 planned/.test(c.text)));
const heavy = planPacking([order('h', [line('VEL-BRK-01', 12, 30000)])], eq('20GP'));
ok('payload is never exceeded', heavy.units.every((u) => u.kg <= u.spec.payloadKg + 1e-6));
ok('heavy goods open a second unit by weight, not by space', heavy.units.length === 2 && heavy.units[0].fillVol < 0.5, `${heavy.units.length} ${heavy.units[0]?.fillVol}`);
const big = planPacking([order('b', [line('AUR-TAB-500', 10, 1000)])], eq('Tata 407 (2.5 t)', 'road'));
ok('every package is placed or named as not placed', big.units.reduce((a, u) => a + u.pieces, 0) + big.unplaced.reduce((a, u) => a + u.n, 0) === big.pieces);

// ---- fill figures
const fill = fillOf(cartons)!;
ok('fill by volume is the package volume over the inside volume', Math.abs(fill.vol.mean - (100 * 0.096) / (5.9 * 2.35 * 2.39)) < 1e-6, String(fill.vol.mean));
ok('fill by weight is the weight over the payload', Math.abs(fill.wt.mean - 960 / 21700) < 1e-9);
ok('fill figures stay between 0 and 1', [fill.vol, fill.wt, fill.floor].every((s) => s.low >= 0 && s.high <= 1 + 1e-9 && s.low <= s.mean + 1e-9 && s.mean <= s.high + 1e-9));
const twoFill = fillOf(many)!;
ok('over several units the range runs from the emptiest to the fullest', twoFill.vol.low < twoFill.vol.high);
ok('no fill for air', fillOf(planPacking([order('a', [line('NWA-TEE-M', 2, 200)])], eq('Loose', 'air'))) === null);

// ---- axles: the truck shares cargo weight between its axles by moments
const truck = planPacking([order('t', [line('VEL-ALT-12', 1.08 * 4, 4 * 550)])], eq('20 ft SXL (7 t)', 'road'));
const tu = truck.units[0];
ok('axle loads add up to the cargo weight', Math.abs((tu.axleFrontKg ?? 0) + (tu.axleRearKg ?? 0) - tu.kg) < 1e-6);
const a = UNIT_SPECS['20 ft SXL (7 t)'].axles!;
ok('rear axle load follows the centre of gravity', Math.abs((tu.axleRearKg ?? 0) - (tu.kg * (tu.cogX - a.front)) / (a.rear - a.front)) < 1e-6);
ok('a light load against the headboard keeps within both allowances', tu.checks.filter((c) => c.level === 'stop').length === 0);
// a near-full 32 ft truck: against the headboard the front axle would be over, so the block slides back
const fullMxl = planPacking([order('x', [line('VEL-CLU-06', 0.84 * 40, 40 * 370)])], eq('32 ft MXL (15 t)', 'road'));
ok('a near-full truck is placed to keep within its axle allowances', fullMxl.units.every((u) => !u.checks.some((c) => c.level === 'stop')), fullMxl.units.map((u) => u.checks.map((c) => c.text).join('; ')).join(' | '));
ok('the truck names the gap it leaves at the headboard', fullMxl.units[0].checks.some((c) => /from the headboard.*brace the gap/.test(c.text)));
const semi = planPacking([order('s', [line('VEL-CLU-06', 0.84 * 30, 30 * 700)])], eq('13.6 m trailer', 'road'));
ok('a trailer names its kingpin and axle group', semi.units[0].checks.some((c) => /^Kingpin/.test(c.text)) && semi.units[0].checks.some((c) => /^Trailer axles/.test(c.text)));

// ---- containers: half split, centred across the width
const c1 = cartons.units[0];
ok('a container checks each half of its length', c1.halfFrontKg != null && Math.abs((c1.halfFrontKg ?? 0) + (c1.halfBackKg ?? 0) - c1.kg) < 1e-6);
ok('a part load is slid to centre its weight along the box', Math.abs(c1.cogX - c1.spec.l / 2) < 0.6, String(c1.cogX));
ok('and keeps each half under the limit', Math.max(c1.halfFrontKg ?? 0, c1.halfBackKg ?? 0) <= HALF_LIMIT * c1.kg + 0.5);
ok('the gap left at the front is named for bracing', c1.checks.some((c) => /brace the gap/.test(c.text)));
ok('rows are centred across the width', Math.abs(c1.cogY - c1.spec.w / 2) < 0.05 * c1.spec.w);

// ---- assumptions are named
const unk = planPacking([order('u', [line('ZZZ-9', 2, 400)])], eq('20GP'));
ok('a plan names the SKUs it packed as an assumed pallet', unk.assumedSkus.includes('ZZZ-9') && unk.checks.some((c) => /No package size on file for ZZZ-9/.test(c.text)));
ok('an air plan says there is nothing to pack', planPacking([order('a', [line('NWA-TEE-M', 2, 200)])], eq('Loose', 'air')).checks[0].text.startsWith('Air cargo'));

// ---- the consolidation finder: what fits if the orders travel together
const os = (id: string, lines: OrderLine[]): OrderState => ({ id, ref: `PO-${id}`, clientId: 'NWA', origin: 'CNSHA', destination: 'INNSA', readyAt: 0, requiredAt: 0, incoterm: 'FOB', lines, weightKg: lines.reduce((x, l) => x + l.weightKg, 0), volumeCbm: lines.reduce((x, l) => x + l.volumeCbm, 0), createdAt: 0, createdBy: 't', source: 't', status: 'Open' });
const m1 = os('A', [line('NWA-DNM-32', 12, 3100)]);
const m2 = os('B', [line('NWA-TEE-M', 10, 2600)]);
const cand = { key: 'k', clientId: 'NWA', origin: 'CNSHA', destination: 'INNSA', laneId: 'IMP_OCEAN_CN', members: [m1, m2].map((o) => ({ order: o, waitH: 0, spareH: 10 })), left: [], weightKg: 5700, volumeCbm: 22, together: eq('20GP'), separately: [eq('20GP'), eq('20GP')], unitsSaved: 1, costTogether: 100000, costSeparately: 180000, savingInr: 80000, co2SavedKg: 0, startAt: 0, delivery: 0 } as Candidate;
const fit = combineFit(cand);
ok('two part-loads fit one container as priced', fit.fitsAsPriced && fit.unitsTogether === 1 && fit.unitsSeparately === 2, JSON.stringify({ t: fit.unitsTogether, s: fit.unitsSeparately }));
ok('cost per package falls when they travel together', fit.perPieceTogether < fit.perPieceSeparately && Math.abs(fit.perPieceTogether - 100000 / fit.pieces) < 1e-6);
ok('cost per cbm is the cost over the orders’ volume', Math.abs(fit.perCbmSeparately - 180000 / 22) < 1e-6);
const tooMuch = { ...cand, members: [os('C', [line('KES-RF-340', 24, 1500)]), os('D', [line('KES-RF-340', 24, 1500)])].map((o) => ({ order: o, waitH: 0, spareH: 1 })), volumeCbm: 48, together: eq('40GP'), separately: [eq('20GP'), eq('20GP')] } as Candidate;
ok('a group of unstackable goods that needs more units than priced is flagged', !combineFit(tooMuch).fitsAsPriced);
ok('a group with no saved equipment is planned from its lane', combineFit({ ...cand, separately: [] }).separately.length === 2);

// ---- the planner's own equipment always gets a plan
const auto = buildEquipment('IMP_OCEAN_CN', 5700, 22);
ok('the planner’s equipment for a lane has inside dimensions', !!unitSpec(auto), auto.type);

// ---- definitions
ok('each new figure is defined once in metrics.ts', ['loadFill', 'loadBalance', 'loadCostPerPiece'].every((k) => !!OTHER_DEFINITIONS[k]?.definition));
ok('fill is defined with its range', /0 to 100%/.test(OTHER_DEFINITIONS.loadFill.definition) && /lowest and highest unit as the range/.test(OTHER_DEFINITIONS.loadFill.definition));

done();
