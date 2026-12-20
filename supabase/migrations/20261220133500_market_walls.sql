-- The marketplace's walls (issue #504), before any marketplace screen (#503). A company that is already a client of
-- a 4PL on the platform is matched by PAN, from its GSTIN or given, against every team's live client list, and
-- against the clients a 4PL marked as protected (CLIENT_PROTECTED, also by name). The answer is only open or blocked:
-- nothing here returns, or lets another team read, which team manages the company. Every block is written as an event
-- to both logs. No new table: the client lists stay in each team's own events, which only that team can read.
--
--   pan_of(text)          the PAN inside a GSTIN, or a PAN; null otherwise (kernel/marketwall.ts panOf)
--   name_key(text)        a company name for matching (kernel/marketwall.ts nameKey)
--   market_managers(...)  internal: the teams whose live client list holds the company; granted to nobody
--   market_gate(...)      a member of the asking team: {open} or {open: false, reason: 'managed'}; on a block, writes
--                         MARKET_BLOCKED to the asking team (naming no 4PL) and MARKET_BLOCK_RECORDED to each manager

create function public.pan_of(t text) returns text
language sql immutable set search_path = '' as $$
  select case
    when x ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then substr(x, 3, 10)
    when x ~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then x
  end
  from (select regexp_replace(upper(coalesce(t, '')), '[^0-9A-Z]', '', 'g') as x) s
$$;

create function public.name_key(t text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(string_agg(w, '' order by n), '')
  from regexp_split_to_table(btrim(regexp_replace(replace(lower(coalesce(t, '')), '&', ' '), '[^a-z0-9]+', ' ', 'g')), ' ') with ordinality as p(w, n)
  where w <> '' and w not in ('private', 'pvt', 'limited', 'ltd', 'llp', 'inc', 'co', 'company', 'corporation', 'corp', 'the', 'india', 'and')
$$;

-- the latest live word on each client of every other team: its GSTIN and name, and whether it is protected
create function public.market_managers(asking uuid, q_pan text, q_key text) returns table (team_id uuid, client_id text, how text)
language sql stable security definer set search_path = '' as $$
  with ev as (
    select d.team_id, e from public.docs d, public.doc_events(d.data) e
    where d.collection = 'events' and d.team_id <> asking and e ->> 'ws' = 'live'
      and e ->> 'type' in ('REF_CLIENT_SET', 'CLIENT_PROTECTED')
  ),
  clients as (
    select distinct on (team_id, e -> 'client' ->> 'id') team_id, e -> 'client' ->> 'id' as client_id,
      e -> 'client' ->> 'gstin' as gstin, e -> 'client' ->> 'name' as name, coalesce((e ->> 'removed')::boolean, false) as removed
    from ev where e ->> 'type' = 'REF_CLIENT_SET' and jsonb_typeof(e -> 'client') = 'object'
    order by team_id, e -> 'client' ->> 'id', (e ->> 'recordedAt')::numeric desc
  ),
  prot as (
    select distinct on (team_id, e ->> 'clientId') team_id, e ->> 'clientId' as client_id, coalesce((e ->> 'protected')::boolean, false) as on_, e ->> 'pan' as pan
    from ev where e ->> 'type' = 'CLIENT_PROTECTED'
    order by team_id, e ->> 'clientId', (e ->> 'recordedAt')::numeric desc
  )
  select c.team_id, c.client_id, 'pan' from clients c
  where not c.removed and q_pan is not null and public.pan_of(c.gstin) = q_pan
  union
  select p.team_id, p.client_id, 'pan' from prot p
  where p.on_ and q_pan is not null and public.pan_of(p.pan) = q_pan
  union
  select p.team_id, p.client_id, 'name' from prot p join clients c on c.team_id = p.team_id and c.client_id = p.client_id
  where p.on_ and not c.removed and q_key <> '' and public.name_key(c.name) = q_key
$$;
revoke all on function public.market_managers(uuid, text, text) from public, anon, authenticated;

create function public.market_gate(team uuid, tax text, company text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p text := public.pan_of(tax);
  k text := public.name_key(left(coalesce(company, ''), 200));
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  today text := to_char(now() at time zone 'utc', 'YYYYMMDD');
  r record;
  eid text;
  blocked boolean := false;
begin
  if public.role_in(team) is null then raise exception 'Only a member of the team can ask.' using errcode = '42501'; end if;
  if p is null and k = '' then raise exception 'Give the company''s GSTIN or PAN, or its name.'; end if;
  for r in select * from public.market_managers(team, p, k) loop
    blocked := true;
    -- the managing 4PL sees that its rule held, for its own client
    eid := 'evt_mblockrec_' || substr(md5(team::text || r.team_id::text || r.client_id || today), 1, 20);
    insert into public.docs (team_id, collection, id, data, written_by)
    values (r.team_id, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event', jsonb_build_object(
      'id', eid, 'aggregateId', '_market:' || r.client_id, 'shipmentId', '_market', 'type', 'MARKET_BLOCK_RECORDED',
      'clientId', r.client_id, 'match', r.how, 'occurredAt', t, 'recordedAt', t, 'source', 'manual', 'actor', 'marketplace', 'ws', 'live')),
      public.link_writer(r.team_id, null))
    on conflict do nothing;
  end loop;
  if blocked then
    eid := 'evt_mblock_' || substr(md5(team::text || coalesce(p, k) || today), 1, 20);
    insert into public.docs (team_id, collection, id, data, written_by)
    values (team, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event', jsonb_build_object(
      'id', eid, 'aggregateId', '_market:gate', 'shipmentId', '_market', 'type', 'MARKET_BLOCKED', 'reason', 'managed',
      'note', 'Your company is already a client of a logistics provider on 4PL OS, so your requests go to them, through their client portal, and are not opened to other providers.',
      'occurredAt', t, 'recordedAt', t, 'source', 'manual', 'actor', 'marketplace', 'ws', 'live')),
      public.link_writer(team, auth.uid()))
    on conflict do nothing;
    return jsonb_build_object('open', false, 'reason', 'managed');
  end if;
  return jsonb_build_object('open', true);
end $$;
revoke all on function public.market_gate(uuid, text, text) from public, anon;
grant execute on function public.market_gate(uuid, text, text) to authenticated;

-- the 4PL's event is written in the asker's request, so docs_touch stamps written_by with the asker's user id: an
-- opaque id the 4PL cannot look up (memberships and auth.users of other teams are not readable), and no team id.

-- protecting a client is an admin's decision
insert into public.admin_event_types (type) values ('CLIENT_PROTECTED') on conflict do nothing;
