-- The 30-day purge of empty self-serve sign-ups (issue #495, second slice). Kernel side: SIGNUP_PURGE_DAYS in
-- src/kernel/plans.ts; called by the scheduled worker (server/worker/run.ts, purgeSignups).
--
--   purge_empty_signups()   service role only. Deletes each team that
--                             - was started through start_shipper_team (a team_signups row) and is a shipper team,
--                             - signed up 30 days ago or more,
--                             - holds nothing beyond its own setup. Its documents may only be what sign-up and the
--                               scheduled worker leave in every team: the sign-up's TEAM_PLAN_SET (via 'signup', Free)
--                               and the founder's TEAM_MEMBER_SET, and the worker's own feed records (world news scans
--                               and signals, written by 'system', and the weather feed's, by 'worker:open-meteo'). Any
--                               other document, in any collection and either workspace (sandbox included), keeps the
--                               team, as does a moved plan (via 'admin'). So does a row in any other table that refers
--                               to the team (found from the foreign keys, so a table added later keeps a team too),
--                               except worker_runs and team_signups, a second member, or a file in its Storage folders.
--                           Deleting the team takes its memberships and documents with it (on delete cascade). The
--                           person's sign-in is not deleted. team_signups keeps its row (team_id set null), so the
--                           rate limits still hold. Returns the teams purged.
--   signup_purges           one row per team purged: the team's id and name, the sign-up, and when. Written just
--                           before the delete, in the same transaction, so the record and the delete stand or fall
--                           together. No policies: the owner reads it with the service role or the SQL editor. The
--                           worker also writes a line to worker_runs for each run that purged a team.
-- A team that was not started by self-serve sign-up is never touched.

create table public.signup_purges (
  id bigint generated always as identity primary key,
  team_id uuid not null, -- no reference: the team is gone
  team_name text not null,
  signup_id bigint references public.team_signups (id) on delete set null,
  signed_up_at timestamptz not null,
  purged_at timestamptz not null default now()
);
alter table public.signup_purges enable row level security;
-- no policies: only purge_empty_signups writes it; the owner reads it with the service role

-- the documents a team that nobody has used still holds: what start_shipper_team writes (the Free plan and the
-- founder's membership, live) and the records the scheduled worker's feeds write into every team
create function public.signup_setup_doc(data jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(data ->> 'kind' = 'event' and (
    (data -> 'event' ->> 'ws' = 'live'
      and ((data -> 'event' ->> 'type' = 'TEAM_PLAN_SET' and data -> 'event' ->> 'via' = 'signup' and data -> 'event' ->> 'plan' = 'free')
           or data -> 'event' ->> 'type' = 'TEAM_MEMBER_SET'))
    or (data -> 'event' ->> 'actor' = 'system' and data -> 'event' ->> 'type' in ('NEWS_SCAN', 'NEWS_SIGNAL', 'NEWS_ATTENTION', 'NEWS_TRIAGED'))
    or (data -> 'event' ->> 'actor' = 'worker:open-meteo' and data -> 'event' ->> 'type' in ('WEATHER_FEED_RUN', 'WEATHER_WARNING_SET'))
  ), false)
$$;
revoke all on function public.signup_setup_doc(jsonb) from public, anon, authenticated;

-- whether any table other than teams, memberships, docs, worker_runs and team_signups holds a row for the team; every
-- foreign key to teams is looked at, so a table added later keeps an unused team rather than being deleted with it
create function public.team_has_rows(team uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  k record;
  found boolean;
begin
  for k in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_catalog.pg_constraint c
    join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.teams'::regclass and array_length(c.conkey, 1) = 1
      and c.conrelid not in ('public.memberships'::regclass, 'public.docs'::regclass, 'public.worker_runs'::regclass, 'public.team_signups'::regclass)
  loop
    execute format('select exists (select 1 from %s where %I = $1)', k.tbl, k.col) into found using team;
    if found then return true; end if;
  end loop;
  return false;
end $$;
revoke all on function public.team_has_rows(uuid) from public, anon, authenticated;

create function public.purge_empty_signups() returns table (team_id uuid, team_name text, signed_up_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  keep_days constant int := 30; -- SIGNUP_PURGE_DAYS in src/kernel/plans.ts
  r record;
begin
  for r in
    select s.id as signup_id, s.team_id as tid, s.created_at as at, t.name as nm
    from public.team_signups s
    join public.teams t on t.id = s.team_id
    where s.created_at <= now() - make_interval(days => keep_days)
      and t.kind = 'shipper'
    order by s.created_at
    for update of t skip locked -- a team being changed right now is left for the next run
  loop
    -- nothing beyond its own setup, checked while the team row is locked
    if (select count(*) from public.memberships m where m.team_id = r.tid) > 1
       or exists (select 1 from public.docs d where d.team_id = r.tid and not (d.collection = 'events' and public.signup_setup_doc(d.data)))
       or exists (select 1 from public.docs d where d.team_id = r.tid and d.data -> 'event' ->> 'type' = 'TEAM_MEMBER_SET'
                    and d.data -> 'event' ->> 'userId' is distinct from (select m.user_id::text from public.memberships m where m.team_id = r.tid limit 1))
       or public.team_has_rows(r.tid)
       or exists (select 1 from storage.objects o where (storage.foldername(o.name))[1] = r.tid::text) then
      continue;
    end if;
    insert into public.signup_purges (team_id, team_name, signup_id, signed_up_at) values (r.tid, r.nm, r.signup_id, r.at);
    delete from public.teams t where t.id = r.tid;
    team_id := r.tid;
    team_name := r.nm;
    signed_up_at := r.at;
    return next;
  end loop;
end $$;
revoke all on function public.purge_empty_signups() from public, anon, authenticated;
grant execute on function public.purge_empty_signups() to service_role;
