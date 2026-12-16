-- Alerts with approve and reject links (issue #104). The scheduled worker tells the right people when it drafts
-- an ops plan, and each person can approve or reject it from a link, without opening the app. Rows are written
-- only by the server (service-role key); a person reads and changes their own settings and reads their own
-- notifications. Approving by link still records the person and goes through the same checks as the ops room.

-- What each person wants to hear about, and when not to be disturbed. No row means the defaults: plans on for
-- contributors and admins, by email, no quiet hours.
create table public.notify_prefs (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  plans boolean not null default true,
  channel text not null default 'email' check (channel in ('email', 'none')),
  -- quiet hours in the person's own time zone; a notification due inside them waits until they end
  quiet_from smallint check (quiet_from between 0 and 23),
  quiet_to smallint check (quiet_to between 0 and 23),
  tz text not null default 'Asia/Kolkata',
  updated_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
alter table public.notify_prefs enable row level security;
create policy "people read their own settings" on public.notify_prefs for select to authenticated using (user_id = auth.uid());
create policy "people change their own settings" on public.notify_prefs for insert to authenticated
  with check (user_id = auth.uid() and public.role_in(team_id) is not null);
create policy "people update their own settings" on public.notify_prefs for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Every notification, sent or not. 'held' means there is no email provider yet; 'waiting' means it is due to go
-- (now, or when the person's quiet hours end). The body holds no link: links are made when the email is sent.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('plan')),
  ref text not null, -- the plan id
  channel text not null,
  subject text not null,
  body text not null,
  status text not null check (status in ('held', 'waiting', 'sent', 'failed')),
  send_after timestamptz not null default now(),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  detail text,
  unique (team_id, user_id, kind, ref)
);
create index notifications_due on public.notifications (status, send_after);
alter table public.notifications enable row level security;
create policy "people read their own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());

-- Single-use, expiring links. Only a hash of the token is kept, so a database read cannot be turned into a link.
create table public.action_links (
  token_hash text primary key,
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  decision text check (decision in ('approve', 'reject')),
  created_at timestamptz not null default now()
);
alter table public.action_links enable row level security;
-- no policies: only the server reads or writes links
-- one decision per plan from links: once one person's link is used, a second link for the same plan cannot be
-- claimed, so an approval and a rejection can never both land
create unique index action_links_one_decision on public.action_links (team_id, plan_id) where used_at is not null;

-- How many people each worker run told about the plans it drafted.
alter table public.worker_runs add column notified integer not null default 0;
