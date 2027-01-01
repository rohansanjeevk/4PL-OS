---
section: session-log
---
- Supplier risk concentration queue filter (#1906, part of #564): `filterConcentration` in `kernel/suppliers.ts` (one tier 1 supplier/chokepoint behind every tier 1/tier 1 all in one country/all), filter row and shown count on Supplier risk, logic test pinning that an item can sit in more than one queue. No new events; supplier map, disruption and concentration rules unchanged.
