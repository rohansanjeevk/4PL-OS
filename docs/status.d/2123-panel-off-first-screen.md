---
section: session-log
---
- Next #2123 slice after #2213 merged: the network panel (`kernel/panel.ts`, whose only static importer was `sources.ts`) loads through `sources.network.load()` on demand, pinned in `firstscreentest.ts` (main's checks plus one). No event types move, so `securitypack.ts` and `types.ts` are untouched.
