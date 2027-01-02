---
section: must-know
---
- Do not import `kernel/monthend.ts` statically from anything the entry reaches (#2123): read the kept-forecast projection and `monthOf` from `kernel/forecastseam.ts`, or load the month-end simulation from a screen that already loads on demand.
