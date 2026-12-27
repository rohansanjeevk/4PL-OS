## Practice year: the screen, not connected yet (#1377)

The screen for the practice year is built against the contract (#1391) and tested on a hand-written stand-in kept with the
tests. It runs one made-up company four ways and says the worst news first, in the score's own sentences and order: a broken
rule, then where the agents lose to rules with a person, then the rest. Every figure stands with its range beside rules with
a person and beside doing nothing, and a total is marked “Not tested”, never better or worse. Any one run opens day by day,
and each mark shows what the agent knew then, what it did and what was really going on.

Nobody can open it yet: the tab in the ops room appears only once the real runner, outside world and score are connected,
in `src/ui/PracticeYearRun.ts`. Not built yet: taking a decision by hand, the items that waited, lines of money and
service by week, and saving a summary.
