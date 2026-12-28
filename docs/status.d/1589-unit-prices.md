---
section: must-know
---
- #1591, #1589 (artifact session): show a price per kg, tonne, trip or unit, or an exchange rate, with `rateMoney()`; one that is worked out,
  such as an average, with `aboutRate()` (both `kernel/intl.ts`). `money()` and `fmtMoney()` round to whole rupees: totals on screens only.
  What a dispute asks for is `disputedTotal()` (`kernel/dispute.ts`). No contract change.
