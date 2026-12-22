-- Supplier commitment portal (issue #760, a follow-up to supply planning #713). The team's supply plan asks each
-- supplier for a quantity per SKU, site and period; until now the team recorded the replies on the supplier's behalf
-- (SUPPLY_COMMITMENT_SET with via email, phone, meeting or supplier file). Here the supplier records its own replies
-- from a link, the supplier update link pattern of #497 (…_supplier_links.sql): a team member makes a link for one
-- supplier and one planning cycle and sends it themselves; the supplier opens supplier-plan.html, where the token
-- after the # is passed to the functions below, which run for the anon role and check the token's SHA-256.
--
-- Why a link and not a supplier role in memberships: a member of any role reads public.docs, which holds every event
-- of the team, demand by customer and costs included. A link reads nothing but the view stored with it.
--
--   supply_commit_links          one link: the supplier, the cycle and grain, what the supplier is shown, when it
--                                closes, whether it was revoked, and how often it was answered
--   create_supply_commit_link    contributors and admins: for a supplier with a live supply source (SUPPLY_SOURCE_SET)
--                                for every SKU and site asked. The asks come from the plan on the page; the stored view
--                                keeps named fields only (SKU, site, period, units asked), so it holds no customer,
--                                no demand, no cost and no margin. Returns the token once; a new link for the same
--                                supplier, cycle and grain revokes the old one
--   revoke_supply_commit_link    contributors and admins: the supplier's link for that cycle stops working at once
--   supply_commit_link_view      the supplier's view, while open; an expired or revoked link shows nothing
--   supply_commit_link_answer    up to 50 answers per link before it closes: writes SUPPLY_COMMITMENT_SET (via
--                                'portal', actor 'supplier:<name>') for asks in the view only, for this supplier only,
--                                each checked as kernel/supplyplan.ts commitmentErrors checks it

create table public.supply_commit_links (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  team_id uuid not null references public.teams (id) on delete cascade,
  supplier text not null check (length(supplier) between 1 and 120 and supplier = btrim(supplier) and position('|' in supplier) = 0),
  cycle text not null check (cycle ~ '^[0-9]{4}-[0-9]{2}$'),
  grain text not null check (grain in ('week', 'month')),
  view jsonb not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  answers integer not null default 0 check (answers between 0 and 50),
  last_answer_at timestamptz
);
create index supply_commit_links_key on public.supply_commit_links (team_id, supplier, cycle, grain);

alter table public.supply_commit_links enable row level security;
create policy "members see their team's supply commitment links" on public.supply_commit_links for select to authenticated
  using (public.role_in(team_id) is not null);
-- no write policies: made by create_supply_commit_link, used by the functions below

-- ---------- make a link ----------
-- asks: [{sku, site, period, asked}], 1 to 300 of them, all for this supplier
create function public.create_supply_commit_link(team uuid, supplier text, cycle text, grain text, asks jsonb, days integer default 14) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s text := btrim(coalesce(supplier, ''));
  token text;
  v jsonb;
  missing text;
  open_days integer := least(greatest(coalesce(days, 14), 1), 60);
  period_re text := case when grain = 'week' then '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' else '^[0-9]{4}-[0-9]{2}$' end;
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can make supplier links.' using errcode = '42501'; end if;
  if length(s) not between 1 and 120 or position('|' in s) > 0 then raise exception 'The supplier is missing.'; end if;
  if cycle is null or cycle !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'The planning cycle is a month, like 2026-12.'; end if;
  if grain is null or grain not in ('week', 'month') then raise exception 'The plan is by week or by month.'; end if;
  if jsonb_typeof(asks) is distinct from 'array' or jsonb_array_length(asks) not between 1 and 300 then raise exception 'Give 1 to 300 asks.'; end if;
  if exists (
    select 1 from jsonb_array_elements(asks) a
    where jsonb_typeof(a) <> 'object'
      or length(btrim(coalesce(a ->> 'sku', ''))) not between 1 and 60 or length(btrim(coalesce(a ->> 'site', ''))) not between 1 and 60
      or coalesce(a ->> 'period', '') !~ period_re
      or not public.num_between(a -> 'asked', 0, 1e9)
  ) then raise exception 'Each ask needs a SKU, a site, a period of the plan and a quantity from 0 to 1,000,000,000.'; end if;
  if (select count(distinct (btrim(a ->> 'sku'), btrim(a ->> 'site'), a ->> 'period')) from jsonb_array_elements(asks) a) <> jsonb_array_length(asks) then
    raise exception 'An ask is given twice.';
  end if;
  -- every SKU and site asked has a live supply source from this supplier, as last recorded (not removed)
  select a.sku || ' at ' || a.site into missing
  from (select distinct btrim(x ->> 'sku') sku, btrim(x ->> 'site') site from jsonb_array_elements(asks) x) a
  where not coalesce((
    select not coalesce((e ->> 'removed')::boolean, false)
    from public.docs d, public.doc_events(d.data) e
    where d.team_id = team and d.collection = 'events' and e ->> 'ws' = 'live' and e ->> 'type' = 'SUPPLY_SOURCE_SET'
      and btrim(e -> 'supplySource' ->> 'sku') = a.sku and btrim(e -> 'supplySource' ->> 'site') = a.site and btrim(e -> 'supplySource' ->> 'supplier') = s
    order by (e ->> 'recordedAt')::numeric desc
    limit 1), false)
  limit 1;
  if missing is not null then raise exception '% has no live supply source for %.', s, missing; end if;
  -- what the supplier sees: named fields only (kernel/supplyplan.ts portalAsks)
  v := jsonb_build_object('supplier', s, 'cycle', cycle, 'grain', grain,
    'asks', (select jsonb_agg(jsonb_build_object('sku', btrim(a ->> 'sku'), 'site', btrim(a ->> 'site'), 'period', a ->> 'period', 'asked', (a ->> 'asked')::numeric)
              order by a ->> 'period', btrim(a ->> 'sku'), btrim(a ->> 'site')) from jsonb_array_elements(asks) a),
    'expiresAt', floor(extract(epoch from now() + make_interval(days => open_days)) * 1000));
  -- one live link per supplier, cycle and grain
  update public.supply_commit_links x set revoked_at = now()
  where x.team_id = team and x.supplier = s and x.cycle = create_supply_commit_link.cycle and x.grain = create_supply_commit_link.grain and x.revoked_at is null;
  token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.supply_commit_links (token_hash, team_id, supplier, cycle, grain, view, created_by, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), team, s, cycle, grain, v, auth.uid(), now() + make_interval(days => open_days));
  return token;
end $$;
revoke all on function public.create_supply_commit_link(uuid, text, text, text, jsonb, integer) from public, anon;
grant execute on function public.create_supply_commit_link(uuid, text, text, text, jsonb, integer) to authenticated;

create function public.revoke_supply_commit_link(team uuid, supplier text, cycle text, grain text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can revoke supplier links.' using errcode = '42501'; end if;
  update public.supply_commit_links x set revoked_at = now()
  where x.team_id = team and x.supplier = btrim(revoke_supply_commit_link.supplier) and x.cycle = revoke_supply_commit_link.cycle
    and x.grain = revoke_supply_commit_link.grain and x.revoked_at is null;
end $$;
revoke all on function public.revoke_supply_commit_link(uuid, text, text, text) from public, anon;
grant execute on function public.revoke_supply_commit_link(uuid, text, text, text) to authenticated;

-- one open link by its token, or an error a supplier can read; an expired or revoked link shows nothing
create function public.supply_commit_link_row(token text) returns public.supply_commit_links
language plpgsql stable security definer set search_path = '' as $$
declare l public.supply_commit_links;
begin
  if token is null or token !~ '^[A-Za-z0-9_-]{40,60}$' then raise exception 'This link is incomplete. Open it again from the message you were sent.'; end if;
  select * into l from public.supply_commit_links x where x.token_hash = encode(extensions.digest(token, 'sha256'), 'hex');
  if l.token_hash is null or l.revoked_at is not null then raise exception 'This link is not valid. Ask the buyer for a new one.'; end if;
  if now() > l.expires_at then raise exception 'This link has closed. Ask the buyer for a new one.'; end if;
  return l;
end $$;
revoke all on function public.supply_commit_link_row(text) from public, anon, authenticated;

-- ---------- what the supplier sees ----------
-- the stored view, and the replies this supplier already gave through the portal for this cycle (its own only)
create function public.supply_commit_link_view(token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare l public.supply_commit_links := public.supply_commit_link_row(token);
begin
  return jsonb_build_object('state', 'open', 'answers', l.answers, 'view', l.view,
    'replies', coalesce((
      select jsonb_agg(r order by r ->> 'period', r ->> 'sku', r ->> 'site') from (
        select distinct on (e ->> 'sku', e ->> 'site', e ->> 'period')
          jsonb_build_object('sku', e ->> 'sku', 'site', e ->> 'site', 'period', e ->> 'period', 'reply', e ->> 'reply', 'qty', e -> 'qty', 'note', e ->> 'note', 'at', e -> 'recordedAt') r
        from public.docs d, public.doc_events(d.data) e
        where d.team_id = l.team_id and d.collection = 'events' and d.id like 'live_evt_scl_%' and e ->> 'type' = 'SUPPLY_COMMITMENT_SET'
          and e ->> 'via' = 'portal' and e ->> 'supplier' = l.supplier and e ->> 'cycle' = l.cycle and e ->> 'grain' = l.grain
        order by e ->> 'sku', e ->> 'site', e ->> 'period', (e ->> 'recordedAt')::numeric desc) q), '[]'::jsonb));
end $$;
revoke all on function public.supply_commit_link_view(text) from public;
grant execute on function public.supply_commit_link_view(text) to anon, authenticated;

-- ---------- the supplier answers ----------
-- replies: [{sku, site, period, reply: 'confirmed' | 'proposed', qty, note (needed for a proposal)}]
create function public.supply_commit_link_answer(token text, replies jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  l public.supply_commit_links := public.supply_commit_link_row(token);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  asks jsonb := case when jsonb_typeof(l.view -> 'asks') = 'array' then l.view -> 'asks' else '[]'::jsonb end;
  stem text;
  evs jsonb;
begin
  if l.answers >= 50 then raise exception 'This link has been answered 50 times. Ask the buyer for a new one.'; end if;
  if jsonb_typeof(replies) is distinct from 'array' or jsonb_array_length(replies) = 0 then raise exception 'Give at least one reply.'; end if;
  if jsonb_array_length(replies) > jsonb_array_length(asks) then raise exception 'There are more replies than asks.'; end if;
  if exists (
    select 1 from jsonb_array_elements(replies) r
    left join lateral (select x from jsonb_array_elements(asks) x where x ->> 'sku' = r ->> 'sku' and x ->> 'site' = r ->> 'site' and x ->> 'period' = r ->> 'period' limit 1) o on true
    where o.x is null
  ) then raise exception 'Each reply must be for a quantity asked on this link.'; end if;
  if exists (
    select 1 from jsonb_array_elements(replies) r
    where coalesce(r ->> 'reply', '') not in ('confirmed', 'proposed')
      or not public.num_between(r -> 'qty', 0, 1e9)
      or length(btrim(coalesce(r ->> 'note', ''))) > 400
      or (r ->> 'reply' = 'proposed' and btrim(coalesce(r ->> 'note', '')) = '')
  ) then raise exception 'Each reply confirms or proposes a quantity from 0 to 1,000,000,000; a proposal says what and why, in at most 400 characters.'; end if;
  if (select count(distinct (r ->> 'sku', r ->> 'site', r ->> 'period')) from jsonb_array_elements(replies) r) <> jsonb_array_length(replies) then raise exception 'An ask has two replies.'; end if;
  stem := 'evt_scl_' || substr(l.token_hash, 1, 24) || '_' || (l.answers + 1);
  -- supplier, cycle, grain and the units asked come from the link, never from the reply
  evs := (select jsonb_agg(jsonb_build_object('id', stem || '_' || o.i, 'aggregateId', '_supply:portal:' || substr(l.token_hash, 1, 24) || ':' || (l.answers + 1) || ':' || o.i, 'shipmentId', '_supply',
              'type', 'SUPPLY_COMMITMENT_SET', 'cycle', l.cycle, 'grain', l.grain, 'sku', o.x ->> 'sku', 'site', o.x ->> 'site', 'supplier', l.supplier,
              'period', o.x ->> 'period', 'asked', o.x -> 'asked', 'reply', r ->> 'reply', 'qty', (r ->> 'qty')::numeric, 'via', 'portal',
              'note', btrim(coalesce(r ->> 'note', '')),
              'occurredAt', t, 'recordedAt', t, 'source', 'link', 'actor', 'supplier:' || l.supplier, 'ws', 'live') order by o.i)
          from jsonb_array_elements(replies) r
          join lateral (select x, ord::integer i from jsonb_array_elements(asks) with ordinality a(x, ord) where x ->> 'sku' = r ->> 'sku' and x ->> 'site' = r ->> 'site' and x ->> 'period' = r ->> 'period' limit 1) o on true);
  update public.supply_commit_links x set answers = x.answers + 1, last_answer_at = now() where x.token_hash = l.token_hash and x.answers = l.answers;
  if not found then raise exception 'Another answer arrived at the same moment. Try again.'; end if;
  insert into public.docs (team_id, collection, id, data, written_by)
  values (l.team_id, 'events', 'live_' || stem, jsonb_build_object('kind', 'batch', 'source', 'link', 'label', 'Supplier commitment replies', 'events', evs), public.link_writer(l.team_id, l.created_by))
  on conflict do nothing;
  return 'answered';
end $$;
revoke all on function public.supply_commit_link_answer(text, jsonb) from public;
grant execute on function public.supply_commit_link_answer(text, jsonb) to anon, authenticated;
