# Security architecture

How 4PL OS keeps data apart, controls who can do what, and recovers from mistakes. This describes the
**standalone** form (Cloudflare Pages plus Supabase). The Claude artifact form uses Claude's own shared store and
identity, and has no server-side enforcement of roles (see "The Claude artifact form" at the end).

## The parts

```
browser (Vite build on Cloudflare Pages)
  ├─ Supabase Auth: emailed sign-in link ─────────────────┐
  ├─ Supabase Postgres via the publishable key + user JWT │ row-level security decides every read and write
  ├─ /api/ai  (Cloudflare Pages Function) ──> Anthropic Claude API
  └─ link pages: act.html, pod.html, tender.html, track.html, rates.html, supplier.html (token after the #)

Supabase Edge Functions: worker (every 15 min), act, pod, sensors, team, feed, custody, errors
  └─ worker ──> carrier Track & Trace APIs (when keyed), Google BigQuery (GDELT, when keyed), Slack/Teams webhooks
```

Sources: `README.md` ("Two ways it runs", "Backend and sign-in", "Claude API proxy", "Scheduled worker"),
`functions/api/ai.ts`, `server/`, `supabase/functions/`, `vite.config.ts`.

## Tenancy model

- **Teams.** A team is one 4PL customer. Every document the app writes belongs to one team
  (`public.docs.team_id`, `supabase/migrations/20261215000000_event_store.sql`).
- **Memberships and roles.** `public.memberships` links a user to a team with one role: `viewer` (reads),
  `contributor` (writes), `admin` (also manages people). Helper functions `role_in()` and `can_write()` read it
  (same migration).
- **Client portal users** are not members. They sit in `public.client_members` (one client per person per team) and
  can read only `public.client_events`, a copy of the event log built by a trigger from an allowlist of event
  types, each rebuilt from named fields. Costs, rates, tenders, invoices, margin, free-text notes and actors never enter
  (`supabase/migrations/20261218000000_client_portal.sql`; later additions for quotes in
  `20261218060000_portal_quotes.sql`, gainshare statements in `20261220030000_gainshare_portal.sql`, and service
  reports in `20261222060000_portal_reports.sql` — that last migration is in the repo but, per `docs/STATUS.md`
  on 2026-12-22, not yet applied to the hosted project). The portal page reads nothing else (`src/kernel/portal.ts`).
- **Sign-up is off.** An admin invites people (`invite_person`, `server/team/edge.ts`,
  `20261219010000_team_admin.sql`). The last admin of a team cannot be removed or demoted by a signed-in user
  (`keep_last_admin`, same migration).
- **Team membership changes are logged** as events in the team's own log by database triggers
  (`TEAM_MEMBER_SET`, `TEAM_INVITED` and others, `20261219010000_team_admin.sql`, `src/kernel/team.ts`).

## Row-level security

Every public table has row-level security turned on, and each policy is written per role:

| Table or object | Who can read | Who can write | Source |
|---|---|---|---|
| `teams`, `memberships` | members of the team | admins add, change and remove members | `20261215000000_event_store.sql` |
| `docs` (event log, telemetry, staging, archive) | members | contributors and admins insert; events are never updated; deletes only of telemetry and staging, or of event documents whose shipments are all archived (compaction) | `20261215000000_event_store.sql` |
| `client_events` | that client's portal users, and team members | trigger only | `20261218000000_client_portal.sql` |
| `ai_calls` | the person's own calls; admins the team's | server only (service role) | `20261215010000_ai_calls.sql` |
| `worker_runs` | admins | server only | `20261216000000_worker.sql` |
| `notifications`, `notify_prefs` | the person | server only; people edit their own settings | `20261217010000_notify.sql` |
| `action_links`, `team_channels` (webhook addresses), `team_reference` | nobody signed in | server or security-definer functions only | `20261217010000_notify.sql`, `20261218030000_team_channels.sql`, `20261219000000_portal_lanes.sql` |
| Storage bucket `edi` (private) | members, their team's folder | contributors drop into their team's inbox; worker writes the rest | `20261217020000_edi.sql` |
| Storage bucket `pod` (private, JPEG/PNG, 5 MB) | members, their team's folder | only through upload URLs the `pod` function signs for a valid link | `20261218010000_pod.sql` |
| `backup.history` | nobody signed in (schema not served by the API) | triggers | `20261218020000_backups.sql` |
| `admin_event_types`, `team_founders` | anyone signed in reads the admin-type list; founders nobody signed in | server only | `20261219050000_access_rules.sql` |
| `webhooks`, `webhook_deliveries`, `webhook_attempts` (secrets/state: nobody signed in) | admins | admins set webhooks; server writes deliveries | `20261219040000_webhooks.sql` |
| `rate_request_links`, `supplier_links` | members of the team | members create/revoke; answers written by database functions | `20261220040000_rate_requests.sql`, `20261222030000_supplier_links.sql` (both in repo, not yet applied per STATUS 2026-12-22) |
| `market_listings`, `market_requests`, `market_quotes` | listings: any team member; requests/quotes: asking and quoting teams only | database functions only | `20261222050000_marketplace.sql` (in repo, not yet applied) |
| `pool.*` (contributions, rows, data_versions, training_runs) | nobody through the API; benchmarks only above 5 teams and 20 prices | database functions read consent from the team's log; withdrawals delete rows | `20261222070000_pooled_store.sql` (in repo, not yet applied) |
| `page_errors` | nobody signed in | scrubbed page errors only; sender hash blanked after an hour | `20261220120000_page_errors.sql` |

The full table list with what each holds is generated in `pack.md` from `src/kernel/securitypack.ts`; a unit
test fails if a migration creates a table that is not mapped there.

Security-definer functions pin `search_path = ''` and revoke execute from `public` and `anon` unless they are
meant for link holders (for example `create_pod_link`, `create_feed_key`).

Tests: `tests/backend/*.test.ts` run the provider and the policies against a local Supabase (`pnpm test:backend`,
the non-required "Backend" job in `.github/workflows/ci.yml`).

## The event log

- **Append-only on the server.** No update policy exists for `collection = 'events'`, and the provider writes with
  `ON CONFLICT DO NOTHING`, so a repeated write is ignored (`20261215000000_event_store.sql`,
  `src/kernel/providers/supabase.ts`). Event ids are deterministic (`src/kernel/ids.ts`).
- **Writer stamped by the database.** `written_by` is set from `auth.uid()` by the `docs_touch` trigger.
- **Tamper evidence.** Each shipment's events are chained with SHA-256 and sealed by `CHAIN_SEALED` events;
  verification names the first broken link (`src/kernel/chain.ts`). An export can be checked by an auditor with a
  standalone script that uses none of the app's code (`tools/verify-log.mjs`, README "The log for an auditor").
  Limits stated in `chain.ts`: the newest seal is the weak point until seals are anchored outside the store.
- **Workspaces never mix.** Live events carry `ws: 'live'`; the simulator and sample generators run only in the
  sandbox (`src/kernel/work.ts`, CLAUDE.md rule 6).

## Known weaknesses being fixed (#487)

Found by an outside code review in December 2026. One line each, no detail:

- Database enforcement of admin-only event types, team creation and compaction shipped in
  `20261219050000_access_rules.sql`; newer admin-only types still wait for their own migrations (see
  `ADMIN_ONLY_AWAITING_DB` in `src/kernel/roles.ts`), so those are enforced in the app only until then.
- The AI-off setting is enforced in the browser app only; the proxy and worker do not check it yet (below).
- Security headers and a content security policy on the hosted site: added in #522, enforced since #737 after a browser check in CI.
- Security scans in CI (gitleaks, dependency audit, CodeQL, Dependabot): added in #522 (`.github/workflows/security.yml`).

Details stay out of this public document until the fixes have shipped.

## Keys and secrets

- **The browser holds only public values:** the Supabase URL and publishable (anon) key, injected at build time.
  The build refuses a key that looks secret (an `sb_secret_` key or a JWT with role `service_role`)
  (`vite.config.ts`, `isSecret`).
- **Server secrets** (`ANTHROPIC_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are Cloudflare secrets for the Production
  environment only; pull request previews run without a backend (README "Claude API proxy", "Preview deployments";
  `.github/workflows/preview.yml` passes the Supabase values only on push to `main`).
- **Edge Function secrets** (`WORKER_SECRET`, `ANTHROPIC_API_KEY`, `GDELT_GCP_KEY`, carrier keys) are Supabase
  secrets. The worker refuses a call without the shared secret, compared in constant time
  (`server/worker/edge.ts`).
- **CI secrets** are GitHub Actions secrets; the migrations job runs in the `production` environment
  (`.github/workflows/supabase-migrations.yml`). Workflows default to a read-only token (`permissions: contents:
  read`).
- **Error messages** from the AI proxy scrub anything that looks like a key (`server/ai/handler.ts`).
- The repository is public, so CI runs gitleaks, a dependency audit, CodeQL and a build-secret check
  (`.github/workflows/security.yml`, added in #522). Those scans are not required checks yet, and GitHub's own
  secret scanning / push protection are owner settings (**to confirm**).

## AI proxy

`/api/ai` is a Cloudflare Pages Function (`functions/api/ai.ts`, logic in `server/ai/handler.ts`):

- needs a signed-in member of a team (the user's JWT is checked against Supabase Auth, then `memberships`);
- reserves the most a call could cost against the person's daily budget (`AI_DAILY_BUDGET_USD`, default $5) and
  refuses one that would go over;
- logs every call in `ai_calls` (size, tokens, estimated cost, outcome), **never the prompt**;
- the scheduled worker has its own team budget for unattended calls (`WORKER_DAILY_BUDGET_USD`) and logs them the
  same way (`server/worker/run.ts`, `20261216000000_worker.sql`).

**AI off per client.** An admin can switch AI off for one client or every client (`CLIENT_AI_SET`, admin only in the app,
`src/kernel/aipolicy.ts`). Every model call in the browser passes a guard in `src/kernel/ai.ts` that holds back a
prompt carrying that client's id, name, short name, GSTIN or shipment references, and image reading while any client
has AI off; the screen uses its rule-based answer (`tests/logic/aiofftest.ts`). Gap: the proxy and the worker do not
yet check the setting on the server, and the database does not yet refuse the type from a contributor (#487).

**Every AI feature has a rule-based fallback** and works with the proxy off (CLAUDE.md rule 3; `src/kernel/ai.ts`).
**A person approves** anything that contacts a client, and anything that spends money unless it is an eligible move
below admin-set limits per move and for any 24 hours, both starting at zero (CLAUDE.md rule 4, `src/kernel/ops.ts`,
`OPS_LIMITS_SET`). The worker
never approves a plan (README "Scheduled worker"). Code written by the model runs only in a Web Worker sandbox with
network and storage blocked (`src/kernel/sandbox.ts`) and is promoted only by a frozen harness
(`src/kernel/evolve.ts`).

## Links for people without an account

Six kinds of link let someone act without signing in. All share one pattern:

- the token is 32 random bytes (`gen_random_bytes(32)` in the database, `crypto.getRandomValues` in
  `server/notify/notify.ts`);
- only its SHA-256 is stored (`token_hash`), so a database read cannot be turned into a link;
- it sits after the `#` in the address, so it does not reach server logs;
- it expires and can be narrowed to one object.

| Link | Lifetime | What it can do | Source |
|---|---|---|---|
| Approve or reject (`act.html`) | 72 hours, single use, one plan, re-checks the person's role at the click | approve or reject one ops plan | `20261217010000_notify.sql`, `server/notify/` |
| Proof of delivery (`pod.html`) | 1 to 168 hours (default 72), one capture | upload one photo and signature, name, optional location | `20261218010000_pod.sql`, `server/pod/` |
| Carrier tender (`tender.html`) | until the tender expires; 30 days for times after acceptance, at most 10 sends | answer one tender once; send times as candidates for a person | `20261219020000_tender_links.sql` |
| Consignee tracking (`track.html`) | the maker's date (at most 400 days), or 30 days after delivery; revocable | read one shipment's client-safe steps | `20261219030000_tracking_links.sql` |
| Rate request (`rates.html`) | until the request closes | a transporter answers one weekly rate request | `20261220040000_rate_requests.sql` (in repo, not yet applied) |
| Supplier update (`supplier.html`) | days set at creation; revocable | a supplier answers one inbound purchase order | `20261222030000_supplier_links.sql` (in repo, not yet applied) |

Long-lived keys for machines follow the same pattern (random, shown once, stored hashed, expiry, revocable, last
used recorded): feed keys for Power BI (`20261218040000_feed_keys.sql`) and sensor ingest keys
(`20261218050000_sensors.sql`, no expiry, revocable).

Gaps: a tracking link made with no end date for a shipment that is never delivered has no end; rate limiting on the
anon-callable link functions is Supabase's platform default only (**unverified**); Edge Functions answer CORS for any
origin (`server/*/edge.ts`), which is acceptable for token-authenticated calls but should be narrowed.

## Sign-in

- Supabase Auth by emailed link (magic link); `shouldCreateUser: false`, so an unknown address gets no account
  (`src/ui/SignIn.tsx`).
- Sign-up off on the hosted project (recorded in `docs/STATUS.md`, 2026-12-16; **to confirm** in the dashboard).
- Access tokens last an hour with refresh-token rotation (local `supabase/config.jsonc`; hosted values **to
  confirm**).
- The browser keeps a copy of the team's documents in IndexedDB per person and team, deleted on sign-out
  (README "Backend and sign-in", `src/kernel/providers/supabase.ts`).
- Gaps: no multi-factor sign-in (TOTP is off in `supabase/config.jsonc`; hosted setting **to confirm**), no single
  sign-on, and Supabase's built-in email sender (low hourly limit, no custom domain) sends the links.

## Backups and restore

- The free plan has no downloadable backups or point-in-time recovery. The database keeps its own 30-day history of
  every change to `docs`, `memberships` and `client_members` in the `backup` schema, purged daily by `pg_cron`
  (`20261218020000_backups.sql`).
- `backup_restore(team, moment, apply)` undoes changes after a moment, dry run by default, service role only; the
  restore is itself recorded and can be undone. Rehearsed by `tests/backend/backup.test.ts`.
- **Not covered:** loss of the whole project (history lives in the same database), Storage files (POD photos, EDI
  files), and any copy outside the project (owner's choice, #108).

## Monitoring

- `.github/workflows/monitor.yml` runs every 30 minutes against open endpoints that carry no team data: the page,
  the AI proxy health (`GET /api/ai?health=1`, at most 5 failed calls an hour), the approve function's answer to an
  unknown link, and the worker's last run. A failure fails the run (GitHub emails the owner) and opens or comments on
  an issue labelled `incident`.
- Gaps: no alerting on security events (failed sign-ins, policy denials, unusual reads), no central log retention,
  no error reporting from inside the page.

## The Claude artifact form

The published artifact runs on Claude's shared store with Claude's identity. Roles are checked in the app only, the
store is last-writer-wins, and there is no client separation (README "Two ways it runs"). It is a showcase on
practice data and must not hold real customer data.
