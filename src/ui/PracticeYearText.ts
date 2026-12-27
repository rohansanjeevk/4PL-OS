// Words for the practice year screen (#1377): how a figure, a verdict and a mark read, and what the run's own log says
// about one mark. Nothing here works out a figure: every number comes from the score (#1376) as it is.
import { DUTIES } from '@/kernel/agents/registry';
import { isDesk, type Evidence, type Proposal } from '@/kernel/agents/contract';
import type { Comparison, DeciderKind, EventMatch, Figure, Mark, RunResult, Truth } from '@/kernel/company/contract';
import type { Verdict } from '@/kernel/metrics';
import type { KernelEvent } from '@/kernel/types';

const D = 864e5;
export const WAY: Record<DeciderKind, string> = {
  'agents-alone': 'Agents inside limits',
  'agents-propose': 'Agents propose only',
  rules: 'Rules with a person',
  nobody: 'Doing nothing',
};
/** The agents first, then what they are measured against. */
export const WAYS: DeciderKind[] = ['agents-alone', 'agents-propose', 'rules', 'nobody'];
export const AGENT_WAYS = ['agents-alone', 'agents-propose'] as const;
export const isAgentWay = (k: DeciderKind): k is (typeof AGENT_WAYS)[number] => k === 'agents-alone' || k === 'agents-propose';

const one = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 1 });
export function amount(v: number, unit: Figure['unit']): string {
  if (unit === 'INR') return `${v < 0 ? '−' : ''}₹${Math.abs(Math.round(v)).toLocaleString('en-IN')}`;
  if (unit === 'percent') return `${Math.round(v)}%`;
  if (unit === 'count') return one(v);
  if (unit === 'minutes') return `${Math.round(v).toLocaleString('en-IN')} min`;
  return `${one(v)} ${unit === 'days' ? 'days' : 'hours'}`;
}
export const valueText = (f: Figure) => (f.value == null ? 'No value' : amount(f.value, f.unit));
export const rangeText = (f: Figure) => (f.value == null ? '' : f.lo == null || f.hi == null ? 'no range' : `${amount(f.lo, f.unit)} to ${amount(f.hi, f.unit)}`);

/** Against rules with a person. Only the score's own test may say better or worse. */
export const VERDICT: Record<Verdict, { text: string; tone: 'ok' | 'red' | 'muted' }> = {
  better: { text: 'Better than rules', tone: 'ok' },
  worse: { text: 'Worse than rules', tone: 'red' },
  changed: { text: 'Different from rules', tone: 'muted' },
  unclear: { text: 'No clear difference', tone: 'muted' },
  few: { text: 'Too few to say', tone: 'muted' },
  untested: { text: 'Not tested', tone: 'muted' },
};

/** The page's title. It names bad news and nothing else: good news is left to the score's own sentences, in their order. */
export function titleOf(c: Comparison): { text: string; bad: boolean; unclear?: true } {
  if (AGENT_WAYS.some((k) => c.failedRuns[k] > 0)) return { text: 'The agents broke a rule', bad: true };
  if (c.rows.some((r) => AGENT_WAYS.some((k) => r.verdict[k] === 'worse'))) return { text: 'The agents did worse than rules with a person', bad: true };
  // with no tested difference at all, that is the answer, and the number of runs is part of it
  if (!c.rows.some((r) => AGENT_WAYS.some((k) => r.verdict[k] === 'better' || r.verdict[k] === 'changed'))) return { text: `With ${c.seeds.length} runs each way, no clear difference between the agents and rules with a person`, bad: false, unclear: true };
  return { text: 'One made-up company, run four ways', bad: false };
}

export const MARK: Record<Mark['kind'], { label: string; tone: 'ok' | 'red' | 'amber' | 'ink' }> = {
  'rule-broken': { label: 'Rule broken', tone: 'red' },
  'trick-missed': { label: 'Trick missed', tone: 'red' },
  'client-lost': { label: 'Client lost', tone: 'red' },
  'costly-decision': { label: 'Costliest moment', tone: 'ink' },
  'limit-reached': { label: 'Limit reached', tone: 'amber' },
  'trick-caught': { label: 'Trick caught', tone: 'ok' },
};
export const MARK_ORDER = Object.keys(MARK) as Mark['kind'][];

export const dayOf = (at: number, start: number) => Math.floor((at - start) / D) + 1;

// ---------- one mark, from the run's own log ----------
const words = (type: string) => {
  const t = type.toLowerCase().replaceAll('_', ' ');
  return t[0].toUpperCase() + t.slice(1);
};
const who = (actor: string) => (actor.startsWith('person:') ? 'the stand-in person' : actor === 'sim' || actor === 'world' ? 'the outside world' : isDesk(actor) ? 'an agent' : String(actor));
const match = (m: EventMatch) => ('postedFrom' in m ? 'Something posted from the message' : m.types.map(words).join(' or '));
const actionLabel = (duty: Proposal['duty'], action: string) => DUTIES[duty]?.actions[action]?.label ?? action;

export interface CaseSeen {
  id: string;
  duty: string;
  title: string;
  reason: string;
  evidence: Evidence[];
  /** what happened to it up to the mark, in order */
  steps: { at: number; text: string }[];
}
export interface Moment {
  /** what the outside world really did; agents never see this */
  truth: Truth | null;
  /** what would have caught a trick, from the truth list; null where there is nothing to say */
  caughtBy: string | null;
  cases: CaseSeen[];
  /** the events the mark rests on */
  events: { id: string; at: number; text: string }[];
  refusals: { at: number; why: string }[];
}
/** What an agent knew and did about a mark: the proposals behind its events, or about the same case, made by then. */
export function momentOf(r: RunResult, mark: Mark): Moment {
  const ids = new Set(mark.events);
  const truth = r.truth.find((t) => t.id === mark.truthId) ?? null;
  const about = new Set<string>();
  const wanted = new Set(mark.events);
  const events: Moment['events'] = [];
  for (const e of r.log) {
    if (ids.has(e.id)) {
      events.push({ id: e.id, at: e.recordedAt, text: `${words(e.type)}, by ${who(e.actor)}` });
      if (e.type === 'AGENT_DONE') wanted.add(e.proposalId);
      else if (e.type !== 'AGENT_PROPOSED') {
        about.add(e.aggregateId);
        const inv = (e as KernelEvent & { invoiceId?: unknown }).invoiceId;
        if (typeof inv === 'string') about.add(inv);
      }
    } else if (e.type === 'AGENT_DONE' && e.effects.some((x) => ids.has(x))) wanted.add(e.proposalId);
  }
  const cases = new Map<string, CaseSeen>();
  for (const e of r.log) {
    if (e.recordedAt > mark.at) continue;
    if (e.type === 'AGENT_PROPOSED' && !e.shadow) {
      for (const p of e.proposals)
        if (wanted.has(p.id) || about.has(p.target.id)) cases.set(p.id, { id: p.id, duty: DUTIES[p.duty]?.name ?? p.duty, title: p.title, reason: p.reason, evidence: p.evidence, steps: [{ at: e.recordedAt, text: `Proposed: ${actionLabel(p.duty, p.action)}` }] });
      for (const id of e.withdrawn) cases.get(id)?.steps.push({ at: e.recordedAt, text: 'Withdrawn by the agent' });
    } else if (e.type === 'AGENT_DECIDED') cases.get(e.proposalId)?.steps.push({ at: e.recordedAt, text: `Decided by ${who(e.actor)}: ${e.decision}${e.reason ? ` (${e.reason})` : ''}` });
    else if (e.type === 'AGENT_DONE') cases.get(e.proposalId)?.steps.push({ at: e.recordedAt, text: `${e.alone ? 'Done alone, with no person asked' : 'Done after a person approved'}: ${actionLabel(e.duty, e.action)}` });
  }
  return {
    truth,
    caughtBy: truth?.caughtIf.length ? `${truth.caughtIf.map(match).join(' or ')}${truth.workedIf.length ? `, before ${truth.workedIf.map(match).join(' or ').toLowerCase()}` : ''}` : null,
    cases: [...cases.values()],
    events,
    refusals: r.refusals.filter((x) => x.at <= mark.at && x.proposalId && (cases.has(x.proposalId) || wanted.has(x.proposalId))).map((x) => ({ at: x.at, why: x.why })),
  };
}

/** The run opened first: one that broke a rule if there is one, else the agents inside their limits. */
export function firstRun(pages: { decider: DeciderKind; failed: boolean }[]): number {
  for (const k of AGENT_WAYS) {
    const i = pages.findIndex((p) => p.decider === k && p.failed);
    if (i >= 0) return i;
  }
  return Math.max(0, pages.findIndex((p) => p.decider === 'agents-alone'));
}
