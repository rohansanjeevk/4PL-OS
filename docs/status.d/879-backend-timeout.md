---
section: session-log
---
- **2026-12-22 · orchestration** – #879: the Backend job failed with "canceling statement due to statement timeout" in
  the set-up of `notify.test` and `worker.test`. Both now insert one batch per statement. No limit was raised.
