**DRAFT – not adopted.** Owner to review, adopt and date.

# Access control policy

| | |
|---|---|
| Owner | The founder (security lead) |
| Applies to | The hosted 4PL OS product, its source code, and every account that can change either |
| Review | Every 12 months, and after any access-related incident |

## 1. Principles

- Least privilege: each person and each service gets the least access its job needs.
- Access is granted by invitation only. Self sign-up stays off.
- Server-side enforcement: a rule that protects data is enforced by the database or a server function, never only in
  the browser.
- Secrets never reach a browser, a build or the repository.

## 2. Customer access to the product

| Role | May | Enforced by |
|---|---|---|
| Viewer | Read the team's data | Row-level security (`supabase/migrations/20261215000000_event_store.sql`) |
| Contributor | Read and write the team's data | Row-level security |
| Admin | All of the above, manage people, keys and settings | Row-level security and security-definer functions; server-side admin event checks in progress (#487) |
| Client user | Read only their own client's allowlisted copy; ask for and answer quotes; make tracking links for their shipments | `client_events` policy and portal functions (`20261218000000_client_portal.sql`, `20261218060000_portal_quotes.sql`) |
| Link holder (driver, carrier, consignee, approver) | One action on one object until the link expires | Hashed tokens checked in database functions or Edge Functions |

Rules:

1. Customer admins manage their own team's people from the Team panel. We do not add people to a customer's team
   except at the customer admin's written request.
2. Every team keeps at least one admin (enforced, `keep_last_admin`).
3. Membership changes are recorded in the team's log (enforced by triggers, `20261219010000_team_admin.sql`).
4. Give a team-scoped feed key only to someone who could be a viewer; anyone outside the team gets a client key
   (README "Analytics feed for BI tools").

## 3. Our own (privileged) access

Privileged accounts: GitHub (repository owner), Cloudflare (Pages project and secrets), Supabase (organisation,
project, SQL editor, service-role key), Anthropic Console (API key), Google Cloud (GDELT service account).

1. Each privileged account belongs to a named person. No shared logins.
2. Multi-factor authentication is required on every privileged account, with an authenticator app or security key,
   not SMS where avoidable. (Status: **to confirm** for each account.)
3. The service-role key is used only by server code (`functions/api/ai.ts`, Edge Functions) and by the owner for
   maintenance. It is never pasted into chat, issues, logs or a browser.
4. Production data is read in the SQL editor only to fix a problem or answer a customer's request, and each such
   session is noted in the incident or support record.
5. AI builder sessions (Claude Code, Codex) have repository access only. They never hold production secrets, never
   change repository settings and never deploy or apply migrations (`CLAUDE.md`).
6. Machine keys (feed, sensor, carrier, Google) are created for one purpose, stored only as secrets or hashes, and
   revoked when that purpose ends.

## 4. Joining, changing and leaving

- **Joining:** create accounts only after a signed confidentiality agreement; grant the lowest role that works.
- **Changing:** remove access that a new role does not need on the same day.
- **Leaving:** within 24 hours, remove the person from GitHub, Cloudflare, Supabase, Anthropic and Google; rotate any
  secret they could have seen (Cloudflare and Supabase secrets, `WORKER_SECRET`, API keys).

## 5. Reviews

- Quarterly: list members of every privileged account and every customer team's admins (`team_people`), confirm
  each is still needed, record the review in the evidence folder.
- Quarterly: list feed keys and sensor keys with last-used dates; revoke those unused for 90 days after asking the
  customer admin.

## 6. Exceptions

Any exception is written down with a reason, an end date and the owner's approval.
