---
section: must-know
---
- #938 (ML bench builder): `ui/MlBench.tsx` now only picks the question; each has its own file (`MlRisk.tsx`, `MlVolume.tsx`) with shared parts in `mlbits.tsx`. The seam `kernel/mlengine.ts` gains `volume` (worker task `mlVolume`, `kernel/work/mlets.ts`). `kernel/mlvolume.ts` counts weeks through `weeklyVolumes`. New measure `VOLUME_MISS` and `volumeRows` in `metrics.ts` (scores a forecast, not in the catalogue). New dependency `@bsull/augurs` 0.11.1, loaded on demand. No event, `KernelApi` member or migration.
