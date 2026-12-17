-- Feed keys for a scheduled refresh of the analytics feed (issue #173, follow-up to #37).
--
-- The feed reads with the caller's sign-in, and a sign-in token lasts an hour, so Power BI's scheduled refresh
-- fails after the first one. A feed key is a long-lived secret an admin makes for one team, with a scope:
--
--   team        the team's tables without money (what a viewer gets)
--   team_money  the team's tables with money (what an admin gets)
--   client      one client's feed, from the client-safe copy of the log (what that client's portal user gets)
--
-- A team key of either kind reads the team's raw documents through feed_key_docs, as a viewer can under
-- row-level security, costs in the events included: the feed function leaves money out of a `team` feed, but
-- the key itself is not stopped from reading it. So a team key is for someone who could be a viewer; anyone
-- outside the team gets a client key, which reads only the allowlisted client-safe copy.
--
-- Only the key's SHA-256 is stored; the key itself is returned once, by create_feed_key. A key has an expiry,
-- records when it was last used, and can be revoked. The feed function holds no key of its own beyond the
-- public one: it reads through feed_key_check, feed_key_docs and feed_key_client_events, which check the key
-- each time and hand back only what its scope allows. The service-role key stays out of the function.

create table public.feed_keys (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  scope text not null check (scope in ('team', 'team_money', 'client')),
  client_id text check (client_id ~ '^[A-Za-z0-9_.-]{1,60}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  check ((scope = 'client') = (client_id is not null))
);
create index feed_keys_team on public.feed_keys (team_id);

alter table public.feed_keys enable row level security;
-- no policies: admins list keys through feed_keys_list, which never returns the hash

-- the live key a presented secret names, or nothing
create function public.feed_key_row(key text) returns public.feed_keys
language sql stable security definer set search_path = '' as $$
  select k.* from public.feed_keys k
  where key ~ '^fk_[A-Za-z0-9_-]{43}$'
    and k.key_hash = encode(extensions.digest(key, 'sha256'), 'hex')
    and k.revoked_at is null and k.expires_at > now()
$$;
revoke all on function public.feed_key_row(text) from public, anon, authenticated;

-- Make a key; admins only (or the SQL editor). Returns the key once: it is not stored and cannot be shown again.
create function public.create_feed_key(team uuid, name text, scope text, client text default null, days integer default 365)
returns text
language plpgsql security definer set search_path = '' as $$
declare key text;
begin
  if not (public.role_in(team) = 'admin' or session_user = 'postgres') then
    raise exception 'Only admins can make feed keys.';
  end if;
  if scope not in ('team', 'team_money', 'client') then raise exception 'A feed key''s scope is team, team_money or client.'; end if;
  if (scope = 'client') <> (client is not null) then raise exception 'A client key names one client; a team key names none.'; end if;
  if days is null or days < 1 or days > 730 then raise exception 'A feed key lasts between 1 day and 2 years.'; end if;
  key := 'fk_' || rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  insert into public.feed_keys (team_id, name, key_hash, scope, client_id, created_by, expires_at)
  values (team, name, encode(extensions.digest(key, 'sha256'), 'hex'), scope, client, auth.uid(), now() + make_interval(days => days));
  return key;
end $$;
revoke all on function public.create_feed_key(uuid, text, text, text, integer) from public, anon;
grant execute on function public.create_feed_key(uuid, text, text, text, integer) to authenticated;

-- A team's keys for the admin screen: never the key or its hash.
create function public.feed_keys_list(team uuid)
returns table (id uuid, name text, scope text, client_id text, created_by uuid, created_at timestamptz,
               expires_at timestamptz, last_used_at timestamptz, revoked_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.role_in(team) = 'admin' or session_user = 'postgres') then
    raise exception 'Only admins can see feed keys.';
  end if;
  return query select k.id, k.name, k.scope, k.client_id, k.created_by, k.created_at, k.expires_at, k.last_used_at, k.revoked_at
    from public.feed_keys k where k.team_id = team order by k.created_at desc;
end $$;
revoke all on function public.feed_keys_list(uuid) from public, anon;
grant execute on function public.feed_keys_list(uuid) to authenticated;

-- Revoke a key at once; admins of its team only. Revoking twice is harmless.
create function public.revoke_feed_key(key_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  select k.team_id into t from public.feed_keys k where k.id = key_id;
  if t is null or not (public.role_in(t) = 'admin' or session_user = 'postgres') then
    raise exception 'No such feed key, or you are not an admin of its team.';
  end if;
  update public.feed_keys k set revoked_at = now() where k.id = key_id and k.revoked_at is null;
end $$;
revoke all on function public.revoke_feed_key(uuid) from public, anon;
grant execute on function public.revoke_feed_key(uuid) to authenticated;

-- ---------- what the feed function calls, with the public key and the feed key ----------

-- The key's team and scope, or no row when the key is unknown, revoked or expired. Records the use.
create function public.feed_key_check(key text) returns table (team_id uuid, scope text, client_id text)
language plpgsql volatile security definer set search_path = '' as $$
declare k public.feed_keys;
begin
  k := public.feed_key_row(key);
  if k.id is null then return; end if;
  update public.feed_keys f set last_used_at = now()
    where f.id = k.id and (f.last_used_at is null or f.last_used_at < now() - interval '1 minute');
  return query select k.team_id, k.scope, k.client_id;
end $$;

-- One page of a team's event or archive documents, for a team key only.
create function public.feed_key_docs(key text, collection text, page_from integer, page_size integer)
returns table (id text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare k public.feed_keys;
begin
  k := public.feed_key_row(key);
  if k.id is null then raise exception 'feed key not valid' using errcode = '28000'; end if;
  if k.scope not in ('team', 'team_money') then raise exception 'a client key reads only its client feed' using errcode = '42501'; end if;
  if collection not in ('events', 'archive') then raise exception 'events or archive'; end if;
  return query select d.id, d.data from public.docs d
    where d.team_id = k.team_id and d.collection = feed_key_docs.collection
    order by d.id offset greatest(page_from, 0) limit least(greatest(page_size, 1), 1000);
end $$;

-- One page of a client's client-safe events. A client key reads only its own client; a team key any client.
create function public.feed_key_client_events(key text, client text, page_from integer, page_size integer)
returns table (data jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare k public.feed_keys;
begin
  k := public.feed_key_row(key);
  if k.id is null then raise exception 'feed key not valid' using errcode = '28000'; end if;
  if k.scope = 'client' and client is distinct from k.client_id then
    raise exception 'a client key reads only its own client' using errcode = '42501';
  end if;
  return query select e.data from public.client_events e
    where e.team_id = k.team_id and e.client_id = client
    order by e.recorded_at, e.id offset greatest(page_from, 0) limit least(greatest(page_size, 1), 1000);
end $$;

revoke all on function public.feed_key_check(text) from public;
revoke all on function public.feed_key_docs(text, text, integer, integer) from public;
revoke all on function public.feed_key_client_events(text, text, integer, integer) from public;
grant execute on function public.feed_key_check(text) to anon, authenticated;
grant execute on function public.feed_key_docs(text, text, integer, integer) to anon, authenticated;
grant execute on function public.feed_key_client_events(text, text, integer, integer) to anon, authenticated;
