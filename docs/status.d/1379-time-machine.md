---
section: must-know
---
- #1379 (third builder, time machine): new module `src/kernel/timemachine.ts` (`openPast`, `backToNow`, `viewAt`,
  `viewNow`, `useViewAt`). While a past moment is open the kernel keeps only events with `recordedAt` up to it, its
  `now` is that moment, `canWrite` is false, the simulator does not tick, and `put` refuses every write. A kernel read
  that needs "the time the screens stand at" uses `tm.viewNow()`, not `clock.now()`. New `KernelApi` member `logNow()`:
  the whole log and archive of this workspace as known now, whatever the past view shows. `put` also refuses an
  Evolution (shared) event while the clock is set. New export `isShared(type)` in `work.ts`.
