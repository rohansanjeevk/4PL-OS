---
section: must-know
---
- #516 slice 6 (live warehouse, no migration): the `WMS_*` events now run in the live workspace. `WmsState.pallets` is keyed by site and location: read it with `palletAt(st, site, location)`, never by location alone; `WmsPallet` has `site`. `WMS_PICK_LIST_SET` written again corrects a list until it is dispatched (never below what is picked). Write warehouse events through `wmsRefusal` (why the rules would refuse it) and `wmsKey` (its write key). In live, a warehouse customer's id is the client's id. `ui/codecamera.ts` holds the QR camera reader that Pieces used to hold; use `useCodeCamera` for a new scanner. Slice 4 (customer portal) follows with a migration.
