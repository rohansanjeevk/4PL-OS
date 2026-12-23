// The practice case for the Tower lead's exceptions work (#1182): three shipments, one of each kind.
//
//   a stale status   a truck to Gurugram that left on time and has sent nothing since
//   a false delay    an air shipment that looks stuck in customs at Frankfurt, though the simulated broker has reported
//                    it cleared: the clearance never reached the shipment
//   a real delay     a broken-down truck whose carrier has given a much later arrival
//
// Simulated like every practice case: `source: 'sim'`, dated before the lesson begins, written in the sandbox only.
import type { KernelEvent } from '../types';
import { evtId, H } from '../ids';
import { LOC } from '../ref';
import { excId } from '../rules';
import { filingId, type Declaration } from '../customsfiling';
import { lateTruck, SITUATIONS, type Lesson, type Situation, type SituationInput } from '../academy';
import { practiceShip } from './opscases';
import { did, openScreen, pick } from './opsteps';

export function leadThree(s: SituationInput): Situation {
  const stale = practiceShip(s, { profile: 'DOM_FTL_N', clientId: 'KES', anchor: { leg: 0, code: 'PICKED_UP', at: s.now - 18 * H }, doneUpTo: s.now - 15 * H, tag: 'stale' });
  const held = practiceShip(s, { profile: 'EXP_AIR_EU', clientId: 'AUR', anchor: { leg: 1, code: 'ARRIVED', at: s.now - 30 * H }, doneUpTo: s.now - 30 * H, tag: 'held' });
  const real = lateTruck({ ...s, lessonId: `${s.lessonId}:real` }, 30);
  const air = held.plan.legs[1];
  const fid = filingId(held.id, 1);
  const declaration: Declaration = { shipmentId: held.id, ref: held.ref, system: 'ICS2', country: LOC[air.to]?.country ?? 'DE', port: air.to, importer: 'Practice importer', hsCodes: ['300490'], value: { ccy: 'EUR', amount: 25_000 }, origin: 'IN', invoiceNo: `INV-${held.ref}`, refs: held.plan.refs, sources: ['Practice invoice'] };
  const at = (h: number) => ({ aggregateId: held.id, shipmentId: held.id, occurredAt: s.now - h * H, recordedAt: s.now - h * H, source: 'sim' as const, actor: 'sim' });
  const customs = [
    { ...at(34), id: evtId('sim', fid, 'prepared'), type: 'CUSTOMS_FILING_PREPARED', filing: { id: fid, brokerId: 'sim', declaration } },
    { ...at(33), id: evtId('sim', fid, 'approved'), type: 'CUSTOMS_FILING_APPROVED', filingId: fid },
    { ...at(32), id: evtId('sim', fid, 'sent'), type: 'CUSTOMS_FILING_SENT', filingId: fid, via: 'simulated', brokerRef: `SIM-${held.ref}`, simulated: true },
    { ...at(22), id: evtId('sim', fid, 'cleared'), type: 'CUSTOMS_STATUS', filingId: fid, status: 'cleared', at: s.now - 22 * H, message: 'Released', brokerRef: `SIM-${held.ref}`, simulated: true },
  ] as KernelEvent[];
  return {
    events: [...stale.events, ...held.events, ...customs, ...real.events],
    facts: {
      ...real.facts,
      realRef: real.facts.ref,
      realExc: real.facts.exceptionId,
      staleRef: stale.ref,
      staleId: stale.id,
      staleExc: excId(stale.id, 'SILENT_LEG', stale.plan.legs[0].seq),
      heldRef: held.ref,
      heldId: held.id,
      heldExc: excId(held.id, 'CUSTOMS_DWELL', air.seq),
      airport: LOC[air.to]?.name ?? air.to,
      refChoices: [stale.ref, held.ref, String(real.facts.ref)].sort().join('|'),
    },
  };
}
SITUATIONS['lead-three'] = leadThree;

const PROOF = 'A recorded fact that contradicts it';
export const LEAD_LESSON: Lesson = {
  id: 'ct-lead',
  title: 'Sort real problems from false alarms',
  why: 'Many [[exceptions|Exception]] are not problems: a step happened and nobody told us. The [[Tower lead]] looks at each one and proposes to clear a [[false alarm]], ask the carrier, or hand it to a person with a brief. You should be able to check its work, so do it once by hand. We have set up three shipments for you: one that has gone quiet, one that only looks stuck, and one that is really late.',
  minutes: 5,
  situation: 'lead-three',
  steps: [
    openScreen('open-exceptions', 'exceptions', 'Exceptions'),
    {
      id: 'which-false',
      do: 'Which of the three is a false alarm?',
      hint: (f) => `Open ${f.heldRef} from its row “In customs for …” and look at its Documents tab, under “Customs filing through a broker”. The simulated broker says it cleared at ${f.airport}, but the shipment never got that step.`,
      show: { route: 'exceptions', target: 'Exceptions' },
      ask: { choices: pick('refChoices'), answer: (f) => String(f.heldRef) },
      done: (f) => `Right: ${f.heldRef} cleared customs. Only the update is missing.`,
    },
    {
      id: 'proof',
      do: 'What does the Tower lead need before it may clear an exception?',
      hint: 'A guess, however likely, is not enough. In this case it was the broker’s own message.',
      ask: { choices: () => ['A good guess', PROOF, 'A quiet afternoon', 'The client’s permission'].sort(), answer: () => PROOF },
      done: 'Right. It adds the recorded step, runs the rule again, and clears the exception only if the rule no longer applies.',
    },
    {
      id: 'take-real',
      do: (f) => `Take the one that needs judgement: assign ${f.realRef} to yourself.`,
      hint: (f) => `Its carrier has given a much later arrival, so no message or record will settle it. Click the row “Delivery running … late” for ${f.realRef} and press “Assign to me” (or press m).`,
      show: { route: 'exceptions', open: 'exception', target: 'Assign to me' },
      check: (c) => did(c, 'EXC_ASSIGN', (e) => e.exceptionId === c.facts.realExc && e.assignee === c.me),
      done: 'That is the one your time is for.',
    },
  ],
  wrap: 'Clear on a fact, ask the carrier when nobody knows, and spend your own time on the rest. The Tower lead starts in shadow mode: it does this sorting quietly and is compared with what you decide before it is allowed to propose anything.',
};
