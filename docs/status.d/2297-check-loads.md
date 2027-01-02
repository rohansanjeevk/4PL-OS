---
section: must-know
---
- #2297 (artifact session): `ui/again.tsx` has `lazyAgain`, for a part that can be asked for again after its file did not arrive, and `LoadAgain`, which says so in place with "Try again". They were inside `ui/screens.tsx`; `on` there uses them now. For #2268, use `lazyAgain` in place of React's `lazy`. No event, seam or `KernelApi` change.
