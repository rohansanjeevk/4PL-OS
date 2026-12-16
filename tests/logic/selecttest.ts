// Exact selection of recovery moves: checked against brute force, the textbook case where greedy loses,
// capacity limits respected, never worse than greedy, an early stop reported with its gap, and the value of
// one more unit of capacity or budget found by solving again.
import { ok, done } from './_ok';
import { exact, greedy, marginal, type Item } from '../../src/kernel/select';
import { rng } from '../../src/kernel/ids';

const cap = (m: Record<string, number>) => (r: string) => m[r] ?? 99;
// the review's example: budget 1,00,000; A 80k cost 1.2L net; B and C 50k cost 90k and 85k net
const abc: Item[] = [
  { id: 'A', cost: 80000, value: 120000, uses: [] },
  { id: 'B', cost: 50000, value: 90000, uses: [] },
  { id: 'C', cost: 50000, value: 85000, uses: [] },
];
const g = greedy(abc, { budget: 100000, capacity: cap({}) });
const x = exact(abc, { budget: 100000, capacity: cap({}) });
ok('greedy takes the single large move', g.ids.join() === 'A' && g.value === 120000);
ok('exact takes the two smaller ones', x.ids.sort().join() === 'B,C' && x.value === 175000 && x.method === 'exact');

const brute = (items: Item[], budget: number, caps: Record<string, number>) => {
  let best = 0;
  for (let m = 0; m < 1 << items.length; m++) {
    let c = 0,
      v = 0;
    const used = new Map<string, number>();
    let okk = true;
    for (let i = 0; i < items.length; i++)
      if (m & (1 << i)) {
        c += items[i].cost;
        v += items[i].value;
        for (const u of items[i].uses) used.set(u.resource, (used.get(u.resource) ?? 0) + u.qty);
      }
    for (const [r, q] of used) if (q > (caps[r] ?? 99)) okk = false;
    if (okk && c <= budget && v > best) best = v;
  }
  return best;
};
const r = rng(11);
let agree = 0,
  neverWorse = 0;
for (let t = 0; t < 60; t++) {
  const items: Item[] = Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, cost: Math.round(2000 + r() * 60000), value: Math.round(r() * 80000 - 10000), uses: [{ resource: ['p', 'q', 'r'][Math.floor(r() * 3)], qty: 1 }] }));
  const caps = { p: 1 + Math.floor(r() * 3), q: 1 + Math.floor(r() * 3), r: 1 + Math.floor(r() * 3) };
  const budget = Math.round(30000 + r() * 150000);
  const e = exact(items, { budget, capacity: cap(caps) });
  if (Math.abs(e.value - brute(items, budget, caps)) < 1e-6 && e.method === 'exact') agree++;
  if (e.value >= greedy(items, { budget, capacity: cap(caps) }).value - 1e-6) neverWorse++;
  if (t === 0) {
    const used = new Map<string, number>();
    for (const it of items) if (e.ids.includes(it.id)) for (const u of it.uses) used.set(u.resource, (used.get(u.resource) ?? 0) + 1);
    ok('the chosen set respects every capacity and the budget', [...used].every(([k, q]) => q <= (caps as Record<string, number>)[k]) && e.cost <= budget);
  }
}
ok('exact matches brute force on 60 random cases with capacities', agree === 60, String(agree));
ok('exact is never worse than greedy', neverWorse === 60);
const capOnly = exact([{ id: 'a', cost: 1000, value: 9000, uses: [{ resource: 'slot', qty: 1 }] }, { id: 'b', cost: 1000, value: 8000, uses: [{ resource: 'slot', qty: 1 }] }], { budget: 1e6, capacity: cap({ slot: 1 }) });
ok('capacity, not budget, binds: one slot, the better move', capOnly.ids.join() === 'a');
const m = marginal([{ id: 'a', cost: 1000, value: 9000, uses: [{ resource: 'slot', qty: 1 }] }, { id: 'b', cost: 1000, value: 8000, uses: [{ resource: 'slot', qty: 1 }] }], { budget: 1e6, capacity: cap({ slot: 1 }) }, capOnly);
ok('one more slot is worth the next move', m.perResource[0].resource === 'slot' && m.perResource[0].value === 8000);
ok('more budget is worth the difference', marginal(abc, { budget: 100000, capacity: cap({}) }, x).budgetValue === 120000);
const big: Item[] = Array.from({ length: 48 }, (_, i) => ({ id: `b${i}`, cost: 1000 + ((i * 7919) % 50000), value: 1000 + ((i * 104729) % 60000), uses: [] }));
const early = exact(big, { budget: 300000, capacity: cap({}) }, { maxNodes: 50 });
ok('an early stop is reported, with a bound at least as good as the answer', early.method === 'best found' && early.bound >= early.value && early.value >= greedy(big, { budget: 300000, capacity: cap({}) }).value);
const full = exact(big, { budget: 300000, capacity: cap({}) });
ok('48 moves solve exactly within the time limit', full.method === 'exact' && full.ms < 1000, `${full.method} ${full.ms} ms ${full.nodes} nodes`);
done();
