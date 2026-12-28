// The first things to do for somebody new (#1624), one press each: asked for on the welcome, in the command palette or on an
// empty screen, and carried out by Doors.tsx, which loads when one is asked for.
import { useSyncExternalStore } from 'react';

export type DoorId = 'invoices' | 'late' | 'plan' | 'tower' | 'bills';
export const DOORS: Record<DoorId, { label: string; about: string; find: string }> = {
  invoices: { label: 'Check freight invoices for mistakes', about: 'A finished report on a made-up company’s bills: what was charged above the agreed rate, or twice.', find: 'check invoice invoices freight bill bills carrier overcharge overcharged mistake audit sample' },
  late: { label: 'See a late shipment and when it could arrive', about: 'One practice shipment, where it is, and twenty equally likely arrivals.', find: 'late delay delayed shipment arrival arrive eta when' },
  plan: { label: 'Watch agents work out a recovery plan', about: 'They price the ways out of a delay in front of you. You decide.', find: 'agent agents plan recovery recover ai ops room disruption' },
  tower: { label: 'Look around the whole app', about: 'The Tower, with about 100 practice shipments on their way.', find: 'tower look around tour start demo overview' },
  bills: { label: 'Load practice carrier invoices', about: 'Practice shipments, rates and carrier bills, checked against each other.', find: 'practice invoices load simulate carrier bills' },
};
let open: DoorId | null = null;
let landed = false;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());
const listen = (f: () => void) => (subs.add(f), () => subs.delete(f));
export const openDoor = (id: DoorId | null) => {
  open = id;
  landed = false;
  tell();
};
/** The work is done and the thing itself is on the screen: what is left is a word on what it shows. */
export const doorLanded = () => {
  landed = true;
  tell();
};
export const useDoor = () => useSyncExternalStore(listen, () => open);
export const useLanded = () => useSyncExternalStore(listen, () => landed);
/** Whether what somebody typed asks for this: every word but the small ones is one of its own. */
export function asksFor(id: DoorId, typed: string): boolean {
  const small = /^(a|an|the|my|our|for|of|in|on|to|is|are|me|and|please|how|do|i|can|you|want|could|will|it|there|any)$/;
  const words = typed.toLowerCase().match(/[a-z]+/g)?.filter((w) => !small.test(w)) ?? [];
  const mine = DOORS[id].find.split(' ');
  return words.some((w) => w.length > 2) && words.every((w) => mine.some((m) => m === w || (w.length > 2 && m.startsWith(w))));
}
