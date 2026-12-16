-- The scheduled worker (issue #11): a Supabase Edge Function that watches each team's live workspace with no
-- browser open, raises radar warnings and drafts ops plans for a person to approve (supabase/functions/worker,
-- server/worker). It writes with the service-role key, so it is not a signed-in user.

-- 1. Documents the worker writes have no auth user. Browsers are unaffected: the insert policy still requires
--    written_by = auth.uid() for every signed-in writer, and the trigger still stamps it.
alter table public.docs alter column written_by drop not null;

-- 2. Claude calls made by the worker belong to the team, not to a person, and have their own daily budget
--    (WORKER_DAILY_BUDGET_USD, default 5). Admins already read every call of their team.
alter table public.ai_calls alter column user_id drop not null;
alter table public.ai_calls add column unattended boolean not null default false;
alter table public.ai_calls add constraint ai_calls_who check (unattended or user_id is not null);
create index ai_calls_unattended_day on public.ai_calls (team_id, at) where unattended;

-- 3. One row per team per run, so a failure is recorded somewhere a person can see it: the health check
--    (GET on the function, watched by .github/workflows/worker-health.yml) reads the latest rows, and an
--    admin can read their team's. A run that fails before it reaches any team has a null team_id.
create table public.worker_runs (
  id bigint generated always as identity primary key,
  run_id uuid not null,
  team_id uuid references public.teams (id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null check (status in ('ok', 'error')),
  live_shipments integer not null default 0,
  incidents integer not null default 0,
  raised integer not null default 0,
  plans integer not null default 0,
  ai text not null default 'none' check (ai in ('none', 'claude', 'rules')),
  ms integer not null default 0,
  detail text check (length(detail) <= 500)
);
create index worker_runs_recent on public.worker_runs (started_at desc);

alter table public.worker_runs enable row level security;
create policy "admins read their team's runs" on public.worker_runs for select to authenticated
  using (team_id is not null and public.role_in(team_id) = 'admin');
