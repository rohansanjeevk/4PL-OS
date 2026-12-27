---
section: must-know
---
- #1381 (third builder, branches): new `src/kernel/branchmerge.ts` (`branchOwnEvents`, `branchDecisions`, `stillFits`,
  `bringBack`, `compareBranch`). Decisions come back only through `planLoad` and `savePlan`, never as copied events, and
  only into the workspace the branch was made from, from outside any branch. No event type or `KernelApi` change.
