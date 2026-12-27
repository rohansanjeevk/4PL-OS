---
section: session-log
---
- Warehouse for customers (#1351): cycle counts (`WMS_STOCK_COUNTED`) beside system stock, adjustments with a reason (`WMS_STOCK_ADJUSTED`), and second-person approval over the threshold (`WMS_ADJUSTMENT_APPROVED`, counter cannot approve their own, enforced in `kernel/wms.ts`). Approved adjustments only move stock, the customer view and pallet-day billing. No migration; portal pass-through of the new events remains a database rule for the code session.
