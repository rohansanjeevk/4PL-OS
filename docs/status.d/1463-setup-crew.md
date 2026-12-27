---
section: must-know
---
- #1463 (Apps and setup builder, cloud): the setup crew has a new section of items, `left` (“Seen and not placed”), and two new modules, `kernel/setupgrid.ts` (price tables with a column per carrier) and `kernel/setupleft.ts` (what the words point at, and what nothing used). `runCrew` is unchanged from outside; `tally()` now also returns `left`. No new event type and no `KernelApi` change. `setupcrewtest` holds seven sets of made-up clients at no wrong value and next to nothing passed over in silence. A new set for the next fair score has to be written by somebody who has not read the crew.
