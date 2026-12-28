---
section: must-know
---
- #1413 slice 2 (artifact session): `kernel/habitmore.ts` reads spot bids (`priceCases`) and agents' proposals (`agentCases`) as
  habits, and `keepsPlace` names the proposals that never move down. `habitsOf` now allows for many kinds within each area
  (plans, invoices, prices, proposals), not over all of them together. A new kind of proposal keeps its place until
  `keepsPlace` can tell how urgent it is. No new event, seam or `KernelApi` change; `kernel/agents/` must not read habits (tested).
