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
import { lateTruck, SITUATIONS, type Situation, type SituationInput } from '../academy';
import { practiceShip } from './opscases';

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
