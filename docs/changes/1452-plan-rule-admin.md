## Only an admin sets a client's standing rule for the one plan, in the database too (#1452)

`PLAN_RULE_SET` joins the database's admin-only event types (migration `20261227110000_plan_rule_admin.sql`), and moves
from `ADMIN_ONLY_AWAITING_DB` to `ADMIN_ONLY`. A contributor's wish for one order is unchanged.
