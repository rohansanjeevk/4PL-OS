---
section: must-know
---
- #1403 (artifact session): `kernel/beforepaying.ts` joins Intake's staged invoices to the audit's. `docInvoiceId(stagingId)` is
  the one id an invoice read in Intake gets in the audit; use it, `draftOf` and `isInvoiceItem` instead of repeating the hash.
  `stageText` now keeps `extracted.invoice` for an invoice sent by email. An entered invoice's staged item becomes `posted`,
  with the `INVOICE_RECEIVED` event as its posted id. Figures: `beforePaying` in `metrics.ts`. No new event, seam or `KernelApi` member.
