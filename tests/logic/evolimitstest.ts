// The two limits on Live (#908): only a version that passed on real history runs there, and practice shipments never
// take a live one out. Both are applied where the state is worked out, so they hold whatever wrote the event.
import { ok, done } from './_ok';
import { awaiting, descent, needReal } from '../../src/kernel/evooverview';
import { goesBackTo, HARNESS, projectEvolve, provenReal, requiredMargin, SEED, type Metrics } from '../../src/kernel/evolve';
import { inWorkspace } from '../../src/kernel/work';
import type { KernelEvent } from '../../src/kernel/types';

let n = 0;
type Ws = 'live' | undefined;
const E = (o: object, ws?: Ws) => ({ id: `e${++n}`, aggregateId: 'evolve', shipmentId: '_evolve', occurredAt: n, recordedAt: n, source: 'manual', actor: 'asha', ...(ws ? { ws } : {}), ...o }) as unknown as KernelEvent;
const met = (score: number, Bench = 'x'): Metrics => ({ score, higherIsBetter: false, label: 'MAE', n: 400, errors: 0, ms: 1, detail: { Bench } });
const propose = (id: string, parentId = SEED.eta.id) => E({ type: 'MODULE_PROPOSED', module: { ...SEED.eta, id, parentId, author: 'claude', title: id } });
const held = (id: string, ws: Ws, bench: 'live' | 'world', passed = true, x: object = {}) => E({ type: 'MODULE_EVALUATED', moduleId: id, metrics: met(9), baseline: met(10), passed, margin: 0.03, harness: HARNESS, bench, ...x }, ws);
const final = (id: string, ws: Ws, bench: 'live' | 'world', passed = true, harness: number | undefined = HARNESS) => [
  E({ type: 'FINAL_SET_CHOSEN', key: `f:${id}:${bench}`, kind: 'eta', bench: bench === 'live' ? 'live' : 'world:x', after: 1, until: 2, n: 30, harness }, ws),
  E({ type: 'FINAL_CHECKED', key: `f:${id}:${bench}`, moduleId: id, metrics: met(9), baseline: met(10), conf: 0.99, margin: 0.03, passed, harness }, ws),
];
const go = (id: string, ws: Ws, x: object = {}) => E({ type: 'MODULE_PROMOTED', moduleId: id, kind: 'eta', expectedLift: 0.1, auto: false, ...x }, ws);
const back = (id: string, ws: Ws, auto: boolean) => E({ type: 'MODULE_ROLLED_BACK', moduleId: id, kind: 'eta', reason: 'worse', auto }, ws);
const watch = (id: string, ws: Ws, realizedLift: number) => E({ type: 'WATCH_CLOSED', moduleId: id, expectedLift: 0.1, realizedLift, n: 6, verdict: realizedLift < -0.02 ? 'rolled_back' : 'held', harness: HARNESS }, ws);
/** as the kernel does: each workspace first gets only its own and the shared events */
const see = (evs: KernelEvent[], ws: 'live' | 'sandbox') => projectEvolve(evs.filter((e) => inWorkspace(e, ws)), ws);
const live = (evs: KernelEvent[]) => see(evs, 'live');
const real = (id: string) => [held(id, 'live', 'live'), ...final(id, 'live', 'live')];
const SEEDED = SEED.eta.id;

// ---------- limit 1: proven on real history ----------
const sim = [propose('sim'), held('sim', undefined, 'world'), ...final('sim', undefined, 'world'), go('sim', undefined)];
ok('approved in the sandbox on simulated data, it runs in the sandbox', see(sim, 'sandbox').active.eta?.id === 'sim');
const l1 = live(sim);
ok('and not in Live, which keeps the version it has', l1.active.eta?.id === SEEDED && l1.modules.get('sim')!.status === 'proposed');
ok('Live does not list it as having gone live', descent(l1).length === 0);
ok('it does not wait for a decision in Live, but for a test on real deliveries', awaiting(l1).length === 0 && needReal(l1).map((m) => m.id).join() === 'sim');
ok('and the sandbox has no such list', needReal(see(sim, 'sandbox')).length === 0);

const practice = [propose('p'), held('p', undefined, 'live'), ...final('p', undefined, 'live'), go('p', undefined)];
ok('practice shipments are not real history, though their bench has the same name', live(practice).active.eta?.id === SEEDED);
const simInLive = [propose('w'), held('w', 'live', 'world'), ...final('w', 'live', 'world'), go('w', 'live')];
ok('a simulated world tested and approved while in Live does not count either', live(simInLive).active.eta?.id === SEEDED);
ok('nor does an autonomous approval', live([...simInLive, go('w', 'live', { auto: true })]).active.eta?.id === SEEDED);
ok('nor an approval that names another kind of module', live([propose('w'), go('w', 'live', { kind: 'view' })]).active.eta?.id === SEEDED);

ok('passing both on real deliveries lets it run', live([propose('r'), ...real('r'), go('r', 'live')]).active.eta?.id === 'r');
ok('proof after the approval does not start it: a person approves again', live([...sim, ...real('sim')]).active.eta?.id === SEEDED);
const again = live([...sim, ...real('sim')]);
ok('then it waits for a decision', awaiting(again).map((m) => m.id).join() === 'sim' && needReal(again).length === 0);
ok('and runs once approved', live([...sim, ...real('sim'), go('sim', 'live')]).active.eta?.id === 'sim');
ok('the held-out test alone is not enough', live([propose('h'), held('h', 'live', 'live'), go('h', 'live')]).active.eta?.id === SEEDED);
ok('nor the final check alone', live([propose('f'), held('f', undefined, 'world'), ...final('f', 'live', 'live'), go('f', 'live')]).active.eta?.id === SEEDED);
ok('nor a real held-out pass with a failed final check', live([propose('x'), held('x', 'live', 'live'), ...final('x', 'live', 'live', false), go('x', 'live')]).active.eta?.id === SEEDED);
ok('a later real failure takes the proof away', live([propose('y'), ...real('y'), held('y', 'live', 'live', false), go('y', 'live')]).active.eta?.id === SEEDED);
ok('a later pass on simulated data does not hide a real failure', live([propose('z'), held('z', 'live', 'live', false), ...final('z', 'live', 'live'), held('z', undefined, 'world'), go('z', 'live')]).active.eta?.id === SEEDED);
ok('a later simulated test does not wipe out real proof', live([propose('k'), ...real('k'), held('k', undefined, 'world'), go('k', 'live')]).active.eta?.id === 'k');
const used = [propose('u1'), propose('u2'), ...real('u1'), held('u2', 'live', 'live'), E({ type: 'FINAL_CHECKED', key: 'f:u1:live', moduleId: 'u2', metrics: met(9), baseline: met(10), conf: 0.99, margin: 0.03, passed: true, harness: HARNESS }, 'live'), go('u1', 'live'), go('u2', 'live')];
ok('a final set already used by another promotion proves nothing more', live(used).active.eta?.id === 'u1');
ok('nor does a pass on the test that gave the answer away', live([propose('o'), held('o', 'live', 'live', true, { harness: undefined }), ...final('o', 'live', 'live', true, 1), go('o', 'live')]).active.eta?.id === SEEDED);
ok('older events are read by the bench their score names', live([propose('q'), held('q', 'live', 'live', true, { bench: undefined, metrics: met(9, 'Live history') }), ...final('q', 'live', 'live'), go('q', 'live')]).active.eta?.id === 'q' && live([propose('q2'), held('q2', 'live', 'live', true, { bench: undefined, metrics: met(9, 'Simulated world · seed 1') }), ...final('q2', 'live', 'live'), go('q2', 'live')]).active.eta?.id === SEEDED);
ok('importers and views are unchanged', live([E({ type: 'MODULE_PROPOSED', module: { ...SEED.eta, id: 'v', kind: 'view', author: 'claude' } }), go('v', undefined, { kind: 'view' })]).pinnedViews.length === 1);

// ---------- limit 2: practice shipments do not roll back Live ----------
const on = [propose('a'), ...real('a'), go('a', 'live')];
ok('a practice check that finds it worse leaves it running in Live', live([...on, watch('a', undefined, -0.3), back('a', undefined, true)]).active.eta?.id === 'a');
ok('and does not stand in for the check on real deliveries', live([...on, watch('a', undefined, 0.1)]).modules.get('a')!.watch === undefined);
ok('while the sandbox does take it out', see([...on, back('a', undefined, true)], 'sandbox').active.eta?.id === SEEDED);
ok('a real check that finds it worse still takes it out of Live', live([...on, watch('a', 'live', -0.3), back('a', 'live', true)]).active.eta?.id === SEEDED);
ok('a person can still take it out from either workspace', live([...on, back('a', undefined, false)]).active.eta?.id === SEEDED && live([...on, back('a', 'live', false)]).active.eta?.id === SEEDED);

// a rollback must not bring in a version that never ran in Live
const child = [...sim, propose('c', 'sim'), ...real('c'), go('c', 'live')];
const fell = live([...child, back('c', 'live', true)]);
ok('a rollback in Live never brings in a version proven only on simulated data', live(child).active.eta?.id === 'c' && fell.active.eta?.id === SEEDED && goesBackTo(fell.modules, fell.modules.get('c')!)?.id === SEEDED);
ok('one that did run in Live comes back', live([...on, propose('d', 'a'), ...real('d'), go('d', 'live'), back('d', 'live', true)]).active.eta?.id === 'a');

// the two workspaces can run different versions, so what a version was built on need not be what it replaced here
const dropped = [...on, back('a', undefined, true), propose('b', SEEDED), ...real('b'), go('b', 'live')];
const ran = live(dropped);
ok('a version is compared with the one it replaced in Live, not the one it was built on', ran.active.eta?.id === 'b' && goesBackTo(ran.modules, ran.modules.get('b')!)?.id === 'a');
ok('and a rollback brings that one back', live([...dropped, back('b', 'live', true)]).active.eta?.id === 'a');
const turns = [...on, propose('b', SEEDED), ...real('b'), go('b', 'live'), E({ type: 'FINAL_SET_CHOSEN', key: 'f2', kind: 'eta', bench: 'live', after: 3, until: 4, n: 30, harness: HARNESS }, 'live'), E({ type: 'FINAL_CHECKED', key: 'f2', moduleId: 'a', metrics: met(9), baseline: met(10), conf: 0.99, margin: 0.03, passed: true, harness: HARNESS }, 'live'), go('a', 'live')];
ok('two versions that replaced each other in turn', live(turns).active.eta?.id === 'a' && live([...turns, back('a', 'live', true)]).active.eta?.id === 'b' && live([...turns, back('a', 'live', true), back('b', 'live', true)]).active.eta?.id === SEEDED);

// ---------- the bar for the next version is never lower for it ----------
const bar = (evs: KernelEvent[], ws: 'live' | 'sandbox' = 'live') => requiredMargin(see(evs, ws).trust);
const poor = [...on, watch('a', undefined, 0.03)];
ok('a poor practice check still raises the bar in Live', bar(poor) > bar(on));
ok('and a good check on real deliveries afterwards does not lower it', bar([...poor, watch('a', 'live', 0.12)]) >= bar(poor) && bar([...poor, watch('a', 'live', 0.12)], 'sandbox') >= bar(poor, 'sandbox'));
ok('proof needs a version that was tested at all', !provenReal({}, new Map()));
done();
