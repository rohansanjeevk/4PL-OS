---
section: must-know
---
- #2123 (Muse): the taught-routine lists, validation and projection stay off the first screen. Other
  builders: import `isTaughtDoc`, `isTaughtId`, `TAUGHT_ACTIONS`, `TAUGHT_DESKS` and `withTaught`
  from `kernel/agents/taughtseam.ts`, not statically from `agents/taughtlist.ts` in anything the
  entry reaches, or they come back into the first download — `tests/logic/firstscreentest.ts` fails
  if they do. `taughtlist.ts` re-exports them for the agents screens.
