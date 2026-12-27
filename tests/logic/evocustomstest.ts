// Hours to clear customs (#844): asked when the arrival is reported, told nothing that came later, scored by the same
// frozen test as arrivals, and held to the same two limits on Live.
import { ok, done } from './_ok';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { creationEvent, makePlan, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { D, H } from '../../src/kernel/ids';
import { ClearIndex, clearingNow, customsStep } from '../../src/kernel/evocustoms';
import { buildBench, chooseFinal, HARNESS, pairedConfidence, partition, projectEvolve, SEED, split, type CustomsItem } from '../../src/kernel/evolve';
import { searchCustoms } from '../../src/kernel/evosearch';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const now = Date.UTC(2026, 11, 22);
const W = new World(DEFAULT_WORLD);
const all = new Map<string, ShipmentState>();
const evBy = new Map<string, KernelEvent[]>();
for (let i = 0; i < 9125; i++) {
  const { id, plan, createdAt } = makePlan(i, DEFAULT_WORLD.seed * 31 + 7, now, 365);
  const evs = [creationEvent(id, plan, createdAt), ...script(id, plan, [], W)].sort((a, b) => a.recordedAt - b.recordedAt);
  const s = project(evs, now).get(id);
  if (s) all.set(id, s), evBy.set(id, evs);
}
const ds = await buildBench(evBy, all, now, { source: 'world', label: 'w', max: 20000, maxSnaps: 1 });
const items = ds.customs;
ok('past clearances become test items', items.length > 800, String(items.length));
ok('one for each shipment, oldest first', new Set(items.map((i) => i.sid)).size === items.length && items.every((x, i) => !i || items[i - 1].deliveredAt <= x.deliveredAt));
ok('the answer is the hours from arrival to clearance', items.every((i) => { const x = customsStep(all.get(i.sid)!).at(-1)!; return Math.abs(i.target - (x.clear.act! - x.from.act!) / H) < 0.01 && i.target > 0; }));
ok('the clearance step is still open in the facts given', items.every((i) => i.f.route.some((r) => r.code === 'CUSTOMS_CLEARED')));

// changing what happened after the question must not change the facts
const pick = items[Math.floor(items.length / 2)];
const x0 = customsStep(all.get(pick.sid)!).at(-1)!;
const later = (s: ShipmentState): ShipmentState => ({ ...s, legs: s.legs.map((l) => ({ ...l, milestones: l.milestones.map((m) => (m.act != null && m.act > x0.from.act! + 2 * H ? { ...m, act: m.act + 500 * H } : m)) })) });
const a = new ClearIndex(all.values()), b = new ClearIndex([...all.values()].map(later));
const key = `p|${x0.clear.locationId}|${x0.leg.mode}`, t = x0.from.act!;
ok('only clearances finished before the question count', a.ask(key, t - 180 * D, t).n > 0 && JSON.stringify(a.ask(key, t - 180 * D, t)) === JSON.stringify(b.ask(key, t - 180 * D, t)));

const told = customsStep(all.get(items[0].sid)!).at(-1)!, tk = `p|${told.clear.locationId}|${told.leg.mode}`, rep = told.clear.actRecordedAt!;
ok('and only once it was reported', rep > told.clear.act! && new ClearIndex([all.get(items[0].sid)!]).ask(tk, 0, rep).n === 0 && new ClearIndex([all.get(items[0].sid)!]).ask(tk, 0, rep + 1).n === 1);

// the built-in search, scored in place as the frozen test does
const fs = chooseFinal(items, 'customs')!;
const { pool, final } = partition(items, fs);
const { train, test } = split(pool);
const hit = (await searchCustoms(train as CustomsItem[], SEED.customs.id))!;
ok('the built-in search finds a version without Claude', !!hit && /predictClearanceH/.test(hit.code));
const run = new Function(`${hit.code}; return predictClearanceH;`)() as (f: CustomsItem['f']) => number;
const errs = (g: (f: CustomsItem['f']) => number, it: CustomsItem[]) => it.map((i) => Math.abs(g(i.f) - i.target));
for (const [name, it] of [['held-out', test], ['final', final]] as const) {
  const p = errs((f) => f.customs.plannedH, it), m = errs(run, it);
  const mean = (v: number[]) => v.reduce((s, y) => s + y, 0) / v.length;
  ok(`it is closer than the plan on the ${name} clearances`, mean(m) < mean(p) && pairedConfidence(p, m, true) >= 0.95, `${mean(m).toFixed(2)} h against ${mean(p).toFixed(2)} h on ${it.length}`);
}
ok('and is deterministic', (await searchCustoms(train as CustomsItem[], SEED.customs.id))!.code === hit.code);

// waiting now
const today = [...evBy].flatMap(([id, evs]) => project(evs, now - 5 * D, now - 5 * D).get(id) ?? []); // as it was known five days ago
const open = clearingNow(today, today, now - 5 * D);
ok('one that has moved on is not waiting, even with no clearance reported', open.length < today.flatMap((s) => customsStep(s)).filter((x) => x.clear.act == null).length && open.every((c) => { const s = today.find((y) => y.id === c.id)!; const x = customsStep(s).find((y) => y.clear.act == null)!; return s.legs.every((l) => l.seq <= x.leg.seq || l.milestones.every((m) => m.act == null)); }));
ok('waiting shipments have arrived and not cleared', open.length > 0 && open.every((c) => c.arrivedAt <= now - 5 * D && customsStep(today.find((s) => s.id === c.id)!).some((x) => x.clear.act == null)));

// the same gate and limits
let n = 0;
const E = (o: object) => ({ id: `e${++n}`, aggregateId: 'evolve', shipmentId: '_evolve', occurredAt: n, recordedAt: n, source: 'manual', actor: 'a', ...o }) as unknown as KernelEvent;
const met = (score: number) => ({ score, higherIsBetter: false, label: 'm', n: 400, errors: 0, ms: 1, detail: {} });
const evs = [E({ type: 'MODULE_PROPOSED', module: { ...SEED.customs, id: 'c', author: 'search' } }), E({ type: 'MODULE_EVALUATED', moduleId: 'c', metrics: met(9), baseline: met(10), passed: true, margin: 0.03, harness: HARNESS, bench: 'world' }), E({ type: 'MODULE_PROMOTED', moduleId: 'c', kind: 'customs', expectedLift: 0.1, auto: false })];
ok('an approved version runs in the sandbox and leaves the other kinds alone', projectEvolve(evs).active.customs?.id === 'c' && projectEvolve(evs).active.eta?.id === SEED.eta.id);
ok('and not in Live without proof on real deliveries', projectEvolve(evs, 'live').active.customs?.id === SEED.customs.id);
done();
