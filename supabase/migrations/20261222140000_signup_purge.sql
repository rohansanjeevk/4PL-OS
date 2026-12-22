-- The 30-day purge of empty self-serve sign-ups (issue #495, second slice). Kernel side: SIGNUP_PURGE_DAYS in
-- src/kernel/plans.ts; called by the scheduled worker (server/worker/run.ts, purgeSignups).
--
--   purge_empty_signups()   service role only. Deletes each team that
--                             - was started through start_shipper_team (a team_signups row) and is a shipper team,
--                             - signed up 30 days ago or more,
--                             - holds nothing beyond its own setup: its only documents are the sign-up's
--                               TEAM_PLAN_SET (via 'signup') and the founder's TEAM_MEMBER_SET, live, as
--                               start_shipper_team writes them. Any other document, in any collection and either
--                               workspace (sandbox included), keeps the team, as do a moved plan (via 'admin'), a second
--                               member, an invitation, a client portal user, an EDI file logged or a file in its
--                               Storage folders.
--                           Deleting the team takes its memberships and documents with it (on delete cascade). The
--                           person's sign-in is not deleted. team_signups keeps its row (team_id set null), so the
--                           rate limits still hold. Returns the teams purged.
--   signup_purges           one row per team purged: the team's id and name, the sign-up, and when. Written before the
--                           delete, in the same statement, so the record and the delete stand or fall together. No
--                           policies: the owner reads it with the service role or the SQL editor. The worker also
--                           writes a line to worker_runs for each run that purged a team.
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

-- the documents start_shipper_team itself leaves in a team: the Free plan and the founder's membership, live
create function public.signup_setup_doc(data jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(data ->> 'kind' = 'event'
    and data -> 'event' ->> 'ws' = 'live'
    and ((data -> 'event' ->> 'type' = 'TEAM_PLAN_SET' and data -> 'event' ->> 'via' = 'signup' and data -> 'event' ->> 'plan' = 'free')
         or data -> 'event' ->> 'type' = 'TEAM_MEMBER_SET'), false)
$$;
revoke all on function public.signup_setup_doc(jsonb) from public, anon, authenticated;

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
    if exists (select 1 from public.docs d where d.team_id = r.tid and d.collection = 'events' and d.data ->> 'kind' = 'event'
                 and d.data -> 'event' ->> 'type' = 'TEAM_MEMBER_SET'
                 and d.data -> 'event' ->> 'userId' is distinct from (select m.user_id::text from public.memberships m where m.team_id = r.tid limit 1))
       or exists (select 1 from public.docs d where d.team_id = r.tid and not (d.collection = 'events' and public.signup_setup_doc(d.data)))
       or (select count(*) from public.memberships m where m.team_id = r.tid) > 1
       or exists (select 1 from public.team_invites i where i.team_id = r.tid)
       or exists (select 1 from public.client_members c where c.team_id = r.tid)
       or exists (select 1 from public.edi_files f where f.team_id = r.tid)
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
