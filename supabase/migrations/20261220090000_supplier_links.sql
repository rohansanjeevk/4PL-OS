-- Supplier update links (issue #497, the tender-link pattern of #381 and #406). The team imports its purchase orders
-- (INBOUND_PO_IMPORTED); a team member makes a link for one purchase order and sends it to the supplier themselves.
-- The supplier opens supplier.html, where the token after the # is passed to the functions below, which run for the
-- anon role and check the token's SHA-256. No Edge Function, nothing sent by the OS on its own.
--
--   supplier_links          one link: the purchase order, what the supplier is shown, when it closes, whether it was
--                           revoked, and how often it was answered
--   create_supplier_link    contributors and admins: for a purchase order imported in the live workspace; the view is
--                           built here from the log (the order's lines: item, quantity, due date, plant), never from
--                           the page, so it holds no price and no other order. Returns the token once; a new link
--                           for the same order revokes the old one
--   revoke_supplier_link    contributors and admins: the order's links stop working at once
--   supplier_link_view      the supplier's view, while open; an expired or revoked link shows nothing
--   supplier_link_answer    up to 20 answers per link before it closes: writes SUPPLIER_UPDATE (via 'link') with the
--                           ready date, quantity shipped, carrier and reference per line, each checked

create table public.supplier_links (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  team_id uuid not null references public.teams (id) on delete cascade,
  po_id text not null check (po_id ~ '^ipo_[a-z0-9]{4,40}$'),
  view jsonb not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  answers integer not null default 0 check (answers between 0 and 20),
  last_answer_at timestamptz
);
create index supplier_links_po on public.supplier_links (team_id, po_id);

alter table public.supplier_links enable row level security;
create policy "members see their team's supplier links" on public.supplier_links for select to authenticated
  using (public.role_in(team_id) is not null);
-- no write policies: made by create_supplier_link, used by the functions below

-- ---------- make a link ----------
create function public.create_supplier_link(team uuid, po text, days integer default 14) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p jsonb;
  token text;
  v jsonb;
  open_days integer := least(greatest(coalesce(days, 14), 1), 60);
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can make supplier links.' using errcode = '42501'; end if;
  -- the purchase order as last imported in the live workspace
  select x into p from public.docs d, public.doc_events(d.data) e, jsonb_array_elements(case when jsonb_typeof(e -> 'pos') = 'array' then e -> 'pos' else '[]'::jsonb end) x
  where d.team_id = team and d.collection = 'events' and e ->> 'ws' = 'live' and e ->> 'type' = 'INBOUND_PO_IMPORTED' and x ->> 'id' = po
  order by (e ->> 'recordedAt')::numeric desc
  limit 1;
  if p is null then raise exception 'There is no purchase order % in the live workspace.', po; end if;
  -- what the supplier sees: named fields only (kernel/inbound.ts supplierView); plant names are the location ids
  v := jsonb_build_object('poId', po, 'po', p ->> 'ref', 'supplier', p ->> 'supplier',
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('line', l -> 'line', 'sku', l ->> 'sku', 'description', l ->> 'description',
                'qty', l -> 'qty', 'dueAt', l -> 'dueAt', 'site', l ->> 'site') order by (l ->> 'line')::numeric), '[]'::jsonb)
              from jsonb_array_elements(case when jsonb_typeof(p -> 'lines') = 'array' then p -> 'lines' else '[]'::jsonb end) l),
    'expiresAt', floor(extract(epoch from now() + make_interval(days => open_days)) * 1000));
  -- one live link per order
  update public.supplier_links x set revoked_at = now() where x.team_id = team and x.po_id = po and x.revoked_at is null;
  token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.supplier_links (token_hash, team_id, po_id, view, created_by, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), team, po, v, auth.uid(), now() + make_interval(days => open_days));
  return token;
end $$;
revoke all on function public.create_supplier_link(uuid, text, integer) from public, anon;
grant execute on function public.create_supplier_link(uuid, text, integer) to authenticated;

create function public.revoke_supplier_link(team uuid, po text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can revoke supplier links.' using errcode = '42501'; end if;
  update public.supplier_links x set revoked_at = now() where x.team_id = team and x.po_id = po and x.revoked_at is null;
end $$;
revoke all on function public.revoke_supplier_link(uuid, text) from public, anon;
grant execute on function public.revoke_supplier_link(uuid, text) to authenticated;

-- one open link by its token, or an error a supplier can read; an expired or revoked link shows nothing
create function public.supplier_link_row(token text) returns public.supplier_links
language plpgsql stable security definer set search_path = '' as $$
declare l public.supplier_links;
begin
  if token is null or token !~ '^[A-Za-z0-9_-]{40,60}$' then raise exception 'This link is incomplete. Open it again from the message you were sent.'; end if;
  select * into l from public.supplier_links x where x.token_hash = encode(extensions.digest(token, 'sha256'), 'hex');
  if l.token_hash is null or l.revoked_at is not null then raise exception 'This link is not valid. Ask the buyer for a new one.'; end if;
  if now() > l.expires_at then raise exception 'This link has closed. Ask the buyer for a new one.'; end if;
  return l;
end $$;
revoke all on function public.supplier_link_row(text) from public, anon, authenticated;

-- ---------- what the supplier sees ----------
create function public.supplier_link_view(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.supplier_links := public.supplier_link_row(token);
begin
  return jsonb_build_object('state', 'open', 'answers', l.answers, 'view', l.view);
end $$;
revoke all on function public.supplier_link_view(text) from public;
grant execute on function public.supplier_link_view(text) to anon, authenticated;

-- ---------- the supplier answers ----------
-- updates: [{line, readyAt (ms, optional), qtyShipped (optional), carrier (optional), reference (optional)}]
create function public.supplier_link_answer(token text, updates jsonb, note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  l public.supplier_links := public.supplier_link_row(token);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  n text := nullif(left(btrim(coalesce(note, '')), 500), '');
  lines jsonb := case when jsonb_typeof(l.view -> 'lines') = 'array' then l.view -> 'lines' else '[]'::jsonb end;
  clean jsonb;
  eid text;
  ev jsonb;
begin
  if l.answers >= 20 then raise exception 'This link has been answered 20 times. Ask the buyer for a new one.'; end if;
  if jsonb_typeof(updates) is distinct from 'array' or jsonb_array_length(updates) = 0 then raise exception 'Give at least one line.'; end if;
  if jsonb_array_length(updates) > jsonb_array_length(lines) then raise exception 'There are more answers than lines.'; end if;
  if exists (
    select 1 from jsonb_array_elements(updates) u
    left join lateral (select x from jsonb_array_elements(lines) x where x -> 'line' = u -> 'line' limit 1) o on true
    where o.x is null
      or (u ? 'qtyShipped' and jsonb_typeof(u -> 'qtyShipped') <> 'null' and not public.num_between(u -> 'qtyShipped', 0, (o.x ->> 'qty')::numeric * 1.5))
      or (u ? 'readyAt' and jsonb_typeof(u -> 'readyAt') <> 'null' and not public.num_between(u -> 'readyAt', (o.x ->> 'dueAt')::numeric - 400 * 86400000::numeric, (o.x ->> 'dueAt')::numeric + 400 * 86400000::numeric))
      or length(coalesce(u ->> 'carrier', '')) > 80 or length(coalesce(u ->> 'reference', '')) > 60
  ) then raise exception 'Each answer must be for a line on this order, with a quantity from 0 to one and a half times the order and a date near the due date.'; end if;
  if (select count(distinct u -> 'line') from jsonb_array_elements(updates) u) <> jsonb_array_length(updates) then raise exception 'A line has two answers.'; end if;
  clean := (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('line', (u ->> 'line')::integer,
              'readyAt', case when jsonb_typeof(u -> 'readyAt') = 'number' then floor((u ->> 'readyAt')::numeric) end,
              'qtyShipped', case when jsonb_typeof(u -> 'qtyShipped') = 'number' then (u ->> 'qtyShipped')::numeric end,
              'carrier', nullif(btrim(coalesce(u ->> 'carrier', '')), ''), 'reference', nullif(btrim(coalesce(u ->> 'reference', '')), ''))))
            from jsonb_array_elements(updates) u);
  eid := 'evt_slink_' || substr(l.token_hash, 1, 24) || '_' || (l.answers + 1);
  ev := jsonb_strip_nulls(jsonb_build_object('id', eid, 'aggregateId', '_inbound:' || l.po_id, 'shipmentId', '_inbound', 'type', 'SUPPLIER_UPDATE',
    'poId', l.po_id, 'updates', clean, 'note', to_jsonb(n), 'via', 'link',
    'occurredAt', t, 'recordedAt', t, 'source', 'link', 'actor', 'supplier:' || left(coalesce(l.view ->> 'supplier', 'supplier'), 60), 'ws', 'live'));
  update public.supplier_links x set answers = x.answers + 1, last_answer_at = now() where x.token_hash = l.token_hash and x.answers = l.answers;
  if not found then raise exception 'Another answer arrived at the same moment. Try again.'; end if;
  insert into public.docs (team_id, collection, id, data, written_by)
  values (l.team_id, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event', ev), public.link_writer(l.team_id, l.created_by))
  on conflict do nothing;
  return 'answered';
end $$;
revoke all on function public.supplier_link_answer(text, jsonb, text) from public;
grant execute on function public.supplier_link_answer(text, jsonb, text) to anon, authenticated;
