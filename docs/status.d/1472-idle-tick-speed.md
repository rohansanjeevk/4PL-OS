---
section: session-log
---
- Idle tick (#1472): demurrage boxes, partner onboarding and supply hits move from the minute clock to the five-minute coarse clock, so an idle minute no longer rebuilds every box, rescans the log for partner documents, or re-runs the exceptions projection through fresh identities; recorded returns fold once per return event, and the projector keeps the log’s grouping by array identity so a coarse tick refolds only moving shipments. Figures identical at the coarse clock (seeded hash in `scale1472idletest`).
