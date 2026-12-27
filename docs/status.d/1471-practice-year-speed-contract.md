---
section: must-know
---
- #1471 and #1444 (agent team): `tenderEvent(load, legSeq, r, actor, source?, now?)` takes the time as an optional last
  argument (default `clock.now()`), for the event and `expiresAt`. `BookingCtx` has an optional `carrierAnswers: 'outside'`:
  set by the caller, never read from a document, it makes `bookingEvents` send the tender without the simulated carrier's
  acceptance, and `guardBooking` compares against the same. Left out, as everywhere in the app, nothing changes. In the
  practice year a Carrier desk booking (`AGENT_BOOKING_MADE`) is a tender sent; the carrier's yes is its `TENDER_RESPONSE`.
  `RunOpts.keep: false` makes the runner work every projection out again (for the equality test only).
