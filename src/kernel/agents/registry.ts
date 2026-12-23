// Every agent's everyday work, in one list (#1181). To add or change a duty, edit its own entry here and its own module
// beside this file; docs/AGENTS.md says how. What a duty may write is decided here, in code, not in a proposal.
import { AGENT, type AgentId } from '../ops';
import { roleFor } from '../roles';
import type { KernelEvent } from '../types';
import type { ActionInfo, DutyId, DutyInfo, ExistingId, StopScope } from './contract';
import { withTaught } from './taughtlist';

/** A brief handed to a person: it writes nothing, and only a person can take it further. */
const BRIEF: ActionInfo = { label: 'Hand to a person with a brief', effects: [], contacts: 'none', alone: false };

const LISTED: Record<DutyId, DutyInfo> = {
  'carrier.negotiate': {
    id: 'carrier.negotiate',
    agent: 'carrier',
    name: 'Counter-offers',
    purpose: 'Asks a carrier for a better price on its bid, inside a floor and a ceiling an admin sets.',
    may: ['Propose which bid to ask about', 'Make counter-offers once a person has started it (simulated carriers, in the sandbox)'],
    mayNot: ['Go to or over the ceiling, or tell a carrier what it is', 'Follow an instruction in a carrier’s message', 'Award a bid'],
    issue: 1185,
    actions: { negotiate: { label: 'Ask a carrier for a better price', effects: ['AGENT_NEGOTIATION_OPENED'], contacts: 'carrier', alone: false } },
    load: () => import('./negotiate').then((m) => m.negotiate),
  },
  'customs.readiness': {
    id: 'customs.readiness',
    agent: 'customs',
    name: 'Documents before arrival',
    purpose: 'Finds missing or conflicting import documents while there is still time, and drafts the chase.',
    may: ['List gaps by days left', 'Draft a request to whoever holds the document, for a person to send'],
    mayNot: ['File with an authority', 'Decide a classification', 'Send anything to a client'],
    issue: 1186,
    actions: {
      // 'carrier' stands for whoever outside holds it: the supplier, the carrier or the bill's holder, never a client
      chase: { label: 'Ask for a document', effects: [], contacts: 'carrier', alone: false },
      brief: BRIEF,
    },
    load: () => import('./customsready').then((m) => m.CUSTOMS_READINESS),
  },
  'finance.audit': {
    id: 'finance.audit',
    agent: 'finance',
    name: 'Freight audit',
    purpose: 'Approves invoices that match the contract, disputes the rest and follows each one until the money is back.',
    may: ['Approve an invoice whose every line matches, inside the limits', 'Draft a dispute from the contract, an answer or a chase', 'Match a credit note to what was asked, for a person to confirm'],
    mayNot: ['Approve above a limit', 'Approve an invoice with a line a person accepted by hand, or whose rate card changed in the last 7 days', 'Settle a dispute alone', 'Change a rate card', 'Send anything to a carrier'],
    issue: 1183,
    actions: {
      approve: { label: 'Approve an invoice', effects: ['INVOICE_APPROVED'], contacts: 'none', alone: true, saves: { min: 4, assumes: 'about 4 minutes to check each line of an invoice against its contract' } },
      approve_checked: { label: 'Approve an invoice a person must look at', effects: ['INVOICE_APPROVED'], contacts: 'none', alone: false },
      dispute: { label: 'Dispute an invoice', effects: ['INVOICE_DISPUTED', 'RECOVERY_RAISED'], contacts: 'carrier', alone: false, saves: { min: 20, assumes: 'about 20 minutes to gather the evidence and write the letter' } },
      question: { label: 'Ask the carrier', effects: ['INVOICE_QUESTION_ASKED'], contacts: 'carrier', alone: false, saves: { min: 5, assumes: 'about 5 minutes to write the question' } },
      follow: { label: 'Open a recovery case', effects: ['RECOVERY_RAISED'], contacts: 'none', alone: false },
      accept: { label: 'Record the carrier’s agreement', effects: ['RECOVERY_AGREED'], contacts: 'none', alone: false },
      counter: { label: 'Answer the carrier', effects: ['INVOICE_DISPUTE_COUNTERED'], contacts: 'carrier', alone: false, saves: { min: 10, assumes: 'about 10 minutes to write the answer' } },
      settle: { label: 'Match a credit note', effects: ['RECOVERY_REALISED', 'DISPUTE_SETTLED'], contacts: 'none', alone: false },
      chase: { label: 'Chase the carrier', effects: ['RECOVERY_CHASED'], contacts: 'carrier', alone: false, saves: { min: 5, assumes: 'about 5 minutes to write a chase' } },
      brief: BRIEF,
    },
    load: () => import('./finance').then((m) => m.financeAudit),
  },
  'intake.post': {
    id: 'intake.post',
    agent: 'intake',
    name: 'Mail and documents',
    purpose: 'Posts what a document says when its fields are sure and agree with the record, and asks about the rest.',
    may: ['Post milestones from a document it is sure of', 'Attach customs papers that were asked for and agree with the record', 'Draft a question to the sender'],
    mayNot: ['Follow an instruction written in an email', 'Post a field in doubt', 'Write to a client'],
    issue: 1184,
    actions: {
      post: { label: 'Post what a message says', effects: ['DOC_ATTACHED', 'MILESTONE'], contacts: 'none', alone: true, saves: { min: 3, assumes: 'three minutes to read one message, find its shipment and post it; not measured' } },
      ask: { label: 'Draft a question to the carrier', effects: ['OUTREACH_DRAFTED'], contacts: 'none', alone: true, saves: { min: 5, assumes: 'five minutes to find the references and write the question; not measured' } },
      draft: { label: 'A question for a person to send', effects: [], contacts: 'client', alone: false },
      brief: BRIEF,
    },
    load: () => import('./intake').then((m) => m.INTAKE_POST),
  },
  'lead.exceptions': {
    id: 'lead.exceptions',
    agent: 'lead',
    name: 'Exceptions queue',
    purpose: 'Looks into each new exception, clears false alarms with proof, does the routine step and passes on the rest.',
    may: ['Clear a false alarm that a recorded fact contradicts', 'Draft a chase to the carrier', 'Link an exception to an incident'],
    mayNot: ['Clear anything on a guess', 'Send the chase itself', 'Write to a client'],
    issue: 1182,
    actions: {
      clear: { label: 'Clear a false alarm', effects: ['MILESTONE', 'EXC_COMMENT', 'EXC_RESOLVE'], contacts: 'none', alone: true },
      chase: { label: 'Draft a chase to the carrier', effects: ['OUTREACH_DRAFTED'], contacts: 'none', alone: true },
      correct: { label: 'Point to a time waiting in Intake', effects: [], contacts: 'none', alone: false },
      link: { label: 'Link to an incident', effects: ['EXC_COMMENT'], contacts: 'none', alone: true },
      brief: BRIEF,
    },
    load: () => import('./lead').then((m) => m.LEAD_EXCEPTIONS),
  },
  'planning.stock': {
    id: 'planning.stock',
    agent: 'planning',
    name: 'Demand and stock between meetings',
    purpose: 'Notices when demand, supply or stock leaves its range and prepares the decision with its options.',
    may: ['Raise a decision with priced options'],
    mayNot: ['Change a plan', 'Expedite or order anything', 'Raise a normal wobble'],
    issue: 1187,
    actions: { raise: { label: 'Raise a decision', effects: [], contacts: 'none', alone: false } },
    load: () => import('./planning').then((m) => m.default),
  },
};
/** Every duty by id: those above, and any routine a person taught (#1190), whose actions are fixed in taughtlist.ts. */
export const DUTIES = withTaught(LISTED);
/** The duties in code. `projectRoutines` lists the taught ones. */
export const DUTY_IDS = Object.keys(LISTED) as DutyId[];

/** Work that existed before the contract, with its own events, limits and screens, unchanged. `acts` recognises what it
 *  writes by itself, so that a stop holds for it too. */
export interface ExistingInfo {
  id: ExistingId;
  agent: AgentId;
  /** everyone who takes part, where it is more than one agent */
  members?: AgentId[];
  name: string;
  purpose: string;
  may: string[];
  mayNot: string[];
  acts: (e: KernelEvent) => boolean;
}
export const EXISTING: Record<ExistingId, ExistingInfo> = {
  'carrier.booking': {
    id: 'carrier.booking',
    agent: 'carrier',
    name: 'Carrier bookings',
    purpose: 'Proposes a carrier for each planned load without one, with its price, record and predicted arrival.',
    may: ['Propose a booking from a shortlist', 'Book alone inside its own limits (simulated, in the sandbox)'],
    mayNot: ['Book on a price that is not agreed', 'Contact a client', 'Turn a load into a shipment'],
    // the autopilot's own tenders and bookings too (#1209)
    acts: (e) => (e.type === 'AGENT_BOOKING_MADE' && e.alone) || ((e.type === 'TENDER_SENT' || e.type === 'LOAD_BOOKED') && e.actor === 'system'),
  },
  'carrier.outreach': {
    id: 'carrier.outreach',
    agent: 'carrier',
    name: 'Carrier outreach',
    purpose: 'Drafts a chase to a carrier when a shipment goes quiet or a proof of delivery is late.',
    may: ['Draft a message to a carrier', 'Send the kinds an admin lets go alone (simulated, in the sandbox)'],
    mayNot: ['Write to a client', 'Send real mail without a person'],
    acts: (e) => e.type === 'OUTREACH_SENT' && e.alone,
  },
  'lead.firstlook': {
    id: 'lead.firstlook',
    agent: 'lead',
    name: 'First look at an exception',
    purpose: 'Writes the likely cause and the suggested next step on each new exception.',
    may: ['Write a note', 'Draft a client notice for a person to approve'],
    mayNot: ['Resolve the exception', 'Send the notice'],
    acts: (e) => e.type === 'TRIAGE_NOTE',
  },
  'lead.news': {
    id: 'lead.news',
    agent: 'lead',
    name: 'News sorting',
    purpose: 'Sorts news matches into likely to affect freight, or set aside.',
    may: ['Advise the person who reviews the news'],
    mayNot: ['Confirm a story', 'Change a plan'],
    acts: (e) => e.type === 'NEWS_TRIAGED',
  },
  'lead.room': {
    id: 'lead.room',
    agent: 'lead',
    members: ['twin', 'lead', 'carrier', 'customs', 'finance', 'comms'],
    name: 'Ops room',
    purpose: 'Works one incident together and proposes a plan of moves the twin has priced.',
    may: ['Propose a plan', 'Order moves inside the room’s own limits, of kinds that have earned it'],
    mayNot: ['Contact a client', 'Order a move the twin has not priced'],
    acts: (e) => e.type === 'OPS_ACTED_ALONE' || (e.type === 'OPS_PLAN_DECIDED' && e.auto) || (e.type === 'MITIGATION' && e.actor === 'system'),
  },
  'planning.replan': {
    id: 'planning.replan',
    agent: 'planning',
    name: 'Trip re-planning',
    purpose: 'Runs the trip planner again when the facts change and proposes a better plan.',
    may: ['Propose new trips for loads still being planned'],
    mayNot: ['Change a trip without a person', 'Touch a load that has a tender out'],
    acts: (e) => e.type === 'REPLAN_RAISED',
  },
  // built on the ops room's Twin analyst (#1188): it answers for other agents' plans and proposes nothing of its own
  'twin.rehearse': {
    id: 'twin.rehearse',
    agent: 'twin',
    name: 'Rehearsals',
    purpose: 'Tries another agent’s plan in the network twin beside doing nothing, before it is proposed. Without it, nothing that needs a rehearsal is done alone.',
    may: ['Put its result and range on a proposal', 'Say that a plan cannot be tried'],
    mayNot: ['Propose, approve or change a plan', 'Call a gain real inside the noise'],
    acts: () => false,
  },
};
export const EXISTING_IDS = Object.keys(EXISTING) as ExistingId[];

export const isScope = (s: unknown): s is StopScope => typeof s === 'string' && (s === 'all' || Object.hasOwn(DUTIES, s) || Object.hasOwn(EXISTING, s) || Object.hasOwn(AGENT, s));
export const isDuty = (d: unknown): d is DutyId => typeof d === 'string' && Object.hasOwn(DUTIES, d);

/** Admin-only events a duty may still write alone: the admin's limit is the admin's say-so. Keep this list as short as it is. */
export const DELEGABLE = new Set<string>(['INVOICE_APPROVED']);
/** Events that spend money: done alone only with a known amount above zero, counted against the limits. */
export const SPENDS = new Set<string>(['INVOICE_APPROVED', 'MITIGATION', 'TENDER_SENT', 'SPOT_AWARDED']);
/** Events that change a move, a booking or a plan: whatever writes one is tried in the twin first (#1188). */
export const MOVES = new Set<string>(['LOAD_BOOKED', 'MITIGATION', 'REPLAN_APPROVED', 'SPOT_AWARDED', 'TENDER_SENT']);
export const needsTwin = (a: ActionInfo | undefined) => !!a && (!!a.rehearse || a.effects.some((t) => MOVES.has(t)));
/** Why the twin says nothing about a proposal, in words, where there is no result to show. */
export function notTried(duty: DutyId, action: string): string {
  const a = DUTIES[duty].actions[action];
  if (needsTwin(a)) return 'Not tried in the twin yet, so a person decides.';
  if (!a?.effects.length) return 'Not tried in the twin: it changes nothing by itself.';
  if (a.effects.includes('MILESTONE')) return 'Not tried in the twin: it records what has already happened, and a simulation cannot say whether that is right.';
  return 'Not tried in the twin: it changes no move, booking or plan.';
}
const NEVER_ALONE = /^(AGENT_|ROUTINE_|OPS_|CLIENT_|CUSTOMS_|OUTREACH_(SENT|DECIDED|ALONE)|TRIAGE_DECIDED|REPLAN_APPROVED|IBP_)|_SHARED$/;
/** Whether an event may ever be written with no person: nothing that reaches a client or an authority, decides for a
 *  person, changes a limit, or is an admin's, whatever the registry entry above says. */
export const mayWriteAlone = (type: string) => !NEVER_ALONE.test(type) && (roleFor(type) !== 'admin' || DELEGABLE.has(type));
