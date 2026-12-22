// The untouched final test set for Evolution (#88): chosen by time and recorded by event, cut out before anything
// else is scored, retired once it decides a promotion (or after too many failed checks), replaced only from newer
// deliveries, and never shown to the strategy rewriter.
import { ok, done } from './_ok';
import {
  projectEvolve,
  chooseFinal,
  partition,
  split,
  openFinal,
  lastFinalUntil,
  finalKey,
  benchKey,
  rewriterAttempts,
  strategyPrompt,
  SEED_STRATEGY,
  MIN_FINAL,
  MAX_FINAL_CHECKS,
  HARNESS,
  type Metrics,
  type ModuleDef,
} from '../../src/kernel/evolve';

let t = 1;
const E = (x: any) => ({ id: 'e' + t, aggregateId: 'evolve', shipmentId: '_evolve', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', harness: HARNESS, ...x }) as any;
const H = 3600e3;
const items = Array.from({ length: 1000 }, (_, i) => ({ deliveredAt: 1_700_000_000_000 + i * H, i }));

// choosing
const c = chooseFinal(items, 'eta')!;
ok('final set is the newest share', c.n === 200 && c.until === items[999].deliveredAt && c.after === items[800].deliveredAt, JSON.stringify(c));
const { pool, final } = partition(items, c);
ok('partition separates the final set exactly', final.length === 200 && pool.length === 800 && pool.every((x) => x.deliveredAt < c.after));
const sp = split(pool, 3000);
ok('held-out and training never touch the final set', [...sp.train, ...sp.test].every((x) => x.deliveredAt < c.after) && sp.test.length === 320);
ok('a new set must come from newer deliveries', chooseFinal(items, 'eta', c.until) === null);
const more = [...items, ...Array.from({ length: 120 }, (_, i) => ({ deliveredAt: items[999].deliveredAt + (i + 1) * H, i: 1000 + i }))];
const c2 = chooseFinal(more, 'eta', c.until)!;
ok('the next set is taken only from deliveries after the last one', !!c2 && c2.after > c.until && c2.n >= MIN_FINAL && c2.n <= 60, JSON.stringify(c2));

// projection: chosen, checked, retired on promotion
const bench = benchKey({ source: 'live', label: 'Live history' });
const key = finalKey('eta', bench, c.after);
const met = (score: number, n = 200): Metrics => ({ score, higherIsBetter: false, label: 'Mean error (hours)', n, errors: 0, ms: 1, detail: {} });
const mod = (id: string): ModuleDef => ({ id, kind: 'eta', version: 1, title: id, code: 'x', author: 'claude', strategyVersion: 1, rationale: `idea ${id}` });
const evs: any[] = [
  E({ type: 'FINAL_SET_CHOSEN', key, kind: 'eta', bench, ...c }),
  E({ type: 'MODULE_PROPOSED', module: mod('a') }),
  E({ type: 'MODULE_EVALUATED', moduleId: 'a', metrics: met(10, 320), baseline: met(12, 320), passed: true, margin: 0.03 }),
  E({ type: 'FINAL_CHECKED', key, moduleId: 'a', metrics: met(7.77), baseline: met(9.99), conf: 0.98, margin: 0.03, passed: true }),
];
let st = projectEvolve(evs);
ok('the final set is recorded by event and open', openFinal(st, 'eta', bench)?.key === key && st.finalSets.get(key)!.checks.length === 1);
ok('the module carries its final result apart from held-out', st.modules.get('a')!.final?.passed === true && st.modules.get('a')!.metrics!.score === 10);
evs.push(E({ type: 'MODULE_PROMOTED', moduleId: 'a', kind: 'eta', expectedLift: 0.16, auto: false }));
st = projectEvolve(evs);
ok('a final set that decided a promotion is retired', !!st.finalSets.get(key)!.retired && !openFinal(st, 'eta', bench));
ok('the next set starts after the retired one', lastFinalUntil(st, 'eta', bench) === c.until);
evs.push(E({ type: 'MODULE_PROPOSED', module: mod('b') }), E({ type: 'FINAL_CHECKED', key, moduleId: 'b', metrics: met(1), baseline: met(9), conf: 1, margin: 0.03, passed: true }));
st = projectEvolve(evs);
ok('a check on a retired set counts for nothing', !st.modules.get('b')!.final);

// too many failed looks retire a set too
const key2 = finalKey('eta', bench, c2.after);
const evs2: any[] = [E({ type: 'FINAL_SET_CHOSEN', key: key2, kind: 'eta', bench, ...c2 })];
for (let i = 0; i < MAX_FINAL_CHECKS; i++) evs2.push(E({ type: 'MODULE_PROPOSED', module: mod('f' + i) }), E({ type: 'FINAL_CHECKED', key: key2, moduleId: 'f' + i, metrics: met(9.5), baseline: met(9), conf: 0.1, margin: 0.03, passed: false }));
const st2 = projectEvolve(evs2);
ok(`a set is retired after ${MAX_FINAL_CHECKS} failed checks`, !!st2.finalSets.get(key2)!.retired);

// the rewriter never sees final-set results
const att = rewriterAttempts(st);
const prompt = strategyPrompt(SEED_STRATEGY as any, att);
ok('rewriter attempts carry held-out fields only', att.every((a) => Object.keys(a).sort().join() === 'kind,lift,passed,rationale,title'));
ok('the rewriter prompt has no final-set results', !/final/i.test(prompt) && !prompt.includes('7.77') && !prompt.includes('9.99') && prompt.includes('idea a'));
done();
