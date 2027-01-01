// Which duties may act alone (#1181), kept apart from figures.ts (#2123): the header chip on every
// screen reads this, and importing it from figures.ts pulled the control room's figures, the triage
// projection and the outreach projection into the first download, although only the agents screens
// show them. figures.ts re-exports it, so its other readers are unchanged.
import type { DutyId } from './contract';
import { DUTIES, SPENDS } from './registry';
import { isStopped, limitsOf, modeOf, type AgentBook } from './book';

/** Duties that may do something with nobody approving, as the settings stand. One whose every such action spends money may not
 *  while the limit all agents share (`sharedInr`, #1459) is unset. */
export const actingAlone = (b: AgentBook, sharedInr: number): DutyId[] =>
  (Object.keys(b.modes) as DutyId[]).filter((d) => modeOf(b, d) === 'alone' && limitsOf(b, d).perDay > 0 && !isStopped(b, d) && (sharedInr > 0 || Object.values(DUTIES[d].actions).some((a) => a.alone && !a.effects.some((t) => SPENDS.has(t)))));
