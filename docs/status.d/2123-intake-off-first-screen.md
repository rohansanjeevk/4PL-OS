---
section: session-log
---
- **2027-01-02 · Muse** – #2123 intake off the first screen: `buildIndex`/`norm` moved to `kernel/intakeindex.ts`, `zonedToUtc` to `kernel/zonedtime.ts`, and the kernel loads `kernel/intake.ts` on demand inside `postStaging`, so intake no longer downloads with `/?try`. Held until #2228 merges; open it then with both shared files started from that main.
