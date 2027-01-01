---
section: session-log
---
- Portal forecast lines queue filter (#1986, part of #564): `filterPortalLines` in `kernel/demand.ts` (waiting/decided/no proposal/all), filter row with distinct Queue: accessible names and shown count on the client portal demand forecast panel, logic test pinning the partition and the decided-then-waiting boundary. No new events; sharing and proposal rules unchanged.
