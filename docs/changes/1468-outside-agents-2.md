## Outside agents 2: an agreement becomes a real spot bid (#1468)

A signed practice agreement is written as an ordinary simulated SPOT_BID on
an open practice spot offer, linked to its conversation, for a person to
award or not; with no open offer nothing is written and the screen says so.
After agreeing, a change revises the bid inside both mandates, a cancel
withdraws it, and a withdrawn mandate shows on the bid and cannot be
awarded. A seeded set of 240 made-up deals is scored on the screen and in
docs/OUTSIDE_AGENTS.md, worst first, with ranges from metrics.ts. Sandbox
only, no new event type, no migration.
