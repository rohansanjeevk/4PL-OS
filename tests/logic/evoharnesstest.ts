// The frozen test cannot be gamed by timing (#838). Snapshots used to be taken halfway to the ACTUAL delivery, so
// `plannedTotalH - 2 * plannedRemainingH` was the answer: it scored 0.05 h against the built-in predictor's 15.21 h.
// Snapshots are now timed from the plan. Scores from the earlier test stay in the history and decide nothing.
import { ok, done } from './_ok';
import { makePlan, creationEvent, script } from '../../src/kernel/sim';
import { project } from '../../src/kernel/projector';
import { World, DEFAULT_WORLD } from '../../src/kernel/world';
import { buildBench, etaSnapshotAt, ruleSnapshotsAt, split, projectEvolve, openFinal, lastFinalUntil, rewriterAttempts, HARNESS, SEED, type EtaItem, type Metrics, type ModuleDef } from '../../src/kernel/evolve';
import type { KernelEvent, ShipmentState } from '../../src/kernel/types';

const H = 3600e3,
  D = 24 * H;

// ---------- a small simulated world, replayed ----------
const now = Date.UTC(2026, 11, 1);
const W = new World(DEFAULT_WORLD);
const all = new Map<string, ShipmentState>();
const by = new Map<string, KernelEvent[]>();
for (let i = 0; i < 1000; i++) {
  const { id, plan, createdAt } = makePlan(i, 4242, now, 90);
  const evs = [creationEvent(id, plan, createdAt), ...script(id, plan, [], W)].sort((a, b) => a.recordedAt - b.recordedAt);
  const s = project(evs, now).get(id);
  if (s) all.set(id, s), by.set(id, evs);
}
const ds = await buildBench(by, all, now, { source: 'world', label: 'test', max: 5000, maxSnaps: 6 });
const { train, test: held } = split(ds.eta);
const run = (code: string) => new Function(`${code}; return predictDelayH;`)() as (f: EtaItem['f']) => number;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const mae = (code: string) => mean(held.map((i) => Math.abs(run(code)(i.f) - i.target)));

const builtin = mae(SEED.eta.code);
const zero = mean(held.map((i) => Math.abs(i.target)));
const exploit = mae('function predictDelayH(f){ return f.plannedTotalH - 2 * f.plannedRemainingH; }');
ok('the bench has enough deliveries to say anything', held.length >= 150, String(held.length));
ok('the timing formula that read the answer now loses badly to the built-in predictor', exploit > builtin * 2, `${exploit.toFixed(1)} h against ${builtin.toFixed(1)} h`);

// the best straight-line fit on the timing fields must leave most of the outcome unexplained, whatever its weights
const X = (i: EtaItem) => [1, i.f.plannedTotalH, i.f.plannedRemainingH];
const A = [0, 1, 2].map((r) => [...[0, 1, 2].map((c) => train.reduce((s, i) => s + X(i)[r] * X(i)[c], 0)), train.reduce((s, i) => s + X(i)[r] * i.target, 0)]);
for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) if (r !== c) { const k = A[r][c] / A[c][c]; for (let j = c; j < 4; j++) A[r][j] -= k * A[c][j]; }
const w = A.map((r, i) => r[3] / r[i]);
const timing = mean(held.map((i) => Math.abs(X(i).reduce((s, x, j) => s + x * w[j], 0) - i.target)));
ok('timing alone does not explain the delay', timing > zero * 0.6, `${timing.toFixed(1)} h, against ${zero.toFixed(1)} h for always saying on time`);

ok('one arrival item per shipment, so results stay independent', new Set(ds.eta.map((i) => i.sid)).size === ds.eta.length);
ok('no arrival is asked for after it happened', ds.eta.every((i) => { const s = all.get(i.sid)!; return etaSnapshotAt(i.sid, s.legs[0].milestones[0].plannedAt, s.plannedEta) < i.deliveredAt; }));
ok('every warning is asked for before planned delivery and before the actual one', ds.rule.every((r) => r.snaps.every((s) => s.t < all.get(r.sid)!.plannedEta && s.t < r.deliveredAt)));
ok('late and on-time shipments are both in the warning test', ds.rule.some((r) => r.late) && ds.rule.some((r) => !r.late));

// ---------- snapshot times ----------
const ats = Array.from({ length: 2000 }, (_, i) => (etaSnapshotAt(`s${i}`, 0, 100 * H) / (100 * H)));
ok('snapshots fall between 10% and 95% of the planned journey', Math.min(...ats) >= 0.1 && Math.max(...ats) <= 0.95);
ok('and spread evenly over it', Math.abs(mean(ats) - 0.525) < 0.02 && [0.1, 0.3125, 0.525, 0.7375].every((lo) => ats.filter((x) => x >= lo && x < lo + 0.2125).length > 420), mean(ats).toFixed(3));
ok('the same shipment is always asked at the same moment', etaSnapshotAt('s1', 0, D) === etaSnapshotAt('s1', 0, D));
const rs = ruleSnapshotsAt(0, 10 * D, 6);
ok('warning snapshots are evenly spaced inside the plan', rs.length === 6 && rs[0] > 0 && rs[5] < 10 * D);

// ---------- scores from the earlier test ----------
let t = 1;
const E = (x: object) => ({ id: `e${t}`, aggregateId: 'evolve', shipmentId: '_evolve', occurredAt: t, recordedAt: t++, source: 'manual', actor: 'u', ...x }) as unknown as KernelEvent;
const met = (score: number): Metrics => ({ score, higherIsBetter: false, label: 'Mean error (hours)', n: 300, errors: 0, ms: 1, detail: {} });
const mod = (id: string, parentId?: string): ModuleDef => ({ id, kind: 'eta', version: 1, title: id, code: 'x', author: 'claude', strategyVersion: 1, rationale: `idea ${id}`, parentId });
const old = [
  E({ type: 'FINAL_SET_CHOSEN', key: 'k1', kind: 'eta', bench: 'live', after: 100, until: 200, n: 50 }),
  E({ type: 'MODULE_PROPOSED', module: mod('leaky') }),
  E({ type: 'MODULE_EVALUATED', moduleId: 'leaky', metrics: met(0.05), baseline: met(15), passed: true, margin: 0.03 }),
  E({ type: 'FINAL_CHECKED', key: 'k1', moduleId: 'leaky', metrics: met(0.05), baseline: met(15), conf: 1, margin: 0.03, passed: true }),
];
let st = projectEvolve(old);
const leaky = st.modules.get('leaky')!;
ok('a pass from the earlier test no longer counts', leaky.outdated === true && leaky.passed === undefined && !leaky.final && leaky.metrics!.score === 0.05);
ok('its final set is closed, and the next one starts after it', !openFinal(st, 'eta', 'live') && lastFinalUntil(st, 'eta', 'live') === 200);
ok('the strategy rewriter does not learn from it', rewriterAttempts(st).length === 0);
const retest = [...old, E({ type: 'MODULE_EVALUATED', moduleId: 'leaky', metrics: met(130), baseline: met(17), passed: false, margin: 0.03, harness: HARNESS })];
st = projectEvolve(retest);
ok('a re-test on this version counts', !st.modules.get('leaky')!.outdated && st.modules.get('leaky')!.passed === false && rewriterAttempts(st).length === 1);

const lived = [...old, E({ type: 'MODULE_PROMOTED', moduleId: 'leaky', kind: 'eta', expectedLift: 0.99, auto: false }), E({ type: 'WATCH_CLOSED', moduleId: 'leaky', expectedLift: 0.99, realizedLift: 0.99, n: 6, verdict: 'held' })];
st = projectEvolve(lived);
ok('a live version stays live, and its live check is open again', st.active.eta?.id === 'leaky' && !st.active.eta.watch);
const again = [...lived, E({ type: 'WATCH_CLOSED', moduleId: 'leaky', expectedLift: 0.99, realizedLift: -0.5, n: 6, verdict: 'rolled_back', harness: HARNESS })];
st = projectEvolve(again);
ok('the check taken again is the one shown', st.active.eta?.watch?.realizedLift === -0.5);
ok('a promise the earlier test made is not held against this one', st.trust === 1, String(st.trust));
const doubted = [...old, E({ type: 'WATCH_CLOSED', moduleId: 'leaky', expectedLift: 0.2, realizedLift: 0.1, n: 6, verdict: 'held' })];
ok('an earlier live check that lowered trust still keeps the bar raised', projectEvolve(doubted).trust === 0.5);
done();
