-- #489: the client portal shows the SLA scorecard against the client's own contract, the value report and the quarterly
-- review pack, each shared by an admin.
--
-- The team app writes CLIENT_REPORT_SHARED {clientId, month, report} and REVIEW_PACK_SHARED {clientId, quarter, from,
-- md} (kernel/clientreport.ts): the scorecard from the catalogue's on-time rate with its range, the value lines with
-- measured and estimated kept apart, never cost, revenue, margin or a carrier rate, and never a simulated report. Here:
--   1. both types are admin-only in the database (rule 4: a person approves what reaches a client);
--   2. client_safe gains two branches that rebuild them from named fields only; copy_client_events routes them to the
--      client the event names. Every other branch is as in 20261220030000_gainshare_portal.sql.

insert into public.admin_event_types (type) values
  ('CLIENT_REPORT_SHARED'),
  ('REVIEW_PACK_SHARED')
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
    -- #489: a month's SLA scorecard and value report an admin shared, rebuilt from named fields; never a simulated one,
    -- and only the client's value lines (overbilling caught, early warnings, manual work replaced)
    when e ->> 'type' = 'CLIENT_REPORT_SHARED' and coalesce(e ->> 'clientId', '') <> '' and coalesce(e ->> 'month', '') ~ '^[0-9]{4}-[0-9]{2}$'
         and jsonb_typeof(e #> '{report,scorecard}') = 'object' and coalesce(e #>> '{report,scorecard,simulated}', 'false') = 'false' then base || jsonb_build_object(
      'clientId', e -> 'clientId', 'month', e -> 'month',
      'report', jsonb_build_object(
        'scorecard', public.pick(e #> '{report,scorecard}', array['clientId', 'month', 'partial', 'delivered', 'verdict', 'late', 'allowedLate', 'lateRule']) || jsonb_build_object(
          'simulated', false,
          'onTime', public.pick(case when jsonb_typeof(e #> '{report,scorecard,onTime}') = 'object' then e #> '{report,scorecard,onTime}' end, array['value', 'lo', 'hi', 'n']),
          'target', public.pick(case when jsonb_typeof(e #> '{report,scorecard,target}') = 'object' then e #> '{report,scorecard,target}' end, array['value', 'source']),
          'pod', public.pick(case when jsonb_typeof(e #> '{report,scorecard,pod}') = 'object' then e #> '{report,scorecard,pod}' end, array['limitH', 'source', 'overdue', 'of'])),
        'value', (select coalesce(jsonb_agg(public.pick(l, array['id', 'title', 'basis', 'amount', 'unit', 'headline', 'assumption'])), '[]'::jsonb)
                  from jsonb_array_elements(case when jsonb_typeof(e #> '{report,value}') = 'array' then e #> '{report,value}' else '[]'::jsonb end) l
                  where jsonb_typeof(l) = 'object' and l ->> 'id' in ('overbilling', 'warnings', 'hours'))))
    -- #489: a quarterly review pack an admin shared (kernel/clientcontract.quarterReview: the client's own results
    -- against its own contract), at most 30,000 characters
    when e ->> 'type' = 'REVIEW_PACK_SHARED' and coalesce(e ->> 'clientId', '') <> '' and coalesce(e ->> 'quarter', '') ~ '^[0-9]{4}-Q[1-4]$'
         and jsonb_typeof(e -> 'md') = 'string' and length(e ->> 'md') <= 30000 then base || jsonb_strip_nulls(jsonb_build_object(
      'clientId', e -> 'clientId', 'quarter', e -> 'quarter', 'from', e -> 'from', 'md', e -> 'md'))
    else null
  end
  from (select jsonb_strip_nulls(jsonb_build_object(
    'id', e -> 'id', 'aggregateId', e -> 'aggregateId', 'shipmentId', e -> 'shipmentId', 'type', e -> 'type',
    'occurredAt', e -> 'occurredAt', 'recordedAt', e -> 'recordedAt', 'source', e -> 'source', 'ws', e -> 'ws')) as base) b
$$;

-- the same as before, with the client of a shared report or pack taken from the event itself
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
        when e ->> 'type' in ('CLIENT_REPORT_SHARED', 'REVIEW_PACK_SHARED') then nullif(e ->> 'clientId', '')
        else sc.client_id
      end as c
    from public.doc_events(data) e
    left join public.shipment_clients sc on sc.team_id = team and sc.shipment_id = e ->> 'shipmentId'
  ) x
  where s is not null and c is not null and s ->> 'id' is not null
  on conflict do nothing;
end $$;
revoke all on function public.copy_client_events(uuid, jsonb) from public, anon, authenticated;
