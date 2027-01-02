## Cargo sensors: operator summary across shipments (#2285)

The cargo sensor limits screen now summarises recorded readings across shipments: how many shipments and trackers they cover, how many shipments are judged against limits, how many have readings but no limits (so nothing on them is judged), and how many excursions the limits raise. The figure is defined in kernel/metrics.ts as sensorSummary. Practice readings in the sandbox are simulated and counted as recorded; no outage or device health is inferred from gaps between readings.
