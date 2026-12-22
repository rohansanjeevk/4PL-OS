## Database rules for the 18 admin-only events still waiting (#1042)

One migration (`20261222231000_admin_rules_backlog.sql`) adds the 18 event types the page already kept for admins to the
database's admin list, among them awarding a spot leg and the spot limits, which spend money. The types move from
`ADMIN_ONLY_AWAITING_DB` to `ADMIN_ONLY`, which is now empty. The migration is applied by the database session.
