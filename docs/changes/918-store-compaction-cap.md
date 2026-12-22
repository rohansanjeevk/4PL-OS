## Shared store: big batches split to fit, and compaction that keeps what others write (#918)

A batch of events too big for one shared-store document (256 KB) used to be refused and lost; the kernel now writes it
as parts that each fit (`fitDoc` in `kernel/compaction.ts`), the same parts on a repeat. Compaction no longer deletes
a document that also holds another shipment's events: such a document waits until every shipment in it can be
archived. It adds to an existing archive document instead of replacing it (and leaves one holding the other
workspace's events alone), and at the next run folds in events written for an archived shipment while it was being
compacted, which until then stayed in the log where no screen showed them. `tests/logic/sharedwriterstest.ts` shows
each risk before the fix and the fix with two browsers. Still open: two admins compacting the same shipment at the same
moment from different snapshots, and an archive document over 256 KB (that shipment stays in the log).
