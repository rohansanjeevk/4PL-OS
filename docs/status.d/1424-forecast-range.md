---
section: session-log
---
- #1424 (artifact session): `forecast()` in `kernel/mforecast.ts` widens a range that lay wholly to one side of its forecast
  so that it reaches it. Targets follow. `Forecast` gains optional `lean`, put in words by `leanText()`; show it wherever
  such a forecast is shown. No event, seam or `KernelApi` change. Found in the quality pass of 27 December.
