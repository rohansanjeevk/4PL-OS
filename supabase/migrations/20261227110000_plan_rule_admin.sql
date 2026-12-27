-- A client's standing rule for the one plan (#1387, #1452) changes every later plan for that client, so only an
-- admin may write it, on or off. The page already refused anyone else; now the database does too. A person's wish
-- for one order (PLAN_WISH_KEPT, PLAN_WISH_DROPPED) stays a contributor's day-to-day work. Same list as ADMIN_ONLY
-- in src/kernel/roles.ts.
insert into public.admin_event_types (type) values
  ('PLAN_RULE_SET')
on conflict (type) do nothing;
