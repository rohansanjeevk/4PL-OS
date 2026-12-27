## Compare a branch with today, and bring its decisions back for approval (#1381)

From the Branches panel, "Compare" sets a branch beside things as they stand, on the shipments each delivered since the
branch left: on-time rate, delay, cost and margin (internal), CO2e (an estimate) and exceptions, each from its measure in
`metrics.ts` with its range, and a first line that says which is better only when `change()` finds the difference is
more than chance. Below it, what was decided in the branch, as a person would read it ("Put 2 orders on one load"). A
chosen decision comes back through the command a person uses, after it is checked again against today's facts: a load
comes back planned with no carrier, so a person still tenders and books it (into live with real carriers and never on
autopilot); a recovery plan comes back unapproved, under a new id. One that no longer fits is refused with the reason,
and a decision made by the simulator can never be picked. A plan from a branch that was moved on is refused too: its
forecasts may rest on a future that was played forward. Not yet (#1493): comparing over many futures on the same random
draws, and agents attaching a branch to a proposal.
