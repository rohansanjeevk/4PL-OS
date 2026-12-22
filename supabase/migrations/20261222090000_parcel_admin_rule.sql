-- Parcel carriers (#698, #701): publishing a parcel rate sheet is an admin's decision, like a rate card, enforced in
-- the database as in roles.ts (ADMIN_ONLY).
insert into public.admin_event_types (type) values
  ('PARCEL_SERVICE_PUBLISHED')
on conflict (type) do nothing;
