-- The log and budget of Claude API calls made through the server proxy (server/ai, issue #9).
-- Rows are written only by the proxy, with the service-role key it holds as a Cloudflare secret; no
-- policy lets a browser insert, change or delete one. A member reads their own calls; an admin reads the
-- team's. The prompt itself is not stored (it can hold client data): only its size.

create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  kind text not null check (kind in ('text', 'json')),
  tier text not null,
  model text not null,
  prompt_chars integer not null check (prompt_chars >= 0),
  images integer not null default 0,
  status text not null check (status in ('reserved', 'ok', 'refused', 'error')),
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  -- millionths of a US dollar; while reserved, the most the call could cost
  cost_micro_usd bigint not null default 0 check (cost_micro_usd >= 0)
);
create index ai_calls_user_day on public.ai_calls (user_id, at);

alter table public.ai_calls enable row level security;

create policy "members read their own calls, admins the team's" on public.ai_calls for select to authenticated
  using (user_id = auth.uid() or public.role_in(team_id) = 'admin');
