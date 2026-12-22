---
section: must-know
---
- #918 (agent team): the kernel's `put` splits an event batch over 250 KB into `<path>_p1`, `<path>_p2`… (`fitDoc` in
  `kernel/compaction.ts`); any reader of `events` already treats each part as a batch. `compact` now runs
  `compactionSteps`: `archive/<shipment id>` keeps every event it already held (both workspaces share the path), a
  document mixing shipments is rewritten rather than deleted, and events left in the log for an archived shipment are
  folded in at the next compaction. Archive ids are unchanged (the Supabase rules look for them); no event, seam or
  `KernelApi` change. Still open: two admins compacting one shipment at once from different snapshots.
