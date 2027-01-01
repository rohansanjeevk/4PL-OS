---
section: session-log
---
- Marketplace lane-request queue filter (#2056, part of #564): `filterMarketRequests` in `kernel/marketplace.ts` (needs attention / open / with live quotes / finished / all, by the closed/awarded state each card states and the live-provider count from `compare`), filter row with distinct Queue: accessible names and shown count over “Your lane requests”, logic test pinning the open/finished partition and the awarded-needs-no-attention case. The filter changes only which requests are shown; posting, quoting, closing and practice awards unchanged. No new events.
