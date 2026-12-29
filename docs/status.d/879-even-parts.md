---
section: must-know
---
- **New browser tests need nothing extra** (#879): CI divides them by time using `scripts/browser-slow.json`, and a test that is not in it counts as 4 seconds.
  The orchestration session refreshes that file; leave it alone in other pull requests.
