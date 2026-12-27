---
section: must-know
---
- #1377 (artifact session): the ops room's `year` tab (`src/ui/PracticeYear*.tsx`), sandbox only and hidden from a shipper
  team (`teamkind.ts`). Two worker tasks in `work/tasks.ts`: `practiceRun` (one run and its score, reporting each day) and
  `practiceCompare`. The screen reads the runner and the score only through `PARTS` in `PracticeYearRun.ts`; the stand-in in
  `tests/practiceyear/` is for tests only. No event, seam or `KernelApi` change. #1377 stays open for its second slice.
