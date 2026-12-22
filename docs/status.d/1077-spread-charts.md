---
section: must-know
---
- #1077 (artifact session): `src/ui/charts/` holds reusable charts: `Beeswarm`, `CalendarHeat`, `Multiples` (with
  `RangeBar`) and `SpreadPanel`, which links them; their arithmetic is in `charts/spread.ts` (no drawing, unit tested).
  A dot is `measure.calc([row])`, so no figure is defined twice. No library, event, seam or `KernelApi` change.
