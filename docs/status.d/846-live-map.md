---
section: must-know
---
- #846 (map session): Network → Map is `ui/LiveMap.tsx`, lazy, on `mapkit`; `kernel/livemap.ts` is the one place that decides where an open shipment is on a flat map (`liveShips`) and what its state filters count (`inState`). It must not import `kernel/spatial.ts`, which loads only with the lanes map's hexagon layer. No event, seam or `KernelApi` change.
