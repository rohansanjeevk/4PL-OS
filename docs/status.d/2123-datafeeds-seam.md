---
section: must-know
---
- #2123 seam: `FeedServer` and `noFeedServer` now live in `kernel/feedserver.ts`, not
  `kernel/datafeeds.ts` (which re-exports them). Import them from `feedserver.ts` in anything the
  entry reaches; do not import `kernel/datafeeds.ts` statically from there, or the feed list
  returns to the first screen (firstscreentest pins this).
