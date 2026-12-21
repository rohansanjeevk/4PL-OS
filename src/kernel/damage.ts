// Damage on the driver's photos (#187, part 1). A person looks at a photo the driver sent through the link
// (POD_CAPTURED) and says whether it shows damage: DAMAGE_DECIDED, the latest decision on a capture winning, so a
// mistake is put right by deciding again. Confirmed damage raises a DAMAGE exception on the shipment, which opens a
// damage claim, and the photos with their decisions are part of the claim's evidence (claims.ts). Nothing is judged
// by the code: no decision, no exception. Part 2 adds Claude's suggestion, which only ever waits for a person.
import type { KernelEvent, ShipmentState } from './types';
import type { RuleHit } from './rules';
import type { FamilyId } from './eventfamily';

export type DamageEvent = { type: 'DAMAGE_DECIDED'; captureId: string; legSeq: number; damaged: boolean; note?: string };
export const DAMAGE_NOTE_MAX = 300;

export interface DamageDecision {
  captureId: string;
  shipmentId: string;
  legSeq: number;
  damaged: boolean;
  note: string;
  at: number;
  by: string;
}

/** The latest decision on each capture, by capture id. */
export function projectDamage(events: Iterable<KernelEvent>): Map<string, DamageDecision> {
  const out = new Map<string, DamageDecision>();
  for (const e of events) {
    if (e.type !== 'DAMAGE_DECIDED') continue;
    const prev = out.get(e.captureId);
    if (prev && prev.at > e.recordedAt) continue;
    out.set(e.captureId, { captureId: e.captureId, shipmentId: e.shipmentId, legSeq: e.legSeq, damaged: e.damaged, note: (e.note ?? '').slice(0, DAMAGE_NOTE_MAX), at: e.recordedAt, by: e.actor });
  }
  return out;
}

/** Why a decision cannot be recorded, or null. Only a photo the driver sent on this shipment can be judged. */
export function damageError(s: ShipmentState, captureId: string, note: string | undefined): string | null {
  const cap = s.events.find((e) => e.type === 'POD_CAPTURED' && e.captureId === captureId);
  if (!cap) return 'There is no photo from the driver with that id on this shipment.';
  if (note && note.length > DAMAGE_NOTE_MAX) return `Keep the note under ${DAMAGE_NOTE_MAX} characters.`;
  return null;
}

/** A DAMAGE exception for each shipment with a photo a person confirmed shows damage. */
export function damageHits(ships: Map<string, ShipmentState>, decided: Map<string, DamageDecision>): { shipmentId: string; rule: string; hit: RuleHit }[] {
  const by = new Map<string, DamageDecision[]>();
  for (const d of decided.values()) if (d.damaged && ships.has(d.shipmentId)) by.set(d.shipmentId, [...(by.get(d.shipmentId) ?? []), d]);
  const out: { shipmentId: string; rule: string; hit: RuleHit }[] = [];
  for (const [sid, list] of by) {
    const first = [...list].sort((a, b) => a.at - b.at)[0];
    const notes = list.map((d) => d.note).filter(Boolean);
    out.push({
      shipmentId: sid,
      rule: 'DAMAGE',
      hit: {
        legSeq: first.legSeq,
        openedAt: first.at,
        severity: 'high',
        title: list.length === 1 ? 'Damage seen on the driver photo' : `Damage seen on ${list.length} driver photos`,
        detail: `Confirmed by a person from the photo on leg ${first.legSeq}.${notes.length ? ` ${notes.join(' ')}` : ''}`,
      },
    });
  }
  return out;
}

/** The driver photos on one leg with what a person decided, for a claim's evidence. */
export function photoEvidence(s: ShipmentState, legSeq: number): { at: number; what: string; photo?: string }[] {
  const decided = projectDamage(s.events);
  const out: { at: number; what: string; photo?: string }[] = [];
  for (const e of s.events) {
    if (e.type !== 'POD_CAPTURED' || e.legSeq !== legSeq) continue;
    const d = decided.get(e.captureId);
    const verdict = !d ? 'not yet looked at for damage' : d.damaged ? `damage confirmed${d.note ? `: ${d.note}` : ''}` : 'no damage seen';
    out.push({ at: e.capturedAt, what: `Driver photo, signed by ${typeof e.signedBy === 'string' ? e.signedBy : 'the receiver'}: ${verdict}`, photo: typeof e.photo === 'object' && e.photo && 'path' in e.photo ? String(e.photo.path) : undefined });
  }
  return out;
}

/** Security-pack family of each DamageEvent event (#487): a new type does not type-check until it is mapped here. Feature
 *  pull requests edit this map, not `docs/security/pack.md` (refreshed in docs/publish commits). */
export const DAMAGE_EVENT_FAMILY: Record<DamageEvent['type'], FamilyId> = {
  DAMAGE_DECIDED: 'pod',
};
