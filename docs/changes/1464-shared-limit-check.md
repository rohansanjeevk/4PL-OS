## The limit all agents share is held by the database too (#1464, part 3)

Two people's pages that write a step taken alone in the same instant, each fitting the limit and not together, no longer
both go through on the standalone site: one is refused. The kernel stamps each live document with what it adds to what
agents spent alone (`aloneInr`, worked out by `guardShared`), and a trigger adds those up per team, one write at a time
(migration `20270101090000_shared_limit_check.sql`). The figure keeps its one definition in the kernel.
