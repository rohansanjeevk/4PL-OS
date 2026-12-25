# Data map

What 4PL OS stores, where, who processes it, how long it is kept, and what leaves India. Built from
`supabase/migrations/*.sql`, `server/`, `functions/api/ai.ts` and the README. Regions marked **to confirm** must be
checked in each vendor's dashboard before this map is given to a customer.

Every event type in the log, by family, with its writer role and whether the client portal reads it, is listed in
`pack.md`, generated from the code (`src/kernel/securitypack.ts` composing each kernel module's `…_FAMILY` map;
the committed copy is refreshed in docs/publish commits, not feature pull requests). The type check fails if a
new event type has no family in its module, and a unit test fails if a new table or bucket is not mapped.

## Where the data lives

| Store | Processor | Region | Notes |
|---|---|---|---|
| Postgres database, Auth, Storage, Edge Functions | Supabase | Mumbai, India (`docs/STATUS.md`, 2026-12-16 entry) – **to confirm** in the dashboard | Free plan, project ref recorded in `docs/STATUS.md` |
| Static app and `/api/ai` function | Cloudflare Pages | Global edge network; requests run at the nearest location – **to confirm** whether a region can be pinned | Holds no customer data at rest; AI prompts pass through it |
| The user's own browser | – | The user's device | IndexedDB copy of the team's documents, per person and team, deleted on sign-out (README "Backend and sign-in"). "This browser only" mode keeps everything in local storage (`src/kernel/store.ts`) |
| Code, issues, CI logs | GitHub | United States – **to confirm** | Public repository. Must hold no customer data |

## Tables and buckets

"Personal data" names the categories under the DPDP Act that can appear. "Retention" is what the code does today,
not a policy (see `policies/data-retention.md` for the proposal).

| Table or bucket | What it holds | Personal data | Retention today | Source |
|---|---|---|---|---|
| `auth.users` (Supabase Auth) | Accounts of staff and client portal users | Email address, sign-in times, IP and user agent in Auth logs (Supabase-managed) | Until the account is deleted by an admin in Supabase | Supabase Auth |
| `teams` | Team name | – | Until deleted | `20261215000000_event_store.sql` |
| `memberships` | User, team, role, optional display name | Display name | Until removed | same |
| `client_members` | Portal user, team, client, optional display name | Display name | Until removed | `20261218000000_client_portal.sql` |
| `team_invites` | Pending invitations | Invitee email | Until claimed or cancelled | `20261219010000_team_admin.sql` |
| `docs`, collection `events` | The event log: shipments, milestones, orders, tenders, invoices, notes, POD records, sensor readings, team changes | Names of contacts and receivers, driver phone numbers (tender acceptance), POD receiver name, file paths and the phone's location if shared, invitee emails in `TEAM_INVITED`, user ids, free-text notes that may name people | **Kept indefinitely.** Append-only; event documents are deleted only by compaction into `archive` | `20261215000000_event_store.sql`, `server/pod/pod.ts`, `20261219020000_tender_links.sql` |
| `docs`, collections `archive`, `telemetry`, `staging` | Compacted shipment histories; working data | As above | Archive kept indefinitely; telemetry and staging until replaced | same |
| `client_events` | Client-safe copy of allowlisted event types: shipments, quotes, shared reports and forecasts, and a warehouse customer's own stock, notices, requests and bills | References and place names; the proof-of-delivery flag only (no photo, name or location) | Add-only; kept indefinitely | `20261218000000_client_portal.sql`, `20261218060000_portal_quotes.sql`, `20261224150000_warehouse_portal.sql` |
| `warehouse_refs` | Which client a warehouse notice, pick list, dock slot or dispatch request belongs to | – | Kept | `20261224150000_warehouse_portal.sql` |
| `shipment_clients`, `team_reference` | Which client a shipment belongs to; folded lanes, places and clients | – | Kept | `20261218000000_client_portal.sql`, `20261219000000_portal_lanes.sql` |
| `ai_calls` | Log of Claude calls: size, tokens, cost, outcome | User id. **No prompt text** | Kept indefinitely | `20261215010000_ai_calls.sql` |
| `worker_runs` | One row per team per scheduled run | – | Kept indefinitely | `20261216000000_worker.sql` |
| `notifications`, `notify_prefs` | Alerts (text without the link) and each person's settings | User id, time zone, alert text | Kept indefinitely | `20261217010000_notify.sql` |
| `action_links`, `pod_links`, `tender_links`, `tracking_links` | Link records, token stored only as SHA-256 | Maker's user id; tender answer may hold a vehicle number and driver phone | Rows kept after expiry | `20261217010000_notify.sql`, `20261218010000_pod.sql`, `20261219020000_tender_links.sql`, `20261219030000_tracking_links.sql` |
| `feed_keys`, `sensor_keys`, `sensor_devices` | Machine keys (hash only) and device links | Maker's user id | Kept until revoked or deleted | `20261218040000_feed_keys.sql`, `20261218050000_sensors.sql` |
| `team_channels` | Slack or Teams incoming-webhook address | – (the address is a secret) | Until removed | `20261218030000_team_channels.sql` |
| `edi_files` | Log of EDI files read, with hash and outcome | Possibly contact names inside partner files | Kept indefinitely | `20261217020000_edi.sql` |
| Bucket `edi` (private) | Partner EDI and CSV files: inbox, processed, rejected, outbox | Contact names and addresses that partner files carry | **Never deleted** by the worker | `20261217020000_edi.sql`, `server/edi/` |
| Bucket `pod` (private) | Delivery photos and signatures | Photo of goods or premises (may show people), the receiver's signature. Photos are redrawn at 1600 px, which drops the camera's own location data | **Never deleted**; uploads never overwrite | `20261218010000_pod.sql`, `server/pod/` |
| `backup.history` | Every prior version of `docs`, `memberships`, `client_members` rows | Everything in those rows | 30 days, purged daily | `20261218020000_backups.sql` |
| `admin_event_types`, `team_founders` | Which event types only an admin may write; who may create a team | User id (founders) | Kept | `20261219050000_access_rules.sql` |
| `webhooks`, `webhook_secrets`, `webhook_deliveries`, `webhook_attempts`, `webhook_state` | Client webhook addresses, signing secrets, queued/sent deliveries | References in payloads | Kept | `20261219040000_webhooks.sql` |
| `page_errors` | Scrubbed page errors (no numbers, addresses, who or which team) | Sender address hash, blanked after an hour | Kept | `20261220120000_page_errors.sql` |
| `rate_request_links`, `supplier_links` | Link records, token stored only as SHA-256 | Maker's user id; a supplier answer names ready dates and quantities | Rows kept after expiry | `20261220040000_rate_requests.sql`, `20261222030000_supplier_links.sql` — in repo, **not yet applied** to the hosted project (STATUS, 2026-12-22) |
| `market_listings`, `market_requests`, `market_quotes` | Marketplace listings, lane requests (no prices or invoices in a request) and quotes | Poster's/quoter's user id | Kept | `20261222050000_marketplace.sql` — in repo, not yet applied |
| `pool.contributions`, `pool.rows`, `pool.data_versions`, `pool.training_runs` | Consented, anonymised pooled rows (region lane, ISO week, counts, rounded medians; no names, places, references or margins) and their audit | Sender's user id in the audit only | Rows deleted on withdrawal; audit kept | `20261222070000_pooled_store.sql` — in repo, not yet applied. Consent is read from each team's own `DATA_SHARING_SET` events |

## Personal data categories

| Whose | What | Where it enters | Purpose |
|---|---|---|---|
| The 4PL's staff | Email, display name, role, sign-in times, actions in the log | Invitation, sign-in, every event they write | Access control, audit trail |
| Client users (portal) | Email, display name, client, quote requests and answers | Invitation, portal | Portal access, self-service quotes |
| Drivers | Phone number (tender acceptance); the phone's location only if the driver taps "Add my location"; capture time | `tender.html`, `pod.html` | Booking and proof of delivery |
| Receivers and consignees | Name typed at delivery, signature, photo; consignee names and addresses on shipments and partner files | `pod.html`, intake, EDI | Proof of delivery, delivery |
| Carrier and partner contacts | Names, emails, phone numbers in master data and documents | Setup, intake, EDI | Operations |

No sensitive categories (health, finance of individuals, government identity numbers) are collected by design.
Intake can read whatever a document contains, so a customer could upload one that holds them; this is a gap to
cover in the customer agreement and acceptable-use terms.

## What leaves India

| Flow | Destination | Data | Controls | Source |
|---|---|---|---|---|
| AI features (`/api/ai`) and the worker's unattended calls | Anthropic Claude API, via Cloudflare's edge | The prompt: shipment facts, document text from intake, plan details. These can contain personal data (names, addresses, phone numbers in documents) | Signed-in members only, daily budget, call log without prompts; rule fallbacks when off. An admin can switch AI off per client or for every client (`CLIENT_AI_SET`); the browser app then holds back any prompt carrying that client's data (`src/kernel/ai.ts`); the proxy and the worker honouring it is still to come (#487). Anthropic's pages as read on 2026-12-20: inference geography is global by default (may run in any available geography; a US-only option exists), data at rest is US only, inputs/outputs deleted within 30 days or kept up to 2 years if flagged, zero retention only if the account team enables it — all **to confirm** against the account's actual terms before quoting | `server/ai/handler.ts`, `server/worker/` |
| World news scan (when `GDELT_GCP_KEY` is set) | Google BigQuery | Positions rounded to about 11 km with opaque keys, carrier names as patterns. No team id, place name or client name | Server-side only; byte caps | `server/gdelt/`, README "World news from GDELT" |
| Carrier tracking (when a carrier key is set) | That carrier's Track & Trace API | Container or bill of lading numbers | Server-side only | `server/carriers/` |
| Slack or Teams post (when a team adds a channel) | Slack or Microsoft | Plan name, number of moves, late forecast, link to the ops room. No costs, no approve link | Admin sets the webhook; address unreadable to users | `server/notify/channels.ts` |
| Sign-in emails | Supabase's email sender | Recipient email and the sign-in link | – | Supabase Auth |
| Static page delivery | Cloudflare | Request metadata (IP, user agent) | – | Cloudflare Pages |
| OpenRouter test workflow | OpenRouter and the model provider it routes to | **Synthetic prompts only**, run by hand; the run summary is public | Never runs on pull requests | `.github/workflows/openrouter-test.yml` |
| Weather (Open-Meteo, #425) | Open-Meteo | Coordinates rounded to two decimal places, batched by the worker; no names, no team | Server-side only; free non-commercial terms — switch source before going commercial | `server/weather/openmeteo.ts`, `src/kernel/openmeteo.ts` |

Under the DPDP Act, transfers outside India are allowed except to countries the Government restricts by
notification. Check the current list before each new transfer and record the answer here.

## Open questions for the owner

1. Confirm the Supabase region in the dashboard.
2. Decide whether prompts to Claude may contain personal data, or whether intake should redact names and phone
   numbers first. Confirm Anthropic's retention/training terms and whether zero retention is enabled for the API
   account in use (public pages read 2026-12-20 are summarised above; the account's terms govern).
3. Decide retention periods (see `policies/data-retention.md`), especially for POD photos, driver phone numbers and
   locations, and the event log after a customer leaves.
