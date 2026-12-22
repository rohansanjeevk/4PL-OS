// Shadow running and the live check that never closes (#843): a prediction counts only if it came before the outcome,
// each shipment is asked once per live version, and a decline is called late rather than on a run of bad luck.
import { ok, done } from './_ok';
import { DRIFT_EVERY, DRIFT_MIN, DRIFT_WINDOW, driftItems, driftVerdict, nextBatch, scoreShadow, SETTLE_H, shadowing, shadowKey, SHADOW_CAP, SHADOW_FEW, SHADOW_MAX, SHADOW_MIN, toAsk, type ShadowEntry } from '../../src/kernel/evoshadow';
import { HARNESS, pairedConfidence, projectEvolve, SEED, type Metrics, type ModuleState } from '../../src/kernel/evolve';
import { H, rng } from '../../src/kernel/ids';
import type { KernelEvent } from '../../src/kernel/types';

const entry = (sid: string, mine: number, live: number, at = 100 * H): ShadowEntry => ({ sid, planned: 200 * H, mine, live, at });
const many = (n: number, mine: number, live: number) => Array.from({ length: n }, (_, i) => entry(`s${i}`, mine + (i % 5), live + (i % 3)));

// ---------- scoring ----------
const DUE = 200 * H + SETTLE_H * H;
const late10 = () => 210 * H; // delivered 10 h late
const good = scoreShadow(many(60, 9, 2), late10, DUE);
ok('a version closer to what happened is called better', good.verdict === 'better' && good.gain!.lo > 0 && good.mine < good.live && good.delivered === 60);
ok('one further off is called worse', scoreShadow(many(60, 2, 9), late10, DUE).verdict === 'worse');
ok('two that are alike are not called', scoreShadow(many(60, 5, 5).map((e, i) => ({ ...e, mine: e.live + (i % 2 ? 1 : -1) })), late10, DUE).verdict === 'unclear');
ok('under the minimum nothing is called', scoreShadow(many(SHADOW_MIN - 1, 9, 2), late10, DUE).verdict === 'few');
ok('a delivery from before the prediction does not count', scoreShadow(many(60, 9, 2), () => 100 * H, DUE).delivered === 0);
ok('nor does a shipment still under way', ((x) => x.delivered === 0 && x.asked === 60 && x.due === 60 && x.verdict === 'few')(scoreShadow(many(60, 9, 2), () => null, DUE)));
const one = scoreShadow([entry('a', 4, -2)], late10, DUE);
ok('the error is against the plan as it stood when asked', one.mine === 6 && one.live === 12);

// 80 shipments: 35 on time, 45 will be 60 h late. A version that rightly expects delay, judged while the late ones are still out
const mixed = Array.from({ length: 80 }, (_, i) => ({ ...entry(`m${i}`, 30 + (i % 3), i % 2), planned: 200 * H }));
const truth = (sid: string) => (200 + (+sid.slice(1) < 35 ? 0 : 60)) * H;
const sofar = (now: number) => (sid: string) => (truth(sid) <= now ? truth(sid) : null);
ok('with the late ones still out, the better version is not called worse', scoreShadow(mixed, sofar(210 * H), 210 * H).verdict === 'few');
ok('nor when some of those due are still missing', scoreShadow(mixed, (sid) => (+sid.slice(1) < 35 ? truth(sid) : null), DUE).verdict === 'few');
const full = scoreShadow(mixed, sofar(DUE), DUE);
ok('once all are due it is judged on all of them', full.delivered === 80 && full.mine < full.live);

// ---------- who is asked ----------
const ship = (id: string, start: number, eta: number, actualDelivery: number | null = null) => ({ id, plannedEta: eta, actualDelivery, legs: [{ milestones: [{ plannedAt: start }] }] });
const ships = [ship('under way', 0, 100), ship('not left', 60, 100), ship('past plan', 0, 40), ship('done', 0, 100, 45), ship('asked', 0, 100)];
ok('only shipments under way, before planned arrival and not asked yet', toAsk(ships, new Map([['asked', entry('asked', 1, 1)]]), 50).map((s) => s.id).join() === 'under way');

const fleet = (k: number, from = 0) => Array.from({ length: k }, (_, i) => ship(`f${from + i}`, 0, 9e9));
const book = (k: number, at: number) => new Map(fleet(k).map((s) => [s.id, entry(s.id, 1, 1, at)]));
ok('it stops asking at the cap', nextBatch(fleet(900), undefined, 50).length === SHADOW_CAP && nextBatch(fleet(900), book(SHADOW_CAP, 0), 2 * H).length === 0);
ok('a few new shipments wait for the hour, many do not', nextBatch(fleet(105), book(100, 5 * H), 5.5 * H).length === 0 && nextBatch(fleet(105), book(100, 5 * H), 6 * H).length === 5 && nextBatch(fleet(100 + SHADOW_FEW), book(100, 5 * H), 5.5 * H).length === SHADOW_FEW);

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
ok('worse needs both a real size and near certainty', driftVerdict(-0.1, 0.9995) === 'worse' && driftVerdict(-0.1, 0.995) === 'holding' && driftVerdict(-0.01, 1) === 'holding' && driftVerdict(0.1, 0) === 'holding');
// a version exactly as good as its parent, looked at over and over: rolled back by chance only rarely
const r = rng(7);
let long = 0,
  wrong = 0,
  caught = 0;
for (let t = 0; t < 400; t++) {
  const go = (extra: number, upTo = 200) => {
    const mine: number[] = [], par: number[] = [];
    for (let i = 0; i < upTo; i++) {
      par.push(10 + r() * 10);
      mine.push(10 + r() * 10 + extra);
      if (i + 1 >= DRIFT_MIN && (i + 1 - DRIFT_MIN) % DRIFT_EVERY === 0) {
        const s = (x: number[]) => x.reduce((a, b) => a + b, 0);
        const p = par.slice(-DRIFT_WINDOW), m = mine.slice(-DRIFT_WINDOW);
        if (driftVerdict((s(p) - s(m)) / s(p), pairedConfidence(m, p, true)) === 'worse') return true;
      }
    }
    return false;
  };
  if (go(0)) wrong++;
  if (go(3)) caught++;
  if (go(0, 1010)) long++;
}
ok('an equal version is rarely rolled back over nine looks', wrong / 400 < 0.03, `${((wrong / 400) * 100).toFixed(1)}%`);
ok('nor over fifty', long / 400 < 0.08, `${((long / 400) * 100).toFixed(1)}%`);
ok('one that is 20% worse nearly always is', caught / 400 > 0.95, `${((caught / 400) * 100).toFixed(1)}%`);
const live = projectEvolve([...propose('a'), E({ type: 'MODULE_PROMOTED', moduleId: 'a', kind: 'eta', expectedLift: 0.1, auto: false }), E({ type: 'LIVE_CHECKED', moduleId: 'a', lift: 0.05, confWorse: 0.1, n: 30, until: 9, verdict: 'holding', harness: HARNESS })]);
ok('a look is kept on the version and leaves it live', live.active.eta!.id === 'a' && live.active.eta!.checks!.length === 1);
ok('a look by an earlier version of the test does not count', projectEvolve([...propose('a'), E({ type: 'LIVE_CHECKED', moduleId: 'a', lift: 0, confWorse: 0, n: 30, until: 9, verdict: 'holding' })]).modules.get('a')!.checks === undefined);
ok('going live again starts the looks afresh', projectEvolve([...propose('a'), E({ type: 'LIVE_CHECKED', moduleId: 'a', lift: 0, confWorse: 0, n: 30, until: 9, verdict: 'holding', harness: HARNESS }), E({ type: 'MODULE_PROMOTED', moduleId: 'a', kind: 'eta', expectedLift: 0.1, auto: false })]).modules.get('a')!.checks!.length === 0);
done();
