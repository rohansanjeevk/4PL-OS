---
section: must-know
---
- #1183 (artifact session): **Finance's freight audit** `kernel/financeaudit.ts` (pure judgement) and
  `kernel/agents/finance.ts` (duty `finance.audit`). **New events** `INVOICE_REPLY_RECORDED {invoiceId, replyId, text,
  simulated?}`, `INVOICE_QUESTION_ASKED {invoiceId, lines, letter}`, `INVOICE_DISPUTE_COUNTERED {invoiceId, replyId,
  letter}` (family `audit`, any contributor). Only the action `approve` may ever go alone; `approve_checked` is the same
  approval where a person accepted a line or the rate card changed within 7 days. For the worker (#1191): exchange rates
  are module state in `orders.ts`, so call `setFx` from the log's `FX_RATE_SET` before `propose`, or amounts in rupees
  use the sample rates. No `KernelApi` change. The tolerance is the freight audit's own (`toleranceFor`), still fixed in code.
