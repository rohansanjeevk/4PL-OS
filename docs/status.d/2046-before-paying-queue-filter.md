---
section: session-log
---
- Before paying invoice queue filter (#2046, part of #564): `filterPayRows` in `kernel/beforepaying.ts` (needs attention / past due / due within a week / due later / no due date / all, by the outcome and due day each row states), filter row with distinct Queue: accessible names and shown count over the waiting invoices, logic test pinning the partition and the decided exclusion. The filter changes only which rows are shown; checking and approving unchanged. No new events.
