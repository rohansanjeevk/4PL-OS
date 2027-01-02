// A read-only practice of the real agent gate. These histories exist only in memory.
import type { Workspace } from './work';
import { makeFacts, type AgentMode, type Contacts } from './agents/contract';
import { aloneErrors, limitsEvent, modeEvent, type GateCtx } from './agents/gate';
import type { BookedProposal } from './agents/book';
import type { KernelEvent } from './types';

export type PracticeAgentAction = 'post' | 'draft';
export interface PracticeAgentChoices { action: PracticeAgentAction; mode: 'shadow' | 'alone'; hasLimit: boolean; runner: 'page' | 'worker' }

/** Show eligibility checks only: no action is proposed, recorded or authorised by this example. */
export function practiceAgentGate(choices: PracticeAgentChoices, now: number, workspace: Workspace, canSimulate: boolean): string[] | null {
  if (workspace !== 'sandbox' || !canSimulate || !Number.isFinite(now)) return null;
  if (!['post', 'draft'].includes(choices.action) || !['shadow', 'alone'].includes(choices.mode) || !['page', 'worker'].includes(choices.runner) || typeof choices.hasLimit !== 'boolean') return null;
  const facts = (events: KernelEvent[]) => makeFacts({ events, shipments: new Map(), exceptions: [], staging: [], incidents: [], workspace: 'sandbox' });
  const ctx = (events: KernelEvent[]): GateCtx => ({ facts: facts(events), role: 'admin', me: 'example-person', now, runner: choices.runner });
  const duty = 'intake.post' as const;
  const events: KernelEvent[] = [modeEvent(duty, choices.mode as AgentMode, ctx([]))];
  if (choices.hasLimit) events.push(limitsEvent(duty, { perDay: 1, perActionInr: 0, perDayInr: 0 }, ctx(events)));
  const contacts: Contacts = choices.action === 'draft' ? 'client' : 'none';
  const proposal: BookedProposal = { id: 'example-proposal', duty, action: choices.action, target: { kind: 'intake', id: 'example', ref: 'Made-up message' }, key: 'example', title: 'Made-up action', reason: 'Practice only', evidence: [{ text: 'Made-up message', source: 'example' }], moneyInr: 0, contacts, simulated: true, at: now, shadow: false, status: 'waiting' };
  return aloneErrors(proposal, ctx(events));
}
