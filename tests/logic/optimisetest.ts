// Exact network design with HiGHS (#313): on random small networks the solver's cost equals the brute-force
// optimum, never more than the search's best; infeasible limits are reported; relaxing a limit never costs more.
import { ok, done } from './_ok';
import { bruteForce, currentLayout, search, type DFlow, type DRoute, type Problem } from '../../src/kernel/netdesign';
import { networkModel, optimiseNetwork } from '../../src/kernel/optimise';
import { runTask } from '../../src/kernel/workers';
import { rng } from '../../src/kernel/ids';

const route = (id: string, uses: string[], cost: number, co2: number, p50: number): DRoute => ({ id, label: id, uses, legs: [], costInr: cost, co2Kg: co2, p10: p50 * 0.9, p50, p90: p50 * 1.2 });
const flow = (id: string, perYear: number, routes: DRoute[]): DFlow => ({ id, label: id, perYear, perYearLo: perYear * 0.8, perYearHi: perYear * 1.2, targetDays: routes[0].p90, current: routes[0].id, routes });
function randomProblem(seed: number): Problem {
  const r = rng(seed);
  const nf = 3 + Math.floor(r() * 4);
  const facilities = Array.from({ length: nf }, (_, i) => ({ id: `F${i}`, name: `F${i}`, kind: (['port', 'airport', 'dc'] as const)[i % 3], fixedInr: Math.round(200_000 + r() * 3_000_000) }));
  const flows: DFlow[] = Array.from({ length: 2 + Math.floor(r() * 4) }, (_, j) => {
    const routes = Array.from({ length: 2 + Math.floor(r() * 4) }, (_, k) => {
      const uses = facilities.filter(() => r() < 0.35).map((f) => f.id);
      if (!uses.length) uses.push(facilities[Math.floor(r() * nf)].id);
      return route(`f${j}r${k}`, uses, Math.round(20_000 + r() * 60_000), Math.round(50 + r() * 500), 5 + r() * 20);
    });
    const f = flow(`f${j}`, Math.round(20 + r() * 200), routes);
    return { ...f, targetDays: f.targetDays * (0.9 + r() * 0.5) };
  });
  const p: Problem = { facilities, flows, limits: { minOnTime: r() < 0.5 ? 0 : 0.8, co2Cap: null } };
  if (r() < 0.6) p.limits.co2Cap = currentLayout(p).co2Kg * (0.85 + r() * 0.3);
  return p;
}

let match = 0,
  bothNone = 0,
  notWorse = 0,
  n = 0,
  searchAbove = 0;
const t0 = Date.now();
for (let i = 0; i < 60; i++) {
  const p = randomProblem(1000 + i);
  const bf = bruteForce(p);
  const s = search(p);
  const o = await optimiseNetwork(p, s.best[0]?.costInr ?? null);
  n++;
  if (!bf) {
    if (o.exact.status === 'infeasible') bothNone++;
    continue;
  }
  if (o.exact.status === 'optimal' && Math.abs(o.exact.layout!.costInr - bf.costInr) < 1e-3 * Math.max(1, bf.costInr)) match++;
  if (o.exact.layout && s.best[0] && o.exact.layout.costInr <= s.best[0].costInr + 1) notWorse++;
  if (o.gap != null && o.gap > 1e-6) searchAbove++;
}
const feasible = n - bothNone;
ok('the solver finds the brute-force optimum on every feasible network', match === feasible, `${match} of ${feasible}`);
ok('it reports the infeasible ones as such', bothNone > 0, `${bothNone}`);
ok('it is never worse than the search', notWorse === feasible);
console.log(`search above the optimum on ${searchAbove} of ${feasible} networks; ${Date.now() - t0} ms for ${n}`);

const p = randomProblem(1003);
const res = await optimiseNetwork(p, null);
ok('relaxing a limit never costs more', res.relaxations.every((r) => r.savingInr == null || r.savingInr >= -1), JSON.stringify(res.relaxations));
const m = networkModel(p);
ok('the model has a binary per facility and per allowed route', m.y.size === p.facilities.length && m.x.size > 0 && /\nBinary\n/.test(m.lp));
const viaTask = await runTask('optimiseNetwork', p, null);
ok('it runs through runTask with the same answer', JSON.stringify(viaTask.exact.layout) === JSON.stringify(res.exact.layout));
done();
