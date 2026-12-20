-- Admin-only in the database too (issue #596): TARIFF_IMPORTED and TARIFF_EXEMPTION_SET, from #460. The page already
-- refuses them from contributors (src/kernel/roles.ts ADMIN_ONLY); with this the database refuses them for any client
-- of the API. tests/logic/adminrulestest.ts keeps this list and ADMIN_ONLY the same.
insert into public.admin_event_types (type) values ('TARIFF_IMPORTED'), ('TARIFF_EXEMPTION_SET') on conflict do nothing;
