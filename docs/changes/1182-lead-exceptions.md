## The Tower lead looks at every exception (#1182)

The ops room's Tower lead now does everyday work: it looks at each open exception and makes one proposal.

- **False alarm, with proof.** A step recorded elsewhere (the dock gate, the customs broker's clearance) is added to the shipment's history and the
  same rule is run again. Only if the rule no longer applies is it a false alarm. Clearing records the missing step, so the rule can raise the
  exception again later if something does go wrong.
- **A routine step.** A chase to the carrier when a status is stale (a draft; the outreach rules still decide when it goes, and one shipment gets
  one), a time that already waits in Intake, or a link to an incident for the smaller ones.
- **A person, with a brief.** The likely cause where the record shows one, the facts and where each was recorded, what was tried, and what to
  decide. These lead the queue on Exceptions, with "Judgement first" to turn that off.

It starts in shadow mode, like every agent: it says nothing until people have decided, and is then compared with them. It uses rules only, spends
nothing and contacts nobody. A new Academy lesson, "Sort real problems from false alarms", has a practice case with one of each kind.
