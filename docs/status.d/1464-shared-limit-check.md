---
section: must-know
---
- #1464 part 3: `guardShared` returns what a document adds to what agents spent alone, and `put` stamps a live document that holds such a step with `aloneInr` (`stampShared`, one part of a split batch). Once `20270101090000_shared_limit_check.sql` is applied, the database refuses a live document with a step taken alone and no stamp, and adds the stamps up against the team's limit. Anything new that writes a step taken alone on live, the scheduled worker included (#1191), must stamp it. `alone` in `sharedlimit.ts` and `alone_step` in that migration name the same steps (`sharedstamptest` checks).
