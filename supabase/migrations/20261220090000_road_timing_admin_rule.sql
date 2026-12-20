-- Admin-only in the database too (issue #608): ROAD_TIMING_SET and NO_ENTRY_SET, from #459. The page already
-- refuses them from contributors (src/kernel/roles.ts ADMIN_ONLY); with this the database refuses them for any client
-- of the API. tests/logic/adminrulestest.ts keeps this list and ADMIN_ONLY the same.
insert into public.admin_event_types (type) values ('ROAD_TIMING_SET'), ('NO_ENTRY_SET') on conflict do nothing;
