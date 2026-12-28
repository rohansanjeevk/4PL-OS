## Two moves on one shipment no longer count the same delay twice (#1592)

In the demo, both open incidents got a plan that cost more than doing nothing: priority customs and an express final leg on the
same shipment were each credited with the whole delay, though either one alone already brings it in on time.

- The twin now prices the moves on a shipment together. A second move counts for what it adds, and the plan says so: "On top of
  priority customs clearance, it adds ₹460. Alone it would avoid ₹6,730: both work on the same delay."
- A move that adds less than it costs is left out, whoever picked it, and the room says why. Only a move that protects a premium
  client may cost more than it avoids. The plan then says by how much, and only a person can order it.
- A plan that its forecast shows losing money is never ordered without a person, and neither is any such move.
- The trade-off, the scenario room, the limits for acting alone and Value delivered read the same figure. What the moves are said
  to save now adds up to the plan's own forecast.
- **Value delivered can go down** for plans approved before this: where a plan had two moves on one shipment, only the better one
  is counted.
