---
section: session-log
---
- Customs papers import queue filter (#2050, part of #564): `filterReadyRows` in `kernel/customsready.ts` (needs attention / no papers yet / asked, waiting / ready / all, by the ready, gap-kind and waiting facts each row states), filter row with distinct Queue: accessible names and shown count over the import list, logic test pinning the partition and the optional-gap meaning. The filter changes only which imports are shown; asking unchanged. No new events.
