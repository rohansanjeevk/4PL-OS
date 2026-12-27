// Pins the clock for a test whose sample world depends on the date. The sample shipments (`makePlan`) and the
// simulated world (`World`, anchored on 1 December 2026) move with today's date, so a test that needs, say, a move
// worth making on the ops room's board can pass one week and fail the next. Import this first, before anything that
// reads the time: `import './_clock';`. Time still runs from the pinned moment, so durations measured in a test hold.
//
// It sets the kernel's one clock (`src/kernel/clock.ts`, #1378). Screens and other code outside the kernel still
// read `Date` until they move onto the clock too, so `Date` is pointed at the same clock here.
import { pinClock } from './_pin';

const PINNED = Date.UTC(2026, 11, 20, 8);
pinClock(PINNED);
export const PINNED_AT = PINNED;
