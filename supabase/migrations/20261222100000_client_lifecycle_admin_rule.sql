-- Client lifecycle (#720, #766): moving a client through its lifecycle stages and deciding a client change request are
-- an admin's decisions, enforced in the database as in roles.ts (ADMIN_ONLY).
insert into public.admin_event_types (type) values
  ('CLIENT_STAGE_SET'),
  ('CLIENT_CHANGE_DECIDED')
on conflict (type) do nothing;
