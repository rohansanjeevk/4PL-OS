-- The one daily limit every agent acting alone shares (#1459, #1464): raising it lets agents spend more with nobody
-- approving, so only an admin may write it. The page already refused anyone else; now the database does too. The
-- live workspace turns the limit on (`SHARED_ON_LIVE` in src/kernel/sharedlimit.ts) only once this is applied.
-- Same list as ADMIN_ONLY in src/kernel/roles.ts.
insert into public.admin_event_types (type) values
  ('AGENT_SHARED_LIMIT_SET')
on conflict (type) do nothing;
