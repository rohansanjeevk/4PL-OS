---
section: must-know
---
- #906 (agent team): a posted staging item's batch documents are now keyed `events/bat_<hash of the batch's sorted
  event ids>` (`postingDocs` in `kernel/intake.ts`), not `bat_<hash of item id + shipment>`, so two people posting
  the same item at once both keep their rows on the shared store. Old documents still load; no event, seam or
  `KernelApi` change. Still open (documented in `tests/logic/sharedwriterstest.ts` and the PR): compaction deletes
  the documents it saw, so an event written to a new document for that shipment while an admin compacts stays in
  the log without its shipment's earlier events; and nothing caps a batch at 256 KB in the kernel (the store refuses
  it and the write queue reports it).
