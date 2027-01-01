---
section: session-log
---
- Inventory and intake index speed (#1472): inventory matches delivered lines against the latest receipt directly instead of building `receivedOf`'s map per shipment (map path kept for many lines and for a `|` in a PO or SKU), caches site/SKU position keys, groups moves as found, and reads weekly dispatch buckets in the totals scan; `buildIndex` reads the nine `REF_KEYS` fields directly in order and `norm` skips its regex for already-normal references. Offline at 10,000 shipments inventory about 42 → 20 ms, `buildIndex` about 64 → 45 ms; figures and index order identical by seeded hash. No event, seam or KernelApi change. A new `REF_KEYS` field needs its line in `buildIndex` (pinned by `scale1472invintaketest`).
