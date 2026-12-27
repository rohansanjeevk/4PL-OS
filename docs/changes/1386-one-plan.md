## One plan: loads, routes, carriers and dates chosen together (#1386)

Orders → One plan (sandbox, simulated orders and sample rates). Every open order ready in the next 14 days is planned at
once by a solver, beside the plan the app makes step by step (group the orders, choose a route and a container, rank the
carriers). It weighs freight, the expected cost of a carrier turning a tender down, the cost of arriving late over 60
futures drawn from the network twin, stock that runs out before an order lands, space held and minimums promised, free
dock slots and, if you set one, a carbon limit. Blocked carriers, goods that may not travel together and one client a load
are rules it can't break. It says how far the plan can be from the best there is. Nothing is booked until a person approves
a load; then it is made like any other and the carriers the plan chose are asked. With no solver, the step-by-step plan is
the answer and says so. No AI is used.

Over a practice year, with orders arriving day by day, it saves about 1% (#1453). Books planned once show more. What it saved there, on made-up books played through a simulator the planner can't see into (freight, refusals, lateness and
missed minimums; 95% range over the books):

| Books | Total cost | Late orders, step by step → one plan | Time to plan |
|---|---|---|---|
| 24 books of 48 orders | 4.2% less (3.2% to 5.3%) | 3.9 → 3.5 a book | 4.5 s on average, 15 s at most |
| 10 books of 200 orders | 6.2% less (5.0% to 7.4%) | 25 → 22 a book | 40 s, on average 1.0% above the best possible at most |

- About two thirds of it comes from grouping orders differently, not from choosing other carriers.
- The plan promised a little more than it delivered (5.2% planned against 4.2%, 8.0% against 6.2%), because some carriers
  refuse and some legs run late.
- Allowing more late orders where that is cheaper: 5.5% less (4.5% to 6.5%), with 5.1 late orders a book instead of 3.9.
- Planning for the likely case alone in place of 60 futures: 4.9% less (3.8% to 5.9%), but 4.1 late orders a book: the
  futures buy fewer late orders, not lower cost.
- Letting willing clients share loads adds little: 4.5% less (3.4% to 5.5%). The screen keeps to one client a load.

The saving is what these made-up books show; real rates and carriers will differ. `pnpm check oneplanmeasure` runs it again.
