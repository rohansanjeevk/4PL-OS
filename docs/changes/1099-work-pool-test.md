## Test the worker task pool directly (#1099)

`tests/logic/workpooltest.ts` covers `src/kernel/work/pool.ts` directly: main-thread fallback with no Worker, dispatch and resolve-by-id with a fake worker, and crash fallback that still answers. Test and note files only; no behaviour change.
