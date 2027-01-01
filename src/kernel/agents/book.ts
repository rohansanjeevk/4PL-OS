// The record of what agents proposed, what people decided and how it turned out, projected from the log (#1181), and what
// each action has earned. Earning is autonomy.ts and overrides.ts: one rule for the ops room and for everyday work.
import type { KernelEvent } from '../types';
import { AGENT, type AgentId } from '../ops';
import { acceptance, type Acceptance } from '../overrides';
import { judge, projectBars, type Bars } from '../autonomy';
import { wilson } from '../stats';
import type { Fault } from '../checker';
import { DEFAULT_AGENT_LIMITS, DEFAULT_MODE, isDesk, AGENT_MODES, validAgentLimits, type AgentLimits, type AgentMode, type Comparison, type Decision, type DutyId, type ExistingId, type Outcome, type Policy, type Proposal, type StopScope } from './contract';
import { DUTIES, EXISTING, isDuty, isScope } from './registry';

const DAY = 864e5;
export interface BookedProposal extends Proposal {
  at: number;
  shadow: boolean;
  /** shadow: nobody has been shown it. waiting: for a person. replaced: newer facts made a new proposal. withdrawn: no
   *  longer needed. changed: the person did something else */
  status: 'shadow' | 'waiting' | 'replaced' | 'withdrawn' | 'refused' | 'changed' | 'approved' | 'done';
  decided?: { at: number; by: string; decision: Decision; reason?: string };
  done?: { at: number; by: string; alone: boolean; moneyInr: number | null; effects: string[]; limits: AgentLimits; limitsSetBy?: string; limitsSetAt?: number; /** done alone though the settings then in force did not allow it; shown, never hidden */ outside?: string };
  compared?: Comparison & { at: number };
  outcome?: Outcome & { at: number };
  /** the Checker's faults as last recorded (#1189): `rules` as they stood then, `ai` everything Claude has raised, which nothing takes back */
  checked?: { at: number; rules: Fault[]; ai: Fault[]; looked?: number };
}
export interface LimitsInForce extends AgentLimits {
  by?: string;
  at?: number;
}
export type SettingChange = { at: number; by: string } & (
  | { what: 'mode'; duty: DutyId; from: AgentMode; to: AgentMode }
  | { what: 'limits'; duty: DutyId; from: AgentLimits; to: AgentLimits }
  | { what: 'stopped' | 'resumed'; scope: StopScope; reason?: string }
);
export interface AgentBook {
  proposals: Map<string, BookedProposal>;
  modes: Partial<Record<DutyId, AgentMode>>;
  limits: Partial<Record<DutyId, LimitsInForce>>;
  stops: Map<StopScope, { at: number; by: string; reason?: string }>;
  /** every change of a mode, a limit or a stop, oldest first */
  changes: SettingChange[];
  /** calls to Claude, by duty */
  ai: { at: number; duty: DutyId; calls: number; chars: number }[];
  /** how many decisions, comparisons and outcomes the fold has taken in:
   *  what a duty has earned can only change when this does (#1543) */
  recordVersion: number;
}
export const modeOf = (b: AgentBook, d: DutyId): AgentMode => b.modes[d] ?? DEFAULT_MODE;
export const limitsOf = (b: AgentBook, d: DutyId): LimitsInForce => b.limits[d] ?? { ...DEFAULT_AGENT_LIMITS };
export const policyOf = (b: AgentBook, d: DutyId): Policy => ({ mode: modeOf(b, d), limits: bareLimits(limitsOf(b, d)) });
export const bareLimits = (l: AgentLimits): AgentLimits => ({ perDay: l.perDay, perActionInr: l.perActionInr, perDayInr: l.perDayInr });
/** Whether a job is stopped, by itself, through its agent, or with everything. */
export const isStopped = (b: AgentBook, id: DutyId | ExistingId): boolean =>
  b.stops.has('all') || b.stops.has(id) || (isDuty(id) ? [DUTIES[id].agent] : (EXISTING[id].members ?? [EXISTING[id].agent])).some((a) => b.stops.has(a));

/** What a duty did alone in the 24 hours before `now`. */
export function aloneToday(b: AgentBook, duty: DutyId, now: number): { n: number; inr: number } {
  let n = 0,
    inr = 0;
  const indexed = foldStates.get(b)?.alone.get(duty);
  if (indexed) {
    for (const x of indexed) if (x.at > now - DAY) (n++, (inr += x.moneyInr ?? 0));
    return { n, inr };
  }
  for (const p of b.proposals.values()) if (p.duty === duty && p.done?.alone && p.done.at > now - DAY) (n++, (inr += p.done.moneyInr ?? 0));
  return { n, inr };
}
/** The one reading of the limits, for the gate and for marking what was done outside them. */
export function limitErrors(b: AgentBook, duty: DutyId, moneyInr: number | null, now: number): string[] {
  const l = limitsOf(b, duty);
  const rs = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
  if (!(l.perDay > 0)) return ['No limit for acting alone is set, so a person decides.'];
  const out: string[] = [];
  const used = aloneToday(b, duty, now);
  if (used.n + 1 > l.perDay) out.push(`It has done ${used.n} alone in the last 24 hours; the limit is ${l.perDay}.`);
  if (moneyInr == null || !Number.isFinite(moneyInr) || moneyInr < 0) out.push('What it would cost is not known.');
  else if (moneyInr > 0) {
    if (moneyInr > l.perActionInr) out.push(`${rs(moneyInr)} is over the limit of ${rs(l.perActionInr)} for one action.`);
    if (used.inr + moneyInr > l.perDayInr) out.push(`With ${rs(used.inr)} already spent alone in the last 24 hours, this would pass the limit of ${rs(l.perDayInr)}.`);
  }
  return out;
}

interface FoldState {
  latest: Map<string, BookedProposal>;
  /** done alone, by duty, oldest first: aloneToday reads only the last day of it */
  alone: Map<DutyId, { at: number; moneyInr: number | null }[]>;
}
const foldStates = new WeakMap<AgentBook, FoldState>();
const newBook = (): AgentBook => ({ proposals: new Map(), modes: {}, limits: {}, stops: new Map(), changes: [], ai: [], recordVersion: 0 });

function foldAgents(b: AgentBook, st: FoldState, events: Iterable<KernelEvent>): AgentBook {
  const latest = st.latest;
  for (const e of events) {
    if (!e.type.startsWith('AGENT_')) continue;
    const at = e.recordedAt;
    const person = e.actor !== 'system' && !isDesk(e.actor);
    switch (e.type) {
      case 'AGENT_PROPOSED': {
        if (!isDuty(e.duty) || !Array.isArray(e.proposals)) break;
        for (const id of e.withdrawn ?? []) {
          const p = b.proposals.get(id);
          if (p?.status === 'waiting' && p.duty === e.duty) p.status = 'withdrawn';
        }
        for (const p of e.proposals) {
          if (!p?.id || b.proposals.has(p.id) || p.duty !== e.duty) continue;
          const about = `${p.duty}|${p.target.kind}|${p.target.id}`;
          const old = latest.get(about);
          if (old?.status === 'waiting') old.status = 'replaced';
          const now: BookedProposal = { ...p, at, shadow: e.shadow, status: e.shadow ? 'shadow' : 'waiting' };
          b.proposals.set(p.id, now);
          latest.set(about, now);
        }
        if (e.ai?.calls) b.ai.push({ at, duty: e.duty, calls: e.ai.calls, chars: e.ai.chars });
        break;
      }
      case 'AGENT_DECIDED': {
        const p = b.proposals.get(e.proposalId);
        if (!p || p.status !== 'waiting' || !person) break;
        p.decided = { at, by: e.actor, decision: e.decision, ...(e.reason ? { reason: e.reason } : {}) };
        p.status = e.decision;
        b.recordVersion++;
        break;
      }
      case 'AGENT_DONE': {
        const p = b.proposals.get(e.proposalId);
        if (!p || p.done || (e.alone ? p.status !== 'waiting' : p.status !== 'approved')) break;
        const outside = !e.alone ? undefined : isStopped(b, p.duty) ? 'it was stopped' : modeOf(b, p.duty) !== 'alone' ? 'it was not set to act alone' : limitErrors(b, p.duty, e.moneyInr, at)[0];
        p.done = { at, by: e.actor, alone: e.alone, moneyInr: e.moneyInr, effects: e.effects, limits: e.limits, ...(e.limitsSetBy ? { limitsSetBy: e.limitsSetBy } : {}), ...(e.limitsSetAt ? { limitsSetAt: e.limitsSetAt } : {}), ...(outside ? { outside } : {}) };
        p.status = 'done';
        b.recordVersion++;
        if (e.alone) {
          const list = st.alone.get(p.duty) ?? [];
          list.push({ at, moneyInr: e.moneyInr });
          st.alone.set(p.duty, list);
        }
        break;
      }
      case 'AGENT_COMPARED':
        for (const x of e.items ?? []) {
          const p = b.proposals.get(x.proposalId);
          if (p?.shadow && !p.compared) (p.compared = { agreed: x.agreed, did: x.did, at }), b.recordVersion++;
        }
        break;
      case 'AGENT_CHECKED':
        for (const x of e.items ?? []) {
          const p = b.proposals.get(x.proposalId);
          if (!p || p.status !== 'waiting' || !Array.isArray(x.faults)) continue;
          const was = p.checked ?? { at, rules: [], ai: [] };
          p.checked = e.by === 'ai' ? { ...was, at, looked: at, ai: [...was.ai, ...x.faults] } : { ...was, at, rules: x.faults };
        }
        if (e.ai?.calls && isDuty(e.duty)) b.ai.push({ at, duty: e.duty, calls: e.ai.calls, chars: e.ai.chars });
        break;
      case 'AGENT_OUTCOME':
        for (const x of e.items ?? []) {
          const p = b.proposals.get(x.proposalId);
          if (p?.done && !p.outcome) (p.outcome = { good: x.good, why: x.why, at }), b.recordVersion++;
        }
        break;
      case 'AGENT_MODE_SET':
        if (!person || !isDuty(e.duty) || !AGENT_MODES.includes(e.mode)) break;
        b.changes.push({ at, by: e.actor, what: 'mode', duty: e.duty, from: modeOf(b, e.duty), to: e.mode });
        b.modes[e.duty] = e.mode;
        break;
      case 'AGENT_LIMITS_SET':
        if (!person || !isDuty(e.duty) || !validAgentLimits(e.limits)) break;
        b.changes.push({ at, by: e.actor, what: 'limits', duty: e.duty, from: bareLimits(limitsOf(b, e.duty)), to: bareLimits(e.limits) });
        b.limits[e.duty] = { ...bareLimits(e.limits), by: e.actor, at };
        break;
      case 'AGENT_STOPPED':
        if (!isScope(e.scope)) break;
        b.changes.push({ at, by: e.actor, what: 'stopped', scope: e.scope, ...(e.reason ? { reason: e.reason } : {}) });
        b.stops.set(e.scope, { at, by: e.actor, ...(e.reason ? { reason: e.reason } : {}) });
        break;
      case 'AGENT_RESUMED':
        if (!person || !isScope(e.scope)) break;
        b.changes.push({ at, by: e.actor, what: 'resumed', scope: e.scope });
        if (e.scope === 'all') b.stops.clear();
        else b.stops.delete(e.scope);
        break;
    }
  }
  return b;
}

export function projectAgents(events: Iterable<KernelEvent>): AgentBook {
  const b = newBook();
  const st: FoldState = { latest: new Map(), alone: new Map() };
  foldStates.set(b, st);
  return foldAgents(b, st, events);
}

// ---------- folding forward (#1543) ----------
// The record is folded from the last result when only new events were added,
// instead of re-running over the whole log after every write. A cache is used
// only when the log still begins with the very events it folded, checked by a
// fingerprint of the event objects themselves: two logs can carry the same
// ids (ids are made from the facts) and differ in what an event says, so an
// id check alone reads one log's record for another. Anything else (a
// shorter log, a different log, a replaced prefix) rebuilds from scratch.
// The same events give the same record, event by event: the fold is the one
// above, run over the new events only. The returned book is the cache's own
// and is folded forward in place, so a caller must not keep it as a snapshot
// of an earlier log.
const serials = new WeakMap<object, number>();
let nextSerial = 1;
/** A number naming one object, for cache keys: the same object, the same number. */
export const identityOf = (x: object | undefined | null): number => {
  if (!x) return 0;
  let n = serials.get(x);
  if (!n) serials.set(x, (n = nextSerial++));
  return n;
};
// Fingerprints of a log's prefixes, kept per log array: a log that only grows
// (the practice year's) extends its fingerprint over the new events alone,
// and a fresh array over the same events is fingerprinted once and then read
// from the memo. Two hashes, so a collision does not pass one log for another.
const fingerprints = new WeakMap<readonly KernelEvent[], Map<number, string>>();
export function logFingerprint(events: readonly KernelEvent[], upto = events.length): string {
  let memo = fingerprints.get(events);
  if (!memo) fingerprints.set(events, (memo = new Map([[0, '0:0']])));
  const held = memo.get(upto);
  if (held) return held;
  let from = 0;
  for (const n of memo.keys()) if (n < upto && n > from) from = n;
  let [a, b] = memo.get(from)!.split(':').map(Number);
  for (let i = from; i < upto; i++) {
    const n = identityOf(events[i]);
    a = (Math.imul(a ^ n, 2654435761) >>> 0);
    b = (Math.imul(b + n, 1597334677) ^ (b >>> 13)) >>> 0;
  }
  const out = `${a}:${b}`;
  memo.set(upto, out);
  return out;
}
interface FoldCache {
  book: AgentBook;
  state: FoldState;
  count: number;
  print: string;
}
const foldCaches = new Map<string, FoldCache>();
const MAX_CACHES = 8;

function cacheFor<T extends { count: number; print: string }>(
  caches: Map<string, T>, events: readonly KernelEvent[], workspace: string, make: () => T,
): T {
  const key = `${workspace}|${events[0]?.id ?? ''}`;
  let c = caches.get(key);
  if (!c || c.count > events.length || logFingerprint(events, c.count) !== c.print) {
    c = make();
    caches.delete(key);
    caches.set(key, c);
    while (caches.size > MAX_CACHES) caches.delete(caches.keys().next().value!);
  }
  return c;
}
const advanced = (c: { count: number; print: string }, events: readonly KernelEvent[]) => {
  if (c.count < events.length) {
    c.count = events.length;
    c.print = logFingerprint(events);
  }
};

export function projectAgentsFolded(events: readonly KernelEvent[], workspace = ''): AgentBook {
  const c = cacheFor(foldCaches, events, workspace, () => {
    const book = newBook();
    const state: FoldState = { latest: new Map(), alone: new Map() };
    foldStates.set(book, state);
    return { book, state, count: 0, print: '0:0' };
  });
  if (c.count < events.length) foldAgents(c.book, c.state, events.slice(c.count));
  advanced(c, events);
  return c.book;
}

/** Events by shipment, folded forward the same way, so outcome and compare
 *  look at one shipment's events instead of filtering the whole log. */
interface ShipmentCache {
  byShipment: Map<string, KernelEvent[]>;
  count: number;
  print: string;
}
const shipmentCaches = new Map<string, ShipmentCache>();
export function shipmentEvents(events: readonly KernelEvent[], shipmentId: string | undefined, workspace = ''): KernelEvent[] {
  if (!shipmentId) return [];
  const c = cacheFor(shipmentCaches, events, workspace, () => ({ byShipment: new Map(), count: 0, print: '0:0' }));
  for (let i = c.count; i < events.length; i++) {
    const e = events[i];
    const list = c.byShipment.get(e.shipmentId) ?? [];
    list.push(e);
    c.byShipment.set(e.shipmentId, list);
  }
  advanced(c, events);
  return c.byShipment.get(shipmentId) ?? [];
}

/** A projection over only the event types it reads, reworked only when one
 *  of those arrives: the relevant events are kept folded forward, so a duty
 *  proposing at every step does not re-read the whole log for a context that
 *  has not changed (#1543). Same fingerprint check as the book. */
interface ProjectionCache {
  relevant: KernelEvent[];
  value: unknown;
  count: number;
  print: string;
}
const projectionCaches = new Map<string, ProjectionCache>();
export function foldedProjection<T>(
  events: readonly KernelEvent[], workspace: string, key: string, types: readonly string[],
  project: (relevant: KernelEvent[]) => T,
): T {
  const c = cacheFor(projectionCaches, events, `${workspace}|${key}`, () => ({ relevant: [], value: undefined, count: 0, print: '0:0' }));
  let changed = c.count === 0;
  for (let i = c.count; i < events.length; i++) {
    if (types.includes(events[i].type)) {
      c.relevant.push(events[i]);
      changed = true;
    }
  }
  advanced(c, events);
  if (changed) c.value = project(c.relevant);
  return c.value as T;
}

/** What waits for a person. Shadow proposals are never in it: a person must not see the agent's answer before deciding. */
export const waitingFor = (b: AgentBook, duty?: DutyId) => [...b.proposals.values()].filter((p) => p.status === 'waiting' && (!duty || p.duty === duty));
/** The queues the waiting-for-a-person list filters by (#2060), on the same money and contacts facts each card states. */
export type WaitingProposalQueue = 'attention' | 'spends' | 'contacts' | 'quiet' | 'all';
export interface WaitingProposalRow {
  moneyInr: number | null;
  contacts: string;
}
export function filterWaitingProposals<T extends WaitingProposalRow>(rows: readonly T[], queue: WaitingProposalQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((p) => {
    const spends = (p.moneyInr ?? 0) > 0;
    const contacts = p.contacts !== 'none';
    const quiet = p.moneyInr === 0 && !contacts;
    return queue === 'spends' ? spends : queue === 'contacts' ? contacts : queue === 'quiet' ? quiet : !quiet;
  });
}
/** The queues the taught-routines-in-use list filters by (#2114), on the same stopped and mode facts each badge states:
 * a stopped routine reads Stopped whatever its mode, so the mode queues hold only routines that are not stopped, and
 * stopped / acts alone / proposes / shadow-or-off partition the list. Needs attention is stopped or set to act alone. */
export type TaughtRoutineQueue = 'attention' | 'stopped' | 'alone' | 'propose' | 'shadow' | 'all';
export interface TaughtRoutineRow {
  stopped: boolean;
  mode: AgentMode;
}
export function filterTaughtRoutines<T extends TaughtRoutineRow>(rows: readonly T[], queue: TaughtRoutineQueue): T[] {
  if (queue === 'all') return [...rows];
  return rows.filter((r) => {
    if (queue === 'attention') return r.stopped || r.mode === 'alone';
    if (queue === 'stopped') return r.stopped;
    if (r.stopped) return false;
    return queue === 'alone' ? r.mode === 'alone' : queue === 'propose' ? r.mode === 'propose' : r.mode === 'shadow' || r.mode === 'off';
  });
}
/** Shadow proposals a person has since decided without seeing: the only ones a screen may show. */
export const comparedCases = (b: AgentBook, duty?: DutyId) => [...b.proposals.values()].filter((p) => p.shadow && p.compared && (!duty || p.duty === duty));

// ---------- what has been earned ----------
/** What people made of a duty's choices, per action: approved unchanged where it proposed, agreed with where it was in shadow. */
export function agentAcceptance(b: AgentBook, duty: DutyId): Acceptance<string>[] {
  const out = [];
  for (const p of b.proposals.values()) {
    if (p.duty !== duty) continue;
    const d = p.decided;
    if (d) out.push({ planId: p.id, moveId: p.id, kind: p.action, approved: d.decision === 'approved', at: d.at, by: d.by, reason: d.reason });
    else if (p.compared) out.push({ planId: p.id, moveId: p.id, kind: p.action, approved: p.compared.agreed, at: p.compared.at, by: '' });
  }
  return acceptance(out.sort((x, y) => x.at - y.at));
}
export interface ActionStanding {
  action: string;
  people: Acceptance<string> | null;
  outcomes: { n: number; ok: number; lo: number; lastBad: boolean } | null;
  earned: boolean;
  why: string;
}
export function agentStandings(b: AgentBook, duty: DutyId, bars: Bars): ActionStanding[] {
  const acc = agentAcceptance(b, duty);
  return Object.keys(DUTIES[duty].actions).map((action) => {
    const people = acc.find((a) => a.kind === action) ?? null;
    const outs = [...b.proposals.values()].filter((p) => p.duty === duty && p.action === action && p.outcome).sort((x, y) => x.outcome!.at - y.outcome!.at);
    const ok = outs.filter((p) => p.outcome!.good).length;
    const outcomes = outs.length ? { n: outs.length, ok, lo: wilson(ok, outs.length)[0], lastBad: !outs[outs.length - 1].outcome!.good } : null;
    return { action, people, outcomes, ...judge(people && { n: people.n, ok: people.approved, lo: people.lo }, outcomes, bars, { good: 'Turned out well', bad: 'its latest checked choice turned out badly. A later one that turns out well earns it back' }) };
  });
}
const earnedCache = new WeakMap<AgentBook, Map<string, Set<string>>>();
export function earnedActions(b: AgentBook, duty: DutyId, events: KernelEvent[], workspace = ''): Set<string> {
  // standings move only when a decision, comparison or outcome is folded in,
  // and the bars only when they are set: keyed on both, not on the whole log,
  // so checking one proposal does not re-read every proposal (#1543)
  const bars = foldedProjection(events, workspace, 'autonomy-bars', ['AUTONOMY_BARS_SET'], (rel) => projectBars(rel));
  const key = `${duty}|${b.recordVersion}|${bars.approve}|${bars.outcome}`;
  let byKey = earnedCache.get(b);
  if (!byKey) earnedCache.set(b, (byKey = new Map()));
  let held = byKey.get(key);
  if (!held) {
    if (byKey.size > 64) byKey.clear();
    held = new Set(agentStandings(b, duty, bars).filter((s) => s.earned).map((s) => s.action));
    byKey.set(key, held);
  }
  return held;
}
export const agentName = (id: AgentId) => AGENT[id].name;
