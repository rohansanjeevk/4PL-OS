**DRAFT – not adopted.** Owner to review, adopt and date. It writes down how changes already flow in this
repository (`CLAUDE.md`, "Merging" and "Auto-merge") and adds what an auditor will expect.

# Change management policy

| | |
|---|---|
| Owner | The founder |
| Applies to | Application code, database schema, Edge Functions, CI workflows, hosted configuration |
| Review | Every 12 months |

## 1. Code changes

1. Every change goes through a pull request from a branch. No direct pushes to `main`, except the small docs commit
   that records a published artifact version (`CLAUDE.md`).
2. The pull request says what it closes (`Closes #<issue>`), so every change traces to an issue.
3. `main` requires the five CI checks to pass: type check, unit tests, build, artifact bundle, browser tests
   (`.github/workflows/ci.yml`). Security scans join the required checks once added (#487).
4. Nobody merges with `--admin` or bypasses the checks, though the owner's account can (`CLAUDE.md`).
5. Builders merge their own pull requests once CI is green, with auto-merge (squash).
6. **Proposed addition:** changes to `supabase/migrations/`, `server/`, `functions/`, `.github/workflows/` and
   `vite.config.ts` need the owner's review before merging (a CODEOWNERS file plus a branch rule). Owner to decide.

## 2. Database changes

1. Schema and policy changes exist only as new files in `supabase/migrations/`. A change to who may read, write or
   delete is always a new migration (`CLAUDE.md`).
2. Each migration is tested against a local Supabase (`pnpm test:backend`) before merging.
3. Migrations are applied to production only by the owner, from the owner's machine with the Supabase CLI or with the
   "Supabase migrations" workflow (`.github/workflows/supabase-migrations.yml`, which runs in the `production`
   environment). Always dry-run first, apply only the expected files, and stop on anything unexpected.
4. Record each production apply (date, files, who) in `docs/STATUS.md`.
5. Do not change production schema in the SQL editor except in an incident; if you must, write the matching
   migration the same day.

## 3. Deployments

- The static app and `/api/ai` deploy to Cloudflare Pages from `main` (`.github/workflows/preview.yml`). Pull
  requests deploy to previews with no backend.
- Edge Functions deploy only with the owner's approval (`pnpm deploy:worker`, `package.json`).
- Secrets are set by the owner in the Cloudflare, Supabase and GitHub dashboards, never in code.
- Rollback: redeploy an earlier `main` commit in Cloudflare Pages; for Edge Functions, redeploy from the earlier
  commit; for data, `backup_restore` (dry run first).

## 4. Configuration changes

Dashboard settings (Supabase Auth, Cloudflare, GitHub branch protection) are not in code. Record each change in
`docs/STATUS.md` with the date and reason, and copy the current settings into the evidence folder each quarter.

## 5. Emergency changes

In an incident the owner may change production first and open the pull request after, within one working day,
noting the incident record.
