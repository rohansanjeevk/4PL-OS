-- #1043 (portal half of #733): a client sees its own demand forecast in the portal and comments on it.
--
-- The team app writes DEMAND_FORECAST_SHARED {client, cycle, grain, status, lines} (kernel/demand.ts shareForecastEvent):
-- one client's consensus lines with their ranges, nothing else, never a simulated plan. Here:
--   1. client_safe gains three branches, each rebuilt from named fields only:
--        DEMAND_FORECAST_SHARED          the lines of series whose customer is that client (key sku|customer|site)
--        DEMAND_CLIENT_PROPOSAL_SET      a proposal on that client's own series
--        DEMAND_CLIENT_PROPOSAL_DECIDED  the decision only, not the planner's note
--      copy_client_events routes the first two to the client the event names and a decision to the client whose
--      proposal it decides. Every other branch is as in 20261222060000_portal_reports.sql.
--   2. propose_portal_forecast(team, proposal) lets a client user write DEMAND_CLIENT_PROPOSAL_SET, the one client-written
--      demand event. It forces the client to the caller's own (my_client) and accepts only a series and period of that
--      client's latest shared forecast for the cycle and grain, while that forecast is a draft; the checks are
--      proposalErrors in src/kernel/demand.ts, keep the two in step. A proposal changes nothing by itself: a planner
--      accepts or declines it in Demand planning, and an acceptance writes the override with the client as its source.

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

-- the same as before, with the client of a shared forecast or a proposal taken from the event itself, and a decision
-- routed to the client whose proposal it decides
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
        when e ->> 'type' in ('DEMAND_FORECAST_SHARED', 'DEMAND_CLIENT_PROPOSAL_SET') then nullif(e ->> 'client', '')
        -- a decision goes to the client whose proposal it decides, and only once that proposal is in its copy
        when e ->> 'type' = 'DEMAND_CLIENT_PROPOSAL_DECIDED' then (select x.client_id from public.client_events x
          where x.team_id = team and x.type = 'DEMAND_CLIENT_PROPOSAL_SET' and x.data ->> 'proposalId' = e ->> 'proposalId' limit 1)
        else sc.client_id
      end as c
    from public.doc_events(data) e
    left join public.shipment_clients sc on sc.team_id = team and sc.shipment_id = e ->> 'shipmentId'
  ) x
  where s is not null and c is not null and s ->> 'id' is not null
  on conflict do nothing;
end $$;
revoke all on function public.copy_client_events(uuid, jsonb) from public, anon, authenticated;

-- ---------- a client proposes a figure for a period of its own forecast ----------
create function public.propose_portal_forecast(team uuid, proposal jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c text := public.my_client(team);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  pid text := proposal ->> 'proposalId';
  eid text;
  shared jsonb;
  ev jsonb;
begin
  if c is null then raise exception 'Only a client user of this team can comment on a forecast.' using errcode = '42501'; end if;
  if pid is null or pid !~ '^cp_[a-z0-9]{6,40}$' then raise exception 'The comment has no valid id.'; end if;
  eid := 'evt_portal_cp_' || substr(pid, 4);
  -- the same comment again is harmless; an id another client already used is not theirs to reuse
  if exists (select 1 from public.docs d where d.team_id = team and d.collection = 'events' and d.id = 'live_' || eid) then
    if exists (select 1 from public.client_events x where x.team_id = team and x.client_id = c and x.id = eid) then return eid; end if;
    raise exception 'Please send the comment again.';
  end if;
  if coalesce(proposal ->> 'grain', '') not in ('week', 'month') or coalesce(proposal ->> 'cycle', '') !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'Say which plan the comment is on.'; end if;
  -- the newest forecast shared with this client for the cycle and grain
  select x.data into shared from public.client_events x
  where x.team_id = team and x.client_id = c and x.type = 'DEMAND_FORECAST_SHARED'
    and x.data ->> 'cycle' = proposal ->> 'cycle' and x.data ->> 'grain' = proposal ->> 'grain'
  order by x.recorded_at desc limit 1;
  if shared is null then raise exception 'There is no forecast shared with you for that plan.'; end if;
  if shared ->> 'status' <> 'draft' then raise exception 'That plan is final. Comments open again with the next draft.'; end if;
  if split_part(coalesce(proposal ->> 'key', ''), '|', 2) <> c or not exists (
    select 1 from jsonb_array_elements(shared -> 'lines') l where l ->> 'key' = proposal ->> 'key' and l ->> 'period' = proposal ->> 'period') then
    raise exception 'That series and period are not in your forecast.';
  end if;
  if not public.num_between(proposal -> 'qty', 0, 1000000000) then raise exception 'The proposed figure must be zero or more.'; end if;
  if length(btrim(coalesce(proposal ->> 'comment', ''))) not between 1 and 400 then raise exception 'Add a comment, in up to 400 characters.'; end if;
  if (select count(*) from public.client_events x where x.team_id = team and x.client_id = c and x.type = 'DEMAND_CLIENT_PROPOSAL_SET' and x.recorded_at > t - 86400000) >= 100 then
    raise exception 'You have sent 100 comments today. Please try again tomorrow, or contact your planner.';
  end if;

  ev := jsonb_build_object('id', eid, 'aggregateId', '_demand:' || pid, 'shipmentId', '_demand', 'type', 'DEMAND_CLIENT_PROPOSAL_SET',
    'proposalId', pid, 'cycle', proposal -> 'cycle', 'grain', proposal -> 'grain', 'key', proposal -> 'key', 'period', proposal -> 'period',
    'qty', proposal -> 'qty', 'comment', to_jsonb(btrim(proposal ->> 'comment')), 'client', c,
    'occurredAt', t, 'recordedAt', t, 'source', 'portal', 'actor', 'client:' || auth.uid(), 'ws', 'live');
  insert into public.docs (team_id, collection, id, data, written_by)
  -- live documents carry the live_ prefix (kernel/work.ts LIVE_DOC)
  values (team, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event', ev), auth.uid())
  on conflict do nothing;
  return eid;
end $$;
revoke all on function public.propose_portal_forecast(uuid, jsonb) from public, anon;
grant execute on function public.propose_portal_forecast(uuid, jsonb) to authenticated;

-- ---------- backfill: forecasts already shared ----------
select public.rebuild_client_events(id) from public.teams;
