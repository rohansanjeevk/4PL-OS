---
section: must-know
---
- #1209 (artifact session): `aloneErrors` and `proposalWaits` in `kernel/bookingagent.ts` now need the loads and shipments too, since booking alone
  also has to be earned (`bookingStanding`, by `judge` in `autonomy.ts`). `guardAutopilot` in `put` refuses a `TENDER_SENT` or `LOAD_BOOKED` signed
  `system` outside those limits. `planLoad` with autopilot no longer sends the first tenders itself; the next tick does, if allowed.
