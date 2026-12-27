---
section: session-log
---
- **2026-12-27 · artifact session** – #1439: `ui/mapkit.css` (new, loaded with the maps) colours MapLibre's controls; in `ui/mapkit.ts` each
  basemap scale and each road source carries its own credit, since MapLibre shows a source's credit only while it is drawn. A new
  source of roads or tiles must bring its own. No event, seam or `KernelApi` change.
