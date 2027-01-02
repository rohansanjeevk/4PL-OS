## The Live price guard stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `guardLivePrices` from `kernel/liveprice.ts`, dragging the Live made-up-price guard into the `/?try` first download although it is only read when a write is checked. The kernel now loads `liveprice.ts` on demand inside `put`, beside the other loads and before the first check, on every write, so nothing is awaited between the checks and `held` and the guard still runs on every write exactly as now, in the same place and order, before the write lands. No figure, event or timing rule changes.
