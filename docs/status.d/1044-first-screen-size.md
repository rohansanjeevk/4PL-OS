---
section: must-know
---
- #1044 (code session): `pnpm check:bundle` fails when the first screen is over `FIRST_SCREEN_BUDGET` (1,800 KB,
  `scripts/bundle-limit.mjs`). If yours does, load the new part from `src/ui/screens.tsx`, or give the one helper the
  first screen needs its own file, as `kernel/supplylink.ts` does. `ClientPortal` now loads on demand. No event, seam or
  `KernelApi` change.
