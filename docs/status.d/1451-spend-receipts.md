---
section: must-know
---
- #1451 (fourth builder): `kernel/receiptspend.ts` makes receipts for Carrier desk bookings and ops room moves, as version 2 of the
  receipt format. **A changed limit or rule in `ops.ts` or `bookingagent.ts` is changed there and in section 6 of
  `tools/verify-receipt.mjs` too.** `ui/ReceiptButton.tsx` opens a receipt from anywhere. No event, seam or `KernelApi` change.
