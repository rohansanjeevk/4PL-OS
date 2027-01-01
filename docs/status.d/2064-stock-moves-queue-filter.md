---
section: session-log
---
- Stock moves weighed-by-cost queue filter (#2064, part of #564): `filterItemPlans` in `kernel/transfercost.ts` (needs attention / move suggested / an option not costed / doing nothing cheapest / all items at risk, by the same action and not-costed facts each item states), filter row with distinct Queue: accessible names and shown count over the comparison, logic test pinning the move/nothing partition and the both-at-once case. The filter changes only which items are shown; weighing, costs and suggestions unchanged. No new events.
