-- Running the team in the app (issue #377): an admin invites people, sets roles, removes people and adds client
-- users from the Team panel, instead of the Supabase dashboard and SQL.
--
--   team_invites          an invitation waiting for its person's account: a role for a team member, or one client
--                         for a client user. When the account is made (Supabase Auth's invite, sent by the "team"
--                         Edge Function with the service-role key, which never reaches the page), the trigger
--                         claim_team_invites gives it the membership.
--   team_people(team)     admins only: members and client users with email, role or client and last sign-in, and
--                         the invitations still waiting
--   invite_person         admins only: adds a person who already has an account at once ('added'); otherwise
--                         records the invitation ('invited') for the Edge Function to send
--   set_member_role, remove_person, cancel_invite      admins only
--
-- Every change to memberships, client_members and team_invites is an event in the team's live log, written by the
-- triggers below whoever made it (these functions, the existing admin policies, or the dashboard): TEAM_MEMBER_SET,
-- TEAM_MEMBER_REMOVED, CLIENT_USER_SET, CLIENT_USER_REMOVED, TEAM_INVITED, TEAM_INVITE_CANCELLED (kernel/team.ts).
-- A signed-in person cannot remove or demote the team's last admin, by any path; the service role (dashboard,
-- maintenance) still can.

create table public.team_invites (
  team_id uuid not null references public.teams (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role public.team_role,
  client_id text check (client_id ~ '^[A-Za-z0-9_-]{1,40}$'),
  invited_by uuid references auth.users (id) on delete set null,
  invited_at timestamptz not null default now(),
  primary key (team_id, email),
  check ((role is null) <> (client_id is null))
);
alter table public.team_invites enable row level security;
create policy "admins see invitations" on public.team_invites for select to authenticated using (public.role_in(team_id) = 'admin');
-- no write policies: only the functions below write

-- ---------- the log ----------
-- one event about the team, in the live workspace, as the kernel stores one (events/live_<id>)
create function public.team_event(team uuid, type text, aggregate text, body jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  eid text;
  writer uuid := coalesce(auth.uid(), (select m.user_id from public.memberships m where m.team_id = team order by (m.role = 'admin') desc, m.created_at limit 1));
begin
  -- a team being deleted takes its log with it; a change by the service role to a team with no one left in it
  -- has no one to stand as the writer of the document, and is not logged
  if writer is null or not exists (select 1 from public.teams where id = team) then return; end if;
  eid := 'evt_team_' || md5(team::text || ':' || type || ':' || aggregate || ':' || t::text || ':' || body::text);
  insert into public.docs (team_id, collection, id, data, written_by)
  values (team, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event',
    jsonb_build_object('id', eid, 'aggregateId', '_team:' || aggregate, 'shipmentId', '_team', 'type', type,
      'occurredAt', t, 'recordedAt', t, 'source', 'system', 'actor', coalesce(auth.uid()::text, 'system'), 'ws', 'live') || body),
    writer)
  on conflict do nothing;
end $$;
revoke all on function public.team_event(uuid, text, text, jsonb) from public, anon, authenticated;

create function public.email_of(person uuid) returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = person
$$;
revoke all on function public.email_of(uuid) from public, anon, authenticated;

create function public.memberships_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform public.team_event(old.team_id, 'TEAM_MEMBER_REMOVED', old.user_id::text,
      jsonb_strip_nulls(jsonb_build_object('userId', old.user_id, 'email', public.email_of(old.user_id), 'role', old.role)));
  elsif tg_op = 'INSERT' or new.role is distinct from old.role then
    perform public.team_event(new.team_id, 'TEAM_MEMBER_SET', new.user_id::text,
      jsonb_strip_nulls(jsonb_build_object('userId', new.user_id, 'email', public.email_of(new.user_id), 'role', new.role,
        'previous', case when tg_op = 'UPDATE' then old.role end)));
  end if;
  return null;
end $$;
create trigger memberships_log after insert or update or delete on public.memberships for each row execute function public.memberships_log();

create function public.client_members_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('DELETE', 'UPDATE') and (tg_op = 'DELETE' or new.client_id is distinct from old.client_id) then
    perform public.team_event(old.team_id, 'CLIENT_USER_REMOVED', old.user_id::text,
      jsonb_strip_nulls(jsonb_build_object('userId', old.user_id, 'email', public.email_of(old.user_id), 'clientId', old.client_id)));
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.client_id is distinct from old.client_id) then
    perform public.team_event(new.team_id, 'CLIENT_USER_SET', new.user_id::text,
      jsonb_strip_nulls(jsonb_build_object('userId', new.user_id, 'email', public.email_of(new.user_id), 'clientId', new.client_id)));
  end if;
  return null;
end $$;
create trigger client_members_log after insert or update or delete on public.client_members for each row execute function public.client_members_log();

-- ---------- the last admin stays ----------
create function public.keep_last_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and old.role = 'admin' and (tg_op = 'DELETE' or new.role is distinct from 'admin')
     and exists (select 1 from public.teams where id = old.team_id)
     and not exists (select 1 from public.memberships m where m.team_id = old.team_id and m.role = 'admin' and m.user_id <> old.user_id) then
    raise exception 'A team needs at least one admin. Make someone else an admin first.' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger keep_last_admin before update or delete on public.memberships for each row execute function public.keep_last_admin();

-- ---------- what an admin sees ----------
create function public.team_people(team uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.role_in(team) is distinct from 'admin' then raise exception 'Only an admin of this team can see its people.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'members', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('userId', m.user_id, 'email', lower(u.email), 'name', m.display_name, 'role', m.role,
        'joinedAt', floor(extract(epoch from m.created_at) * 1000), 'lastSignInAt', floor(extract(epoch from u.last_sign_in_at) * 1000))) order by lower(u.email)), '[]'::jsonb)
      from public.memberships m join auth.users u on u.id = m.user_id where m.team_id = team),
    'clientUsers', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('userId', c.user_id, 'email', lower(u.email), 'name', c.display_name, 'clientId', c.client_id,
        'joinedAt', floor(extract(epoch from c.created_at) * 1000), 'lastSignInAt', floor(extract(epoch from u.last_sign_in_at) * 1000))) order by lower(u.email)), '[]'::jsonb)
      from public.client_members c join auth.users u on u.id = c.user_id where c.team_id = team),
    'invites', (select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('email', i.email, 'role', i.role, 'clientId', i.client_id,
        'invitedAt', floor(extract(epoch from i.invited_at) * 1000))) order by i.invited_at desc), '[]'::jsonb)
      from public.team_invites i where i.team_id = team));
end $$;
revoke all on function public.team_people(uuid) from public, anon;
grant execute on function public.team_people(uuid) to authenticated;

-- ---------- invite ----------
create function public.invite_person(team uuid, email text, role text default null, client text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  e text := lower(btrim(coalesce(email, '')));
  person uuid;
begin
  if public.role_in(team) is distinct from 'admin' then raise exception 'Only an admin of this team can invite people.' using errcode = '42501'; end if;
  if length(e) > 254 or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address.'; end if;
  if (role is null) = (client is null) then raise exception 'Choose a role for a team member, or the client for a client user.'; end if;
  if role is not null and role not in ('viewer', 'contributor', 'admin') then raise exception 'Choose viewer, contributor or admin.'; end if;
  if client is not null and client !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'Choose the client.'; end if;
  select u.id into person from auth.users u where lower(u.email) = e limit 1;
  if person is not null then
    if exists (select 1 from public.memberships m where m.team_id = team and m.user_id = person) then raise exception 'That person is already a member of this team.'; end if;
    if exists (select 1 from public.client_members c where c.team_id = team and c.user_id = person) then raise exception 'That person is already a client user of this team.'; end if;
    if role is not null then insert into public.memberships (team_id, user_id, role) values (team, person, role::public.team_role);
    else insert into public.client_members (team_id, user_id, client_id) values (team, person, client); end if;
    delete from public.team_invites i where i.team_id = team and i.email = e;
    return 'added';
  end if;
  insert into public.team_invites (team_id, email, role, client_id, invited_by)
  values (team, e, role::public.team_role, client, auth.uid())
  on conflict on constraint team_invites_pkey do update set role = excluded.role, client_id = excluded.client_id, invited_by = excluded.invited_by, invited_at = now();
  perform public.team_event(team, 'TEAM_INVITED', e, jsonb_strip_nulls(jsonb_build_object('email', e, 'role', role, 'clientId', client)));
  return 'invited';
end $$;
revoke all on function public.invite_person(uuid, text, text, text) from public, anon;
grant execute on function public.invite_person(uuid, text, text, text) to authenticated;

create function public.cancel_invite(team uuid, email text) returns void
language plpgsql security definer set search_path = '' as $$
declare e text := lower(btrim(coalesce(email, '')));
begin
  if public.role_in(team) is distinct from 'admin' then raise exception 'Only an admin of this team can cancel an invitation.' using errcode = '42501'; end if;
  delete from public.team_invites i where i.team_id = team and i.email = e;
  if found then perform public.team_event(team, 'TEAM_INVITE_CANCELLED', e, jsonb_build_object('email', e)); end if;
end $$;
revoke all on function public.cancel_invite(uuid, text) from public, anon;
grant execute on function public.cancel_invite(uuid, text) to authenticated;

-- an account made for an invited email joins the teams that invited it
create function public.claim_team_invites() returns trigger
language plpgsql security definer set search_path = '' as $$
declare i record;
begin
  begin
    for i in select * from public.team_invites where email = lower(new.email) loop
      if i.role is not null then
        insert into public.memberships (team_id, user_id, role) values (i.team_id, new.id, i.role) on conflict do nothing;
      else
        insert into public.client_members (team_id, user_id, client_id) values (i.team_id, new.id, i.client_id) on conflict do nothing;
      end if;
      delete from public.team_invites where team_id = i.team_id and email = i.email;
    end loop;
  exception when others then
    -- an account is never refused because of an invitation; the admin sees it still waiting
    raise warning 'team invitation not claimed for %: %', new.id, sqlerrm;
  end;
  return null;
end $$;
create trigger claim_team_invites after insert on auth.users for each row execute function public.claim_team_invites();

-- ---------- roles and removal ----------
create function public.set_member_role(team uuid, member uuid, role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.role_in(team) is distinct from 'admin' then raise exception 'Only an admin of this team can change roles.' using errcode = '42501'; end if;
  if role is null or role not in ('viewer', 'contributor', 'admin') then raise exception 'Choose viewer, contributor or admin.'; end if;
  perform 1 from public.memberships m where m.team_id = team for update; -- one change to a team's admins at a time
  update public.memberships m set role = set_member_role.role::public.team_role where m.team_id = team and m.user_id = member;
  if not found then raise exception 'That person is not a member of this team.'; end if;
end $$;
revoke all on function public.set_member_role(uuid, uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;

create function public.remove_person(team uuid, person uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare n integer := 0;
begin
  if public.role_in(team) is distinct from 'admin' then raise exception 'Only an admin of this team can remove people.' using errcode = '42501'; end if;
  perform 1 from public.memberships m where m.team_id = team for update;
  delete from public.memberships m where m.team_id = team and m.user_id = person;
  if found then n := 1; end if;
  delete from public.client_members c where c.team_id = team and c.user_id = person;
  if found then n := n + 1; end if;
  if n = 0 then raise exception 'That person is not on this team.'; end if;
end $$;
revoke all on function public.remove_person(uuid, uuid) from public, anon;
grant execute on function public.remove_person(uuid, uuid) to authenticated;
