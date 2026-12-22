---
section: must-know
---
- #1153 (artifact session): `kernel/practicetrips.ts` (sandbox only) makes a practice delivery day: places `PR…`, lanes
  `PRAC-…` for the practice client, the window `practice-mumbai-morning` and nine orders whose ids depend on the day.
  `sampleSupply` links its tier 2 supplier to up to three tier 1 sites, and `sampleSupplyStock` writes sample
  `STOCK_COUNTED` and `STOCK_MOVED` events for them. In `viz3d/names.ts`, `placeAround` replaces `placeName` and
  `placeBeside` is new. No new event type, no `KernelApi` change.
