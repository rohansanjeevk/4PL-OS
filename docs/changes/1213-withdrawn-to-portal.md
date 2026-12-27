## A shipment taken out of an import leaves the client's page too (#1213)

`client_safe` passes `SHIPMENT_WITHDRAWN` into the client's copy with its type, shipment and time, never the reason
(migration `20261228090000_withdrawn_to_portal.sql`). The portal already read it (#1246), so the shipment drops off the
client's page as it does off every team screen.
