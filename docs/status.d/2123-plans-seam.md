---
section: must-know
---
- Plan limits (#2123): limits stay defined in kernel/plans.ts. The kernel gate loads plans.ts on demand (`await import('./plans')`) before checking, so do not import plans.ts statically from entry-reachable code; screens that show the plan import it as before and arrive with their screen.
