---
section: session-log
---
- Analytics render-cap audit (#1472): Prediction/Process/Emissions first draws were mostly capped already (8-9 rows, paths 8 + Show all); the Emissions lane table rendered all rows while hidden, and the Process connections and modal-shift tables were unbounded once opened. All three now cap at 50 + Show all with totals unchanged, the lane table renders only when opened, and ArrivalRanges memoises its in-transit sweep by the hour. No kernel, event, seam or KernelApi change.
