---
section: must-know
---
- #1035 (artifact session): **electronic trade documents** in `kernel/etrade.ts`, sandbox only. New events `BL_ISSUED { bill }`, `BL_TRANSFERRED { billId, from, to }`, `BL_SURRENDERED { billId, from, to }` and `BL_TO_PAPER { billId, from, reason }`, written with `k.record(e, 'etrade', billKey(bill, e))`; contributors may write them. `projectBills` gives one bill per shipment and counts a step only when `from` holds the bill at that moment (`refuseStep`); a step that does not count is kept in `refused`. `STANDARDS` holds the version, sources, date read and what was not verified: update it with any field name. The count is defined in `OTHER_DEFINITIONS.billSurrender`. New Audit tab `bills`. No seam, `KernelApi` or migration change.
