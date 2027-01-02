---
section: must-know
---
- Do not import `kernel/sharedloads.ts` statically from anything the entry reaches (#2123): read the approved-pool projection, step check, booking split, client share and the shared-load event family from `kernel/sharedloadseam.ts`, or load the pool finder, pricing and carrier offers from a screen that already loads on demand.
