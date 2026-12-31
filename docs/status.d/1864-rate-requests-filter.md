---
section: session-log
---
- Rate-request queue filter (#1864, part of #564): `filterRateRequests` in `kernel/raterequest.ts` (waiting/answered/paused/all, reusing `weekOf`/`weekSummary`), filter row and shown count on Rate requests, logic test pinning the partition. No new events; link and sending rules unchanged.
