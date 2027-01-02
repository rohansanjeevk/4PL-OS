---
section: session-log
---
- **2027-01-02 · Muse** – #2123 payment runs off the first screen: the kernel loads `kernel/payables.ts` on demand inside `addPracticeFindings`, so it no longer downloads with `/?try`. Both shared files started from today's main; held until #2236 (goods returns) merges, then `firstscreentest.ts` is rebuilt from that main plus the payment-runs check.
