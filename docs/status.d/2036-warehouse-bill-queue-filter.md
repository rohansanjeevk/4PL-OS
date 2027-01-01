---
section: session-log
---
- Warehouse bill lines queue filter (#2036, part of #564): `filterBillLines` in `kernel/wms.ts` (storage / handling / tasks / minimum top-up / all, by the kind each line states), filter row with distinct Queue: accessible names and shown count over the bill table in Warehouse and the portal, total unchanged, logic test pinning the partition. No new events; billing, rates, minimum and approval unchanged.
