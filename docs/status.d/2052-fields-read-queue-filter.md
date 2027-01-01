---
section: session-log
---
- Fields read queue filter (#2052, part of #564): `filterReadFields` in `kernel/docread.ts` (needs attention / unsure / Claude disagrees / sure / all, by the confidence against `SURE` and check verdict each row states), filter row with distinct Queue: accessible names and shown count over the read fields, logic test pinning the partition and the exactly-`SURE` boundary. The filter changes only which fields are shown; confirming unchanged. No new events.
