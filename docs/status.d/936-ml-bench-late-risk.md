---
section: must-know
---
- #936 (ML bench builder): new Analytics tab `ml` in its own group "Predict" (`MlBench` in `screens.tsx`). Training goes through a new seam, `kernel/mlengine.ts` (`MlEngine.risk`), run today by the worker task `mlRisk`; #940 can put Python training behind it. `kernel/mlrisk.ts` builds the table as of a time before the **planned** delivery and must never read the actual one. New measure `RISK_FOUND` and `riskRows` in `metrics.ts` (scores a ranking, not in the catalogue). New dependency `ml-random-forest` 2.1.0, loaded on demand. No event, `KernelApi` member or migration.
