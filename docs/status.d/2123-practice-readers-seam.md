---
section: must-know
---
- #2123 (Muse): all the practice reader seams in `kernel/sources.ts` load on demand, not only
  `practiceEdi`. Other builders: `await sources.practiceSap.load()` (and likewise `practiceAir`,
  `practiceRail`, `practiceNetSuite`, `practiceGst`, `practiceRfid`, `practiceRoadDocuments`,
  `practiceRoadTracking`, `practiceOndcSearch`, `practiceOndcStatus`, `practiceTive`, `practiceOtm`,
  `practiceProject44`, `practiceUlip`, `practiceOverhaul`, `practiceSapTm`, `practiceFourKites`,
  `practiceDynamics`, `practiceZoho` and `tally`), then call the module's own exports on what it
  returns; the `enabled: false` / `live: false` flags stay on the seam itself. Do not import a
  practice reader module statically from anything the entry reaches, or it comes back into the first
  screen — `tests/logic/firstscreentest.ts` fails if one does. The old synchronous
  `sources.practiceSap.sample/orders/...` seams are gone, and `runPracticeReader`,
  `runConnectPractice` and `roadPracticeView` return promises now.
