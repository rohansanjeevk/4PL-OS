-- Weekly rate requests to transporters by link (issue #406, after #381 and #398). An admin sets up a request
-- (RATE_REQUEST_SET, admin-only): road lanes, truck types, the transporters asked. Each week a team member makes one
-- link per transporter and sends it themselves; the transporter opens rates.html, where the token after the # is
-- passed to the functions below, which run for the anon role and check the token's SHA-256. The same pattern as the
-- carrier tender links (…_tender_links.sql). No Edge Function, nothing sent by the OS on its own.
--
--   rate_request_links          one link: the request, the week, the transporter, what they are shown, when it
--                               closes, and when it was answered
--   create_rate_request_link    contributors and admins: for an active request saved in the live workspace and a
--                               transporter on it; returns the token once. A new link for the same request, week and
--                               transporter replaces an unanswered one
--   rate_request_link_view      the transporter's view: the lanes, the truck types, the deadline. Never other
--                               transporters' answers, the contracted rate or margin (an allowlist)
--   rate_request_link_answer    once per link, before it closes: writes RATE_QUOTE_RECEIVED (via 'link'), a dated
--                               indication per lane and truck type, not a booking

insert into public.admin_event_types (type) values
  ('RATE_REQUEST_SET')
on conflict (type) do nothing;

create table public.rate_request_links (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  team_id uuid not null references public.teams (id) on delete cascade,
  request_id text not null check (request_id ~ '^rr_[a-z0-9]{4,40}$'),
  week date not null,
  party_id text not null check (party_id ~ '^[A-Za-z0-9_-]{2,40}$'),
  view jsonb not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  answered_at timestamptz
);
create index rate_request_links_request on public.rate_request_links (team_id, request_id, week);

alter table public.rate_request_links enable row level security;
create policy "members see their team's rate request links" on public.rate_request_links for select to authenticated
  using (public.role_in(team_id) is not null);
-- no write policies: made by create_rate_request_link, used by the functions below

-- ---------- make a link ----------
create function public.create_rate_request_link(team uuid, request text, party text, view jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  token text;
  wk date;
  v jsonb;
  open_days integer;
  wd integer;
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can make rate request links.' using errcode = '42501'; end if;
  -- the request as an admin last saved it in the live workspace (written by an admin: the database refuses others)
  select e -> 'request' into r from public.docs d, public.doc_events(d.data) e
  where d.team_id = team and d.collection = 'events' and e ->> 'ws' = 'live' and e ->> 'type' = 'RATE_REQUEST_SET' and e #>> '{request,id}' = request
  order by (e ->> 'recordedAt')::numeric desc
  limit 1;
  if r is null then raise exception 'There is no rate request % in the live workspace.', request; end if;
  if coalesce((r ->> 'active')::boolean, false) is not true then raise exception 'This rate request is paused.'; end if;
  if not coalesce(r -> 'carriers' ? party, false) then raise exception 'This transporter is not on the request.'; end if;
  open_days := least(greatest(coalesce((r ->> 'openDays')::integer, 3), 1), 7);
  wd := least(greatest(coalesce((r ->> 'weekday')::integer, 1), 0), 6);
  -- the week: the request's send day on or before today (UTC)
  wk := (now() at time zone 'utc')::date - ((extract(dow from (now() at time zone 'utc'))::integer - wd + 7) % 7);
  -- what the transporter sees: named fields from the page, plus the request's own lanes, trucks and terms from the log
  v := public.pick(view, array['request', 'carrier'])
    || jsonb_build_object('requestId', request, 'week', to_char(wk, 'YYYY-MM-DD'),
      'lanes', (select coalesce(jsonb_agg(jsonb_build_object('from', l ->> 'from', 'to', l ->> 'to',
                  'fromName', coalesce((select x ->> 'fromName' from jsonb_array_elements(case when jsonb_typeof(view -> 'lanes') = 'array' then view -> 'lanes' else '[]'::jsonb end) x
                                        where x ->> 'from' = l ->> 'from' and x ->> 'to' = l ->> 'to' and jsonb_typeof(x -> 'fromName') = 'string' limit 1), l ->> 'from'),
                  'toName', coalesce((select x ->> 'toName' from jsonb_array_elements(case when jsonb_typeof(view -> 'lanes') = 'array' then view -> 'lanes' else '[]'::jsonb end) x
                                        where x ->> 'from' = l ->> 'from' and x ->> 'to' = l ->> 'to' and jsonb_typeof(x -> 'toName') = 'string' limit 1), l ->> 'to'))), '[]'::jsonb)
                from jsonb_array_elements(case when jsonb_typeof(r -> 'lanes') = 'array' then r -> 'lanes' else '[]'::jsonb end) l),
      'trucks', case when jsonb_typeof(r -> 'trucks') = 'array' then r -> 'trucks' else '[]'::jsonb end,
      'validDays', r -> 'validDays',
      'expiresAt', floor(extract(epoch from now() + make_interval(days => open_days)) * 1000));
  -- one open link per request, week and transporter: a new one replaces an unanswered one
  delete from public.rate_request_links x where x.team_id = team and x.request_id = request and x.week = wk and x.party_id = party and x.answered_at is null;
  if exists (select 1 from public.rate_request_links x where x.team_id = team and x.request_id = request and x.week = wk and x.party_id = party) then
    raise exception 'This transporter has already answered this week''s request.';
  end if;
  token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.rate_request_links (token_hash, team_id, request_id, week, party_id, view, created_by, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), team, request, wk, party, v, auth.uid(), now() + make_interval(days => open_days));
  return token;
end $$;
revoke all on function public.create_rate_request_link(uuid, text, text, jsonb) from public, anon;
grant execute on function public.create_rate_request_link(uuid, text, text, jsonb) to authenticated;

-- one link by its token, or an error a transporter can read
create function public.rate_request_link_row(token text) returns public.rate_request_links
language plpgsql stable security definer set search_path = '' as $$
declare l public.rate_request_links;
begin
  if token is null or token !~ '^[A-Za-z0-9_-]{40,60}$' then raise exception 'This link is incomplete. Open it again from the message you were sent.'; end if;
  select * into l from public.rate_request_links x where x.token_hash = encode(extensions.digest(token, 'sha256'), 'hex');
  if l.token_hash is null then raise exception 'This link is not valid. Ask the logistics team for a new one.'; end if;
  return l;
end $$;
revoke all on function public.rate_request_link_row(text) from public, anon, authenticated;

-- ---------- what the transporter sees ----------
create function public.rate_request_link_view(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.rate_request_links := public.rate_request_link_row(token);
begin
  if l.answered_at is not null then return jsonb_build_object('state', 'answered', 'view', l.view); end if;
  if now() > l.expires_at then raise exception 'This link has closed. Ask the logistics team for a new one.'; end if;
  return jsonb_build_object('state', 'open', 'view', l.view);
end $$;
revoke all on function public.rate_request_link_view(text) from public;
grant execute on function public.rate_request_link_view(text) to anon, authenticated;

-- ---------- the transporter answers ----------
-- rates: [{lane: index into the view's lanes, truck: one of the view's trucks, rateInr: per trip}]
create function public.rate_request_link_answer(token text, rates jsonb, note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  l public.rate_request_links := public.rate_request_link_row(token);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  n text := nullif(left(btrim(coalesce(note, '')), 500), '');
  lanes jsonb := case when jsonb_typeof(l.view -> 'lanes') = 'array' then l.view -> 'lanes' else '[]'::jsonb end;
  trucks jsonb := case when jsonb_typeof(l.view -> 'trucks') = 'array' then l.view -> 'trucks' else '[]'::jsonb end;
  valid integer := least(greatest(coalesce((l.view ->> 'validDays')::integer, 7), 1), 30);
  lines jsonb;
  eid text;
  ev jsonb;
begin
  if l.answered_at is not null then raise exception 'This request has already been answered from this link.'; end if;
  if now() > l.expires_at then raise exception 'This link has closed. Ask the logistics team for a new one.'; end if;
  if jsonb_typeof(rates) is distinct from 'array' or jsonb_array_length(rates) = 0 then raise exception 'Enter at least one rate.'; end if;
  if jsonb_array_length(rates) > jsonb_array_length(lanes) * jsonb_array_length(trucks) then raise exception 'There are more rates than lanes and trucks.'; end if;
  if exists (
    select 1 from jsonb_array_elements(rates) x
    where jsonb_typeof(x -> 'lane') is distinct from 'number' or (x ->> 'lane')::numeric % 1 <> 0
      or (x ->> 'lane')::integer < 0 or (x ->> 'lane')::integer >= jsonb_array_length(lanes)
      or jsonb_typeof(x -> 'truck') is distinct from 'string' or not (trucks ? (x ->> 'truck'))
      or not public.num_between(x -> 'rateInr', 500, 2000000)
  ) then raise exception 'Each rate must be for a lane and truck in this request, from ₹500 to ₹20,00,000 per trip.'; end if;
  if (select count(distinct (x ->> 'lane') || '|' || (x ->> 'truck')) from jsonb_array_elements(rates) x) <> jsonb_array_length(rates) then
    raise exception 'A lane and truck has two rates.';
  end if;
  lines := (select jsonb_agg(jsonb_build_object('from', lanes -> ((x ->> 'lane')::integer) ->> 'from', 'to', lanes -> ((x ->> 'lane')::integer) ->> 'to',
                    'truck', x ->> 'truck', 'rateInr', round((x ->> 'rateInr')::numeric)))
            from jsonb_array_elements(rates) x);
  -- the same id however often it is sent: one answer per link
  eid := 'evt_rlink_' || substr(l.token_hash, 1, 32);
  ev := jsonb_strip_nulls(jsonb_build_object('id', eid, 'aggregateId', '_ratequote:' || l.request_id, 'shipmentId', '_ratequote', 'type', 'RATE_QUOTE_RECEIVED',
    'requestId', l.request_id, 'week', to_char(l.week, 'YYYY-MM-DD'), 'partyId', l.party_id, 'rates', lines,
    'validTo', t + valid * 86400000::bigint, 'note', to_jsonb(n), 'via', 'link',
    'occurredAt', t, 'recordedAt', t, 'source', 'link', 'actor', 'carrier:' || l.party_id, 'ws', 'live'));
  update public.rate_request_links x set answered_at = now() where x.token_hash = l.token_hash and x.answered_at is null;
  if not found then raise exception 'This request has already been answered from this link.'; end if;
  insert into public.docs (team_id, collection, id, data, written_by)
  values (l.team_id, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event', ev), public.link_writer(l.team_id, l.created_by))
  on conflict do nothing;
  return 'answered';
end $$;
revoke all on function public.rate_request_link_answer(text, jsonb, text) from public;
grant execute on function public.rate_request_link_answer(text, jsonb, text) to anon, authenticated;
