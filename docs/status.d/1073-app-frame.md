---
section: must-know
---
- #1073 (artifact session): `Loading` takes a `shape` (`ui/Skeleton.tsx`); a new top-level screen that is not a list adds
  its shape to `SHAPE` in `Shell.tsx`. The empty sandbox's Tower is `ui/Welcome.tsx`, not the `Empty` in `Overview.tsx`.
  Recent items are ids in this browser's storage, one list per workspace (`ui/recent.ts`). No event or seam change.
