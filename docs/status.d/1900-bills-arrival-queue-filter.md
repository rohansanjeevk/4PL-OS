---
section: session-log
---
- Bills at arrival queue filter (#1900, part of #564): `filterArrivalBills` in `kernel/etrade.ts` (waiting/not surrendered/no bill recorded/clear/all), filter row and shown count on Bills at arrival, logic test pinning that waiting and clear partition the arrivals. No new events; bill and demurrage rules unchanged.
