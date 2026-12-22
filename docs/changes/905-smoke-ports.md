## The last print-only browser walk-throughs, ported or retired (#905)

The sixteen `tests/browser/smoke*.py` scripts are gone. Four new Playwright specs assert what they walked through:
`intake.spec.ts` (a sample carrier file posted, a carrier email read with its planted instruction, an unknown layout
taught, and j/Enter opening a shipment), `twin.spec.ts` (a what-if preset and scoring the twin), `evolution.spec.ts`
(the early-warning rule rewritten and waiting for approval, the autonomous switch, a written view pinned and
unpinned) and `story.spec.ts` (the ten-step story with its actions: strike, radar finds it, plan approved, strike
ended; then radar warnings in Exceptions, the radar's score and the globe replay). The rest were already covered:
`routes`, `paths` (smoke, smoke2), `loading`, `consolidation`, `carriers` (smoke4), `disputepack`, `guide`
(smoke5), `explore`, `emissions`, `carbonpath`, `billing` (smoke6, smoke13), `demo` and `fit` (smoke22). smoke14's
carbon-price ranking and smoke10's frame-rate print were not ported.
