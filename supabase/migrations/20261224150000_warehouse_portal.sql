-- #516, slice 4: a warehouse customer sees its own stock, notices, pick lists, dock slots and bills in the client
-- portal, sends notices and asks for a dispatch.
--
-- The live warehouse writes WMS_* events (kernel/wms.ts) whose customer is one of the team's clients. Here:
--   1. warehouse_refs: which client a notice, pick list, dock slot or dispatch request belongs to, from the event that
--      created it (the first one wins). Later events name only the notice or list, as milestones name only a shipment.
--   2. client_safe_warehouse(e): the client-safe form of a warehouse event, each rebuilt from named fields. Only live
--      events, never one marked simulated. Not copied: site and dock setup, the note on a count, the truck's number,
--      the reason a slot was cancelled, carrier links, and who did it.
--   3. copy_client_events copies those too, to the client the event's own reference belongs to and no other. An event that
--      names another client's notice reaches nobody. client_safe itself is unchanged.
--   4. send_portal_notice and request_portal_dispatch: the two things a client writes. Both force the client to the
--      caller's own (my_client), stamp ws 'live' and source 'portal', and change no stock: the warehouse counts a
--      notice in, and makes a pick list from a request or declines it with a reason the client reads.
-- Row-level security is the existing one on client_events: a client user reads only rows of its own client.

create table public.warehouse_refs (
  team_id uuid not null references public.teams (id) on delete cascade,
  kind text not null check (kind in ('notice', 'pick', 'slot', 'request')),
  ref_id text not null,
  client_id text not null,
  primary key (team_id, kind, ref_id)
);
alter table public.warehouse_refs enable row level security;
create policy "members read" on public.warehouse_refs for select to authenticated
  using (public.role_in(team_id) is not null);
-- no insert, update or delete policies: only copy_client_events writes

-- what a warehouse event is about: its notice, pick list, slot or request
create function public.warehouse_ref(e jsonb) returns table (kind text, ref_id text)
language sql immutable set search_path = '' as $$
  select k, case k when 'notice' then e ->> 'asnId' when 'pick' then e ->> 'pickId' when 'slot' then e ->> 'slotId' when 'request' then e ->> 'requestId' end
  from (select case
    when e ->> 'type' in ('WMS_ASN_SET', 'WMS_RECEIVED', 'WMS_PUTAWAY') then 'notice'
    when e ->> 'type' in ('WMS_PICK_LIST_SET', 'WMS_PICKED', 'WMS_DISPATCHED') then 'pick'
    when e ->> 'type' in ('WMS_SLOT_BOOKED', 'WMS_SLOT_CANCELLED', 'WMS_TRUCK_GATE') then 'slot'
    when e ->> 'type' in ('WMS_DISPATCH_REQUESTED', 'WMS_DISPATCH_DECLINED') then 'request'
  end as k) x
$$;

-- lines of items, named fields only
create function public.warehouse_lines(ls jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(public.pick(l, array['sku', 'pallets', 'units']) order by n), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(ls) = 'array' then ls else '[]'::jsonb end) with ordinality as x(l, n)
  where jsonb_typeof(l) = 'object'
$$;

create function public.client_safe_warehouse(e jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when e ->> 'ws' is distinct from 'live' or coalesce(e ->> 'simulated', 'false') <> 'false' then null
    -- the customer's own rates: what it is charged, as on its bill
    when e ->> 'type' = 'WMS_CUSTOMER_SET' then base || public.pick(e, array['customerId', 'name', 'site', 'storagePalletDayInr', 'inboundPalletInr', 'monthlyMinimumInr', 'cutoffDay'])
      || jsonb_build_object('skuStorageRates', (select coalesce(jsonb_agg(public.pick(r, array['sku', 'storagePalletDayInr'])), '[]'::jsonb)
           from jsonb_array_elements(case when jsonb_typeof(e -> 'skuStorageRates') = 'array' then e -> 'skuStorageRates' else '[]'::jsonb end) r where jsonb_typeof(r) = 'object'))
    when e ->> 'type' = 'WMS_ASN_SET' then base || public.pick(e, array['asnId', 'customerId', 'ref', 'expectedAt']) || jsonb_build_object('lines', public.warehouse_lines(e -> 'lines'))
    when e ->> 'type' = 'WMS_RECEIVED' then base || public.pick(e, array['asnId', 'at']) || jsonb_build_object('lines', public.warehouse_lines(e -> 'lines'))
    when e ->> 'type' = 'WMS_PUTAWAY' then base || public.pick(e, array['asnId', 'sku', 'location', 'at'])
    when e ->> 'type' = 'WMS_PICK_LIST_SET' then base || public.pick(e, array['pickId', 'customerId', 'orderRef']) || jsonb_build_object('lines', public.warehouse_lines(e -> 'lines'))
    when e ->> 'type' = 'WMS_PICKED' then base || public.pick(e, array['pickId', 'sku', 'location', 'at'])
    when e ->> 'type' = 'WMS_DISPATCHED' then base || public.pick(e, array['pickId', 'shipmentRef', 'at'])
    when e ->> 'type' = 'WMS_SLOT_BOOKED' then base || public.pick(e, array['slotId', 'site', 'customerId', 'kind', 'refId', 'carrier', 'dock', 'start']) || jsonb_build_object('bookedBy', 'warehouse')
    when e ->> 'type' = 'WMS_SLOT_CANCELLED' then base || public.pick(e, array['slotId']) || jsonb_build_object('reason', 'Cancelled by the warehouse')
    when e ->> 'type' = 'WMS_TRUCK_GATE' then base || public.pick(e, array['slotId', 'stage', 'at'])
    when e ->> 'type' = 'WMS_BILL_APPROVED' then base || public.pick(e, array['billId', 'customerId', 'from', 'to', 'totalInr'])
    when e ->> 'type' = 'WMS_DISPATCH_REQUESTED' then base || public.pick(e, array['requestId', 'customerId', 'orderRef', 'wantedAt', 'note']) || jsonb_build_object('lines', public.warehouse_lines(e -> 'lines'))
    when e ->> 'type' = 'WMS_DISPATCH_DECLINED' then base || public.pick(e, array['requestId', 'reason'])
    else null
  end
  from (select jsonb_strip_nulls(jsonb_build_object(
    'id', e -> 'id', 'aggregateId', e -> 'aggregateId', 'shipmentId', e -> 'shipmentId', 'type', e -> 'type',
    'occurredAt', e -> 'occurredAt', 'recordedAt', e -> 'recordedAt', 'source', e -> 'source', 'ws', e -> 'ws')) as base) b
$$;

-- as in 20261222230000_demand_client_proposal.sql, with the warehouse's references filled first and its events routed by them
create or replace function public.copy_client_events(team uuid, data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.shipment_clients (team_id, shipment_id, client_id)
  select team, e ->> 'shipmentId', e #>> '{plan,clientId}' from public.doc_events(data) e
  where e ->> 'type' = 'SHIPMENT_CREATED' and e ->> 'ws' = 'live' and e ->> 'shipmentId' is not null and e #>> '{plan,clientId}' is not null
  on conflict do nothing;

  insert into public.warehouse_refs (team_id, kind, ref_id, client_id)
  select team, w.kind, w.ref_id, e ->> 'customerId' from public.doc_events(data) e, public.warehouse_ref(e) w
  where e ->> 'type' in ('WMS_ASN_SET', 'WMS_PICK_LIST_SET', 'WMS_SLOT_BOOKED', 'WMS_DISPATCH_REQUESTED')
    and e ->> 'ws' = 'live' and coalesce(e ->> 'simulated', 'false') = 'false' and w.ref_id is not null and coalesce(e ->> 'customerId', '') <> ''
  order by coalesce((e ->> 'recordedAt')::numeric, 0)
  on conflict do nothing;

  insert into public.client_events (team_id, client_id, id, shipment_id, type, data, recorded_at)
  select team, c, s ->> 'id', s ->> 'shipmentId', s ->> 'type', s, coalesce(floor((s ->> 'recordedAt')::numeric)::bigint, 0)
  from (
    select coalesce(public.client_safe(e), public.client_safe_warehouse(e)) as s,
      case
        when e ->> 'type' = 'CLIENT_NOTICE_APPROVED' then
          -- a notice about a shipment must be for that shipment's own client
          case when sc.client_id is null or sc.client_id = e ->> 'clientId' then e ->> 'clientId' end
        when e ->> 'type' = 'QUOTE_REQUESTED' then nullif(e #>> '{request,clientId}', '')
        when e ->> 'type' = 'QUOTE_SENT' then nullif(e #>> '{offer,clientId}', '')
        when e ->> 'type' in ('QUOTE_OUTCOME', 'QUOTE_ANSWERED') then nullif(e ->> 'clientId', '')
        when e ->> 'type' = 'GAINSHARE_STATEMENT_SHARED' then nullif(e ->> 'clientId', '')
        when e ->> 'type' in ('CLIENT_REPORT_SHARED', 'REVIEW_PACK_SHARED') then nullif(e ->> 'clientId', '')
        when e ->> 'type' in ('DEMAND_FORECAST_SHARED', 'DEMAND_CLIENT_PROPOSAL_SET') then nullif(e ->> 'client', '')
        -- a decision goes to the client whose proposal it decides, and only once that proposal is in its copy
        when e ->> 'type' = 'DEMAND_CLIENT_PROPOSAL_DECIDED' then (select x.client_id from public.client_events x
          where x.team_id = team and x.type = 'DEMAND_CLIENT_PROPOSAL_SET' and x.data ->> 'proposalId' = e ->> 'proposalId' limit 1)
        when e ->> 'type' in ('WMS_CUSTOMER_SET', 'WMS_BILL_APPROVED') then nullif(e ->> 'customerId', '')
        -- the client the notice, list, slot or request belongs to; an event that names another client goes to nobody
        when e ->> 'type' like 'WMS\_%' then case when e ->> 'customerId' is null or e ->> 'customerId' = wr.client_id then wr.client_id end
        else sc.client_id
      end as c
    from public.doc_events(data) e
    left join public.shipment_clients sc on sc.team_id = team and sc.shipment_id = e ->> 'shipmentId'
    left join lateral public.warehouse_ref(e) w on true
    left join public.warehouse_refs wr on wr.team_id = team and wr.kind = w.kind and wr.ref_id = w.ref_id
  ) x
  where s is not null and c is not null and s ->> 'id' is not null
  on conflict do nothing;
end $$;
revoke all on function public.copy_client_events(uuid, jsonb) from public, anon, authenticated;

-- as in 20261218000000_client_portal.sql, with what gives an event its client going first for the warehouse too
create or replace function public.rebuild_client_events(team uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is not null and public.role_in(team) is distinct from 'admin' then raise exception 'admins only'; end if;
  perform public.copy_client_events(team, jsonb_build_object('kind', 'batch', 'events', coalesce(jsonb_agg(e), '[]'::jsonb)))
  from (select e from public.docs d, public.doc_events(d.data) e where d.team_id = team and d.collection = 'events'
        and e ->> 'type' in ('SHIPMENT_CREATED', 'WMS_ASN_SET', 'WMS_PICK_LIST_SET', 'WMS_SLOT_BOOKED', 'WMS_DISPATCH_REQUESTED')) x;
  perform public.copy_client_events(team, d.data) from public.docs d where d.team_id = team and d.collection = 'events';
  -- archived shipments keep their full event list in the archive doc
  perform public.copy_client_events(team, jsonb_build_object('kind', 'batch', 'events', d.data -> 'events'))
  from public.docs d where d.team_id = team and d.collection = 'archive' and jsonb_typeof(d.data -> 'events') = 'array';
  select count(*) into n from public.client_events where team_id = team;
  return n;
end $$;
revoke all on function public.rebuild_client_events(uuid) from public, anon;
grant execute on function public.rebuild_client_events(uuid) to authenticated;

-- ---------- what a client sends ----------
-- lines a client typed, rebuilt, or null when they are not right: 1 to 200, an item, units above zero, and whole pallets
-- (1 to 1,000) where the line needs them
create function public.portal_warehouse_lines(ls jsonb, with_pallets boolean) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  l jsonb;
  res jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(ls) is distinct from 'array' or jsonb_array_length(ls) not between 1 and 200 then return null; end if;
  for l in select x from jsonb_array_elements(ls) x loop
    if jsonb_typeof(l) is distinct from 'object' or jsonb_typeof(l -> 'sku') is distinct from 'string' or length(btrim(l ->> 'sku')) not between 1 and 60
       or not public.num_between(l -> 'units', 0.000001, 1000000000) then return null; end if;
    if with_pallets then
      if not public.num_between(l -> 'pallets', 1, 1000) or (l ->> 'pallets')::numeric <> floor((l ->> 'pallets')::numeric) then return null; end if;
      res := res || jsonb_build_array(jsonb_build_object('sku', btrim(l ->> 'sku'), 'pallets', l -> 'pallets', 'units', l -> 'units'));
    else
      res := res || jsonb_build_array(jsonb_build_object('sku', btrim(l ->> 'sku'), 'units', l -> 'units'));
    end if;
  end loop;
  return res;
end $$;

-- the shared part of both: the caller's client, when it is a customer of the warehouse and under the day's limit
create function public.portal_warehouse_client(team uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  c text := public.my_client(team);
begin
  if c is null then raise exception 'Only a client user of this team can write to its warehouse.' using errcode = '42501'; end if;
  if not exists (select 1 from public.client_events x where x.team_id = team and x.client_id = c and x.type = 'WMS_CUSTOMER_SET') then
    raise exception 'Your team does not store goods for you yet.';
  end if;
  if (select count(*) from public.client_events x where x.team_id = team and x.client_id = c and x.data ->> 'source' = 'portal'
        and x.type in ('WMS_ASN_SET', 'WMS_DISPATCH_REQUESTED')
        and x.recorded_at > floor(extract(epoch from clock_timestamp()) * 1000)::bigint - 86400000) >= 100 then
    raise exception 'You have sent 100 notices and requests today. Please try again tomorrow, or contact your warehouse.';
  end if;
  return c;
end $$;
revoke all on function public.portal_warehouse_client(uuid) from public, anon, authenticated;

-- a client says what is coming. The same reference again corrects its notice until it is counted in.
create function public.send_portal_notice(team uuid, notice jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c text := public.my_client(team);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  sid text := notice ->> 'sendId';
  r text := btrim(coalesce(notice ->> 'ref', ''));
  ls jsonb;
  eid text;
  aid text;
  ev jsonb;
begin
  if c is null then raise exception 'Only a client user of this team can send a notice.' using errcode = '42501'; end if;
  if sid is null or sid !~ '^[a-z0-9]{8,40}$' then raise exception 'The notice has no valid id.'; end if;
  eid := 'evt_portal_wn_' || sid;
  -- the same notice sent twice is harmless; an id another client already used is not theirs to reuse
  if exists (select 1 from public.docs d where d.team_id = team and d.collection = 'events' and d.id = 'live_' || eid) then
    if exists (select 1 from public.client_events x where x.team_id = team and x.client_id = c and x.id = eid) then return eid; end if;
    raise exception 'Please send the notice again.';
  end if;
  c := public.portal_warehouse_client(team);
  if length(r) not between 1 and 60 then raise exception 'Give the notice a reference, in up to 60 characters.'; end if;
  if not public.num_between(notice -> 'expectedAt', t - 2 * 86400000::bigint, t + 400 * 86400000::bigint) then raise exception 'Say which day it is expected, from today on.'; end if;
  ls := public.portal_warehouse_lines(notice -> 'lines', true);
  if ls is null then raise exception 'Each line needs an item, whole pallets and the units on them.'; end if;
  -- one notice per reference: the one there is, whoever entered it, else a new one
  perform pg_advisory_xact_lock(hashtextextended(team::text || '|notice|' || c, 0));
  select x.data ->> 'asnId' into aid from public.client_events x
  where x.team_id = team and x.client_id = c and x.type = 'WMS_ASN_SET' and lower(btrim(x.data ->> 'ref')) = lower(r)
  order by x.recorded_at desc limit 1;
  if aid is not null and exists (select 1 from public.client_events x where x.team_id = team and x.client_id = c and x.type = 'WMS_RECEIVED' and x.data ->> 'asnId' = aid) then
    raise exception 'The warehouse has already received that notice. Use a new reference for another delivery.';
  end if;
  aid := coalesce(aid, 'asn-' || c || '-' || substr(md5(lower(r)), 1, 16));

  ev := jsonb_build_object('id', eid, 'aggregateId', '_wms:' || aid, 'shipmentId', '_wms', 'type', 'WMS_ASN_SET',
    'asnId', aid, 'customerId', c, 'ref', r, 'expectedAt', notice -> 'expectedAt', 'lines', ls,
    'occurredAt', t, 'recordedAt', t, 'source', 'portal', 'actor', 'client:' || auth.uid(), 'ws', 'live');
  insert into public.docs (team_id, collection, id, data, written_by)
  -- live documents carry the live_ prefix (kernel/work.ts LIVE_DOC)
  values (team, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event', ev), auth.uid())
  on conflict do nothing;
  return eid;
end $$;
revoke all on function public.send_portal_notice(uuid, jsonb) from public, anon;
grant execute on function public.send_portal_notice(uuid, jsonb) to authenticated;

-- a client asks for goods to be sent out. It moves nothing: the warehouse makes a pick list from it, or declines it.
create function public.request_portal_dispatch(team uuid, request jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c text := public.my_client(team);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  rid text := request ->> 'requestId';
  r text := btrim(coalesce(request ->> 'orderRef', ''));
  note text := btrim(coalesce(request ->> 'note', ''));
  ls jsonb;
  eid text;
  ev jsonb;
begin
  if c is null then raise exception 'Only a client user of this team can ask for a dispatch.' using errcode = '42501'; end if;
  if rid is null or rid !~ '^dr_[a-z0-9]{8,40}$' then raise exception 'The request has no valid id.'; end if;
  eid := 'evt_portal_wd_' || substr(rid, 4);
  if exists (select 1 from public.docs d where d.team_id = team and d.collection = 'events' and d.id = 'live_' || eid) then
    if exists (select 1 from public.client_events x where x.team_id = team and x.client_id = c and x.id = eid) then return eid; end if;
    raise exception 'Please send the request again.';
  end if;
  c := public.portal_warehouse_client(team);
  if exists (select 1 from public.warehouse_refs w where w.team_id = team and w.kind = 'request' and w.ref_id = rid) then raise exception 'Please send the request again.'; end if;
  if length(r) not between 1 and 60 then raise exception 'Give your order reference, in up to 60 characters.'; end if;
  if length(note) > 400 then raise exception 'Keep the note to 400 characters.'; end if;
  if not public.num_between(request -> 'wantedAt', t - 2 * 86400000::bigint, t + 400 * 86400000::bigint) then raise exception 'Say which day it should leave, from today on.'; end if;
  ls := public.portal_warehouse_lines(request -> 'lines', false);
  if ls is null then raise exception 'Each line needs an item and how many units to send.'; end if;

  ev := jsonb_build_object('id', eid, 'aggregateId', '_wms:' || rid, 'shipmentId', '_wms', 'type', 'WMS_DISPATCH_REQUESTED',
    'requestId', rid, 'customerId', c, 'orderRef', r, 'wantedAt', request -> 'wantedAt', 'lines', ls,
    'occurredAt', t, 'recordedAt', t, 'source', 'portal', 'actor', 'client:' || auth.uid(), 'ws', 'live')
    || case when note <> '' then jsonb_build_object('note', note) else '{}'::jsonb end;
  insert into public.docs (team_id, collection, id, data, written_by)
  values (team, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event', ev), auth.uid())
  on conflict do nothing;
  return eid;
end $$;
revoke all on function public.request_portal_dispatch(uuid, jsonb) from public, anon;
grant execute on function public.request_portal_dispatch(uuid, jsonb) to authenticated;

-- ---------- backfill: a warehouse already running ----------
select public.rebuild_client_events(id) from public.teams;
