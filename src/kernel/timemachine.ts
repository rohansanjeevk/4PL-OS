// The time machine (#1379): open the app as it stood at an earlier moment. Every screen is worked out from the event
// log, so the log already holds every past day: the past view keeps the events *recorded* up to that moment
// (`recordedAt`, what the team knew then, not `occurredAt`) and evaluates everything at that moment.
//
// It is a read-only view, not a set clock. The live workspace never runs on a set clock (#1378), and the past view
// works on live too, so it is a separate moment: the kernel filters the log by it, its `now` reads it, and `put`
// refuses every write while it is open (`pastRefusal`). Nothing in the past can be changed.
import { useSyncExternalStore } from 'react';
import * as clock from './clock';
import { project } from './projector';
import type { KernelEvent, ShipmentState } from './types';
import { isShared } from './work';

let at: number | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

/** The moment the app is looking at, or null for now. */
export const viewAt = (): number | null => at;

/** The time the screens are evaluated at: the past moment when one is open, else the clock. */
export const viewNow = (): number => at ?? clock.now();

/** Open the app as it stood at `t`. A moment after now is refused: the past view never makes up a future. */
export function openPast(t: number): void {
  if (!Number.isFinite(t)) throw new RangeError('The past view needs a real date and time.');
  if (t >= clock.now()) throw new RangeError('That moment has not happened yet. Pick an earlier one.');
  at = Math.floor(t);
  tell();
}

/** Back to now. */
export function backToNow(): void {
  if (at === null) return;
  at = null;
  tell();
}

/** Hear when the past view opens, moves or closes. Returns the function that stops listening. */
export function onViewAt(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** The past moment, as React state. */
export const useViewAt = (): number | null => useSyncExternalStore(onViewAt, viewAt, viewAt);

/** Why a write must be refused because the past is open, or null. Checked first in the kernel's `put`. */
export function pastRefusal(): string | null {
  return at === null ? null : 'You are looking at an earlier day. Nothing can be changed there: go back to now first.';
}

/** Why a document must be refused because the clock is set, or null. Evolution's events are seen in both
 *  workspaces, so one written on a set clock would put a made-up time into live's log. */
export function sharedClockRefusal(events: readonly { type?: string }[]): string | null {
  if (!clock.clockState().set) return null;
  return events.some((e) => e?.type && isShared(e.type)) ? 'The clock is set, and this change is seen in the live workspace too. Put the real clock back first.' : null;
}

/** The events the team had recorded by `t` (all of them when `t` is null). The log is in `recordedAt` order. */
export function asOf<E extends { recordedAt: number }>(events: E[], t: number | null): E[] {
  if (t === null) return events;
  let n = events.length;
  while (n > 0 && events[n - 1].recordedAt > t) n--;
  // `flatten` keeps the log sorted, but a list from anywhere else may not be
  for (let i = 0; i < n; i++) if (events[i].recordedAt > t) return events.filter((e) => e.recordedAt <= t);
  return n === events.length ? events : events.slice(0, n);
}

/** Every distinct moment something was recorded, oldest first: the stops when stepping from event to event. */
export function moments(events: readonly { recordedAt: number }[]): number[] {
  const s = new Set<number>();
  for (const e of events) if (Number.isFinite(e.recordedAt)) s.add(e.recordedAt);
  return [...s].sort((a, b) => a - b);
}

/** The moment before (`-1`) or after (`1`) `t` at which something was recorded, or null when there is none. */
export function step(stops: readonly number[], t: number, dir: -1 | 1): number | null {
  let lo = 0,
    hi = stops.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stops[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  // lo is the first stop at or after t
  if (dir < 0) return lo > 0 ? stops[lo - 1] : null;
  const i = lo < stops.length && stops[lo] === t ? lo + 1 : lo;
  return i < stops.length ? stops[i] : null;
}

/** One shipment as the team knew it at `t`, beside what is known now. `then` is absent when it was not yet known. */
export function thenAndNow(events: KernelEvent[], shipmentId: string, t: number): { then?: ShipmentState; now?: ShipmentState } {
  const mine = events.filter((e) => e.shipmentId === shipmentId);
  return { then: project(mine, t, t).get(shipmentId), now: project(mine, clock.now()).get(shipmentId) };
}

/** Shipments that were open at `t` but have since been moved to the archive: the past view's live screens do not
 *  show them (the archive is read for analytics only), so the bar says how many. */
export function archivedOpenAt(archiveEvents: KernelEvent[], t: number): number {
  let n = 0;
  for (const s of project(archiveEvents, t, t).values()) if (s.status !== 'Delivered') n++;
  return n;
}
