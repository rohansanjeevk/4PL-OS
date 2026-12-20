-- #569 part 1: a client's gainshare terms (#566, kernel/recovery.ts) are agreed terms, set by an admin. The page
-- already checks it; this makes the database refuse GAINSHARE_TERMS_SET from anyone but an admin, like every other
-- type in ADMIN_ONLY (src/kernel/roles.ts).
insert into public.admin_event_types (type) values
  ('GAINSHARE_TERMS_SET')
on conflict (type) do nothing;
