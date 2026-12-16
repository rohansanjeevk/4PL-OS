-- Booking messages out (issue #105, part 2). The scheduled worker writes IFTMIN booking requests to each team's
-- <team_id>/outbox/ folder of the "edi" bucket with the service role; members can already read their team's
-- folder (20261217020000_edi.sql), and nobody else can write there. Nothing in the database sends a file.
alter table public.worker_runs add column booking_messages integer not null default 0;
