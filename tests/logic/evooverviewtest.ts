// What the Evolution screen opens with (#839): the sentence says only what the figures support, and the line of descent
// tells who replaced whom, what was promised and what was delivered.
import { ok, done } from './_ok';
import { awaiting, descent, headline, progress, PROGRESS_MIN, warned } from '../../src/kernel/evooverview';
import { HARNESS, projectEvolve, SEED, type Metrics } from '../../src/kernel/evolve';
import type { KernelEvent } from '../../src/kernel/types';

const errs = (n: number, base: number) => Array.from({ length: n }, (_, i) => base + (i % 7));
ok('too few deliveries: no figure and no claim', progress('m', errs(PROGRESS_MIN - 1, 5), errs(PROGRESS_MIN - 1, 9)) === null && /Too few/.test(headline(null)));
const better = progress('m', errs(100, 5), errs(100, 9))!;
ok('closer than the first version, with the hours', better.verdict === 'better' && /4\.0 h closer than/.test(headline(better)));
ok('further off is said as plainly', /4\.0 h further off than/.test(headline(progress('m', errs(100, 9), errs(100, 5))!)));
const same = progress('m', errs(100, 5).map((x, i) => x + (i % 2 ? 3 : -3)), errs(100, 5))!;
ok('a difference inside the range is not called one', same.verdict === 'unclear' && /no clear difference/.test(headline(same)) && !/closer|further/.test(headline(same)));
const first = progress(SEED.eta.id, errs(100, 5), errs(100, 5))!;
ok('with the first version still live, no improvement is claimed', first.verdict === 'first' && !/closer|further|difference/.test(headline(first)));

const w = warned([true, true, false, false], [1, null, 2, null]);
ok('a warning counts as true only for a late shipment', w.caught === 1 && w.late === 2 && w.warnings === 2);

let n = 0;
const E = (o: object) => ({ id: `e${++n}`, aggregateId: 'evolve', shipmentId: '_evolve', occurredAt: n, recordedAt: n, source: 'manual', actor: 'asha', ...o }) as unknown as KernelEvent;
const met = (score: number): Metrics => ({ score, higherIsBetter: false, label: 'MAE', n: 400, errors: 0, ms: 1, detail: { Bench: 'Simulated world' } });
const propose = (id: string, parentId: string, passed = true) => [E({ type: 'MODULE_PROPOSED', module: { ...SEED.eta, id, parentId, author: 'claude', title: id } }), E({ type: 'MODULE_EVALUATED', moduleId: id, metrics: met(9), baseline: met(10), passed, margin: 0.03, harness: HARNESS })];
const live = (id: string, auto = false) => E({ type: 'MODULE_PROMOTED', moduleId: id, kind: 'eta', expectedLift: 0.1, auto });
const final = (id: string, passed: boolean) => [E({ type: 'FINAL_SET_CHOSEN', key: `f${id}`, kind: 'eta', bench: 'live', after: 1, until: 2, n: 30, harness: HARNESS }), E({ type: 'FINAL_CHECKED', key: `f${id}`, moduleId: id, metrics: met(9), baseline: met(10), conf: 0.99, margin: 0.03, passed, harness: HARNESS })];

const st = projectEvolve([...propose('a', SEED.eta.id), live('a'), E({ type: 'WATCH_CLOSED', moduleId: 'a', expectedLift: 0.1, realizedLift: 0.05, n: 6, verdict: 'held', harness: HARNESS }), E({ type: 'LIVE_CHECKED', moduleId: 'a', lift: 0.07, confWorse: 0, n: 40, until: 5, verdict: 'holding', harness: HARNESS }), ...propose('b', 'a'), live('b', true), E({ type: 'MODULE_ROLLED_BACK', moduleId: 'b', kind: 'eta', reason: 'worse', auto: true }), ...propose('c', 'a'), live('c')]);
const d = descent(st);
ok('newest first, one step for each time a version went live', d.map((s) => s.title).join() === 'c,b,a');
ok('who approved it, or that it shipped alone', d[2].by === 'asha' && d[1].by === null);
ok('the first replaced the one the OS came with', d[2].replaced === SEED.eta.title && d[2].end?.how === 'replaced');
ok('the latest look is what it delivered', d[2].delivered?.lift === 0.07 && d[2].delivered.n === 40 && d[2].promised === 0.1 && d[2].simulated);
ok('a rollback says why, and the next one replaces what came back', d[1].end?.how === 'rolled back' && d[1].end.reason === 'worse' && d[0].replaced === 'a' && !d[0].end);
ok('a promise from the faulty test does not count', descent(projectEvolve([...propose('x', SEED.eta.id).map((e) => ({ ...e, harness: undefined }) as KernelEvent), live('x')]))[0].promised === null);

ok('only what can still be approved waits for a decision', awaiting(projectEvolve([...propose('p', SEED.eta.id), ...propose('q', SEED.eta.id, false), ...propose('r', SEED.eta.id), ...final('r', false), ...propose('s', SEED.eta.id), ...final('s', true)])).map((m) => m.id).join() === 's,p');
done();
