-- Re-planning thresholds (#696, #703): the gains a re-planning proposal must clear are an admin's decision, enforced in
-- the database as in roles.ts (ADMIN_ONLY).
insert into public.admin_event_types (type) values
  ('REPLAN_THRESHOLDS_SET')
on conflict (type) do nothing;
