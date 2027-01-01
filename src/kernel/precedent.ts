// What worked last time: how exceptions like this one were handled before, and whether the delivery was saved.
//
// Every closed exception is a case: its rule, the place, carrier and mode of its leg, what was done
// (the resolution recorded by a person, and any lever pulled on the shipment while it was open), how
// long it took, and whether the shipment was then delivered on time. For an open exception the cases with
// the same rule on other shipments are ranked by how much else they share (place, carrier, mode); the
// closest are grouped by what was done. Each suggestion cites the cases it rests on, and with too few
// similar cases the panel says so. No model is involved.
import type { ExceptionState, KernelEvent, Mode, ResolutionCode, ShipmentState } from './types';
import { RULES, excId } from './rules';
import { onTime, primaryMode } from './analytics';
import { project } from './projector';
import { LEVER, type LeverKind } from './mitigate';
import { wilson } from './stats';
import { evtId } from './ids';

const H = 36e5;
/** Fewer similar cases than this, and the panel says there is not enough to go on. */
export const MIN_CASES = 4;
export const REASON_LABEL: Record<ResolutionCode, string> = {
  CARRIER_CONFIRMED_NEW_ETA: 'Carrier confirmed a new ETA',
  CLIENT_INFORMED: 'Client informed, accepted the delay',
  REROUTED: 'Rerouted or rebooked',
  DOCS_SUBMITTED: 'Documents submitted',
  DATA_CORRECTED: 'Data corrected',
  NO_ACTION_NEEDED: 'No action needed',
};

export interface Case {
  id: string;
  sid: string;
  ref: string;
  rule: string;
  place: string;
  carrier: string;
  mode: Mode;
  openedAt: number;
  closedAt: number;
  action: string; // what was done, in words: the resolution, plus any lever pulled while it was open
  hours: number; // open to closed
  delivered: boolean;
  saved: boolean | null; // delivered on time; null while not yet delivered
  by: string;
  /** when an ops room move on this shipment was reviewed after the incident (kernel/review.ts) */
  review?: { ref: string; lever: string; verdict: string };
  /** handling instructions missed on this shipment (instructions.ts); absent where none was in force */
  missed?: number;
}
const legOf = (s: ShipmentState, seq: number) => s.legs.find((l) => l.seq === seq) ?? s.legs.find((l) => l.mode === primaryMode(s)) ?? s.legs[0];
/** Where, with whom and by what mode an exception happened: the place its leg ends, its carrier, its mode. */
export function context(x: { legSeq: number }, s: ShipmentState) {
  const l = legOf(s, x.legSeq);
  return { place: l?.to ?? s.plan.destination, carrier: l?.partyId ?? '', mode: (l?.mode ?? primaryMode(s)) as Mode };
}
export function casesFrom(exceptions: ExceptionState[], ships: Map<string, ShipmentState>, reviewed?: Map<string, { ref: string; lever: string; verdict: string }>, instructions?: Map<string, number>): Case[] {
  const out: Case[] = [];
  for (const x of exceptions) {
    if (x.state !== 'resolved' || !x.reason || x.resolvedAt == null) continue;
    const s = ships.get(x.shipmentId);
    if (!s) continue;
    const levers = (s.mitigations ?? []).filter((m) => m.at >= x.openedAt - H && m.at <= x.resolvedAt! + H).map((m) => LEVER[m.kind as LeverKind]?.label ?? m.kind);
    const c = context(x, s);
    out.push({
      id: x.id,
      sid: s.id,
      ref: s.plan.ref,
      rule: x.rule,
      ...c,
      openedAt: x.openedAt,
      closedAt: x.resolvedAt,
      action: [REASON_LABEL[x.reason], ...new Set(levers)].join(' + '),
      hours: Math.max(0, (x.resolvedAt - x.openedAt) / H),
      delivered: !!s.actualDelivery,
      saved: s.actualDelivery ? onTime(s) : null,
      by: x.resolvedBy ?? '',
      ...(reviewed?.get(s.id) ? { review: reviewed.get(s.id) } : {}),
      ...(instructions?.has(s.id) ? { missed: instructions.get(s.id) } : {}),
    });
  }
  return out;
}

export interface Suggestion {
  action: string;
  cases: Case[]; // most similar first
  n: number;
  medianH: number;
  delivered: number;
  saved: number;
  rate: number | null; // share saved, of those delivered
  lo: number;
  hi: number;
}
export interface Precedents {
  similar: Case[];
  /** what the closest cases share with this one */
  matchedOn: string[];
  enough: boolean;
  suggestions: Suggestion[];
}

/** The queues the past-actions list filters by (#1984): the same delivered and saved rate each row states.
 *  Saved most, saved half or fewer and not yet delivered partition the list; exactly half saved is in the
 *  half-or-fewer queue, and an action with nothing delivered yet is in neither saved queue. */
export type SuggestionQueue = 'savedMost' | 'savedHalfOrFewer' | 'notDelivered' | 'all';
export function filterSuggestions<T extends { delivered: number; rate: number | null }>(suggestions: T[], queue: SuggestionQueue): T[] {
  if (queue === 'all') return suggestions;
  if (queue === 'notDelivered') return suggestions.filter((g) => g.delivered === 0);
  if (queue === 'savedMost') return suggestions.filter((g) => g.rate != null && g.rate > 0.5);
  return suggestions.filter((g) => g.rate != null && g.rate <= 0.5);
}
const med = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};
export function precedents(x: ExceptionState, s: ShipmentState, cases: Case[], limit = 30): Precedents {
  const me = context(x, s);
  const scored = cases
    .filter((c) => c.rule === x.rule && c.sid !== s.id && c.closedAt < (x.resolvedAt ?? Infinity))
    .map((c) => ({ c, score: (c.place === me.place ? 2 : 0) + (c.carrier === me.carrier ? 2 : 0) + (c.mode === me.mode ? 1 : 0) }))
    .sort((a, b) => b.score - a.score || b.c.closedAt - a.c.closedAt);
  // the closest tier that still gives enough cases: shared place and carrier, then either, then the rule alone
  let pick = scored.filter((x) => x.score >= 4);
  let matchedOn = ['the same rule', 'place', 'carrier'];
  if (pick.length < MIN_CASES) {
    pick = scored.filter((x) => x.score >= 2);
    matchedOn = ['the same rule', 'place or carrier'];
  }
  if (pick.length < MIN_CASES) {
    pick = scored;
    matchedOn = ['the same rule'];
  }
  const similar = pick.slice(0, limit).map((x) => x.c);
  const by = new Map<string, Case[]>();
  for (const c of similar) by.set(c.action, [...(by.get(c.action) ?? []), c]);
  const suggestions = [...by].map(([action, cs]) => {
    const del = cs.filter((c) => c.delivered);
    const saved = del.filter((c) => c.saved).length;
    const [lo, hi] = wilson(saved, del.length);
    return { action, cases: cs, n: cs.length, medianH: med(cs.map((c) => c.hours)), delivered: del.length, saved, rate: del.length ? saved / del.length : null, lo, hi };
  });
  suggestions.sort((a, b) => (b.rate ?? -1) * Math.min(1, b.delivered / 3) - (a.rate ?? -1) * Math.min(1, a.delivered / 3) || b.n - a.n);
  return { similar, matchedOn, enough: similar.length >= MIN_CASES, suggestions };
}

// ---------- practice history for the sandbox ----------
/**
 * For delivered simulated shipments, find the exceptions that opened along the way (replaying the rules
 * every six hours of the shipment's life) and record how a team would plausibly have closed each one,
 * judged from what the event log shows happened next. Written as practice data, sandbox only.
 */
export function practiceHistory(ships: Iterable<ShipmentState>, existing: Set<string>, now: number): KernelEvent[] {
  const out: KernelEvent[] = [];
  for (const s of ships) {
    if (!s.actualDelivery || !s.plan.sim) continue;
    const start = s.createdAt,
      end = s.actualDelivery;
    const seen = new Map<string, { rule: string; legSeq: number; openedAt: number; lastAt: number }>();
    for (let t = start; t <= end + 12 * H; t += 6 * H) {
      const st = project(s.events, Math.min(t, now), Math.min(t, now)).get(s.id);
      if (!st) continue;
      for (const r of RULES)
        for (const h of r.evaluate(st, t)) {
          const id = excId(s.id, r.id, h.legSeq);
          const prev = seen.get(id);
          if (prev) prev.lastAt = t;
          else seen.set(id, { rule: r.id, legSeq: h.legSeq, openedAt: Math.max(h.openedAt, s.createdAt), lastAt: t });
        }
    }
    for (const [id, x] of seen) {
      if (existing.has(id) || x.rule === 'POD_MISSING') continue;
      const after = s.events.filter((e) => e.recordedAt >= x.openedAt && e.recordedAt <= x.lastAt + 6 * H);
      const lever = (s.mitigations ?? []).some((m) => m.at >= x.openedAt && m.at <= x.lastAt + 6 * H);
      let reason: ResolutionCode;
      let at = x.lastAt + 3 * H;
      const hold = after.find((e) => e.type === 'DISRUPTION' && e.kind === 'CUSTOMS_HOLD');
      const est = after.find((e) => e.type === 'MILESTONE' && e.classifier === 'EST');
      if (lever) reason = 'REROUTED';
      else if (hold) (reason = 'DOCS_SUBMITTED'), (at = Math.min(at, hold.recordedAt + 8 * H));
      else if (x.rule === 'MISSING_MILESTONE' || x.rule === 'SILENT_LEG') reason = 'DATA_CORRECTED';
      else if (est) (reason = 'CARRIER_CONFIRMED_NEW_ETA'), (at = Math.min(at, est.recordedAt + 2 * H));
      else reason = x.rule === 'ETA_DRIFT' ? 'CLIENT_INFORMED' : 'NO_ACTION_NEEDED';
      at = Math.max(at, x.openedAt + H);
      const base = { aggregateId: id, shipmentId: s.id, source: 'sim' as const, actor: 'sim' };
      out.push({ ...base, id: evtId('sim', id, 'PRACTICE-ACK'), type: 'EXC_ACK', exceptionId: id, occurredAt: x.openedAt, recordedAt: x.openedAt });
      out.push({ ...base, id: evtId('sim', id, 'PRACTICE-RES'), type: 'EXC_RESOLVE', exceptionId: id, reason, text: 'Practice history, inferred from what the event log shows happened next.', occurredAt: at, recordedAt: at });
    }
  }
  return out;
}
