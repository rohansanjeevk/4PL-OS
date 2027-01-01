---
section: session-log
---
- Shared queue filter (#2122, part of #564), migration batch 2, oldest filters first: Early payment, Cargo insurance, Recoveries ledger and Payment runs move onto `QueueFilter`/`queueShown`, keeping their options and labels, passing queue counts through their unchanged kernel filters, shown count and empty-queue messages kept; no new filters, no new events. Claims desk restored to main here and deferred to its own pull request so its drafts test is not weakened.
