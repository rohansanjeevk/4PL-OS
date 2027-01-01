---
section: session-log
---
- Next #2123 slice after #2217 merged: the simulator's practice papers (`kernel/practicepapers.ts`) and their answers (`kernel/practicereplies.ts`) stay off the first screen; the kernel loads them on demand inside its sandbox simulator actions and answers effect instead of importing them statically. Pinned in `firstscreentest.ts` (main's checks plus one). No event types move, so `securitypack.ts` and `types.ts` are untouched.
