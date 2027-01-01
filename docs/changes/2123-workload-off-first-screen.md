## Team workload projection stays off the first screen (#2123)

The kernel's sandbox seeding credits simulator steps to practice colleagues, and it read `creditTo` and
`PRACTICE_TEAM` from `kernel/workload.ts`, pulling the whole team-workload projection into the `/?try`
first download although only the Workload screen shows it. The shifts and practice-team helpers move
unchanged to the light seam `kernel/workloadseam.ts`; `workload.ts` re-exports them, so its other readers
and tests are unchanged. Pinned in `firstscreentest.ts`, appended to main's current copy (ok count main
14 + 1 = 15).
