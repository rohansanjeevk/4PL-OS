// A stay in a warehouse is priced by the pallets on the load (#1521): the plan's figure is what the carriers are then asked for,
// the solver counts the same, and an empty truck counts towards no carrier's minimum.
import { ok, done } from './_ok';
import { buildBook, figuresOf, loadOn, solveBook, type PlanInput } from '../../src/kernel/oneplan';
import { practiceBook } from '../../src/kernel/oneplanpractice';
import { quote, rankLeg, scorecards } from '../../src/kernel/orders';
import { brute, tiny } from './_tinybook';
import { lanesFor } from '../../src/kernel/lanes';
import { PROFILES } from '../../src/kernel/sim';

const NOW = Date.UTC(2026, 11, 21, 4);
const cards = scorecards([], []);
const lane = PROFILES.find((p) => p.id === 'DC_FLOW')!;
const from = lane.legs[0].from,
  to = lane.legs[lane.legs.length - 1].to;
const proto = practiceBook(3, NOW, 1, {}).orders[0];
const book = (cbms: number[]) => {
  const orders = cbms.map((volumeCbm, i) => ({ ...proto, id: `S${i}`, ref: `S${i}`, clientId: 'KES', origin: from, destination: to, weightKg: 900, volumeCbm, readyAt: NOW + 864e5, requiredAt: NOW + 20 * 864e5 }));
  return buildBook({ orders, now: NOW, cards, lateness: practiceBook(3, NOW, 1, {}).lateness, model: null } as PlanInput);
};
ok('the sample lane through a warehouse is open to these orders', lanesFor(from, to, 'KES').some((l) => l.id === 'DC_FLOW'));
let same = 0,
  tried = 0;
const off: string[] = [];
for (const cbms of [[1], [9], [1.6], [12.5, 7], [30, 20, 9]]) {
  const b = book(cbms).book;
  const cbm = cbms.reduce((a, c) => a + c, 0);
  b.choices.forEach((c, i) => {
    const r = b.routes[c.route];
    if (!r.legs.some((l) => l.mode === 'warehouse')) return;
    const l = loadOn(b, i, b.orders.map((o) => o.id))!;
    const eq = { mode: r.mode, type: l.unit, count: l.count, utilVol: 0, utilWt: 0, label: '' };
    const asked = r.legs.reduce((a, _, k) => a + rankLeg({ laneId: r.laneId, equipment: eq } as Parameters<typeof rankLeg>[0], k + 1, 900 * cbms.length, cbm, cards).find((q) => q.partyId === c.parties[k])!.rateInr, 0);
    const plan = figuresOf({ ...b, commitments: [] }, [l]).freightInr;
    tried++;
    if (Math.abs(plan - asked) <= 3) same++;
    else off.push(`${cbm} cbm: ${Math.round(plan)} planned, ${Math.round(asked)} asked`);
  });
}
ok('a load through a warehouse is planned at what its carriers are asked for, whatever is on it', tried >= 5 && same === tried, `${same} of ${tried}; ${off.slice(0, 3).join('; ')}`);
const small = book([9]).book;
const at = small.choices.findIndex((c) => c.palletInr);
const cost = (cbm: number) => figuresOf({ ...small, orders: [{ ...small.orders[0], cbm }], commitments: [] }, [loadOn({ ...small, orders: [{ ...small.orders[0], cbm }] }, at, ['S0'])!]).freightInr;
ok('two pallets more cost two pallets more', Math.abs(cost(9 + 3.2) - cost(9) - 2 * small.choices[at].palletInr!) < 1);
ok('a quote for storage counts the same pallets', quote('TCI', { mode: 'warehouse', from, to: from, transitH: 96 }, { mode: 'road', type: '', count: 1, utilVol: 0, utilWt: 0, label: '' }, 1, 9, '').basis.includes('× 6 ×'));

// book 23: a truck with nothing on it would save a penalty of ₹5,676 for ₹2,861
const b = tiny(23);
const got = await solveBook({ book: b, today: [] }, { seconds: 5 });
const want = brute(b);
ok('an empty truck counts towards no carrier’s minimum', Math.abs(got.figures.scoreInr - want) <= 1 && got.proven, `${Math.round(got.figures.scoreInr)} against ${Math.round(want)}`);
done();
