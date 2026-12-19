-- Webhooks to clients' own systems (issue #383): milestones, arrival changes, exceptions and proof of delivery,
-- pushed to a URL the client gives, signed with a secret shown once.
--
--   webhooks            one per client endpoint (admins manage; at most 5 per client); paused after repeated failures
--   webhook_secrets     the signing secret: no policy at all, so only the service role (the worker) reads it
--   webhook_deliveries  what is to be sent, one row per webhook and event (a stable id, so nothing goes twice)
--   webhook_attempts    every attempt: when, the HTTP status or error, how long; admins read it
--   webhook_state       per webhook: the last arrival time sent for each shipment and the exceptions sent as open,
--                       so an unchanged estimate or a still-open exception is not sent again
--
-- What is sent is built from the client-safe copy (`client_events`, …_client_portal.sql) and nothing else: the trigger
-- below queues steps and proof-of-delivery uploads as they enter the copy; the worker (server/hooks) queues arrival
-- changes and exceptions from the same shipments, as facts only (kind, shipment, time; no internal title or notes).
-- Live workspace only: the copy holds live events only.
--
-- Rule 4 (a person approves anything that contacts a client): registering a webhook is that approval. An admin adds
-- the client's own URL at the client's request and picks what it receives; nothing is sent to a URL nobody added, and
-- delay notices in words still go through a person (CLIENT_NOTICE_APPROVED).

create table public.webhooks (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  client_id text not null check (length(client_id) between 1 and 60),
  url text not null,
  kinds text[] not null check (cardinality(kinds) between 1 and 4 and kinds <@ array['milestone', 'eta', 'exception', 'pod']),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  failures integer not null default 0, -- attempts failed in a row
  paused_at timestamptz,
  paused_reason text
);
create index webhooks_team on public.webhooks (team_id, client_id);

create table public.webhook_secrets (
  webhook_id uuid primary key references public.webhooks (id) on delete cascade,
  secret text not null
);

create table public.webhook_deliveries (
  id text primary key,
  webhook_id uuid not null references public.webhooks (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  kind text not null check (kind in ('milestone', 'eta', 'exception', 'pod')),
  payload jsonb not null,
  created_at timestamptz not null default now(),
  status text not null default 'waiting' check (status in ('waiting', 'sent', 'failed')),
  attempts integer not null default 0,
  next_at timestamptz not null default now(),
  sent_at timestamptz,
  last_code integer,
  last_error text
);
create index webhook_deliveries_due on public.webhook_deliveries (status, next_at) where status = 'waiting';
create index webhook_deliveries_hook on public.webhook_deliveries (webhook_id, created_at desc);

create table public.webhook_attempts (
  id bigint generated always as identity primary key,
  delivery_id text not null references public.webhook_deliveries (id) on delete cascade,
  webhook_id uuid not null references public.webhooks (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  at timestamptz not null default now(),
  code integer,
  error text,
  ms integer
);
create index webhook_attempts_hook on public.webhook_attempts (webhook_id, at desc);

create table public.webhook_state (
  webhook_id uuid not null references public.webhooks (id) on delete cascade,
  key text not null, -- 'eta:<shipment>' or 'exc:<exception id>'
  value bigint not null,
  primary key (webhook_id, key)
);

alter table public.webhooks enable row level security;
alter table public.webhook_secrets enable row level security;
alter table public.webhook_deliveries enable row level security;
alter table public.webhook_attempts enable row level security;
alter table public.webhook_state enable row level security;
create policy "admins see webhooks" on public.webhooks for select to authenticated using (public.role_in(team_id) = 'admin');
create policy "admins see webhook deliveries" on public.webhook_deliveries for select to authenticated using (public.role_in(team_id) = 'admin');
create policy "admins see webhook attempts" on public.webhook_attempts for select to authenticated using (public.role_in(team_id) = 'admin');
-- webhook_secrets and webhook_state: no policy; writes go through the functions below and the worker

-- an address the worker may call: https, a host name (no address literal, no local or internal name), port 443
create function public.valid_webhook_url(url text) returns boolean
language sql immutable set search_path = '' as $$
  select url ~ '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:443)?(/[A-Za-z0-9/?&=%._~:@+!$,;*()-]*)?$'
    and length(url) <= 500
    and substring(url from '^https://([^/:]+)') !~ '(^|\.)(localhost|local|internal|localdomain|home|lan|corp|supabase\.co|supabase\.in)$'
    and substring(url from '^https://([^/:]+)') !~ '^[0-9.]+$'
$$;

-- ---------- admins manage ----------
create function public.create_webhook(team uuid, client text, url text, kinds text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  w uuid;
  s text := 'whsec_' || translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  u text := btrim(coalesce(url, ''));
begin
  if public.role_in(team) is distinct from 'admin' then raise exception 'Only admins can add webhooks.' using errcode = '42501'; end if;
  if client is null or length(client) not between 1 and 60 then raise exception 'Choose a client.'; end if;
  if not public.valid_webhook_url(u) then raise exception 'Enter an https address on the client''s own server, such as https://erp.example.com/hooks/4pl.'; end if;
  if kinds is null or cardinality(kinds) = 0 or not (kinds <@ array['milestone', 'eta', 'exception', 'pod']) then raise exception 'Choose what the webhook receives.'; end if;
  if (select count(*) from public.webhooks x where x.team_id = team and x.client_id = client) >= 5 then raise exception 'This client has 5 webhooks already.'; end if;
  insert into public.webhooks (team_id, client_id, url, kinds, created_by)
  values (team, client, u, (select array_agg(distinct k order by k) from unnest(kinds) k), auth.uid()) returning id into w;
  insert into public.webhook_secrets (webhook_id, secret) values (w, s);
  return jsonb_build_object('id', w, 'secret', s);
end $$;
revoke all on function public.create_webhook(uuid, text, text, text[]) from public, anon;
grant execute on function public.create_webhook(uuid, text, text, text[]) to authenticated;

-- change what it receives, or start it again after a pause (resume clears the failures in a row)
create function public.update_webhook(hook uuid, kinds text[] default null, resume boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare w public.webhooks;
begin
  select * into w from public.webhooks x where x.id = hook;
  if w.id is null or public.role_in(w.team_id) is distinct from 'admin' then raise exception 'There is no such webhook.' using errcode = '42501'; end if;
  if kinds is not null and (cardinality(kinds) = 0 or not (kinds <@ array['milestone', 'eta', 'exception', 'pod'])) then raise exception 'Choose what the webhook receives.'; end if;
  update public.webhooks x set
    kinds = coalesce((select array_agg(distinct k order by k) from unnest(update_webhook.kinds) k), x.kinds),
    paused_at = case when resume then null else x.paused_at end,
    paused_reason = case when resume then null else x.paused_reason end,
    failures = case when resume then 0 else x.failures end
  where x.id = hook;
  -- what failed while it was paused is tried again
  if resume then
    update public.webhook_deliveries d set status = 'waiting', next_at = now(), attempts = 0 where d.webhook_id = hook and d.status = 'failed' and d.created_at > now() - interval '7 days';
  end if;
end $$;
revoke all on function public.update_webhook(uuid, text[], boolean) from public, anon;
grant execute on function public.update_webhook(uuid, text[], boolean) to authenticated;

create function public.delete_webhook(hook uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare w public.webhooks;
begin
  select * into w from public.webhooks x where x.id = hook;
  if w.id is null or public.role_in(w.team_id) is distinct from 'admin' then raise exception 'There is no such webhook.' using errcode = '42501'; end if;
  delete from public.webhooks x where x.id = hook;
end $$;
revoke all on function public.delete_webhook(uuid) from public, anon;
grant execute on function public.delete_webhook(uuid) to authenticated;

-- ---------- steps and proof of delivery, queued as they enter the client-safe copy ----------
-- the shipment part of every payload: its id, reference and the client's own references
create function public.webhook_shipment(team uuid, client text, shipment text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object('id', shipment, 'ref', c.data #>> '{plan,ref}', 'refs', c.data #> '{plan,refs}'))
  from (select null) z
  left join public.client_events c on c.team_id = team and c.client_id = client and c.shipment_id = shipment and c.type = 'SHIPMENT_CREATED'
  limit 1
$$;
revoke all on function public.webhook_shipment(uuid, text, text) from public, anon, authenticated;

create function public.queue_webhooks() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  k text := case
    when new.type = 'MILESTONE' and new.data ->> 'classifier' = 'ACT' then 'milestone'
    when new.type = 'POD_UPLOADED' then 'pod'
  end;
begin
  if k is null then return null; end if;
  -- the client copy comes first: a failure here is reported, never allowed to stop the copy
  begin
    insert into public.webhook_deliveries (id, webhook_id, team_id, kind, payload)
    select 'whd_' || md5(w.id::text || ':' || new.id), w.id, w.team_id, k,
      jsonb_build_object('id', 'whd_' || md5(w.id::text || ':' || new.id), 'type', k, 'at', new.recorded_at,
        'shipment', public.webhook_shipment(new.team_id, new.client_id, new.shipment_id),
        'event', case k
          when 'milestone' then jsonb_strip_nulls(jsonb_build_object('code', new.data -> 'code', 'legSeq', new.data -> 'legSeq', 'at', new.data -> 'at', 'locationId', new.data -> 'locationId', 'pod', new.data -> 'pod'))
          else jsonb_build_object('legSeq', new.data -> 'legSeq') end)
    from public.webhooks w
    where w.team_id = new.team_id and w.client_id = new.client_id and w.paused_at is null and k = any (w.kinds)
    on conflict (id) do nothing;
  exception when others then
    raise warning 'webhook queue skipped for %/%: %', new.team_id, new.id, sqlerrm;
  end;
  return null;
end $$;
create trigger client_events_webhooks after insert on public.client_events for each row execute function public.queue_webhooks();

-- the worker's run log counts what it sent
alter table public.worker_runs add column webhook_sent integer, add column webhook_failed integer;
