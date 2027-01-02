---
section: must-know
---
- Do not import `kernel/liveprice.ts` statically from anything the entry reaches (#2123): load the guard on demand inside `put`, on every write and before the first check, never between the checks and `held`, and call `guardLivePrices` exactly where it is now.
