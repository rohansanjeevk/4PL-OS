---
section: session-log
---
- Freight budget queue filter (#1936, part of #564): `filterBudgetMonths` in `kernel/budget.ts` (needs attention/over/under or on/nothing invoiced yet/no budget/all), filter row and shown count on the month list, logic test pinning that the queues partition the months. No new events; budget and forecast rules unchanged.
