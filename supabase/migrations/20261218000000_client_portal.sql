-- Separate data per client organisation (issue #106), the ground the client portal (#12) builds on.
--
-- Portal users are NOT team members. Every existing policy grants reads to anyone with a role in
-- memberships, so portal users live in their own table, client_members, and start with no access to docs,
-- runs, files or anything else. What they may read is a separate, client-safe copy of the event log:
--
--   client_members   a portal user and the one client organisation they belong to, per team (admins manage)
--   shipment_clients which client each shipment belongs to, from its SHIPMENT_CREATED (a shipment has one client:
--                    consolidation groups orders by client)
--   client_events    the client-safe copy: written only by the trigger below, from an allowlist
--
-- The copy is built from an allowlist, never a denylist, so a money field added later cannot leak (rule 11):
--   - only live events (rule 8: a portal never shows simulated figures);
--   - only SHIPMENT_CREATED, MILESTONE, POD_UPLOADED and CLIENT_NOTICE_APPROVED;
--   - each rebuilt from named fields; open maps (refs, leg details) keep only named keys; free-text notes,
--     actors and anything about cost, rates, tenders, invoices, billing or margin never enter.
-- Events of a shipment whose creation has not arrived yet are not copied; rebuild_client_events(team) repairs that.

create table public.client_members (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null check (length(client_id) between 1 and 60),
  display_name text,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index client_members_user on public.client_members (user_id);

create table public.shipment_clients (
  team_id uuid not null references public.teams (id) on delete cascade,
  shipment_id text not null,
  client_id text not null,
  primary key (team_id, shipment_id)
);

create table public.client_events (
  team_id uuid not null references public.teams (id) on delete cascade,
  client_id text not null,
  id text not null,
  shipment_id text,
  type text not null,
  data jsonb not null,
  recorded_at bigint not null,
  primary key (team_id, client_id, id)
);
create index client_events_read on public.client_events (team_id, client_id, recorded_at);

-- ---------- the allowlist ----------

-- only named keys of an open map
create function public.pick(m jsonb, keys text[]) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(coalesce(m, '{}'::jsonb)) as e(k, v)
  where k = any (keys) and jsonb_typeof(v) in ('string', 'number', 'boolean')
$$;

-- the client-safe form of one event, or null when it is not for clients
create function public.client_safe(e jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when e ->> 'ws' is distinct from 'live' then null
    when e ->> 'type' = 'SHIPMENT_CREATED' then base || jsonb_build_object('plan', jsonb_strip_nulls(jsonb_build_object(
      'ref', e #> '{plan,ref}', 'clientId', e #> '{plan,clientId}', 'origin', e #> '{plan,origin}',
      'destination', e #> '{plan,destination}', 'incoterm', e #> '{plan,incoterm}',
      'weightKg', e #> '{plan,weightKg}', 'pieces', e #> '{plan,pieces}',
      'refs', public.pick(e #> '{plan,refs}', array['PO', 'MBL', 'HBL', 'MAWB', 'HAWB', 'Container', 'LR']),
      'legs', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'seq', l -> 'seq', 'mode', l -> 'mode', 'partyId', l -> 'partyId', 'from', l -> 'from', 'to', l -> 'to',
          'milestones', (select coalesce(jsonb_agg(jsonb_build_object('code', m -> 'code', 'plannedAt', m -> 'plannedAt', 'locationId', m -> 'locationId')), '[]'::jsonb)
                         from jsonb_array_elements(coalesce(l -> 'milestones', '[]'::jsonb)) m),
          'details', public.pick(l -> 'details', array['vessel', 'voyage', 'container', 'flight', 'equipment', 'vehicle', 'lr', 'pallets'])
        ))), '[]'::jsonb) from jsonb_array_elements(coalesce(e #> '{plan,legs}', '[]'::jsonb)) l),
      'lines', (select jsonb_agg(jsonb_build_object('sku', x -> 'sku', 'description', x -> 'description', 'qty', x -> 'qty', 'needBy', x -> 'needBy', 'site', x -> 'site', 'po', x -> 'po'))
                from jsonb_array_elements(case when jsonb_typeof(e #> '{plan,lines}') = 'array' then e #> '{plan,lines}' else '[]'::jsonb end) x)
    )))
    when e ->> 'type' = 'MILESTONE' then base || jsonb_strip_nulls(jsonb_build_object(
      'classifier', e -> 'classifier', 'code', e -> 'code', 'legSeq', e -> 'legSeq', 'at', e -> 'at',
      'locationId', e -> 'locationId', 'pod', e -> 'pod'))
    when e ->> 'type' = 'POD_UPLOADED' then base || jsonb_build_object('legSeq', e -> 'legSeq')
    when e ->> 'type' = 'CLIENT_NOTICE_APPROVED' then base || jsonb_strip_nulls(jsonb_build_object(
      'clientId', e -> 'clientId', 'kind', e -> 'kind', 'subject', e -> 'subject', 'body', e -> 'body',
      'driftH', e -> 'driftH', 'periodFrom', e -> 'periodFrom', 'periodTo', e -> 'periodTo'))
    else null
  end
  from (select jsonb_strip_nulls(jsonb_build_object(
    'id', e -> 'id', 'aggregateId', e -> 'aggregateId', 'shipmentId', e -> 'shipmentId', 'type', e -> 'type',
    'occurredAt', e -> 'occurredAt', 'recordedAt', e -> 'recordedAt', 'source', e -> 'source', 'ws', e -> 'ws')) as base) b
$$;

-- the events of one stored document: one event, or a batch
create function public.doc_events(data jsonb) returns setof jsonb
language sql immutable set search_path = '' as $$
  select data -> 'event' where data ->> 'kind' = 'event'
  union all
  select e from jsonb_array_elements(case when data ->> 'kind' = 'batch' then data -> 'events' else '[]'::jsonb end) e
$$;

-- copy the client-safe events of one document; creations first, so a batch with its own shipments works
create function public.copy_client_events(team uuid, data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.shipment_clients (team_id, shipment_id, client_id)
  select team, e ->> 'shipmentId', e #>> '{plan,clientId}' from public.doc_events(data) e
  where e ->> 'type' = 'SHIPMENT_CREATED' and e ->> 'ws' = 'live' and e ->> 'shipmentId' is not null and e #>> '{plan,clientId}' is not null
  on conflict do nothing;

  insert into public.client_events (team_id, client_id, id, shipment_id, type, data, recorded_at)
  select team, c, s ->> 'id', s ->> 'shipmentId', s ->> 'type', s, coalesce(floor((s ->> 'recordedAt')::numeric)::bigint, 0)
  from (
    select public.client_safe(e) as s,
      case
        when e ->> 'type' = 'CLIENT_NOTICE_APPROVED' then
          -- a notice about a shipment must be for that shipment's own client
          case when sc.client_id is null or sc.client_id = e ->> 'clientId' then e ->> 'clientId' end
        else sc.client_id
      end as c
    from public.doc_events(data) e
    left join public.shipment_clients sc on sc.team_id = team and sc.shipment_id = e ->> 'shipmentId'
  ) x
  where s is not null and c is not null and s ->> 'id' is not null
  on conflict do nothing;
end $$;
revoke all on function public.copy_client_events(uuid, jsonb) from public, anon, authenticated;

create function public.docs_copy_client() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- the event log comes first: a failure here must never stop an event from being stored; it is reported,
  -- and rebuild_client_events(team) repairs the copy
  if new.collection = 'events' then
    begin
      perform public.copy_client_events(new.team_id, new.data);
    exception when others then
      raise warning 'client copy skipped for %/%: %', new.team_id, new.id, sqlerrm;
    end;
  end if;
  return null;
end $$;
create trigger docs_copy_client after insert on public.docs for each row execute function public.docs_copy_client();

-- fill in what a team's copy is missing, from its stored events and archive (events stored before their
-- shipment's creation, or a copy skipped by an error); creations go first so every event finds its client.
-- It only adds: it never deletes, because realtime sends delete notices without row-level security, and their
-- keys name other clients. A change to the allowlist that must alter existing rows is its own migration.
create function public.rebuild_client_events(team uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is not null and public.role_in(team) is distinct from 'admin' then raise exception 'admins only'; end if;
  perform public.copy_client_events(team, jsonb_build_object('kind', 'batch', 'events', coalesce(jsonb_agg(e), '[]'::jsonb)))
  from (select e from public.docs d, public.doc_events(d.data) e where d.team_id = team and d.collection = 'events' and e ->> 'type' = 'SHIPMENT_CREATED') x;
  perform public.copy_client_events(team, d.data) from public.docs d where d.team_id = team and d.collection = 'events';
  -- archived shipments keep their full event list in the archive doc
  perform public.copy_client_events(team, jsonb_build_object('kind', 'batch', 'events', d.data -> 'events'))
  from public.docs d where d.team_id = team and d.collection = 'archive' and jsonb_typeof(d.data -> 'events') = 'array';
  select count(*) into n from public.client_events where team_id = team;
  return n;
end $$;
revoke all on function public.rebuild_client_events(uuid) from public, anon;
grant execute on function public.rebuild_client_events(uuid) to authenticated;

-- ---------- row-level security ----------

create function public.my_client(team uuid) returns text
language sql stable security definer set search_path = '' as $$
  select cm.client_id from public.client_members cm where cm.team_id = team and cm.user_id = auth.uid()
$$;

alter table public.client_members enable row level security;
alter table public.shipment_clients enable row level security;
alter table public.client_events enable row level security;

create policy "admins and the person see portal members" on public.client_members for select to authenticated
  using (user_id = auth.uid() or public.role_in(team_id) = 'admin');
create policy "admins add portal members" on public.client_members for insert to authenticated
  with check (public.role_in(team_id) = 'admin');
create policy "admins change portal members" on public.client_members for update to authenticated
  using (public.role_in(team_id) = 'admin') with check (public.role_in(team_id) = 'admin');
create policy "admins remove portal members" on public.client_members for delete to authenticated
  using (public.role_in(team_id) = 'admin');

create policy "members read" on public.shipment_clients for select to authenticated
  using (public.role_in(team_id) is not null);

-- a portal user reads their own client's copy; team members may read all of it (to preview the portal)
create policy "a client reads its own" on public.client_events for select to authenticated
  using (client_id = public.my_client(team_id) or public.role_in(team_id) is not null);
-- no insert, update or delete policies: only the trigger writes

alter table public.client_events replica identity full;
alter publication supabase_realtime add table public.client_events;

-- ---------- backfill what is already stored ----------
select public.rebuild_client_events(id) from public.teams;
