-- The marketplace (issue #503): lane requests, listings and quotes across teams, in a small shared space under
-- row-level security. Builds on the walls (20261220133500_market_walls.sql, #504): posting runs market_gate, and a
-- shipper that is already a 4PL's client is refused and pointed to its own 4PL.
--
--   market_listings   one per team that opts in: name, modes, regions, lanes, and figures it chooses to publish.
--                     Readable by members of any team; set only by the team's admins (market_set_listing)
--   market_requests   a team's lane request. Readable by its own team, and by teams with an active listing whose
--                     modes fit while it is open (market_fits). Posted with market_post_request, closed with
--                     market_close_request
--   market_quotes     a provider's quote on a request, versioned. Readable only by the quoting team and the team that
--                     posted the request. Sent with market_quote
--   events            each team's own steps are also written to its own log: MARKET_LISTING_SET, MARKET_REQUEST_POSTED,
--                     MARKET_REQUEST_CLOSED, MARKET_QUOTE_SENT, and MARKET_QUOTE_RECEIVED to the shipper
--
-- Nothing a team holds privately (rates, clients, volumes, notes) is copied here: only what a person types into a
-- request, a listing or a quote.

create table public.market_listings (
  team_id uuid primary key references public.teams (id) on delete cascade,
  listing jsonb not null,
  modes text[] not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create table public.market_requests (
  id text primary key check (id ~ '^mr_[a-z0-9]{6,40}$'),
  team_id uuid not null references public.teams (id) on delete cascade,
  request jsonb not null,
  modes text[] not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  closes_at timestamptz not null
);
create table public.market_quotes (
  id text primary key check (id ~ '^mq_[a-z0-9]{6,60}$'),
  request_id text not null references public.market_requests (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  provider text not null,
  lines jsonb not null,
  note text,
  valid_to timestamptz not null,
  version integer not null default 1,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index market_quotes_request on public.market_quotes (request_id);

alter table public.market_listings enable row level security;
alter table public.market_requests enable row level security;
alter table public.market_quotes enable row level security;

create function public.in_any_team() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.user_id = auth.uid())
$$;
-- teams whose active listing serves one of the request's modes
create function public.market_fits(req_modes text[], viewer uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.market_listings l where l.team_id = viewer and l.active and l.modes && req_modes)
$$;

create policy "members of any team read listings" on public.market_listings for select to authenticated using (public.in_any_team());
-- the signed-in person belongs to another team whose active listing fits these modes
create function public.market_visible(req_team uuid, req_modes text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.team_id <> req_team and public.market_fits(req_modes, m.team_id))
$$;
create policy "a request is read by its team and by listed teams it fits" on public.market_requests for select to authenticated
  using (public.role_in(team_id) is not null or (status = 'open' and closes_at > now() and public.market_visible(team_id, modes)));
create policy "a quote is read by the quoting team and the asking team" on public.market_quotes for select to authenticated
  using (public.role_in(team_id) is not null
         or exists (select 1 from public.market_requests r where r.id = request_id and public.role_in(r.team_id) is not null));
-- no write policies: the functions below write

-- an event in one team's live log
create function public.market_event(team uuid, eid text, ev jsonb, by_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
begin
  insert into public.docs (team_id, collection, id, data, written_by)
  values (team, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event',
    ev || jsonb_build_object('id', eid, 'shipmentId', '_market', 'occurredAt', t, 'recordedAt', t, 'source', 'manual', 'ws', 'live')),
    public.link_writer(team, by_user))
  on conflict do nothing;
end $$;
revoke all on function public.market_event(uuid, text, jsonb, uuid) from public, anon, authenticated;

-- ---------- listings ----------
create function public.market_set_listing(team uuid, listing jsonb) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  ms text[];
begin
  if public.role_in(team) is distinct from 'admin' then raise exception 'Only an admin can set the team''s listing.' using errcode = '42501'; end if;
  if jsonb_typeof(listing -> 'modes') <> 'array' then raise exception 'Choose at least one mode.'; end if;
  ms := array(select jsonb_array_elements_text(listing -> 'modes'));
  if cardinality(ms) = 0 or not ms <@ array['road', 'rail', 'ocean', 'air'] then raise exception 'Choose at least one mode.'; end if;
  if length(coalesce(listing ->> 'name', '')) not between 2 and 80 or length(coalesce(listing ->> 'published', '')) > 1000 then raise exception 'Give a name of 2 to 80 characters and publish under 1,000 characters.'; end if;
  insert into public.market_listings (team_id, listing, modes, active, updated_at)
  values (team, listing, ms, coalesce((listing ->> 'active')::boolean, true), now())
  on conflict (team_id) do update set listing = excluded.listing, modes = excluded.modes, active = excluded.active, updated_at = now();
  perform public.market_event(team, 'evt_mlist_' || substr(md5(team::text || clock_timestamp()::text), 1, 20),
    jsonb_build_object('aggregateId', '_market:listing', 'type', 'MARKET_LISTING_SET', 'listing', listing, 'actor', coalesce(auth.uid()::text, 'admin')), auth.uid());
end $$;
revoke all on function public.market_set_listing(uuid, jsonb) from public, anon;
grant execute on function public.market_set_listing(uuid, jsonb) to authenticated;

-- ---------- requests ----------
create function public.market_post_request(team uuid, request jsonb, tax text, company text) returns text
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  rid text := request ->> 'id';
  ms text[];
  gate jsonb;
  closes timestamptz;
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can post a request.' using errcode = '42501'; end if;
  if rid is null or rid !~ '^mr_[a-z0-9]{6,40}$' then raise exception 'The request has no valid id.'; end if;
  if jsonb_typeof(request -> 'lanes') <> 'array' or jsonb_array_length(request -> 'lanes') not between 1 and 20 then raise exception 'Give from 1 to 20 lanes.'; end if;
  ms := array(select distinct l ->> 'mode' from jsonb_array_elements(request -> 'lanes') l);
  if not ms <@ array['road', 'rail', 'ocean', 'air'] then raise exception 'Each lane needs a mode.'; end if;
  if length(coalesce(request ->> 'title', '')) not between 3 and 120 then raise exception 'Give the request a title of 3 to 120 characters.'; end if;
  -- the walls (#504): a managed shipper is pointed to its own 4PL; the gate records the block in both logs
  gate := public.market_gate(team, tax, company);
  if (gate ->> 'open')::boolean is not true then
    raise exception 'Your company is already a client of a logistics provider on 4PL OS, so your requests go to them, through their client portal, and are not opened to other providers.';
  end if;
  closes := least(greatest(to_timestamp(coalesce((request ->> 'closesAt')::numeric, 0) / 1000), now() + interval '1 day'), now() + interval '60 days');
  insert into public.market_requests (id, team_id, request, modes, created_by, closes_at) values (rid, team, request, ms, auth.uid(), closes);
  perform public.market_event(team, 'evt_mreq_' || substr(rid, 4), jsonb_build_object('aggregateId', '_market:' || rid, 'type', 'MARKET_REQUEST_POSTED', 'request', request, 'actor', coalesce(auth.uid()::text, 'member')), auth.uid());
  return rid;
end $$;
revoke all on function public.market_post_request(uuid, jsonb, text, text) from public, anon;
grant execute on function public.market_post_request(uuid, jsonb, text, text) to authenticated;

create function public.market_close_request(team uuid, request text) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can close a request.' using errcode = '42501'; end if;
  update public.market_requests set status = 'closed' where id = request and team_id = team and status = 'open';
  if found then
    perform public.market_event(team, 'evt_mreqclose_' || substr(request, 4), jsonb_build_object('aggregateId', '_market:' || request, 'type', 'MARKET_REQUEST_CLOSED', 'requestId', request, 'actor', coalesce(auth.uid()::text, 'member')), auth.uid());
  end if;
end $$;
revoke all on function public.market_close_request(uuid, text) from public, anon;
grant execute on function public.market_close_request(uuid, text) to authenticated;

-- ---------- quotes ----------
-- lines: [{lane, rateInr, unit, transitDays}]
create function public.market_quote(team uuid, request text, lines jsonb, note text, valid_days integer) returns text
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  r public.market_requests;
  l public.market_listings;
  v integer;
  qid text;
  n text := nullif(left(btrim(coalesce(note, '')), 500), '');
  vt timestamptz := now() + make_interval(days => least(greatest(coalesce(valid_days, 14), 1), 90));
  clean jsonb;
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can quote.' using errcode = '42501'; end if;
  select * into r from public.market_requests x where x.id = request;
  if r.id is null or r.status <> 'open' or r.closes_at <= now() then raise exception 'This request is not open.'; end if;
  if r.team_id = team then raise exception 'A team cannot quote on its own request.'; end if;
  select * into l from public.market_listings x where x.team_id = team;
  if l.team_id is null or not l.active or not (l.modes && r.modes) then raise exception 'Your team needs an active listing for one of the request''s modes.'; end if;
  if jsonb_typeof(lines) <> 'array' or jsonb_array_length(lines) = 0 then raise exception 'Price at least one lane.'; end if;
  if exists (select 1 from jsonb_array_elements(lines) q
             where jsonb_typeof(q -> 'lane') <> 'number' or (q ->> 'lane')::numeric not between 0 and jsonb_array_length(r.request -> 'lanes') - 1
                or not public.num_between(q -> 'rateInr', 1, 100000000) or not public.num_between(q -> 'transitDays', 0.5, 120)
                or coalesce(q ->> 'unit', '') not in ('trip', 'tonne', 'container', 'kg'))
     or (select count(distinct q -> 'lane') from jsonb_array_elements(lines) q) <> jsonb_array_length(lines) then
    raise exception 'Each price is for one lane of the request, from ₹1 to ₹10 crore, with a transit of 1 to 120 days and a unit.';
  end if;
  clean := (select jsonb_agg(jsonb_build_object('lane', (q ->> 'lane')::integer, 'rateInr', round((q ->> 'rateInr')::numeric), 'unit', q ->> 'unit', 'transitDays', (q ->> 'transitDays')::numeric) order by (q ->> 'lane')::integer) from jsonb_array_elements(lines) q);
  select coalesce(max(x.version), 0) + 1 into v from public.market_quotes x where x.request_id = request and x.team_id = team;
  qid := 'mq_' || substr(md5(request || team::text), 1, 16) || 'v' || v;
  insert into public.market_quotes (id, request_id, team_id, provider, lines, note, valid_to, version, created_by)
  values (qid, request, team, left(l.listing ->> 'name', 80), clean, n, vt, v, auth.uid());
  perform public.market_event(team, 'evt_mqsent_' || substr(qid, 4), jsonb_build_object('aggregateId', '_market:' || request, 'type', 'MARKET_QUOTE_SENT', 'requestId', request,
    'quote', jsonb_strip_nulls(jsonb_build_object('id', qid, 'requestId', request, 'lines', clean, 'note', n, 'validTo', floor(extract(epoch from vt) * 1000), 'version', v)), 'actor', coalesce(auth.uid()::text, 'member')), auth.uid());
  -- the shipper's copy, in its own log: the provider's published name, never its team
  perform public.market_event(r.team_id, 'evt_mqrecv_' || substr(qid, 4), jsonb_build_object('aggregateId', '_market:' || request, 'type', 'MARKET_QUOTE_RECEIVED',
    'quote', jsonb_strip_nulls(jsonb_build_object('id', qid, 'requestId', request, 'provider', left(l.listing ->> 'name', 80), 'lines', clean, 'note', n, 'validTo', floor(extract(epoch from vt) * 1000), 'version', v, 'at', t)), 'actor', 'marketplace'), r.created_by);
  return qid;
end $$;
revoke all on function public.market_quote(uuid, text, jsonb, text, integer) from public, anon;
grant execute on function public.market_quote(uuid, text, jsonb, text, integer) to authenticated;

-- a listing is an admin's decision (the database writes the event for one; kept in step with ADMIN_ONLY)
insert into public.admin_event_types (type) values ('MARKET_LISTING_SET') on conflict do nothing;
