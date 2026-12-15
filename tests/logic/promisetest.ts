// Promise dates: dates at a stated likelihood come from the twin's futures and run later as the likelihood
// rises; levers can only buy an earlier date for more money; and quoted dates are scored against outcomes.
import { ok, done } from './_ok';
import { LEVELS, checkPromises, delayAt, forecastOf, tighter } from '../../src/kernel/promise';
import { fitSteps, runTwin } from '../../src/kernel/twin';
import { project } from '../../src/kernel/projector';
import { makePlan, creationEvent, dueEvents } from '../../src/kernel/sim';
import type { KernelEvent } from '../../src/kernel/types';

const D = 864e5, H = 36e5, now = Date.UTC(2026, 11, 15, 10);
const grid = Array.from({ length: 21 }, (_, i) => i * 2 - 4);
ok('the delay at a likelihood reads off the grid', delayAt(grid, 0.5) === 16 && delayAt(grid, 0) === -4 && delayAt(grid, 1) === 36 && Math.abs(delayAt(grid, 0.925) - 33) < 1e-9);
const f = forecastOf({ sid: 'x', plannedEta: now, base: { pLate: 0.5, p50: 16, p90: 32, grid } });
ok('dates run later as the likelihood rises', LEVELS.every((p, i) => !i || f.by[p] >= f.by[LEVELS[i - 1]]) && f.by[0.9] === now + 32 * H);
ok('the 80% range is the 10th to the 90th percentile', f.range80[0] === now && f.range80[1] === now + 32 * H);
ok('the chance of making the planned date', Math.abs(f.chanceByPlan - 0.1) < 1e-9);

const sim: KernelEvent[] = [];
for (let i = 0; i < 260; i++) {
  const { id, plan, createdAt } = makePlan(i, 1357, now, i < 160 ? 70 : 0);
  const c = creationEvent(id, plan, createdAt);
  sim.push(c);
  let st = project([c], now).get(id)!;
  const posted = new Set<string>();
  for (let pass = 0; pass < 3; pass++) {
    const due = dueEvents(st, posted, now);
    if (!due.length) break;
    for (const e of due) posted.add(e.id);
    sim.push(...due);
    st = project(sim.filter((e) => e.shipmentId === id), now).get(id)!;
  }
}
sim.sort((a, b) => a.recordedAt - b.recordedAt);
const ships = project(sim, now);
const all = [...ships.values()];
const model = fitSteps(all, now);
const live = all.filter((s) => !s.actualDelivery);
const res = runTwin(model, live, now, null, [], 300);
const fs = res.ships.map(forecastOf);
ok('every shipment in flight gets dates at every likelihood', fs.length === live.length && fs.every((x) => LEVELS.every((p, i) => Number.isFinite(x.by[p]) && (!i || x.by[p] >= x.by[LEVELS[i - 1]]))));
// levers: find a shipment with some open
let shown = 0, okFrontier = true, okBase = true;
for (const s of live.slice(0, 60)) {
  const opts = tighter(model, s, now, 0.9, [], 200);
  if (!opts.length) continue;
  const baseBy = fs.find((x) => x.sid === s.id)!;
  if (opts[0].costInr !== 0 || opts[0].levers.length !== 0) okBase = false;
  for (let i = 1; i < opts.length; i++) if (!(opts[i].costInr > opts[i - 1].costInr && opts[i].by < opts[i - 1].by)) okFrontier = false;
  if (opts.length > 1) shown++;
  void baseBy;
}
ok('the first option is to do nothing, at no cost', okBase);
ok('each dearer option buys an earlier date', okFrontier, `${shown} shipments where a lever buys an earlier 90% date`);
ok('levers buy an earlier date on some shipments', shown > 0);
// calibration replay as of 21 days ago
const t0 = now - 21 * D;
const then = [...project(sim, t0, t0).values()];
const chk = checkPromises(then, ships, t0, 21, (x, t) => fitSteps(x, t));
console.log(`     as of 21 days ago: ${chk.n} shipments scored; ${chk.held.map((h) => `${Math.round(h.p * 100)}% dates held ${Math.round(h.rate * 100)}%`).join(', ')}; 80% range held ${Math.round(chk.range80.rate * 100)}%`);
ok('quoted dates can be scored against outcomes', chk.n > 10 && chk.held.length === LEVELS.length);
ok('a later date is met at least as often', chk.held.every((h, i) => !i || h.met >= chk.held[i - 1].met));
ok('every score carries its range', chk.held.every((h) => h.lo <= h.rate && h.rate <= h.hi));
done();
