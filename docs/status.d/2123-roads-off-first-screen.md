---
section: session-log
---
- Next #2123 slice after #2214 merged: road routing (`kernel/roads.ts`) stays off the first screen by moving `CLASS_NAMES` unchanged to `kernel/roadclasses.ts` for `roadtime.ts`; `roads.ts` re-exports it. Pinned in `firstscreentest.ts` (main's checks plus one). No event types move, so `securitypack.ts` and `types.ts` are untouched.
