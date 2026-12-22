-- The kind of team (issue #494): a 4PL that runs freight for clients (the default), or a shipper that buys freight
-- for itself. The page reads it on its own (`teamKind` in kernel/providers/supabase.ts) and treats any error as a
-- 4PL team, so sign-in keeps working before this is applied. In a shipper team the 4PL-only screens are hidden
-- (kernel/teamkind.ts); no row-level rule changes, since a team only ever sees its own data.
--
-- The kind is set when the team is made. There is no update policy on teams: changing it later is the owner's call,
-- with the SQL editor.

alter table public.teams add column kind text not null default '4pl' check (kind in ('4pl', 'shipper'));

-- create_team gains the kind. Dropped and made again rather than overloaded, so a call with the name alone is never
-- ambiguous; the guard is the one from 20261219050000_access_rules.sql.
drop function public.create_team(text);
create function public.create_team(team_name text, team_kind text default '4pl') returns uuid
language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if exists (select 1 from public.client_members c where c.user_id = auth.uid())
     or not (exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.role = 'admin')
             or exists (select 1 from public.team_founders f where f.user_id = auth.uid())) then
    raise exception 'Only an admin of a team can start a new team.' using errcode = '42501';
  end if;
  if coalesce(team_kind, '4pl') not in ('4pl', 'shipper') then raise exception 'A team is a 4pl or a shipper.'; end if;
  insert into public.teams (name, kind) values (team_name, coalesce(team_kind, '4pl')) returning id into t;
  insert into public.memberships (team_id, user_id, role) values (t, auth.uid(), 'admin');
  return t;
end $$;
revoke all on function public.create_team(text, text) from public, anon;
grant execute on function public.create_team(text, text) to authenticated;
