---
section: session-log
---
- Lane SLA overrides queue filter (#2010, part of #564): `filterLaneOverrides` in `kernel/sla.ts` (sets customs/drift/grace/every value/all by the override values each row states), filter row with distinct Queue: accessible names and shown count over the Lane overrides list, logic test pinning the queues. No new events; thresholds, saving and removing unchanged.
