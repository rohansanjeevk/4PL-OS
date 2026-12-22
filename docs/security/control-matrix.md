# Control matrix

SOC 2 Trust Services Criteria (2017, revised points of focus 2022) and ISO/IEC 27001:2022 Annex A, mapped to what
exists in this repository. Status:

- **In place**: implemented and visible in the repo (file cited).
- **Partial**: some of it exists; the gap column says what is missing.
- **Gap**: nothing in place yet.

Nothing here has been tested by an auditor. "In place" means the mechanism exists, not that its operation over time
has been evidenced (that is what a Type II audit checks). Paths are relative to the repository root; migrations are
under `supabase/migrations/`.

## SOC 2 – common criteria

| Criteria | What it asks | What exists | Status | Gap |
|---|---|---|---|---|
| CC1 Control environment | Integrity, oversight, structure, competence, accountability | One owner; written working rules for every builder (`CLAUDE.md`), product rules (rules 1 to 12) | Partial | No adopted code of conduct, org chart, security role or security training. Policies are drafts (`docs/security/policies/`) |
| CC2 Communication and information | Internal and external communication of security responsibilities | `CLAUDE.md`, `docs/STATUS.md`, `README.md`, GitHub Issues; in-product "simulated" labels (rule 8) | Partial | No published security page, privacy notice or security contact address; customer commitments not written down (draft DPA in `dpdp/`) |
| CC3 Risk assessment | Identify and assess risks, including fraud and change | Risks table in `docs/ROADMAP.md`; outside code review (Dec 2026) with fixes tracked in #487 | Partial | No risk register with owners, likelihood and treatment; no annual review |
| CC4 Monitoring activities | Evaluate whether controls work | Uptime and health monitoring (`.github/workflows/monitor.yml`); CI on every pull request (`.github/workflows/ci.yml`) | Partial | No periodic control review or internal audit; no evidence log |
| CC5 Control activities | Controls selected and deployed through policies | Code-enforced rules: approvals and spend limits (`src/kernel/ops.ts`), sandbox for model code (`src/kernel/sandbox.ts`), row-level security (migrations) | Partial | Policies not adopted; server-side permission checks being strengthened (#487) |
| CC6.1 Logical access – architecture | Access control software and data protection | Row-level security on every table (`20261215000000_event_store.sql` and later); client-safe allowlist copy (`20261218000000_client_portal.sql`); service-role key kept out of builds (`vite.config.ts`) | Partial | #487: some permission and log checks being strengthened on the server |
| CC6.2 User registration and removal | Provision and deprovision | Sign-up off; admin invites (`20261219010000_team_admin.sql`, `server/team/edge.ts`); membership changes logged as events; last admin protected | In place | No periodic access review; no offboarding checklist for the owner's own tools |
| CC6.3 Role-based access, least privilege | Roles and segregation | Viewer, contributor, admin, client user (`src/kernel/roles.ts`, policies); service role only on the server | Partial | Server-side admin checks pending (#487); no separation of duties for the owner, who holds every role |
| CC6.4 Physical access | Facilities | Fully hosted on Supabase, Cloudflare and GitHub; no own premises | Inherited | Collect vendor SOC 2 reports to evidence it |
| CC6.5 Disposal | Data and media disposal | IndexedDB copy deleted on sign-out (`src/kernel/providers/supabase.ts`); backup history purged at 30 days (`20261218020000_backups.sql`) | Partial | No deletion process for customer data at contract end; Storage files never deleted |
| CC6.6 External threats at the boundary | Protect against threats from outside | HTTPS by the platforms; tokens hashed and after the `#`; anon functions narrowed to one object (link migrations) | Partial | No security headers or CSP (#487); no WAF rules or rate limiting of our own (**unverified** platform defaults); CORS open on Edge Functions |
| CC6.7 Data in transit and movement | Encryption in transit, restricted transfer | HTTPS everywhere (platform-provided); HSTS and security headers on the standalone site (`scripts/security-headers.mjs`); client data allowlisted before leaving the team; AI switched off per client holds back prompts carrying that client's data (`src/kernel/aipolicy.ts`, `src/kernel/ai.ts`) | Partial | Data sent to Claude not redacted; AI off not yet honoured by the proxy and worker (#487) |
| CC6.8 Malicious software | Prevent unauthorised software | Locked dependencies (`pnpm install --frozen-lockfile`, `.github/actions/setup/action.yml`); model code in a blocked worker (`src/kernel/sandbox.ts`) | Partial | No dependency audit, CodeQL or Dependabot yet (#487) |
| CC7.1 Detect configuration changes and vulnerabilities | Vulnerability detection | Type check, tests and bundle check in CI (`.github/workflows/ci.yml`); gitleaks, dependency audit, CodeQL, Dependabot and an enforced-CSP browser walk (`.github/workflows/security.yml`, #522/#737) | Partial | Scans are not required checks yet (owner setting); no penetration test |
| CC7.2 Monitor for anomalies | Security monitoring | Uptime, AI proxy error rate and worker health (`.github/workflows/monitor.yml`); `ai_calls` and `worker_runs` logs | Partial | No security event monitoring or alerting; no log retention outside the platforms |
| CC7.3 Evaluate security events | Triage | `incident` issues opened by the monitor | Partial | No triage procedure adopted (`policies/incident-response.md` draft) |
| CC7.4 Respond to incidents | Incident response | Draft plan (`docs/security/policies/incident-response.md`) | Gap | Not adopted or rehearsed |
| CC7.5 Recover from incidents | Recovery | Point-in-time restore of a team within 30 days (`20261218020000_backups.sql`), rehearsed in `tests/backend/backup.test.ts` | Partial | No off-project backup; Storage not covered; no recovery time objective |
| CC8.1 Change management | Authorised, tested, approved changes | Pull requests with five required CI checks on `main`; no direct pushes and no admin merges by rule (`CLAUDE.md`); migrations only through files in `supabase/migrations`, applied by the owner (`.github/workflows/supabase-migrations.yml` or the owner's machine) | Partial | No required human review (builders merge their own pull requests); owner can bypass protection; no record tying each production deploy to an approval |
| CC9.1 Risk mitigation – business disruption | Plans for disruption | Rule fallbacks with AI off (rule 3); worker never approves | Partial | No business continuity plan; single person dependency |
| CC9.2 Vendors and partners | Vendor risk | Vendor list (`docs/security/subprocessors.md`) | Partial | No vendor reviews or signed DPAs on file (`policies/vendor-management.md` draft) |

## SOC 2 – additional criteria (summary)

| Criteria | What exists | Status | Gap |
|---|---|---|---|
| A1 Availability | Monitor every 30 minutes (`.github/workflows/monitor.yml`); 30-day in-database history (`20261218020000_backups.sql`) | Partial | Free plans with no uptime commitment; no capacity planning, off-site backup or tested disaster recovery |
| C1 Confidentiality | Team isolation by row-level security; margin internal only (rule 11) and allowlisted client copy; secrets never in the browser (`vite.config.ts`) | Partial | No data classification or confidentiality labelling; no disposal at contract end; #487 fixes |
| PI1 Processing integrity | Append-only log, deterministic ids (`src/kernel/ids.ts`); hash chains and seals (`src/kernel/chain.ts`, `tools/verify-log.mjs`); measures defined once (`src/kernel/metrics.ts`); no invented facts for live shipments (rule 7); input checks before writing (`src/kernel/sheets.ts`, link functions) | Partial | Server-side log checks being strengthened (#487); seals not anchored outside the store |
| P Privacy | Minimal collection on POD (location only on tap, photo metadata dropped, `server/pod/`); client-safe copy; prompts not logged (`20261215010000_ai_calls.sql`) | Gap | No privacy notice, consent records, retention schedule, data subject request process or breach notification process (drafts in `dpdp/` and `policies/`) |

## ISO/IEC 27001:2022 – management system clauses (4 to 10)

| Clause | Status | Gap |
|---|---|---|
| 4 Context and scope | Gap | Scope statement (the standalone product, its hosting and the owner) not written |
| 5 Leadership and policy | Gap | Information security policy not adopted; roles not assigned |
| 6 Planning (risk assessment and treatment, Statement of Applicability) | Gap | No risk register or Statement of Applicability; this matrix is a starting point for it |
| 7 Support (resources, competence, awareness, documented information) | Partial | Repo documentation is version-controlled; no competence or awareness records |
| 8 Operation | Partial | Controls below operate; risk treatment not planned formally |
| 9 Performance evaluation (monitoring, internal audit, management review) | Gap | No internal audit or management review |
| 10 Improvement | Partial | Issues and pull requests track fixes (#487); no corrective action log |

## ISO/IEC 27001:2022 – Annex A

### Organisational controls (5.1 to 5.37)

| Control | What exists | Status | Gap |
|---|---|---|---|
| 5.1 to 5.4 Policies, roles, segregation, management responsibility | Draft policies (`docs/security/policies/`); `CLAUDE.md` builder rules | Partial | Adopt policies; name the owner as security lead; segregation impossible with one person, so compensate with logging and outside review |
| 5.7 Threat intelligence | – | Gap | Subscribe to advisories for the stack (GitHub advisories via Dependabot once added) |
| 5.9 to 5.14 Asset inventory, acceptable use, return of assets, classification, labelling, information transfer | Data map (`docs/security/data-map.md`); allowlisted client copy | Partial | No asset register or classification scheme; acceptable use is a draft |
| **5.15 Access control** | Row-level security, roles, link tokens (see `overview.md`) | Partial | #487 server-side admin checks; access-control policy is a draft |
| 5.16 to 5.18 Identity management, authentication information, access rights | Emailed links, sign-up off, admin invites, hashed tokens and keys with expiry and revocation | Partial | No MFA, SSO or periodic access review |
| 5.19 to 5.22 Supplier relationships and monitoring | Vendor list (`subprocessors.md`) | Partial | No supplier agreements or reviews on file |
| **5.23 Cloud services** | Everything runs on Supabase, Cloudflare, GitHub, Anthropic | Partial | No documented cloud service selection, exit plan or shared-responsibility record |
| **5.24 to 5.28 Incident management: planning, assessment, response, learning, evidence** | Monitor opens `incident` issues (`.github/workflows/monitor.yml`); event log and `ai_calls` as evidence | Partial | Incident plan is a draft; no evidence-handling or post-incident review practice |
| 5.29, 5.30 Continuity and ICT readiness | Rule fallbacks; in-database history | Partial | No continuity plan, recovery objectives or off-site backup |
| 5.31 to 5.34 Legal, IP, records, privacy and PII | Third-party notices (`THIRD_PARTY_NOTICES.md`); draft DPA and notice (`dpdp/`) | Partial | Legal review of DPDP obligations; records retention schedule; Open-Meteo non-commercial terms before going commercial |
| 5.35, 5.36 Independent review, compliance with policies | Outside code review (Dec 2026, #487) | Partial | No recurring independent review or audit |
| 5.37 Documented operating procedures | README setup and operations sections; `docs/STATUS.md` | In place | Keep current |

### People controls (6.1 to 6.8)

| Control | Status | Gap |
|---|---|---|
| 6.1 to 6.6 Screening, terms, awareness and training, disciplinary process, termination, confidentiality agreements | Gap | One person today. Before the first hire or contractor: confidentiality agreement, security onboarding, offboarding checklist |
| 6.7 Remote working | Gap | Owner works on a personal laptop; set device rules (disk encryption, screen lock, updates) in `policies/acceptable-use.md` |
| 6.8 Event reporting | Partial | Monitor issues; no reporting channel for outsiders (security contact address) |

### Physical controls (7.1 to 7.14)

| Control | Status | Gap |
|---|---|---|
| 7.1 to 7.13 Perimeters, entry, offices, equipment, utilities, cabling, maintenance, disposal | Inherited | No premises; data centres belong to the vendors. Collect their reports |
| 7.7, 7.9, 7.10, 7.14 Clear desk and screen, off-premises assets, storage media, secure disposal | Gap | Device rules for the owner's laptop (disk encryption, lock, wipe before disposal) |

### Technological controls (8.1 to 8.34)

| Control | What exists | Status | Gap |
|---|---|---|---|
| 8.1 User endpoint devices | – | Gap | Device standard for the owner's laptop and any staff |
| **8.2 Privileged access rights** | Service-role key only server-side (`vite.config.ts`, `functions/api/ai.ts`, Edge Functions); `backup_restore` service role only; last-admin protection | Partial | Owner's Supabase, Cloudflare and GitHub accounts: MFA status **to confirm**; no break-glass procedure; admin actions server-side pending #487 |
| **8.3 Information access restriction** | Row-level security per team and per client; client-safe allowlist; security-definer functions narrowed to one object | Partial | #487 fixes |
| 8.4 Access to source code | Public repository by the owner's choice; only the owner and builder sessions push | Partial | Public code means no secrets may ever be committed; branch protection allows owner bypass |
| **8.5 Secure authentication** | Emailed sign-in links, sign-up off, one-hour tokens with rotation (`supabase/config.jsonc`, hosted **to confirm**); 32-byte link tokens, hashed, expiring | Partial | No MFA for admins; Supabase built-in email sender |
| 8.6 Capacity management | Budgets on AI spend; GDELT byte caps (`server/gdelt/`); store limits | Partial | No capacity monitoring of the database |
| 8.7 Protection against malware | Frozen lockfile; model code sandboxed | Partial | Dependency scanning pending (#487) |
| **8.8 Management of technical vulnerabilities** | gitleaks, dependency audit, CodeQL and Dependabot in CI (#522); patch timelines in `policies/vulnerability-management.md` (draft) | Partial | Scans not required checks yet; no penetration test |
| **8.9 Configuration management** | Database configuration as migrations; CI and deploys as workflows; local Supabase config in `supabase/config.jsonc` | Partial | Hosted Supabase Auth, Cloudflare and GitHub settings are set by hand in dashboards and not recorded |
| 8.10 Information deletion | Backup purge at 30 days | Gap | No deletion of customer data on request or at contract end |
| 8.11 Data masking | Client-safe copy; tracking and tender views cut to allowlists; GDELT positions rounded | Partial | No masking of personal data in prompts to Claude |
| **8.12 Data leakage prevention** | Margin never in client views (rule 11, allowlists); `ai_calls` stores no prompt; key pattern refused in builds; Slack/Teams posts carry no costs | Partial | GitHub secret scanning/push protection are owner settings, to confirm; CSP enforced since #737 |
| **8.13 Information backup** | 30-day change history and restore, rehearsed (`20261218020000_backups.sql`, `tests/backend/backup.test.ts`) | Partial | No copy outside the project; Storage not covered; no restore of a whole project rehearsed |
| 8.14 Redundancy | Platform-provided | Inherited | Free plans; no redundancy commitment |
| **8.15 Logging** | Event log of every write with the writer stamped by the database; `ai_calls`; `worker_runs`; `notifications`; team changes as events; Supabase platform logs | Partial | No log of reads of sensitive data; platform log retention on the free plan is short (**to confirm**); server-side audit-trail checks being strengthened (#487) |
| **8.16 Monitoring activities** | `.github/workflows/monitor.yml` | Partial | Uptime and health only; no security alerting |
| 8.17 Clock synchronisation | Platform clocks; server receipt times recorded beside device times on POD (`server/pod/pod.ts`) | Inherited | – |
| 8.18 Privileged utility programs | Supabase SQL editor and CLI used by the owner | Partial | Record when the SQL editor is used against production |
| 8.19 Software installation on operational systems | Managed platforms; dependencies locked | In place | – |
| 8.20 to 8.22 Network security, network services, segregation of networks | Managed platforms; previews have no backend (`.github/workflows/preview.yml`); live and sandbox workspaces separate (`src/kernel/work.ts`) | Partial | Supabase network restrictions not set (**unverified** on hosted) |
| 8.23 Web filtering | – | Not applicable at this size | – |
| **8.24 Use of cryptography** | SHA-256 for token and key hashes, file hashes and log chains; random tokens from `gen_random_bytes` and `crypto.getRandomValues`; TLS by the platforms; encryption at rest by the vendors (vendor claim, **unverified**) | Partial | No written key management or crypto standard; seals not anchored |
| **8.25 Secure development life cycle** | Pull requests, CI, type checks, unit, browser and backend tests; rules in `CLAUDE.md` | Partial | No threat modelling or security review step; `policies/secure-development.md` draft |
| 8.26 Application security requirements | Rules 4, 5, 6, 7, 11 in `CLAUDE.md`, enforced in code | Partial | Not yet stated as security requirements per feature |
| 8.27 Secure architecture and engineering | Seams (`src/kernel/sources.ts`, `store.ts`, `ai.ts`); `docs/ARCHITECTURE.md`; this pack's `overview.md` | Partial | No documented threat model |
| **8.28 Secure coding** | TypeScript type checks in CI (strict mode for the server code, `tsconfig.server.json`); input validation in database functions; parameterised calls through PostgREST | Partial | No static analysis (CodeQL pending, #487) |
| **8.29 Security testing in development and acceptance** | Row-level security and link tests against local Supabase (`tests/backend/`) | Partial | Backend job not a required check; no penetration test; no security regression tests for #487 yet |
| 8.30 Outsourced development | AI builder sessions work under `CLAUDE.md` rules and CI | Partial | No human review of each change |
| 8.31 Separation of development, test and production | Local Supabase for tests; previews without backend; only `main` reaches production | In place | – |
| 8.32 Change management | See CC8.1 | Partial | See CC8.1 |
| 8.33 Test information | Synthetic and simulated data in tests and the sandbox (`docs/SYNTH_TEST.md`, `src/kernel/sim.ts`) | In place | – |
| 8.34 Protection during audit testing | – | Gap | Agree test windows and accounts with the penetration tester |
