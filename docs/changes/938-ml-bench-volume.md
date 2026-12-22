## ML bench: how many shipments to expect (#938, part of #935)

A second question on Analytics → ML bench: shipments a week for the 4 weeks after this one, on a lane, for a client or
into a site, with a likely range and what is already booked. AutoETS (`@bsull/augurs`, MIT or Apache-2.0) is tried
beside the average of the last 8 weeks and, with enough history, the same week last year; the one that was closest on
past weeks is used, and the screen says when the trained model is no better. On three practice books it was not: an
average miss of 1.75 shipments a week against 1.76 over 102 lanes, clients and sites. Weeks are counted as the lane
forecast counts them. Tests: `mlvolumetest`, `mlbench.spec.ts`.
