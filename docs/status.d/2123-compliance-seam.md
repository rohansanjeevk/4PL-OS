---
section: must-know
---
- Do not import `kernel/compliance.ts` statically from anything the entry reaches (#2123): read `sampleDeniedList`, `countryCode` and `COMPLIANCE_EVENT_FAMILY` from `kernel/deniedlist.ts`. `compliance.ts` re-exports them for its own screens and tests.
