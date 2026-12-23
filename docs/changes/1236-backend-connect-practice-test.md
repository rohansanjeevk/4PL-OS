## Direct tests for backend config and connect-your-data practice files (#1236)

`providers/backendconfig` and `connectpractice` had no test importing them. One grouped check now covers them:
only a full Supabase config counts (no window, no backend and partial config all read as none), and the sandbox
practice tracker and despatch register keep their made-up shape — title rows, headers, seeded refs, the
untakeable rows and the total row — with dates that move with `now`. Test and note files only; no behaviour
change.
