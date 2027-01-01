---
section: must-know
---
- Do not import `kernel/precedent.ts` statically from anything the entry reaches (#2123): the kernel loads `practiceHistory` with `await import('./precedent')` inside its sandbox seeding actions. The ranking module arrives with the precedents and agents screens that show it.
