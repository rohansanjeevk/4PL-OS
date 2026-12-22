---
section: must-know
---
- #1042 (code session): `ADMIN_ONLY_AWAITING_DB` is empty; its 18 types are in `ADMIN_ONLY`, and migration
  `20261222231000_admin_rules_backlog.sql` adds them to `admin_event_types` (to be applied by the database session).
  A new admin-only type goes straight into `ADMIN_ONLY` with its own migration, or into the awaiting list naming its issue.
