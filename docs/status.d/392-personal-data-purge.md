---
section: must-know
---
- #392 (code session): new admin-only events `RETENTION_SET` and `PERSONAL_DATA_PURGED`; chain version 2 (a link covers
  personal fields through a salted commitment, so a purge keeps the history verifiable). Purged fields read as removed
  (`shownText`, `kept` in `kernel/privacy.ts`). To take effect it needs migration `20261227090000_personal_data_retention.sql`
  applied, then `pnpm deploy:worker` (worker and pod functions). `PURGE=off` on the worker turns the purge off.
