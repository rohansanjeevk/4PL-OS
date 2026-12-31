---
section: session-log
---
- Returns queue filter (#1892, part of #564): `filterReturns` in `kernel/returns.ts` (open/a step overdue/finished/all), filter row and shown count on Returns, logic test pinning the partition and that a finished return with an overdue step stays finished only. No new events; return step rules unchanged.
