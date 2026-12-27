## Forecasts of orders don't win back the one plan's saving (#1479)

**They don't help, so nothing on the screen uses them.** Clients sending orders a week sooner takes the one plan's saving from
about 1% to about 5% (#1453). The question was whether the app's own forecasts of orders could do some of that. Everything
here is simulated: the same six practice companies as #1453, a year each, about 12,500 orders in all (95% range over the
companies):

| Against step by step | Total cost | Freight | Cost of lateness | Late orders | Rules broken |
|---|---|---|---|---|---|
| Step by step | | | | 2,448 | none |
| The one plan | 1.3% less (0.6% to 2.0%) | 1.3% less (0.8% to 1.8%) | the same (3.7% less to 3.7% more) | 2,497 | none |
| The one plan with forecasts | 1.1% less (0.3% to 2.0%) | 3.7% less (3.0% to 4.3%) | 10.6% more (5.5% to 15.6%) | 2,895 | none |

Forecasts against the one plan without them: 0.1% dearer (1.5% dearer to 1.2% cheaper), with 16% more late orders (10% to
22%). They fill trucks better, and the orders that wait for company arrive later, which costs as much as it saves.

- **How it was tried** (`src/kernel/planahead.ts`): orders a week for each client and pair of places, by the app's own forecast
  method, from orders already received. Eight draws of the orders of the next planning day are each planned with the known
  ones, and a load is held a day when that is expected to save at least 5% of what it costs. An expected order never gets a
  carrier or a truck, and a test holds that nothing is read from orders that have not come.
- **Why it can't do what notice does:** the app can tell how many orders a client is likely to send, about one a week on a
  usual pair of places, but not which day. Notice says which order and when.
- **Settled on 12 other companies first,** so that nothing was fitted to the six. Expecting orders a whole week ahead was worse
  (1.1% dearer than step by step, 38% more late orders): each day the plan went on waiting for company that need not come.
  Allowing no more late orders left nothing to win (1.4% less with forecasts, 1.4% without).
- **What would help is notice itself:** asking clients for orders sooner, or sharing a client's own forecast that names days.

**The one plan judges a refusal better.** The time to find another carrier now includes the hours between a carrier's yes and the
booking, and searches still going on; with too short a record a refusal is taken to cost two days, and the plan says that this
is an assumption. The saving is the same; what the plan expects of a load is nearer to what happens.

`PLANYEAR='futures=8' pnpm check planyear` runs it again. The runs are from before #1495, which moved asking a load nobody took
again into the runner itself; two quarters run again since then came out the same way.
