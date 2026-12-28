---
section: session-log
---

- 28 Dec, orchestration session (#879): the Backend job's "address already in use" on 54322 was the runner's own connection to GitHub (`Runner.Worker`), opened before the job, so neither reserving the ports (#1234) nor a second start (#1324) could help. CI now moves Supabase to 24320–24329 in its own copy of `supabase/config.jsonc`; local use keeps 54321.
