---
section: must-know
---
- #1220 (cloud builder): new event `EWAY_BILL_SET` {legSeq, number, validUntil, basis, itemId?} in `kernel/eway.ts`, `shipments` family, contributor role, no migration. The projector puts the newest on `leg.details.ewayBill` and `ewayExpiresAt` and sets `leg.ewaySetAt`; `plan.legs` keeps the original. New `KernelApi.recordEway(shipmentId, legSeq, {number, validUntil, basis}, item?)`. `RuleHit.since`: an `EXC_RESOLVE` recorded before it no longer settles the exception. Staged items may carry `extracted.eway` (`readEway`). **For the code session:** the deployed Edge Function bundles (worker, custody and the others that carry the projector) do not know the event until they are next built and deployed, so until then the live worker still sees the old validity.
