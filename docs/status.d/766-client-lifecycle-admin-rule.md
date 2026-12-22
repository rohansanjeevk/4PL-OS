---
section: must-know
---
- #766 (agent team, 2026-12-22): `CLIENT_STAGE_SET` and `CLIENT_CHANGE_DECIDED` (client lifecycle, #720) move from `ADMIN_ONLY_AWAITING_DB` into `ADMIN_ONLY`. **Migration `20261222100000_client_lifecycle_admin_rule.sql`** (not applied; database session) adds both to `admin_event_types`. No new event or `KernelApi` change.
