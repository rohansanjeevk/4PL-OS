---
section: must-know
---
- Do not import `kernel/predkeep.ts` statically from anything the entry reaches (#2123): load it on demand where predictions or invoice judgements are kept, or read it from a screen that already loads on demand.
