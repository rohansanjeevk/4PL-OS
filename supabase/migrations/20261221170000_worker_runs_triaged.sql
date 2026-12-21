-- Worker triage budget fix (2026-12-21, Muse): the run row now reports how many exceptions were triaged
-- in the run (`triaged`, server/worker/run.ts), and the whole row is posted to worker_runs
-- (server/worker/edge.ts recordRun), so the column must exist or the insert fails and no run row is
-- recorded. Same shape as the other run counters (tracked, notified, edi_files, ...).
alter table public.worker_runs add column triaged integer not null default 0;
