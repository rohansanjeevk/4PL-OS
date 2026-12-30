## Exceptions pass stops rescanning every shipment (#1472)

Deriving exceptions at 10,000 shipments no longer rescans each shipment’s events four times for its sensor limits and readings, and the milestone rules count in place instead of flattening every leg. The exceptions raised are unchanged.
