-- Carrier tracking (issue #95): the scheduled worker records how many milestones it took from carrier
-- Track & Trace APIs in each run, how many calls it made, and how many carriers failed.
alter table public.worker_runs add column tracked integer not null default 0;
alter table public.worker_runs add column carrier_calls integer not null default 0;
alter table public.worker_runs add column carrier_errors integer not null default 0;
