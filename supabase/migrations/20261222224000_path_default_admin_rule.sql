-- Default paths (#756): an admin's decision, enforced in the database as in roles.ts (ADMIN_ONLY).
insert into public.admin_event_types (type) values
  ('PATH_DEFAULT_SET')
on conflict (type) do nothing;
