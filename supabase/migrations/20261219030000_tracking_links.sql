-- A read-only tracking link for one shipment, for a consignee with no account (issue #382).
--
-- A team contributor, or a client user for their own client's shipment, makes a link. Whoever holds it sees that one
-- shipment and nothing else, read from the client-safe copy (`client_events`, …_client_portal.sql), so the allowlist
-- that keeps cost, margin, notes and carrier rates out of the portal keeps them out of the link too. The link narrows
-- that copy further: no client id, no order lines, no PO number and no carrier.
--
--   tracking_links           one row per link; only a hash of the token is kept
--   create_tracking_link     contributors and admins, or the shipment's own client users; returns the token
--   revoke_tracking_link     the same people; a revoked link shows nothing
--   tracking_link_view       anyone holding the token (anon): the shipment's steps, or an error in plain words
--
-- A link runs until the date its maker chose, or, with none, until 30 days after the shipment is delivered.
-- The arrival range on the page comes from calibration bands the maker's app worked out (kernel/conformal.ts) and
-- stored with the link: numbers only, hours either side of the predicted delivery.

create table public.tracking_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  team_id uuid not null references public.teams (id) on delete cascade,
  shipment_id text not null,
  client_id text not null,
  bands jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);
create index tracking_links_shipment on public.tracking_links (team_id, shipment_id);

alter table public.tracking_links enable row level security;
create policy "members see their team's tracking links" on public.tracking_links for select to authenticated
  using (public.role_in(team_id) is not null);
create policy "client users see their own client's tracking links" on public.tracking_links for select to authenticated
  using (public.my_client(team_id) = client_id);
-- no write policies: made and revoked by the functions below

-- the calibration bands kept with a link: at most 8, each `{loH, hiH, n}` in hours, keyed by bucket id
create function public.clean_bands(b jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, jsonb_build_object('loH', (v ->> 'loH')::numeric, 'hiH', (v ->> 'hiH')::numeric, 'n', (v ->> 'n')::integer)), '{}'::jsonb)
  from (
    select k, v from jsonb_each(case when jsonb_typeof(b) = 'object' then b else '{}'::jsonb end) as e(k, v)
    where k ~ '^[a-z0-9*]{1,12}$' and jsonb_typeof(v) = 'object'
      and jsonb_typeof(v -> 'loH') = 'number' and jsonb_typeof(v -> 'hiH') = 'number' and jsonb_typeof(v -> 'n') = 'number'
      and (v ->> 'loH')::numeric between -2000 and 2000 and (v ->> 'hiH')::numeric between -2000 and 2000
      and (v ->> 'loH')::numeric <= (v ->> 'hiH')::numeric and (v ->> 'n')::numeric between 1 and 1000000
    order by k limit 8
  ) x
$$;

-- ---------- make and revoke ----------
create function public.create_tracking_link(team uuid, shipment text, expires_at timestamptz default null, bands jsonb default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  c text;
  token text;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  select sc.client_id into c from public.shipment_clients sc where sc.team_id = team and sc.shipment_id = shipment;
  if c is null then raise exception 'There is no live shipment % for a client.', shipment; end if;
  if not (public.can_write(team) or public.my_client(team) is not distinct from c) then
    raise exception 'Only contributors, admins and the shipment''s own client can make tracking links.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.client_events x where x.team_id = team and x.client_id = c and x.shipment_id = shipment and x.type = 'SHIPMENT_CREATED') then
    raise exception 'There is no live shipment % for a client.', shipment;
  end if;
  if expires_at is not null and (expires_at <= now() or expires_at > now() + interval '400 days') then
    raise exception 'Choose an end date in the next 400 days.';
  end if;
  if (select count(*) from public.tracking_links l where l.team_id = team and l.shipment_id = shipment and l.revoked_at is null) >= 20 then
    raise exception 'This shipment has 20 tracking links already. Turn some off first.';
  end if;
  token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.tracking_links (token_hash, team_id, shipment_id, client_id, bands, created_by, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), team, shipment, c, public.clean_bands(bands), auth.uid(), create_tracking_link.expires_at);
  return token;
end $$;
revoke all on function public.create_tracking_link(uuid, text, timestamptz, jsonb) from public, anon;
grant execute on function public.create_tracking_link(uuid, text, timestamptz, jsonb) to authenticated;

create function public.revoke_tracking_link(link uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.tracking_links;
begin
  select * into l from public.tracking_links x where x.id = link;
  if l.id is null or not (public.can_write(l.team_id) or public.my_client(l.team_id) is not distinct from l.client_id) then
    raise exception 'There is no such tracking link.' using errcode = '42501';
  end if;
  update public.tracking_links x set revoked_at = coalesce(x.revoked_at, now()) where x.id = link;
end $$;
revoke all on function public.revoke_tracking_link(uuid) from public, anon;
grant execute on function public.revoke_tracking_link(uuid) to authenticated;

-- ---------- what the consignee sees ----------
-- the link's narrower form of one client-safe event
create function public.tracking_safe(e jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case
    when e ->> 'type' = 'SHIPMENT_CREATED' then (e - 'plan') || jsonb_build_object('plan', jsonb_strip_nulls(jsonb_build_object(
      'ref', e #> '{plan,ref}', 'clientId', 'link', 'origin', e #> '{plan,origin}', 'destination', e #> '{plan,destination}',
      'weightKg', e #> '{plan,weightKg}', 'pieces', e #> '{plan,pieces}',
      'refs', public.pick(e #> '{plan,refs}', array['MBL', 'HBL', 'MAWB', 'HAWB', 'Container', 'LR']),
      'legs', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'seq', l -> 'seq', 'mode', l -> 'mode', 'partyId', '', 'from', l -> 'from', 'to', l -> 'to',
          'milestones', coalesce(l -> 'milestones', '[]'::jsonb),
          'details', public.pick(l -> 'details', array['vessel', 'voyage', 'container', 'flight'])
        ))), '[]'::jsonb) from jsonb_array_elements(coalesce(e #> '{plan,legs}', '[]'::jsonb)) l))))
    when e ->> 'type' in ('MILESTONE', 'POD_UPLOADED') then e
    else null
  end
$$;

create function public.tracking_link_view(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  l public.tracking_links;
  evs jsonb;
  last_leg integer;
  delivered_at numeric;
  until timestamptz;
begin
  if token is null or token !~ '^[A-Za-z0-9_-]{40,60}$' then raise exception 'This link is incomplete. Open it again from the message you were sent.'; end if;
  select * into l from public.tracking_links x where x.token_hash = encode(extensions.digest(token, 'sha256'), 'hex');
  if l.id is null then raise exception 'This link is not valid. Ask the sender for a new one.'; end if;
  if l.revoked_at is not null then raise exception 'This link has been turned off. Ask the sender for a new one.'; end if;

  select coalesce(jsonb_agg(public.tracking_safe(x.data) order by x.recorded_at, x.id), '[]'::jsonb) into evs
  from public.client_events x
  where x.team_id = l.team_id and x.client_id = l.client_id and x.shipment_id = l.shipment_id
    and x.type in ('SHIPMENT_CREATED', 'MILESTONE', 'POD_UPLOADED');

  -- delivered: an actual delivery on the shipment's last leg
  select max((leg ->> 'seq')::integer) into last_leg
  from jsonb_array_elements(evs) e, jsonb_array_elements(coalesce(e #> '{plan,legs}', '[]'::jsonb)) leg
  where e ->> 'type' = 'SHIPMENT_CREATED';
  select max((e ->> 'at')::numeric) into delivered_at from jsonb_array_elements(evs) e
  where e ->> 'type' = 'MILESTONE' and e ->> 'code' = 'DELIVERED' and e ->> 'classifier' = 'ACT' and (e ->> 'legSeq')::integer = last_leg;

  until := coalesce(l.expires_at, case when delivered_at is not null then to_timestamp(delivered_at / 1000) + interval '30 days' end);
  if until is not null and now() > until then raise exception 'This link has expired. Ask the sender for a new one.'; end if;

  return jsonb_strip_nulls(jsonb_build_object('events', evs, 'bands', l.bands,
    'until', case when until is not null then floor(extract(epoch from until) * 1000) end));
end $$;
revoke all on function public.tracking_link_view(text) from public;
grant execute on function public.tracking_link_view(text) to anon, authenticated;
