---
section: must-know
---
- #701 (agent team, 2026-12-22): `PARCEL_SERVICE_PUBLISHED` moves from `ADMIN_ONLY_AWAITING_DB` into `ADMIN_ONLY`. **Migration `20261222090000_parcel_admin_rule.sql`** (not applied; database session) adds it to `admin_event_types`. No new event or `KernelApi` change.
