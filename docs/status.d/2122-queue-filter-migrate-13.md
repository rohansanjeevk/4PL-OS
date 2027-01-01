---
section: session-log
---
- Shared queue filter (#2122, part of #564), migration batch 13, oldest filters first: spend categories, contract terms, cost-to-serve groups, exporter differences, feed health, forecast slices, outside-menu waiting, stock-move items at risk, lane weeks and delivered-value lines move onto `QueueFilter`/`queueShown`, keeping their options, labels and `Queue:` names, passing queue counts through their unchanged kernel filters, shown counts and empty-queue messages kept; demand planning has no queue filter on main (#2121 closed unbuilt), so delivered value is the tenth; no new filters, no new events.
