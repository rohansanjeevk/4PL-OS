---
section: must-know
---
- #1574 (artifact session): text a carrier reads writes an amount with `exactMoney()` (`kernel/intl.ts`), not `money()` or `fmtMoney()`, which
  round to whole rupees for screens. In a dispute pack, `payable` is what was billed less what is in dispute. No contract change.
