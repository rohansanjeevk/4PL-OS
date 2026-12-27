---
section: must-know
---
- #1453 (One plan builder): `kernel/oneplan.ts` `PlanInput` takes `waits` (`tenderWaits(loads)`: hours from the first ask to a
  carrier's yes) and `askAheadH`; `planInput` fills `waits` when given `loads`. A choice's `delay` then holds the time a refusal
  may cost as well. `kernel/planyear.ts` puts an order book and a planner into a practice run through `RunOpts.makeWorld`, with
  no change to `kernel/company/`. No event type, seam or `KernelApi` change.
