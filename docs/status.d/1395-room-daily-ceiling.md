---
section: must-know
---
- #1395 (fourth builder): `OPS_LIMITS_SET` gains an optional `perDayInr`, and `Limits` (`kernel/ops.ts`) a required one. **Without it
  the ops room orders nothing alone**, older settings included. `withinLimits` takes a fourth argument and `decisionEvents`'s `alone`
  a `spentInr`: both are `spentAlone(events, now)`. `guardRoom` runs in `put`. In `kernel/exposure.ts` `moneyInr` is always a number;
  `endless`, `boundedInr` and `openMoves` are gone. No migration: the event was admin-only already.
