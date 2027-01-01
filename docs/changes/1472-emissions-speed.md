## Emissions pathway: no per-lane rescan of every shipment (#1472)

The Emissions tab was 2,363 ms at 10,000 simulated shipments, with the decarbonisation programme about 670 ms offline. Each client's pathway rescanned every shipment once per lane to find the lane's top carrier, and lane option stats rescanned all shipments per lane. Carrier legs are now counted while the lanes are built, and option stats receive only shipments with a leg on that lane. Figures are identical, pinned by a seeded hash test.
