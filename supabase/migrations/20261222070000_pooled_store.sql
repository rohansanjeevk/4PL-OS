-- Pooled data store (#546). Teams that agreed to share data (#545, `DATA_SHARING_SET`) send consented, anonymised rows
-- here; nobody reads another team's rows, and pooled figures come out only above minimum group sizes.
--
--   schema     `pool`, not exposed through the API and with no grants to anon or authenticated: every read and write
--              goes through the security-definer functions below. Row-level security is on with no policies
--   consent    read from the team's own log, never from the batch: the latest live `DATA_SHARING_SET` events decide
--              whether a use is on, under the terms in force (`pool.current_terms`, the app's `TERMS_VERSION`)
--   contribute `pool_contribute(team, batch)`: a writer of the team sends one use's rows (the app's `SharingBatch`);
--              each row is checked (use, mode, region lanes, ISO week, at least 3 records, only that use's value keys,
--              numbers or short coded words). A new batch supersedes the team's earlier rows for that use, which stay
--              only for training data versions already made. At most one batch per team and use an hour
--   withdraw   a use switched off stops contributions at once (`pool_contribute` refuses) and its rows are deleted by
--              `pool.purge` (run on every contribution and by `pool_withdraw`); reads skip a team whose consent is off
--              even before the purge runs
--   benchmarks `pool_benchmarks()`: per mode, region lane, unit and week, the middle of the teams' prices with the
--              quarter points as a range, each rounded to two significant figures, only where at least 5 teams and
--              20 prices stand behind it (#507)
--   training   `pool.make_version(use)` freezes which rows a training job reads, `pool.version_rows(v)` gives them
--              (consented teams only) and `pool.record_training(model, v, note)` records which version trained
--              which model. Service role only: the nightly jobs (#448) run with it
--   audit      `pool.contributions` holds every batch received and every withdrawal: team, use, rows, digest, by whom
--
-- `DATA_SHARING_SET` becomes admin-only in the database (roles.ts moves it from ADMIN_ONLY_AWAITING_DB to ADMIN_ONLY).

insert into public.admin_event_types (type) values
  ('DATA_SHARING_SET')
on conflict (type) do nothing;

create schema pool;
revoke all on schema pool from public;
grant usage on schema pool to service_role;

create table pool.contributions (
  id bigserial primary key,
  team_id uuid not null references public.teams (id) on delete cascade,
  use text not null check (use in ('benchmarks', 'marketplace', 'models', 'lessons')),
  action text not null check (action in ('contributed', 'withdrawn')),
  terms_version text check (length(terms_version) <= 20),
  consent_from timestamptz,
  n_rows integer not null check (n_rows >= 0),
  digest text check (digest ~ '^[0-9a-f]{32}$'),
  by_user uuid references auth.users (id) on delete set null,
  at timestamptz not null default now()
);
create index contributions_team_use on pool.contributions (team_id, use, at desc);

create table pool.rows (
  id bigserial primary key,
  team_id uuid not null references public.teams (id) on delete cascade,
  contribution_id bigint not null references pool.contributions (id) on delete cascade,
  use text not null check (use in ('benchmarks', 'marketplace', 'models', 'lessons')),
  mode text not null check (mode in ('ocean', 'air', 'road', 'warehouse')),
  from_region text check (length(from_region) between 1 and 60),
  to_region text check (length(to_region) between 1 and 60),
  week text not null check (week ~ '^[0-9]{4}-W[0-9]{2}$'),
  n integer not null check (n between 3 and 10000000),
  vals jsonb not null check (jsonb_typeof(vals) = 'object' and pg_column_size(vals) <= 2048),
  superseded_at timestamptz
);
create index rows_current on pool.rows (use, mode, from_region, to_region, week) where superseded_at is null;
create index rows_team_use on pool.rows (team_id, use);

create table pool.data_versions (
  id bigserial primary key,
  use text not null check (use in ('benchmarks', 'marketplace', 'models', 'lessons')),
  made_at timestamptz not null default now(),
  max_row_id bigint not null,
  n_rows integer not null,
  teams integer not null,
  digest text not null
);

create table pool.training_runs (
  id bigserial primary key,
  model text not null check (length(model) between 1 and 80),
  data_version bigint not null references pool.data_versions (id),
  trained_at timestamptz not null default now(),
  note jsonb not null default '{}'::jsonb check (jsonb_typeof(note) = 'object' and pg_column_size(note) <= 8192)
);

alter table pool.contributions enable row level security;
alter table pool.rows enable row level security;
alter table pool.data_versions enable row level security;
alter table pool.training_runs enable row level security;

-- ---------- consent, from the team's own log ----------

-- the app's TERMS_VERSION (kernel/datasharing.ts); a logic test keeps the two equal
create function pool.current_terms() returns text
language sql immutable set search_path = '' as $$ select '1.0' $$;

-- the value keys each use may carry (the app's COLUMNS); a logic test keeps the two equal
create function pool.value_keys(u text) returns text[]
language sql immutable set search_path = '' as $$
  select case u
    when 'benchmarks' then array['series', 'unit', 'priceInr']
    when 'marketplace' then array['shipments', 'weight']
    when 'models' then array['plannedDays', 'delayDays']
    when 'lessons' then array['rule', 'reason', 'resolveH']
  end
$$;

-- when the consent in force for this use began, or null when the use is off (or was agreed under older terms)
create function pool.consent(team uuid, u text) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare
  r record;
  since bigint := null;
  now_ms bigint := floor(extract(epoch from now()) * 1000);
begin
  for r in
    select e, (e ->> 'occurredAt')::bigint as t
    from public.docs d, public.doc_events(d.data) e
    where d.team_id = team and d.collection = 'events'
      and e ->> 'type' = 'DATA_SHARING_SET' and e ->> 'ws' = 'live'
      and (e ->> 'occurredAt') ~ '^[0-9]{1,15}$' and (e ->> 'occurredAt')::bigint <= now_ms
    order by 2 desc, e ->> 'recordedAt' desc
  loop
    if (r.e -> 'uses' ->> u) = 'true' and r.e ->> 'termsVersion' = pool.current_terms() then
      since := r.t;
    else
      exit;
    end if;
  end loop;
  return case when since is null then null else to_timestamp(since / 1000.0) end;
end $$;

-- delete the rows of every use the team no longer agrees to share, and log it
create function pool.purge(team uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  u text;
  k integer;
  total integer := 0;
begin
  foreach u in array array['benchmarks', 'marketplace', 'models', 'lessons'] loop
    if pool.consent(team, u) is null then
      delete from pool.rows where team_id = team and use = u;
      get diagnostics k = row_count;
      if k > 0 then
        insert into pool.contributions (team_id, use, action, n_rows, by_user) values (team, u, 'withdrawn', k, auth.uid());
        total := total + k;
      end if;
    end if;
  end loop;
  return total;
end $$;

-- ---------- what a team calls ----------

create function public.pool_contribute(team uuid, batch jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  u text := batch ->> 'use';
  since timestamptz;
  rws jsonb := batch -> 'rows';
  x jsonb;
  kv record;
  cid bigint;
  cnt integer;
begin
  if not public.can_write(team) then raise exception 'Only a contributor or admin of the team can send its shared data.'; end if;
  perform pool.purge(team);
  if u is null or u not in ('benchmarks', 'marketplace', 'models', 'lessons') then raise exception 'Unknown use.'; end if;
  if batch ->> 'termsVersion' is distinct from pool.current_terms() then raise exception 'These rows were made under other terms: the team must agree to the current terms first.'; end if;
  since := pool.consent(team, u);
  if since is null then raise exception 'The team has not agreed to share data for this use.'; end if;
  if jsonb_typeof(rws) is distinct from 'array' then raise exception 'No rows.'; end if;
  cnt := jsonb_array_length(rws);
  if cnt > 5000 then raise exception 'At most 5,000 rows in one batch.'; end if;
  if exists (select 1 from pool.contributions c where c.team_id = team and c.use = u and c.action = 'contributed' and c.at > now() - interval '1 hour') then
    raise exception 'This use was sent less than an hour ago.';
  end if;
  for x in select * from jsonb_array_elements(rws) loop
    if jsonb_typeof(x) is distinct from 'object' or x ->> 'use' is distinct from u then raise exception 'A row is not for this use.'; end if;
    if coalesce(x ->> 'mode', '') not in ('ocean', 'air', 'road', 'warehouse') then raise exception 'A row has an unknown mode.'; end if;
    if coalesce(x ->> 'week', '') !~ '^[0-9]{4}-W[0-9]{2}$' then raise exception 'A row has no ISO week.'; end if;
    if coalesce(x ->> 'n', '') !~ '^[0-9]{1,8}$' or (x ->> 'n')::integer < 3 then raise exception 'A row stands for fewer than 3 records.'; end if;
    if u = 'lessons' then
      if x ? 'from' or x ? 'to' then raise exception 'Lessons rows carry no lane.'; end if;
    elsif length(coalesce(x ->> 'from', '')) not between 1 and 60 or length(coalesce(x ->> 'to', '')) not between 1 and 60 then
      raise exception 'A row has no region lane.';
    end if;
    if jsonb_typeof(x -> 'values') is distinct from 'object' then raise exception 'A row has no values.'; end if;
    for kv in select * from jsonb_each(x -> 'values') loop
      if not (kv.key = any (pool.value_keys(u))) then raise exception 'A row carries a value this use does not share: %', left(kv.key, 40); end if;
      if jsonb_typeof(kv.value) = 'number' then
        null;
      elsif jsonb_typeof(kv.value) = 'string' and length(kv.value #>> '{}') <= 60 then
        null;
      else
        raise exception 'A value must be a number or a short coded word.';
      end if;
    end loop;
  end loop;

  update pool.rows set superseded_at = now() where team_id = team and use = u and superseded_at is null;
  insert into pool.contributions (team_id, use, action, terms_version, consent_from, n_rows, digest, by_user)
  values (team, u, 'contributed', pool.current_terms(), since, cnt, md5(rws::text), auth.uid())
  returning id into cid;
  insert into pool.rows (team_id, contribution_id, use, mode, from_region, to_region, week, n, vals)
  select team, cid, u, j.r ->> 'mode', j.r ->> 'from', j.r ->> 'to', j.r ->> 'week', (j.r ->> 'n')::integer, j.r -> 'values'
  from jsonb_array_elements(rws) as j(r);
  return cnt;
end $$;

-- delete what the team no longer agrees to share; any member may run it (it only ever removes)
create function public.pool_withdraw(team uuid) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if public.role_in(team) is null then raise exception 'Not a member of this team.'; end if;
  return pool.purge(team);
end $$;

-- the team's own standing in the pool, per use
create function public.pool_status(team uuid)
returns table (use text, consented_from timestamptz, rows_held integer, contributed_at timestamptz, withdrawn_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.role_in(team) is null then raise exception 'Not a member of this team.'; end if;
  return query
  select u.use,
    pool.consent(team, u.use),
    (select count(*)::integer from pool.rows r where r.team_id = team and r.use = u.use and r.superseded_at is null),
    (select max(c.at) from pool.contributions c where c.team_id = team and c.use = u.use and c.action = 'contributed'),
    (select max(c.at) from pool.contributions c where c.team_id = team and c.use = u.use and c.action = 'withdrawn')
  from unnest(array['benchmarks', 'marketplace', 'models', 'lessons']) as u(use);
end $$;

-- two significant figures, like the shared rows: a pooled figure never carries more precision than one team sent
create function pool.sig2(v double precision) returns numeric
language sql immutable set search_path = '' as $$
  select case when v is null or v <= 0 then null else round(v::numeric, 1 - floor(log(10, v::numeric))::integer) end
$$;

-- pooled rate benchmarks, only where at least 5 teams and 20 prices stand behind a figure (#507); members of any team
create function public.pool_benchmarks()
returns table (mode text, from_region text, to_region text, unit text, week text, teams integer, prices integer, price_inr numeric, low_inr numeric, high_inr numeric)
language sql stable security definer set search_path = '' as $$
  with ok as (
    select t.team_id from (select distinct r.team_id from pool.rows r where r.use = 'benchmarks' and r.superseded_at is null) t
    where pool.consent(t.team_id, 'benchmarks') is not null
  )
  select r.mode, r.from_region, r.to_region, r.vals ->> 'unit', r.week,
    count(distinct r.team_id)::integer, sum(r.n)::integer,
    pool.sig2(percentile_cont(0.5) within group (order by (r.vals ->> 'priceInr')::numeric)),
    pool.sig2(percentile_cont(0.25) within group (order by (r.vals ->> 'priceInr')::numeric)),
    pool.sig2(percentile_cont(0.75) within group (order by (r.vals ->> 'priceInr')::numeric))
  from pool.rows r
  join ok on ok.team_id = r.team_id
  where r.use = 'benchmarks' and r.superseded_at is null
    and jsonb_typeof(r.vals -> 'priceInr') = 'number' and (r.vals ->> 'priceInr')::numeric > 0
    and exists (select 1 from public.memberships m where m.user_id = auth.uid())
  group by 1, 2, 3, 4, 5
  having count(distinct r.team_id) >= 5 and sum(r.n) >= 20
  order by 5 desc, 1, 2, 3, 4
$$;

-- ---------- training data versions (service role only) ----------

create function pool.make_version(u text) returns bigint
language sql security definer set search_path = '' as $$
  insert into pool.data_versions (use, max_row_id, n_rows, teams, digest)
  select u, coalesce(max(r.id), 0), count(*)::integer, count(distinct r.team_id)::integer, md5(coalesce(string_agg(r.id::text, ',' order by r.id), ''))
  from pool.rows r where r.use = u and r.superseded_at is null
  returning id
$$;

-- the rows a version froze, from teams that still agree to share that use (a withdrawal removes them from every version)
create function pool.version_rows(v bigint)
returns table (mode text, from_region text, to_region text, week text, n integer, vals jsonb)
language sql stable security definer set search_path = '' as $$
  select r.mode, r.from_region, r.to_region, r.week, r.n, r.vals
  from pool.data_versions d
  join pool.rows r on r.use = d.use and r.id <= d.max_row_id and (r.superseded_at is null or r.superseded_at > d.made_at)
  where d.id = v and pool.consent(r.team_id, r.use) is not null
$$;

create function pool.record_training(model text, v bigint, note jsonb default '{}'::jsonb) returns bigint
language sql security definer set search_path = '' as $$
  insert into pool.training_runs (model, data_version, note) values (model, v, coalesce(note, '{}'::jsonb)) returning id
$$;

revoke all on all functions in schema pool from public, anon, authenticated;
grant execute on function pool.make_version(text), pool.version_rows(bigint), pool.record_training(text, bigint, jsonb) to service_role;

revoke all on function public.pool_contribute(uuid, jsonb), public.pool_withdraw(uuid), public.pool_status(uuid), public.pool_benchmarks() from public, anon;
grant execute on function public.pool_contribute(uuid, jsonb), public.pool_withdraw(uuid), public.pool_status(uuid), public.pool_benchmarks() to authenticated;
