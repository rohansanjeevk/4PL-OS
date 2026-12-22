---
section: must-know
---
- #469 (cloud builder): loading animations. New in `ui/bits.tsx`: `Waiting` (block, `inline`, or `size="lg"` for a
  whole screen; `tone="ai"` when Claude works; `slow` text after `slowAfter` ms) and `Spin`; `Btn` gains `busy`. Use
  these for any new wait instead of plain "Loading…" text. `Waiting` carries `role="status"`, so do not put one where
  a test reads the only status in a section; `Spin` is hidden from screen readers. No event, seam or `KernelApi` change.
