## ONDC logistics status practice (#1280)

Read synthetic logistics `on_status` pickup and delivery updates into simulated milestone candidates when an explicitly linked order, fulfillment, carrier and location match a practice shipment. Unsupported and unmatched statuses are refused without network or event writes.
