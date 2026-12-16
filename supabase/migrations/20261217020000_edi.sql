-- EDI and file drops (issue #105). Each team has a folder in the private Storage bucket "edi":
--   <team_id>/inbox/       where partners or people drop files (Storage's S3-compatible endpoint, or the dashboard)
--   <team_id>/processed/   files the scheduled worker has read
--   <team_id>/rejected/    files it could not read, with the reason in edi_files
-- The worker never deletes a file. An SFTP bridge into the inbox comes later.

insert into storage.buckets (id, name, public) values ('edi', 'edi', false) on conflict (id) do nothing;

-- a team's contributors and admins drop files in its inbox; members read the team's folder
create policy "contributors drop EDI files in their team's inbox" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'edi'
    and (storage.foldername(name))[2] = 'inbox'
    and exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.team_id::text = (storage.foldername(name))[1] and m.role in ('contributor', 'admin'))
  );
create policy "members read their team's EDI files" on storage.objects for select to authenticated
  using (
    bucket_id = 'edi'
    and exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.team_id::text = (storage.foldername(name))[1])
  );

-- every file the worker has looked at, and what came of it. A file dropped twice (same bytes) is read once.
create table public.edi_files (
  id bigint generated always as identity primary key,
  team_id uuid not null references public.teams (id) on delete cascade,
  name text not null,
  path text not null, -- where the file is now (processed/ or rejected/)
  sha256 text not null,
  format text not null,
  status text not null check (status in ('ok', 'rejected')),
  reason text check (char_length(reason) <= 500),
  milestones integer not null default 0,
  staged integer not null default 0,
  ignored integer not null default 0,
  known integer not null default 0,
  invoices integer not null default 0,
  event_ids text[] not null default '{}',
  staging_id text,
  processed_at timestamptz not null default now(),
  unique (team_id, sha256)
);
alter table public.edi_files enable row level security;
create policy "members read their team's EDI log" on public.edi_files for select to authenticated using (public.role_in(team_id) is not null);

alter table public.worker_runs add column edi_files integer not null default 0;
