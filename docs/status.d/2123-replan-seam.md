---
section: must-know
---
- Do not import `kernel/replan.ts` statically from anything the entry reaches (#2123): read the thresholds, the proposal projection, the open-plan groups, the fingerprints and the re-planning event family from `kernel/replanseam.ts`, or load the judging, proposal building and approval steps from a screen that already loads on demand (the kernel loads it on demand inside its check).
