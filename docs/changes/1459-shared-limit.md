## One daily limit that every agent acting alone shares (#1459)

Ops room → Everyday work now has one limit for all agents together: the most they may spend in any 24 hours with nobody approving it.

- **It sits on top of each agent's own limits and replaces none**, so it can only make the rules stricter. What would pass it waits for a
  person, with the reason.
- **It starts at zero.** Until an admin sets it nothing that spends goes ahead alone, whatever the other limits say, and each limit's
  editor, the header and the banner say so. A team that had agents acting alone in the sandbox has to set it once.
- **Two agents cannot both use the last of it.** Every write is checked again just before it is stored, together with what was written
  here and has not come back yet, and all the steps of one write are counted together.
- **The worst day** is the smaller of the shared limit and what the agents' own limits add up to. The page shows both, what has been
  spent in the last 24 hours and by whom, and what a change would do before it is saved. The separate solver checks it too.
- **Receipts** have a line for it: what each agent had spent, this step, and the limit then. The separate checker works it out again. A
  client's copy leaves it out.
- **Not covered:** two people's pages that write in the same instant, before either has seen the other's. That needs the database
  (#1464). Until then the live workspace has no shared limit, and nothing there spends without a person.
- The first screen is 43 KB smaller: the readers for uploaded price, market, toll and tariff sheets load when a sheet is opened.
- The practice year runs in half the time (16.5 to 8.2 seconds for the test’s short runs): date and amount formatters are made once
  and kept (`kernel/intl.ts`), where they were made again for every shipment read.
