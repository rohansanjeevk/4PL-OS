## The agents' quick looks give what a full look gives (#2128)

The agents' gate asks a desk only about what changed since its last look, to save time. For three desks that quick answer
could differ from a full look:

- **Lead desk:** its reasons say how long ago something happened ("no news for 16 hours"). Calls it kept from the last look
  went stale as time moved on, so it now looks afresh whenever time has moved.
- **Customs readiness:** the quick path could list the drafts in another order. It also missed two changes that time alone
  brings: the transport document becoming due, and the papers' due day arriving. It also read a leg's arrival differently
  from the full check.
- **Finance audit:** a recovery event names its case, not the invoice, so accepting a credit left the old "accept" proposal
  standing. The case's invoices are now worked out again.

The gate has a check for this, `quickCheck`: switched on, it compares every quick answer with a full look.
`quickpathstest` runs two short seeded practice runs with it on. The Intake desk's posted items are now the same objects
from one step to the next, so the gate no longer treats them as new at every step.

Practice runs in which agents propose or act alone now give the same events as a run with every look a full one; they
differ from earlier runs. Simulated.
