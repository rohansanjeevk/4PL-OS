---
section: must-know
---
- #1161 (artifact session): a map built on `ui/mapkit.ts` calls `useMapTheme(map, styled, style)` before
  `useMapExtras` so its colours follow the theme while it is open; an effect that sets a colour itself lists the
  value it returns as a dependency. No event, seam or `KernelApi` change.
