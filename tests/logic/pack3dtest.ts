// True 3D loading with handling rules (#178): turns, weight on top, fragile and no-stacking goods, support,
// payload, unload order by delivery stop, the independent rule check, and the comparison with the column planner.
import { ok, done } from './_ok';
import type { Equipment, OrderLine } from '../../src/kernel/orders';
import { PACKAGING, UNIT_SPECS, planPacking } from '../../src/kernel/loading';
import { HANDLING, MAX_BOXES_3D, MIN_SUPPORT, boxesOf, choosePlan, handlingOf, loadingOrder, loadsOn, plan3d, stopsOf, topLoadOf, turnsOf, verify3d, type Placed, type Plan3D } from '../../src/kernel/pack3d';

const eq = (type: string, mode: Equipment['mode'] = 'ocean', count = 1): Equipment => ({ mode, type, count, utilVol: 0, utilWt: 0, label: `${count} × ${type}` });
const line = (sku: string, n: number, kgEach: number): OrderLine => {
  const p = PACKAGING[sku];
  return { sku, description: sku, qty: n, volumeCbm: p.l * p.w * p.h * n, weightKg: kgEach * n };
};
const order = (id: string, lines: OrderLine[], destination?: string, requiredAt?: number) => ({ id, ref: `PO-${id}`, lines, destination, requiredAt });
const E = 1e-6;
const ov = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
const onTop = (p: Placed, all: Placed[]) => all.filter((q) => Math.abs(q.z - (p.z + p.h)) < 1e-4 && ov(p.x, p.x + p.l, q.x, q.x + q.l) > E && ov(p.y, p.y + p.w, q.y, q.y + q.w) > E);
const all = (pl: Plan3D) => pl.units.flatMap((u) => u.boxes);
const placedCount = (pl: Plan3D) => pl.units.reduce((a, u) => a + u.boxes.length, 0);

// ---- handling rules
ok('pallets, drums, racks and crates stand upright', ['AUR-API-22', 'AUR-TAB-500', 'NWA-JKT-L', 'VEL-BRK-01'].every((s) => handlingOf(s, PACKAGING[s]).thisSideUp));
ok('apparel cartons may turn any way', !handlingOf('NWA-DNM-32', PACKAGING['NWA-DNM-32']).thisSideUp && !handlingOf('NWA-TEE-M', PACKAGING['NWA-TEE-M']).thisSideUp);
ok('appliance cartons are marked this side up', ['KES-RF-340', 'KES-WM-7', 'KES-AC-15', 'KES-MW-25'].every((s) => handlingOf(s, PACKAGING[s]).thisSideUp));
ok('fridges and jacket racks take nothing on top', ['KES-RF-340', 'NWA-JKT-L'].every((s) => handlingOf(s, PACKAGING[s]).noStack));
ok('injectables are fragile', handlingOf('AUR-INJ-10', PACKAGING['AUR-INJ-10']).fragile);
ok('every handling rule names a SKU with a package on file', Object.keys(HANDLING).every((s) => !!PACKAGING[s]));
ok('a fragile or no-stacking package carries nothing', topLoadOf({ thisSideUp: true, fragile: true, noStack: false }, PACKAGING['VEL-BRK-01'], 400) === 0 && topLoadOf({ thisSideUp: true, fragile: false, noStack: true }, PACKAGING['VEL-BRK-01'], 400) === 0);
ok('a package carries its weight times one less than its stacking limit', topLoadOf({ thisSideUp: true, fragile: false, noStack: false }, PACKAGING['VEL-BRK-01'], 400) === 800); // stacks 3 high

// ---- turns
const box = (sku: string) => boxesOf([order('t', [line(sku, 1, 10)])])[0];
const upTurns = turnsOf(box('KES-WM-7'));
ok('a this-side-up package only turns on the floor', upTurns.every((t) => Math.abs(t.h - PACKAGING['KES-WM-7'].h) < E) && upTurns.length <= 2);
ok('a square this-side-up package has one turn', upTurns.length === 1, String(upTurns.length)); // 0.62 × 0.62
const freeTurns = turnsOf(box('NWA-DNM-32'));
ok('a free carton may lie on any face, without repeats', freeTurns.length === 3 && new Set(freeTurns.map((t) => t.h)).size === 2, String(freeTurns.length)); // 0.6 × 0.4 × 0.4
ok('a carton of three different sides has six turns', turnsOf(box('KES-AC-15')).length === 2 && turnsOf({ ...box('NWA-TEE-M') }).length === 6);

// ---- one plan per rule, each checked
const denim = plan3d([order('d', [line('NWA-DNM-32', 100, 9.6)])], eq('20GP'));
ok('all 100 denim cartons are placed in one 20GP', denim.units.length === 1 && placedCount(denim) === 100 && !denim.unplaced.length);
ok('the denim plan keeps every rule', verify3d(denim).length === 0, verify3d(denim)[0]);

const fridges = plan3d([order('f', [line('KES-RF-340', 30, 60)])], eq('40GP'));
ok('nothing stands on a fridge', all(fridges).every((p) => onTop(p, all(fridges)).length === 0));
ok('fridges stand upright', all(fridges).every((p) => Math.abs(p.h - 1.85) < E));

const mixed = plan3d([order('m', [line('KES-WM-7', 20, 60), line('KES-MW-25', 60, 15), line('AUR-INJ-10', 3, 300)])], eq('40HC'));
const mixedBoxes = all(mixed);
ok('the mixed plan keeps every rule', verify3d(mixed).length === 0, verify3d(mixed)[0]);
ok('nothing stands on the fragile pallets', mixedBoxes.filter((p) => p.box.handling.fragile).every((p) => onTop(p, mixedBoxes).length === 0));
ok('within a stop, fragile goods are loaded last', Math.min(...mixedBoxes.filter((p) => p.box.handling.fragile).map((p) => p.step)) > Math.max(...mixedBoxes.filter((p) => !p.box.handling.fragile).map((p) => p.step)));
ok('washing machines stay upright', mixedBoxes.filter((p) => p.box.sku === 'KES-WM-7').every((p) => Math.abs(p.h - 0.9) < E));

const loads = loadsOn(mixedBoxes);
ok('no package carries more than its stacking limit allows', mixedBoxes.every((p, i) => loads[i] <= p.box.topLoadKg + 0.5));
ok('every package off the floor rests on most of its base', mixedBoxes.filter((p) => p.z > E).every((p) => onTopOf(p, mixedBoxes) >= MIN_SUPPORT * p.l * p.w - 1e-4));
function onTopOf(p: Placed, bx: Placed[]) {
  return bx.filter((q) => Math.abs(q.z + q.h - p.z) < 1e-4).reduce((a, q) => a + ov(p.x, p.x + p.l, q.x, q.x + q.l) * ov(p.y, p.y + p.w, q.y, q.y + q.w), 0);
}
ok('some packages do stand on others', mixedBoxes.some((p) => p.z > E));
ok('weight on top is shared down to the floor', (() => {
  const top = loadsOn(mixedBoxes).reduce((a, v, i) => (mixedBoxes[i].z < E ? a + v : a), 0);
  const above = mixedBoxes.filter((p) => p.z > E).reduce((a, p) => a + p.box.kg, 0);
  return Math.abs(top - above) < 1e-6;
})());

const heavy = plan3d([order('h', [line('VEL-BRK-01', 15, 2000)])], eq('20GP'));
ok('payload is never exceeded', heavy.units.every((u) => u.kg <= u.spec.payloadKg + 0.5) && heavy.units.length === 2, String(heavy.units.length));
ok('every package is placed or named as not placed', placedCount(heavy) + heavy.unplaced.reduce((a, u) => a + u.n, 0) === heavy.boxes);
ok('crates carry no more than two others', all(heavy).every((p) => p.z < 0.8 * 2 + E));

// ---- unload order by stop
const stopOrders = [
  order('a', [line('VEL-ALT-12', 6, 550)], 'Pune', 3),
  order('b', [line('VEL-CLU-06', 8, 300)], 'Nashik', 1),
  order('c', [line('VEL-BRK-01', 6, 400)], 'Surat', 2),
];
const stops = stopsOf(stopOrders);
ok('stops follow the earliest required date', stops.map((s) => s.destination).join() === 'Nashik,Surat,Pune');
ok('the last stop is loaded first', loadingOrder(boxesOf(stopOrders, stops))[0].stop === 3);
const multi = plan3d(stopOrders, eq('13.6 m trailer', 'road'));
const mb = all(multi);
ok('the three-stop load fits one trailer and keeps every rule', multi.units.length === 1 && verify3d(multi).length === 0, verify3d(multi)[0]);
ok('nothing for a later stop stands between earlier goods and the doors', mb.every((p) => mb.every((q) => !(q.box.stop > p.box.stop && ov(p.y, p.y + p.w, q.y, q.y + q.w) > E && ov(p.z, p.z + p.h, q.z, q.z + q.h) > E && p.x < q.x + q.l - E))));
ok('the first stop’s goods are nearest the doors', Math.max(...mb.filter((p) => p.box.stop === 1).map((p) => p.x + p.l)) >= Math.max(...mb.map((p) => p.x + p.l)) - E);
ok('the plan says how the stops were ordered', multi.checks.some((c) => /3 delivery stops/.test(c.text)));
const u0 = multi.units[0];
ok('axle loads add up to the cargo weight', Math.abs((u0.axleFrontKg ?? 0) + (u0.axleRearKg ?? 0) - u0.kg) < 1e-6);
ok('the kingpin and trailer axles stay within their allowances', u0.checks.every((c) => c.level === 'ok'), u0.checks.map((c) => c.text).join('; '));

// ---- the rule check catches each broken rule
const broken = (f: (b: Placed[]) => void): string[] => {
  const copy: Plan3D = { ...mixed, units: mixed.units.map((u) => ({ ...u, boxes: u.boxes.map((p) => ({ ...p })) })) };
  f(copy.units[0].boxes);
  return verify3d(copy);
};
const ix = (bx: Placed[], f: (p: Placed) => boolean) => bx.findIndex(f);
ok('it finds two packages in one place', broken((bx) => Object.assign(bx[1], { x: bx[0].x, y: bx[0].y, z: bx[0].z })).some((m) => /overlap/.test(m)));
ok('it finds a package outside the unit', broken((bx) => (bx[0].x = 50)).some((m) => /outside/.test(m)));
ok('it finds a this-side-up package on its side', broken((bx) => {
  const p = bx[ix(bx, (q) => q.box.sku === 'KES-WM-7')];
  Object.assign(p, { h: p.w, w: p.h, z: 2.6 - p.w });
}).some((m) => /this side up/.test(m)));
ok('it finds a package in mid-air', broken((bx) => (bx[ix(bx, (q) => q.box.sku === 'KES-MW-25')].z += 0.05)).some((m) => /rests on/.test(m)));
ok('it finds weight on a fragile package', broken((bx) => {
  const f = bx[ix(bx, (q) => q.box.handling.fragile)];
  const m = bx[ix(bx, (q) => q.box.sku === 'KES-MW-25')];
  Object.assign(m, { x: f.x, y: f.y, z: f.z + f.h, l: m.box.pack.l, w: m.box.pack.w, h: m.box.pack.h });
}).some((m) => /fragile/.test(m)));
const fb = all(fridges).map((p) => ({ ...p }));
fb.push({ ...fb[1], box: { ...fb[1].box, id: 'x:y:1' }, x: fb[0].x, y: fb[0].y, z: 1.85, h: 0.3, l: 0.7, w: 0.72 });
ok('it finds weight on a no-stacking package', verify3d({ ...fridges, units: [{ ...fridges.units[0], boxes: fb }] }).some((m) => /not for stacking/.test(m)));
const crates = plan3d([order('k', [line('VEL-BRK-01', 3, 400)])], eq('20GP'));
const cb = crates.units[0].boxes.map((p, i) => ({ ...p, x: 0, y: 0, z: i * 0.8, l: 1.2, w: 1.0, h: 0.8, box: { ...p.box, kg: i === 2 ? 2000 : p.box.kg } }));
ok('it finds a package carrying more than its limit', verify3d({ ...crates, units: [{ ...crates.units[0], boxes: cb }] }).some((m) => /over the .* kg it may/.test(m)));
ok('it finds a later stop blocking an earlier one', (() => {
  const bx = mb.map((p) => ({ ...p }));
  const first = bx.filter((p) => p.box.stop === 1);
  for (const p of first) p.box = { ...p.box, stop: 9 };
  return verify3d({ ...multi, units: [{ ...multi.units[0], boxes: bx }] }).some((m) => /blocks/.test(m));
})());
ok('it finds an overloaded unit', broken((bx) => (bx[0].box = { ...bx[0].box, kg: 30000 })).some((m) => /over its payload/.test(m)));

// ---- against the column planner
const velOrders = [order('v', [line('VEL-BRK-01', 10, 400), line('VEL-CLU-06', 10, 250)])];
const vel = choosePlan(velOrders, eq('20GP'));
ok('mixing heights saves a container: the 3D plan needs one 20GP, the column plan two', vel.d3.units.length === 1 && vel.columns.units.length === 2, `${vel.d3.units.length} ${vel.columns.units.length}`);
ok('the 3D plan is chosen and says why', vel.use === '3d' && /1 unit against 2/.test(vel.why), vel.why);
ok('fill is compared on the same packages', vel.fill3d !== null && vel.fillColumns !== null && vel.fill3d > vel.fillColumns);
const same = choosePlan([order('d', [line('NWA-DNM-32', 100, 9.6)])], eq('20GP'));
ok('with the same units, the floor used is compared', same.use === '3d' && same.floor3d > 0 && same.floorColumns > 0 && same.d3.units.length === same.columns.units.length);
const loose = choosePlan([order('a', [line('NWA-TEE-M', 20, 8)])], eq('Loose', 'air'));
ok('air has no 3D plan and keeps the column answer', loose.use === 'columns' && loose.d3.units.length === 0);
const lcl = plan3d([order('a', [line('NWA-TEE-M', 20, 8)])], eq('LCL'));
ok('LCL has no box to plan', lcl.units.length === 0 && lcl.planned === 0);
const huge = choosePlan([order('z', [line('NWA-TEE-M', MAX_BOXES_3D + 1, 8)])], eq('40HC', 'ocean', 2));
ok('above the package limit the column plan stands, with the reason', huge.use === 'columns' && /more than the 3D planner takes/.test(huge.why));
ok('the column planner is unchanged as the baseline', planPacking(velOrders, eq('20GP')).units.length === vel.columns.units.length);

// ---- plans are repeatable and each unit is measured like a column plan
const again = plan3d([order('m', [line('KES-WM-7', 20, 60), line('KES-MW-25', 60, 15), line('AUR-INJ-10', 3, 300)])], eq('40HC'));
ok('the same orders give the same plan', JSON.stringify(all(again).map((p) => [p.box.id, p.x, p.y, p.z])) === JSON.stringify(mixedBoxes.map((p) => [p.box.id, p.x, p.y, p.z])));
ok('each unit carries the weight of its packages', mixed.units.every((u) => Math.abs(u.kg - u.boxes.reduce((a, p) => a + p.box.kg, 0)) < 1e-6));
ok('loading steps run 1, 2, 3… in each unit', mixed.units.every((u) => u.boxes.every((p, i) => p.step === i + 1)));
ok('the trailer spec has axles to check', !!UNIT_SPECS['13.6 m trailer'].axles);

done();
