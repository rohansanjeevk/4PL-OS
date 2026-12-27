// The control room's figures for agents (#1181), one definition each: metrics.ts `agentTurnedOut`, `agentAgreement` and
// `agentTimeSaved`. Everything is counted from the record (book.ts); the time saved is an estimate and says so.
import type { RecordedReview } from '../review';
import type { KernelEvent } from '../types';
import { actedAlone, actsAlone, projectLimits, type PlanState } from '../ops';
import { booksAlone, projectBookings } from '../bookingagent';
import { projectOutreach } from '../outreach';
import { projectReplan } from '../replan';
import { projectTriage } from '../triage';
import type { DutyId, ExistingId } from './contract';
import { DUTIES, SPENDS } from './registry';
import { sharedLimit } from '../sharedlimit';
import { aloneToday, comparedCases, isStopped, limitsOf, modeOf, type AgentBook, type BookedProposal } from './book';

const DAY = 864e5;
export const FIGURE_DAYS = 30;
export interface Share {
  k: number;
  n: number;
}
export interface DutyFigures {
  waiting: number;
  doneToday: number;
  aloneToday: number;
  aloneInr: number;
  /** of finished choices with a known outcome, how many turned out well */
  turnedOut: Share;
  /** shadow mode: of the cases a person has since decided, how many they decided the same way */
  agreed: Share;
  differed: BookedProposal[];
  /** shadow answers nobody has decided on yet: a count only, so that nobody sees the answer first */
  hidden: number;
  /** estimate: minutes, by the assumption each action states; null when no action states one */
  savedMin: number | null;
  aiCalls: number;
}
export function dutyFigures(b: AgentBook, duty: DutyId, now: number): DutyFigures {
  const mine = [...b.proposals.values()].filter((p) => p.duty === duty);
  const recent = (t?: number) => t != null && t > now - FIGURE_DAYS * DAY;
  const known = mine.filter((p) => p.outcome);
  const cases = comparedCases(b, duty);
  const alone = aloneToday(b, duty, now);
  const acts = DUTIES[duty].actions;
  return {
    waiting: mine.filter((p) => p.status === 'waiting').length,
    doneToday: mine.filter((p) => p.done && p.done.at > now - DAY).length,
    aloneToday: alone.n,
    aloneInr: alone.inr,
    turnedOut: { k: known.filter((p) => p.outcome!.good).length, n: known.length },
    agreed: { k: cases.filter((p) => p.compared!.agreed).length, n: cases.length },
    differed: cases.filter((p) => !p.compared!.agreed).sort((x, y) => y.compared!.at - x.compared!.at),
    hidden: mine.filter((p) => p.shadow && !p.compared).length,
    savedMin: Object.values(acts).some((a) => a.saves) ? mine.filter((p) => recent(p.done?.at)).reduce((s, p) => s + (acts[p.action]?.saves?.min ?? 0), 0) : null,
    aiCalls: b.ai.filter((x) => x.duty === duty && recent(x.at)).reduce((s, x) => s + x.calls, 0),
  };
}
/** Duties that may do something with nobody approving, as the settings stand. One whose every such action spends money may not
 *  while the limit all agents share (`sharedInr`, #1459) is unset. */
export const actingAlone = (b: AgentBook, sharedInr: number): DutyId[] =>
  (Object.keys(b.modes) as DutyId[]).filter((d) => modeOf(b, d) === 'alone' && limitsOf(b, d).perDay > 0 && !isStopped(b, d) && (sharedInr > 0 || Object.values(DUTIES[d].actions).some((a) => a.alone && !a.effects.some((t) => SPENDS.has(t)))));

/** Work that existed before the contract, read from its own record. */
export interface ExistingStatus {
  /** what it may do without a person, in words */
  how: string;
  waiting: number;
  aloneToday: number;
  turnedOut?: Share;
  /** for a job that proposes nothing: what to say in place of what waits */
  facts?: string;
}
export function existingStatus(id: ExistingId, x: { events: KernelEvent[]; plans: PlanState[]; reviews: Iterable<RecordedReview> }, now: number): ExistingStatus {
  const today = (t: number) => t > now - DAY;
  const shared = sharedLimit(x.events).perDayInr > 0;
  const HELD = 'Proposes; a person approves until the limit all agents share is set';
  switch (id) {
    case 'lead.room': {
      const verdicts = [...x.reviews].flatMap((r) => r.review.moves.map((m) => m.verdict)).filter((v) => v === 'on time' || v === 'late anyway');
      return {
        how: actsAlone(projectLimits(x.events)) ? (shared ? 'Acts alone inside the ops room’s limits' : HELD) : 'Proposes a plan; a person approves',
        waiting: x.plans.filter((p) => !p.decided && now - p.createdAt < 3 * DAY).length,
        aloneToday: actedAlone(x.events).filter((a) => today(a.at)).reduce((n, a) => n + a.approved.length, 0),
        turnedOut: { k: verdicts.filter((v) => v === 'on time').length, n: verdicts.length },
      };
    }
    case 'carrier.booking': {
      const book = projectBookings(x.events);
      const all = [...book.proposals.values()];
      return { how: booksAlone(book.limits) ? (shared ? 'May book alone inside its own limits once earned, simulated' : HELD) : 'Proposes; a person approves', waiting: all.filter((p) => p.status === 'waiting').length, aloneToday: all.filter((p) => p.made?.alone && today(p.made.at)).length };
    }
    case 'carrier.outreach': {
      const o = projectOutreach(x.events);
      const all = [...o.chases.values()];
      return { how: o.alone.size ? 'Sends some kinds alone, simulated' : 'Drafts; a person approves', waiting: all.filter((c) => c.status === 'drafted').length, aloneToday: all.filter((c) => c.sent?.alone && today(c.sent.at)).length };
    }
    case 'planning.replan':
      return { how: 'Proposes; a person approves', waiting: projectReplan(x.events).proposals.filter((p) => p.status === 'open').length, aloneToday: 0 };
    case 'lead.firstlook':
      return { how: 'Writes a note; a person decides', waiting: [...projectTriage(x.events).values()].filter((t) => !t.decision).length, aloneToday: 0 };
    case 'twin.rehearse': {
      const tried = x.events.flatMap((e) => (e.type === 'AGENT_BOOKING_PROPOSED' ? [e.proposal.rehearsal] : e.type === 'AGENT_PROPOSED' && !e.shadow ? e.proposals.map((p) => p.rehearsal) : [])).filter((r) => r && r.verdict !== 'cannot');
      return { how: `${tried.length} plan${tried.length === 1 ? '' : 's'} tried, ${tried.filter((r) => r!.verdict === 'better').length} better than doing nothing beyond the noise. Simulated`, waiting: 0, aloneToday: 0, facts: `${tried.length} tried` };
    }
    case 'lead.news':
      return { how: 'Advises; a person reviews the news', waiting: 0, aloneToday: 0 };
  }
}

/** The Checker with people (#1189), metrics.ts `checkerOverruled`: proposals waiting with a fault, and of those it had flagged
 *  before a person decided, how many the person approved as proposed. */
export function checkerRecord(b: AgentBook): { waiting: number; decided: Share } {
  const mine = [...b.proposals.values()].filter((p) => p.checked && p.checked.rules.length + p.checked.ai.length > 0);
  const decided = mine.filter((p) => p.decided);
  return { waiting: mine.filter((p) => p.status === 'waiting').length, decided: { k: decided.filter((p) => p.decided!.decision === 'approved').length, n: decided.length } };
}
/** How the Checker's rules did on kinds of fault written after they were settled, on simulated workspaces they had not seen.
 *  tests/logic/checkerheldouttest.ts measures it and fails when this no longer holds. `kinds`: caught more often than not. */
export const HELD_OUT = { caught: { k: 139, n: 613 }, kinds: { k: 4, n: 18 }, falseAlarms: { k: 0, n: 1275 }, measured: Date.UTC(2026, 11, 23) };
