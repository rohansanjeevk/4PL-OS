---
section: must-know
---
- #918 (agent team): the kernel's `put` splits an event batch over 250 KB into `<path>_p1`, `<path>_p2`… (`fitDoc` in
  `kernel/compaction.ts`); any reader of `events` already treats each part as a batch. `compact` now follows
  `compactionPlan`: a shipment is archived only when every document it is in holds nothing but shipments archived in
  the same run, a document is removed once all of theirs are written, nothing is rewritten, `archive/<shipment id>`
  keeps every event it already held (one holding the other workspace's events is skipped), and events left in the log
  for an archived shipment are folded in at the next compaction (on Supabase the archive update is refused and they
  stay in the log). Archive ids unchanged; no event, seam or `KernelApi` change. Still open: two admins compacting one
  shipment at once from different snapshots; an archive over 256 KB.
