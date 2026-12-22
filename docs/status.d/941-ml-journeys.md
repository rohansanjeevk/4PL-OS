---
section: must-know
---
- #941 (artifact session): the ML bench seam `kernel/mlengine.ts` gains `series` (worker task `mlSeries`, `kernel/work/mlseries.ts`: weekly values that may have gaps). `kernel/mlrate.ts` reads prices only through `ownindex.ts`; `kernel/mlcarrier.ts` counts legs with the new `legOnTime` in `sla.ts`, which the scorecard and the Analytics dashboard now use too. `WatchRecipe` gains `{ q: 'rate', of }`. New `KernelApi` member `addPracticePrices` (sandbox only, `kernel/mlratepractice.ts`). New measures `RATE_MISS` and `SHARE_MISS` in `metrics.ts` (they score a forecast, so are not in the catalogue). No new event type or migration.
