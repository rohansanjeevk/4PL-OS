**DRAFT – not adopted.** Owner to review, adopt and date.

# Backup and recovery policy

| | |
|---|---|
| Owner | The founder |
| Applies to | The hosted Supabase project (database and Storage) and the source code |
| Review | Every 12 months, and when the hosting plan changes |

## 1. What is backed up today

| Data | How | Kept | Source |
|---|---|---|---|
| Team documents (`docs`), memberships, client users | Every change recorded with the row as it was, in the `backup` schema | 30 days | `supabase/migrations/20261218020000_backups.sql` |
| Source code, migrations, workflows | Git history on GitHub, plus every working copy | Indefinitely | The repository |
| Platform backups | None on the free plan (no downloadable backups, no point-in-time recovery) | – | README "Backups and restore" |

## 2. What is not covered (accepted for the prototype, must change before paying customers)

- Losing the whole Supabase project: the history lives in the same database.
- Storage files: POD photos and signatures (`pod` bucket), EDI files (`edi` bucket).
- Supabase Auth users (accounts would have to be invited again).
- Any copy outside the project (owner's choice, #108).

## 3. Targets (proposed)

| | Prototype (now) | Before the first paying customer |
|---|---|---|
| Recovery point objective (most data that may be lost) | Last change, for bad edits within 30 days; everything, for loss of the project | 24 hours |
| Recovery time objective (time to restore service) | Best effort | 8 hours |

Meeting the second column needs either a paid Supabase plan with daily backups or point-in-time recovery, or a nightly
encrypted export (database dump plus Storage) to storage in another account, kept for 30 days. Owner to decide.

## 4. Restoring

- **A team to an earlier moment** (bad import, wrong edit, deleted member): `backup_restore(team, moment)` dry run,
  check the list, then `backup_restore(team, moment, true)`, from the SQL editor or with the service key. The restore
  is itself recorded and can be undone. Then run `rebuild_client_events(team)` on a fresh client copy if documents
  were removed (README "Backups and restore").
- **The code:** any clone of the repository.
- **The whole project:** not possible today (section 2).

## 5. Testing

- The restore path is tested in CI's Backend job (`tests/backend/backup.test.ts`: damage, dry run, restore, undo, no
  access for signed-in users).
- **Proposed:** once a quarter, run a restore of a test team on the hosted project and record the result; once an
  off-project backup exists, restore it into a fresh project once a year and time it.

## 6. Protection of backups

The `backup` schema is not served by the API and no signed-in user can read it; `backup_restore` is granted only to
the service role. Any future export must be encrypted and stored in an account with separate credentials and MFA.
