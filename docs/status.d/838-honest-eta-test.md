---
section: must-know
---
- #838 (Evolution builder): **Evolution's test is version 2** (`HARNESS` in `kernel/evolve.ts`). `MODULE_EVALUATED`, `FINAL_SET_CHOSEN`, `FINAL_CHECKED` and `WATCH_CLOSED` gain an optional `harness` (absent = 1); no new event type, no migration. `projectEvolve` marks modules scored only by an earlier test `outdated` with `passed` unset, retires their final sets and reopens a live version's live check. Anyone replaying history: time snapshots from the plan (`etaSnapshotAt`, `ruleSnapshotsAt`), never from the actual delivery.
