-- Errors inside the page, counted for the uptime record (issue #488). The page sends a caught error to the "errors"
-- Edge Function (server/errors), which keeps only its kind, a short scrubbed message with no numbers, addresses or
-- links, the build and the screen, never who or which team, and answers the monitor with counts. Only the function
-- (service role) reads or writes this table: row-level security is on with no policies.
create table public.page_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('error', 'rejection', 'render')),
  message text not null check (char_length(message) <= 200),
  build text check (char_length(build) <= 40),
  screen text check (char_length(screen) <= 40),
  -- a hash of the sender's address, kept for an hour at most, for the rate limit only
  sender text check (char_length(sender) <= 64)
);
create index page_errors_at on public.page_errors (at);
alter table public.page_errors enable row level security;
