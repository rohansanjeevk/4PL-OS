---
section: must-know
---
- Do not import `kernel/samplecards.ts`, `kernel/mlratepractice.ts` or `kernel/knowhowpractice.ts` statically from anything the entry reaches (#2123): the kernel loads them with `await import(...)` inside its sandbox seeding actions and effect, rechecking the workspace after the load. They arrive when the sandbox first seeds practice data.
