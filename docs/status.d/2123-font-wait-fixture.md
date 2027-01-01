---
section: session-log
---
- #2123 (Muse): fix for red main from #2165 — `tests/browser/fixtures.ts` `open()` waits for the idle font
  stylesheet request, so outside-request counting in placefind/lanemap/livemap/maps/setupcrew/mapflows
  starts after it; no assertion loosened.
