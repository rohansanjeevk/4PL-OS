---
section: session-log
---
- #1471 steps 2 and 3, #1444 (agent team): `tenderEvent` takes the time, `bookingEvents` leaves the carrier's answer to the
  caller's world when asked (`carrierAnswers`), and the practice year runs the Carrier desk in the agents' ways as the page
  does, with `guardBooking`, `guardNegotiation` and `guardAutopilot` in the runner's `put`. The runner keeps its own
  projections until the log or the time moves on. Log, refusals and decisions for seeds 3 and 7, all four ways, quiet
  and ordinary worlds, 60 days, are identical with the kept projections on and off (`pnpm check companyrunhash` with
  `KEEP=0`, and a unit test with `keep: false`). Measured on the test machine, seed 7, ordinary world, 16 shipments a week: 365 days with the agents took
  2,098 s (34,310 events); 180 days 606 s under the profiler; 60 days 15 s with or without the kept projections. Not under 90 s. What is in the
  way is the agents' gate and duties, which work the whole log out again after every write: in a 180-day profile
  `bookOf` (`projectAgents`) took about 240 s of 606, `recordRun`'s outcome pass about 125 s (the lead desk's `outcome`
  filters the whole log for each done proposal without an outcome, every step), drafts and proposals about 65 s, and
  `guardAgents` about 67 s. The runner's own projections were under 5%, the world's `step` about 5%. Fixing it means
  incremental projections in `agents/gate.ts`, `agents/book.ts` and the duties, which this team does not change.
