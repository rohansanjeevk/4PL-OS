-- Self-serve sign-up for a shipper team, and plans (issue #495). Kernel side: src/kernel/plans.ts, ui/SignIn.tsx.
--
--   start_shipper_team(team_name)   a signed-in person with a verified email, on no team and no client portal,
--                                   starts a NEW shipper team and is its admin; the team starts on the Free plan
--                                   (TEAM_PLAN_SET {plan 'free', via 'signup'} in its live log). It never joins an
--                                   existing team, so the person sees only their own team's data (the usual
--                                   row-level rules). Rate limits: one sign-up per email address a day and three in
--                                   30 days; five a day from one network when the address is known
--   team_signups                    who signed up which team; no policies, read by the functions only. Kept when a
--                                   team is deleted, so the rate limit holds. The network limit is best effort
--                                   (a forwarded address can be set by the client)
--   TEAM_PLAN_SET                   admin-only (admin_event_types). A self-serve team's own admin may not write it:
--                                   its plan is moved by the 4PL OS team after an invoice, with set_team_plan
--                                   (service role only). Teams set up by hand: their admin moves the plan in the app
--   people limits                   with a plan in force, a new team member or member invitation past the plan's
--                                   limit is refused (Free 1, Starter 3, Growth 10, as in plans.ts). No plan, no limit
--
-- Once applied, any existing account with a confirmed email and no team can start a shipper team even while sign-up
-- in Supabase Auth is off (team_founders is for 4PL teams and is not needed here).
--
-- Turning on sign-up in Supabase Auth (and the email provider) is the owner's setting: until then the sign-in
-- service refuses to create the account and the page says sign-up is not open. A team left empty for 30 days is
-- purged by a follow-up, not here.

insert into public.admin_event_types (type) values
  ('TEAM_PLAN_SET')
on conflict (type) do nothing;

create table public.team_signups (
  id bigint generated always as identity primary key,
  -- kept when the team is deleted, so deleting a team does not reset the address's rate limit
  team_id uuid unique references public.teams (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  email text not null,
  network text, -- md5 of the first forwarded address, when the request carried one
  created_at timestamptz not null default now()
);
create index team_signups_email on public.team_signups (email, created_at);
create index team_signups_network on public.team_signups (network, created_at) where network is not null;
alter table public.team_signups enable row level security;
-- no policies: only the functions below read or write it

-- the plan in force for a team, from its live log: the latest valid TEAM_PLAN_SET, or null (no limits)
create function public.team_plan(team uuid) returns text
language sql stable security definer set search_path = '' as $$
  select e ->> 'plan'
  from public.docs d, public.doc_events(d.data) e
  where d.team_id = team and d.collection = 'events'
    and (auth.uid() is null or public.role_in(team) is not null) -- a team's own members, or the server
    and e ->> 'type' = 'TEAM_PLAN_SET' and e ->> 'ws' = 'live' and e ->> 'plan' in ('free', 'starter', 'growth')
  order by (e ->> 'recordedAt')::bigint desc
  limit 1
$$;
revoke all on function public.team_plan(uuid) from public, anon;
grant execute on function public.team_plan(uuid) to authenticated;

-- people a plan allows: the same numbers as PLANS in src/kernel/plans.ts
create function public.plan_people(plan text) returns int
language sql immutable set search_path = '' as $$
  select case plan when 'free' then 1 when 'starter' then 3 when 'growth' then 10 end
$$;

-- ---------- sign-up ----------
create function public.start_shipper_team(team_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  addr text;
  confirmed timestamptz;
  net text;
  nm text := btrim(coalesce(team_name, ''));
  t uuid;
begin
  if me is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select lower(u.email), u.email_confirmed_at into addr, confirmed from auth.users u where u.id = me;
  if addr is null or confirmed is null then
    raise exception 'Confirm your email address first: open the link we sent you.' using errcode = '42501';
  end if;
  if exists (select 1 from public.memberships m where m.user_id = me) then
    raise exception 'You are already on a team. Sign in to it, or ask its admin.' using errcode = '42501';
  end if;
  if exists (select 1 from public.client_members c where c.user_id = me) then
    raise exception 'A client portal sign-in cannot start a team.' using errcode = '42501';
  end if;
  if length(nm) < 2 or length(nm) > 80 then raise exception 'Give the company a name of 2 to 80 characters.'; end if;

  if (select count(*) from public.team_signups s where s.email = addr and s.created_at > now() - interval '1 day') >= 1
     or (select count(*) from public.team_signups s where s.email = addr and s.created_at > now() - interval '30 days') >= 3 then
    raise exception 'Too many new workspaces for this email address. Try again tomorrow.' using errcode = '54000';
  end if;
  -- best effort: Cloudflare's address when present, else the first forwarded one, which a client can set
  begin
    net := nullif(btrim(coalesce(current_setting('request.headers', true)::json ->> 'cf-connecting-ip',
      split_part(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ',', 1))), '');
  exception when others then net := null;
  end;
  if net is not null then
    net := md5(net);
    if (select count(*) from public.team_signups s where s.network = net and s.created_at > now() - interval '1 day') >= 5 then
      raise exception 'Too many new workspaces from this network today. Try again tomorrow.' using errcode = '54000';
    end if;
  end if;

  insert into public.teams (name, kind) values (nm, 'shipper') returning id into t;
  insert into public.memberships (team_id, user_id, role) values (t, me, 'admin');
  -- the Free plan, in the team's live log (rule 1), before the team is marked self-serve
  perform public.team_event(t, 'TEAM_PLAN_SET', 'plan', jsonb_build_object('plan', 'free', 'via', 'signup'));
  insert into public.team_signups (team_id, user_id, email, network) values (t, me, addr, net);
  return t;
end $$;
revoke all on function public.start_shipper_team(text) from public, anon;
grant execute on function public.start_shipper_team(text) to authenticated;

-- the 4PL OS team moves a team to another plan (after an invoice), with the service role
create function public.set_team_plan(team uuid, plan text) returns void
language plpgsql security definer set search_path = '' as $$
declare was text := public.team_plan(team);
begin
  if plan not in ('free', 'starter', 'growth') then raise exception 'A plan is free, starter or growth.'; end if;
  perform public.team_event(team, 'TEAM_PLAN_SET', 'plan',
    jsonb_strip_nulls(jsonb_build_object('plan', plan, 'previous', was, 'via', 'admin')));
end $$;
revoke all on function public.set_team_plan(uuid, text) from public, anon, authenticated;
grant execute on function public.set_team_plan(uuid, text) to service_role;

-- ---------- a self-serve team's own admin does not set its plan ----------
create function public.self_serve_plan_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.collection = 'events'
     and exists (select 1 from public.team_signups s where s.team_id = new.team_id)
     and exists (select 1 from public.doc_events(new.data) e where e ->> 'type' = 'TEAM_PLAN_SET') then
    raise exception 'This team signed up on its own: the 4PL OS team moves it to another plan after an invoice.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger docs_self_serve_plan before insert on public.docs for each row execute function public.self_serve_plan_guard();

-- nor does anyone signed in remove a plan from the log (an admin could otherwise archive the plan event and compact it
-- away, leaving no plan and so no limits). A team being deleted takes its log with it
create function public.keep_plan_events() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and old.collection in ('events', 'archive')
     and exists (select 1 from public.teams t where t.id = old.team_id)
     and (exists (select 1 from public.doc_events(old.data) e where e ->> 'type' = 'TEAM_PLAN_SET')
          or exists (select 1 from jsonb_array_elements(case when jsonb_typeof(old.data -> 'events') = 'array' then old.data -> 'events' else '[]'::jsonb end) x
                     where x ->> 'type' = 'TEAM_PLAN_SET')) then
    raise exception 'The team''s plan stays in its log.' using errcode = '42501';
  end if;
  return old;
end $$;
create trigger docs_keep_plan before delete on public.docs for each row execute function public.keep_plan_events();

-- ---------- people limits ----------
create function public.plan_people_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  plan text;
  cap int;
  used int;
begin
  if auth.uid() is null then return new; end if; -- the service role (dashboard, maintenance) is not limited
  if tg_table_name = 'team_invites' and new.role is null then return new; end if; -- client users are not counted
  plan := public.team_plan(new.team_id);
  cap := public.plan_people(plan);
  if cap is null then return new; end if;
  if tg_table_name = 'memberships' then
    -- an invitation already counted when it was sent, so a member joining from one is not counted twice
    if exists (select 1 from public.team_invites i join auth.users u on lower(u.email) = i.email
               where i.team_id = new.team_id and u.id = new.user_id and i.role is not null) then
      return new;
    end if;
    used := (select count(*) from public.memberships m where m.team_id = new.team_id)
          + (select count(*) from public.team_invites i where i.team_id = new.team_id and i.role is not null);
  else
    used := (select count(*) from public.memberships m where m.team_id = new.team_id)
          + (select count(*) from public.team_invites i where i.team_id = new.team_id and i.role is not null and i.email <> new.email);
  end if;
  if used >= cap then
    raise exception 'The % plan has room for % %. Move the team to a larger plan first.',
      initcap(plan), cap, case when cap = 1 then 'person' else 'people' end using errcode = '42501';
  end if;
  return new;
end $$;
create trigger memberships_plan_people before insert on public.memberships for each row execute function public.plan_people_guard();
create trigger team_invites_plan_people before insert on public.team_invites for each row execute function public.plan_people_guard();
