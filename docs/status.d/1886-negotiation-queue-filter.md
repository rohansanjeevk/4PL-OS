---
section: session-log
---
- Counter-offers queue filter (#1886, part of #564): `filterNegotiations` in `kernel/negotiation.ts` (needs a person/open/settled/stopped/ended/all, same status each talk shows), filter row, shown count and empty-queue message on Counter-offers, logic test pinning the queues against the record counts, browser spec updated to the filter. No new events; limits, gate and award rules unchanged.
