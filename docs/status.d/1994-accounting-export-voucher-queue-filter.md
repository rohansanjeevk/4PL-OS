---
section: session-log
---
- Accounting export voucher queue filter (#1994, part of #564): `filterVouchers` in `kernel/acctexport.ts` (needs attention = unbalanced by the summary’s own `balanced` meaning, sales/credit notes/purchase/payment/all), filter row with distinct Queue: accessible names and shown count above the voucher table, logic test pinning each queue, the partition and agreement with the summary counts. No new events; downloads still carry every voucher in the period.
