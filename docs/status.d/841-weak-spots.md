---
section: must-know
---
- #841 (Evolution builder): `kernel/evoweak.ts` (`etaSpots`, `ruleSpots`, `aimText`), `useEvolution().weakSpots(kind)` and an optional fourth argument `aim` on `improve(kind, auto, by, aim)`; `ModuleDef.goal` now also holds the aim of an ETA or warning round. Never pass held-out or final-set results into an aim: it goes into the prompt. No event type, `KernelApi` member or migration.
