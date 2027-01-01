## Claims desk moves onto the shared queue filter (#2122)

The Claims desk moves onto the shared `QueueFilter`/`queueShown` from #2124/#2126 in its own pull request, split out of migration batch 2 (#2140). It keeps its Open / Urgent / Finished / All options and visible labels, gains distinct `Queue:` accessible names, and passes each queue’s count through the unchanged `filterClaims`, so the row shows only when there are more than 10 claims and some queue holds some but not all of them; otherwise every claim shows. The shown count and empty-queue messages stay.

The drafts browser test is strengthened, not weakened: it now opens eleven claims and finishes one, so the queues split and the Urgent queue can still take the selected claim out of the filtered list while its note is being written, proving the claim and its text stay. No new queue filter, no kernel rule change, no reserved files, no `metrics.ts`/README change, no new events.
