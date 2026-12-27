-- #1213: a shipment brought in from the wrong spreadsheet and taken out again (SHIPMENT_WITHDRAWN) leaves every team
-- screen; now it leaves the client's page too. client_safe passes the event with its base fields only (id, shipment,
-- type, times, source, ws), never the reason, and copy_client_events routes it, as any shipment event, to the client
-- in shipment_clients. The portal reads it already (PORTAL_EVENT_TYPES and PROJECTED in src/kernel/portal.ts, #1246).
-- Every other branch is as in 20261222230000_demand_client_proposal.sql. Only shipments nobody has worked on can be
-- taken out, so notices and invoices are not involved.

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
    -- #1213: a shipment taken out of an import again leaves the client's page too: the type, shipment and time, never the reason
    when e ->> 'type' = 'SHIPMENT_WITHDRAWN' and coalesce(e ->> 'shipmentId', '') <> '' then base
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
    -- #1043: a client's own demand forecast a planner shared: each line rebuilt from named fields, only lines of a series
    -- whose customer is that client, never a simulated plan; the client's own proposals; a decision without its note
    when e ->> 'type' = 'DEMAND_FORECAST_SHARED' and coalesce(e ->> 'client', '') <> '' and coalesce(e ->> 'cycle', '') ~ '^[0-9]{4}-[0-9]{2}$'
         and e ->> 'grain' in ('week', 'month') and e ->> 'status' in ('draft', 'final') and coalesce(e ->> 'simulated', 'false') = 'false'
         and jsonb_typeof(e -> 'lines') = 'array' then base || jsonb_build_object(
      'client', e -> 'client', 'cycle', e -> 'cycle', 'grain', e -> 'grain', 'status', e -> 'status',
      'lines', (select coalesce(jsonb_agg(public.pick(l, array['key', 'sku', 'site', 'period', 'final', 'finalLo', 'finalHi'])), '[]'::jsonb)
                from jsonb_array_elements(e -> 'lines') l
                where jsonb_typeof(l) = 'object' and split_part(l ->> 'key', '|', 2) = e ->> 'client'))
    when e ->> 'type' = 'DEMAND_CLIENT_PROPOSAL_SET' and coalesce(e ->> 'client', '') <> '' and split_part(coalesce(e ->> 'key', ''), '|', 2) = e ->> 'client'
         and coalesce(e ->> 'simulated', 'false') = 'false' then base || jsonb_strip_nulls(jsonb_build_object(
      'proposalId', e -> 'proposalId', 'cycle', e -> 'cycle', 'grain', e -> 'grain', 'key', e -> 'key', 'period', e -> 'period',
      'qty', e -> 'qty', 'comment', e -> 'comment', 'client', e -> 'client'))
    when e ->> 'type' = 'DEMAND_CLIENT_PROPOSAL_DECIDED' and e ->> 'decision' in ('accepted', 'declined') then base || jsonb_build_object(
      'proposalId', e -> 'proposalId', 'decision', e -> 'decision')
    else null
  end
  from (select jsonb_strip_nulls(jsonb_build_object(
    'id', e -> 'id', 'aggregateId', e -> 'aggregateId', 'shipmentId', e -> 'shipmentId', 'type', e -> 'type',
    'occurredAt', e -> 'occurredAt', 'recordedAt', e -> 'recordedAt', 'source', e -> 'source', 'ws', e -> 'ws')) as base) b
$$;
