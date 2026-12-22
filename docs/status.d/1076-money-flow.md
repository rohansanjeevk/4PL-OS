---
section: must-know
---
- #1076 (artifact session): `kernel/moneyflow.ts` splits carrier invoices and recovery cases into cells that add up to
  the figures on the screens. A new line status in `audit.ts` or case status in `recovery.ts` needs a node there.
  `ui/FlowChart.tsx` draws any such flow. No event, seam or `KernelApi` change.
