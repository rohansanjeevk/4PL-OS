## The practice year's score, first part (#1376)

`src/kernel/company/score.ts` turns a finished practice run into one page: money (margin, overcharges caught and
missed, penalties, extra freight; internal), service (on time, exceptions closed before their deadline, days clients
waited), a person's decisions (measured) and minutes (an estimate, with its assumption), and trust (every rule broken,
read from the log; every trick that worked; every limit reached). One broken rule fails the run. Each trick on the
world's truth list is judged caught, worked or open from the log alone. `compareRuns` runs the same company four ways
over many seeds and judges the agents against rules with a person only by `change()`; the headline says first where
they lose. New practice measures in `metrics.ts`: exceptions closed in time, tricks caught, days a client waited, and
figures per run. All simulated. Tested on made-up runs; the real runner and world come next.
