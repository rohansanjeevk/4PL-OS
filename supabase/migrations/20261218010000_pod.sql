-- Proof of delivery from the driver's phone (issue #135). A contributor or admin makes a link for one leg of
-- one live shipment; the driver opens it on a phone (pod.html, no install), and the "pod" Edge Function checks
-- it and records what the driver sends. Only the SHA-256 of the link's token is stored: the token travels in
-- the link alone, after the #, so it reaches no server log.
--
--   pod_links  one link: team, shipment, leg, who made it, when it expires, and the one capture it recorded
--   bucket pod private: photos and signatures under <team_id>/<shipment>/<leg>/, written only through
--              upload URLs the function signs for a valid, unused link (never overwriting); members can read them

create table public.pod_links (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  team_id uuid not null references public.teams (id) on delete cascade,
  shipment_id text not null,
  leg_seq integer not null check (leg_seq > 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  capture_id text check (capture_id ~ '^[A-Za-z0-9-]{8,64}$'),
  used_at timestamptz
);
create index pod_links_shipment on public.pod_links (team_id, shipment_id);

alter table public.pod_links enable row level security;
create policy "members see their team's delivery links" on public.pod_links for select to authenticated
  using (public.role_in(team_id) is not null);
-- no insert, update or delete policies: links are made by create_pod_link and used by the function

-- A link for a live shipment's leg; returns the token once. Live shipments are the ones with a client copy
-- (shipment_clients, #106), so practice shipments get none.
create function public.create_pod_link(team uuid, shipment text, leg integer, hours integer default 72) returns text
language plpgsql security definer set search_path = '' as $$
declare token text;
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can make delivery links.'; end if;
  if not exists (select 1 from public.shipment_clients s where s.team_id = team and s.shipment_id = shipment) then
    raise exception 'No live shipment % in this team.', shipment;
  end if;
  if hours is null or hours < 1 or hours > 168 then raise exception 'A delivery link lasts between 1 hour and 7 days.'; end if;
  token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.pod_links (token_hash, team_id, shipment_id, leg_seq, created_by, expires_at)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), team, shipment, leg, auth.uid(), now() + make_interval(hours => hours));
  return token;
end $$;
revoke all on function public.create_pod_link(uuid, text, integer, integer) from public, anon;
grant execute on function public.create_pod_link(uuid, text, integer, integer) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pod', 'pod', false, 5242880, array['image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy "members read their team's delivery photos" on storage.objects for select to authenticated
  using (bucket_id = 'pod' and exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.team_id::text = (storage.foldername(name))[1]));
