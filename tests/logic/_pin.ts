// Sets the kernel's one clock for tests and points `Date` at it (#1378). No side effect on import: see `_clock.ts`
// (a pinned 20 December 2026) and `_clockenv.ts` (any date, for the whole suite).
import { now, setClock } from '../../src/kernel/clock';

const Real = Date;
let patched = false;

/** Set the one clock to `at`, running on from there, and point `Date` at it. */
export function pinClock(at: number) {
  setClock(at);
  if (patched) return;
  patched = true;
  class ClockDate extends Real {
    constructor(...a: ConstructorParameters<typeof Date> | []) {
      if (a.length) super(...(a as ConstructorParameters<typeof Date>));
      else super(now());
    }
    static now() {
      return now();
    }
  }
  globalThis.Date = ClockDate as DateConstructor;
}
