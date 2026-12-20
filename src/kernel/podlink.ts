// Delivery links for drivers and the driver's proof on the shipment (#152). The link is made by the Supabase
// function create_pod_link behind the Backend seam (store.ts `pod`), only for a live shipment's delivery leg and
// only in the standalone app with Supabase; the artifact build and practice shipments get none. What the driver
// sent arrives as POD_CAPTURED (server/pod, #135): the receiver's name, the phone's capture time, the server's
// receipt time, the phone's location if shared, and the photo and signature in the private "pod" bucket.
import { purgedFields } from './chain';
import { kept, shownText } from './privacy';
import type { KernelEvent, ShipmentState } from './types';

export const LINK_HOURS = { min: 1, max: 168, default: 72 } as const;
export type PodCapture = Extract<KernelEvent, { type: 'POD_CAPTURED' }>;

/** The legs a delivery link can be made for: those whose last milestone is the delivery. The last such leg first. */
export function deliveryLegs(s: ShipmentState): number[] {
  return s.legs.filter((l) => l.milestones[l.milestones.length - 1]?.code === 'DELIVERED').map((l) => l.seq).reverse();
}

/** Why a link cannot be offered for this shipment here, or null when it can. */
export function linkBlocked(s: ShipmentState, o: { hasPod: boolean; workspace: string; canWrite: boolean }): string | null {
  if (!o.hasPod) return 'Delivery links need the standalone app signed in to the team; the Claude artifact cannot make them.';
  if (o.workspace !== 'live' || s.plan.sim || s.events.some((e) => e.type === 'SHIPMENT_CREATED' && e.ws !== 'live')) return 'Delivery links are for live shipments only, not practice ones.';
  if (!o.canWrite) return 'Making a delivery link needs a contributor or admin.';
  if (!deliveryLegs(s).length) return 'No leg of this shipment ends in a delivery.';
  return null;
}

export function hoursError(h: number): string | null {
  return Number.isInteger(h) && h >= LINK_HOURS.min && h <= LINK_HOURS.max ? null : `A delivery link lasts between ${LINK_HOURS.min} hour and ${LINK_HOURS.max / 24} days, in whole hours.`;
}

/** The page the driver opens; the token goes after the # so it never reaches a server log. */
export const podUrl = (origin: string, token: string) => `${origin.replace(/\/+$/, '')}/pod.html#t=${token}`;

/** What the driver sent, newest first. */
/** The delivery captures, newest first; personal data purged after its retention period (#392) reads as removed. */
export const podCaptures = (s: ShipmentState): PodCapture[] =>
  s.events
    .filter((e): e is PodCapture => e.type === 'POD_CAPTURED')
    .map((c) => (purgedFields(c).length ? ({ ...c, signedBy: shownText(c.signedBy), geo: kept(c.geo), photo: kept(c.photo) ?? REMOVED_FILE, signature: kept(c.signature) ?? REMOVED_FILE } as PodCapture) : c))
    .sort((a, b) => b.receivedAt - a.receivedAt);
/** what a removed photo or signature reads as: no path to open */
export const REMOVED_FILE = { path: '', sha256: '' };

export const MILESTONE_NOTE: Record<PodCapture['milestone'], string> = {
  recorded: 'The delivery time was recorded from this.',
  known: 'The delivery time was already known, so it was left as it was.',
  queued: 'The delivery time is waiting in the intake queue for a person to match it to this shipment.',
};

/** The driver's name as the link actor carries it, or the link id. */
export const driverOf = (actor: string) => (actor.startsWith('driver:') ? actor.slice(7) : actor);
