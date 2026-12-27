---
section: must-know
---
- #1475 (One plan builder): `watchTask(name, args, onStep)` in `kernel/workers.ts` runs a background task that reports as it goes and
  can be stopped (`stop()`, which ends its worker; the promise then fails with `STOPPED`). The task gets the reporting function
  after its arguments. `solveBook` takes `onStep`. `planInput` now counts space held for loads approved and not yet booked, and reads
  carriers' recent refusals. New task `planChange` (`kernel/planchange.ts`). No event type, seam or `KernelApi` change.
