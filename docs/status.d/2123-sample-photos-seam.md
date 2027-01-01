---
section: must-know
---
- Do not import `kernel/samplephotos.ts` statically from anything the entry reaches (#2123): load it on demand (`await import('./samplephotos')`) inside the action that needs it. A static import also pulls `kernel/podlink.ts` and `kernel/privacy.ts` into the first screen.
