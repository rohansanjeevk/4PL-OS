-- Client portal quotes on the team's own lanes (issue #380). Lanes the team defines (#370) are REF_LANE_SET
-- events in the live log; the portal page runs without the kernel and reads only what the database gives a client
-- user, so until now it offered the simulator's sample lanes and the server accepted any route.
--
--   team_reference              the current state of each live lane, place and client the team defined, folded
--                               from the event log by a trigger on docs (newest recordedAt wins, then the
--                               event id, the same order as the projector). No policies: only the functions below
--                               read it, so a client never sees which other clients a lane is open to.
--   portal_reference(team)      for a client user: the lanes open to their client (legs: mode, from, to only),
--                               the team's own places those lanes use, and their client's name
--   request_portal_quote        the same as in …_portal_quotes.sql, plus one check: the request's route and main
--                               mode must be a lane open to the caller's client (requestRoutes and requestErrors in
--                               src/kernel/portalquote.ts; keep the two in step)
--
-- A lane with no clients named is open to every client (laneServes in src/kernel/lanes.ts). Its main mode is sea
-- when any leg is sea, else air when any leg is air, else road.

create table public.team_reference (
  team_id uuid not null references public.teams (id) on delete cascade,
  kind text not null check (kind in ('lane', 'location', 'client')),
  id text not null,
  data jsonb not null,
  removed boolean not null default false,
  recorded_at bigint not null,
  event_id text not null,
  primary key (team_id, kind, id)
);
alter table public.team_reference enable row level security;
-- no policies: read only through security definer functions

-- fold the live reference events of one stored document into team_reference; a newer state wins
create function public.fold_team_reference(team uuid, data jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.team_reference as t (team_id, kind, id, data, removed, recorded_at, event_id)
  select distinct on (kind, rid) team, kind, rid, obj, removed, rec, eid
  from (
    select case e ->> 'type' when 'REF_LANE_SET' then 'lane' when 'REF_LOCATION_SET' then 'location' else 'client' end as kind,
      o as obj, o ->> 'id' as rid, coalesce(e -> 'removed' = 'true'::jsonb, false) as removed,
      coalesce(floor((e ->> 'recordedAt')::numeric)::bigint, 0) as rec, e ->> 'id' as eid
    from public.doc_events(data) e,
      lateral (select case e ->> 'type' when 'REF_LANE_SET' then e -> 'lane' when 'REF_LOCATION_SET' then e -> 'location' else e -> 'client' end as o) x
    where e ->> 'ws' = 'live' and e ->> 'type' in ('REF_LANE_SET', 'REF_LOCATION_SET', 'REF_CLIENT_SET')
      and jsonb_typeof(o) = 'object' and jsonb_typeof(o -> 'id') = 'string' and e ->> 'id' is not null
      and (e ->> 'type' <> 'REF_LANE_SET' or jsonb_typeof(o -> 'legs') = 'array')
  ) y
  order by kind, rid, rec desc, eid collate "C" desc
  on conflict (team_id, kind, id) do update set data = excluded.data, removed = excluded.removed, recorded_at = excluded.recorded_at, event_id = excluded.event_id
  where excluded.recorded_at > t.recorded_at or (excluded.recorded_at = t.recorded_at and excluded.event_id collate "C" >= t.event_id collate "C")
$$;
revoke all on function public.fold_team_reference(uuid, jsonb) from public, anon, authenticated;

-- fold a team's whole log again (after a stored reference event is deleted or replaced)
create function public.rebuild_team_reference(team uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.team_reference where team_id = team;
  if not exists (select 1 from public.teams where id = team) then return; end if;
  perform public.fold_team_reference(team, jsonb_build_object('kind', 'batch', 'events', coalesce(jsonb_agg(e), '[]'::jsonb)))
  from public.docs d, public.doc_events(d.data) e
  where d.team_id = team and d.collection = 'events' and e ->> 'type' in ('REF_LANE_SET', 'REF_LOCATION_SET', 'REF_CLIENT_SET');
end $$;
revoke all on function public.rebuild_team_reference(uuid) from public, anon, authenticated;

create function public.has_reference_events(data jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select exists (select 1 from public.doc_events(data) e where e ->> 'type' in ('REF_LANE_SET', 'REF_LOCATION_SET', 'REF_CLIENT_SET'))
$$;

create function public.docs_fold_reference() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- as with the client copy, a failure here must never stop an event from being stored
  begin
    if tg_op in ('UPDATE', 'DELETE') and old.collection = 'events' and public.has_reference_events(old.data) then
      perform public.rebuild_team_reference(old.team_id);
    elsif tg_op in ('INSERT', 'UPDATE') and new.collection = 'events' then
      perform public.fold_team_reference(new.team_id, new.data);
    end if;
  exception when others then
    raise warning 'reference fold skipped for %: %', coalesce(new.team_id, old.team_id), sqlerrm;
  end;
  return null;
end $$;
create trigger docs_fold_reference after insert or update or delete on public.docs for each row execute function public.docs_fold_reference();

-- whether a lane is open to a client: no clients named means every client
create function public.lane_serves(lane jsonb, client text) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(lane -> 'clients') is distinct from 'array' or jsonb_array_length(lane -> 'clients') = 0 or (lane -> 'clients') ? client
$$;

-- a lane's main mode, as requestRoutes works it out
create function public.lane_main_mode(legs jsonb) returns text
language sql immutable set search_path = '' as $$
  select case when legs @> '[{"mode": "ocean"}]' then 'ocean' when legs @> '[{"mode": "air"}]' then 'air' else 'road' end
$$;

-- ---------- what a client user may know of the team's lanes ----------
create function public.portal_reference(team uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  c text := public.my_client(team);
  lanes jsonb;
  places jsonb;
  client jsonb;
begin
  if c is null then raise exception 'Only a client user of this team can see its lanes.' using errcode = '42501'; end if;
  -- id and legs only: never the label (it may name another client) or the list of clients
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'legs',
      (select coalesce(jsonb_agg(public.pick(l, array['mode', 'from', 'to']) order by n), '[]'::jsonb) from jsonb_array_elements(r.data -> 'legs') with ordinality as z(l, n)))
    order by r.id), '[]'::jsonb)
  into lanes
  from public.team_reference r
  where r.team_id = team and r.kind = 'lane' and not r.removed and public.lane_serves(r.data, c) and jsonb_array_length(r.data -> 'legs') > 0;

  select coalesce(jsonb_agg(public.pick(r.data, array['id', 'name', 'code', 'kind', 'country', 'lat', 'lon', 'tz']) order by r.id), '[]'::jsonb)
  into places
  from public.team_reference r
  where r.team_id = team and r.kind = 'location' and not r.removed
    and r.id in (select p from jsonb_array_elements(lanes) a, jsonb_array_elements(a -> 'legs') l, lateral (values (l ->> 'from'), (l ->> 'to')) v(p));

  select public.pick(r.data, array['id', 'name']) into client
  from public.team_reference r where r.team_id = team and r.kind = 'client' and r.id = c and not r.removed;

  return jsonb_strip_nulls(jsonb_build_object('lanes', lanes, 'places', places, 'client', client));
end $$;
revoke all on function public.portal_reference(uuid) from public, anon;
grant execute on function public.portal_reference(uuid) to authenticated;

-- ---------- a client asks for a quote: as in …_portal_quotes.sql, plus the lane check ----------
create or replace function public.request_portal_quote(team uuid, request jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c text := public.my_client(team);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  rid text := request ->> 'id';
  eid text;
  r jsonb;
  ev jsonb;
begin
  if c is null then raise exception 'Only a client user of this team can ask for a quote.' using errcode = '42501'; end if;
  if rid is null or rid !~ '^qr_[a-z0-9]{6,40}$' then raise exception 'The request has no valid id.'; end if;
  eid := 'evt_portal_qr_' || substr(rid, 4);
  -- the same request again is harmless; a request id another client already used is not theirs to reuse
  if exists (select 1 from public.docs d where d.team_id = team and d.collection = 'events' and d.id = eid) then
    if exists (select 1 from public.client_events x where x.team_id = team and x.client_id = c and x.id = eid) then return eid; end if;
    raise exception 'Please send the request again.';
  end if;
  if coalesce(request ->> 'mode', '') not in ('ocean', 'air', 'road') then raise exception 'Choose sea, air or road.'; end if;
  if coalesce(request ->> 'from', '') !~ '^[A-Za-z0-9_.-]{2,20}$' then raise exception 'Choose where it starts.'; end if;
  if coalesce(request ->> 'to', '') !~ '^[A-Za-z0-9_.-]{2,20}$' then raise exception 'Choose where it goes.'; end if;
  if request ->> 'from' = request ->> 'to' then raise exception 'Start and end must be different places.'; end if;
  -- #380: only on a lane the team defined and opened to this client, so an accepted quote's order can be planned
  if not exists (
    select 1 from public.team_reference l
    where l.team_id = team and l.kind = 'lane' and not l.removed and public.lane_serves(l.data, c)
      and jsonb_array_length(l.data -> 'legs') > 0
      and l.data #>> '{legs,0,from}' = request ->> 'from'
      and (l.data -> 'legs') -> (jsonb_array_length(l.data -> 'legs') - 1) ->> 'to' = request ->> 'to'
      and public.lane_main_mode(l.data -> 'legs') = request ->> 'mode'
  ) then raise exception 'There is no lane for that route and mode yet. Choose another, or ask your logistics team.'; end if;
  if not public.num_between(request -> 'readyAt', t - 2 * 86400000, t + 365 * 86400000::bigint) then raise exception 'The ready date must be from today to a year ahead.'; end if;
  if not public.num_between(request -> 'requiredAt', t - 2 * 86400000, t + 400 * 86400000::bigint)
     or (request ->> 'requiredAt')::numeric <= (request ->> 'readyAt')::numeric then raise exception 'The delivery date must be after the ready date.'; end if;
  if length(btrim(coalesce(request ->> 'description', ''))) not between 1 and 200 then raise exception 'Say what the goods are, in up to 200 characters.'; end if;
  if not public.num_between(request -> 'pieces', 1, 100000) or (request ->> 'pieces')::numeric % 1 <> 0 then raise exception 'Pieces must be a whole number from 1 to 100,000.'; end if;
  if not public.num_between(request -> 'weightKg', 0.1, 1000000) then raise exception 'Weight must be from 0.1 kg to 1,000,000 kg.'; end if;
  if not public.num_between(request -> 'volumeCbm', 0.001, 10000) then raise exception 'Volume must be from 0.001 to 10,000 cubic metres.'; end if;
  if coalesce(request ->> 'incoterm', '') not in ('EXW', 'FCA', 'FOB', 'CFR', 'CIF', 'DAP', 'DDP') then raise exception 'Choose the delivery terms.'; end if;
  if request ? 'po' and (jsonb_typeof(request -> 'po') <> 'string' or length(request ->> 'po') > 40) then raise exception 'The order reference can be up to 40 characters.'; end if;
  if request ? 'note' and (jsonb_typeof(request -> 'note') <> 'string' or length(request ->> 'note') > 1000) then raise exception 'The note can be up to 1,000 characters.'; end if;
  if (select count(*) from public.client_events x where x.team_id = team and x.client_id = c and x.type = 'QUOTE_REQUESTED' and x.recorded_at > t - 86400000) >= 20 then
    raise exception 'You have asked for 20 quotes today. Please try again tomorrow, or contact your logistics team.';
  end if;

  r := jsonb_strip_nulls(jsonb_build_object(
    'id', rid, 'clientId', c, 'mode', request -> 'mode', 'from', request -> 'from', 'to', request -> 'to',
    'readyAt', request -> 'readyAt', 'requiredAt', request -> 'requiredAt', 'description', to_jsonb(btrim(request ->> 'description')),
    'pieces', request -> 'pieces', 'weightKg', request -> 'weightKg', 'volumeCbm', request -> 'volumeCbm', 'incoterm', request -> 'incoterm',
    'po', to_jsonb(nullif(btrim(coalesce(request ->> 'po', '')), '')), 'note', to_jsonb(nullif(btrim(coalesce(request ->> 'note', '')), ''))));
  ev := jsonb_build_object('id', eid, 'aggregateId', '_quote:' || rid, 'shipmentId', '_quote', 'type', 'QUOTE_REQUESTED',
    'request', r, 'via', 'portal', 'occurredAt', t, 'recordedAt', t, 'source', 'portal', 'actor', 'client:' || auth.uid(), 'ws', 'live');
  insert into public.docs (team_id, collection, id, data, written_by)
  values (team, 'events', eid, jsonb_build_object('kind', 'event', 'event', ev), auth.uid())
  on conflict do nothing;
  return eid;
end $$;
revoke all on function public.request_portal_quote(uuid, jsonb) from public, anon;
grant execute on function public.request_portal_quote(uuid, jsonb) to authenticated;

-- ---------- backfill: the reference data already stored ----------
select public.rebuild_team_reference(id) from public.teams;
