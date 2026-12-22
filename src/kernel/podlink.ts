// Delivery links for drivers and the driver's proof on the shipment (#152). The link is made by the Supabase
// function create_pod_link behind the Backend seam (store.ts `pod`), only for a live shipment's delivery leg and
// only in the standalone app with Supabase; the artifact build and practice shipments get none. What the driver
// sent arrives as POD_CAPTURED (server/pod, #135): the receiver's name, the phone's capture time, the server's
// receipt time, the phone's location if shared, and the photo and signature in the private "pod" bucket. A link is
// for one stage of a leg (#827): the pickup, its first milestone, or the delivery, its last; a capture from a pickup
// link carries `stage: 'pickup'`, and one without a stage is a delivery.
import { purgedFields } from './chain';
import { kept, shownText } from './privacy';
import type { KernelEvent, ShipmentState } from './types';

export const LINK_HOURS = { min: 1, max: 168, default: 72 } as const;
export type PodCapture = Extract<KernelEvent, { type: 'POD_CAPTURED' }>;

/** The legs a delivery link can be made for: those whose last milestone is the delivery. The last such leg first. */
export function deliveryLegs(s: ShipmentState): number[] {
  return s.legs.filter((l) => l.milestones[l.milestones.length - 1]?.code === 'DELIVERED').map((l) => l.seq).reverse();
}

/** The legs a pickup link can be made for (#827): those whose first milestone is the pickup. The first such leg first. */
export function pickupLegs(s: ShipmentState): number[] {
  return s.legs.filter((l) => l.milestones[0]?.code === 'PICKED_UP').map((l) => l.seq);
}

export type PodStage = 'pickup' | 'delivery';
export const legsFor = (s: ShipmentState, stage: PodStage) => (stage === 'pickup' ? pickupLegs(s) : deliveryLegs(s));

/** Why a link cannot be offered for this shipment here, or null when it can (for a pickup, a delivery or both). */
export function linkBlocked(s: ShipmentState, o: { hasPod: boolean; workspace: string; canWrite: boolean }): string | null {
  if (!o.hasPod) return 'Delivery links need the standalone app signed in to the team; the Claude artifact cannot make them.';
  if (o.workspace !== 'live' || s.plan.sim || s.events.some((e) => e.type === 'SHIPMENT_CREATED' && e.ws !== 'live')) return 'Delivery links are for live shipments only, not practice ones.';
  if (!o.canWrite) return 'Making a delivery link needs a contributor or admin.';
  if (!deliveryLegs(s).length && !pickupLegs(s).length) return 'No leg of this shipment starts with a pickup or ends in a delivery.';
  return null;
}

export function hoursError(h: number): string | null {
  return Number.isInteger(h) && h >= LINK_HOURS.min && h <= LINK_HOURS.max ? null : `A delivery link lasts between ${LINK_HOURS.min} hour and ${LINK_HOURS.max / 24} days, in whole hours.`;
}

/** The page the driver opens; the token goes after the # so it never reaches a server log. */
export const podUrl = (origin: string, token: string) => `${origin.replace(/\/+$/, '')}/pod.html#t=${token}`;

/** What the driver sent, pickups and deliveries, newest first; personal data purged after its retention period (#392) reads as removed. */
export const podCaptures = (s: ShipmentState): PodCapture[] =>
  s.events
    .filter((e): e is PodCapture => e.type === 'POD_CAPTURED')
    .map((c) => (purgedFields(c).length ? ({ ...c, signedBy: shownText(c.signedBy), geo: kept(c.geo), photo: kept(c.photo) ?? REMOVED_FILE, signature: kept(c.signature) ?? REMOVED_FILE } as PodCapture) : c))
    .sort((a, b) => b.receivedAt - a.receivedAt);
/** what a removed photo or signature reads as: no path to open */
export const REMOVED_FILE = { path: '', sha256: '' };

/** The stage a capture was taken at: a capture with no stage is a delivery (everything before #827). */
export const stageOf = (c: Pick<PodCapture, 'stage'>): PodStage => (c.stage === 'pickup' ? 'pickup' : 'delivery');

/** Proof of delivery only: the captures from delivery links, newest first. */
export const deliveryCaptures = (s: ShipmentState): PodCapture[] => podCaptures(s).filter((c) => stageOf(c) === 'delivery');

/** Each leg with a capture, in leg order, with its newest pickup and newest delivery capture, to show side by side. */
export function capturesByLeg(s: ShipmentState): { legSeq: number; pickup?: PodCapture; delivery?: PodCapture }[] {
  const out = new Map<number, { legSeq: number; pickup?: PodCapture; delivery?: PodCapture }>();
  for (const c of podCaptures(s)) {
    const row = out.get(c.legSeq) ?? { legSeq: c.legSeq };
    const st = stageOf(c);
    if (!row[st]) row[st] = c;
    out.set(c.legSeq, row);
  }
  return [...out.values()].sort((a, b) => a.legSeq - b.legSeq);
}

export const MILESTONE_NOTE: Record<PodCapture['milestone'], string> = {
  recorded: 'The delivery time was recorded from this.',
  known: 'The delivery time was already known, so it was left as it was.',
  queued: 'The delivery time is waiting in the intake queue for a person to match it to this shipment.',
};
export const PICKUP_NOTE: Record<PodCapture['milestone'], string> = {
  recorded: 'The pickup time was recorded from this.',
  known: 'The pickup time was already known, so it was left as it was.',
  queued: 'The pickup time is waiting in the intake queue for a person to match it to this shipment.',
};
/** What happened to the stage's milestone, in plain words. */
export const milestoneNote = (c: Pick<PodCapture, 'stage' | 'milestone'>) => (stageOf(c) === 'pickup' ? PICKUP_NOTE : MILESTONE_NOTE)[c.milestone];

/** The driver's name as the link actor carries it, or the link id. */
export const driverOf = (actor: string) => (actor.startsWith('driver:') ? actor.slice(7) : actor);
