---
section: must-know
---
- #516 (cloud builder), first slice: new events `WMS_SITE_SET`, `WMS_CUSTOMER_SET`, `WMS_ASN_SET`, `WMS_RECEIVED`,
  `WMS_PUTAWAY` (`kernel/wms.ts`, families `warehouse` and `terms`), a Network tab `storage` ("Warehouse for
  customers", sandbox only for now) and `docs/WAREHOUSE.md` with the next slices. `WMS_CUSTOMER_SET` sets what a
  customer is charged, so it is admin only and waits in `ADMIN_ONLY_AWAITING_DB`: **code session**, its migration is
  yours, as is row-level security per warehouse customer for slice 4. No seam or `KernelApi` change.
