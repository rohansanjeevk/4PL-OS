## SAP practice: synthetic purchase orders read beside sales orders (#1813)

Part of #551, a #564 gap child. The sandbox-only SAP S/4HANA practice reader now also reads synthetic OData purchase orders: explicit supplier, material and plant mappings, refused records listed with reasons, duplicates and multi-plant orders refused rather than merged. A candidate is for review only and proves nothing was ordered or received. No transport, credentials, writes or live provider; recorded/vendor fixtures and the live connector remain open on #551.
