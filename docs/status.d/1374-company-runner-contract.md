---
section: must-know
---
- #1374 (agent team): a new worker task, `companyRun` in `src/kernel/work/tasks.ts`, takes `RunSettings` and returns a
  `RunResult` (`src/kernel/company/contract.ts`). It loads `company/run.ts` only when it is called. Run one company per
  worker, because a run resets the reference lists for its thread. No event type, seam or `KernelApi` change.
