---
section: must-know
---
- #1074 (artifact session): the Tower opens on `ui/ArrivalsRiver.tsx` (its own file, geometry in `ui/viz/riverLayout.ts`).
  `courseOf` and `riskReasons` in `kernel/arrivalsriver.ts` are the one definition of late, at risk and on time for a
  shipment in transit; the control room reads them. "Deliveries due" on the Tower goes by the due date. `useArrivalLater`
  works out the arrival ranges in slices after the first paint, up to 1,500 deliveries. No event, seam or `KernelApi` change.
