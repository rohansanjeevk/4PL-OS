// Shadow running and the live check that never closes (#843): a prediction counts only if it came before the outcome,
// each shipment is asked once per live version, and a decline is called late rather than on a run of bad luck.
import { ok, done } from './_ok';
import { DRIFT_EVERY, DRIFT_MIN, DRIFT_WINDOW, driftItems, driftVerdict, scoreShadow, shadowing, shadowKey, SHADOW_MAX, SHADOW_MIN, toAsk, type ShadowEntry } from '../../src/kernel/evoshadow';
import { HARNESS, pairedConfidence, projectEvolve, SEED, type Metrics, type ModuleState } from '../../src/kernel/evolve';
import { H, rng } from '../../src/kernel/ids';
import type { KernelEvent } from '../../src/kernel/types';

const entry = (sid: string, mine: number, live: number, at = 100 * H): ShadowEntry => ({ sid, planned: 200 * H, mine, live, at });
const many = (n: number, mine: number, live: number) => Array.from({ length: n }, (_, i) => entry(`s${i}`, mine + (i % 5), live + (i % 3)));

// ---------- scoring ----------
const late10 = () => 210 * H; // delivered 10 h late
const good = scoreShadow(many(60, 9, 2), late10);
ok('a version closer to what happened is called better', good.verdict === 'better' && good.gain!.lo > 0 && good.mine < good.live && good.delivered === 60);
ok('one further off is called worse', scoreShadow(many(60, 2, 9), late10).verdict === 'worse');
ok('two that are alike are not called', scoreShadow(many(60, 5, 5).map((e, i) => ({ ...e, mine: e.live + (i % 2 ? 1 : -1) })), late10).verdict === 'unclear');
ok('under the minimum nothing is called', scoreShadow(many(SHADOW_MIN - 1, 9, 2), late10).verdict === 'few');
ok('a delivery from before the prediction does not count', scoreShadow(many(60, 9, 2), () => 100 * H).delivered === 0);
ok('nor does a shipment still under way', scoreShadow(many(60, 9, 2), () => null).delivered === 0 && scoreShadow(many(60, 9, 2), () => null).asked === 60);
const one = scoreShadow([entry('a', 4, -2)], late10);
ok('the error is against the plan as it stood when asked', one.mine === 6 && one.live === 12);

// ---------- who is asked ----------
const ship = (id: string, start: number, eta: number, actualDelivery: number | null = null) => ({ id, plannedEta: eta, actualDelivery, legs: [{ milestones: [{ plannedAt: start }] }] });
const ships = [ship('under way', 0, 100), ship('not left', 60, 100), ship('past plan', 0, 40), ship('done', 0, 100, 45), ship('asked', 0, 100)];
ok('only shipments under way, before planned arrival and not asked yet', toAsk(ships, new Map([['asked', entry('asked', 1, 1)]]), 50).map((s) => s.id).join() === 'under way');

let n = 0;
const E = (o: object) => ({ id: `e${n}`, aggregateId: 'evolve', shipmentId: '_evolve', occurredAt: ++n, recordedAt: n, source: 'manual', actor: 'me', ...o }) as unknown as KernelEvent;
const met = (score: number): Metrics => ({ score, higherIsBetter: false, label: 'MAE', n: 400, errors: 0, ms: 1, detail: {} });
const propose = (id: string, passed = true, kind = 'eta') => [E({ type: 'MODULE_PROPOSED', module: { ...SEED.eta, id, kind, author: 'claude', title: id } }), E({ type: 'MODULE_EVALUATED', moduleId: id, metrics: met(10), baseline: met(12), passed, margin: 0.03, harness: HARNESS })];
const st = projectEvolve([...propose('a'), ...propose('failed', false), ...propose('rule', true, 'rule'), ...propose('b'), ...propose('c'), ...propose('d')]);
const run = shadowing(st.modules.values()).map((m: ModuleState) => m.id);
ok('versions that passed the held-out test run, newest first, a few at most', run.join() === 'd,c,b' && run.length === SHADOW_MAX);

const lost = projectEvolve([...propose('a'), E({ type: 'FINAL_SET_CHOSEN', key: 'f', kind: 'eta', bench: 'live', after: 1, until: 2, n: 30, harness: HARNESS }), E({ type: 'FINAL_CHECKED', key: 'f', moduleId: 'a', metrics: met(13), baseline: met(12), conf: 0.1, margin: 0.03, passed: false, harness: HARNESS })]);
ok('one that failed the final check does not run: it cannot go live', shadowing(lost.modules.values()).length === 0);

// ---------- the record ----------
const rows = (mine: number) => [['s1', 200 * H, mine, 3]];
const booked = projectEvolve([...propose('a'), E({ type: 'SHADOW_PREDICTED', moduleId: 'a', liveId: 'L1', rows: rows(1) }), E({ type: 'SHADOW_PREDICTED', moduleId: 'a', liveId: 'L1', rows: rows(9) }), E({ type: 'SHADOW_PREDICTED', moduleId: 'a', liveId: 'L2', rows: rows(5) })]);
ok('the first prediction stands; it cannot be revised later', booked.shadow.get(shadowKey('a', 'L1'))!.get('s1')!.mine === 1);
ok('a new live version starts a new record', booked.shadow.get(shadowKey('a', 'L2'))!.get('s1')!.mine === 5);
ok('a shadow run changes nothing about what is live', booked.active.eta!.id === SEED.eta.id && booked.modules.get('a')!.status === 'proposed');

// ---------- the live check ----------
const del = (k: number, from = 0) => Array.from({ length: k }, (_, i) => ({ deliveredAt: from + i + 1 }));
ok('it waits for enough deliveries since the version went live', driftItems(del(DRIFT_MIN - 1), 0) === null && driftItems(del(DRIFT_MIN), 0)!.length === DRIFT_MIN && driftItems(del(DRIFT_MIN), 5) === null);
ok('and for enough new ones since the last look', driftItems(del(50), 0, 50 - DRIFT_EVERY + 1) === null && driftItems(del(50), 0, 50 - DRIFT_EVERY)!.length === 50);
const win = driftItems(del(1000), 0)!;
ok('it looks at the latest only, so a good start cannot hide a decline', win.length === DRIFT_WINDOW && win.at(-1)!.deliveredAt === 1000);
ok('worse needs both a real size and near certainty', driftVerdict(-0.1, 0.995) === 'worse' && driftVerdict(-0.1, 0.96) === 'holding' && driftVerdict(-0.01, 1) === 'holding' && driftVerdict(0.1, 0) === 'holding');
// a version exactly as good as its parent, looked at over and over: rolled back by chance only rarely
const r = rng(7);
let wrong = 0,
  caught = 0;
for (let t = 0; t < 400; t++) {
  const go = (extra: number) => {
    const mine: number[] = [], par: number[] = [];
    for (let i = 0; i < 200; i++) {
      par.push(10 + r() * 10);
      mine.push(10 + r() * 10 + extra);
      if (i + 1 >= DRIFT_MIN && (i + 1 - DRIFT_MIN) % DRIFT_EVERY === 0) {
        const s = (x: number[]) => x.reduce((a, b) => a + b, 0);
        if (driftVerdict((s(par) - s(mine)) / s(par), pairedConfidence(mine, par, true)) === 'worse') return true;
      }
    }
    return false;
  };
  if (go(0)) wrong++;
  if (go(3)) caught++;
}
ok('an equal version is rarely rolled back over nine looks', wrong / 400 < 0.08, `${((wrong / 400) * 100).toFixed(1)}%`);
ok('one that is 20% worse nearly always is', caught / 400 > 0.95, `${((caught / 400) * 100).toFixed(1)}%`);
const live = projectEvolve([...propose('a'), E({ type: 'MODULE_PROMOTED', moduleId: 'a', kind: 'eta', expectedLift: 0.1, auto: false }), E({ type: 'LIVE_CHECKED', moduleId: 'a', lift: 0.05, confWorse: 0.1, n: 30, until: 9, verdict: 'holding' })]);
ok('a look is kept on the version and leaves it live', live.active.eta!.id === 'a' && live.active.eta!.checks!.length === 1);
ok('going live again starts the looks afresh', projectEvolve([...propose('a'), E({ type: 'LIVE_CHECKED', moduleId: 'a', lift: 0, confWorse: 0, n: 30, until: 9, verdict: 'holding' }), E({ type: 'MODULE_PROMOTED', moduleId: 'a', kind: 'eta', expectedLift: 0.1, auto: false })]).modules.get('a')!.checks!.length === 0);
done();
