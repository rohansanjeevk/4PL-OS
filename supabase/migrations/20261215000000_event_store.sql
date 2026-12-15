-- The 4PL OS store: the same documents the browser writes through the Backend seam (src/kernel/store.ts),
-- kept per team, with roles enforced here by row-level security, not in the browser.
--
--   teams        a 4PL team; everything it writes is private to its members (the live workspace included)
--   memberships  who is in which team, as viewer, contributor or admin
--   docs         one row per document: collection (events, telemetry, staging, archive), id, data as sent
--
-- Rules carried over from the app:
--   - events are append-only: a document in events is never updated, and a repeated write of the same id is
--     ignored (the provider sends ON CONFLICT DO NOTHING). Ids are deterministic, so a retry is harmless.
--   - data is stored exactly as sent, so the ws field on events comes back unchanged.
--   - an event document may be deleted only by compaction: every shipment in it already has an archive doc.

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  created_at timestamptz not null default now()
);

create type public.team_role as enum ('viewer', 'contributor', 'admin');

create table public.memberships (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.team_role not null default 'viewer',
  display_name text,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index memberships_user on public.memberships (user_id);

create table public.docs (
  team_id uuid not null references public.teams (id) on delete cascade,
  collection text not null check (collection in ('events', 'telemetry', 'staging', 'archive')),
  id text not null check (length(id) between 1 and 200),
  data jsonb not null check (pg_column_size(data) <= 1048576),
  written_by uuid not null default auth.uid() references auth.users (id),
  updated_at timestamptz not null default now(),
  primary key (team_id, collection, id)
);

-- ---------- helpers (security definer so policies can read memberships without recursion) ----------

create function public.role_in(team uuid) returns public.team_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.memberships m where m.team_id = team and m.user_id = auth.uid()
$$;

create function public.can_write(team uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.role_in(team) in ('contributor', 'admin'), false)
$$;

-- The shipments an event document holds: one event, or a batch of them.
create function public.doc_shipments(data jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct s), '{}') from (
    select data -> 'event' ->> 'shipmentId' as s where data ->> 'kind' = 'event'
    union all
    select e ->> 'shipmentId' from jsonb_array_elements(case when data ->> 'kind' = 'batch' then data -> 'events' else '[]'::jsonb end) e
  ) x where s is not null
$$;

create function public.all_archived(team uuid, data jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select cardinality(public.doc_shipments(data)) > 0 and not exists (
    select 1 from unnest(public.doc_shipments(data)) s
    where not exists (select 1 from public.docs a where a.team_id = team and a.collection = 'archive' and a.id = s)
  )
$$;

-- ---------- row-level security ----------

alter table public.teams enable row level security;
alter table public.memberships enable row level security;
alter table public.docs enable row level security;

create policy "members see their team" on public.teams for select to authenticated
  using (public.role_in(id) is not null);

create policy "members see their team's members" on public.memberships for select to authenticated
  using (public.role_in(team_id) is not null);
create policy "admins add members" on public.memberships for insert to authenticated
  with check (public.role_in(team_id) = 'admin');
create policy "admins change members" on public.memberships for update to authenticated
  using (public.role_in(team_id) = 'admin') with check (public.role_in(team_id) = 'admin');
create policy "admins remove members" on public.memberships for delete to authenticated
  using (public.role_in(team_id) = 'admin');

create policy "members read" on public.docs for select to authenticated
  using (public.role_in(team_id) is not null);
create policy "contributors write" on public.docs for insert to authenticated
  with check (public.can_write(team_id) and written_by = auth.uid());
create policy "contributors update all but events" on public.docs for update to authenticated
  using (public.can_write(team_id) and collection <> 'events')
  with check (public.can_write(team_id) and collection <> 'events' and written_by = auth.uid());
create policy "contributors delete telemetry and staging" on public.docs for delete to authenticated
  using (public.can_write(team_id) and collection in ('telemetry', 'staging'));
create policy "compaction deletes archived events" on public.docs for delete to authenticated
  using (public.can_write(team_id) and collection = 'events' and public.all_archived(team_id, data));

-- updated_at and written_by follow every write
create function public.docs_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  new.written_by := coalesce(auth.uid(), new.written_by);
  return new;
end $$;
create trigger docs_touch before insert or update on public.docs for each row execute function public.docs_touch();

-- the first admin of a new team is the person who creates it
create function public.create_team(team_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  insert into public.teams (name) values (team_name) returning id into t;
  insert into public.memberships (team_id, user_id, role) values (t, auth.uid(), 'admin');
  return t;
end $$;
revoke all on function public.create_team(text) from public, anon;
grant execute on function public.create_team(text) to authenticated;

-- realtime: changes to docs reach signed-in members (row-level security applies to what each one receives)
alter table public.docs replica identity full;
alter publication supabase_realtime add table public.docs;
