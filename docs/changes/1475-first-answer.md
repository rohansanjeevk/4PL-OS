## The one plan answers in seconds, and plans a change around what it touches (#1475)

Orders → One plan used to show nothing until the solver was done, up to 40 seconds, and one new order meant planning everything
again. Sandbox only and simulated, as before.

- **The first better plan shows as soon as there is one,** and each better one after it, with how far it can be from the best.
  **Use this plan** takes the one on the screen at any moment. No load can be approved while a better plan may still come.
- **Plan the change.** When orders arrive, move or go, or an approved load is cancelled after a carrier's no, the screen says
  what changed and plans again only the loads it touches (`src/kernel/planchange.ts`). It says how many loads changed. Approved loads
  are never moved. A carrier that turned an order's load down in the last three days is not asked again for it while another can.
- **Few surprises.** An order already in the plan is moved only where that saves at least ₹3,000 for each order moved: an assumption,
  said on the screen.
- **No more late orders than step by step,** in a change too, unless you allow it. If there is no time to find such a plan, the plan says so.
- **An approved load's space counts at once.** Until it was booked, planning again could promise the same held space twice.

On twelve practice books of 200 orders (simulated; averages, with 95% ranges; three books at a time on a four-core cloud machine):

| | Time | Loads changed | Saving against step by step |
|---|---|---|---|
| First better plan | 1.6 s (1.4 to 1.9) | | 0.3% |
| The plan after 10 s | 10 s | | 4.6% (3.4% to 5.8%) |
| The final plan | 40 s | | 7.8% (6.5% to 9.1%) |
| One new order, planned around | 1.7 s (at most 2.5) | 0.3 of 113 (at most 1) | 7.8% (6.5% to 9.1%) |
| The same, everything planned again | 40 s | 19 of 113 (4 to 34) | 7.9% (6.5% to 9.2%) |
| A carrier's no | 1.5 s (at most 2.4) | 0.1 of 112 (at most 1) | |
| An order ready two days later | 1.1 s (at most 1.4) | 1 of 113 (at most 3) | |

These savings are the plan's own estimate. Played out in the simulator on ten such books, as in #1386, the final plan saves 6.4% (5.4% to
7.4%), against 6.2% (5.0% to 7.4%) then: nothing was lost. Those are books planned once; over a practice year the saving is about 1%
(#1453). The first plan is only a little better than step by step, and most of the saving needs the full time. No hard rule was broken,
here or in changes to 200 random books. `pnpm check planchangemeasure` runs it again.
