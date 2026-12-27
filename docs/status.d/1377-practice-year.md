---
section: must-know
---
- #1377 (artifact session): `src/ui/PracticeYearRun.ts` is the one place the practice year screen meets the runner and the
  score. `PARTS` is null, so the ops room shows no tab; its head comment says what to add to `work/tasks.ts` and there when
  #1376 is on main too (the runner and the outside world have merged). The worker task must run with `makeWorld`. The stand-in in
  `tests/practiceyear/` is for tests only. No event, seam or `KernelApi` change.
