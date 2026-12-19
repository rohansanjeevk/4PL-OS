-- Tighter database access rules. The page already refuses these writes; the database now refuses them too, so the
-- rules hold for any client of the API, not only the app:
--
--   1. Admin-only event types (src/kernel/roles.ts ADMIN_ONLY, kept here in `admin_event_types`) are stored only
--      when an admin writes them, and an event may not name another person as its author.
--   2. A new team can be started only by someone who is already an admin of a team, or whom the owner has allowed
--      (`team_founders`, service role only). Client portal users never.
--   3. The event history is append-only for everyone but admins: only an admin compacts, only an admin writes archive
--      documents, and an event document is removed only when every event in it is in its shipment's archive.
--   4. Files in the EDI bucket are limited to 5 MB.
--
-- When a type is added to ADMIN_ONLY in roles.ts, add it here with a new migration; tests/logic/adminrulestest.ts
-- fails until the two lists agree.

-- ---------- 1. admin-only events and authors ----------
create table public.admin_event_types (type text primary key);
alter table public.admin_event_types enable row level security;
create policy "anyone signed in reads the admin-only event types" on public.admin_event_types for select to authenticated using (true);
insert into public.admin_event_types (type) values
  ('SLA_SET'),
  ('LATENESS_SET'),
  ('CLIENT_RATE_SET'),
  ('GST_SETTINGS_SET'),
  ('ACCT_SETTINGS_SET'),
  ('CLIENT_INVOICE_DECIDED'),
  ('CLIENT_CREDIT_DECIDED'),
  ('CLIENT_TARGET_SET'),
  ('EMISSIONS_TARGET_SET'),
  ('ELECTRIC_PLAN_SET'),
  ('RETURN_DECIDED'),
  ('RETURN_RATE_SET'),
  ('RATECARD_PUBLISHED'),
  ('FX_RATE_SET'),
  ('DIESEL_PRICE_SET'),
  ('MARKET_SETTINGS_SET'),
  ('SHOULD_COST_SET'),
  ('TOLLS_SET'),
  ('REF_CLIENT_SET'),
  ('REF_LOCATION_SET'),
  ('REF_PARTY_SET'),
  ('REF_LANE_SET'),
  ('INVOICE_APPROVED'),
  ('DISPUTE_SETTLED'),
  ('CLAIM_SETTLED'),
  ('RFQ_COUNTER_LIMITS_SET'),
  ('RFQ_AWARDED'),
  ('COMPLIANCE_CLEARED'),
  ('CLIENT_CONTRACT_SET'),
  ('SHARED_LOAD_RULE_SET'),
  ('CARRIER_BLOCK_LIFTED'),
  ('LABOUR_RATES_SET'),
  ('AUTONOMY_BARS_SET'),
  ('OPS_LIMITS_SET'),
  ('MEASURE_TARGET_SET'),
  ('MEASURE_TARGET_REMOVED'),
  ('PAYRUN_DECIDED'),
  ('PAY_TERMS_SET'),
  ('CARRIER_TAX_SET'),
  ('TDS_RATES_SET'),
  ('TEAM_DETAILS_SET'),
  ('ALLOCATION_SET'),
  ('ALLOCATION_REMOVED'),
  ('RFQ_CANCELLED'),
  ('MODULE_PROMOTED'),
  ('LEARNED_ETA_ADOPTED'),
  ('STRATEGY_ADOPTED'),
  ('STOCK_PLAN_SET'),
  ('PRODUCT_CATEGORY_SET'),
  ('TEAM_MEMBER_SET'),
  ('TEAM_MEMBER_REMOVED'),
  ('CLIENT_USER_SET'),
  ('CLIENT_USER_REMOVED'),
  ('TEAM_INVITED'),
  ('TEAM_INVITE_CANCELLED'),
  ('WEBHOOK_PAUSED');

-- whether this person may store this document: every event in an event document passes, other collections pass
create function public.events_allowed(team uuid, collection text, data jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select collection <> 'events' or not exists (
    select 1 from public.doc_events(data) e
    where (
        -- an admin-only type (a client's own sensor limits too) from someone who is not an admin
        (e ->> 'type' in (select a.type from public.admin_event_types a)
          or (e ->> 'type' = 'SENSOR_LIMITS_SET' and e ->> 'scope' = 'client'))
        and public.role_in(team) is distinct from 'admin'
      )
      -- a person named as author must be the one writing; labels such as 'system' or 'sensor:…' name no person
      or (e ->> 'actor' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and e ->> 'actor' is distinct from auth.uid()::text)
  )
$$;

drop policy "contributors write" on public.docs;
create policy "contributors write" on public.docs for insert to authenticated
  with check (
    public.can_write(team_id) and written_by = auth.uid()
    and (collection <> 'archive' or public.role_in(team_id) = 'admin')
    and public.events_allowed(team_id, collection, data)
  );

-- ---------- 3. event history: append-only but for admins, and compaction keeps every event ----------
drop policy "contributors update all but events" on public.docs;
create policy "contributors update all but events and archives" on public.docs for update to authenticated
  using (public.can_write(team_id) and collection not in ('events', 'archive'))
  with check (public.can_write(team_id) and collection not in ('events', 'archive') and written_by = auth.uid());
create policy "admins update archives" on public.docs for update to authenticated
  using (public.role_in(team_id) = 'admin' and collection = 'archive')
  with check (public.role_in(team_id) = 'admin' and collection = 'archive' and written_by = auth.uid());

-- an event document may go only when each of its events, by id and workspace, is in its shipment's archive document
create or replace function public.all_archived(team uuid, data jsonb) returns boolean
language sql stable security definer set search_path = '' as $$
  select cardinality(public.doc_shipments(data)) > 0 and not exists (
    select 1 from public.doc_events(data) e
    where not exists (
      select 1 from public.docs a, jsonb_array_elements(case when jsonb_typeof(a.data -> 'events') = 'array' then a.data -> 'events' else '[]'::jsonb end) x
      where a.team_id = team and a.collection = 'archive' and a.id = e ->> 'shipmentId'
        and x ->> 'id' = e ->> 'id' and coalesce(x ->> 'ws', '') = coalesce(e ->> 'ws', '')
    )
  )
$$;

drop policy "compaction deletes archived events" on public.docs;
create policy "admins compact archived events" on public.docs for delete to authenticated
  using (public.role_in(team_id) = 'admin' and collection = 'events' and public.all_archived(team_id, data));

-- ---------- 2. who may start a team ----------
create table public.team_founders (user_id uuid primary key references auth.users (id) on delete cascade);
alter table public.team_founders enable row level security;
-- no policy: the owner adds people with the SQL editor or the service role

create or replace function public.create_team(team_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if exists (select 1 from public.client_members c where c.user_id = auth.uid())
     or not (exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.role = 'admin')
             or exists (select 1 from public.team_founders f where f.user_id = auth.uid())) then
    raise exception 'Only an admin of a team can start a new team.' using errcode = '42501';
  end if;
  insert into public.teams (name) values (team_name) returning id into t;
  insert into public.memberships (team_id, user_id, role) values (t, auth.uid(), 'admin');
  return t;
end $$;

-- ---------- 4. EDI files ----------
update storage.buckets set file_size_limit = 5242880 where id = 'edi';
