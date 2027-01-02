---
section: must-know
---
- Do not import `kernel/eway.ts` statically from anything the entry reaches (#2123): load it on demand (`await import('./eway')`) inside the action that needs it. Any load inside `put()` goes before the first check, never between the checks and `held`.
