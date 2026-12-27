---
section: must-know
---
- #1474 (fourth builder): `pnpm check limitsyear` runs whole practice years with every agent that may spend acting alone, and compares
  every 24 hours with the worst day, action by action, with a receipt for each. **Run it again after a change to a limit, a gate, a
  receipt or the practice year's runner**; `limitsyeartest` is the short version in `pnpm test`. A new way to spend alone needs a line
  in `auditYear` (`tests/logic/_limitsyear.ts`), which says so when it meets one. The carrier desk, the autopilot and the ops room are
  put beside the runner there; when the runner has them itself (#1471, #1444), take them out of that file.
- #1396: `guardAutopilot` judges the tenders of one document one after another, each counting those before it.
