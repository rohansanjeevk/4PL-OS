## A practice run keeps delivered shipments as they were (#1543)

A practice run worked out every shipment again from the whole record at every step, twice: once for the run and once for the
simulated outside world. A delivered shipment no longer changes with the time, so one whose events are the same as at the
last step is now kept as it was (`projectGrowing`). Same results, event by event (`companyrunhash`, 16 cases); a 365-day run
with agents took 263.5 s, down from 371 s. Simulated.
