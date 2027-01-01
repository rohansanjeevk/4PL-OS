---
section: session-log
---
- #2123 (Muse): every practice reader seam in `kernel/sources.ts` loads on demand through `load()`, like
  `practiceEdi`; first screen 1,544 KB → 1,462 KB in a local artifact build, pinned in `firstscreentest`.
  `runPracticeReader`, `runConnectPractice` and `roadPracticeView` are async now.
