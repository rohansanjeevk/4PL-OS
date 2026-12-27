## A move in the simulator helps from the moment it is ordered (#1496)

A move ordered late in a simulated journey (express road, priority customs, a hot box at the port) could bring a delivery or a clearance
forward to a few minutes before the order, so the record showed a move on goods that had already arrived. The step it brings forward now
stays after the order. It was rare: 260 of 18,694 moves tried at the end of a step. Simulated shipments only.
