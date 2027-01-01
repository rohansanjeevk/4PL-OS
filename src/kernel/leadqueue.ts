// The order of the exceptions queue once the Tower lead has looked at it (#1182). Apart from leadexceptions.ts so the
// Exceptions screen does not carry the judgement.
import type { ExceptionState, Severity } from './types';
import { slaDue } from './rules';

/** `told`: a person sees it, but the client knows and nothing is left to do, so it comes last. */
export type Verdict = 'false alarm' | 'routine' | 'waiting' | 'person' | 'told';
const SEV: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const ORDER: Record<Verdict, number> = { person: 0, 'false alarm': 1, routine: 1, waiting: 2, told: 3 };
/** What needs a person's judgement first, the worst and the nearest deadline leading; then proposals, then what waits. One
 *  nobody has looked at counts as needing a person. */
export function judgementFirst(rows: readonly ExceptionState[], calls: ReadonlyMap<string, { verdict: Verdict; brief?: string }>): ExceptionState[] {
  const rank = (x: ExceptionState) => ORDER[calls.get(x.id)?.verdict ?? 'person'];
  const worst = (a: ExceptionState, b: ExceptionState) => SEV[a.severity] - SEV[b.severity] || slaDue(a) - slaDue(b);
  // exceptions in one brief stand together, where the worst of them would
  const head = new Map<string, ExceptionState>();
  for (const x of rows) {
    const b = calls.get(x.id)?.brief;
    if (b && (!head.has(b) || worst(x, head.get(b)!) < 0)) head.set(b, x);
  }
  const of = (x: ExceptionState) => head.get(calls.get(x.id)?.brief ?? '') ?? x;
  return [...rows].sort((a, b) => rank(a) - rank(b) || worst(of(a), of(b)) || (of(a).id < of(b).id ? -1 : of(a).id > of(b).id ? 1 : 0) || worst(a, b));
}

export type BriefQueue = 'attention' | 'open' | 'settled' | 'all';
/**
 * The exceptions in one Tower lead brief in one queue (#2102), by the same state and severity each row
 * states: needs attention (still open and high or critical), still open, or settled (resolved or
 * cleared). Still open and settled partition the brief, and a settled exception never needs attention
 * however severe it was.
 */
export function filterBriefMembers<T extends Pick<ExceptionState, 'state' | 'severity'>>(list: readonly T[], queue: BriefQueue): T[] {
  if (queue === 'all') return [...list];
  const settled = (x: T) => x.state === 'resolved' || x.state === 'cleared';
  if (queue === 'settled') return list.filter(settled);
  if (queue === 'open') return list.filter((x) => !settled(x));
  return list.filter((x) => !settled(x) && (x.severity === 'high' || x.severity === 'critical'));
}
