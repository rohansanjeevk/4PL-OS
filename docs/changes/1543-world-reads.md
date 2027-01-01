## The practice world reads the record once a step (#1543)

Every step of a practice run, the simulated outside world scanned the whole record again for each thing it looked up: each
shipment's creation, each event it might already have written, each kind of event. It now sorts the record once a step.
Same results, event by event (`companyrunhash`, 16 cases). The world's share of a 180-day run with agents went from 16 s to
5 s; the whole run from 68.6 s to 61.1 s. Simulated.
