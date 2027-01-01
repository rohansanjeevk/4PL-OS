---
section: session-log
---
- Diesel prices queue filter (#1992, part of #564): `filterDieselWeeks` in `kernel/surcharges.ts` (rose/fell/steady-or-first/all, each week against the previous recorded week), filter row with distinct Queue: accessible names and shown count on the Diesel prices tab, logic test pinning each queue and the partition. No new events; entering, importing and surcharge rules unchanged.
