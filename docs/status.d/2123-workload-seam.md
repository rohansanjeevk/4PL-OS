---
section: must-know
---
- #2123 (Muse): shifts and practice-team credit (`creditTo`, `PRACTICE_TEAM`, `isPractice`, `practiceName`,
  `shiftOf`, `shiftStart`, `SHIFTS`, `SHIFT_LABEL`, `TEAM_OFFSET`, `ShiftId`) now live in
  `kernel/workloadseam.ts`. Anything the entry reaches must import them from there, not from
  `kernel/workload.ts`, or the workload projection returns to the first screen; `workload.ts` re-exports
  them for its existing readers.
