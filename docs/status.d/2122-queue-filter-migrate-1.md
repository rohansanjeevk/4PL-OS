---
section: session-log
---
- Shared queue filter (#2122, part of #564), migration batch 1, oldest filters first: Brand returns, Quality/CAPA, Spot loads, Lane tenders and Duty financing move onto `QueueFilter`/`queueShown`, keeping their options and labels, passing queue counts through their unchanged kernel filters, shown count and empty-queue messages kept; no new filters, no new events.
