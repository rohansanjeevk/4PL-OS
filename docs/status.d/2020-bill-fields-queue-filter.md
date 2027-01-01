---
section: session-log
---
- Bill of lading fields queue filter (#2020, part of #564): `filterBillFields` in `kernel/etrade.ts` (missing/held/all by the value each field states, null is missing), filter row with distinct Queue: accessible names and shown count over the fields list on draft and issued bills, logic test pinning the partition. No new events; drafting, issuing, transfer and surrender unchanged.
