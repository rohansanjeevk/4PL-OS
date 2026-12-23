---
section: session-log
---
- **2026-12-24 · Muse** – #1304 audit-breaking: `sheetNum` reads a parenthesised number as negative, so a
  credit note written that way offsets the original in the prospect audit; reproducing test in
  `tests/logic/prospecttest.ts`. Simulated data only. Not run locally; CI is the test run.
