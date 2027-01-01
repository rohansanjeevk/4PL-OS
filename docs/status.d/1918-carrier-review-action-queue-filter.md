---
section: session-log
---
- Carrier review action queue filter (#1918, part of #564): `filterActions` in `kernel/carrierreview.ts` (open/overdue/carried forward/done/all), filter row and shown count on the agreed-actions list, logic test pinning that open and done partition the actions. The pack keeps every action; no new events.
