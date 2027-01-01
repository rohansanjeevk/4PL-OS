## Client billing: filter the invoice list by queue (#1860)

The Client invoices list now has a queue filter (needs approval, approved, void, all) with a shown count, wrapping on a phone, so an operator can work the approval queue without scanning approved and void invoices. The rule is defined once in `kernel/billing.ts` (`filterClientInvoices`); needs approval is draft, the status the page head counts. No metrics or README change; no new events; drafting, approval, void and credit-note rules unchanged.
