-- Carrier tender links (issue #381, part of #12): a carrier answers a tender and confirms pickup and delivery from
-- a link, with no account, the same pattern as the driver's delivery link (#135, pod_links). A team member makes a
-- link for one live tender and sends it themselves (no email provider); the carrier opens tender.html, where the
-- token after the # is passed to the functions below, which run for the anon role and check the token's SHA-256.
-- No Edge Function: nothing here needs the service-role key.
--
--   tender_links             one link: the tender, what the carrier is shown, when it expires, and its answer
--   create_tender_link       contributors and admins: for a tender sent in the live workspace and not yet answered;
--                            returns the token once
--   tender_link_view(token)  the carrier's view: the load, the tender's own rate, the link's state. Never margin,
--                            other carriers' prices or the client's name (the view is kept to an allowlist)
--   tender_link_answer       once per link, before the tender expires: writes TENDER_RESPONSE (via 'link'), with
--                            the vehicle and the driver's phone on an acceptance
--   tender_link_times        after an acceptance, for 30 days: the carrier's pickup and delivery times, as milestone
--                            candidates in Intake for a person to check and post (rule 7: nothing posted unreviewed)

create table public.tender_links (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  team_id uuid not null references public.teams (id) on delete cascade,
  tender_id text not null check (tender_id ~ '^[A-Za-z0-9_-]{4,80}$'),
  load_id text not null,
  leg_seq integer not null check (leg_seq > 0),
  party_id text not null,
  view jsonb not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  answer text check (answer in ('accepted', 'rejected')),
  answered_at timestamptz,
  times_sent integer not null default 0
);
create index tender_links_tender on public.tender_links (team_id, tender_id);

alter table public.tender_links enable row level security;
create policy "members see their team's tender links" on public.tender_links for select to authenticated
  using (public.role_in(team_id) is not null);
-- no write policies: made by create_tender_link, used by the functions below

-- the live events of a team with one of these types that mention this aggregate (a load)
create function public.load_events(team uuid, load text, types text[]) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select e from public.docs d, public.doc_events(d.data) e
  where d.team_id = team and d.collection = 'events' and e ->> 'ws' = 'live' and e ->> 'type' = any (types)
    and (e ->> 'loadId' = load or e #>> '{tender,loadId}' = load or e ->> 'aggregateId' = load)
$$;
revoke all on function public.load_events(uuid, text, text[]) from public, anon, authenticated;

-- who stands as the writer of a document a carrier's link writes: the person who made the link, else an admin
create function public.link_writer(team uuid, made_by uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select m.user_id from public.memberships m where m.team_id = team and m.user_id = made_by),
    (select m.user_id from public.memberships m where m.team_id = team order by (m.role = 'admin') desc, m.created_at limit 1))
$$;
revoke all on function public.link_writer(uuid, uuid) from public, anon, authenticated;

-- ---------- make a link ----------
create function public.create_tender_link(team uuid, tender text, view jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  t jsonb;
  token text;
  exp timestamptz;
  v jsonb;
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can make tender links.' using errcode = '42501'; end if;
  select e -> 'tender' into t from public.docs d, public.doc_events(d.data) e
  where d.team_id = team and d.collection = 'events' and e ->> 'ws' = 'live' and e ->> 'type' = 'TENDER_SENT' and e #>> '{tender,id}' = tender
  limit 1;
  if t is null then raise exception 'There is no tender % in the live workspace.', tender; end if;
  if exists (select 1 from public.load_events(team, t ->> 'loadId', array['TENDER_RESPONSE', 'TENDER_WITHDRAWN']) e where e ->> 'tenderId' = tender) then
    raise exception 'This tender is already answered or withdrawn.';
  end if;
  if (t ->> 'expiresAt')::numeric <= extract(epoch from now()) * 1000 then raise exception 'This tender has expired. Send a new one.'; end if;
  exp := to_timestamp((t ->> 'expiresAt')::numeric / 1000);
  -- what the carrier sees: named fields only, plus the tender's own facts from the log, never from the page
  v := public.pick(view, array['ref', 'mode', 'from', 'to', 'fromId', 'toId', 'readyAt', 'requiredAt', 'pieces', 'weightKg', 'volumeCbm', 'equipment', 'lastLeg', 'carrier'])
    || jsonb_build_object('tenderId', tender, 'legSeq', t -> 'legSeq', 'rate', t -> 'rate', 'ccy', t -> 'ccy', 'expiresAt', t -> 'expiresAt');
  token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.tender_links (token_hash, team_id, tender_id, load_id, leg_seq, party_id, view, created_by, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), team, tender, t ->> 'loadId', (t ->> 'legSeq')::integer, t ->> 'partyId', v, auth.uid(), exp);
  return token;
end $$;
revoke all on function public.create_tender_link(uuid, text, jsonb) from public, anon;
grant execute on function public.create_tender_link(uuid, text, jsonb) to authenticated;

-- one link by its token, or an error a carrier can read
create function public.tender_link_row(token text) returns public.tender_links
language plpgsql stable security definer set search_path = '' as $$
declare l public.tender_links;
begin
  if token is null or token !~ '^[A-Za-z0-9_-]{40,60}$' then raise exception 'This link is incomplete. Open it again from the message you were sent.'; end if;
  select * into l from public.tender_links x where x.token_hash = encode(extensions.digest(token, 'sha256'), 'hex');
  if l.token_hash is null then raise exception 'This link is not valid. Ask the logistics team for a new one.'; end if;
  return l;
end $$;
revoke all on function public.tender_link_row(text) from public, anon, authenticated;

-- how long a link stays open: until the tender expires, or for 30 days after an acceptance (for the times)
create function public.tender_link_open_until(l public.tender_links) returns timestamptz
language sql stable set search_path = '' as $$
  select case when l.answer = 'accepted' then l.answered_at + interval '30 days' else l.expires_at end
$$;

-- ---------- what the carrier sees ----------
create function public.tender_link_view(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.tender_links := public.tender_link_row(token);
begin
  if l.answer = 'rejected' then return jsonb_build_object('state', 'declined', 'view', l.view); end if;
  if now() > public.tender_link_open_until(l) then raise exception 'This link has expired. Ask the logistics team for a new one.'; end if;
  return jsonb_build_object('state', coalesce(l.answer, 'open'), 'view', l.view, 'timesSent', l.times_sent);
end $$;
revoke all on function public.tender_link_view(text) from public;
grant execute on function public.tender_link_view(text) to anon, authenticated;

-- ---------- the carrier answers ----------
create function public.tender_link_answer(token text, answer text, reason text default null, vehicle text default null, driver_phone text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  l public.tender_links := public.tender_link_row(token);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  v text := upper(regexp_replace(btrim(coalesce(vehicle, '')), '\s+', ' ', 'g'));
  p text := btrim(coalesce(driver_phone, ''));
  r text := nullif(left(btrim(coalesce(reason, '')), 300), '');
  eid text;
  ev jsonb;
begin
  if answer is null or answer not in ('accepted', 'rejected') then raise exception 'Accept or decline.'; end if;
  if l.answer is not null then raise exception 'This tender has already been answered from this link.'; end if;
  if now() > l.expires_at then raise exception 'This tender has expired. Ask the logistics team for a new one.'; end if;
  if exists (select 1 from public.load_events(l.team_id, l.load_id, array['TENDER_RESPONSE', 'TENDER_WITHDRAWN']) e where e ->> 'tenderId' = l.tender_id) then
    raise exception 'This tender is closed: it was answered another way or withdrawn.';
  end if;
  if answer = 'accepted' then
    if v !~ '^[A-Z0-9][A-Z0-9 -]{2,19}$' then raise exception 'Enter the vehicle number, 3 to 20 letters and digits.'; end if;
    if p !~ '^\+?[0-9][0-9 ()-]{6,19}$' then raise exception 'Enter the driver''s phone number.'; end if;
  elsif r is null then raise exception 'Say why you decline, so the team can find another carrier.';
  end if;
  -- the same id however often it is sent: one answer per link
  eid := 'evt_tlink_' || substr(l.token_hash, 1, 32);
  ev := jsonb_strip_nulls(jsonb_build_object('id', eid, 'aggregateId', l.load_id, 'shipmentId', l.load_id, 'type', 'TENDER_RESPONSE',
    'tenderId', l.tender_id, 'loadId', l.load_id, 'response', answer, 'reason', to_jsonb(r), 'via', 'link',
    'vehicle', case when answer = 'accepted' then to_jsonb(v) end, 'driverPhone', case when answer = 'accepted' then to_jsonb(p) end,
    'occurredAt', t, 'recordedAt', t, 'source', 'link', 'actor', 'carrier:' || l.party_id, 'ws', 'live'));
  update public.tender_links x set answer = tender_link_answer.answer, answered_at = now() where x.token_hash = l.token_hash and x.answer is null;
  if not found then raise exception 'This tender has already been answered from this link.'; end if;
  insert into public.docs (team_id, collection, id, data, written_by)
  values (l.team_id, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event', ev), public.link_writer(l.team_id, l.created_by))
  on conflict do nothing;
  return answer;
end $$;
revoke all on function public.tender_link_answer(text, text, text, text, text) from public;
grant execute on function public.tender_link_answer(text, text, text, text, text) to anon, authenticated;

-- ---------- the carrier confirms pickup and delivery ----------
create function public.tender_link_times(token text, pickup_at bigint default null, delivery_at bigint default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  l public.tender_links := public.tender_link_row(token);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  ship text;
  mode text := l.view ->> 'mode';
  last boolean := coalesce((l.view ->> 'lastLeg')::boolean, false);
  c jsonb := '[]'::jsonb;
  n integer := 0;
begin
  if l.answer is distinct from 'accepted' then raise exception 'Times can be sent only after the tender is accepted.'; end if;
  if now() > public.tender_link_open_until(l) then raise exception 'This link has expired. Call the logistics team.'; end if;
  if pickup_at is null and delivery_at is null then raise exception 'Enter the pickup time, the delivery time or both.'; end if;
  if l.times_sent >= 10 then raise exception 'Times have been sent 10 times from this link. Call the logistics team.'; end if;
  if pickup_at is not null and (pickup_at < extract(epoch from l.created_at) * 1000 - 86400000 or pickup_at > t + 400 * 86400000::bigint) then raise exception 'The pickup time is not a likely date.'; end if;
  if delivery_at is not null and (delivery_at < extract(epoch from l.created_at) * 1000 - 86400000 or delivery_at > t + 400 * 86400000::bigint) then raise exception 'The delivery time is not a likely date.'; end if;
  if pickup_at is not null and delivery_at is not null and delivery_at <= pickup_at then raise exception 'The delivery must be after the pickup.'; end if;
  select e ->> 'bookedShipmentId' into ship from public.load_events(l.team_id, l.load_id, array['LOAD_BOOKED']) e limit 1;
  if ship is null then raise exception 'The logistics team has not booked this load yet. Send the times once they have.'; end if;

  -- a time in the future is the carrier's estimate; a time past is what they say happened. A person checks both.
  if pickup_at is not null then
    c := c || jsonb_build_array(jsonb_build_object('row', 1, 'refType', 'shipment', 'ref', ship, 'shipmentId', ship, 'legSeq', l.leg_seq,
      'code', case when mode = 'road' then 'PICKED_UP' else 'DEPARTED' end, 'classifier', case when pickup_at > t then 'EST' else 'ACT' end, 'at', pickup_at,
      'location', l.view ->> 'fromId', 'include', true, 'errors', '[]'::jsonb,
      'warnings', jsonb_build_array('Reported by the carrier through their tender link. Check it before posting.')));
  end if;
  if delivery_at is not null then
    c := c || jsonb_build_array(jsonb_build_object('row', 2, 'refType', 'shipment', 'ref', ship, 'shipmentId', ship, 'legSeq', l.leg_seq,
      'code', case when mode = 'road' and last then 'DELIVERED' else 'ARRIVED' end, 'classifier', case when delivery_at > t then 'EST' else 'ACT' end, 'at', delivery_at,
      'location', l.view ->> 'toId', 'include', true, 'errors', '[]'::jsonb,
      'warnings', jsonb_build_array('Reported by the carrier through their tender link. Check it before posting.')));
  end if;
  update public.tender_links x set times_sent = x.times_sent + 1 where x.token_hash = l.token_hash returning x.times_sent into n;
  insert into public.docs (team_id, collection, id, data, written_by)
  values (l.team_id, 'staging', 'stg_tlink_' || substr(l.token_hash, 1, 24) || '_' || n,
    jsonb_strip_nulls(jsonb_build_object('id', 'stg_tlink_' || substr(l.token_hash, 1, 24) || '_' || n, 'source', 'link',
      'label', 'Times from ' || coalesce(l.view ->> 'carrier', 'the carrier') || ' for ' || coalesce(l.view ->> 'ref', l.load_id),
      'createdAt', t, 'createdBy', 'carrier:' || l.party_id, 'status', 'pending', 'candidates', c,
      'raw', jsonb_build_object('summary', 'Sent by the carrier from the tender link. Nothing is posted until a person checks it.'), 'ws', 'live')),
    public.link_writer(l.team_id, l.created_by))
  on conflict do nothing;
  return 'queued';
end $$;
revoke all on function public.tender_link_times(text, bigint, bigint) from public;
grant execute on function public.tender_link_times(text, bigint, bigint) to anon, authenticated;
