## The OS learns how you decide, and offers it first (#1413)

My work has a new page, How you decide: the choices a person makes nearly every time on recovery moves and on carrier charges
above the contract, read from decisions already in the log. Each shows its count, range, cases and how it turned out, with a
switch. On a plan or an invoice that choice moves up or down the list, with the reason beside it. It never decides, ticks or
hides anything. A charge billed twice is never read or offered. Approving a bill in full is never moved up: the line says how
often, and what it has cost above the contract. "Dispute" stays solid when a charge is larger than any accepted before.

A pattern needs 8 decisions on 3 days, 75% of them one way, and must be unlikely to be chance. After five the same in a row the
app asks once whether to offer that choice first; a yes is the person's own setting. One that turned out worse is not offered
first. A lead sees team patterns only with at least five people behind them, and never who.

Measured on made-up histories (300 people, 33 kinds of decision each, `HABIT_PEOPLE=300 pnpm check habitstest`): people with no
habit were shown one in 0 of 300 cases when choosing evenly and 3 of 300 when leaning 60 to 40. Habits followed 93% of the time
were found in 0% of cases after 8 decisions, 31% after 12, 67% after 16 and 88% after 24. A habit that made goods late carried a
warning each of the 202 times it was shown; 11 of 500 were warned where there was no real difference.
