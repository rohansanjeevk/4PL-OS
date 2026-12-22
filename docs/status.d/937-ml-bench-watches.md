---
section: must-know
---
- #937 (ML bench builder): two new contributor-level events, `ML_WATCH_KEPT` and `ML_WATCH_STOPPED` (`kernel/mlwatch.ts`, family `workspace`), written with `k.record`; the actor owns the watch. No migration, `KernelApi` member or projection in `kernel.tsx`. `RiskCheck` gains `simpleLeast` and `OpenRow` gains `simple`; `requiredDates` moved from the screen to `kernel/mlrisk.ts`. Running watches in the scheduled worker would be a separate item.
