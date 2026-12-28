---
section: must-know
---
- #1413 slice 2 (artifact session): `kernel/habitmore.ts` reads spot bids (`priceCases`) and agents' proposals (`agentCases`) as
  habits, and `keepsPlace` names the proposals that never move down. `habitsOf` now allows for many kinds within each area
  (plans, invoices, prices, proposals); refusing moves a proposal down only if it also stands out over all of them together (`firm`). A new kind of proposal keeps its place until
  `keepsPlace` can tell how urgent it is. `payTerms` is split out of `projectPay`. No new event, seam or `KernelApi` change; `kernel/agents/` must not read habits (tested).
