## Evolution learns customs clearance times (#844)

- A third thing the OS improves by itself: how many hours a shipment takes to clear customs, asked when its arrival is reported. It starts from the plan's hours.
- "At customs now" on the Evolution overview lists shipments waiting for customs, how long each has waited and how long it is expected to take, furthest past the expected time first.
- "Tune customs clearance" works without Claude. On a simulated year it came 6 to 11% closer than the plan on clearances it had not seen; that is simulated freight, not real.
- The approver sees which lanes, modes and client tiers gain or lose.
- The same checks as before: held-out clearances, an untouched final set, an admin's approval, and proof on real deliveries before it runs in Live. It does not change predicted delivery or raise exceptions.
