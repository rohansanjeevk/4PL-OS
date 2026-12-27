---
section: must-know
---
- #1374 (agent team): `src/kernel/company/contract.ts` is the contract for the practice year (#1373). Only the agent
  team's lead changes it; the runner (#1374), the outside world (#1375) and the score (#1376) build against it. No event
  type, seam or `KernelApi` change: a run's log stays in memory and never reaches a team's store.
