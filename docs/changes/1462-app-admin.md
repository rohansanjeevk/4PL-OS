## Only an admin adds, uses or removes a small app, in the database too (#1462)

`APP_VERSION_ADDED`, `APP_VERSION_USED` and `APP_REMOVED` join the database's admin-only event types (migration
`20261227120000_app_admin.sql`), and move from `ADMIN_ONLY_AWAITING_DB` to `ADMIN_ONLY`. Apps still run in the sandbox
workspace only: opening them to the live workspace is a separate decision.
