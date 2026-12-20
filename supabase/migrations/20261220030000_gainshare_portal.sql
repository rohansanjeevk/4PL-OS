-- #569 part 2: the client portal shows the monthly gainshare statement an admin shared with the client.
--
-- The team app writes GAINSHARE_STATEMENT_SHARED {clientId, month, statement} (kernel/recovery.ts shareStatementEvent):
-- the client's copy of the statement only (recoveries and the fee, as clientStatement returns it), never margins,
-- carrier cost or internal notes, and never a simulated statement. Here:
--   1. the type is admin-only in the database, like GAINSHARE_TERMS_SET (#569 part 1);
--   2. client_safe gains one branch that rebuilds the statement from named fields only, and drops any statement marked
--      simulated; copy_client_events routes it to the client the event names. Every other branch is unchanged.

insert into public.admin_event_types (type) values
  ('GAINSHARE_STATEMENT_SHARED')
on conflict (type) do nothing;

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
    -- #569: a gainshare statement an admin shared, the client's copy only, rebuilt from named fields; never one that
    -- rests on practice cases or sample terms
    when e ->> 'type' = 'GAINSHARE_STATEMENT_SHARED' and coalesce(e ->> 'clientId', '') <> '' and coalesce(e ->> 'month', '') ~ '^[0-9]{4}-[0-9]{2}$'
         and jsonb_typeof(e -> 'statement') = 'object' and coalesce(e #>> '{statement,simulated}', 'false') = 'false' then base || jsonb_build_object(
      'clientId', e -> 'clientId', 'month', e -> 'month',
      'statement', public.pick(e -> 'statement', array['client', 'month', 'recoveredInr', 'capCutInr', 'minimumTopUpInr', 'feeInr']) || jsonb_build_object(
        'simulated', false,
        'prevention', case when jsonb_typeof(e #> '{statement,prevention}') = 'object' then public.pick(e #> '{statement,prevention}', array['inr', 'charged', 'sharePct', 'feeInr']) else 'null'::jsonb end,
        'lines', (select coalesce(jsonb_agg(public.pick(l, array['type', 'carrier', 'ref', 'description', 'realisedOn', 'how', 'reference', 'recoveredInr', 'sharePct', 'feeInr'])
                    || jsonb_build_object('evidence', (select coalesce(jsonb_agg(to_jsonb(left(x #>> '{}', 200))), '[]'::jsonb)
                         from jsonb_array_elements(case when jsonb_typeof(l -> 'evidence') = 'array' then l -> 'evidence' else '[]'::jsonb end) x
                         where jsonb_typeof(x) = 'string'))), '[]'::jsonb)
                  from jsonb_array_elements(case when jsonb_typeof(e #> '{statement,lines}') = 'array' then e #> '{statement,lines}' else '[]'::jsonb end) l)))
    else null
  end
  from (select jsonb_strip_nulls(jsonb_build_object(
    'id', e -> 'id', 'aggregateId', e -> 'aggregateId', 'shipmentId', e -> 'shipmentId', 'type', e -> 'type',
    'occurredAt', e -> 'occurredAt', 'recordedAt', e -> 'recordedAt', 'source', e -> 'source', 'ws', e -> 'ws')) as base) b
$$;

-- the same as before, with the client of a shared statement taken from the event itself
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
        when e ->> 'type' = 'GAINSHARE_STATEMENT_SHARED' then nullif(e ->> 'clientId', '')
        else sc.client_id
      end as c
    from public.doc_events(data) e
    left join public.shipment_clients sc on sc.team_id = team and sc.shipment_id = e ->> 'shipmentId'
  ) x
  where s is not null and c is not null and s ->> 'id' is not null
  on conflict do nothing;
end $$;
revoke all on function public.copy_client_events(uuid, jsonb) from public, anon, authenticated;
