---
section: session-log
---
- Carrier desk bookings-to-decide queue filter (#2058, part of #564): `filterWaitingBookings` in `kernel/bookingagent.ts` (needs attention / planned late / no carrier on a leg / ready and on time / all waiting, by the planned/required dates and per-leg options each card states), filter row with distinct Queue: accessible names and shown count over “To decide”, logic test pinning the attention/ready partition and the exactly-on-time case. The filter changes only which bookings are shown; proposing, approving, refusing and booking alone unchanged, still simulated in the sandbox. No new events.
