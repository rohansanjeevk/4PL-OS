import { onwardLoads, plan3d, type Placed } from '../../src/kernel/pack3d';
import type { UnitSpec } from '../../src/kernel/loading';
import { done, ok } from './_ok';

const spec: UnitSpec = { type: 'test', mode: 'ocean', l: 10, w: 2, h: 2, payloadKg: 5000 };
function item(step: number, stop: number, x: number): Placed {
  const id = String(step);
  return {
    step, x, y: 0.5, z: 0, l: 1, w: 1, h: 1, turned: 'upright',
    box: {
      id, orderId: id, ref: id, sku: id, description: id, kg: 1000, stop, topLoadKg: 0,
      pack: { kind: 'pallet', l: 1, w: 1, h: 1, maxStack: 1 },
      handling: { thisSideUp: true, fragile: false, noStack: true },
    },
  };
}

const boxes = [item(1, 5, 1.5), item(2, 3, 4.5), item(3, 1, 7), item(4, 1, 8)];
const unit = { index: 1, boxes, spec };
const before = JSON.stringify(unit);
const legs = onwardLoads(unit);
ok('only stops served by this unit with an onward load', legs.length === 2 && legs[0].stop === 1 && legs[0].next === 3 && legs[1].next === 5);
ok('unloads the whole stop and keeps the original coordinates', legs[0].step === 2 && legs[0].kg === 2000 && legs[0].cogX === 3.5 && legs[0].cogY === 1);
ok('remaining load triggers the existing container warning', legs[1].checks.some(c => c.level === 'warn' && c.text.includes('100%')));
ok('no onward leg on a single drop', onwardLoads({ ...unit, boxes: boxes.slice(2) }).length === 0);
const truck = onwardLoads({ ...unit, spec: { ...spec, mode: 'road', axles: { kind: 'truck', front: 0, rear: 10, frontKg: 1200, rearKg: 2500 } } });
ok('front axle exceeds its allowance by 100 kg after the first drop', truck[0].checks.some(c => c.level === 'stop' && c.text.includes('100 kg')));
ok('last leg is within the axle allowances', truck[1].checks.every(c => c.level === 'ok'));
ok('departure plan is unchanged', JSON.stringify(unit) === before);

const orders = [2, 1].map(n => ({
  id: String(n), ref: String(n), destination: String(n), requiredAt: n,
  lines: [{ sku: 'KES-RF-340', description: 'Fridge', qty: 1, weightKg: n * 100, volumeCbm: 0.5 }],
}));
const planned = plan3d(orders, { mode: 'ocean', type: '20GP', count: 1, utilVol: 0, utilWt: 0, label: 'Test' });
const [leg] = onwardLoads(planned.units[0]);
ok('real packing order leaves only the later delivery visible', leg.kg === 200 && planned.units[0].boxes.slice(0, leg.step).every(p => p.box.stop === 2));
done();
