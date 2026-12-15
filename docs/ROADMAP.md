# 4PL OS: from working MVP to a real 4PL operating system

Written 13 Dec 2026. Exported from the Claude Doc on 15 Dec 2026; the doc is the live copy: https://claude.ai/artifact/PAKAHPteUe4zTzEhMQyGCf

## Summary

The MVP gets the hard part right: the canonical model, event log, rules engine and four apps are real. What it lacks is the plumbing that lets a 4PL run on it unattended, take real data from carriers and government systems, and let clients in safely. Keep the browser as the place where all work and most logic happens. Add a thin, always-on edge that does only what a browser can't: hold the system of record, receive data, run clocks overnight, keep tenants apart, and hold secrets.

The five additions that matter most, in order:

1.  **A real backend for the data (Postgres) with local-first sync.** The browser keeps a full local copy and works offline. Postgres becomes the system of record, with row-level security per client. This one change unlocks multi-tenancy, the client portal, enforced roles and the end of the 25,000-document cap.

2.  **An always-on edge: scheduled jobs, webhooks and inbound email.** SLA breaches, tender expiries, autopilot and alerts run at 3am without anyone having the tab open. Carrier feeds push data in instead of waiting for someone to pull it.

3.  **Live data feeds.** DCSA Track & Trace for ocean, ONE Record for air, India's ULIP for road, rail and port data, and GPS or FASTag for trucks. This replaces the simulator as the source of truth.

4.  **India compliance through GST and e-way bill providers.** Generate, extend and close e-way bills, and validate e-invoices, from inside the OS. The OS already *detects* an e-way bill about to expire; this lets it *fix* one.

5.  **Server-side agents with human approval.** The same agents as today, running on the edge with their own credentials, so they work overnight. Every external action still waits for a person to approve it in the browser.

At the scale of one 4PL team (hundreds of active shipments, a dozen users, four to ten clients), this runs for roughly **₹15,000–60,000 a month in infrastructure**, before per-shipment visibility and GSP fees. It takes about four phases over 6–9 months with a small team.

## Where the MVP stands

About half of what a real 4PL needs is built and real. The other half is either simulated or limited by the artifact platform.

| Capability                    | Today                                                                        | What's missing for real operations                                          |
|-------------------------------|------------------------------------------------------------------------------|-----------------------------------------------------------------------------|
| Canonical model and event log | Real: multimodal legs, PLN/EST/ACT, deterministic IDs, replay                | A durable store and schema migrations; projections cached in the database   |
| Rules engine and SLA clocks   | Real, but only runs while a tab is open                                      | Server-side evaluation and alerting overnight                               |
| Shipment data                 | Simulator, CSV, AI document and email extraction                             | Push feeds from carriers, visibility platforms, GPS and ULIP                |
| Orders and tendering          | Real workflow; carriers are simulated, emails are Gmail drafts               | Carrier portal or API booking, spot quotes, real rate contracts             |
| Freight audit                 | Real three-way match                                                         | ERP posting, payment status, real FX feed, e-invoice (IRN) validation       |
| Analytics and report packs    | Real                                                                         | Scheduled report delivery; in-full and cost-to-serve data                   |
| Users and roles               | Platform's four access levels only; app roles enforced only in the interface | Organisation SSO, enforced roles, separation of duties held in the database |
| Clients                       | Internal only; report packs as docs                                          | Client portal with tenant isolation, client APIs and webhooks               |
| India compliance              | Detects e-way bill expiry                                                    | Generate, extend and cancel e-way bills; GST and e-invoice; customs status  |
| Scale                         | 25,000-document cap; compaction                                              | Millions of events; archival; search                                        |
| Security                      | Public link exposes shipment data                                            | Private by default, audit logs, encryption, data retention, DPDP compliance |

## Target architecture

The browser keeps the apps, a full local copy of the user's data and the shared kernel. A thin always-on edge handles sync, clocks, inbound feeds, approved outbound actions and agents. Postgres becomes the single system of record.

![target architecture · browser, thin edge, system of record, outside world](img/target-architecture.png)

target architecture · browser, thin edge, system of record, outside world

The highlighted boxes exist today and carry over. Everything else is new, and none of it adds a screen: it adds data in, actions out, and a clock that never sleeps.

## Data and sync: Postgres underneath, local-first on top

Recommendation: **Supabase (Postgres, auth, storage, edge functions) with PowerSync as the sync engine.** The browser keeps a local SQLite copy of everything the user is allowed to see. Reads are instant and work offline. Writes go to a local queue and upload when the browser is back online. This keeps the OS browser-first: the interface never waits on the network, and the event log design moves over almost unchanged.

Why this pair:

- PowerSync keeps an in-browser SQLite database in step with Postgres, works offline, and plugs into Supabase without changing the schema.

- Its sync rules decide which rows reach which user. That is exactly the tenant boundary a client portal needs.

- ElectricSQL is the main alternative. It is open source and Postgres-native, but leaves local persistence to the app. For a control tower that must keep working on a flaky connection at a port gate, PowerSync's built-in offline support is the deciding factor.

### Schema shape

| Table                                                      | Holds                                                                    | Notes                                                                                                                                                               |
|------------------------------------------------------------|--------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| events                                                     | Every event, append-only                                                 | Partitioned by month; tenant_id, aggregate_id, type, payload jsonb, source, actor, occurred_at, recorded_at. Insert-only for clients, enforced by a database policy |
| shipment_state, exception_state, load_state, invoice_state | Projections                                                              | Rebuilt by the same reducers, run as a Postgres function or edge job. They sync to browsers                                                                         |
| master\_\*                                                 | Parties, locations, clients, rate cards, SLA profiles                    | Versioned rows; admin-only writes                                                                                                                                   |
| telemetry_latest, telemetry_track                          | GPS and AIS                                                              | Latest position syncs; the full track stays on the server and is queried on demand                                                                                  |
| documents                                                  | Files plus extracted fields                                              | Files in object storage; signed URLs                                                                                                                                |
| outbox                                                     | Actions waiting for a person or a job: emails, e-way bill calls, tenders | Each one is approved in the browser, then executed on the edge                                                                                                      |

### What carries over and what changes

- **Carries over:** deterministic event IDs, reducers, rules, the projection logic and the entire UI. The store adapter is the only kernel module that gets rewritten, which is why the MVP isolated it.

- **Changes:** projections stop being rebuilt in every browser and are maintained once on the server. Browsers still re-run rules locally, so the UI reacts instantly, but the server's verdict is the one that counts for SLA breaches and billing.

- **Tenancy:** a tenant_id on every row; row-level security for the API; sync rules for the browser. Analysts see all their clients; a client user sees only their own rows.

At your stated volume (around 100 active shipments, roughly 1,500 events a month) a single Postgres instance has room to grow a thousandfold.

## Always-on services: a thin edge, not a back office

The rule for what runs off the browser: only what needs a clock, a public address, a secret, or authority over the record. Everything else stays in the browser.

| Service              | What it does                                                                                                                                                                            | Runs on                                                    |
|----------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------|
| **Clock**            | Every 5 minutes: evaluates SLA breaches, tender expiries, e-way bill validity and autopilot cascades, and writes SLA_BREACHED and similar events once each                              | Supabase Cron + edge function, or a Cloudflare Worker cron |
| **Inbound webhooks** | One signed endpoint per feed (visibility platform, carrier DCSA push, telematics). Checks the signature, writes raw payloads to staging, and maps them to events                        | Edge function                                              |
| **Inbound email**    | A per-tenant address (for example ops+kestrel@inbound.yourdomain). Carrier status mails and invoices land there, Claude extracts them, and the results go to the existing staging inbox | Postmark or SES inbound, then an edge function             |
| **Pollers**          | Scheduled pulls for sources that only offer pull: ULIP, carrier tracking APIs, the e-way bill API, the FX feed                                                                          | Cron + edge function, with rate limits per source          |
| **Outbox executor**  | Carries out actions a person approved in the browser: send an email, generate an e-way bill, book a tender, post to the ERP. It retries safely because every action has a unique key    | Edge function triggered by an outbox insert                |
| **Notifier**         | Breach and escalation alerts by email, WhatsApp Business or Teams, with a deep link back into the OS                                                                                    | Edge function + messaging provider                         |
| **Projector**        | Keeps the projection tables current as events arrive; rebuilds them in full when a reducer version changes                                                                              | Postgres trigger or queue worker                           |

Two design rules keep the edge thin:

1.  **Edge functions write events; they never edit state.** The browser and the edge share one write path, so a carrier webhook and an analyst's click produce the same kind of record.

2.  **All business logic lives in one shared TypeScript package.** The rules engine, reducers and ETA logic run in both the browser and the edge, so the server's verdict and the screen always agree.

The browser keeps everything it does today: triage, decisions, approvals, planning, review screens and analytics. It also keeps a fallback: if the edge is down, the OS still works locally and catches up when the edge comes back.

## Carrier and visibility integrations

Strategy: **standards first, aggregators second, custom last.** Every feed lands in staging and is mapped to the canonical milestones the MVP already uses. A new feed is a new mapper, not a new module.

| Mode                          | Standard or source                                              | Current state                                                                                                                                                                                                                                                                                                                                                                                                                                    | How to plug in                                                                                                                                                                                           |
|-------------------------------|-----------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Ocean                         | DCSA Track & Trace                                              | Version 2.2 is the public standard and is widely adopted by the big carriers. [Version 3.0](https://www.ajot.com/news/dcsa-publishes-track-trace-3.0.0-expanding-standard-to-cover-iot-and-reefer-visibility) (Sept 2026) adds IoT and reefer events, initially for members, [with public release in H2 2027](https://cyprusshippingnews.com/2026/10/06/dcsa-publishes-track-trace-3-0-0-expanding-standard-to-cover-iot-and-reefer-visibility/) | Subscribe to each carrier's DCSA endpoint (subscription push, or polling). The MVP's internal-to-DCSA map becomes the mapper. Plan the 3.0 migration for reefer and pharma (the Aurum client)            |
| Air                           | IATA ONE Record                                                 | [The preferred cargo data-sharing method since 1 Jan 2026](https://www.iata.org/en/pressroom/2026-releases/2026-03-10-01/); adoption is broad but [not yet universal](https://www.ship24.com/blog/air-cargo-goes-api-first-what-iata-one-record-changes-in-2026)                                                                                                                                                                                 | Use ONE Record where the airline offers it. Otherwise read Cargo-IMP FSU through the airline portal or a forwarder system. The MVP's FSU template stays as the fallback                                  |
| Ocean, air, road (aggregated) | A visibility platform (project44, FourKites, Ship24 or similar) | Commercial; priced per shipment or per container                                                                                                                                                                                                                                                                                                                                                                                                 | One webhook gives you every carrier's predicted ETAs and AIS vessel positions. Buy this rather than building 30 carrier connections. Keep the event log as the record, so switching provider stays cheap |
| Road, India                   | ULIP (vehicle, FASTag toll crossings, driver licence)           | [46 government systems across 12 ministries through 142 APIs](https://pib.gov.in/PressReleasePage.aspx?PRID=2282498); access requires registration and an NDA                                                                                                                                                                                                                                                                                    | Toll-plaza crossings act as free GPS pings for any truck; checks on vehicle registration and driver licence happen at tender acceptance. See the India section                                           |
| Road, India                   | Transporter telematics, or a phone-based tracking SIM           | Fragmented; many small fleet owners have no GPS                                                                                                                                                                                                                                                                                                                                                                                                  | Telematics webhooks where available; consent-based phone tracking (driver's number) where not. Both feed telemetry_latest                                                                                |
| Warehouse                     | 3PL WMS feeds                                                   | Usually CSV, SFTP or EDI 940/945                                                                                                                                                                                                                                                                                                                                                                                                                 | An SFTP poller on the edge, then the existing CSV mappers                                                                                                                                                |
| Rail, India                   | Container rail tracking (via ULIP)                              | Available through ULIP                                                                                                                                                                                                                                                                                                                                                                                                                           | Same poller pattern as above                                                                                                                                                                             |

Three things matter more than which provider you pick:

1.  **Keep the original.** Every inbound payload is stored raw, with a reference to it on the event. Disputes and audits depend on it.

2.  **Merge sources by trust.** When the carrier's actual time, the visibility platform's actual and a GPS geofence disagree, a fixed precedence decides which counts. Record which source won, so a conflict is explainable and never silently overwritten.

3.  **ETA as a model, not a guess.** Once real history builds up (3–6 months), replace the carried-delay ETA with a model trained per lane and carrier. Keep the current logic as the explainable fallback.

## India rails: compliance and government data

This is where an India-based 4PL OS can beat global platforms. Government systems now expose much of what used to take phone calls.

| System                | Use in the OS                                                                                                                                                                           | Access route                                                                                                                                                                                                                | Notes                                                                                                                                                                                                                                                                                                      |
|-----------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **E-way bill (NIC)**  | Generate an e-way bill when a road leg is booked; extend it automatically when the ETA passes its validity; update vehicle numbers on transshipment; cancel it if the load is cancelled | Through a GST Suvidha Provider (GSP) API. The taxpayer authorises the GSP on the e-way bill portal under ["Registration → For GSP"](https://help.tallysolutions.com/?p=164515). Direct NIC API access needs IP whitelisting | Credentials belong to the consignor or the 4PL, depending on who holds the GSTIN. The outbox makes every call explicit, approved and logged. Today's expiry rule becomes "propose an extension"                                                                                                            |
| **E-invoice (IRP)**   | Validate carrier invoices by IRN and QR code before audit; generate IRNs for the 4PL's own billing to clients                                                                           | The same GSP. Taxpayers with e-way bill API access [reuse the same credentials](https://taxguru.in/?p=745550)                                                                                                               | A carrier invoice without a valid IRN (where one is required) becomes a new audit hold                                                                                                                                                                                                                     |
| **GST public data**   | Check carrier and consignee GSTINs during onboarding and on every invoice                                                                                                               | The same GSP's public GST APIs                                                                                                                                                                                              | Stops invoices from cancelled GSTINs reaching payment                                                                                                                                                                                                                                                      |
| **ULIP**              | FASTag toll events (truck location), vehicle registration (fitness, permit, insurance), driver licence, container and rail tracking, port and ICEGATE-linked data                       | Register on goulip.in; [sign an NDA and pass a security check before production access](https://pib.gov.in/PressReleasePage.aspx?PRID=1864095)                                                                              | Over [1,000 companies are registered](https://en.vikaspedia.in/viewcontent/e-governance/online-citizen-services/government-to-business-services-g2b/unified-logistics-interface-platform?lgn=en). Calls run from the edge (never the browser) because credentials are confidential and IPs are whitelisted |
| **Customs (ICEGATE)** | Bill of entry and shipping bill status as milestones; a duty-paid signal                                                                                                                | Through ULIP's datasets, or the customs broker's system                                                                                                                                                                     | Turns the CUSTOMS_CLEARED milestone from a carrier estimate into a government fact                                                                                                                                                                                                                         |
| **Ports (PCS1x)**     | Container gate-in and gate-out at Indian ports                                                                                                                                          | ULIP, or the port community system                                                                                                                                                                                          | Feeds the demurrage calculation directly, so audit evidence comes from the port and not the carrier                                                                                                                                                                                                        |

One caution: who holds the GSTIN matters. When the OS acts for a client (generating their e-way bill), the client's authorisation should sit with their tenant, and every call should be logged as acting on their behalf. Write that into the client contract before building it.

## Identity, roles, client portal and security

**Identity.** Users sign in with the company's existing login (SSO through Microsoft Entra or Google Workspace, via SAML or OIDC). Client users get magic-link or SSO invites per tenant. Carriers get a lightweight login with limited rights.

**Roles the database enforces**, not just the screen:

| Role                  | Can                                                                        | Enforced by                                                                                                                                 |
|-----------------------|----------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------|
| Control tower analyst | Write milestones, work exceptions, approve escalations                     | Database policy on event types; outbox approvals limited to escalation emails                                                               |
| Procurement           | Tenders, carrier master, rate cards                                        | Write access to master_rate_cards; rate-card versions stamped with who published them                                                       |
| Finance               | Approve invoices, set FX, export payments                                  | Approval function refuses the person who published the rate card in the last 7 days (the separation-of-duties rule moves into the database) |
| Account manager       | Client setup, report packs                                                 | Read access across their own clients only                                                                                                   |
| Client user           | See their own shipments, documents, KPIs and report packs; raise orders    | Row-level security and sync rules on tenant_id; no access to costs unless the contract shows them                                           |
| Carrier user          | Accept or reject tenders, upload POD, update milestones on their own loads | Rows filtered to tenders and legs assigned to that carrier                                                                                  |

**Client portal.** The same browser app with a client "workspace": a filtered Tower, shipment tracking, documents, live report packs, and order intake that feeds slice 2 directly. Because sync rules decide what reaches each browser, there is no separate portal codebase.

**Carrier portal.** One page per tender, reached by a signed link with no login needed. The carrier accepts or declines, gives a vehicle number and driver phone, and uploads the POD. This removes the email round-trip and answers tenders in minutes, which makes autopilot practical with real carriers.

**Security baseline:**

- Private by default. Data never sits behind a public link; sharing is by invitation.

- An audit log of every read of sensitive data (costs, documents), not just every write. The event log already covers writes.

- Secrets (GSP, ULIP, carrier API keys) stay in the edge's vault and never reach a browser.

- India's DPDP Act: driver phone numbers and locations are personal data. Record consent, keep only what's needed, purge on a schedule, and pick a data region in India or one the client contract allows.

- Backups with point-in-time recovery; a quarterly restore test.

## AI layer: from in-tab helpers to supervised agents

Today's AI runs in the user's tab, on the user's own Claude usage, and only when someone clicks. The next step moves agents to the edge, using the Claude API with a company key. The approval model doesn't change: agents propose, a person approves in the browser, the outbox executes.

| Agent           | Trigger                                                        | Proposes                                                                                                               | Value                                           |
|-----------------|----------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------|
| Intake agent    | Every inbound email, document, webhook                         | Mapped events with evidence and a confidence score; posts automatically above a threshold only for whitelisted senders | Manual data entry drops to near zero            |
| Exception agent | Every new exception                                            | Cause, owner and next step; drafts the carrier escalation and the client notice                                        | Time to acknowledge drops from hours to minutes |
| Re-plan agent   | Missed connection, port congestion, e-way bill about to expire | 1–3 alternative routes with cost and ETA change; e-way bill extension                                                  | Turns detection into recovery                   |
| Tender agent    | New load                                                       | Carrier ranking, plus a negotiated counter-offer when a carrier's quote is far from the market                         | Better cover rate on spot freight               |
| Audit agent     | New invoice                                                    | Dispute letters, credit chasing, a short supporting-evidence pack                                                      | Recovery rate goes up                           |
| Client copilot  | A client user's question in the portal                         | Answers drawn only from that client's own data ("Where is PO-KES-123456?")                                             | Fewer "where's my cargo" calls                  |

Guardrails, carried forward and tightened:

- Agents use **tools that write events or outbox items**, never direct database writes. Each tool is limited to what its role allows.

- Content from outside is treated as data. The prompt-injection check already in intake becomes standard for every agent.

- Every agent action records the model, prompt version, inputs and approver.

- Precision and recall are tracked per agent: how often people accept, edit or reject a proposal. An agent is never promoted to auto-post without that evidence.

- **ETA model.** Once 3–6 months of real milestones exist, train gradient-boosted models on delay per lane, carrier and season. Show the predicted ETA with a confidence band, and keep the carried-delay rule as the fallback and the explanation.

## Commercial and finance

A 4PL makes its money on the gap between what it charges the client and what it pays carriers, plus a management fee. The MVP only sees the carrier side. Five additions close that loop.

1.  **Client billing (the sell side).** Contracts per client: a management fee (per shipment, a percentage of spend, or a fixed monthly amount) plus pass-through or marked-up freight. The OS generates client invoices from delivered shipments and approved carrier costs, with an IRN through the GSP, so every shipment shows margin in real time. This is the most valuable missing piece.

2.  **ERP integration.** Approved carrier invoices are posted as AP and client invoices as AR. Payment status comes back as events (INVOICE_PAID). For SAP that means an outbox connector to a BAPI or iDoc interface, or an integration platform. For Tally or Zoho, their REST APIs. Keep the CSV export as the fallback.

3.  **Rate management.** Rate cards gain contract periods, tiered or lane-band rates, fuel indexation (a diesel index, or BAF tables published by carriers), and spot quotes captured from tender replies. Benchmarks against market indices (Drewry or Freightos for ocean, published spot indices for Indian road) show whether each contracted rate is still competitive.

4.  **Emissions reporting.** Calculate CO₂e per shipment leg using the [GLEC Framework, the primary industry guideline for applying ISO 14083](https://itf-oecd.org/sites/default/files/1.4._smart_freight_centre.pdf). Put it in client report packs and in tender ranking as an optional weight. Global clients increasingly ask for their freight emissions (Scope 3) in RFPs. The data model already has mode, distance, weight and carrier, so this is mostly emission factors plus reporting.

5.  **Cost to serve.** Allocate freight, accessorials, warehouse cost and management fee to client, SKU and destination. With the event log, this analysis is a reporting job, not a data project.

Relatedly, track **in-full**: line-level delivered quantities from the POD, warehouse outbound and consignee receipt. That turns the on-time measure into real OTIF, which most client contracts are written against.

## Roadmap and running cost

Four phases, each usable on its own and each ending in a gate that proves real operations work, not just features. The timing assumes two engineers plus you as product owner. Paperwork for ULIP and the GSP starts in phase 1, because their approvals take longest.

![roadmap · 4 phases, each with an exit gate (not to scale)](img/roadmap.png)

roadmap · 4 phases, each with an exit gate (not to scale)

Phase 1 changes no screens; it makes the existing OS trustworthy. Phase 2 is the biggest single jump in value, because the simulator stops being the source of truth.

### Indicative monthly running cost

Rough figures at about 100–500 active shipments and around 15 users. Check current vendor pricing before budgeting.

| Item                                    | Indicative cost / month          | Notes                                                                                 |
|-----------------------------------------|----------------------------------|---------------------------------------------------------------------------------------|
| Postgres, auth, storage, edge functions | ₹2,000–15,000                    | Grows with compute size and storage                                                   |
| Sync engine                             | ₹4,000–25,000                    | Hosted plan; self-hosting is an option                                                |
| Inbound email, messaging                | ₹1,500–8,000                     | Per message; WhatsApp is priced per conversation                                      |
| Claude API for edge agents              | ₹8,000–40,000                    | Depends on documents and emails per day; caching and the fast model tier keep it down |
| Visibility platform                     | Quote, per shipment or container | Usually the largest line; negotiate on volume                                         |
| GSP (e-way bill, e-invoice, GST checks) | Quote, per call or a plan        | Often bundled                                                                         |
| ULIP                                    | Registration and NDA             | Check current terms when registering                                                  |

Infrastructure alone lands around **₹15,000–60,000 a month**. The visibility feed and GSP fees scale with shipments and should be priced into the management fee.

## Risks and decisions to make

### Decisions needed before phase 1

- [ ] **Whose system is this?** A tool for one 4PL (internal use), or a product sold to many 4PLs? This decides tenancy depth, hosting and licensing. The architecture supports both; the contracts and data ownership don't.

- [ ] **Hosting region and data residency.** Supabase cloud in Mumbai or Singapore, or self-hosted on Indian infrastructure for clients who require it.

- [ ] **Build or buy visibility.** One aggregator contract versus direct carrier and ULIP connections. The recommendation is to buy for international modes and build for Indian road (ULIP + FASTag), where aggregators are weakest.

- [ ] **Which GSP**, and whose GSTIN the OS acts under for e-way bills.

- [ ] **ERP target** for AP and AR posting.

### Risks

| Risk                                                             | Likelihood            | Impact                               | Mitigation                                                                                                                    |
|------------------------------------------------------------------|-----------------------|--------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| Using an employer's client data in a personal project            | High if unaddressed   | Severe (confidentiality, employment) | Keep this as a personal prototype on simulated data, or bring it inside the employer's governance before real data touches it |
| Carrier data quality (missing, late, contradictory events)       | Certain               | ETA and SLA noise                    | Fixed source precedence, raw payloads kept, data-gap rules (already built), and carrier scorecards that include data quality  |
| ULIP or GSP access delays (NDA, security audit, IP whitelisting) | Medium                | Phase 3 slips                        | Start paperwork in phase 1; begin with a GSP sandbox                                                                          |
| Sync engine edge cases (conflicts, large tenants)                | Low with an event log | Medium                               | Append-only events avoid most conflicts; cap each user's sync to the tenants they need                                        |
| Agent errors on real money (tenders, disputes)                   | Medium                | Medium                               | Outbox approvals; per-agent precision tracking; spend limits; no auto-send                                                    |
| Vendor lock-in (Supabase, visibility platform)                   | Medium                | Medium                               | Plain Postgres and SQL underneath; the event log as the record; providers sit behind mappers                                  |

## Sources

- [DCSA publishes Track & Trace 3.0.0 (AJOT)](https://www.ajot.com/news/dcsa-publishes-track-trace-3.0.0-expanding-standard-to-cover-iot-and-reefer-visibility)

- [Track & Trace 3.0 member-first availability (Cyprus Shipping News)](https://cyprusshippingnews.com/2026/10/06/dcsa-publishes-track-trace-3-0-0-expanding-standard-to-cover-iot-and-reefer-visibility/)

- [IATA: ONE Record preferred from January 2026](https://www.iata.org/en/pressroom/2026-releases/2026-03-10-01/)

- [Ship24: what ONE Record changes in 2026](https://www.ship24.com/blog/air-cargo-goes-api-first-what-iata-one-record-changes-in-2026)

- [PIB: ULIP connects 46 systems through 142 APIs (July 2026)](https://pib.gov.in/PressReleasePage.aspx?PRID=2282498)

- [PIB: ULIP NDA and security-check process](https://pib.gov.in/PressReleasePage.aspx?PRID=1864095)

- [Vikaspedia: ULIP registrations](https://en.vikaspedia.in/viewcontent/e-governance/online-citizen-services/government-to-business-services-g2b/unified-logistics-interface-platform?lgn=en)

- [Tally: e-way bill API user via GSP](https://help.tallysolutions.com/?p=164515)

- [TaxGuru: e-invoice access reusing e-way bill API credentials](https://taxguru.in/?p=745550)

- [Supabase partner catalog: PowerSync](https://supabase.com/partners/catalog/powersync)

- [PowerSync: offline-first with Supabase](https://www.powersync.com/blog/offline-first-apps-made-simple-supabase-powersync)

- [Smart Freight Centre: GLEC Framework and ISO 14083 (ITF)](https://itf-oecd.org/sites/default/files/1.4._smart_freight_centre.pdf)

Cost figures are indicative estimates, not quotes.
