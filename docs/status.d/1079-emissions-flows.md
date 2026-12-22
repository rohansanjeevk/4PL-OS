---
section: must-know
---
- #1079 (artifact session): `decarbon.ts` `Programme` gains `paceTonnesPerYear`, and `estimatedGapTonnes` now comes from
  `planOutlook` (levers applied as a share of the 90-day pace, so a short history is compared like for like). New pure
  modules `emissionflow.ts` and `odmatrix.ts`. No new event, seam or `KernelApi` member. The matrix does not yet select a
  lane on the lanes map: `LaneMap` takes no selection from outside and was being changed under another issue.
