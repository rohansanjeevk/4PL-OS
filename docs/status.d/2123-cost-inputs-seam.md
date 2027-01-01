---
section: must-know
---
- #2123 (Muse): `sources.costInputs` is a load seam now, not the feed. Other builders:
  `await sources.costInputs.load()` for the feed (or `useCostInputs()` from `ui/costinputs.ts` in a
  screen), and register a new provider behind that seam in `kernel/sources.ts`; do not import
  `kernel/shouldcost.ts` statically from anything the entry reaches, or it comes back into the first
  screen — `tests/logic/firstscreentest.ts` fails if it does.
