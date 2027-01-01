---
section: session-log
---
- Next #2123 slice after #2215 merged: past-action precedents (`kernel/precedent.ts`) stay off the first screen; the kernel's two sandbox seeding actions load `practiceHistory` on demand instead of importing it statically. Pinned in `firstscreentest.ts` (main's checks plus one). No event types move, so `securitypack.ts` and `types.ts` are untouched.
