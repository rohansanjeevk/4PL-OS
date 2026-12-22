---
section: must-know
---
- #1164 (artifact session): a form about an exception, shipment or claim keeps its text with `useDraft(k, target, field)`
  from `src/ui/drafts.ts` (in memory, by workspace, person and record), not `useState`, so it cannot be saved on another
  record. `useStay` and `useGone` keep a record on screen while there is text about it; `useHold` does so while a dialog
  is open. No event, seam or `KernelApi` change.
