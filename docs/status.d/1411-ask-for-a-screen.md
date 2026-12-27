---
section: must-know
---
- #1411 (artifact session): two new events in `views.ts`, `PAGE_KEPT` and `PAGE_REMOVED` (family `workspace`, contributor), written with
  `k.record`; whose page it is comes from the event's actor. `kernel/pages/`: `spec.ts` (the parts, `readPage`), `rules.ts`, `claude.ts`,
  `fill.ts` (the only place a page gets a number), `used.ts` (what the question said that the page does not use: **a new rule needs its
  words there**, or the page says they were not understood). `parseQuestion` reads "yesterday" as a period. A new kind of part is added in `spec.ts` and `fill.ts` and drawn in
  `ui/pages/PageBlocks.tsx`. `useNeedCounts` in `PathHome.tsx` is exported. No seam or `KernelApi` change.
