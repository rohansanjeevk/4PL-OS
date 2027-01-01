---
section: session-log
---
- Shared queue filter (#2122, part of #564): Claims desk moves onto `QueueFilter`/`queueShown` in its own pull request split from batch 2 (#2140), keeping options, labels, shown count and empty messages, passing counts through unchanged `filterClaims`; drafts.spec.ts opens eleven claims and finishes one so the Urgent queue still exercises a selected claim leaving the list. No new filters, no new events.
