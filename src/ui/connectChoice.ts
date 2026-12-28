import type { Holds } from '@/kernel/datafeeds';

let pending: Holds | undefined;
const changes = new EventTarget();

/** Carry one requested file kind to Connect your data, whether it is open already or opens next. */
export function requestConnectChoice(holds: Holds) {
  pending = holds;
  changes.dispatchEvent(new Event('choice'));
}

export function takeConnectChoice(): Holds | undefined {
  const choice = pending;
  pending = undefined;
  return choice;
}

export function onConnectChoice(take: () => void): () => void {
  changes.addEventListener('choice', take);
  return () => changes.removeEventListener('choice', take);
}
