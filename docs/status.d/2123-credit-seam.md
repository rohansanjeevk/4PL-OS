---
section: must-know
---
- Do not import `kernel/credit.ts` statically from anything the entry reaches (#2123): the kernel loads it on demand inside `put`, on every write and before the first check, never between the checks and `held`, and calls `guardCredits` exactly where it always has.
