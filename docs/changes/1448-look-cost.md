## Checker: the look harness reports cost and time (#1448)

The stand-in measurement harness now aggregates what a look costs and how long it takes (total and per-case cost, mean and slowest time) from the replies it is given, so a live round can quote those beside the catch rates. Cases without cost or time are left out of those figures, never invented. Still no live Claude calls; checker.ts untouched. Part of #1448.
