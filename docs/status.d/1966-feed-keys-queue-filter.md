---
section: session-log
---
- Feed keys queue filter (#1966, part of #564): `filterFeedKeys` in `kernel/feedkeys.ts` (working/expiring soon/never used/expired/revoked/all), filter row with distinct accessible names and shown count on the Feed keys list, logic test pinning the state partition and the working-only queues. No new events; key making, showing once and revoking unchanged.
