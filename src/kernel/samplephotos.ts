// Sample driver photos for a practice shipment (#954). The sandbox has no driver link, so a trainer (or a test) can
// put a simulated pickup and delivery capture on a practice shipment to see the side-by-side photos, the damage
// suggestion and decision, and a claim's photo evidence. The captures are ordinary POD_CAPTURED events from source
// 'sim', with paths under `sample/` (live photos are under the team's id in private storage, so the two never
// meet), a drawn picture that says it is simulated, and `milestone: 'known'`, so no pickup or delivery time is
// recorded or queued. Nothing here runs outside the sandbox (rule 6) or for a live shipment.
import type { KernelEvent, ShipmentState } from './types';
import { deliveryLegs, pickupLegs, type PodStage } from './podlink';
import { evtId, hash } from './ids';

export const SAMPLE_PHOTO_DIR = 'sample/';
export const SAMPLE_DRIVER = 'driver:Sample driver (simulated)';
export const isSamplePhoto = (path: string) => path.startsWith(SAMPLE_PHOTO_DIR);

/** A practice shipment: nothing on it was written in the live workspace. */
export const isPracticeShipment = (s: ShipmentState) => !s.events.some((e) => e.ws === 'live');

/** The leg both captures go on: one that starts with the pickup and ends with the delivery, else the last leg. */
export function sampleLeg(s: ShipmentState): number | undefined {
  const pick = new Set(pickupLegs(s));
  return deliveryLegs(s).find((l) => pick.has(l)) ?? s.legs[s.legs.length - 1]?.seq;
}

/** A simulated pickup and delivery capture for a practice shipment, or nothing outside the sandbox or for a live one.
 *  Ids depend only on the shipment and stage, so attaching again writes nothing new. */
export function samplePhotoEvents(o: { canSimulate: boolean; ship: ShipmentState; now: number }): KernelEvent[] {
  const s = o.ship;
  if (!o.canSimulate || !isPracticeShipment(s)) return [];
  const legSeq = sampleLeg(s);
  if (legSeq == null) return [];
  const leg = s.legs.find((l) => l.seq === legSeq)!;
  const actualOf = (code: string) => leg.milestones.find((m) => m.code === code)?.act ?? undefined;
  const one = (stage: PodStage): KernelEvent => {
    const captureId = `sample-${hash(`sample:${s.id}:${legSeq}:${stage}`).slice(0, 8)}`;
    const capturedAt = Math.min(o.now, actualOf(stage === 'pickup' ? 'PICKED_UP' : 'DELIVERED') ?? o.now - (stage === 'pickup' ? 60_000 : 0));
    return {
      id: evtId('sim', s.id, 'SAMPLE_POD', legSeq, stage),
      aggregateId: s.id,
      shipmentId: s.id,
      type: 'POD_CAPTURED',
      legSeq,
      captureId,
      signedBy: stage === 'pickup' ? 'Sample sender (simulated)' : 'Sample receiver (simulated)',
      capturedAt,
      receivedAt: capturedAt,
      photo: { path: `${SAMPLE_PHOTO_DIR}${stage}-photo.svg`, sha256: hash(`sample-photo:${stage}`) },
      signature: { path: `${SAMPLE_PHOTO_DIR}${stage}-signature.svg`, sha256: hash(`sample-signature:${stage}`) },
      milestone: 'known',
      ...(stage === 'pickup' ? { stage: 'pickup' } : {}),
      occurredAt: capturedAt,
      recordedAt: o.now,
      source: 'sim',
      actor: SAMPLE_DRIVER,
    } as KernelEvent;
  };
  return [one('pickup'), one('delivery')];
}

/** The drawn picture for a sample path: a carton (dented at delivery) or a scribble for the signature, each saying
 *  it is simulated. A data URL, so the artifact carries no image file for it. */
export function samplePhotoUrl(path: string): string {
  const signature = path.includes('signature');
  const delivery = path.includes('delivery');
  const body = signature
    ? `<path d="M30 70 C50 30 60 95 80 55 S110 40 130 70 S160 50 170 60" fill="none" stroke="#1f2937" stroke-width="3"/>`
    : `<rect x="0" y="80" width="200" height="40" fill="#d6d3d1"/><rect x="55" y="35" width="90" height="60" fill="#c08a4b" stroke="#7c5a2e" stroke-width="2"/><rect x="95" y="35" width="10" height="60" fill="#e7d3a8"/>${delivery ? `<path d="M120 35 L145 35 L145 58 Z" fill="#7c5a2e"/>` : ''}`;
  const label = `Simulated sample ${signature ? 'signature' : delivery ? 'delivery photo' : 'pickup photo'}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120" viewBox="0 0 200 120"><rect width="200" height="120" fill="#f5f5f4"/>${body}<text x="100" y="16" font-family="sans-serif" font-size="11" text-anchor="middle" fill="#57534e">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** The sample picture as a PNG, for Claude, which does not read SVG. Browser only; null where it cannot be drawn. */
export async function samplePhotoBlob(path: string): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  const img = new Image();
  img.src = samplePhotoUrl(path);
  await img.decode();
  const c = document.createElement('canvas');
  c.width = 400;
  c.height = 240;
  const g = c.getContext('2d');
  if (!g) return null;
  g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok) => c.toBlob((b) => ok(b), 'image/png'));
}
