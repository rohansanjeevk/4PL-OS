---
section: must-know
---
- #1386 (One plan builder): `kernel/oneplan.ts` chooses loads, routes, carriers and dates together (`planInput` →
  `buildBook` → `solveBook`, or `runTask('onePlan', built, …)`); `ruleBreaks` checks any plan against the hard rules.
  `kernel/optimise.ts` gains `Mip` and `solveMip` (a mixed-integer model built in code, with a start, a time limit and a
  proven bound); `solve` is unchanged. `KernelApi.planLoad` takes an optional `startAt` (a start later than the orders'
  ready time). New tab `oneplan` under Orders. No new event type. Practice lanes and stores have ids starting `PLAN-`.
