## One clock for the whole app (#1378)

The kernel now reads the time only from `src/kernel/clock.ts`: the real time, or a time it has been set to, running
on or standing still. Every `Date.now()` and bare `new Date()` in `src/kernel` (144 in 18 files) goes through it, so
an event's `recordedAt` comes from the same clock. The live workspace always runs on the real clock: setting it there
is refused, entering live puts the real clock back, and a write on live while the clock is set is refused in `put`.
`clockguardtest` fails on a new direct call in `src/kernel`. `CLOCK_AT=2027-03-01 pnpm test` runs the whole unit
suite on another day. Screens still read `Date` themselves; they move over folder by folder later. This is the
ground for opening the app on an earlier day (#1379) and for private copies of the operation (#1380).
