---
section: must-know
---
- Do not import `kernel/landed.ts` statically from anything the entry reaches (#2123): read `sampleDutyTable`, `DutyRate` and `DutyTable` from `kernel/dutytable.ts`. `landed.ts` re-exports them for its own screens and tests.
