---
section: must-know
---
- #1228 (artifact session): the simulator also writes `DOC_ATTACHED` (`source: 'sim'`) for imports still on their way, from `kernel/practicepapers.ts`, through `simGenerate`, `simScale` and the tick in `kernel.tsx`. `dueEvents` is unchanged. A planted difference (about 8% of imports) raises the ordinary document exception. `kernel/importleg.ts` is the one reading of which leg is the import. In `customsready.ts`, `openGaps` now takes `now`, and a gap can be of kind `none`.
