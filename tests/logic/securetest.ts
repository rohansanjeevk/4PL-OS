// Load securing against the CTU Code (#179): the acceleration table as the Code gives it (chapter 5, 5.3), the
// force arithmetic against the Code's own worked example (annex 7, appendix 4, section 1), friction, tipping,
// dunnage bags and top-over lashings, the plan for a truck and for a container, what is not covered, and the
// loader's ticks.
import { ok, done } from './_ok';
import { battenKn, bagAreaM2, bagKn, bagLoadKn, CTU_ACCEL, externalKn, frictionKn, frictionOf, laneModes, planSecuring, pretensionOf, tips, topOverKn, transportsOf, FRICTION, G } from '../../src/kernel/securing';
import { planPacking } from '../../src/kernel/loading';
import { projectOrders, type Equipment, type OrderLine } from '../../src/kernel/orders';
import { lclEquipment } from '../../src/kernel/boxchoice';
import { PROFILES } from '../../src/kernel/sim';
import { OTHER_DEFINITIONS } from '../../src/kernel/metrics';
import type { KernelEvent } from '../../src/kernel/types';

const near = (a: number, b: number, tol = 0.05) => Math.abs(a - b) <= tol;
const line = (sku: string, volumeCbm: number, weightKg: number): OrderLine => ({ sku, description: sku, qty: 1, volumeCbm, weightKg });
const order = (id: string, lines: OrderLine[]) => ({ id, ref: `PO-${id}`, lines });
const eq = (mode: 'ocean' | 'road' | 'air', type: string, count = 1): Equipment => ({ mode, type, count, utilVol: 0, utilWt: 0, label: `${count} × ${type}` });

// ---- the table, CTU Code 5.3: each horizontal coefficient with its own vertical one
ok('road: 0.8 g forward, 0.5 g back and sideways, each with 1.0 g down', CTU_ACCEL.road.forward.c === 0.8 && CTU_ACCEL.road.rearward.c === 0.5 && CTU_ACCEL.road.sideways.c === 0.5 && [CTU_ACCEL.road.forward, CTU_ACCEL.road.rearward, CTU_ACCEL.road.sideways].every((r) => r.cz === 1));
ok('rail (combined transport): 0.5 g each way with 1.0 g down, not the shock values in brackets', CTU_ACCEL.rail.forward.c === 0.5 && CTU_ACCEL.rail.rearward.c === 0.5 && CTU_ACCEL.rail.sideways.c === 0.5 && CTU_ACCEL.rail.forward.cz === 1);
ok('sea area A: 0.3 g lengthwise with 0.5 g down, 0.5 g sideways with 1.0', CTU_ACCEL['sea A'].forward.c === 0.3 && CTU_ACCEL['sea A'].forward.cz === 0.5 && CTU_ACCEL['sea A'].sideways.c === 0.5 && CTU_ACCEL['sea A'].sideways.cz === 1);
ok('sea area B: 0.3 g lengthwise with 0.3 g down, 0.7 g sideways with 1.0', CTU_ACCEL['sea B'].forward.c === 0.3 && CTU_ACCEL['sea B'].forward.cz === 0.3 && CTU_ACCEL['sea B'].sideways.c === 0.7 && CTU_ACCEL['sea B'].sideways.cz === 1);
ok('sea area C: 0.4 g lengthwise with 0.2 g down, 0.8 g sideways with 1.0', CTU_ACCEL['sea C'].forward.c === 0.4 && CTU_ACCEL['sea C'].rearward.cz === 0.2 && CTU_ACCEL['sea C'].sideways.c === 0.8 && CTU_ACCEL['sea C'].sideways.cz === 1);
ok('sea legs are taken as area C, road as road, and air is not covered', transportsOf(['road', 'ocean', 'road']).join() === 'road,sea C' && transportsOf(['air']).length === 0);

// ---- the Code's worked example (annex 7, appendix 4, section 1): six battens, 5 × 10 cm, free length 2.2 m,
// hold 7.5 t in sea area C at 0.4 g lengthwise and 0.2 g down, friction 0.4: 29 < 6 + 24 = 30 kN
const fence = battenKn(6, 5, 10, 2.2);
ok('six battens of 5 × 10 cm over 2.2 m take 24 kN (6·5²·10 / (28·2.2))', near(fence, 24.35, 0.01) && Math.round(fence) === 24, fence.toFixed(2));
const push = externalKn(7.5, CTU_ACCEL['sea C'].forward.c);
ok('7.5 t at 0.4 g pushes 29 kN', Math.round(push) === 29 && near(push, 29.43, 0.01), push.toFixed(2));
const fric = frictionKn(7.5, 0.4, CTU_ACCEL['sea C'].forward.cz);
ok('friction 0.4 with 0.2 g down holds 6 kN (the Code writes µ·m·(1 − 0.8)·g)', Math.round(fric) === 6 && near(fric, 5.89, 0.01), fric.toFixed(2));
ok('the balance holds: 29 < 30 kN, as in the Code', push < fric + fence && Math.round(fric + fence) === 30);
ok('with five battens it would not', push > fric + battenKn(5, 5, 10, 2.2));
ok('g is 9.81 as in the Code', G === 9.81);

// ---- friction (annex 7, appendix 2)
ok('a pair not in the table is taken at 0.3', FRICTION.notInTable === 0.3);
ok('wooden pallet on plywood is 0.45 and on shrink film 0.3, as in the table', FRICTION.timberOnPlywood === 0.45 && FRICTION.palletOnShrinkFilm === 0.3);
ok('with the floor not on file, a single layer is taken at 0.3', frictionOf({ kind: 'pallet', l: 1.2, w: 1, h: 1, maxStack: 2 }, 1).mu === 0.3);
ok('stacked cartons: cardboard on cardboard 0.5 does not lift the floor’s 0.3', frictionOf({ kind: 'carton', l: 0.6, w: 0.4, h: 0.4, maxStack: 8 }, 4).mu === 0.3);

// ---- tipping (annex 7, 4.3.1): c·d ≥ cz·b
ok('a 1.85 m carton on 0.72 m tips sideways at 0.5 g (0.5 × 0.925 ≥ 0.36)', tips(0.5, 1, 1.85 / 2, 0.72 / 2));
ok('a 0.35 m carton on 0.45 m does not at 0.8 g', !tips(0.8, 1, 0.35 / 2, 0.45 / 2));

// ---- dunnage bags (appendix 4, section 4) and top-over lashings (4.2.7, 4.1.5)
const bl = bagLoadKn(2, { c: 0.5, cz: 1 }, 0.3, 1.2, 1.2);
ok('a bag takes the larger of sliding m·g·(c − 0.75·µ·cz) and tipping m·g·(c − bp/hp·cz)', near(bl.slide, 2 * G * (0.5 - 0.225), 1e-9) && bl.tip < 0 && bl.kn === bl.slide);
ok('bag contact area (b − π·d/2)(h − π·d/2)', near(bagAreaM2(1, 2, 0.2), (1 - Math.PI * 0.1) * (2 - Math.PI * 0.1), 1e-9));
ok('a bag holds A·10·g·PB·SF', near(bagKn(1, 0.2, 0.75), 1 * 10 * G * 0.2 * 0.75, 1e-9));
ok('with no tension label, pre-tension is 10% of breaking strength, at most 10 kN', pretensionOf(50) === 5 && pretensionOf(150) === 10 && pretensionOf(50, 4) === 4);
ok('a top-over strap adds µ·1.8·pre-tension', near(topOverKn(0.3, 5), 2.7, 1e-9));

// ---- a truck: walls not rated, so straps take what friction does not
const roadLane = PROFILES.find((p) => p.legs.every((l) => l.mode === 'road'))!;
const truckPlan = planPacking([order('t', [line('VEL-ALT-12', 8, 6000)])], eq('road', '32 ft MXL (15 t)'));
const ts = planSecuring(truckPlan, laneModes(roadLane.id));
const tu = ts.units[0];
const fwd = tu.balance.find((b) => b.dir === 'forward')!;
ok('a road lane is secured for road only', ts.covered && ts.transports.join() === 'road');
ok('forward is governed by road at 0.8 g', fwd.transport === 'road' && fwd.row.c === 0.8);
ok('a truck’s unrated walls hold nothing', tu.balance.every((b) => b.wallKn === 0));
ok('forward left to secure is 0.8·m·g less 0.3·1.0·m·g', near(fwd.shortKn, tu.tonnes * G * 0.5, 0.01), fwd.shortKn.toFixed(2));
const straps = tu.lines.find((l) => l.kind === 'straps')!;
const n = Math.ceil(fwd.shortKn / topOverKn(0.3, 5));
ok('straps are the forward force over µ·1.8·pre-tension per strap', !!straps && straps.text.includes(`Use ${n} top-over straps`), straps?.text);
ok('lashing points are two per strap, against 20 kN for a road vehicle', tu.lines.some((l) => l.kind === 'points' && l.text.startsWith(`${n * 2} lashing points`) && /20 kN/.test(l.text)));
ok('the truck plan says its walls carry no rating', ts.assumptions.some((a) => /no rating/.test(a)));

// ---- a container on a sea lane with road legs: road governs forward, the sea sideways
const seaLane = PROFILES.find((p) => p.legs.some((l) => l.mode === 'ocean') && p.legs.some((l) => l.mode === 'road'))!;
const boxPlan = planPacking([order('c', [line('KES-RF-340', 0.7 * 0.72 * 1.85 * 20, 20 * 70)])], eq('ocean', '20GP'));
const cs = planSecuring(boxPlan, laneModes(seaLane.id));
const cu = cs.units[0];
const bal = (d: string) => cu.balance.find((b) => b.dir === d)!;
ok('a sea lane with road legs is secured for road and sea area C', cs.transports.includes('road') && cs.transports.includes('sea C'));
ok('forward is governed by road (0.8 g with 1.0 down beats 0.4 g with 0.2 down)', bal('forward').transport === 'road');
ok('sideways is governed by the sea at 0.8 g', bal('sideways').transport === 'sea C' && bal('sideways').row.c === 0.8);
ok('the container front wall holds 0.4 of its payload', near(bal('forward').wallKn, 0.4 * 21.7 * G, 0.01));
const doorGap = 5.9 - boxPlan.units[0].floorM;
ok('a part-filled box has a gap at the doors', doorGap > 0.15, doorGap.toFixed(2));
const fenceLine = cu.lines.find((l) => l.kind === 'battens');
ok('the door gap gets a fence of battens, not a dunnage bag', !!fenceLine && /battens/.test(fenceLine.text) && /2\.3\.8/.test(fenceLine.rule));
ok('the fence stands in for the doors, so nothing is left rearward', bal('rearward').shortKn === 0 && bal('rearward').wallKn > 0);
ok('the tall fridge cartons are flagged as tipping', cu.lines.some((l) => l.kind === 'tipping' && /KES-RF-340/.test(l.text) && /sideways/.test(l.text)));
ok('every line names the rule behind it with the Code’s section', cs.units.concat(ts.units).every((u) => u.lines.every((l) => /\d\.\d|appendix|5\.[345]/.test(l.rule))));
ok('every line has a key unique within its plan', new Set(cu.lines.map((l) => l.key)).size === cu.lines.length);
ok('sea area C is stated as an assumption', cs.assumptions.some((a) => /area C/.test(a)));

// ---- not covered
ok('air cargo is not covered by the Code', !planSecuring(planPacking([order('a', [line('AUR-INJ-10', 2, 300)])], eq('air', 'ULD')), ['road', 'air']).covered);
ok('LCL is secured by the consolidator', /consolidator/.test(planSecuring(planPacking([order('l', [line('NWA-DNM-32', 5, 800)])], lclEquipment(800, 5)), ['ocean']).why ?? ''));

// ---- the loader's ticks
const ev = (type: string, body: Record<string, unknown>, at: number): KernelEvent => ({ id: `${type}-${at}`, aggregateId: 'L1', shipmentId: 'L1', type, occurredAt: at, recordedAt: at, source: 'manual', actor: 'loader@team', ...body }) as unknown as KernelEvent;
const NOW = Date.UTC(2026, 11, 18);
const ord = { id: 'o1', ref: 'PO-1', clientId: 'CL-1', origin: 'BHW', destination: 'GGN', readyAt: NOW, requiredAt: NOW + 9e8, incoterm: 'FOB', lines: [line('VEL-ALT-12', 8, 6000)], weightKg: 6000, volumeCbm: 8 };
const base = [ev('ORDER_CREATED', { order: ord }, NOW), ev('LOAD_PLANNED', { load: { id: 'L1', ref: 'LD-1', clientId: 'CL-1', orderIds: ['o1'], laneId: roadLane.id, equipment: eq('road', '32 ft MXL (15 t)'), startAt: NOW, simulated: true, autopilot: false } }, NOW + 1)];
const tick = (item: string, done: boolean, at: number) => ev('SECURING_TICKED', { loadId: 'L1', item, done }, at);
const l1 = projectOrders([...base, tick('u1:straps', true, NOW + 2), tick('u1:points', true, NOW + 3)], new Map(), NOW + 4).loads.get('L1')!;
ok('a tick records who ticked the line', l1.securing?.['u1:straps']?.by === 'loader@team' && !!l1.securing?.['u1:points']);
const l2 = projectOrders([...base, tick('u1:straps', true, NOW + 2), tick('u1:straps', false, NOW + 3)], new Map(), NOW + 4).loads.get('L1')!;
ok('unticking removes it', !l2.securing?.['u1:straps']);
ok('a tick for another load changes nothing here', !projectOrders([...base, { ...tick('u1:straps', true, NOW + 2), loadId: 'L9' } as KernelEvent], new Map(), NOW + 3).loads.get('L1')!.securing);

// ---- one definition
ok('the securing force is defined in metrics, with no range and the reason', /CTU Code/.test(OTHER_DEFINITIONS.securingForce?.definition ?? '') && /No range/.test(OTHER_DEFINITIONS.securingForce.definition));

done();
