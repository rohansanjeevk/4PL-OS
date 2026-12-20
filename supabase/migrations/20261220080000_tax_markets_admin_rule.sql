-- Admin-only in the database too (issue #606): TAX_MARKETS_SET, from #559. The page already
-- refuses them from contributors (src/kernel/roles.ts ADMIN_ONLY); with this the database refuses them for any client
-- of the API. tests/logic/adminrulestest.ts keeps this list and ADMIN_ONLY the same.
insert into public.admin_event_types (type) values ('TAX_MARKETS_SET') on conflict do nothing;
