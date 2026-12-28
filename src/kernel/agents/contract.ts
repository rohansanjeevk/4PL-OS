// The common contract for every agent that works outside an incident (#1181, epic #1180). docs/AGENTS.md is the guide.
//
//   team        who they are: AGENT in ops.ts. A duty is one everyday job of one of them ('finance.audit'). A new job is
//               a new duty of an existing agent, never a second agent for the same work
//   duty        what it may do is written in registry.ts: its actions, and the event types each may write
//   judgement   a DutyModule: pure functions of the facts, the time and the policy. No clock, storage, network or model.
//               The same code runs in an open page and in the scheduled worker
//   draft       what `propose` returns: target, action, reason, evidence, money, who is contacted. Every figure in it is
//               the app's own. Claude may only reword it (`words`), and the words decide nothing
//   modes       off; shadow (records what it would have done, hidden until a person has decided); propose (a person
//               decides each one); act alone (inside the admin's limits, for actions that have earned it). All start in
//               shadow, and every limit starts at zero
//   the gate    gate.ts, run by the kernel's `put` on every write: it works the proposal and its events out again from the
//               log and refuses anything that differs, whoever wrote it
import type { ExceptionState, KernelEvent, ShipmentState } from '../types';
import type { FamilyId } from '../eventfamily';
import type { StagingItem } from '../intake';
import type { Incident } from '../radar';
import type { AgentId } from '../ops';
import type { Fault } from '../checker';
import { evtId, hash } from '../ids';
import type { Rehearsal, Trial } from './rehearse';

export type AgentMode = 'off' | 'shadow' | 'propose' | 'alone';
export const AGENT_MODES: AgentMode[] = ['off', 'shadow', 'propose', 'alone'];
export const MODE_LABEL: Record<AgentMode, string> = { off: 'Off', shadow: 'Shadow', propose: 'Proposes', alone: 'Acts alone' };
export const DEFAULT_MODE: AgentMode = 'shadow';

/** What a duty may do alone in any 24 hours. All three start at zero, and only an admin changes them. */
export interface AgentLimits {
  /** the most actions; at zero nothing is done alone, not even an action that costs nothing */
  perDay: number;
  /** the most one action may cost */
  perActionInr: number;
  /** the most all of them may cost together */
  perDayInr: number;
}
export const DEFAULT_AGENT_LIMITS: AgentLimits = { perDay: 0, perActionInr: 0, perDayInr: 0 };
const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
export const validAgentLimits = (l: Partial<Record<keyof AgentLimits, unknown>> | undefined): l is AgentLimits => !!l && amount(l.perDay) && Number.isInteger(l.perDay) && amount(l.perActionInr) && amount(l.perDayInr);

// ---------- duties ----------
/** Duties built on this contract. `<agent>.<job>`; the agent is the part before the dot. */
export type DutyId = 'carrier.negotiate' | 'customs.readiness' | 'finance.audit' | 'intake.post' | 'lead.exceptions' | 'planning.stock' | TaughtId;
/** A routine a person taught (#1190, taughtlist.ts): one duty each, with its own mode, limits and record. */
export type TaughtId = `${AgentId}.taught-${string}`;
/** Agents' work that existed before the contract, registered as it is. */
export type ExistingId = 'carrier.booking' | 'carrier.outreach' | 'lead.firstlook' | 'lead.news' | 'lead.room' | 'planning.replan' | 'twin.rehearse';
/** What a stop covers: one job, every job of one agent, or everything. */
export type StopScope = DutyId | ExistingId | AgentId | 'all';
export type Contacts = 'none' | 'carrier' | 'client' | 'authority';
export interface ActionInfo {
  label: string;
  /** the only event types this action may write; none for a brief or a draft that a person takes further */
  effects: KernelEvent['type'][];
  /** who hears about it. Anything but 'none' always needs a person */
  contacts: Contacts;
  /** whether an admin may ever let it be done alone */
  alone: boolean;
  /** minutes of a person's time it saves, and the assumption behind that: an estimate, always shown as one */
  saves?: { min: number; assumes: string };
  /** try it in the twin first (#1188), and never do it alone unless that shows it better. Set for you where an effect
   *  changes a move, a booking or a plan (`MOVES`) */
  rehearse?: true;
}
export interface DutyInfo {
  id: DutyId;
  agent: AgentId;
  name: string;
  purpose: string;
  may: string[];
  mayNot: string[];
  issue: number;
  actions: Record<string, ActionInfo>;
  /** the judgement, loaded on demand so the first screen does not carry it; null until it is built */
  load: (() => Promise<DutyModule>) | null;
}

// ---------- what an agent works from, and what it returns ----------
export interface AgentFacts {
  events: readonly KernelEvent[];
  shipments: ReadonlyMap<string, ShipmentState>;
  /** delivered shipments compacted into the archive, out of the live log (#1219): look here before saying there is none */
  archived?: ReadonlyMap<string, ShipmentState>;
  exceptions: readonly ExceptionState[];
  /** documents and emails waiting in Intake */
  staging: readonly StagingItem[];
  /** the radar's incidents; empty where the radar has not run */
  incidents: readonly Incident[];
  workspace: 'live' | 'sandbox';
  /** a projection worked out once for these facts, e.g. `facts.once('orders', () => projectOrders(...))` */
  once: <T>(key: string, fn: () => T) => T;
}
export function makeFacts(x: Omit<AgentFacts, 'once'>): AgentFacts {
  const memo = new Map<string, unknown>();
  return { ...x, once: <T>(key: string, fn: () => T) => (memo.has(key) ? memo.get(key) : (memo.set(key, fn()), memo.get(key))) as T };
}
export interface Policy {
  mode: AgentMode;
  limits: AgentLimits;
}
export interface Evidence {
  text: string;
  /** where it comes from: an event id, a document or a reference a person can open */
  source: string;
}
export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export interface Draft {
  action: string;
  target: { kind: 'bid' | 'exception' | 'shipment' | 'invoice' | 'intake' | 'document' | 'load' | 'plan' | 'stock'; id: string; ref: string; shipmentId?: string };
  /** a fingerprint of the facts it rests on (`factsKey`). The same facts are never proposed twice; changed facts make a new
   *  proposal. Leave out what moves by itself, such as hours elapsed */
  key: string;
  title: string;
  reason: string;
  evidence: Evidence[];
  /** what doing it spends, in rupees: 0 for nothing, null when it is not known, and then a person decides */
  moneyInr: number | null;
  contacts: Contacts;
  /** what `effects` needs to carry it out */
  params?: Record<string, Json>;
}
export interface Proposal extends Draft {
  id: string;
  duty: DutyId;
  /** made on practice data */
  simulated: boolean;
  /** the same reason in Claude's words; shown, never acted on */
  words?: string;
  /** what the twin showed before it was proposed; none where there was nothing to try (`notTried`) */
  rehearsal?: Rehearsal;
}
export const factsKey = (...parts: (string | number | boolean | null | undefined)[]) => hash(JSON.stringify(parts));
/** A shadow proposal has its own id, so leaving shadow mode raises it afresh for a person. */
export const proposalId = (duty: DutyId, d: Pick<Draft, 'action' | 'target' | 'key'>, shadow: boolean) => `AP_${hash([duty, d.action, d.target.kind, d.target.id, d.key].join('|'))}${shadow ? 's' : ''}`;
export const toProposal = (duty: DutyId, d: Draft, shadow: boolean, workspace: AgentFacts['workspace']): Proposal => ({ id: proposalId(duty, d, shadow), duty, simulated: workspace === 'sandbox', ...d });

/** Who a proposal's events are written by: the desk itself when it acts alone, or the person who approved. */
export interface Doer {
  actor: string;
  at: number;
}
/** The actor of whatever a duty does alone. The gate refuses it anywhere else. */
export const deskActor = (duty: DutyId) => `desk:${duty}`;
export const isDesk = (actor: unknown): actor is string => typeof actor === 'string' && actor.startsWith('desk:');
/** Who the Checker's own events are written by (#1189). */
export const CHECKER_ACTOR = 'desk:checker';
/** The id of the nth event a proposal writes: the same from every runner, so work done twice is recorded once. */
export const effectId = (p: Pick<Proposal, 'id'>, n: number | string = 0) => evtId('agent', p.id, 'effect', n);

export interface Comparison {
  /** the person did what the agent would have done */
  agreed: boolean;
  did: string;
}
export interface Outcome {
  good: boolean;
  why: string;
}
/** What changed since a duty last looked (#1543, second slice): the events
 *  appended to the log, the ids and shipments they touch, and whether the
 *  moment moved. `last` is what the duty proposed at that look, in order. */
export interface ChangedTargets {
  events: readonly KernelEvent[];
  ids: ReadonlySet<string>;
  shipmentIds: ReadonlySet<string>;
  types: ReadonlySet<string>;
  timeChanged: boolean;
  /** the moment of the last look, so a duty can add the targets time alone has brought due */
  lastNow: number;
  last: readonly Draft[];
}
/** One duty's judgement. Every function is pure: same facts, same answer. */
export interface DutyModule {
  id: DutyId;
  /** everything worth doing now, best first, including what was proposed before: the runner leaves out repeats, and
   *  withdraws a waiting proposal that no longer comes back */
  propose(facts: AgentFacts, now: number, policy: Policy): Draft[];
  /** The same drafts `propose` would return, in the same order, worked out
   *  only for the targets whose events changed since the last look; null
   *  when this duty cannot tell, and the gate asks in full. The gate only
   *  offers this when the log only grew, the policy is the same, and the
   *  staging and incidents are the very objects last seen. */
  proposeChanged?(facts: AgentFacts, now: number, policy: Policy, changed: ChangedTargets): Draft[] | null;
  /** Whether a waiting proposal's draft still stands after these events were
   *  appended at the same moment: nothing they touch can change what this
   *  duty would propose for that target, in substance. The gate then checks
   *  the proposal against the draft from the last look instead of asking
   *  the duty for everything again. Absent means it never stands. */
  draftStands?(p: Proposal, appended: readonly KernelEvent[]): boolean;
  /** the events that carry it out, of the types its action lists, by `by.actor` at `by.at`, with ids from `effectId` */
  effects(p: Proposal, facts: AgentFacts, by: Doer): KernelEvent[];
  /** shadow mode: what a person has since done about the target, or null while nobody has */
  compare(p: Proposal, facts: AgentFacts): Comparison | null;
  /** how a choice carried out turned out, from what the log measured since, or null while that is not known */
  outcome(p: Proposal, facts: AgentFacts, doneAt: number): Outcome | null;
  /** optional: what to ask Claude for better wording, returning {"words": "..."}; `checkedWords` drops anything not in the facts */
  prompt?(p: Proposal): string;
  /** for an action tried in the twin first: what to run, or a sentence saying why it cannot be */
  trial?(d: Draft, facts: AgentFacts, now: number): Trial | string;
}
/** Claude's wording if it keeps to the facts: every number in it must be in the proposal. */
export function checkedWords(reply: unknown, p: Draft): string | null {
  const raw = (reply as { words?: unknown } | null)?.words;
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < 10 || text.length > 400) return null;
  const nums = (s: string): string[] => s.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const known = new Set(nums([p.title, p.reason, p.target.ref, ...p.evidence.map((e) => e.text)].join(' ')));
  return nums(text).every((n) => known.has(n)) ? text : null;
}

// ---------- events ----------
export const PROPOSALS_PER_RUN = 25;
export type Decision = 'approved' | 'changed' | 'refused';
export type AgentWorkEvent =
  /** one run of one duty that found something new: one event however many proposals, since the shared store is small */
  | { type: 'AGENT_PROPOSED'; duty: DutyId; shadow: boolean; proposals: Proposal[]; withdrawn: string[]; ai?: { calls: number; chars: number } }
  /** a person's decision; 'changed' when they did something else instead */
  | { type: 'AGENT_DECIDED'; proposalId: string; duty: DutyId; decision: Decision; reason?: string }
  /** carried out, with what it wrote and the limits in force */
  | { type: 'AGENT_DONE'; proposalId: string; duty: DutyId; action: string; alone: boolean; moneyInr: number | null; effects: string[]; limits: AgentLimits; limitsSetBy?: string; limitsSetAt?: number }
  /** shadow mode: what people did about targets the agent had judged */
  | { type: 'AGENT_COMPARED'; duty: DutyId; items: ({ proposalId: string } & Comparison)[] }
  /** the Checker's faults in waiting proposals (#1189): by rule, as the kernel works them out, or by Claude, which can only add */
  | { type: 'AGENT_CHECKED'; duty: DutyId; by: Fault['by']; items: { proposalId: string; faults: Fault[] }[]; ai?: { calls: number; chars: number } }
  | { type: 'AGENT_OUTCOME'; duty: DutyId; items: ({ proposalId: string } & Outcome)[] }
  /** admin only, see roles.ts */
  | { type: 'AGENT_MODE_SET'; duty: DutyId; mode: AgentMode }
  | { type: 'AGENT_LIMITS_SET'; duty: DutyId; limits: AgentLimits }
  | { type: 'AGENT_RESUMED'; scope: StopScope }
  /** anyone who works here may stop an agent; only an admin starts it again */
  | { type: 'AGENT_STOPPED'; scope: StopScope; reason?: string };

/** Security-pack family of each AgentWorkEvent (#487). */
export const AGENT_WORK_EVENT_FAMILY: Record<AgentWorkEvent['type'], FamilyId> = {
  AGENT_CHECKED: 'automation',
  AGENT_PROPOSED: 'automation',
  AGENT_DECIDED: 'automation',
  AGENT_DONE: 'automation',
  AGENT_COMPARED: 'automation',
  AGENT_OUTCOME: 'automation',
  AGENT_MODE_SET: 'automation',
  AGENT_LIMITS_SET: 'automation',
  AGENT_RESUMED: 'automation',
  AGENT_STOPPED: 'automation',
};
export const AGENT_EVENT_TYPES = Object.keys(AGENT_WORK_EVENT_FAMILY) as AgentWorkEvent['type'][];
export type AgentEv<T extends AgentWorkEvent['type']> = Extract<KernelEvent, { type: T }>;
