// A learned arrival-time model (#315), trained in the browser on the event log and judged against the OS's built-in
// prediction the way the prediction quality board judges everything: the predicted delivery as it stood 3 days and
// 1 day before each delivery, replayed from the log, against the actual delivery.
//
// The model is a ridge regression on the plain features the OS already works out for every shipment (features.ts):
// it learns a correction to the built-in prediction (carry the latest delay forward), so with nothing to learn it
// stays where the built-in one is. It only predicts for a mode it has seen enough deliveries of; elsewhere it says
// nothing and the built-in prediction stands. The share it predicts for is its coverage.
//
// One model per lead (#484): trained on both leads together, the correction that helps 3 days ahead was pulled
// into the 1-day prediction, where the built-in prediction already carries the latest reported delay, and made
// it worse on every synthetic business. Each lead now learns its own correction and its own penalty; a live
// prediction uses the model for the lead nearest the planned hours left.
//
// Honest testing. The newest deliveries are cut out before anything is trained (an untouched final set, chosen
// by time as Evolution chooses its own, evolve.ts chooseFinal). The penalty is picked on the older deliveries
// alone, by a time split. The final set is looked at once: the check is recorded by event, and the next check must
// use deliveries newer than it. The learned model may replace the built-in one only when `change()` (metrics.ts)
// calls its typical miss 3 days ahead a real improvement on that set, and 1 day ahead is not a real decline.
import type { KernelEvent, Mode, ShipmentState } from './types';
import type { Features } from './features';
import { features, HistCache, NetIndex } from './features';
import { primaryMode } from './analytics';
import { LEADS_H, predict, vector, type Model, type SubModel } from './learnedseam';

export { FEATURE_NAMES, LEADS_H, LEARNED_ETA_EVENT_FAMILY, learnedEventId, mayReplace, predict, projectLearned, vector, type Check, type LeadResult, type LearnedEtaEvent, type LearnedState, type Model, type SubModel } from './learnedseam';

const H = 3600_000;
/** a mode needs this many delivered shipments to train on before the model predicts for it */
export const MIN_MODE_N = 30;
/** fewer training examples than this in all, and nothing is trained */
export const MIN_TRAIN = 60;
export const LAMBDAS = [0.3, 3, 30, 300, 3000];
const MODES: Mode[] = ['ocean', 'air', 'road'];

// ---------- the replayed examples ----------
export interface Item {
  sid: string;
  ref: string;
  deliveredAt: number;
  leadH: number;
  mode: Mode;
  f: Features;
  builtinErrH: number; // the OS's built-in predicted delivery minus actual, as it stood leadH before the planned delivery
  targetH: number; // actual delivery minus planned delivery (as planned then)
}
/** Every delivered shipment replayed 3 days and 1 day before its planned delivery (#1738 — the leads a live
 * prediction stands at, from the planned hours left; nobody knew the actual then): features as known then. */
export function replay(delivered: ShipmentState[], all: Iterable<ShipmentState>, project: (events: KernelEvent[], asOf: number) => ShipmentState | undefined, max = 4000): Item[] {
  const done = delivered.filter((s) => s.actualDelivery != null).sort((a, b) => a.actualDelivery! - b.actualDelivery!);
  const ctx = { hc: new HistCache(done), net: new NetIndex(all) };
  const out: Item[] = [];
  for (const s of done.slice(-max)) {
    if (!Number.isFinite(s.plannedEta)) continue;
    for (const lead of LEADS_H) {
      const asOf = s.plannedEta - lead * H;
      if (asOf <= s.createdAt) continue;
      const then = project(s.events, asOf);
      if (!then || then.actualDelivery != null || !then.legs.length) continue;
      out.push({ sid: s.id, ref: s.plan.ref, deliveredAt: s.actualDelivery!, leadH: lead, mode: primaryMode(s), f: features(then, asOf, ctx), builtinErrH: (then.predictedEta - s.actualDelivery!) / H, targetH: (s.actualDelivery! - then.plannedEta) / H });
    }
  }
  return out;
}

// ---------- ridge regression on the correction to the built-in prediction ----------
/** Solve (A + λI) x = y by Gaussian elimination with partial pivoting (A is small and symmetric). */
function solve(A: number[][], y: number[]): number[] {
  const n = y.length;
  const M = A.map((r, i) => [...r, y[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-9;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / d;
      if (k) for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((r, i) => r[n] / (r[i] || 1e-9));
}
export function fit(items: Item[], lambda: number): Model | null {
  const modes = MODES.filter((m) => new Set(items.filter((i) => i.mode === m).map((i) => i.sid)).size >= MIN_MODE_N);
  const use = items.filter((i) => modes.includes(i.mode));
  if (use.length < MIN_TRAIN) return null;
  const X = use.map((i) => vector(i.f));
  const y = use.map((i) => i.targetH - i.f.carriedDelayH); // the correction
  const d = X[0].length;
  const mean = Array.from({ length: d }, (_, j) => X.reduce((a, x) => a + x[j], 0) / X.length);
  const sd = Array.from({ length: d }, (_, j) => Math.sqrt(X.reduce((a, x) => a + (x[j] - mean[j]) ** 2, 0) / X.length) || 1);
  const Z = X.map((x) => x.map((v, j) => (v - mean[j]) / sd[j]));
  const b = y.reduce((a, v) => a + v, 0) / y.length;
  const A = Array.from({ length: d }, (_, r) => Array.from({ length: d }, (_, c) => Z.reduce((a, z) => a + z[r] * z[c], 0) + (r === c ? lambda : 0)));
  const v = Array.from({ length: d }, (_, r) => Z.reduce((a, z, i) => a + z[r] * (y[i] - b), 0));
  return { mean, sd, w: solve(A, v), b, lambda, modes, trainedN: use.length };
}
const mae = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + Math.abs(x), 0) / xs.length : Infinity);
/** The penalty that does best on the newest quarter of the training deliveries, then refitted on all of them. */
function trainOne(pool: Item[]): SubModel | null {
  const sorted = [...pool].sort((a, b) => a.deliveredAt - b.deliveredAt);
  const cut = Math.floor(sorted.length * 0.75);
  const tr = sorted.slice(0, cut),
    va = sorted.slice(cut);
  let best = LAMBDAS[LAMBDAS.length - 1],
    bestErr = Infinity;
  for (const l of LAMBDAS) {
    const m = fit(tr, l);
    if (!m) continue;
    const errs = va.map((i) => {
      const p = predict(m, i.f, i.leadH);
      return p == null ? null : p - i.targetH;
    });
    const e = mae(errs.filter((x): x is number => x != null));
    if (e < bestErr) (bestErr = e), (best = l);
  }
  return fit(sorted, best);
}
/**
 * One model per lead (#484): the 3-day correction must not be pulled into the 1-day prediction, where the
 * built-in prediction already carries the latest delay. The top-level fields are the longest lead's model, so
 * older readers still see a whole model; modes and trainedN cover both leads.
 */
export function train(pool: Item[]): Model | null {
  const byLead: Partial<Record<number, SubModel>> = {};
  for (const lead of LEADS_H) {
    const sub = trainOne(pool.filter((i) => i.leadH === lead));
    if (sub) byLead[lead] = sub;
  }
  const subs = LEADS_H.map((l) => byLead[l]).filter((x): x is SubModel => !!x);
  if (!subs.length) return null;
  return {
    ...subs[0],
    modes: MODES.filter((m) => subs.some((s) => s.modes.includes(m))),
    trainedN: subs.reduce((a, s) => a + s.trainedN, 0),
    byLead,
  };
}

