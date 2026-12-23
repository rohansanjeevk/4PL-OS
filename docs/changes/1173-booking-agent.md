## The Carrier desk proposes and books carriers, under limits (#1173)

Orders → Carrier desk. For each planned load with no carrier, the ops room's Carrier desk proposes who to book, with a
shortlist, the contract rate or spot bid behind each price, each carrier's record and the space held with it, and the
predicted arrival with its range. A person approves, picks another carrier from the shortlist or refuses. An admin may
set two limits, for one booking and for 24 hours, below which it books alone; both start at zero. The kernel works each
booking out again before it is written, so a forged proposal, a contributor or a reply from Claude cannot pass them. The
screen lists every booking made alone with the limit at the time and how it turned out, and a booking can be cancelled
until its load is a shipment. Sandbox only: carriers and bookings are simulated.
