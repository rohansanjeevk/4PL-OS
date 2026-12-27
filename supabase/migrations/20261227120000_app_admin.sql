-- Adding a small app, putting a version of it in use and taking it away (#1388, #1462): an app is code every member
-- of the team then opens, so only an admin may write these, for the whole app or one version. The page already
-- refused anyone else; now the database does too. Reading is unchanged. Same list as ADMIN_ONLY in
-- src/kernel/roles.ts.
insert into public.admin_event_types (type) values
  ('APP_VERSION_ADDED'),
  ('APP_VERSION_USED'),
  ('APP_REMOVED')
on conflict (type) do nothing;
