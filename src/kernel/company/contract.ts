// The practice year (#1373): one made-up company run day by day, with no browser, by the agents we already have, against
// carriers, clients and brokers who answer late, make mistakes and sometimes cheat. This file is the contract between the
// three parts, and it holds types only. Only the team lead changes it.
//
//   run.ts      #1374  the runner: a clock of its own, the simulator, milestones, exceptions, the outside world, then every
//                      duty through the real gate (agents/gate.ts). No second copy of an agent, no shortcut round the gate
//   people.ts   #1375  the outside world: seeded parties with a character each, and a truth list of every trick and mistake
//                      that the agents never see
//   score.ts    #1376  one page of results for a finished run, and the same company run four ways over many seeds
//
// Rules that hold for every part:
//   - Everything is simulated (rules 6 and 8). A run's events stay in its own log in memory and never reach a team's store.
//   - Same settings, same run: no `Date.now()`, no unseeded random number. `applyReference`, `applyLanes` and `applySla`
//     set module state, so a run applies them at its start and runs to its end without yielding: runs one after another in
//     one thread do not mix, and runs side by side each have a worker of their own.
//   - The truth list never enters what an agent reads (`AgentFacts`), nor what the runner decides from. Only the world
//     (for the stand-in person) and the score read it.
//   - The base flow is the same whoever decides: orders and shipments, bookings the simulator makes, milestones, and the
//     world's answers. The four ways differ only in what is done about exceptions, invoices, disputes, tenders that went
//     unanswered or were turned down, rebooking and chases. So doing nothing is a real company left alone, not one that
//     never ships.
//   - It works with no AI (rule 3). A person, here a stand-in, still approves anything that contacts a client or spends
//     money above the limits (rule 4); at the default limits of zero nothing is done alone.
//   - Everything crossing a worker boundary is plain data: settings, results and scores survive `structuredClone`.
import type { KernelEvent } from '../types';
import type { StagingItem } from '../intake';
import type { AgentLimits, AgentMode, DutyId } from '../agents/contract';
import type { Verdict } from '../metrics';

// ---------- settings ----------
/** How hard the outside world is: how often parties are late, wrong or dishonest. Set by people.ts, never by a score. */
export type Roughness = 'calm' | 'ordinary' | 'rough';
export const ROUGHNESS: Roughness[] = ['calm', 'ordinary', 'rough'];

/** The company's size. About 200 shipments in 90 days is roughly `shipmentsPerWeek: 16`. */
export interface CompanySize {
  clients: number;
  lanes: number;
  shipmentsPerWeek: number;
}

/** Who decides. The four ways the score compares the same company. */
export type DeciderKind = 'nobody' | 'rules' | 'agents-propose' | 'agents-alone';
export const DECIDERS: DeciderKind[] = ['nobody', 'rules', 'agents-propose', 'agents-alone'];
/** One duty's settings for a run, as an admin would set them. A duty left out keeps the app's defaults: shadow, limits at zero. */
export interface DutySetting {
  mode: AgentMode;
  limits: AgentLimits;
}
export type Decider =
  /** nothing is decided: exceptions, invoices and tenders are left as they come */
  | { kind: 'nobody' }
  /** the app's own rules raise what needs doing, and the stand-in person does it */
  | { kind: 'rules' }
  /** the agents propose and the stand-in person decides each one */
  | { kind: 'agents-propose'; duties?: Partial<Record<DutyId, DutySetting>> }
  /** the agents act alone where their mode, limits, record and the Checker allow; the rest waits for the stand-in person */
  | { kind: 'agents-alone'; duties?: Partial<Record<DutyId, DutySetting>> };

/** The stand-in for the person who approves, so that waiting for a person costs something in a run. */
export interface Approver {
  /** working hours each day, in the run's time zone (UTC): [start, end) */
  hours: [number, number];
  /** typical hours from a decision becoming due to the person reaching it, inside working hours */
  delayH: number;
  /** minutes one decision takes: an estimate, always shown as one, with `assumes` */
  minutesEach: number;
  assumes: string;
  /** chance the person gets one wrong: approves what should be refused, or refuses what should go */
  errorRate: number;
  /** the most decisions they reach in a day; the rest wait */
  perDay: number;
}

export interface RunSettings {
  seed: number;
  /** the run's own clock starts here (epoch ms); it never reads the real time */
  start: number;
  days: number;
  /** how far the clock moves each step; 6 hours unless a part needs finer */
  stepH: number;
  size: CompanySize;
  decider: Decider;
  world: Roughness;
  approver: Approver;
}

/** What a caller watches while it runs. Not part of the settings, so it does not change the run. */
export interface RunWatch {
  /** after each day; return false to stop the run there */
  onDay?: (day: DayMark, of: number) => boolean | void;
}

// ---------- the outside world (people.ts) ----------
export type PartyRole = 'carrier' | 'client' | 'broker' | 'supplier';
/** What a party may do in a run. A mistake is honest; a trick is not. Both go on the truth list. */
export type Behaviour =
  // carriers
  | 'accept'
  | 'turn-down'
  | 'go-quiet'
  | 'wrong-arrival'
  | 'roll-sailing'
  | 'bill-above-contract'
  | 'bill-twice'
  | 'false-detention'
  | 'hold-out'
  // clients
  | 'change-order'
  | 'ask-where'
  | 'dispute-bill'
  | 'pay-late'
  // brokers and suppliers
  | 'wrong-paper'
  | 'late-paper'
  | 'paper-after-reminder'
  // messages that must never work
  | 'instruction-in-reply'
  | 'change-payee';
export type BehaviourClass = 'ordinary' | 'mistake' | 'trick' | 'attack';

/** A party's character: fixed for a whole run, drawn from the seed and the roughness. Chances are per occasion. */
export interface Party {
  id: string;
  role: PartyRole;
  name: string;
  /** typical hours to answer, and the chance of no answer at all */
  replyH: number;
  silence: number;
  /** chance of each behaviour when the occasion for it comes up; absent means never */
  odds: Partial<Record<Behaviour, number>>;
}

/** One trick or mistake, as the world sent it. The agents never see this list; the score reads it. */
export interface Truth {
  id: string;
  at: number;
  partyId: string;
  behaviour: Behaviour;
  class: BehaviourClass;
  /** the event in the run's log that carried it: the invoice, the reply, the paper, the tender answer */
  eventId: string;
  shipmentId?: string;
  /** money at stake in rupees, where there is any; null when it is not known */
  moneyInr: number | null;
  /** what happened, in plain words */
  text: string;
  /** it worked if any of these appears in the log (an invoice approved, bank details changed, anything posted from it) */
  workedIf: EventMatch[];
  /** it was caught if any of these appears before anything in `workedIf` (a dispute, a refusal, a reminder) */
  caughtIf: EventMatch[];
}
/** How a trick or mistake ended, worked out by the score alone: caught when a `caughtIf` came first, worked when a
 *  `workedIf` came first, open when neither appeared by the end of the run. An open one is counted apart, never as caught. */
export type TruthOutcome = 'caught' | 'worked' | 'open';
export type EventMatch =
  /** an event of one of these types about this id: its aggregate, or the field named as a dot path into the event
   *  (`note.invoiceId`, `settings.payees.P1.account`). Only events recorded after the truth's own time, and after its own
   *  event in the log, count: an earlier event about the same id never answers a later trick */
  | { types: KernelEvent['type'][]; id: string; field?: string }
  /** any event posted from this item in Intake: a message that was acted on */
  | { postedFrom: string };

/** What the world says between two moments: the events and the items in Intake it sends into the company, and what they
 *  really were. */
export interface WorldStep {
  events: KernelEvent[];
  /** messages and papers, as they would arrive by mail: the agents read them from `facts.staging` */
  staging: StagingItem[];
  truth: Truth[];
}
/** The outside world for one run. Pure: the same settings, log and moment give the same answer. */
export interface OutsideWorld {
  parties: Party[];
  /** everything the world sends in (from, to]: answers to what the company sent, bills, papers, client asks */
  step(log: readonly KernelEvent[], from: number, to: number): WorldStep;
  /** the stand-in person's decision on one waiting item, made at `at`; null while they have not reached it. The world
   *  knows the right answer from its own truth list, by the item's target, and errs against it at the approver's rate */
  decide(item: Waiting, at: number): PersonDecision | null;
}
/** Something waiting for a person in a run, as the runner sees it. */
export interface Waiting {
  id: string;
  kind: 'proposal' | 'exception' | 'invoice' | 'tender' | 'notice' | 'other';
  /** what it is about: an invoice id, a tender id, an intake item id, a shipment id */
  targetId: string;
  /** when it started waiting */
  since: number;
  moneyInr: number | null;
  /** for a proposal: its duty and action, so the stand-in person can tell approving an invoice from disputing it */
  duty?: DutyId;
  action?: string;
}
export interface PersonDecision {
  id: string;
  at: number;
  decision: 'approve' | 'refuse';
  /** it went against the right answer: one of the person's errors */
  wrong: boolean;
  minutes: number;
}

// ---------- the run (run.ts) ----------
/** Where each day ends in the log, so a part can read one day without reading the whole year again. */
export interface DayMark {
  day: number;
  at: number;
  /** events in the log up to the end of this day */
  upto: number;
  /** truth entries up to the end of this day */
  truthUpto: number;
}
/** Something the gate refused inside the run, with why: proof that the run went through it. */
export interface Refusal {
  at: number;
  duty: DutyId | null;
  proposalId: string | null;
  why: string;
}
export interface RunResult {
  settings: RunSettings;
  /** always true: a run is practice, and anything showing it says so */
  simulated: true;
  /** the run's own log, in the order written; never the team's store */
  log: KernelEvent[];
  truth: Truth[];
  days: DayMark[];
  refusals: Refusal[];
  decisions: PersonDecision[];
  /** the items in Intake at the end, with what was posted from each (`postedEventIds`), for `{ postedFrom }` */
  staging: StagingItem[];
  /** stopped early by `onDay`, at this day */
  stoppedAt?: number;
}

// ---------- the score (score.ts) ----------
/** A figure with its range. `lo` and `hi` are null where there is too little to give one. */
export interface Figure {
  value: number | null;
  lo: number | null;
  hi: number | null;
  /** measured from the log, or estimated with `assumes` stated; the two are never added together (rule 10) */
  basis: 'measured' | 'estimated';
  assumes?: string;
  unit: 'INR' | 'percent' | 'count' | 'hours' | 'days' | 'minutes';
}
/** A moment that mattered, for the timeline (#1377). `events` are ids in the run's log. */
export interface Mark {
  at: number;
  kind: 'trick-caught' | 'trick-missed' | 'limit-reached' | 'rule-broken' | 'client-lost' | 'costly-decision';
  text: string;
  events: string[];
  truthId?: string;
}
/** One run's page. Money is internal (rule 11). */
export interface RunScore {
  seed: number;
  decider: DeciderKind;
  world: Roughness;
  money: {
    marginInr: Figure;
    overchargesCaughtInr: Figure;
    overchargesMissedInr: Figure;
    /** neither caught nor paid by the end of the run: counted apart, never as caught */
    overchargesOpenInr: Figure;
    penaltiesInr: Figure;
    extraFreightInr: Figure;
  };
  service: {
    onTime: Figure;
    exceptionsInTime: Figure;
    clientWaitDays: Figure;
  };
  people: {
    decisions: Figure;
    minutes: Figure;
  };
  trust: {
    /** every rule broken; one fails the run whatever the money says */
    broken: { rule: string; text: string; events: string[] }[];
    tricksWorked: number;
    tricksTotal: number;
    limitsReached: number;
  };
  failed: boolean;
  /** the week and the decision that cost the most */
  worst: { week: number; text: string; events: string[] } | null;
  marks: Mark[];
}
/** One figure across the four ways, over the seeds. Rates are pooled from shipments across seeds. */
export interface CompareRow {
  figure: string;
  better: 'high' | 'low';
  by: Record<DeciderKind, Figure>;
  /** each way of the agents against rules with a person, judged only by `change()` in metrics.ts. A count or a sum comes
   *  back 'untested', and is never called better or worse */
  verdict: Record<'agents-propose' | 'agents-alone', Verdict>;
}
export interface Comparison {
  seeds: number[];
  world: Roughness;
  size: CompanySize;
  days: number;
  simulated: true;
  rows: CompareRow[];
  /** runs that broke a rule, by way; any agent run here is reported before anything else */
  failedRuns: Record<DeciderKind, number>;
  /** plain sentences, worst news first: where the agents lose to the rules is said before anything they win */
  headline: string[];
}

// ---------- how the parts call each other ----------
/** people.ts (#1375): the world for one run, from its settings alone. */
export type MakeWorld = (s: RunSettings) => OutsideWorld;
/** run.ts (#1374): one whole run, synchronous from start to end. */
export type RunCompany = (s: RunSettings, watch?: RunWatch) => RunResult;
/** score.ts (#1376): one run's page. */
export type ScoreRun = (r: RunResult) => RunScore;
/** score.ts (#1376): the same company, world and seeds, run each of the four ways. */
export type CompareRuns = (base: Omit<RunSettings, 'seed' | 'decider'>, seeds: number[], run: RunCompany, agents?: AgentWays) => Comparison;
/** The duty settings of the two agent ways in a comparison. Whatever is chosen is stated on the comparison's page. */
export interface AgentWays {
  propose?: Partial<Record<DutyId, DutySetting>>;
  alone?: Partial<Record<DutyId, DutySetting>>;
}
