---
section: must-know
---
- #1266 (Muse, part of #516 slice 5): new event `WMS_BILL_APPROVED` {billId, customerId, from, to, totalInr, simulated?} (billing family, contributor; deterministic id `wmsbill-<customerId>-<from>-<to>`, one approval per customer and finished period, refused otherwise). `WMS_CUSTOMER_SET` gains optional billing terms (monthlyMinimumInr, cutoffDay 1–28, skuStorageRates, gstState), still admin only. An approved monthly bill becomes one client invoice line via the existing `CLIENT_INVOICE_DRAFTED`, SAC 996729 (new label and 18% default rate in `kernel/gst.ts`, admin-settable like the other SAC rates); the invoice is a draft an admin approves and is never sent. No migration, server route or database rule in this slice; slices 4 and 6 stay with the code session.
