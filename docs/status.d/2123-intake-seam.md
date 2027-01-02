---
section: must-know
---
- Do not import `kernel/intake.ts` statically from anything the entry reaches (#2123): load it on demand (`await import('./intake')`) inside the action that needs it. The two helpers the first screen does need live in light seams — `buildIndex` in `kernel/intakeindex.ts` (audit matching) and `zonedToUtc` in `kernel/zonedtime.ts` (the e-way reader); intake re-exports both for its existing callers.
