---
section: must-know
---
- Do not import `kernel/academy.ts` statically from anything the entry reaches (#2123): read lesson progress from `kernel/lessonprogress.ts`, and load the engine on demand (`await import('./academy')`) inside the action that needs it, or read it from a screen that already loads on demand.
