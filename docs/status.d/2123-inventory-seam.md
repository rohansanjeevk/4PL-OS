---
section: must-know
---
- Do not import `kernel/inventory.ts` statically from anything the entry reaches (#2123): read stock positions and the stock event family from `kernel/inventoryseam.ts`, or load the suggestions, sample stock and shipment-impact walk from a screen that already loads on demand.
