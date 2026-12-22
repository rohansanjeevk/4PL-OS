// Shadow running and the live check that never closes (#843). Pure.
// Shadow: a version that passed the held-out test predicts arrivals of shipments in flight without being used. The
// prediction is an event, written before the outcome is known, so it cannot be a replay that saw the answer.
import { H } from './ids';
import type { ModuleState } from './evolve';
import { pairedGain } from './evoimpact';

/** shipment id, planned arrival when asked, delay in hours the version predicted, and the live version's */
export type ShadowRow = [sid: string, planned: number, mine: number, live: number];
export interface ShadowEntry {
  sid: string;
  planned: number;
  mine: number;
  live: number;
  at: number;
}
export const SHADOW_MAX = 3; // versions run in shadow at once
export const SHADOW_BATCH = 500; // predictions in one event, well under the store's limit per document
export const SHADOW_MIN = 30; // deliveries before a difference is called

/** Predictions are kept per version and per live version they were set against: a new live version starts a new record. */
export const shadowKey = (moduleId: string, liveId: string) => `${moduleId}|${liveId}`;
/** Still waiting: passed the held-out test, and has not failed the final check, which would keep it from going live. */
export const waiting = (m: ModuleState) => m.kind === 'eta' && m.status === 'proposed' && !!m.passed && !m.outdated && m.final?.passed !== false;
/** The versions to run in shadow: waiting arrival predictors, newest first. */
export const shadowing = (modules: Iterable<ModuleState>) =>
  [...modules].filter(waiting).sort((a, b) => b.proposedAt - a.proposedAt).slice(0, SHADOW_MAX);
/** The shipments a version has not been asked about yet and may still be asked: under way, and before planned arrival. */
export function toAsk<T extends { id: string; plannedEta: number; actualDelivery?: number | null; legs: { milestones: { plannedAt: number }[] }[] }>(ships: Iterable<T>, asked: Map<string, ShadowEntry> | undefined, now: number): T[] {
  return [...ships].filter((s) => !s.actualDelivery && !asked?.has(s.id) && s.legs[0]?.milestones[0] && s.legs[0].milestones[0].plannedAt <= now && now < s.plannedEta).sort((a, b) => a.plannedEta - b.plannedEta);
}

export interface ShadowScore {
  asked: number;
  delivered: number;
  mine: number; // mean error, hours
  live: number;
  /** hours the version is closer by, with its 99% range; null under SHADOW_MIN deliveries */
  gain: { mean: number; lo: number; hi: number } | null;
  verdict: 'better' | 'worse' | 'unclear' | 'few';
}
/** Both versions' predictions against what happened. Only deliveries that came after the prediction count. */
export function scoreShadow(entries: Iterable<ShadowEntry>, actual: (sid: string) => number | null | undefined): ShadowScore {
  let asked = 0;
  const mine: number[] = [],
    live: number[] = [];
  for (const e of entries) {
    asked++;
    const a = actual(e.sid);
    if (!a || a <= e.at) continue;
    const d = (a - e.planned) / H;
    mine.push(Math.abs(d - e.mine));
    live.push(Math.abs(d - e.live));
  }
  const n = mine.length;
  const avg = (x: number[]) => (n ? x.reduce((s, v) => s + v, 0) / n : 0);
  const base = { asked, delivered: n, mine: avg(mine), live: avg(live) };
  if (n < SHADOW_MIN) return { ...base, gain: null, verdict: 'few' };
  const gain = pairedGain(live.map((v, i) => v - mine[i]));
  return { ...base, gain, verdict: gain.lo > 0 ? 'better' : gain.hi < 0 ? 'worse' : 'unclear' };
}

// ---------- the live check that never closes ----------
export const DRIFT_MIN = 30; // deliveries looked at, at least
export const DRIFT_EVERY = 20; // new deliveries between two looks
export const DRIFT_WINDOW = 200; // the latest deliveries only, so a good start cannot hide a later decline
/** 99%, not 95%: it is looked at again and again, and each look is a chance to be wrong. */
export const DRIFT_CONF = 0.99;

/** The deliveries the next look is taken on, or null when it is not due yet. */
export function driftItems<T extends { deliveredAt: number }>(items: T[], promotedAt: number, lastUntil = 0): T[] | null {
  const since = items.filter((i) => i.deliveredAt > promotedAt).sort((a, b) => a.deliveredAt - b.deliveredAt);
  if (since.length < DRIFT_MIN || since.filter((i) => i.deliveredAt > lastUntil).length < DRIFT_EVERY) return null;
  return since.slice(-DRIFT_WINDOW);
}
/** A decline is called only when it is both large enough to matter (2%, as in the first live check) and near certain. */
export const driftVerdict = (lift: number, confWorse: number): 'holding' | 'worse' => (lift < -0.02 && confWorse >= DRIFT_CONF ? 'worse' : 'holding');
