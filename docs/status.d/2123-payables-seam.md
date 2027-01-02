---
section: must-know
---
- Do not import `kernel/payables.ts` statically from anything the entry reaches (#2123): load it on demand (`await import('./payables')`) inside the action that needs it, or read it from a screen that already loads on demand. Any load inside `put()` goes before the first check, never between the checks and `held`.
