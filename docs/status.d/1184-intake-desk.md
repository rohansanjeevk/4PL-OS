---
section: must-know
---
- #1184 (artifact session): the Intake desk is duty `intake.post` (`agents/intake.ts`, judgement in `intakedesk.ts`).
  No new event type. `OutreachKind` gains `detail`, off for going alone like the others. Staged items may carry
  `extracted.sender` (carrier, client or unknown, from the address's domain; the address is not stored) and
  `extracted.reading.fields[].evidence`; an item without a recognised sender is never posted by the desk. `k.staging`
  shows an item as posted when the log holds the desk's `AGENT_DONE` for it (`agents/intakesettled.ts`); the worker
  must apply `settledStaging` too (#1191). `resolve()` in `intake.ts` takes the time as an optional last argument.
