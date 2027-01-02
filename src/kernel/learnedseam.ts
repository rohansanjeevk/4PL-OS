// The learned arrival-time model as the kernel reads it (#2123): the feature vector, the live
// prediction and the projection of its checks, moved unchanged from learneta.ts so the replay,
// training and final-set check there stay off the first screen. learneta.ts re-exports these, so
// its screens and tests are unchanged; do not import learneta.ts statically from anything the
// entry reaches.
import type { KernelEvent, Mode } from './types';
import type { Features } from './features';
import type { Cell, Change } from './metrics';
import { evtId } from './ids';
import type { FamilyId } from './eventfamily';

export const LEADS_H = [72, 24] as const;
const CLAMP: [number, number] = [-240, 720];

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
