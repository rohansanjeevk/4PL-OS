// Offering a taught routine from a pattern in a person's own exception handling (#1600). Deliberately outside
// agents/: what an agent has earned, its limits and the gate must never read a pattern (habitmoretest.ts), and
// this only ever suggests. A routine starts only when the person teaches, tests and switches it on in taught.ts.
import type { KernelEvent } from './types';
import type { AgentFacts } from './agents/contract';
import { isDesk } from './agents/contract';
import { didBy, pastCases } from './agents/taught';
import { projectRoutines, routineErrors, stable, TRIGGERS, type Action, type Routine, type Trigger } from './agents/taughtlist';
import { isPerson, optedOut } from './knowhow';
import { ruleName } from './rules';

const H = 36e5;
// ---------- offering one from a pattern (#1600) ----------
/** Enough of a person's own cases, over enough days, nearly all handled the same way, before it is offered. The
 *  offer is only a suggestion: it writes nothing, and a routine starts only when the person teaches, tests and
 *  switches it on above, inside the same fixed actions. What an agent has earned never reads this. */
export const PATTERN_MIN_CASES = 8;
export const PATTERN_MIN_DAYS = 3;
export const PATTERN_SHARE = 0.8;
const PATTERN_WINDOW = 180 * 24 * H;
export interface PatternOffer {
  /** dismissal key, written as a HABIT_SET 'no' by the person */
  key: string;
  trigger: Trigger;
  routine: Routine;
  /** the person's own closed cases of this kind in the window */
  cases: number;
  /** of those, how many they handled this way themselves */
  acted: number;
  days: number;
  simulated: boolean;
}
export function patternOffers(me: string, f: AgentFacts, now: number, people: readonly string[] = []): PatternOffer[] {
  if (!isPerson(me) || isDesk(me) || optedOut(f.events as KernelEvent[]).has(me)) return [];
  const saidNo = new Map<string, string>();
  for (const e of f.events) if (e.type === 'HABIT_SET' && e.actor === me) saidNo.set(e.key, e.state);
  const mine = pastCases(TRIGGERS, f, now).filter((c) => c.handler === me && c.resolvedAt != null && c.resolvedAt >= now - PATTERN_WINDOW);
  const out: PatternOffer[] = [];
  for (const trigger of TRIGGERS) {
    const cases = mine.filter((c) => c.topic === trigger);
    const days = new Set(cases.map((c) => Math.floor(c.openedAt / (24 * H)))).size;
    if (cases.length < PATTERN_MIN_CASES || days < PATTERN_MIN_DAYS) continue;
    const did = cases.map((c) => didBy(c, f, me));
    const candidates: { action: Action; acted: number }[] = [];
    for (const kind of ['chase', 'tell_client'] as const) candidates.push({ action: { kind }, acted: did.filter((d) => d.some((v) => v.kind === kind)).length });
    const whos = did.flatMap((d) => d.filter((v) => v.kind === 'assign' && v.detail && (!people.length || people.includes(v.detail))).map((v) => v.detail!));
    const who = [...whos.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (who) candidates.push({ action: { kind: 'assign', who }, acted: did.filter((d) => d.some((v) => v.kind === 'assign' && v.detail === who)).length });
    for (const { action, acted } of candidates.sort((a, b) => b.acted - a.acted)) {
      if (acted / cases.length < PATTERN_SHARE) continue;
      const key = `taught:${trigger}:${action.kind}`;
      if (saidNo.get(key) === 'no' || saidNo.get(key) === 'off') continue;
      const routine: Routine = {
        name: `${ruleName(trigger)}: as I handle it`.slice(0, 60),
        words: `Offered because I handled ${acted} of ${cases.length} such cases this way. Nothing runs until I teach, test and switch it on.`,
        on: [trigger],
        steps: [{ checks: [], action }],
      };
      if (routineErrors(routine).length) continue;
      if ([...projectRoutines(f.events as KernelEvent[]).values()].some((x) => !x.retired && stable([x.routine.on, x.routine.steps]) === stable([routine.on, routine.steps]))) continue;
      out.push({ key, trigger, routine, cases: cases.length, acted, days, simulated: f.workspace === 'sandbox' });
      break;
    }
  }
  return out.sort((a, b) => b.acted - a.acted);
}

