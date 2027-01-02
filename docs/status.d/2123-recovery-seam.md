---
section: must-know
---
- Do not import `kernel/recovery.ts` statically from anything the entry reaches (#2123): load it on demand (`await import('./recovery')`) inside the action that needs it, or read it from a screen that already loads on demand.
