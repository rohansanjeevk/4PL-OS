---
section: must-know
---
- Do not import `kernel/learneta.ts` statically from anything the entry reaches (#2123): read `predict`, `projectLearned` and the learned-ETA event family from `kernel/learnedseam.ts`, or load the replay, training and final-set check from a screen that already loads on demand.
