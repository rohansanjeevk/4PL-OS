// The trade-off frontier (#244): real selections at a range of budgets, run through the twin; the frontier
// keeps what buys fewer late deliveries for the money; only a point within budget can become a revised plan.
import { ok, done } from './_ok';
import { frontier, revisedPlan, itemsOf } from '../../src/kernel/frontier';

const c = (id: string, costInr: number, avoidedInr: number, uses: { resource: string; qty: number }[] = []) => ({ id, ref: id, sid: 's' + id, clientId: 'KES', kind: 'express', legSeq: 1, costInr, avoidedInr, uses, pBase: 0.8, pPlan: 0.3, savedH: 10, by: 'twin', reason: '' }) as any;
const cands = [c('a', 10000, 60000), c('b', 20000, 50000), c('c', 30000, 45000, [{ resource: 'broker', qty: 1 }]), c('d', 25000, 40000, [{ resource: 'broker', qty: 1 }]), c('e', 5000, 1000)];
const plan = { id: 'P1', ref: 'OPS-1218-ABC', incidentId: 'i', incidentTitle: 'x', createdAt: 0, by: 'room', mode: 'rules', transcript: [], options: 5, actions: [cands[0], cands[1]], notices: [], carrierAsk: '', summary: '', watch: [], forecast: { ships: 4, lateBase: 4, latePlan: 2, exposureBase: 200000, exposurePlan: 90000, costInr: 30000 }, perShip: [], exceptions: [], budgetInr: 40000, resources: [{ id: 'broker', label: 'Broker', cap: 1, used: 0, source: 'default' }], candidates: cands } as any;
// a stand-in twin: each move takes off its avoided exposure and one late delivery
const runs: string[][] = [];
const run = (ids: string[]) => {
  runs.push(ids);
  const xs = cands.filter((x) => ids.includes(x.id));
  return { late: 4 - xs.length * 0.9, exposure: 200000 - xs.reduce((a, x) => a + x.avoidedInr, 0) };
};
const pts = frontier(plan, run);
ok('a move whose exposure avoided does not cover its cost is not a candidate', !itemsOf(plan).some((x) => x.id === 'e'));
ok('every point is a real selection within the capacity limits', pts.every((p) => p.ids.filter((id) => id === 'c' || id === 'd').length <= 1));
ok('doing nothing is the first point', pts[0].ids.length === 0 && pts[0].cost === 0 && pts[0].late === 4);
ok('the plan’s own set is marked', pts.filter((p) => p.chosen).length === 1 && pts.find((p) => p.chosen)!.ids.sort().join() === 'a,b');
ok('budgets go up to twice the incident’s budget', Math.max(...pts.map((p) => p.cost)) <= 80000 && pts.some((p) => !p.within));
ok('on the frontier, spending more always buys fewer late deliveries', (() => { const f = pts.filter((p) => p.onFrontier); return f.every((p, i) => i === 0 || (p.late < f[i - 1].late && p.cost >= f[i - 1].cost)); })());
ok('net is exposure avoided less cost, against doing nothing', pts.every((p) => Math.abs(p.net - (200000 - p.exposure - p.cost)) < 1e-6));
ok('each distinct set is run once through the twin', new Set(runs.map((r) => [...r].sort().join())).size === runs.length);
const cheap = pts.find((p) => p.ids.length === 1)!;
const r = revisedPlan(plan, cheap, 'ana', 5000);
ok('a revised plan carries the picked moves, its forecast and who chose it', r.actions.map((a) => a.id).join() === cheap.ids.join() && r.forecast.costInr === cheap.cost && r.revises === 'P1' && r.by === 'ana' && r.ref === 'OPS-1218-ABC-r1' && /trade-off by ana/.test(r.transcript[r.transcript.length - 1].text));
ok('it is a new plan, approved like any other', r.id !== plan.id && r.budgetInr === plan.budgetInr);
const over = pts.find((p) => !p.within)!;
ok('a point over the budget cannot become a plan', (() => { try { revisedPlan(plan, over, 'ana', 1); return false; } catch (e) { return /budget/.test((e as Error).message); } })());
ok('a revision of a revision counts on', revisedPlan(r, cheap, 'ana', 6000).ref === 'OPS-1218-ABC-r2' && revisedPlan(r, cheap, 'ana', 6000).revises === 'P1');
done();
