// One clock for the whole app (#1378). The kernel reads the time only from here: `now()` is the real time, or a
// time the clock has been set to, running on from there or standing still. Going back to an earlier day (#1379)
// and moving a private copy forward (#1380) both rest on it, and so do tests whose sample world follows the date.
//
// The live workspace always runs on the real clock. Setting the clock there is refused, entering the live
// workspace puts the real clock back, and the kernel refuses a write on live while the clock is set
// (`liveClockRefusal`). An event's `recordedAt` comes from this clock, so on live it is always the true time.
//
// `tests/logic/clockguardtest.ts` fails when `Date.now()` or a bare `new Date()` appears in `src/kernel` outside
// this file: use `now()` here, or `new Date(now())`.

/** The real clock, taken once when this module loads. A test or browser fixture that swaps `Date` before the app
 *  loads (Playwright's clock, `tests/logic/_clock.ts`) is still the real clock to this module. */
const RealDate = globalThis.Date;
const realNow = (): number => RealDate.now();

export type Clock = { set: false } | { set: true; at: number; running: boolean };

let pinned: { at: number; since: number; running: boolean } | null = null;
let live = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

/** Why the clock cannot be set, or a write made: the live workspace runs on the real clock only. */
export class ClockRefused extends Error {
  constructor(message = 'The live workspace always runs on the real clock: the time cannot be set there.') {
    super(message);
    this.name = 'ClockRefused';
  }
}

/** The time now, in milliseconds since 1970: the real time, or the time the clock has been set to. */
export function now(): number {
  if (!pinned) return realNow();
  return pinned.running ? pinned.at + (realNow() - pinned.since) : pinned.at;
}

/** The real time, whatever the clock is set to. Only for saying how far the set clock is from today. */
export const realTime = realNow;

/** Set the clock to `at`. It runs on from there unless `running` is false. Refused on the live workspace. */
export function setClock(at: number, opts: { running?: boolean } = {}): void {
  if (live) throw new ClockRefused();
  if (!Number.isFinite(at)) throw new RangeError('The clock can only be set to a real date and time.');
  pinned = { at, since: realNow(), running: opts.running ?? true };
  tell();
}

/** Put the real clock back. */
export function resetClock(): void {
  if (!pinned) return;
  pinned = null;
  tell();
}

/** Whether the clock is set, and to what (`at` is the moment it was set to, not the time now). */
export function clockState(): Clock {
  return pinned ? { set: true, at: pinned.at, running: pinned.running } : { set: false };
}

/** Called by the kernel when the page enters a workspace. Entering live puts the real clock back. */
export function clockWorkspace(ws: 'live' | 'sandbox'): void {
  live = ws === 'live';
  if (live) resetClock();
}

/** Why a write on this workspace must be refused because of the clock, or null. Checked in the kernel's `put`. */
export function liveClockRefusal(ws: 'live' | 'sandbox'): string | null {
  return ws === 'live' && pinned ? 'The clock is set, and the live workspace records only the real time. Put the real clock back first.' : null;
}

/** Hear when the clock is set or put back. Returns the function that stops listening. */
export function onClock(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}
