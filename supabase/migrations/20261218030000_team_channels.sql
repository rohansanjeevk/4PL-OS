-- Alerts to the team's Slack or Teams channel (issue #104). When the scheduled worker drafts an ops plan, one
-- message goes to each channel the team has added, besides the per-person alerts. A channel message carries no
-- approve link (anyone in the channel could click it) and no costs (a channel can be shared with people outside
-- the team): it names the plan and links to the ops room, where a signed-in person decides.
--
--   team_channels   one incoming-webhook address per team and kind. The address is a secret: no policy lets a
--                   signed-in user read it, only the server.
--   set_team_channel(team, kind, url)   admins (or the SQL editor) add, replace or, with a null url, remove one;
--                   only Slack and Teams webhook addresses are accepted
--   team_channel_status(team)           members see which channels are set and how the last post went, never
--                                       the address
--   notifications   channel posts are logged here too, with no person (user_id null) and channel 'slack' or 'teams'

create table public.team_channels (
  team_id uuid not null references public.teams (id) on delete cascade,
  kind text not null check (kind in ('slack', 'teams')),
  url text not null check (length(url) <= 600),
  added_by uuid references auth.users (id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (team_id, kind)
);
alter table public.team_channels enable row level security;
-- no policies: only the server reads the addresses

create function public.valid_channel_url(kind text, url text) returns boolean
language sql immutable set search_path = '' as $$
  select case kind
    when 'slack' then url ~ '^https://hooks\.slack\.com/(services|workflows|triggers)/[A-Za-z0-9/_-]+$'
    -- Teams: a Workflows (Power Automate) webhook, or an older incoming webhook
    when 'teams' then url ~ '^https://([a-z0-9-]+\.)+(logic\.azure\.com|powerplatform\.com|webhook\.office\.com)(:443)?/[A-Za-z0-9/?&=%._~:@+-]+$'
    else false end
$$;

create function public.set_team_channel(team uuid, kind text, url text) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not (public.role_in(team) = 'admin' or session_user = 'postgres') then
    raise exception 'Only admins can change where alerts go.';
  end if;
  if kind not in ('slack', 'teams') then raise exception 'A channel is slack or teams.'; end if;
  if url is null then
    delete from public.team_channels c where c.team_id = team and c.kind = set_team_channel.kind;
    return;
  end if;
  if not public.valid_channel_url(kind, url) then
    raise exception 'That is not a % webhook address.', case kind when 'slack' then 'Slack' else 'Teams' end;
  end if;
  insert into public.team_channels (team_id, kind, url, added_by) values (team, kind, url, auth.uid())
  on conflict (team_id, kind) do update set url = excluded.url, added_by = excluded.added_by, added_at = now();
end $$;
revoke all on function public.set_team_channel(uuid, text, text) from public, anon;
grant execute on function public.set_team_channel(uuid, text, text) to authenticated;

create function public.team_channel_status(team uuid)
returns table (kind text, added_at timestamptz, last_status text, last_at timestamptz, last_detail text)
language sql stable security definer set search_path = '' as $$
  select c.kind, c.added_at, n.status, coalesce(n.sent_at, n.created_at), n.detail
  from public.team_channels c
  left join lateral (
    select x.status, x.sent_at, x.created_at, x.detail from public.notifications x
    where x.team_id = c.team_id and x.user_id is null and x.channel = c.kind order by x.created_at desc limit 1
  ) n on true
  where c.team_id = team and public.role_in(team) is not null
$$;
revoke all on function public.team_channel_status(uuid) from public, anon;
grant execute on function public.team_channel_status(uuid) to authenticated;

alter table public.notifications alter column user_id drop not null;
alter table public.notifications add constraint notifications_person_or_channel
  check (user_id is not null or channel in ('slack', 'teams'));
-- one post per plan per channel: with no person, nulls count as equal
alter table public.notifications add constraint notifications_one_post unique nulls not distinct (team_id, user_id, channel, kind, ref);

-- how many channel messages each worker run posted
alter table public.worker_runs add column channel_posts integer not null default 0;
