---
section: session-log
---
- Process map/Emissions round 2 (#1472): decarbonisation programme shares lane figures across clients (93,679 legs priced → 28,943 at 10,000 shipments), modalShift indexes shipments by lane, optionStats sorts once, progress buckets windows in one pass. Figures identical by seeded hash; no event, seam or KernelApi change. `optionStats`/`modalShift`/`pathway` gain an optional shared `OptionStatsCache` (one cache per set of shipments, cards and loads).
