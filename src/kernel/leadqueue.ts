// The order of the exceptions queue once the Tower lead has looked at it (#1182). Apart from leadexceptions.ts so the
// Exceptions screen does not carry the judgement.
import type { ExceptionState, Severity } from './types';
import { slaDue } from './rules';

export type Verdict = 'false alarm' | 'routine' | 'waiting' | 'person';
const SEV: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const ORDER: Record<Verdict, number> = { person: 0, 'false alarm': 1, routine: 1, waiting: 2 };
/** What needs a person's judgement first, the worst and the nearest deadline leading; then proposals, then what waits. One
 *  nobody has looked at counts as needing a person. */
export function judgementFirst(rows: readonly ExceptionState[], calls: ReadonlyMap<string, { verdict: Verdict }>): ExceptionState[] {
  const rank = (x: ExceptionState) => ORDER[calls.get(x.id)?.verdict ?? 'person'];
  return [...rows].sort((a, b) => rank(a) - rank(b) || SEV[a.severity] - SEV[b.severity] || slaDue(a) - slaDue(b));
}
