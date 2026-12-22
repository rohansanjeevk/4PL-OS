## ML bench: carrier rates, carrier outlook and a lesson (#941, part of #935)

Two more questions on Analytics → ML bench, for the 4 weeks after this one. **Carrier rates**: the middle price per
trip, container or kg on a lane, from Own index prices, with bids, accepted tenders and paid invoices kept apart.
**Carrier outlook**: the share of each carrier's legs expected on time, by the scorecard's own rule, with a wide and
honest range. Both need enough history and say what is missing. Both use the trained model only where it was clearly
closer than the closest simple rule on past weeks, and say so when it was not. A rate can be kept as a watch.

On four simulated books the carrier model did not beat a simple rule: an average miss of 29 to 33 percentage points
against 22 to 26 for all the carrier's weeks so far. On practice prices it did on a lane made to rise
steadily, and not on a level one. Real history may differ. Detention and demurrage risk is left out: its outcome is
often not known in the log (#844). New Academy lesson "Ask the ML bench, and check its answer" with a practice lane.
Tests: `mljourneystest`, `academynewtest`, `mlbench.spec.ts`.
