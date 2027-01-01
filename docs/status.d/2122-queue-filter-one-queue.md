---
section: session-log
---
- Shared queue filter (#2122, part of #564), second condition: `QueueFilter` row also hides when every queue but one is empty (some queue must hold some but not all rows; each option carries its count), otherwise every row shows; both boundaries pinned by test, screens migrate a few per PR, no new filters, no new events.
