---
section: must-know
---
- #1033 (artifact session): `kernel/cascade.ts` gains `supplierCascade` and `cascadeSuppliers`; a `Cascade` now carries
  `unit` ('shipments' or 'order lines') and `NodeStatus` has `unknown` (cover not recorded). `ui/viz/coast.ts`
  (`drawLand`) draws the bundled land outline on any hand-drawn flat map. The stress test's own table still has no
  supplier rows. No new event, seam or `KernelApi` change.
