## One plan over a practice year: most of the saving goes (#1453)

**Planned once, the one plan was 4% to 6% cheaper than planning step by step. Over a year it is about 1%.** The same
made-up company, seeds and months were run twice in the practice year (#1374, #1375): orders arrive day by day, a plan is
made every weekday, loads leaving in the next few days are approved and can't be taken back, and carriers turn tenders
down, go quiet and roll sailings. Everything is simulated.

Six companies, each a year of about 2,080 orders run as its four quarters, beside eight other shipments a week (95% range over the
companies; fewer is better):

| Against step by step | Total cost | Freight | Late orders, of 12,477 | Rules broken |
|---|---|---|---|---|
| The one plan as it was | 0.9% less (0.3% to 1.6%) | 1.4% less (1.0% to 1.9%) | 2,492 against 2,448 | none |
| Now, counting the time a refusal costs | 1.3% less (0.8% to 1.9%) | 1.3% less (0.9% to 1.7%) | 2,479 against 2,448 | none |

Total cost is what carriers agreed, what arriving late costs, and minimums missed. The cost of lateness and the number of
late orders did not change by more than chance.

- **Why it shrinks:** on a usual day only 13 orders are open, because most are known just a few days before they are ready.
  There is little to combine, so even on the day the one plan sees only 2.5% to save, and refusals and delays take part of it.
- **What the year taught the plan:** a refusal cost money in the plan but no time, and finding another carrier often made a
  load leave a day late. The plan now learns from past tenders how long that takes, and allows for it on loads leaving soon.
  The gain, 0.4 points (0.0 to 0.9), may be chance. The One plan screen uses it too.
- **What brings the saving back:** clients sending their orders a week sooner. With about 45 orders open a day the one plan
  is 4.8% cheaper (2.3% to 7.3%; six companies, a quarter each) and 5.0% (3.4% to 6.6%; twelve others, six weeks each).
  Planning step by step gains from it as well.
- One company run as an unbroken year agreed: 2.3% as it was, 3.1% now.

Each quarter starts with no history, so the plan learns the carriers again each time. In the practice year a carrier may
refuse even space it holds for us, which the plan does not expect. `pnpm check planyear` runs it (`tests/logic/planyear.ts`).

The freight audit is faster as well: money is written with one kept formatter a currency, which cut the time of a run by about a third.
