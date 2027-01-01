---
section: session-log
---
- My work open-with-me queue filter (#2062, part of #564): `filterMyWork` in `kernel/work.ts` (needs attention / past the clock / due within 2 hours / not yet acknowledged / due later / all open with me, by the same `dueAt` clock and boundaries the header counts use, which now count through the same queues), filter row with distinct Queue: accessible names and shown count over “Open with me”, logic test pinning the past/due-soon/later partition, the exactly-now and exactly-2-hours edges and header agreement. The filter changes only which exceptions are shown; assignment, acknowledging and the team queue unchanged. No new events.
