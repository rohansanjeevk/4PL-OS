---
section: session-log
---
- QueueFilter migration batch 3 (#2122, part of #564): Client billing invoices, Quotes, Rate requests, Contracts register and Stock by site positions move onto the shared `QueueFilter` with queue counts and `queueShown`; options, visible labels and kernel filter rules unchanged, distinct `Queue:` accessible names added. No new filters; artifact-reserved files untouched.
