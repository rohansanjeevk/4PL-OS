---
section: must-know
---
- Do not import `kernel/suppliers.ts` statically from anything the entry reaches (#2123): read the supplier map, disruption risk and supplier event family from `kernel/supplyseam.ts`, or load the concentration list, sample map and sheet reader from a screen that already loads on demand.
