## Network design: the proof stays on screen (#879)

On Twin → Network design, "Prove the cheapest layout" showed its answer for a few seconds and then lost it, because every shipment
event rebuilt the problem. The proof and the figures beside it now stay, with the time of the shipments they use,
until a setting changes or it is proven again. This was also the cause of the flaky `optimise.spec`, which now
checks it.
