// Learning from experienced users (#547): how cases were handled, read from the event log, and playbook drafts
// a person reviews before anything is published.
//
// A case is an exception that someone resolved, an invoice dispute or a claim against a carrier. For each case the
// log gives the actions in order (who acknowledged, ticked a playbook step, wrote a note, handed it on, escalated,
// ordered a recovery move, told the client, resolved), the time from opening to resolution and the outcome:
// resolved, reopened (resolved again after the first resolution), escalated, and the cost of recovery moves where
// one was ordered. A good outcome is a case resolved and not reopened (a claim or dispute: something recovered).
//
// Experienced colleagues are those with at least EXPERT_MIN_RESOLVED resolved cases whose share of good outcomes
// has a 95% range starting at EXPERT_MIN_GOOD_LO or higher. For each kind of case the steps their good cases share
// most often become a draft playbook, worded by rules (Claude may reword it through kernel/ai.ts; the rule text
// stays the fallback). A draft is only ever a suggestion: nothing is published until a reviewer writes
// PLAYBOOK_DRAFT_PUBLISHED. Anyone may opt out of being used as an example (KNOWHOW_OPT_OUT); their cases are then
// left out of drafts and comparisons.
//
// Pure: reads events, writes nothing. In the sandbox the simulator's steps are credited to practice names
// (kernel/workload.ts), and `practiceHandling` adds varied handling to practice history, so the evidence there is
// simulated and says so.
import type { ExceptionState, KernelEvent, ResolutionCode } from './types';
import { ruleName } from './rules';
import { playbookFor } from './playbooks';
import { LEVER, type LeverKind } from './mitigate';
import { medianRange, wilson } from './stats';
import { creditTo, isPractice, practiceName, PRACTICE_TEAM } from './workload';
import { evtId, hash } from './ids';
import { REASON_LABEL } from './precedent';
import type { FamilyId } from './eventfamily';

const H = 36e5;

// ---------- events ----------
export interface PublishedCredit {
  /** named: the experienced colleagues are shown by name; anonymous: "experienced colleagues" */
  mode: 'named' | 'anonymous';
  /** the people whose cases the draft rests on (user ids or practice names) */
  people: string[];
}
export interface DraftEvidence {
  cases: number;
  good: number;
  experts: number;
  medianH: number | null;
  rangeH: [number, number] | null;
  simulated: boolean;
}
export type KnowHowEvent =
  /** a reviewer published a draft (possibly edited) to the team's playbook for its kind of case, and as a lesson */
  | {
      type: 'PLAYBOOK_DRAFT_PUBLISHED';
      draftId: string;
      kind: CaseKind;
      topic: string;
      title: string;
      steps: string[];
      credit: PublishedCredit;
      reviewer: string;
      /** how the published wording came about */
      wording: 'rules' | 'claude' | 'edited';
      evidence: DraftEvidence;
      /** published as a lesson too (#542 picks these up through `knowHowLessons`) */
      asLesson: boolean;
      /** 'team' only until the data-sharing agreement (#545) allows lessons and playbooks to go further */
      scope: 'team';
    }
  /** a reviewer decided a draft is not worth publishing */
  | { type: 'PLAYBOOK_DRAFT_SET_ASIDE'; draftId: string; topic: string; note?: string }
  /** a published playbook taken back; the built-in steps stand alone again */
  | { type: 'PLAYBOOK_WITHDRAWN'; draftId: string; topic: string }
  /** the writer's own choice: true leaves their cases out of drafts and comparisons */
  | { type: 'KNOWHOW_OPT_OUT'; optOut: boolean }
  /** the writer's own setting for one kind of decision (#1413, habits.ts): a pattern switched off or back on, or the answer to
   *  "offer it first?" (`first` with the choice, or `no`). It moves a choice up or down a list and nothing else */
  | { type: 'HABIT_SET'; key: string; state: 'off' | 'on' | 'first' | 'no'; choice?: string };

/** Security-pack family of each KnowHowEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const KNOW_HOW_EVENT_FAMILY: Record<KnowHowEvent['type'], FamilyId> = {
  PLAYBOOK_DRAFT_PUBLISHED: 'workspace',
  PLAYBOOK_DRAFT_SET_ASIDE: 'workspace',
  PLAYBOOK_WITHDRAWN: 'workspace',
  KNOWHOW_OPT_OUT: 'workspace',
  HABIT_SET: 'workspace',
};

export const MAX_STEPS = 10;
export const MAX_STEP_CHARS = 200;

// ---------- thresholds ----------
/** Resolved cases a person needs before they can count as experienced. */
export const EXPERT_MIN_RESOLVED = 10;
/** The lower end of the 95% range of their share of good outcomes must reach this. */
export const EXPERT_MIN_GOOD_LO = 0.7;
/** Good cases from experienced colleagues that must share the same steps before a draft is offered. */
export const DRAFT_MIN_CASES = 5;
/** Fewer cases than this in a group, and a comparison says there are too few. */
export const MIN_COMPARE = 5;

// ---------- cases ----------
export type CaseKind = 'exception' | 'dispute' | 'claim';
export interface CaseAction {
  token: string;
  by: string;
  at: number;
  /** after the first resolution (counts towards reopening, never towards the steps) */
  after: boolean;
}
export interface HandledCase {
  id: string;
  kind: CaseKind;
  /** the exception rule, or INVOICE_DISPUTE, or CLAIM */
  topic: string;
  shipmentId?: string;
  openedAt: number;
  resolvedAt: number | null;
  hours: number | null;
  /** who resolved it (the first resolution) */
  handler: string;
  actions: CaseAction[];
  resolved: boolean;
  reopened: boolean;
  escalated: boolean;
  /** recovery moves ordered on the shipment while it was open, in INR (0 when none) */
  costInr: number | null;
  /** a claim's or dispute's amount recovered, in the document's own currency */
  recovered?: number;
  reason?: string;
  withinDeadline: boolean | null;
  good: boolean;
  /** the handling came from the simulator or the practice generator */
  practice: boolean;
  /** the steps before the first resolution, as a key: tokens in first-seen order, joined by '>' */
  key: string;
}

type Ev = { id: string; type: string; actor: string; recordedAt: number; shipmentId: string; source?: string } & Record<string, unknown>;
const SKIP_IN_KEY = new Set(['ack', 'take']);

export function topicLabel(topic: string): string {
  if (topic === 'INVOICE_DISPUTE') return 'Invoice disputes';
  if (topic === 'CLAIM') return 'Claims against carriers';
  return ruleName(topic);
}
export const isPerson = (id: string) => !!id && id !== 'sim' && id !== 'system';
export function personName(id: string, nameOf?: (id: string) => string): string {
  if (isPractice(id)) return practiceName(id) ?? 'Practice colleague';
  return nameOf ? nameOf(id) : id;
}

/** Who has opted out: the latest KNOWHOW_OPT_OUT a person wrote for themselves wins. */
export function optedOut(events: readonly { type: string; actor: string; recordedAt: number }[]): Set<string> {
  const last = new Map<string, { at: number; v: boolean }>();
  for (const e0 of events) {
    if (e0.type !== 'KNOWHOW_OPT_OUT') continue;
    const e = e0 as unknown as Ev;
    const p = last.get(e.actor);
    if (!p || e.recordedAt >= p.at) last.set(e.actor, { at: e.recordedAt, v: e.optOut === true });
  }
  return new Set([...last].filter(([, v]) => v.v).map(([k]) => k));
}

function keyOf(actions: CaseAction[]): string {
  const seen: string[] = [];
  for (const a of actions) {
    if (a.after || SKIP_IN_KEY.has(a.token) || a.token.startsWith('resolve:') || a.token === 'settle' || a.token.startsWith('close:')) continue;
    if (!seen.includes(a.token)) seen.push(a.token);
  }
  return seen.join('>');
}

export interface MineInput {
  events: readonly KernelEvent[] | readonly Ev[];
  /** exceptions as projected (for the opening time and the time allowed); a case without one opens at its first action */
  exceptions?: readonly ExceptionState[];
  /** in the sandbox: credit the simulator's steps to practice names */
  practice: boolean;
}

/** Every handled case in the log, oldest first. */
export function mineCases({ events, exceptions = [], practice }: MineInput): HandledCase[] {
  const evs = [...(events as readonly Ev[])].sort((a, b) => a.recordedAt - b.recordedAt);
  const excById = new Map(exceptions.map((x) => [x.id, x]));
  const flow = new Map<string, Ev[]>();
  const shipMoves = new Map<string, Ev[]>();
  const disputes = new Map<string, Ev[]>();
  const claims = new Map<string, Ev[]>();
  const push = (m: Map<string, Ev[]>, k: string, e: Ev) => (m.get(k) ?? m.set(k, []).get(k)!).push(e);
  for (const e of evs) {
    switch (e.type) {
      case 'EXC_ACK':
      case 'EXC_ASSIGN':
      case 'EXC_COMMENT':
      case 'EXC_RESOLVE':
      case 'AI_DRAFT':
      case 'PLAYBOOK_STEP':
        if (typeof e.exceptionId === 'string') push(flow, e.exceptionId, e);
        break;
      case 'NOTE_ADDED': {
        const t = e.target as { kind?: string; id?: string } | undefined;
        if (t?.kind === 'exception' && t.id) push(flow, t.id, e);
        break;
      }
      case 'MITIGATION':
      case 'CLIENT_NOTICE_APPROVED':
        push(shipMoves, e.shipmentId, e);
        break;
      case 'INVOICE_LINE_OVERRIDE':
      case 'INVOICE_DISPUTED':
      case 'DISPUTE_SETTLED':
        if (typeof e.invoiceId === 'string') push(disputes, e.invoiceId, e);
        break;
      case 'CLAIM_OPENED': {
        const c = e.claim as { id?: string } | undefined;
        if (c?.id) push(claims, c.id, e);
        break;
      }
      case 'CLAIM_NOTICE_SENT':
      case 'CLAIM_FILED':
      case 'CLAIM_SETTLED':
      case 'CLAIM_CLOSED':
        if (typeof e.claimId === 'string') push(claims, e.claimId, e);
        break;
    }
  }
  const out: HandledCase[] = [];
  const credit = (actor: string, at: number, id: string) => (actor === 'sim' ? (practice ? creditTo(id, 'sim', at, true) ?? 'sim' : 'sim') : actor);

  // exceptions
  for (const [id, list] of flow) {
    const resolves = list.filter((e) => e.type === 'EXC_RESOLVE');
    if (!resolves.length) continue;
    const x = excById.get(id);
    const parts = id.split(':');
    const topic = x?.rule ?? parts[parts.length - 2];
    const first = resolves[0];
    const last = resolves[resolves.length - 1];
    const openedAt = Math.min(x?.openedAt ?? Infinity, list[0].recordedAt);
    const handler = credit(first.actor, first.recordedAt, id);
    const actions: CaseAction[] = [];
    let escalated = false;
    for (const e of list) {
      const by = credit(e.actor, e.recordedAt, id);
      const after = e.recordedAt > first.recordedAt || (e !== first && e.type === 'EXC_RESOLVE' && e.recordedAt >= first.recordedAt);
      let token: string | null = null;
      if (e.type === 'EXC_ACK') token = 'ack';
      else if (e.type === 'EXC_ASSIGN') {
        token = e.assignee !== by ? 'handoff' : 'take';
        if (token === 'handoff') escalated = true;
      } else if (e.type === 'EXC_COMMENT' || e.type === 'NOTE_ADDED') token = 'note';
      else if (e.type === 'AI_DRAFT') (token = 'escalate'), (escalated = true);
      else if (e.type === 'PLAYBOOK_STEP') token = e.done ? `step:${Number(e.step)}` : null;
      else if (e.type === 'EXC_RESOLVE') token = `resolve:${String(e.reason)}`;
      if (token) actions.push({ token, by, at: e.recordedAt, after: e === first ? false : after });
    }
    // recovery moves and client notices on the shipment while it was open
    const sid = list[0].shipmentId;
    let cost = 0;
    for (const m of shipMoves.get(sid) ?? []) {
      if (m.recordedAt < openedAt - H || m.recordedAt > first.recordedAt + H) continue;
      if (m.type === 'MITIGATION') {
        cost += Number(m.costInr) || 0;
        actions.push({ token: `lever:${String(m.kind)}`, by: credit(m.actor, m.recordedAt, id), at: m.recordedAt, after: m.recordedAt > first.recordedAt });
      } else if (m.kind === 'delay') actions.push({ token: 'notice', by: credit(m.actor, m.recordedAt, id), at: m.recordedAt, after: m.recordedAt > first.recordedAt });
    }
    actions.sort((a, b) => a.at - b.at);
    const reopened = resolves.length > 1 || actions.some((a) => a.after && (a.token === 'ack' || a.token === 'take' || a.token === 'handoff' || a.token.startsWith('step:')));
    const resolvedAt = last.recordedAt;
    out.push({
      id,
      kind: 'exception',
      topic,
      shipmentId: sid,
      openedAt,
      resolvedAt,
      hours: Math.max(0, (resolvedAt - openedAt) / H),
      handler,
      actions,
      resolved: true,
      reopened,
      escalated,
      costInr: cost,
      reason: String(first.reason),
      withinDeadline: x && x.resolveDueAt > x.openedAt ? resolvedAt <= x.resolveDueAt : null,
      good: !reopened,
      practice: list.some((e) => e.actor === 'sim' || e.source === 'sim'),
      key: keyOf(actions),
    });
  }

  // invoice disputes
  for (const [invoiceId, list] of disputes) {
    const disputed = list.filter((e) => e.type === 'INVOICE_DISPUTED');
    const settled = list.find((e) => e.type === 'DISPUTE_SETTLED');
    if (!disputed.length || !settled) continue;
    const id = `dispute:${invoiceId}`;
    const openedAt = list[0].recordedAt;
    const actions: CaseAction[] = list.map((e) => ({
      token: e.type === 'INVOICE_LINE_OVERRIDE' ? 'override' : e.type === 'INVOICE_DISPUTED' ? (e.letter ? 'dispute_pack' : 'dispute') : 'settle',
      by: credit(e.actor, e.recordedAt, id),
      at: e.recordedAt,
      after: e.recordedAt > settled.recordedAt,
    }));
    const recovered = Number(settled.credit) || 0;
    out.push({
      id,
      kind: 'dispute',
      topic: 'INVOICE_DISPUTE',
      openedAt,
      resolvedAt: settled.recordedAt,
      hours: Math.max(0, (settled.recordedAt - openedAt) / H),
      handler: credit(settled.actor, settled.recordedAt, id),
      actions,
      resolved: true,
      reopened: disputed.length > 1,
      escalated: false,
      costInr: null,
      recovered,
      withinDeadline: null,
      good: recovered > 0 && disputed.length <= 1,
      practice: list.some((e) => e.actor === 'sim' || e.source === 'sim'),
      key: keyOf(actions),
    });
  }

  // claims
  for (const [claimId, list] of claims) {
    const end = list.find((e) => e.type === 'CLAIM_SETTLED' || e.type === 'CLAIM_CLOSED');
    if (!end || list[0].type !== 'CLAIM_OPENED') continue;
    const id = `claim:${claimId}`;
    const openedAt = list[0].recordedAt;
    const tok = (e: Ev) => (e.type === 'CLAIM_OPENED' ? 'claim_open' : e.type === 'CLAIM_NOTICE_SENT' ? 'notice_carrier' : e.type === 'CLAIM_FILED' ? 'file' : e.type === 'CLAIM_SETTLED' ? 'settle' : `close:${String(e.outcome)}`);
    const actions: CaseAction[] = list.map((e) => ({ token: tok(e), by: credit(e.actor, e.recordedAt, id), at: e.recordedAt, after: e.recordedAt > end.recordedAt }));
    const recovered = end.type === 'CLAIM_SETTLED' ? Number(end.recovered) || 0 : 0;
    out.push({
      id,
      kind: 'claim',
      topic: 'CLAIM',
      shipmentId: list[0].shipmentId,
      openedAt,
      resolvedAt: end.recordedAt,
      hours: Math.max(0, (end.recordedAt - openedAt) / H),
      handler: credit(end.actor, end.recordedAt, id),
      actions,
      resolved: true,
      reopened: false,
      escalated: false,
      costInr: null,
      recovered,
      reason: end.type === 'CLAIM_CLOSED' ? String(end.outcome) : 'settled',
      withinDeadline: null,
      good: recovered > 0,
      practice: list.some((e) => e.actor === 'sim' || e.source === 'sim'),
      key: keyOf(actions.filter((a) => a.token !== 'claim_open')),
    });
  }
  return out.sort((a, b) => a.openedAt - b.openedAt);
}

// ---------- people ----------
export interface Share {
  k: number;
  n: number;
  rate: number | null;
  lo: number;
  hi: number;
}
export const share = (k: number, n: number): Share => {
  const [lo, hi] = wilson(k, n);
  return { k, n, rate: n ? k / n : null, lo, hi };
};
export interface Hours {
  n: number;
  median: number | null;
  range: [number, number] | null;
}
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};
export function hoursOf(cases: readonly HandledCase[]): Hours {
  const h = cases.map((c) => c.hours).filter((v): v is number => v != null).sort((a, b) => a - b);
  return { n: h.length, median: median(h), range: medianRange(h) };
}
export interface PersonStats {
  id: string;
  resolved: number;
  good: Share;
  reopened: number;
  escalated: number;
  hours: Hours;
  byTopic: Record<string, number>;
  experienced: boolean;
  /** why they do or do not count as experienced, in words */
  why: string;
  optedOut: boolean;
}
export function personStats(id: string, cases: readonly HandledCase[], out: Set<string>): PersonStats {
  const mine = cases.filter((c) => c.handler === id && c.resolved);
  const g = share(mine.filter((c) => c.good).length, mine.length);
  const byTopic: Record<string, number> = {};
  for (const c of mine) byTopic[c.topic] = (byTopic[c.topic] ?? 0) + 1;
  const enough = mine.length >= EXPERT_MIN_RESOLVED;
  const strong = enough && g.lo >= EXPERT_MIN_GOOD_LO;
  const why = !enough
    ? `${mine.length} resolved case${mine.length === 1 ? '' : 's'}; ${EXPERT_MIN_RESOLVED} are needed before anyone counts as experienced.`
    : strong
      ? `${mine.length} resolved cases, and the likely range of good outcomes starts at ${Math.round(g.lo * 100)}%.`
      : `${mine.length} resolved cases, but the likely range of good outcomes starts at ${Math.round(g.lo * 100)}%, below ${Math.round(EXPERT_MIN_GOOD_LO * 100)}%.`;
  return {
    id,
    resolved: mine.length,
    good: g,
    reopened: mine.filter((c) => c.reopened).length,
    escalated: mine.filter((c) => c.escalated).length,
    hours: hoursOf(mine),
    byTopic,
    experienced: strong && !out.has(id),
    why: out.has(id) ? 'Opted out of being used as an example.' : why,
    optedOut: out.has(id),
  };
}
export function people(cases: readonly HandledCase[], out: Set<string>): PersonStats[] {
  const ids = [...new Set(cases.map((c) => c.handler))].filter(isPerson);
  return ids.map((id) => personStats(id, cases, out)).sort((a, b) => Number(b.experienced) - Number(a.experienced) || b.resolved - a.resolved);
}

// ---------- drafts ----------
export interface DraftStep {
  token: string;
  text: string;
  /** median hours from opening at which experienced colleagues took this step */
  medianH: number | null;
}
export interface SequenceStat {
  key: string;
  /** good cases by experienced colleagues with exactly these steps */
  expertGood: number;
  /** every case (anyone's) with these steps, and how many were good */
  all: Share;
}
export interface Group {
  n: number;
  good: Share;
  hours: Hours;
  reopened: number;
  escalated: number;
  costInr: number;
}
export interface Draft {
  id: string;
  kind: CaseKind;
  topic: string;
  title: string;
  steps: DraftStep[];
  key: string;
  /** the good cases by experienced colleagues the draft rests on */
  cases: HandledCase[];
  people: string[];
  sequence: SequenceStat;
  simulated: boolean;
}
export interface TopicStats {
  topic: string;
  kind: CaseKind;
  label: string;
  n: number;
  experts: Group;
  rest: Group;
  /** the commonest step sequences among experienced colleagues' good cases */
  sequences: SequenceStat[];
  draft: Draft | null;
  /** why there is no draft, when there is none */
  none?: string;
  simulated: boolean;
}

/** Which waiting drafts the review list shows: new kinds of case, changed since published, or all waiting. */
export type WaitingDraftQueue = 'new' | 'changed' | 'all';
/**
 * The waiting drafts in one queue. A topic with nothing published yet is new; a topic whose published
 * version the waiting draft would replace is changed, the same meaning the draft card states. New and
 * changed partition the waiting list.
 */
export function filterWaitingDrafts<T extends Pick<TopicStats, 'topic'>>(waiting: readonly T[], queue: WaitingDraftQueue, publishedTopics: ReadonlySet<string>): T[] {
  switch (queue) {
    case 'new':
      return waiting.filter((t) => !publishedTopics.has(t.topic));
    case 'changed':
      return waiting.filter((t) => publishedTopics.has(t.topic));
    case 'all':
      return waiting.filter(() => true);
  }
}

function group(cases: readonly HandledCase[]): Group {
  return {
    n: cases.length,
    good: share(cases.filter((c) => c.good).length, cases.length),
    hours: hoursOf(cases),
    reopened: cases.filter((c) => c.reopened).length,
    escalated: cases.filter((c) => c.escalated).length,
    costInr: cases.reduce((a, c) => a + (c.costInr ?? 0), 0),
  };
}

/** The words for one step, by rule. */
export function stepText(topic: string, token: string): string {
  if (token.startsWith('step:')) {
    const n = Number(token.slice(5));
    return playbookFor(topic)[n] ?? `Built-in step ${n + 1}`;
  }
  if (token.startsWith('lever:')) {
    const l = LEVER[token.slice(6) as LeverKind];
    return `Order ${l ? l.label.toLowerCase() : 'a recovery move'} when the time saved is worth its cost`;
  }
  switch (token) {
    case 'note':
      return 'Write down on the exception what you found and what was agreed';
    case 'handoff':
      return 'Hand it to the colleague who owns the carrier or the client, and say so on the exception';
    case 'escalate':
      return 'Escalate in writing to the carrier’s manager';
    case 'notice':
      return 'Tell the client with a delay notice a person approves (Client updates)';
    case 'override':
      return 'Check each line against the rate card and accept the lines that are right, with a reason';
    case 'dispute':
      return 'Dispute the remaining lines with the carrier, saying what the contract allows';
    case 'dispute_pack':
      return 'Dispute the remaining lines with the evidence pack: the rate card passage and proof of delivery';
    case 'notice_carrier':
      return 'Give the carrier notice of the claim within the notice period';
    case 'file':
      return 'File the claim with the amount and the evidence from the event log';
    default:
      return token;
  }
}
function closingText(topic: string, reason?: string): string {
  if (topic === 'INVOICE_DISPUTE') return 'Record the credit agreed when the carrier settles';
  if (topic === 'CLAIM') return 'Record what was recovered when the claim settles';
  const label = reason && REASON_LABEL[reason as ResolutionCode];
  return label ? `Close it as “${label}” and record the cause` : 'Close it and record the cause';
}
const kindOf = (topic: string): CaseKind => (topic === 'INVOICE_DISPUTE' ? 'dispute' : topic === 'CLAIM' ? 'claim' : 'exception');
const fmtH = (h: number) => (h >= 48 ? `${(h / 24).toFixed(1)} days` : h >= 10 ? `${Math.round(h)} h` : `${h.toFixed(1)} h`);
/** A step with its usual timing, as the rule-based draft words it. */
export const stepLine = (s: DraftStep) => (s.medianH != null ? `${s.text} (usually by ${fmtH(s.medianH)} after it opened)` : s.text);

export interface KnowHow {
  cases: HandledCase[];
  people: PersonStats[];
  topics: TopicStats[];
  drafts: Draft[];
  optedOut: Set<string>;
}

/** The whole picture: cases, people, per-topic comparisons, sequences and drafts. Opted-out people's cases are left out of everything but their own view. */
export function knowHow(input: MineInput): KnowHow {
  const out = optedOut(input.events as readonly Ev[]);
  const cases = mineCases(input);
  const used = cases.filter((c) => !out.has(c.handler));
  const ppl = people(cases, out);
  const experts = new Set(ppl.filter((p) => p.experienced).map((p) => p.id));
  const topics: TopicStats[] = [];
  for (const topic of [...new Set(used.map((c) => c.topic))]) {
    const all = used.filter((c) => c.topic === topic);
    const ex = all.filter((c) => experts.has(c.handler));
    const rest = all.filter((c) => !experts.has(c.handler));
    const good = ex.filter((c) => c.good);
    const counts = new Map<string, number>();
    for (const c of good) counts.set(c.key, (counts.get(c.key) ?? 0) + 1);
    const sequences: SequenceStat[] = [...counts]
      .map(([key, n]) => {
        const same = all.filter((c) => c.key === key);
        return { key, expertGood: n, all: share(same.filter((c) => c.good).length, same.length) };
      })
      .sort((a, b) => b.expertGood - a.expertGood || (b.all.rate ?? 0) - (a.all.rate ?? 0))
      .slice(0, 5);
    const top = sequences.find((s) => s.key !== '');
    let draft: Draft | null = null;
    let none: string | undefined;
    if (!experts.size || !ex.length) none = 'No experienced colleague has handled this kind of case yet.';
    else if (!top || top.expertGood < DRAFT_MIN_CASES) none = `Fewer than ${DRAFT_MIN_CASES} good cases from experienced colleagues share the same steps.`;
    else {
      const support = good.filter((c) => c.key === top.key);
      const tokens = top.key.split('>');
      const steps: DraftStep[] = tokens.map((token) => {
        const at = support.map((c) => c.actions.find((a) => a.token === token && !a.after)).filter((a): a is CaseAction => !!a);
        const hs = support.map((c, i) => (at[i] ? (at[i].at - c.openedAt) / H : NaN)).filter((v) => Number.isFinite(v));
        return { token, text: stepText(topic, token), medianH: median(hs.map((v) => Math.max(0, v))) };
      });
      const reasons = new Map<string, number>();
      for (const c of support) if (c.reason) reasons.set(c.reason, (reasons.get(c.reason) ?? 0) + 1);
      const reason = [...reasons].sort((a, b) => b[1] - a[1])[0]?.[0];
      const close = support.map((c) => c.hours).filter((v): v is number => v != null);
      steps.push({ token: 'close', text: closingText(topic, reason), medianH: median(close) });
      const who = [...new Set(support.map((c) => c.handler))];
      draft = {
        id: `kh:${topic}:${hash(top.key)}`,
        kind: kindOf(topic),
        topic,
        title: `${topicLabel(topic)}: how experienced colleagues handle it`,
        steps,
        key: top.key,
        cases: support,
        people: who,
        sequence: top,
        simulated: support.some((c) => c.practice),
      };
    }
    topics.push({ topic, kind: kindOf(topic), label: topicLabel(topic), n: all.length, experts: group(ex), rest: group(rest), sequences, draft, none, simulated: all.some((c) => c.practice) });
  }
  topics.sort((a, b) => Number(!!b.draft) - Number(!!a.draft) || b.n - a.n);
  return { cases, people: ppl, topics, drafts: topics.map((t) => t.draft).filter((d): d is Draft => !!d), optedOut: out };
}

// ---------- reviewing and publishing ----------
export interface PublishedPlaybook {
  draftId: string;
  kind: CaseKind;
  topic: string;
  title: string;
  steps: string[];
  credit: PublishedCredit;
  reviewer: string;
  wording: 'rules' | 'claude' | 'edited';
  evidence: DraftEvidence;
  asLesson: boolean;
  scope: 'team';
  at: number;
}
export interface Reviews {
  /** the playbook in force per topic (the latest published and not withdrawn) */
  published: Map<string, PublishedPlaybook>;
  /** every publication, newest first */
  history: PublishedPlaybook[];
  /** drafts set aside, by draft id */
  setAside: Map<string, { by: string; at: number; note?: string }>;
}
/** Steps that may be published: 1 to MAX_STEPS, each plain text of 3 to MAX_STEP_CHARS characters. */
export function stepErrors(steps: readonly string[]): string[] {
  const errs: string[] = [];
  if (!steps.length) errs.push('A playbook needs at least one step.');
  if (steps.length > MAX_STEPS) errs.push(`At most ${MAX_STEPS} steps.`);
  steps.forEach((s, i) => {
    const t = s.trim();
    if (t.length < 3) errs.push(`Step ${i + 1} is empty.`);
    if (t.length > MAX_STEP_CHARS) errs.push(`Step ${i + 1} is longer than ${MAX_STEP_CHARS} characters.`);
    if (/[<>]/.test(t)) errs.push(`Step ${i + 1} contains < or >.`);
  });
  return errs;
}
export function projectReviews(events: readonly { type: string; actor: string; recordedAt: number }[]): Reviews {
  const published = new Map<string, PublishedPlaybook>();
  const history: PublishedPlaybook[] = [];
  const setAside = new Map<string, { by: string; at: number; note?: string }>();
  const evs = [...(events as readonly Ev[])].filter((e) => e.type === 'PLAYBOOK_DRAFT_PUBLISHED' || e.type === 'PLAYBOOK_WITHDRAWN' || e.type === 'PLAYBOOK_DRAFT_SET_ASIDE').sort((a, b) => a.recordedAt - b.recordedAt);
  for (const e of evs) {
    if (e.type === 'PLAYBOOK_DRAFT_PUBLISHED') {
      const steps = Array.isArray(e.steps) ? (e.steps as unknown[]).filter((s): s is string => typeof s === 'string') : [];
      if (typeof e.topic !== 'string' || typeof e.draftId !== 'string' || stepErrors(steps).length) continue; // the database lets any member write: check again
      const c = e.credit as PublishedCredit | undefined;
      const p: PublishedPlaybook = {
        draftId: e.draftId,
        kind: (e.kind as CaseKind) ?? kindOf(e.topic),
        topic: e.topic,
        title: typeof e.title === 'string' ? e.title.slice(0, 160) : topicLabel(e.topic),
        steps: steps.map((s) => s.trim()),
        credit: { mode: c?.mode === 'named' ? 'named' : 'anonymous', people: Array.isArray(c?.people) ? c!.people.filter((x) => typeof x === 'string').slice(0, 20) : [] },
        reviewer: e.actor,
        wording: e.wording === 'claude' || e.wording === 'edited' ? e.wording : 'rules',
        evidence: (e.evidence as DraftEvidence) ?? { cases: 0, good: 0, experts: 0, medianH: null, rangeH: null, simulated: false },
        asLesson: e.asLesson !== false,
        scope: 'team',
        at: e.recordedAt,
      };
      published.set(p.topic, p);
      history.unshift(p);
    } else if (e.type === 'PLAYBOOK_WITHDRAWN') {
      const p = published.get(String(e.topic));
      if (p && p.draftId === e.draftId) published.delete(p.topic);
    } else setAside.set(String(e.draftId), { by: e.actor, at: e.recordedAt, note: typeof e.note === 'string' ? e.note.slice(0, 500) : undefined });
  }
  return { published, history, setAside };
}
/** The steps published for a kind of case, if any (shown beside the built-in steps in the exception's playbook). */
export const publishedFor = (reviews: Reviews, topic: string) => reviews.published.get(topic);

/** Who the playbook credits, honouring a later opt-out: a person who opted out is never named. */
export function creditLine(p: Pick<PublishedPlaybook, 'credit'>, out: Set<string>, nameOf?: (id: string) => string): string {
  const named = p.credit.mode === 'named' ? p.credit.people.filter((id) => !out.has(id)) : [];
  if (!named.length) return 'From experienced colleagues';
  const names = named.slice(0, 4).map((id) => personName(id, nameOf));
  return `From ${names.join(', ')}${named.length > 4 ? ` and ${named.length - 4} more` : ''}`;
}

/** The event a reviewer writes. Throws when the steps are not fit to publish or the reviewer may not publish. */
export function publishEvent(
  d: Draft,
  steps: string[],
  opts: { credit: 'named' | 'anonymous'; wording: 'rules' | 'claude' | 'edited'; isAdmin: boolean; out: Set<string>; reviewer: string },
): Extract<KnowHowEvent, { type: 'PLAYBOOK_DRAFT_PUBLISHED' }> {
  if (!opts.isAdmin) throw new Error('Only an admin can publish a playbook.');
  const clean = steps.map((s) => s.trim()).filter(Boolean);
  const errs = stepErrors(clean);
  if (errs.length) throw new Error(errs.join(' '));
  const h = hoursOf(d.cases);
  return {
    type: 'PLAYBOOK_DRAFT_PUBLISHED',
    draftId: d.id,
    kind: d.kind,
    topic: d.topic,
    title: d.title,
    steps: clean,
    credit: { mode: opts.credit, people: d.people.filter((p) => !opts.out.has(p)) },
    reviewer: opts.reviewer, // the event's actor is the reviewer too; projectReviews trusts the actor
    wording: opts.wording,
    evidence: { cases: d.cases.length, good: d.cases.filter((c) => c.good).length, experts: d.people.length, medianH: h.median, rangeH: h.range, simulated: d.simulated },
    asLesson: true,
    scope: 'team',
  };
}

// ---------- the Academy (#542) and sharing (#545) ----------
export interface KnowHowLesson {
  id: string;
  title: string;
  topic: string;
  summary: string;
  steps: string[];
  credit: PublishedCredit;
  publishedAt: number;
  simulated: boolean;
}
/** Published playbooks as lessons, newest first: the contract the Academy (#542) reads. */
export function knowHowLessons(reviews: Reviews): KnowHowLesson[] {
  return [...reviews.published.values()]
    .filter((p) => p.asLesson)
    .sort((a, b) => b.at - a.at)
    .map((p) => ({
      id: `lesson:${p.draftId}`,
      title: p.title,
      topic: p.topic,
      summary: `Steps that ${p.evidence.experts} experienced colleague${p.evidence.experts === 1 ? '' : 's'} took on ${p.evidence.cases} case${p.evidence.cases === 1 ? '' : 's'} that were resolved and stayed resolved${p.evidence.simulated ? ' (simulated practice history)' : ''}.`,
      steps: p.steps,
      credit: p.credit,
      publishedAt: p.at,
      simulated: p.evidence.simulated,
    }));
}
// ---------- AI wording (with the rule wording as the fallback) ----------
/** The prompt for Claude's rewording of a draft's steps. */
export function rewordPrompt(d: Draft): string {
  return `You reword a draft checklist for a logistics operations team. Keep the same number of steps, in the same order, each one short, plain and in the imperative. Do not add steps, numbers, names, times or facts that are not in the draft. Reply as JSON: {"steps": ["..."]}.

KIND OF CASE: ${topicLabel(d.topic)}
DRAFT STEPS:
${d.steps.map((s, i) => `${i + 1}. ${stepLine(s)}`).join('\n')}`;
}
/** Claude's rewording is accepted only with the same number of steps, each fit to publish, and no new numbers. */
export function checkReword(d: Draft, reply: unknown): string[] | null {
  const steps = (reply as { steps?: unknown })?.steps;
  if (!Array.isArray(steps) || steps.length !== d.steps.length || !steps.every((s) => typeof s === 'string')) return null;
  const clean = (steps as string[]).map((s) => s.trim());
  if (stepErrors(clean).length) return null;
  const facts = d.steps.map(stepLine).join('\n');
  const have = new Set(facts.match(/\d+(?:\.\d+)?/g) ?? []);
  if (clean.some((s) => (s.match(/\d+(?:\.\d+)?/g) ?? []).some((n) => !have.has(n)))) return null;
  return clean;
}

// ---------- practice handling for the sandbox ----------
type Style = { steps: 'all' | 'first2' | 'first' | 'none'; note: number; handoff: number; reopen: number; skip: number };
/** How each practice colleague tends to work: who follows the playbook, who hands on, how often a case comes back. */
export const PRACTICE_STYLE: Record<string, Style> = {
  'practice:asha': { steps: 'all', note: 0.9, handoff: 0.05, reopen: 0.04, skip: 0.08 },
  'practice:nisha': { steps: 'all', note: 0.85, handoff: 0.05, reopen: 0.06, skip: 0.1 },
  'practice:meera': { steps: 'first2', note: 0.6, handoff: 0.1, reopen: 0.12, skip: 0.15 },
  'practice:dev': { steps: 'first', note: 0.2, handoff: 0.1, reopen: 0.35, skip: 0.5 },
  'practice:kabir': { steps: 'first', note: 0.3, handoff: 0.6, reopen: 0.3, skip: 0.3 },
  'practice:arjun': { steps: 'none', note: 0.1, handoff: 0.1, reopen: 0.4, skip: 1 },
};
const unit = (s: string) => parseInt(hash(s).slice(-5), 36) / 36 ** 5;
/** The first id this generator writes for an exception: present means it has already run for that exception. */
export const practiceMark = (excId: string) => evtId('sim', excId, 'KH', 0);

/**
 * Sandbox only. For exceptions closed by practice history (the simulator's resolutions), record how each practice
 * colleague plausibly worked them: playbook steps ticked, notes, hand-offs and, for some, the case coming back and
 * being resolved again. Deterministic, so running it twice adds nothing. The evidence it makes is simulated.
 */
export function practiceHandling(events: readonly KernelEvent[] | readonly Ev[], now: number): KernelEvent[] {
  const evs = events as readonly Ev[];
  const has = new Set(evs.map((e) => e.id));
  const first = new Map<string, { res?: Ev; ack?: Ev }>();
  const touched = new Set<string>();
  for (const e of evs) {
    const x = typeof e.exceptionId === 'string' ? e.exceptionId : null;
    if (!x) continue;
    if (e.actor !== 'sim') touched.add(x); // a person worked it: leave it alone
    if (e.actor !== 'sim' || (e.type !== 'EXC_RESOLVE' && e.type !== 'EXC_ACK')) continue;
    const f = first.get(x) ?? first.set(x, {}).get(x)!;
    if (e.type === 'EXC_RESOLVE') {
      if (!f.res || e.recordedAt < f.res.recordedAt) f.res = e;
    } else if (!f.ack || e.recordedAt < f.ack.recordedAt) f.ack = e;
  }
  const out: KernelEvent[] = [];
  for (const [x, { res, ack }] of first) {
    if (!res || touched.has(x) || has.has(practiceMark(x))) continue;
    const parts = x.split(':');
    const rule = parts[parts.length - 2];
    const resolvedAt = res.recordedAt;
    const openedAt = Math.min(ack?.recordedAt ?? resolvedAt - 2 * H, resolvedAt - 0.5 * H);
    const who = creditTo(x, 'sim', resolvedAt, true) ?? PRACTICE_TEAM[0].id;
    const st = PRACTICE_STYLE[who] ?? PRACTICE_STYLE['practice:meera'];
    const builtIn = playbookFor(rule).length;
    const take = st.steps === 'all' ? builtIn : st.steps === 'first2' ? Math.min(2, builtIn) : st.steps === 'first' ? 1 : 0;
    const plan: { kind: 'step' | 'note' | 'handoff'; n?: number }[] = [];
    if (unit(`${x}|handoff`) < st.handoff) plan.push({ kind: 'handoff' });
    for (let i = 0; i < take; i++) if (i === 0 || unit(`${x}|skip|${i}`) >= st.skip) plan.push({ kind: 'step', n: i });
    if (unit(`${x}|note`) < st.note) plan.push({ kind: 'note' });
    const span = Math.max(0.25 * H, resolvedAt - openedAt);
    let n = 0;
    const base = { aggregateId: x, shipmentId: res.shipmentId, source: 'sim' as const };
    const mk = (at: number, actor: string, body: Record<string, unknown>) =>
      out.push({ ...base, id: evtId('sim', x, 'KH', n++), occurredAt: at, recordedAt: at, actor, exceptionId: x, ...body } as unknown as KernelEvent);
    // the marker first, so a second run skips this exception even when it records nothing else
    plan.forEach((p, i) => {
      const at = Math.round(openedAt + (span * (i + 1)) / (plan.length + 1));
      if (p.kind === 'step') mk(at, who, { type: 'PLAYBOOK_STEP', step: p.n, done: true });
      else if (p.kind === 'note') mk(at, who, { type: 'EXC_COMMENT', text: 'Practice note: what was found and agreed with the carrier (simulated).' });
      else {
        const other = PRACTICE_TEAM.filter((q) => q.id !== who)[Math.floor(unit(`${x}|to`) * (PRACTICE_TEAM.length - 1))].id;
        mk(at, who, { type: 'EXC_ASSIGN', assignee: other });
      }
    });
    if (!plan.length) mk(Math.round(openedAt + span / 2), who, { type: 'PLAYBOOK_STEP', step: 0, done: false }); // an untick changes nothing but marks the case done
    if (unit(`${x}|reopen`) < st.reopen && resolvedAt + 12 * H <= now) {
      mk(resolvedAt + 6 * H, who, { type: 'EXC_COMMENT', text: 'Reopened (practice): the promised time did not hold.' });
      mk(resolvedAt + 12 * H, 'sim', { type: 'EXC_RESOLVE', reason: res.reason, text: 'Practice history: resolved again after it came back.' });
    }
  }
  return out;
}
