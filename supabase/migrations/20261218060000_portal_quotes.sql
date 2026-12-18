-- Self-service quotes in the client portal (issue #188). A client user asks for a price for one shipment; a
-- team member prices it in Quotes and approves it (rule 4); only then does the client see the price, never
-- cost or margin (rule 11); the client accepts or declines, and an acceptance creates an order.
--
-- Portal users have no write access to docs (they are not in memberships), so two functions write for them:
--
--   request_portal_quote(team, request)                       writes QUOTE_REQUESTED
--   answer_portal_quote(team, quote, version, answer, reason) writes QUOTE_ANSWERED, and for an acceptance
--                                                             ORDER_CREATED, in one batch document
--
-- Both force the client to the caller's own (my_client), stamp ws 'live', source 'portal' and actor
-- 'client:<user id>', and write deterministic ids, so a repeated call is harmless. The checks are the same as
-- requestErrors and orderFromRequest in src/kernel/portalquote.ts; keep the two in step.
--
-- The client-safe copy (client_safe, copy_client_events from …_client_portal.sql) gains four event types, each
-- rebuilt from named fields only:
--   QUOTE_REQUESTED  the request as the client sent it
--   QUOTE_SENT       only when it carries an offer (a quote priced from a client's request), and then only the
--                    quote number, title, lanes, version, validity and each line's price and surcharge: never
--                    margin, freight cost, carrier or the lateness estimate
--   QUOTE_OUTCOME    only when it carries a clientId, and then only the quote and the outcome (not the reason)
--   QUOTE_ANSWERED   the client's answer
-- The four existing branches are unchanged.

create or replace function public.client_safe(e jsonb) returns jsonb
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
    -- #188: quotes
    when e ->> 'type' = 'QUOTE_REQUESTED' then base || jsonb_strip_nulls(jsonb_build_object('via', e -> 'via',
      'request', public.pick(e -> 'request', array['id', 'clientId', 'mode', 'from', 'to', 'readyAt', 'requiredAt', 'description', 'pieces', 'weightKg', 'volumeCbm', 'incoterm', 'po', 'note'])))
    when e ->> 'type' = 'QUOTE_SENT' and jsonb_typeof(e -> 'offer') = 'object' then base || jsonb_strip_nulls(jsonb_build_object(
      'quoteId', e -> 'quoteId', 'version', e -> 'version', 'validTo', e -> 'validTo',
      'offer', public.pick(e -> 'offer', array['clientId', 'requestId', 'number', 'title']) || jsonb_build_object('lanes',
        (select coalesce(jsonb_agg(public.pick(l, array['key', 'mode', 'from', 'to', 'volume'])), '[]'::jsonb)
         from jsonb_array_elements(case when jsonb_typeof(e #> '{offer,lanes}') = 'array' then e #> '{offer,lanes}' else '[]'::jsonb end) l)),
      'lines', (select coalesce(jsonb_agg(public.pick(x, array['laneKey', 'priceInr', 'surchargeInr'])), '[]'::jsonb)
                from jsonb_array_elements(case when jsonb_typeof(e -> 'lines') = 'array' then e -> 'lines' else '[]'::jsonb end) x)))
    when e ->> 'type' = 'QUOTE_OUTCOME' and coalesce(e ->> 'clientId', '') <> '' then base || jsonb_strip_nulls(jsonb_build_object(
      'quoteId', e -> 'quoteId', 'outcome', e -> 'outcome', 'clientId', e -> 'clientId'))
    when e ->> 'type' = 'QUOTE_ANSWERED' then base || jsonb_strip_nulls(jsonb_build_object(
      'quoteId', e -> 'quoteId', 'requestId', e -> 'requestId', 'clientId', e -> 'clientId', 'version', e -> 'version',
      'answer', e -> 'answer', 'via', e -> 'via', 'reason', e -> 'reason'))
    else null
  end
  from (select jsonb_strip_nulls(jsonb_build_object(
    'id', e -> 'id', 'aggregateId', e -> 'aggregateId', 'shipmentId', e -> 'shipmentId', 'type', e -> 'type',
    'occurredAt', e -> 'occurredAt', 'recordedAt', e -> 'recordedAt', 'source', e -> 'source', 'ws', e -> 'ws')) as base) b
$$;

-- the same as before, with the client of a quote event taken from the event itself
create or replace function public.copy_client_events(team uuid, data jsonb) returns void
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
        when e ->> 'type' = 'QUOTE_REQUESTED' then nullif(e #>> '{request,clientId}', '')
        when e ->> 'type' = 'QUOTE_SENT' then nullif(e #>> '{offer,clientId}', '')
        when e ->> 'type' in ('QUOTE_OUTCOME', 'QUOTE_ANSWERED') then nullif(e ->> 'clientId', '')
        else sc.client_id
      end as c
    from public.doc_events(data) e
    left join public.shipment_clients sc on sc.team_id = team and sc.shipment_id = e ->> 'shipmentId'
  ) x
  where s is not null and c is not null and s ->> 'id' is not null
  on conflict do nothing;
end $$;
revoke all on function public.copy_client_events(uuid, jsonb) from public, anon, authenticated;

-- a number within bounds (false for anything that is not a JSON number)
create function public.num_between(v jsonb, lo numeric, hi numeric) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric between lo and hi, false)
$$;

-- ---------- a client asks for a quote ----------
create function public.request_portal_quote(team uuid, request jsonb) returns text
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

-- ---------- a client accepts or declines ----------
create function public.answer_portal_quote(team uuid, quote text, version integer, answer text, reason text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c text := public.my_client(team);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  offer jsonb;
  req jsonb;
  ans jsonb;
  ord jsonb;
  evs jsonb;
  did text;
begin
  if c is null then raise exception 'Only a client user of this team can answer a quote.' using errcode = '42501'; end if;
  if answer is null or answer not in ('accepted', 'declined') then raise exception 'Accept or decline.'; end if;
  -- the latest version this client was shown
  select x.data into offer from public.client_events x
  where x.team_id = team and x.client_id = c and x.type = 'QUOTE_SENT' and x.data ->> 'quoteId' = quote
  order by (x.data ->> 'version')::numeric desc, x.recorded_at desc limit 1;
  if offer is null then raise exception 'There is no such quote for you.'; end if;
  if (offer ->> 'version')::numeric <> version then raise exception 'This quote has a newer version. Refresh the page to see it.'; end if;
  if (offer ->> 'validTo')::numeric < t then raise exception 'This quote has expired. Ask for a new one.'; end if;
  if exists (select 1 from public.client_events x where x.team_id = team and x.client_id = c and x.type in ('QUOTE_ANSWERED', 'QUOTE_OUTCOME') and x.data ->> 'quoteId' = quote) then
    raise exception 'This quote is already closed.';
  end if;
  select x.data -> 'request' into req from public.client_events x
  where x.team_id = team and x.client_id = c and x.type = 'QUOTE_REQUESTED' and x.data #>> '{request,id}' = offer #>> '{offer,requestId}' limit 1;
  if req is null then raise exception 'The request for this quote was not found.'; end if;

  ans := jsonb_strip_nulls(jsonb_build_object('id', 'evt_portal_qa_' || md5(team::text || ':' || quote), 'aggregateId', '_quote:' || quote, 'shipmentId', '_quote',
    'type', 'QUOTE_ANSWERED', 'quoteId', quote, 'requestId', req -> 'id', 'clientId', c, 'version', version, 'answer', answer, 'via', 'portal',
    'reason', to_jsonb(nullif(left(btrim(coalesce(reason, '')), 300), '')),
    'occurredAt', t, 'recordedAt', t, 'source', 'portal', 'actor', 'client:' || auth.uid(), 'ws', 'live'));
  evs := jsonb_build_array(ans);
  if answer = 'accepted' then
    -- the order an accepted quote creates: orderFromRequest in src/kernel/portalquote.ts
    ord := jsonb_build_object('id', 'ORD-' || (req ->> 'id'),
      'ref', coalesce(nullif(btrim(coalesce(req ->> 'po', '')), ''), 'QR-' || upper(substr(req ->> 'id', 4))),
      'clientId', c, 'origin', req -> 'from', 'destination', req -> 'to', 'readyAt', req -> 'readyAt', 'requiredAt', req -> 'requiredAt',
      'incoterm', req -> 'incoterm',
      'lines', jsonb_build_array(jsonb_build_object('sku', 'QUOTED', 'description', req -> 'description', 'qty', req -> 'pieces', 'weightKg', req -> 'weightKg', 'volumeCbm', req -> 'volumeCbm')),
      'weightKg', req -> 'weightKg', 'volumeCbm', req -> 'volumeCbm');
    evs := evs || jsonb_build_array(jsonb_build_object('id', 'evt_portal_order_' || (req ->> 'id'), 'aggregateId', ord ->> 'id', 'shipmentId', ord ->> 'id',
      'type', 'ORDER_CREATED', 'order', ord, 'occurredAt', t, 'recordedAt', t, 'source', 'portal', 'actor', 'client:' || auth.uid(), 'ws', 'live'));
  end if;
  did := 'bat_portal_' || md5(team::text || ':' || quote);
  insert into public.docs (team_id, collection, id, data, written_by)
  values (team, 'events', did, jsonb_build_object('kind', 'batch', 'source', 'portal',
    'label', case when answer = 'accepted' then 'Quote accepted in the client portal' else 'Quote declined in the client portal' end, 'events', evs), auth.uid())
  on conflict do nothing;
  return ans ->> 'id';
end $$;
revoke all on function public.answer_portal_quote(uuid, text, integer, text, text) from public, anon;
grant execute on function public.answer_portal_quote(uuid, text, integer, text, text) to authenticated;

-- ---------- backfill: quotes already stored that a client may see ----------
select public.rebuild_client_events(id) from public.teams;
