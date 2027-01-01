---
section: session-log
---
- QueueFilter migration batch 17, final batch (#2122, part of #564): fields read, customs papers, network design flows, no-entry windows, long-horizon plan quarters, saved scenarios, waiting proposals, waiting bookings, e-trade bill fields, data-sharing lane indices and parcels invoice audit move onto the shared `QueueFilter`/`queueShown`, keeping their options, labels, `Queue:` names, shown counts and empty-queue messages; no new filters, no kernel changes, no reserved files. With batch 16 merged, no unmigrated queue rows remain; #2122 closes only once the merges are verified.
