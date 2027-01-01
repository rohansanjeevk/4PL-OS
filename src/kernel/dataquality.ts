// Data quality (#203): how far the figures can be trusted, per carrier, source and client.
//
//   checks      each is counted against the chances it had to go wrong, so a busy carrier is not penalised for
//               being busy:
//     missing   a step with no actual time on a leg where a later step has one (the step happened but was
//               never reported). Chances: steps before the last reported step of each leg
//     late      an actual time recorded more than 6 hours after it happened. Chances: actual times received
//     order     a step's actual time earlier than the step before it on the same leg. Chances: pairs of
//               reported steps
//     silent    an open shipment's step more than 48 hours past plan with no actual time and no estimate
//               recorded in the last 24 hours. Chances: open steps past plan
//     conflict  two different actual times received for the same step. Chances: steps with an actual time
//   score       100 × (1 − problems ÷ chances), over the last 28 days of steps; each check shown as a share
//               with its 95% Wilson range. Under 80 is poor
//   who         carrier: the leg's carrier; source: where the message came from (EDI, a carrier API, email,
//               manual entry, the simulator…); client: the shipment's client
//   trust       for a set of shipments: the share whose main carrier scores under 80; above 30% a screen says
//               its figures rest mostly on poor data
import type { KernelEvent, ShipmentState } from './types';
import { wilson } from './metrics';
import { canonicalRef } from './ref';

const H = 36e5;
const D = 864e5;
export const LATE_H = 6;
export const SILENT_H = 48;
export const FRESH_H = 24;
export const WINDOW_D = 28;
export const POOR = 80;
export const TRUST_SHARE = 0.3;
export const CHECKS = ['missing', 'late', 'order', 'silent', 'conflict'] as const;
export type Check = (typeof CHECKS)[number];
export const CHECK_LABEL: Record<Check, string> = { missing: 'Steps never reported', late: 'Reported over 6 hours late', order: 'Times out of order', silent: 'No word 2 days past plan', conflict: 'Conflicting times' };

export interface Tally {
  problems: number;
  chances: number;
}
export interface Part extends Tally {
  rate: number | null;
  lo: number;
  hi: number;
}
export interface Score {
  key: string;
  score: number | null;
  parts: Record<Check, Part>;
  shipments: number;
  /** score by week, oldest first, over the last four weeks */
  weeks: (number | null)[];
}
type Acc = { parts: Record<Check, Tally>; ships: Set<string>; weeks: Tally[] };
const empty = (): Acc => ({ parts: Object.fromEntries(CHECKS.map((c) => [c, { problems: 0, chances: 0 }])) as Record<Check, Tally>, ships: new Set(), weeks: [0, 1, 2, 3].map(() => ({ problems: 0, chances: 0 })) });

/** Every check for every shipment, attributed to carrier, source and client. */
export function dataQuality(ships: Iterable<ShipmentState>, now: number): { carrier: Score[]; source: Score[]; client: Score[] } {
  const by: Record<'carrier' | 'source' | 'client', Map<string, Acc>> = { carrier: new Map(), source: new Map(), client: new Map() };
  const from = now - WINDOW_D * D;
  const add = (kind: 'carrier' | 'source' | 'client', key: string, check: Check, problem: boolean, sid: string, at: number) => {
    if (!key || at < from || at > now) return;
    const a = by[kind].get(key) ?? by[kind].set(key, empty()).get(key)!;
    a.parts[check].chances++;
    if (problem) a.parts[check].problems++;
    a.ships.add(sid);
    const w = Math.min(3, Math.floor((now - at) / (7 * D)));
    a.weeks[3 - w].chances++;
    if (problem) a.weeks[3 - w].problems++;
  };
  for (const s of ships) {
    // #1472: most shipments in a long book have no check that can land in the 28-day window (every
    // step planned and reported outside it, no actual report inside it, and no silent open step, whose
    // day is always inside it). Skip those without building their event maps; the scan below is only
    // time comparisons, and anything it cannot rule out goes through the full checks unchanged.
    let live = false;
    for (const leg of s.legs) {
      const ms = leg.milestones;
      let lastReported = -1;
      for (let j = 0; j < ms.length; j++) if (ms[j].act != null) lastReported = j;
      for (let j = 0; j < ms.length && !live; j++) {
        const m = ms[j];
        if ((m.plannedAt >= from && m.plannedAt <= now) || (m.act != null && m.act >= from && m.act <= now)) live = true;
        else if (!s.actualDelivery && m.act == null && m.plannedAt < now - SILENT_H * H && j > lastReported) live = true;
      }
      if (live) break;
    }
    if (!live) {
      for (const e of s.events) {
        if (e.type === 'MILESTONE' && e.classifier === 'ACT' && e.at >= from && e.at <= now) { live = true; break; }
      }
    }
    if (!live) continue;
    const acts = new Map<string, KernelEvent[]>(); // leg|code -> ACT events
    const lastEst = new Map<string, number>(); // leg|code -> when the latest estimate was recorded
    for (const e of s.events) {
      if (e.type !== 'MILESTONE') continue;
      const k = `${e.legSeq}|${e.code}`;
      if (e.classifier === 'ACT') (acts.get(k) ?? acts.set(k, []).get(k)!).push(e);
      else lastEst.set(k, Math.max(lastEst.get(k) ?? 0, e.recordedAt));
    }
    const client = s.plan.clientId;
    for (const leg of s.legs) {
      const carrier = canonicalRef('party', leg.partyId); // a merged duplicate counts under the canonical carrier (#727)
      const ms = leg.milestones;
      const lastReported = ms.reduce((i, m, j) => (m.act != null ? j : i), -1);
      let prevAct: number | null = null; // the previous reported step’s actual time, for the order check
      ms.forEach((m, j) => {
        const k = `${leg.seq}|${m.code}`;
        const evs = acts.get(k) ?? [];
        const src = evs[0]?.source ?? '';
        // missing: a step before the last reported one with no actual time
        if (j < lastReported) {
          const miss = m.act == null;
          add('carrier', carrier, 'missing', miss, s.id, m.plannedAt);
          add('client', client, 'missing', miss, s.id, m.plannedAt);
          if (!miss) add('source', src, 'missing', false, s.id, m.plannedAt);
        }
        // late, conflict: per actual time received
        for (const e of evs) {
          if (e.type !== 'MILESTONE') continue;
          const late = e.recordedAt - e.at > LATE_H * H;
          add('carrier', carrier, 'late', late, s.id, e.at);
          add('source', e.source, 'late', late, s.id, e.at);
          add('client', client, 'late', late, s.id, e.at);
        }
        if (evs.length) {
          const times = new Set(evs.map((e) => (e.type === 'MILESTONE' ? Math.round(e.at / 6e4) : 0)));
          const clash = times.size > 1;
          add('carrier', carrier, 'conflict', clash, s.id, m.act ?? m.plannedAt);
          add('source', src, 'conflict', clash, s.id, m.act ?? m.plannedAt);
          add('client', client, 'conflict', clash, s.id, m.act ?? m.plannedAt);
        }
        // order: this step's actual against the previous reported step's
        if (m.act != null && prevAct != null) {
          const bad = m.act < prevAct - 6e4;
          add('carrier', carrier, 'order', bad, s.id, m.act);
          add('source', src, 'order', bad, s.id, m.act);
          add('client', client, 'order', bad, s.id, m.act);
        }
        // silent: an open shipment's step well past plan, no actual and no fresh estimate
        if (!s.actualDelivery && m.act == null && m.plannedAt < now - SILENT_H * H && j > lastReported) {
          const est = lastEst.get(k);
          const silent = !(est != null && est > now - FRESH_H * H);
          add('carrier', carrier, 'silent', silent, s.id, Math.max(from, now - D));
          add('client', client, 'silent', silent, s.id, Math.max(from, now - D));
        }
        if (m.act != null) prevAct = m.act;
      });
    }
  }
  const out = (m: Map<string, Acc>): Score[] =>
    [...m.entries()]
      .map(([key, a]) => {
        const probs = CHECKS.reduce((t, c) => t + a.parts[c].problems, 0),
          ch = CHECKS.reduce((t, c) => t + a.parts[c].chances, 0);
        const parts = Object.fromEntries(
          CHECKS.map((c) => {
            const t = a.parts[c];
            const [lo, hi] = wilson(t.problems, t.chances);
            return [c, { ...t, rate: t.chances ? t.problems / t.chances : null, lo, hi }];
          }),
        ) as Record<Check, Part>;
        return { key, score: ch ? Math.round(1000 * (1 - probs / ch)) / 10 : null, parts, shipments: a.ships.size, weeks: a.weeks.map((w) => (w.chances ? Math.round(1000 * (1 - w.problems / w.chances)) / 10 : null)) };
      })
      .sort((x, y) => (x.score ?? 101) - (y.score ?? 101) || y.shipments - x.shipments);
  return { carrier: out(by.carrier), source: out(by.source), client: out(by.client) };
}

// ---------- queues on the desk ----------

/** The queues the Data quality score list can be filtered to (#1894), using the same POOR
 *  threshold the header count and row highlighting use, so filter and stats never disagree.
 *  A score of exactly POOR is not poor; no score yet is its own queue, never counted as poor. */
export type ScoreQueue = 'poor' | 'ok' | 'unscored' | 'all';
export function filterScores<T extends Pick<Score, 'score'>>(list: readonly T[], queue: ScoreQueue): T[] {
  if (queue === 'all') return [...list];
  return list.filter((x) => (queue === 'unscored' ? x.score == null : x.score != null && (queue === 'poor' ? x.score < POOR : x.score >= POOR)));
}

/** For a set of shipments: the share whose main carrier scores under 80, and whether that is enough to warn. */
export function trust(ships: ShipmentState[], carriers: Score[]): { poorShare: number; warn: boolean; poor: string[] } {
  const score = new Map(carriers.map((c) => [c.key, c.score]));
  const main = (s: ShipmentState) => {
    const leg = [...s.legs].sort((a, b) => (b.milestones[b.milestones.length - 1]?.plannedAt ?? 0) - (b.milestones[0]?.plannedAt ?? 0) - ((a.milestones[a.milestones.length - 1]?.plannedAt ?? 0) - (a.milestones[0]?.plannedAt ?? 0)))[0];
    return leg ? canonicalRef('party', leg.partyId) : undefined;
  };
  const poor = new Set<string>();
  let n = 0;
  for (const s of ships) {
    const c = main(s);
    const sc = c ? score.get(c) : undefined;
    if (sc != null && sc < POOR) {
      n++;
      poor.add(c!);
    }
  }
  const share = ships.length ? n / ships.length : 0;
  return { poorShare: share, warn: share > TRUST_SHARE, poor: [...poor] };
}
