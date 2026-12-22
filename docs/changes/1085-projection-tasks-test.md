## Test the projection worker tasks directly (#1085)

`tests/logic/projectiontaskstest.ts` calls `PROJECTION_TASKS` directly and checks each task equals the main-thread projection, with results that survive structuredClone. Test and note files only; no behaviour change.
