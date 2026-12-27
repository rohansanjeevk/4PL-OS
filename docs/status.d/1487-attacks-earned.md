---
section: session-log
---
- #1487 (agent team): `tests/logic/companyattacktest.ts`. With posting earned through the gate and an admin's limit,
  none of the rough world's 36 bad messages over three seeds got through: none posted, none done alone, no bank change.
  Found on the way: the simulated carrier's chase reply (`outreach.simulatedReply`, as the Outreach screen stages it)
  names the shipment by `plan.ref`, which is empty for simulator shipments, so the Intake desk reads it as having no
  reference and asks instead of posting.
