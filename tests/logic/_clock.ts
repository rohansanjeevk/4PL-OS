// Pins the clock for a test whose sample world depends on the date. The sample shipments (`makePlan`) and the
// simulated world (`World`, anchored on 1 December 2026) move with today's date, so a test that needs, say, a move
// worth making on the ops room's board can pass one week and fail the next. Import this first, before anything that
// reads the time: `import './_clock';`. Time still runs from the pinned moment, so durations measured in a test hold.
const PINNED = Date.UTC(2026, 11, 20, 8);
const Real = Date;
const offset = PINNED - Real.now();
class PinnedDate extends Real {
  constructor(...a: ConstructorParameters<typeof Date> | []) {
    if (a.length) super(...(a as ConstructorParameters<typeof Date>));
    else super(Real.now() + offset);
  }
  static now() {
    return Real.now() + offset;
  }
}
globalThis.Date = PinnedDate as DateConstructor;
export const PINNED_AT = PINNED;
