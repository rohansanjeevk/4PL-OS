---
section: must-know
---
- #1404 (artifact session): `kernel/predscore.ts` scores what the log says the app predicted. It never adds rows together and
  never reads `active()` settings. A new kind needs a recorded claim, or a rule that depends only on events recorded by then:
  `tests/logic/predscoretest.ts` cuts the log and compares. `heldUp` and `SAID_DEFINITIONS` in `metrics.ts` are its figures.
  No event, seam or `KernelApi` change. Two events that would close the gaps are designed on the issue, not built.
