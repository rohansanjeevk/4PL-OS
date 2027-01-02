## The e-way bill check stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `checkEway` and `ewayDigits` from `kernel/eway.ts`, although the kernel only reads them when an e-way bill is recorded. `recordEway` now loads `eway.ts` on demand, so the check arrives with that action instead of downloading with `/?try`. No figure, event or timing rule changes: the time is still taken when the action starts, before anything loads, and the same leg is checked at that time before the event is written through the usual `put` guards.
