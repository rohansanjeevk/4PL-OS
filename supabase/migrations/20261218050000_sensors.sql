-- Cargo sensors (issue #186): trackers travelling with the goods post their readings to the "sensors" Edge
-- Function, which records them as SENSOR_READINGS events on the shipment the device is linked to.
--
--   sensor_keys     a team's ingest keys, one per tracker platform: only the SHA-256 is stored, the key is
--                   returned once by create_sensor_key; revocable; records when it was last used
--   sensor_devices  which live shipment a device is travelling with now (a contributor links it)
--
-- The function holds the service-role key (as pod and the worker do) and checks the ingest key in code, so its
-- JWT check is off. Readings from a device linked to nothing go to the team's intake queue, not onto a guess.

create table public.sensor_keys (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index sensor_keys_team on public.sensor_keys (team_id);
alter table public.sensor_keys enable row level security;
-- no policies: admins list keys through sensor_keys_list, which never returns the hash; the function reads
-- with the service role

create table public.sensor_devices (
  team_id uuid not null references public.teams (id) on delete cascade,
  device_id text not null check (device_id ~ '^[A-Za-z0-9_.:-]{1,80}$'),
  shipment_id text not null,
  linked_by uuid references auth.users (id) on delete set null,
  linked_at timestamptz not null default now(),
  primary key (team_id, device_id)
);
create index sensor_devices_shipment on public.sensor_devices (team_id, shipment_id);
alter table public.sensor_devices enable row level security;
create policy "members see their team's linked devices" on public.sensor_devices for select to authenticated
  using (public.role_in(team_id) is not null);
-- no write policies: link_sensor and unlink_sensor below

-- Make an ingest key; admins only (or the SQL editor). Returns the key once.
create function public.create_sensor_key(team uuid, name text) returns text
language plpgsql security definer set search_path = '' as $$
declare key text;
begin
  if not (public.role_in(team) = 'admin' or session_user = 'postgres') then
    raise exception 'Only admins can make sensor keys.';
  end if;
  key := 'sk_' || rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  insert into public.sensor_keys (team_id, name, key_hash, created_by)
  values (team, name, encode(extensions.digest(key, 'sha256'), 'hex'), auth.uid());
  return key;
end $$;
revoke all on function public.create_sensor_key(uuid, text) from public, anon;
grant execute on function public.create_sensor_key(uuid, text) to authenticated;

create function public.sensor_keys_list(team uuid)
returns table (id uuid, name text, created_by uuid, created_at timestamptz, last_used_at timestamptz, revoked_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.role_in(team) = 'admin' or session_user = 'postgres') then
    raise exception 'Only admins can see sensor keys.';
  end if;
  return query select k.id, k.name, k.created_by, k.created_at, k.last_used_at, k.revoked_at
    from public.sensor_keys k where k.team_id = team order by k.created_at desc;
end $$;
revoke all on function public.sensor_keys_list(uuid) from public, anon;
grant execute on function public.sensor_keys_list(uuid) to authenticated;

create function public.revoke_sensor_key(key_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  select k.team_id into t from public.sensor_keys k where k.id = key_id;
  if t is null or not (public.role_in(t) = 'admin' or session_user = 'postgres') then
    raise exception 'No such sensor key, or you are not an admin of its team.';
  end if;
  update public.sensor_keys k set revoked_at = now() where k.id = key_id and k.revoked_at is null;
end $$;
revoke all on function public.revoke_sensor_key(uuid) from public, anon;
grant execute on function public.revoke_sensor_key(uuid) to authenticated;

-- Link a device to a live shipment (contributors and admins); linking it again moves it.
create function public.link_sensor(team uuid, device text, shipment text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.can_write(team) or session_user = 'postgres') then
    raise exception 'Only contributors and admins can link a sensor.';
  end if;
  if not exists (select 1 from public.shipment_clients s where s.team_id = team and s.shipment_id = shipment) then
    raise exception 'No live shipment % in this team.', shipment;
  end if;
  insert into public.sensor_devices (team_id, device_id, shipment_id, linked_by) values (team, device, shipment, auth.uid())
  on conflict (team_id, device_id) do update set shipment_id = excluded.shipment_id, linked_by = excluded.linked_by, linked_at = now();
end $$;
revoke all on function public.link_sensor(uuid, text, text) from public, anon;
grant execute on function public.link_sensor(uuid, text, text) to authenticated;

create function public.unlink_sensor(team uuid, device text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (public.can_write(team) or session_user = 'postgres') then
    raise exception 'Only contributors and admins can unlink a sensor.';
  end if;
  delete from public.sensor_devices d where d.team_id = team and d.device_id = device;
end $$;
revoke all on function public.unlink_sensor(uuid, text) from public, anon;
grant execute on function public.unlink_sensor(uuid, text) to authenticated;
