// Levers a 4PL can actually pull when a shipment is heading into trouble. Nobody can end a port strike;
// what can be bought is priority at the steps around it. Costs and strengths here are ASSUMPTIONS
// (the simulator uses the same strengths, so forecasts of a lever are right by construction);
// in production both come from carrier rate cards and from the measured effect of past expedites.
import type { ShipmentState } from './types';
import { distanceKm } from './sim';
import { LOC } from './ref';
import { EXPRESS_UPLIFT, quoteCo2 } from './carbon';

export type LeverKind = 'PRIORITY_CUSTOMS' | 'HOT_BOX' | 'EXPRESS_ROAD';
export interface Mitigation {
  kind: LeverKind;
  legSeq: number;
  at: number; // when it was ordered: it cannot change anything that happened before
  id: string;
}
export const LEVER: Record<LeverKind, { label: string; what: string; desk: 'carrier' | 'customs' }> = {
  PRIORITY_CUSTOMS: { label: 'Priority customs clearance', what: 'Broker fast-tracks the filing: cuts about 70% of any customs delay', desk: 'customs' },
  HOT_BOX: { label: 'Priority discharge', what: 'Terminal moves the container first off the vessel: cuts about 60% of any discharge delay', desk: 'carrier' },
  EXPRESS_ROAD: { label: 'Express final leg', what: 'Team drivers, no stops: about 35% off the remaining road transit', desk: 'carrier' },
};
// effect strengths, shared by the simulator and the twin
export const CUSTOMS_KEEP = 0.3;
export const DISCHARGE_KEEP = 0.4;
export const EXPRESS_CUT = 0.35;

export interface Candidate {
  id: string;
  kind: LeverKind;
  sid: string;
  ref: string;
  clientId: string;
  legSeq: number;
  costInr: number;
  where: string;
  co2Kg: number; // extra emissions the move causes
}
/** the levers still open for one shipment, given the steps it has left */
export function candidatesFor(s: ShipmentState): Candidate[] {
  const out: Candidate[] = [];
  if (s.actualDelivery) return out;
  const taken = new Set((s.mitigations ?? []).map((m) => `${m.kind}:${m.legSeq}`));
  s.legs.forEach((l, li) => {
    const open = (code: string) => l.milestones.some((m) => m.code === code && m.act == null);
    const add = (kind: LeverKind, costInr: number, where: string) => {
      const co2Kg = kind === 'EXPRESS_ROAD' ? +(quoteCo2(l.partyId, l.mode, l.from, l.to, s.plan.weightKg).transportKg * EXPRESS_UPLIFT).toFixed(1) : 0;
      if (!taken.has(`${kind}:${l.seq}`)) out.push({ id: `${s.id}:${kind}:${l.seq}`, kind, sid: s.id, ref: s.plan.ref, clientId: s.plan.clientId, legSeq: l.seq, costInr, where, co2Kg });
    };
    if (open('CUSTOMS_CLEARED')) add('PRIORITY_CUSTOMS', l.mode === 'air' ? 4000 : 5000, LOC[l.to]?.name ?? l.to);
    if (l.mode === 'ocean' && open('DISCHARGED')) add('HOT_BOX', 7000, LOC[l.to]?.name ?? l.to);
    const end = l.milestones[l.milestones.length - 1];
    if (l.mode === 'road' && li === s.legs.length - 1 && end.act == null) add('EXPRESS_ROAD', Math.round(Math.max(4000, distanceKm(l.from, l.to) * 6) / 500) * 500, `${LOC[l.from]?.name ?? l.from} → ${LOC[l.to]?.name ?? l.to}`);
  });
  return out;
}
