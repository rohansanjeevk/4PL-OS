---
section: session-log
---
- #1431 (artifact session): a new process card needs its tab in `CARD_TAB` (`kernel/processhub.ts`); `processcardtabtest.ts`
  fails without it. The `fourpl-analytics-tab` and `fourpl-master-tab` session keys are gone: open a tab with `openTab`. No
  event, seam or `KernelApi` change.
