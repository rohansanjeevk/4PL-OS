---
section: must-know
---

- **Practice data in browser tests is seeded (#879).** `newBatchSeed(have, n, historyDays)` in `kernel/sim.ts` gives a random seed, or a fixed one when `__PRACTICE_SEED` is set, as `tests/browser/fixtures.ts` does. A new generator of sample data started from a button should take its seed from it. The data still depends on the time of day. To try another set: `PRACTICE_SEED=2 pnpm test:browser`.
