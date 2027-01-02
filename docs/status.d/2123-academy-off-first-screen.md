---
section: session-log
---
- **2027-01-02 · Muse** – #2123 Academy lesson engine off the first screen: lesson progress moved unchanged to `kernel/lessonprogress.ts` and the kernel loads `kernel/academy.ts` on demand inside `startLesson`, so it no longer downloads with `/?try`. Both shared files started from main after #2232 merged; held until #2233 merges.
