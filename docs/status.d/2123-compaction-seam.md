---
section: must-know
---
- Do not import `kernel/compaction.ts` statically from anything the entry reaches (#2123): read `fitDoc` from `kernel/docfit.ts`, and load the compaction plan on demand (`await import('./compaction')`) inside the action that needs it. Any load inside `put()` goes before the first check, never between the checks and `held`.
