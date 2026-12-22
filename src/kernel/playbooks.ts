import type { FamilyId } from './eventfamily';
// Playbooks: a short checklist per kind of exception, shown beside it. Ticking a step is an event, so the
// team sees who did what. The steps are a starting point, written for this prototype; they are not a
// company procedure until a team edits them (later: per client, as reference data).
export type PlaybookEvent = { type: 'PLAYBOOK_STEP'; exceptionId: string; step: number; done: boolean };

/** Security-pack family of each PlaybookEvent event (#487): a new type above does not type-check until it is mapped
 *  here. Feature pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const PLAYBOOK_EVENT_FAMILY: Record<PlaybookEvent['type'], FamilyId> = {
  PLAYBOOK_STEP: 'exceptions',
};

export const PLAYBOOKS: Record<string, string[]> = {
  ETA_DRIFT: ['Confirm the new ETA with the carrier in writing', 'Check whether a connection or delivery slot is now missed', 'Look at what worked last time and the faster options', 'Tell the client if it passes their notice threshold (Client updates)', 'Record the cause when resolving'],
  MILESTONE_OVERDUE: ['Ask the carrier whether the step happened and when', 'If it happened, record the actual time', 'If not, get a new estimate and check the knock-on to delivery'],
  SILENT_LEG: ['Call the driver or the carrier’s control room', 'Get a position and a revised arrival time', 'If still silent after two hours, escalate to the carrier’s manager'],
  CUSTOMS_DWELL: ['Ask the broker what is holding it', 'Check the documents on the shipment for differences', 'Arrange any missing document with the shipper', 'Watch free time and storage charges at the port'],
  EWAY_EXPIRY: ['Ask the transporter to extend the e-way bill before it lapses', 'Record the new validity on the shipment'],
  MISSING_MILESTONE: ['Ask the carrier to resend the missing update', 'Or confirm it manually from a document or the site'],
  POD_MISSING: ['Ask the carrier or the site for the signed proof of delivery', 'Upload it to the shipment', 'Check for shortages or damage noted on it'],
  RADAR: ['Check which of our shipments the warning touches', 'Decide whether to act now or watch', 'Note the decision on the exception'],
  FREE_TIME: ['Plan the pick-up or return before free time ends', 'Ask the line for an extension if it cannot be met', 'Tell the client if charges are likely'],
  DOC_MISMATCH: ['Compare the document with the booking in the Documents tab', 'Ask the shipper or carrier which value is right', 'Settle each difference with a note', 'Request a corrected document if the booking is right'],
  DAMAGE: ['Look at the driver photo on the shipment', 'Ask the receiver to note the damage on the delivery papers', 'Tell the carrier in writing within the notice period', 'Open a damage claim; the photos are its evidence'],
  PIECES_SHORT: ['Check the missing pieces in the Pieces tab', 'Ask the driver and the site to look for them', 'Scan again if they turn up', 'Open a claim for what is still missing'],
  EVOLVED: ['Read why the self-written rule raised it', 'Decide whether it is a real problem', 'Mark it helpful or not when resolving, so the rule learns'],
};
export const GENERIC = ['Find out what happened from the carrier', 'Decide the next step and who owns it', 'Record the cause when resolving'];
export const playbookFor = (rule: string) => PLAYBOOKS[rule] ?? GENERIC;

/** For each exception, which steps are ticked, by whom and when (the latest event per step wins). */
export function projectPlaybooks(events: { type: string; recordedAt: number; actor: string }[]): Map<string, Map<number, { by: string; at: number }>> {
  const out = new Map<string, Map<number, { by: string; at: number }>>();
  for (const e0 of events) {
    const e = e0 as typeof e0 & Partial<PlaybookEvent>;
    if (e.type !== 'PLAYBOOK_STEP' || !e.exceptionId || typeof e.step !== 'number') continue;
    const m = out.get(e.exceptionId) ?? new Map();
    if (e.done) m.set(e.step, { by: e.actor, at: e.recordedAt });
    else m.delete(e.step);
    out.set(e.exceptionId, m);
  }
  return out;
}
