---
section: must-know
---
- #1479 (One plan builder): `tenderWaits` in `kernel/oneplan.ts` takes `now` and when each load was booked, and returns
  `{ by, book }`; `Choice.slipH` is the time a load may lose finding carriers. `kernel/planahead.ts` (orders expected, which loads
  to hold) is used only by the practice year's comparison, because it did not help. No event type, seam or `KernelApi` change.
