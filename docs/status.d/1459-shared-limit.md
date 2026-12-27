---
section: must-know
---
- #1459 (fourth builder): **new event** `AGENT_SHARED_LIMIT_SET {perDayInr}` (admin only, in `ADMIN_ONLY_AWAITING_DB` until #1464), read
  by `kernel/sharedlimit.ts`. Nothing that spends goes ahead alone until it is set, so **a test or a script in which an agent spends
  alone needs one first** (`tests/logic/_shared.ts` `sharedAt`). `withinLimits` takes a required fifth argument and
  `decisionEvents`'s `alone` a required `sharedLeftInr`: what is left of it (`sharedLeft`). `guardShared` runs in `put` after the
  gates; the kernel's three lists of pending writes are one, `held`. A new agent that spends needs a part in `sharedParts`. On live it
  is off by `SHARED_ON_LIVE` until the migration of #1464 is applied.
- The rows of diesel, market, toll and tariff sheets are read in `kernel/sheetreads.ts` (moved, unchanged), so that `sheets.ts` stays off
  the first screen. Do not import `sheets.ts` from a module that loads at the start.
