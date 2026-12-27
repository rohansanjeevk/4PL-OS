## Only an admin sets the limit all agents share, in the database too (#1464, part 1)

`AGENT_SHARED_LIMIT_SET` joins the database's admin-only event types (migration `20261227130000_shared_limit_admin.sql`)
and moves into `ADMIN_ONLY`. The live workspace still has no shared limit: `SHARED_ON_LIVE` turns on in a later pull
request, once the migration is applied.
