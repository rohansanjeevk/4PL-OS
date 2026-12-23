## The freight audit can read archived shipments (#1219, part one)

An invoice that arrives after its shipment was compacted into the archive can now be matched against the archived record:
its contract, times and container returns. Where that record is not enough to check a line, Finance hands it to a person
instead of asking the carrier. A container used again is matched to the shipment that carrier moved. The BI feed uses this
now; the screens and the desks follow in part two, which passes them the archive.
