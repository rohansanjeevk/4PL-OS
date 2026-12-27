## Database rules for the booking and negotiation agents' limits and the audit tolerances (#1176, #1215, #1224)

One migration (`20261227100000_agent_audit_admin_rules.sql`) adds `AGENT_BOOKING_LIMITS_SET`, `AGENT_NEGOTIATION_LIMITS_SET`
and `AUDIT_TOLERANCE_SET` to the database's admin list, and they move from `ADMIN_ONLY_AWAITING_DB` to `ADMIN_ONLY`. The
database session applies the migration.
