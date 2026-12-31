## Zoho practice: synthetic purchase orders read beside sales orders (#1815)

Part of #551, a #564 gap child. The sandbox-only Zoho Books practice reader now also reads synthetic purchase orders: explicit vendor, item and delivery-place mappings, refused records listed with reasons, closed orders refused. A candidate is for review only and proves nothing was ordered or received. No connection, credentials or writes; recorded/vendor fixtures and the live connector remain open on #551.
