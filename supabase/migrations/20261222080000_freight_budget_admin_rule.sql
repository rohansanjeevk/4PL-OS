-- Freight budget (#496): setting the budget is an admin's decision, enforced in the database as in roles.ts (ADMIN_ONLY).
insert into public.admin_event_types (type) values
  ('FREIGHT_BUDGET_SET')
on conflict (type) do nothing;
