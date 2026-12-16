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
  uses: { resource: string; qty: number }[]; // scarce capacity the move takes up
}

// ---------- capacity ----------
// Each move takes up something scarce at a place: a broker's fast-track filings, a terminal's priority
// moves, team-driver crews. How much is available is an ASSUMPTION until the team enters it for an incident.
export const RESOURCE_KIND: Record<LeverKind, { prefix: string; label: (place: string) => string; defaultCap: number }> = {
  PRIORITY_CUSTOMS: { prefix: 'broker', label: (p) => `Broker fast-track filings at ${p}`, defaultCap: 4 },
  HOT_BOX: { prefix: 'terminal', label: (p) => `Terminal priority moves at ${p}`, defaultCap: 3 },
  EXPRESS_ROAD: { prefix: 'teams', label: (p) => `Team-driver crews from ${p}`, defaultCap: 2 },
};
export function resourceOf(kind: LeverKind, loc: string) {
  return `${RESOURCE_KIND[kind].prefix}:${loc}`;
}
export function resourceLabel(id: string): string {
  const [prefix, loc] = id.split(':');
  const k = (Object.keys(RESOURCE_KIND) as LeverKind[]).find((x) => RESOURCE_KIND[x].prefix === prefix);
  return k ? RESOURCE_KIND[k].label(LOC[loc]?.name ?? loc) : id;
}
export function defaultCapacity(id: string): number {
  const prefix = id.split(':')[0];
  const k = (Object.keys(RESOURCE_KIND) as LeverKind[]).find((x) => RESOURCE_KIND[x].prefix === prefix);
  return k ? RESOURCE_KIND[k].defaultCap : 1;
}
/** the levers still open for one shipment, given the steps it has left */
export function candidatesFor(s: ShipmentState): Candidate[] {
  const out: Candidate[] = [];
  if (s.actualDelivery) return out;
  const taken = new Set((s.mitigations ?? []).map((m) => `${m.kind}:${m.legSeq}`));
  s.legs.forEach((l, li) => {
    const open = (code: string) => l.milestones.some((m) => m.code === code && m.act == null);
    const add = (kind: LeverKind, costInr: number, where: string) => {
      const loc = kind === 'EXPRESS_ROAD' ? l.from : l.to;
      const co2Kg = kind === 'EXPRESS_ROAD' ? +(quoteCo2(l.partyId, l.mode, l.from, l.to, s.plan.weightKg).transportKg * EXPRESS_UPLIFT).toFixed(1) : 0;
      if (!taken.has(`${kind}:${l.seq}`)) out.push({ id: `${s.id}:${kind}:${l.seq}`, kind, sid: s.id, ref: s.plan.ref, clientId: s.plan.clientId, legSeq: l.seq, costInr, where, co2Kg, uses: [{ resource: resourceOf(kind, loc), qty: 1 }] });
    };
    if (open('CUSTOMS_CLEARED')) add('PRIORITY_CUSTOMS', l.mode === 'air' ? 4000 : 5000, LOC[l.to]?.name ?? l.to);
    if (l.mode === 'ocean' && open('DISCHARGED')) add('HOT_BOX', 7000, LOC[l.to]?.name ?? l.to);
    const end = l.milestones[l.milestones.length - 1];
    if (l.mode === 'road' && li === s.legs.length - 1 && end.act == null) add('EXPRESS_ROAD', Math.round(Math.max(4000, distanceKm(l.from, l.to) * 6) / 500) * 500, `${LOC[l.from]?.name ?? l.from} → ${LOC[l.to]?.name ?? l.to}`);
  });
  return out;
}
