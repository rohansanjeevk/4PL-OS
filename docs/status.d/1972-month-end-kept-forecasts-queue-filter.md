---
section: session-log
---
- Month-end kept-forecasts queue filter (#1972, part of #564): `filterKeptForecasts` in `kernel/monthend.ts` (missed a range/inside every range/month not over/all kept), filter row with distinct Queue: accessible names and shown count on the Forecasts kept table, logic test pinning the partition. No new events; keeping, scoring and forecast rules unchanged.
