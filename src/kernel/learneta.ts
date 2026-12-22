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
import { chooseFinal, partition } from './evolve';
import { ETA_MISS, change, predictionRows, type Cell, type Change } from './metrics';
import { primaryMode } from './analytics';
import { evtId } from './ids';
import type { FamilyId } from './eventfamily';

const H = 3600_000;
export const LEADS_H = [72, 24] as const;
/** a mode needs this many delivered shipments to train on before the model predicts for it */
export const MIN_MODE_N = 30;
/** fewer training examples than this in all, and nothing is trained */
export const MIN_TRAIN = 60;
export const LAMBDAS = [0.3, 3, 30, 300, 3000];
const CLAMP: [number, number] = [-240, 720];
const MODES: Mode[] = ['ocean', 'air', 'road'];

// ---------- the features, as numbers ----------
const nn = (x: number | null | undefined, d = 0) => (x == null || !Number.isFinite(x) ? d : x);
export const FEATURE_NAMES = [
  'built-in delay',
  'delay at the last step',
  'carrier estimate as delay',
  'has a carrier estimate',
  // no 'planned hours left': in a replay it is the lead minus the outcome, so a per-lead model
  // could read the answer off it (#484); live, it says nothing the lead choice has not said
  'planned door-to-door hours',
  'share of steps reported',
  'hours since the last event',
  'steps overdue',
  'longest overdue, hours',
  'disruptions reported',
  'hours in customs',
  'lane median delay',
  'lane 75th percentile delay',
  'lane late share',
  'carrier average delay',
  'carrier on-time share',
  'delay the network added on the steps ahead',
  'delay the carrier added lately',
  'ocean',
  'air',
  'road',
] as const;
export function vector(f: Features): number[] {
  const net = f.route.map((r) => r.net7dH).filter((x): x is number => x != null);
  return [
    f.carriedDelayH,
    nn(f.lastActDelayH, f.carriedDelayH),
    nn(f.estDelayH, f.carriedDelayH),
    f.estDelayH == null ? 0 : 1,
    f.plannedTotalH,
    f.fractionDone,
    Math.min(nn(f.lastEventAgeH), 24 * 14),
    f.overdue.length,
    Math.max(0, ...f.overdue.map((o) => o.lateH)),
    f.disruptions.length,
    nn(f.customsDwellH),
    f.laneStats.medianH,
    f.laneStats.p75H,
    f.laneStats.lateShare,
    f.carrierStats.avgDelayH,
    f.carrierStats.onTimePct,
    net.reduce((a, x) => a + x, 0),
    nn(f.carrierRecent14d.addedH),
    f.mode === 'ocean' ? 1 : 0,
    f.mode === 'air' ? 1 : 0,
    f.mode === 'road' ? 1 : 0,
  ];
}

// ---------- the replayed examples ----------
export interface Item {
  sid: string;
  ref: string;
  deliveredAt: number;
  leadH: number;
  mode: Mode;
  f: Features;
  builtinErrH: number; // the OS's built-in predicted delivery minus actual, as it stood leadH before delivery
  targetH: number; // actual delivery minus planned delivery (as planned then)
}
/** Every delivered shipment replayed 3 days and 1 day before delivery: features as known then, outcome as it came. */
export function replay(delivered: ShipmentState[], all: Iterable<ShipmentState>, project: (events: KernelEvent[], asOf: number) => ShipmentState | undefined, max = 4000): Item[] {
  const done = delivered.filter((s) => s.actualDelivery != null).sort((a, b) => a.actualDelivery! - b.actualDelivery!);
  const ctx = { hc: new HistCache(done), net: new NetIndex(all) };
  const out: Item[] = [];
  for (const s of done.slice(-max)) {
    for (const lead of LEADS_H) {
      const asOf = s.actualDelivery! - lead * H;
      if (asOf <= s.createdAt) continue;
      const then = project(s.events, asOf);
      if (!then || then.actualDelivery != null || !then.legs.length) continue;
      out.push({ sid: s.id, ref: s.plan.ref, deliveredAt: s.actualDelivery!, leadH: lead, mode: primaryMode(s), f: features(then, asOf, ctx), builtinErrH: (then.predictedEta - s.actualDelivery!) / H, targetH: (s.actualDelivery! - then.plannedEta) / H });
    }
  }
  return out;
}

// ---------- ridge regression on the correction to the built-in prediction ----------
export interface SubModel {
  mean: number[];
  sd: number[];
  w: number[]; // on standardised features
  b: number;
  lambda: number;
  modes: Mode[]; // modes it predicts for
  trainedN: number;
}
export interface Model extends SubModel {
  /** one correction per lead, keyed by lead hours (#484); absent on models checked before per-lead training */
  byLead?: Partial<Record<number, SubModel>>;
}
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
/** The sub-model for a lead: its own, else the nearest lead's, else the pooled one (models from before #484). */
function forLead(m: Model, leadH?: number): SubModel {
  if (!m.byLead) return m;
  const leads = LEADS_H.filter((l) => m.byLead![l]);
  if (!leads.length) return m;
  const want = leadH ?? Infinity;
  const nearest = leads.reduce((a, l) => (Math.abs(l - want) < Math.abs(a - want) ? l : a), leads[0]);
  return m.byLead[nearest]!;
}
/**
 * Predicted delay at delivery in hours, or null where the model does not predict (a mode it has not learned).
 * `leadH` is how far ahead the prediction stands; a live prediction leaves it out and the planned hours left
 * choose the nearest lead's model.
 */
export function predict(m: Model, f: Features, leadH?: number): number | null {
  const sub = forLead(m, leadH ?? f.plannedRemainingH);
  if (!sub.modes.includes(f.mode)) return null;
  const x = vector(f);
  if (sub.w.length !== x.length) return null; // a model trained on an older feature set: the built-in prediction stands
  let c = sub.b;
  for (let j = 0; j < x.length; j++) c += sub.w[j] * ((x[j] - sub.mean[j]) / sub.sd[j]);
  const p = f.carriedDelayH + c;
  return Number.isFinite(p) ? Math.max(CLAMP[0], Math.min(CLAMP[1], p)) : null;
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

// ---------- the check on the final set ----------
export interface LeadResult {
  leadH: number;
  scored: number; // deliveries in the final set at this lead
  covered: number; // of those, how many the learned model predicted
  builtin: Cell; // typical miss (ETA_MISS) of the built-in prediction, on the covered ones, with its range
  learned: Cell;
  change: Change; // learned against built-in, by change() on the typical miss
}
export interface Check {
  key: string;
  after: number; // the final set: deliveries in [after, until]
  until: number;
  model: Model;
  leads: LeadResult[];
  better: boolean; // may replace the built-in one
}
/** The rule for replacing the built-in prediction: a real improvement 3 days ahead, and no real decline 1 day ahead. */
export const mayReplace = (leads: LeadResult[]) => leads.find((l) => l.leadH === 72)?.change.verdict === 'better' && leads.find((l) => l.leadH === 24)?.change.verdict !== 'worse';

/** Train on everything before the final set, then look at the final set once. Null when there is too little. */
export function runCheck(items: Item[], ships: Map<string, ShipmentState>, lastUntil = -Infinity): { check: Check | null; why?: string } {
  // one final set per shipment's delivery time, so both leads of a shipment fall on the same side
  const byShip = [...new Map(items.map((i) => [i.sid, { deliveredAt: i.deliveredAt }])).values()];
  const fs = chooseFinal(byShip, 'eta', lastUntil);
  if (!fs) return { check: null, why: lastUntil > -Infinity ? 'Too few deliveries since the last check: the final set must be newer than any set already looked at.' : 'Too few deliveries to set any aside for a final test.' };
  const { pool, final } = partition(items, fs);
  const model = train(pool);
  if (!model) return { check: null, why: `Too few deliveries to train on: needs ${MIN_TRAIN} replayed predictions, in modes with ${MIN_MODE_N} or more delivered shipments.` };
  const leads: LeadResult[] = LEADS_H.map((leadH) => {
    const at = final.filter((i) => i.leadH === leadH);
    const pairs = at.map((i) => ({ i, p: predict(model, i.f, leadH) })).filter((x): x is { i: Item; p: number } => x.p != null);
    const s = (id: string) => ships.get(id)!;
    const ok = pairs.filter((x) => ships.has(x.i.sid));
    const learned = predictionRows(ok.map((x) => ({ s: s(x.i.sid), missH: Math.abs(x.p - x.i.targetH) })));
    const builtin = predictionRows(ok.map((x) => ({ s: s(x.i.sid), missH: Math.abs(x.i.builtinErrH) })));
    return { leadH, scored: at.length, covered: pairs.length, builtin: ETA_MISS.calc(builtin), learned: ETA_MISS.calc(learned), change: change(ETA_MISS, learned, builtin) };
  });
  return { check: { key: `learned-eta|${fs.after}|${fs.until}`, after: fs.after, until: fs.until, model, leads, better: mayReplace(leads) } };
}

// ---------- events and their projection ----------
export type LearnedEtaEvent =
  /** one look at a final set: the model trained before it and how it did against the built-in prediction */
  | { type: 'LEARNED_ETA_CHECKED'; key: string; after: number; until: number; model: Model; leads: LeadResult[]; better: boolean }
  /** the learned model replaces the built-in prediction for shipments in transit (only after a check that allows it) */
  | { type: 'LEARNED_ETA_ADOPTED'; key: string }
  /** back to the built-in prediction */
  | { type: 'LEARNED_ETA_RETIRED'; key: string; reason: string };

/** Security-pack family of each LearnedEtaEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const LEARNED_ETA_EVENT_FAMILY: Record<LearnedEtaEvent['type'], FamilyId> = {
  LEARNED_ETA_CHECKED: 'automation',
  LEARNED_ETA_ADOPTED: 'automation',
  LEARNED_ETA_RETIRED: 'automation',
};

export interface LearnedState {
  checks: (Check & { at: number; by: string })[];
  last?: Check & { at: number; by: string };
  lastUntil: number; // a new final set must start after this
  active?: Check & { adoptedAt: number; by: string };
}
export function projectLearned(events: readonly KernelEvent[]): LearnedState {
  const checks = new Map<string, Check & { at: number; by: string }>();
  let active: LearnedState['active'];
  for (const e of events) {
    if (e.type === 'LEARNED_ETA_CHECKED') checks.set(e.key, { key: e.key, after: e.after, until: e.until, model: e.model, leads: e.leads, better: mayReplace(e.leads), at: e.recordedAt, by: e.actor });
    else if (e.type === 'LEARNED_ETA_ADOPTED') {
      const c = checks.get(e.key);
      if (c?.better) active = { ...c, adoptedAt: e.recordedAt, by: e.actor }; // a check that does not allow it adopts nothing
    } else if (e.type === 'LEARNED_ETA_RETIRED' && active?.key === e.key) active = undefined;
  }
  const list = [...checks.values()].sort((a, b) => a.at - b.at);
  return { checks: list, last: list[list.length - 1], lastUntil: Math.max(-Infinity, ...list.map((c) => c.until)), active };
}
export const learnedEventId = (kind: string, key: string) => evtId('learned-eta', `${kind}:${key}`);
