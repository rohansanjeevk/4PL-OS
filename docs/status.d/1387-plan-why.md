---
section: must-know
---
- #1387 (One plan builder): new events `PLAN_WISH_KEPT`, `PLAN_WISH_DROPPED` and `PLAN_RULE_SET` (`kernel/planwhyevents.ts`,
  family `orders`). `PLAN_RULE_SET` is admin only in the page (`ADMIN_ONLY_AWAITING_DB`); **the database rule needs a
  migration from the code session**. `PlanInput.wishes` are rules of the one plan's model; `runPlan` and `anyPlan` in
  `kernel/oneplan.ts` re-solve part of a plan and test whether any plan exists. Worker tasks `planWish` and `planClash`.
  `ai.ts` gains `readPlanQuestion`.
