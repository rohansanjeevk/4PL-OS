## The Intake desk's posted items are read from where the log was last read (#1543)

`settledStaging` read the whole log at every step of a practice year; it now reads a growing log from where it stopped.
Same result, event by event (`companyrunhash`, 16 cases), and about 13 s less on a 365-day run with agents.
