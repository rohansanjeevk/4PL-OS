-- Pickup photos through the driver link (issue #827, #187 part 2b). A driver link is now for one stage of a leg:
-- the pickup (the leg's first milestone) or the delivery (its last), as before. The photo and signature go into the
-- same private "pod" bucket under the team's folder, with the stage in the file name, so the storage policy needs no
-- change. Existing links are delivery links.

alter table public.pod_links add column stage text not null default 'delivery' check (stage in ('pickup', 'delivery'));

-- A new parameter would make a second function beside the old one and keep the old grant: drop it and make it again.
drop function public.create_pod_link(uuid, text, integer, integer);

create function public.create_pod_link(team uuid, shipment text, leg integer, hours integer default 72, stage text default 'delivery') returns text
language plpgsql security definer set search_path = '' as $$
declare token text;
begin
  if not public.can_write(team) then raise exception 'Only contributors and admins can make driver links.'; end if;
  if create_pod_link.stage is null or create_pod_link.stage not in ('pickup', 'delivery') then
    raise exception 'A driver link is for the pickup or the delivery.';
  end if;
  if not exists (select 1 from public.shipment_clients s where s.team_id = team and s.shipment_id = shipment) then
    raise exception 'No live shipment % in this team.', shipment;
  end if;
  if hours is null or hours < 1 or hours > 168 then raise exception 'A driver link lasts between 1 hour and 7 days.'; end if;
  token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
  insert into public.pod_links (token_hash, team_id, shipment_id, leg_seq, created_by, expires_at, stage)
  values (encode(extensions.digest(token, 'sha256'), 'hex'), team, shipment, leg, auth.uid(), now() + make_interval(hours => hours), create_pod_link.stage);
  return token;
end $$;
revoke all on function public.create_pod_link(uuid, text, integer, integer, text) from public, anon;
grant execute on function public.create_pod_link(uuid, text, integer, integer, text) to authenticated;
