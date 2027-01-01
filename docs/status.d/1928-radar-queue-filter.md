---
section: session-log
---
- Radar disruption queue filter (#1928, part of #564): `filterIncidents` in `kernel/radar.ts` (needs attention/critical/no carrier word yet/would go late/none of ours/all), filter row and shown count on the disruption list, logic test pinning that needs attention is the union of the critical, unadvised and newly-late queues. No new events; sensing, severity and client-contact rules unchanged.
