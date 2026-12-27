---
section: must-know
---
- #1423 (artifact session): `totalGap` and `near` in `kernel/audit.ts` are the one rule for a total against its lines.
  `InvoiceState.totalOff` holds the difference, and such an invoice is never `Clean`. The Checker keeps its own copy, with
  the same allowance, on purpose: it checks the audit's work. No new event, seam or `KernelApi` member.
