---
section: must-know
---
- #1605 (artifact session): `projectRecoveries` reads `INVOICE_DISPUTED` and `DISPUTE_SETTLED`. A part credit gives a second, closed case `<id>:credit` beside the open one. `DISPUTE_SETTLED` has an optional `ref`, the credit note's number, and `settleDispute` takes it as a fourth argument.
