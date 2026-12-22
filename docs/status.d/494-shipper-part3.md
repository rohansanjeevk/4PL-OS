---
section: must-know
---
- #494 part 3 (agent team): `practiceScope(events, {canSimulate, kind})` in `kernel/practiceshipper.ts` scopes the sandbox's events (log and archive) to the practice shipper while practising as one: every event of a shipment, order or load started for a non-plant client is left out of projection. No event deleted. `sampleOrders(n, now, seed, shipper?)` and the `Connector.fetch` / `fetchWithRetry` ctx gain an optional `shipper?: ShipperPlanning`; pass `practiceShipperPlanning({canSimulate, kind})` when generating sample orders.
