// Earned autonomy (#247): whether the ops room may order a kind of move alone, earned from its record.
//
//   record      per kind of move: how often people approved it unchanged (overrides.ts), and how its moves turned
//               out in the reviews after each incident (review.ts: delivered on time, or late anyway; moves not
//               carried out, not approved or not yet delivered are left out)
//   earned      both records have enough cases (MIN_APPROVALS, MIN_OUTCOMES) and the bottom of each range clears
//               its bar. An admin sets the bars (AUTONOMY_BARS_SET); until then the defaults hold
//   revoked     the latest reviewed move of the kind was late anyway: it stops at once, whatever the totals,
//               and is earned back only by a later move that delivered on time
//   limits      earning autonomy never lifts the money limits: the room still acts alone only at the "Act alone"
//               level, only within the per-move and per-incident limits, and never contacts a client (rule 4)
import type { KernelEvent } from './types';
import type { RecordedReview } from './review';
import type { Acceptance } from './overrides';
import { LEVER, type LeverKind } from './mitigate';
import { wilson } from './metrics';
import type { FamilyId } from './eventfamily';

export const MIN_APPROVALS = 8;
export const MIN_OUTCOMES = 5;
export const DEFAULT_BARS = { approve: 0.7, outcome: 0.6 };
export type Bars = typeof DEFAULT_BARS;
export type AutonomyEvent = { type: 'AUTONOMY_BARS_SET'; approve: number; outcome: number };

/** Security-pack family of each AutonomyEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const AUTONOMY_EVENT_FAMILY: Record<AutonomyEvent['type'], FamilyId> = {
  AUTONOMY_BARS_SET: 'automation',
};

export function projectBars(events: KernelEvent[]): Bars & { by?: string; at?: number } {
  let b: Bars & { by?: string; at?: number } = { ...DEFAULT_BARS };
  for (const e of events)
    if (e.type === 'AUTONOMY_BARS_SET') {
      const x = e as unknown as AutonomyEvent;
      if (x.approve > 0 && x.approve <= 1 && x.outcome > 0 && x.outcome <= 1) b = { approve: x.approve, outcome: x.outcome, by: e.actor, at: e.recordedAt };
    }
  return b;
}
export interface Standing {
  kind: LeverKind;
  approvals: { n: number; ok: number; lo: number } | null;
  outcomes: { n: number; ok: number; lo: number; lastBad: boolean } | null;
  earned: boolean;
  why: string;
}
/** Whether a record has earned acting alone, and why: the one rule, for the ops room's moves and for every agent's
 *  everyday actions (agents/book.ts, #1181). */
export function judge(approvals: { n: number; ok: number; lo: number } | null, outcomes: { n: number; ok: number; lo: number; lastBad: boolean } | null, bars: Bars, say = { good: 'On time after the move', bad: 'its latest reviewed move was late anyway. A later move that delivers on time earns it back' }): { earned: boolean; why: string } {
  const pc = (v: number) => `${Math.round(v * 100)}%`;
  const no = (why: string) => ({ earned: false, why });
  if (!approvals || approvals.n < MIN_APPROVALS) return no(`Needs ${MIN_APPROVALS} decisions by people; has ${approvals?.n ?? 0}.`);
  if (approvals.lo < bars.approve) return no(`Approved unchanged ${approvals.ok} of ${approvals.n}; the bottom of its range (${pc(approvals.lo)}) is under the bar of ${pc(bars.approve)}.`);
  if (!outcomes || outcomes.n < MIN_OUTCOMES) return no(`Needs ${MIN_OUTCOMES} reviewed outcomes; has ${outcomes?.n ?? 0}.`);
  if (outcomes.lastBad) return no(`Revoked: ${say.bad}.`);
  if (outcomes.lo < bars.outcome) return no(`${say.good} ${outcomes.ok} of ${outcomes.n}; the bottom of its range (${pc(outcomes.lo)}) is under the bar of ${pc(bars.outcome)}.`);
  return { earned: true, why: `Approved unchanged ${approvals.ok} of ${approvals.n} and ${say.good.toLowerCase()} ${outcomes.ok} of ${outcomes.n}, both clear of their bars.` };
}
const kindOfLabel = new Map(Object.entries(LEVER).map(([k, v]) => [v.label, k as LeverKind]));
export function standings(acc: Acceptance[], reviews: Iterable<RecordedReview>, bars: Bars = DEFAULT_BARS): Standing[] {
  const outs = new Map<LeverKind, { at: number; good: boolean }[]>();
  for (const r of reviews)
    for (const m of r.review.moves) {
      const k = kindOfLabel.get(m.lever) ?? (m.lever as LeverKind);
      if (!LEVER[k] || (m.verdict !== 'on time' && m.verdict !== 'late anyway')) continue;
      outs.set(k, [...(outs.get(k) ?? []), { at: r.at, good: m.verdict === 'on time' }]);
    }
  return (Object.keys(LEVER) as LeverKind[]).map((kind) => {
    const a = acc.find((x) => x.kind === kind);
    const o = (outs.get(kind) ?? []).sort((x, y) => x.at - y.at);
    const approvals = a ? { n: a.n, ok: a.approved, lo: a.lo } : null;
    const okOut = o.filter((x) => x.good).length;
    const outcomes = o.length ? { n: o.length, ok: okOut, lo: wilson(okOut, o.length)[0], lastBad: !o[o.length - 1].good } : null;
    const { earned, why } = judge(approvals, outcomes, bars);
    return { kind, approvals, outcomes, earned, why };
  });
}
export const earnedKinds = (st: Standing[]) => new Set(st.filter((s) => s.earned).map((s) => s.kind));
