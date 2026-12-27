---
section: must-know
---
- #1378 (third builder, time machine): new seam `src/kernel/clock.ts`. In `src/kernel`, read the time with
  `clock.now()` (`import * as clock from './clock'`) or `new Date(clock.now())`, never `Date.now()` or a bare
  `new Date()`: `clockguardtest` fails otherwise. A duration (how long a search ran) uses `performance.now()`.
  `setClock` throws `ClockRefused` on the live workspace, entering live resets the clock, and `put` refuses a live
  write while it is set. Tests: `import './_clock'` pins 20 Dec 2026 through the same clock; `CLOCK_AT=<date> pnpm test`
  runs the suite on another day. No event type or `KernelApi` change.
