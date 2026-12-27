# 4PL OS — v1 technical spec

Written 13 Dec 2026, with a "built as" section added per slice. Exported from the Claude Doc on 15 Dec 2026; the doc is the live copy: https://claude.ai/artifact/QKfQjhxRJmuKP7Ggr9x7PN

## Summary

The 4PL OS is an internal, browser-based operating layer for a 4PL team. It is built as one artifact on a shared document database. The foundation is three parts: a canonical multimodal data model, an append-only event log, and a client-side rules engine. Four apps run on that foundation. The first slice is Intake + Control Tower.

| Decision         | Choice                                                                   | Consequence                                                                               |
|------------------|--------------------------------------------------------------------------|-------------------------------------------------------------------------------------------|
| Purpose          | Working MVP for real internal use                                        | Data must persist, be shared and be auditable                                             |
| Data layer       | Shared artifact database (document store with path rules)                | No server: all logic runs in the browser; no inbound webhooks                             |
| Client portal    | Internal-only in v1                                                      | Shippers get exported reports; the portal waits for a real backend                        |
| Modules          | Control Tower, Orchestration & tendering, Freight audit & pay, Analytics | Built in four slices on one model                                                         |
| Modes            | Ocean, air, road FTL/LTL, warehousing, multimodal India + global         | One Leg abstraction covers all modes from day one                                         |
| Intake           | Manual, CSV/Excel, Gmail parsing, AI document extraction, simulator      | All five sources feed one staging inbox                                                   |
| Users            | Control tower, procurement, finance, account managers + admin            | Role workspaces; hard limits only at the platform's four access levels                    |
| Event vocabulary | Internal milestone set, mapped to DCSA / IATA codes underneath           | Simple interface now, ready for carrier integration later                                 |
| AI autonomy      | Agentic, with one-click human approval                                   | AI drafts emails, re-routes and carrier picks; nothing is sent or written without a click |
| Currency         | Multi-currency, INR reporting base                                       | Original amounts kept; FX rates entered by finance, dated                                 |
| UX               | Dense ops shell                                                          | Sidebar apps, Cmd+K, split panes, keyboard-first                                          |

## Architecture

The OS has a kernel and apps. The kernel owns data, events, rules and identity. Apps only read projections and emit commands, and they never write to state directly. This one rule lets each slice ship on its own without reworking the last.

### Platform constraints

| Constraint                                        | Design response                                                                                                                                                                                                            |
|---------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| No server process                                 | Rules engine, matching and projections run in the browser. Every write is idempotent, keyed by a deterministic event ID, so two tabs can't double-apply.                                                                   |
| No background timers                              | SLA deadlines are stored as data (`dueAt`). A breach is computed whenever anyone loads a view, so the result is correct whenever someone looks. A "wake-up" screen on first open lists everything that breached overnight. |
| No inbound webhooks                               | Intake is pull-only: uploads, Gmail through the viewer's connector, AI extraction, manual entry, simulator.                                                                                                                |
| Documents are size-capped                         | One document per event and per entity. Never a growing array. Line items get their own sub-collection.                                                                                                                     |
| Rules are per path and per person, not per tenant | Internal-only v1. Client data is separated by `clientId` for filtering, not for security.                                                                                                                                  |
| Last write wins on a whole document               | Entity snapshots are projections rebuilt from events. People edit by appending events, never by overwriting snapshots. That removes edit conflicts by design.                                                              |
| Shared data is untrusted                          | Every value is rendered as text. Commands are re-validated by the reducer before their events are accepted.                                                                                                                |

### Kernel services (client-side modules)

1.  **Store adapter.** A thin wrapper over the database: typed collections, subscriptions, a write queue (one write per document at a time), offline cache awareness.

2.  **Event log.** Append, query by aggregate, replay. Each event carries `seq`, `aggregateId`, `type`, `payload`, `source`, `actor`, `occurredAt`, `recordedAt` and `causationId`.

3.  **Projector.** Pure reducers fold events into entity snapshots, which are cached as projection documents. A version stamp lets any client detect a stale projection and rebuild it.

4.  **Rules engine.** Declarative JSON rules (`when` → `then`), versioned and stored in the database. These cover SLA profiles, exception triggers, carrier selection and invoice tolerances. Every decision records which rule version fired.

5.  **Command bus.** UI → command → validate → events. One place for permission checks and audit.

6.  **Identity.** The platform user ID, plus an app-level role profile stored in the database.

7.  **AI gateway.** One wrapper around the page's Claude calls and connector calls. It enforces prompt templates, confidence scoring, approval gates and an action log.

## Canonical data model

Every mode reduces to one chain: **Order → Shipment → Leg → Event**. A Leg is one movement or stay with a single responsible party. An ocean leg, a road drayage leg and a warehouse dwell are all Legs, with a `mode` field and a mode-specific `details` block. A multimodal door-to-door move is just a Shipment with ordered Legs.

| Entity    | Key fields                                                                                                                                                      | Notes                                                                                                                          |
|-----------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------|
| Client    | id, name, sla_profile_id, reporting_ccy (INR default), contacts                                                                                                 | Shipper the 4PL serves                                                                                                         |
| Party     | id, kind (carrier / forwarder / 3PL / customs broker / consignee), scac / iata / gstin, scorecard ref                                                           | One master for every counterparty                                                                                              |
| Location  | id, unlocode / iata / pincode, type (port / airport / DC / plant / customer), geo, tz                                                                           | UN/LOCODE + IATA + India pincode in one table                                                                                  |
| Order     | id, client_id, po_refs\[\], incoterm, ready_date, required_date, lines (sub-collection)                                                                         | Demand from the client                                                                                                         |
| Shipment  | id, client_id, order_ids\[\], mode_summary, origin, destination, planned / actual / predicted ETA, status, refs (HBL, MBL, AWB, LR, e-way bill, container nos.) | Unit tracked and billed                                                                                                        |
| Leg       | id, shipment_id, seq, mode (ocean / air / road / rail / warehouse), party_id, from / to location, planned / actual times, details{}                             | Ocean: vessel, voyage, containers. Air: flight, AWB. Road: vehicle, driver, LR, e-way bill. Warehouse: site, in / out, pallets |
| Event     | id, aggregate, type, milestone_code, std_code (DCSA / IATA), at, location_id, source, confidence, actor, raw_ref                                                | Immutable; the source of truth                                                                                                 |
| Exception | id, shipment_id, type, severity, sla_due_at, owner, state (open / ack / resolved), resolution_code                                                              | Projection driven by rules plus manual raising                                                                                 |
| RateCard  | id, party_id, lane, mode, basis (per container / kg / km / trip / pallet-day), charges\[\], valid_from / to, ccy                                                | Versioned; never edited, only superseded                                                                                       |
| Tender    | id, shipment_id or leg_id, party_id, offered_rate, state (sent / accepted / rejected / expired), expires_at                                                     | One per carrier offer                                                                                                          |
| Invoice   | id, party_id, number, ccy, lines (sub-collection), match_state, variance_inr                                                                                    | Lines link to shipment + charge code                                                                                           |
| FxRate    | date, ccy, rate_to_inr, entered_by                                                                                                                              | Dated; every INR figure records which rate it used                                                                             |
| Document  | id, kind (BL / AWB / POD / CI / PL / invoice), asset_url, extracted{}, linked_ids\[\]                                                                           | Uploaded file plus AI extraction                                                                                               |

### Database layout

``` csv
path,holds,write level
events/{eventId},one immutable event,interact (append only by convention)
shipments/{id},projected snapshot,interact
shipments/{id}/legs/{legId},projected leg,interact
exceptions/{id},projected exception,interact
master/parties/{id},carrier and partner master,admin
master/locations/{id},location reference,admin
config/rules/{ruleId},versioned rule,admin
config/sla_profiles/{id},SLA definitions per client and mode,admin
finance/rate_cards/{id},contracted rates,admin
finance/invoices/{id},invoice header,interact
finance/invoices/{id}/lines/{lineId},invoice line,interact
finance/fx/{date_ccy},FX rate,admin
staging/{itemId},unvalidated intake item,interact
ai_actions/{id},proposed and executed AI actions,interact
profiles/{userId},app role and workspace prefs,admin
data/users/{id}/...,private drafts and saved views,owner only
```

IDs are deterministic where possible. For example, `evt_<source>_<hash(raw)>` means re-importing the same CSV or email can never create duplicate events.

## Event log, milestones and SLA clocks

State is never edited. It is derived by replaying events. Each event has a **classifier**, borrowed from DCSA: `PLN` (planned), `EST` (estimated) or `ACT` (actual). This one field powers ETA drift, plan-versus-actual reporting and "what did we know when" audits.

### Internal milestone set, mapped to standards

The standard codes below are a starting map from working knowledge. Check them against the current DCSA Track & Trace and IATA Cargo-IMP / ONE Record specs before carrier integration.

| Internal milestone               | Applies to            | Ocean (DCSA)                      | Air (IATA status)            |
|----------------------------------|-----------------------|-----------------------------------|------------------------------|
| Booked                           | all                   | Shipment event CONF               | BKD                          |
| Cargo ready / picked up          | all                   | Equipment GTOT (empty out) / STUF | —                            |
| Received at origin hub           | ocean, air, warehouse | Equipment GTIN                    | RCS                          |
| Loaded                           | ocean, air, road      | Equipment LOAD                    | MAN                          |
| Departed                         | ocean, air, road      | Transport DEPA                    | DEP                          |
| Transshipment arrived / departed | ocean, air            | Transport ARRI / DEPA at T/S port | ARR / DEP at transit station |
| Arrived at destination           | ocean, air, road      | Transport ARRI                    | ARR / RCF                    |
| Discharged / unloaded            | ocean, air            | Equipment DISC                    | RCF                          |
| Customs cleared                  | ocean, air            | Shipment event (customs)          | — (local customs feed)       |
| Available for delivery           | ocean, air            | Equipment GTOT (full out)         | NFD                          |
| Out for delivery                 | road                  | —                                 | —                            |
| Delivered (POD)                  | all                   | —                                 | DLV                          |
| Warehouse in / out               | warehouse             | —                                 | —                            |
| Empty returned                   | ocean                 | Equipment GTIN (empty in)         | —                            |

India road legs also carry e-way bill generated, extended and expired as reference events. These matter for exceptions because an expiring e-way bill strands a truck.

### SLA clocks without timers

1.  An **SLA profile** (per client × mode × lane) defines targets. Examples: departure within 2 days of cargo ready, POD uploaded within 24 h of delivery, exception acknowledged within 4 h.

2.  When the triggering event is recorded, the rules engine writes `dueAt` onto a clock record.

3.  Any client that renders a view evaluates `now > dueAt && !satisfied` and shows the breach. The first viewer to see an unrecorded breach writes a `SLA_BREACHED` event, with a deterministic ID so it can only be written once.

4.  Business calendars (Indian public holidays, weekend rules per country) live in config. Clocks can then run in business hours where a contract says so.

## Intake pipeline

All five sources write to `staging/`. Nothing reaches the event log until a person, or a rule they approved, validates it. Every event keeps its `source` and a `raw_ref` back to the original row, email or file.

| Source                 | Mechanism                                                                                                                                                 | Lands as                                 | Validation                                                                               |
|------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------|------------------------------------------------------------------------------------------|
| Manual entry           | Forms per entity; keyboard-first quick-add (`n s` = new shipment)                                                                                         | Command, straight to events              | Form schema                                                                              |
| CSV / Excel            | Parse in browser (SheetJS); saved column-mapping templates per carrier or client                                                                          | One staging item per row                 | Mapping preview, row-level errors, dedupe by deterministic ID                            |
| Gmail                  | The viewer's Gmail connector: search saved queries (carrier domains, "ETA", "arrival notice", "invoice")                                                  | Email + candidate events                 | AI extracts refs and milestones; matched to shipments by HBL / MBL / AWB / container no. |
| AI document extraction | Upload BL, AWB, POD, invoice PDF or photo; Claude returns typed JSON per document kind                                                                    | Document + extracted fields + confidence | Side-by-side confirm screen; low-confidence fields highlighted                           |
| Simulator              | Seeded generator: lanes, carriers, transit-time distributions, disruption injection (port congestion, missed connection, customs hold, e-way bill expiry) | Events tagged `source: sim`              | Kept in a separate namespace; one toggle hides all simulated data                        |

### Matching

A staging item is matched to a shipment using its references, in this order: container number, then MBL / AWB, then HBL, then client PO, then fuzzy match (party + lane + date window). Unmatched items go to a **Match queue** in the Control Tower. They're never dropped.

### Privacy note on Gmail

Connector calls run with the viewing user's own credentials, so each analyst can only import from their own inbox. Only the extracted events and a short snippet are stored. The full email body is not.

## Modules

### Control Tower (slice 1)

- **Shipment grid.** Virtualised table of every active shipment. Saved filters by client, mode, lane, status and risk. Columns include planned / predicted / actual ETA and drift in hours.

- **Map.** Legs drawn as arcs (ocean / air) or lines (road), coloured by risk. Lazily loaded vector tiles; positions come from the last ACT event location. No live AIS in v1.

- **Exception queue.** Sorted by `sla_due_at`, then severity. Actions: acknowledge, assign, comment, resolve with a reason code, ask AI to draft an escalation.

- **Shipment detail.** A timeline of every event (PLN / EST / ACT layered), legs, documents, invoices and an audit trail. A "replay" slider shows the shipment as it was known at any past moment.

- **Exception rules (v1 set).** ETA drift over a threshold per mode. A milestone overdue against its PLN. No event for N hours on an active road leg. Customs hold. E-way bill expires before planned delivery. Missing POD 24 h after delivery. Tender unaccepted by `expires_at`.

- **ETA prediction v1.** Planned transit plus the median historical delay for that lane and carrier, recomputed from the log. It's simple and explainable. Replace it with a model only once there's enough history.

### Order orchestration & tendering (slice 2)

- Order intake (manual or CSV), then shipment planning: split or consolidate orders, choose a route template, generate legs.

- **Carrier selection.** The rules engine ranks eligible parties on a score: contracted rate, scorecard (on-time %, tender acceptance %, claims), capacity flags. Every factor is shown, so the choice can be explained.

- **Tender waterfall.** Offer to the primary carrier, wait for the timeout, then cascade. Tenders go out by email through the Gmail connector (AI-drafted, sent after one click). Replies are parsed back into Tender events.

- Load building for FTL/LTL by weight and volume. A simple greedy fill is enough for v1.

### Freight audit & pay (slice 3)

- **Rate cards.** Versioned, with lane matching (origin and destination at country, port or pincode zone level) and charge codes (base freight, BAF, THC, DO, detention, demurrage, fuel surcharge, GST).

- **Three-way match.** Invoice line vs contracted rate vs shipment actuals. For example, detention days are computed from the GTOT and GTIN events, not taken from the carrier's word.

- **Tolerances** per charge code (absolute and %). Within tolerance: auto-approve proposal. Outside: dispute workflow with an AI-drafted dispute email showing the evidence.

- **Accruals.** Delivered but uninvoiced shipments are accrued at the contracted rate. Reported monthly in INR at the dated FX rate.

- **Export** of approved invoices to CSV in a format finance can load into its ERP. There's no ERP integration in v1.

### Analytics (slice 4)

- KPIs: OTIF, on-time departure / arrival by mode, transit-time variance, exception rate and time to resolve, cost per kg / TEU / km in INR, invoice variance recovered, tender acceptance.

- Carrier scorecards fed back into carrier selection, which closes the loop.

- Client report packs exported as PDF or XLSX per client. This is the v1 replacement for the client portal.

## Roles and permissions

The platform enforces only four levels: view, interact, admin and owner. App roles sit on top of them. Role checks in the app shape the interface and the command bus, but anyone at `interact` could technically write any interact-level path. For a trusted internal team that's acceptable. It is the main security reason to move to a real backend before external users arrive.

| App role                      | Platform level                    | Default workspace     | Can do                                                                  | Cannot do                           |
|-------------------------------|-----------------------------------|-----------------------|-------------------------------------------------------------------------|-------------------------------------|
| Control tower analyst         | interact                          | Exception queue + map | Validate intake, record events, work exceptions, approve AI escalations | Edit rate cards, rules, master data |
| Procurement / carrier manager | interact (+ admin for rate cards) | Carriers + tenders    | Tenders, carrier master, scorecards, rate cards                         | Approve invoices                    |
| Finance / freight audit       | interact (+ admin for FX)         | Invoice match queue   | Match, dispute, approve, accrue, enter FX                               | Change rate cards                   |
| Account manager               | interact                          | Client overview       | Client setup requests, report packs, SLA review                         | Change rules directly               |
| Admin                         | admin / owner                     | Settings              | Rules, SLA profiles, users and roles, master data                       | —                                   |

Separation of duties is enforced in the command bus. The person who loads a rate card cannot approve an invoice matched against it in the same week, and the approver is recorded on the event. Config paths (`config/`, `master/`, `finance/rate_cards/`, `finance/fx/`) need `admin` at the database level. That is the one place the platform can enforce it on its own.

## Agentic AI layer

The AI acts, but only through proposals. Each proposal is an `ai_actions/` document with an intent, the evidence it used, a proposed set of commands or an outbound message, and a confidence score. A human approves, edits or rejects it with one click. Only after approval does the command bus execute it. Every action records who approved it, which model call produced it, and the prompt template version.

| Agent               | Trigger                                          | Proposes                                                                           | Executes on approval                                |
|---------------------|--------------------------------------------------|------------------------------------------------------------------------------------|-----------------------------------------------------|
| Intake extractor    | New staging item (email, PDF, CSV row)           | Typed fields, matched shipment, events                                             | Writes the events                                   |
| Exception triage    | New exception                                    | Root-cause guess, severity, owner, next step                                       | Assigns + comments                                  |
| Escalation writer   | Exception past half its SLA                      | Email to carrier or forwarder citing refs and timeline                             | Sends via the approver's Gmail; logs the message ID |
| Re-route planner    | Missed connection, port congestion, customs hold | 1–3 alternative leg plans with cost (INR) and ETA delta                            | Creates a re-plan; cancels or adds legs             |
| Carrier recommender | New tender                                       | Ranked carriers with reasons                                                       | Starts the tender waterfall                         |
| Dispute drafter     | Invoice line out of tolerance                    | Dispute email with contract clause + event evidence                                | Sends + sets the line to disputed                   |
| Ops copilot (Cmd+K) | Natural-language question                        | Answer from projections (e.g. "which Nhava Sheva arrivals this week are at risk?") | Read-only                                           |

### Guardrails

- **No unattended sends.** Outbound email always needs a named human click, because there is no server to run unattended anyway.

- **Spend and blast limits.** At most N outbound messages per approver per hour. Re-routes above an INR threshold need a second approver.

- **Untrusted inputs.** Email and PDF content goes into the prompt as data, with instructions to treat it as data. Extracted values are validated against schemas before they can become commands. Carrier emails could contain injected instructions.

- **Explainability.** Every proposal shows its evidence (the events, emails and rate lines it used) with links.

- **Kill switch.** Admin can turn off any agent from `config/agents`.

## UX shell

The shell is a dense, keyboard-first operations console. The reference points are a trading terminal and Linear, not a SaaS marketing dashboard.

- **Layout.** A narrow app rail on the left (Tower, Orders, Tenders, Audit, Analytics, Intake, Settings). The main pane holds a table or map. A right-hand detail drawer opens without losing the list's context. Panes are resizable, and the layout is saved per user.

- **Command palette (Cmd+K).** Jump to any shipment by any reference, run any command ("assign to me", "raise exception", "new tender"), or ask the copilot.

- **Keyboard.** `j / k` to move through a list, `e` to acknowledge an exception, `a` to assign, `g t` to go to the Tower, `?` for the cheat sheet.

- **Density.** 28 px rows, tabular figures, monospace for references (container nos., AWBs), and relative times with exact times on hover in the viewer's time zone and the location's local time.

- **Visual direction.** Neutral graphite and paper surfaces, with one signal colour for risk (amber, then red) and one for AI proposals. No gradients and no pill-shaped everything. The type pairing is IBM Plex Sans for the interface and IBM Plex Mono for references. Light and dark themes.

- **Stack.** React 18 + TypeScript + Tailwind + shadcn/ui, bundled into one artifact. TanStack Table + Virtual for 10k-row grids, MapLibre for the map, Recharts for analytics, SheetJS for Excel, and Zustand for UI state. Database subscriptions feed a normalised store.

## Build plan

The work ships in five slices. A slice starts only when the one before it passes its exit gate.

<figure data-embed="node/fa9f7d06-e58e">

<figcaption>build plan · 5 slices, each with an exit gate</figcaption>
</figure>

Slice 0 has no user-facing value on its own. It exists so that slices 1–4 never need rework.

### Build order inside slices 0–1

1.  Scaffold the shell (rail, panes, Cmd+K, themes) and declare the database, user and connector capabilities.

2.  Kernel: store adapter, event schema, reducers, projector with version stamps, command bus.

3.  Simulator with disruption injection. Seed it after publishing, never on page load.

4.  Shipment grid and detail timeline with PLN / EST / ACT layers and replay.

5.  Rules engine, exception rules v1, SLA clocks, wake-up screen.

6.  Intake: CSV / Excel mapper, then AI document extraction, then Gmail import, all through staging and the match queue.

7.  Map view and ETA prediction v1.

8.  Escalation writer agent with the approval flow and action log.

### What the first build changed (13 Dec 2026)

The shared database caps each artifact at 25,000 documents. Its queries scan whole collections, which works up to low thousands of documents. Four design changes follow from that:

- **Batch documents.** A seed or an import writes one document holding many events. Each event still has its own deterministic ID, and the projector de-duplicates by event ID.

- **Compaction.** A finished shipment (delivered over 3 days ago, POD in, nothing open) is folded into one `archive/{shipmentId}` document, and its event documents are deleted. The history is kept, and the document count stays flat over time.

- **Telemetry is state, not events.** GPS pings overwrite one `telemetry/{shipmentId}` document per truck, so live pings don't spend the document budget.

- **Projections and SLA breaches are computed in memory.** At about 100 active shipments, rebuilding every projection in the browser takes milliseconds. Breaches are derived and never written, because the platform forbids writes driven by timers. Cached projection documents come back if volume grows past a few thousand events.

Benchmarked SLA defaults are in the app under Sim & data. Carrier feed formats are modelled as DCSA T&T 2.2 (ocean), IATA Cargo-IMP FSU (air), and CSV or email (road and warehouse).

### Slice 1 intake as built (13 Dec 2026)

- **Staging inbox.** One `staging/{id}` document per import. A person reviews it row by row: include or skip, match an unmatched row to a shipment, then post. Posted events get the ID `evt_<source>_<stagingId>_<row>`, so posting the same item twice can't duplicate anything.

- **Files.** CSV and Excel. DCSA T&T, IATA FSU and Indian transporter sheets are detected from their headers, and any other format is mapped column by column once. Times without an offset are read as local time at the event's location, and impossible dates are rejected.

- **Documents and email.** Claude reads text PDFs, scans, photos, Gmail threads (through the viewer's own connector) and pasted text. It returns schema-checked JSON with a short quoted piece of evidence for each event. Rows under 60% confidence arrive unticked. Instructions hidden in the content are ignored and flagged. Only extracted fields and a snippet are stored.

- **Escalation writer.** Claude drafts the email, a person edits and approves it, and it is saved as a Gmail draft to send from Gmail, or copied. The OS never sends email itself. Each approval is logged as an `AI_DRAFT` event that records the prompt version.

- **Manual milestones.** An analyst can record an actual time against any due milestone from the shipment drawer. It is entered in the location's local time.

### Slice 2 orders and tendering as built (13 Dec 2026)

- **New event types.** Orders, loads and tenders are events in the same log: `ORDER_CREATED`, `LOAD_PLANNED`, `TENDER_SENT`, `TENDER_RESPONSE`, `TENDER_WITHDRAWN` and `LOAD_BOOKED`. Booking emits a `SHIPMENT_CREATED`, so the Control Tower picks the shipment up with no extra wiring.

- **Load building.** The planner picks the fewest units that fit the cargo: 20GP, 40GP or 40HC for ocean; Tata 407, 20 ft SXL or 32 ft MXL in India; a 13.6 m trailer in Europe and the US; air chargeable weight at 167 kg per cbm. It shows volume and weight utilisation, and what consolidating orders saves compared with moving them separately.

- **Carrier ranking.** Each carrier gets a score made of cost (50%), on-time rate (30%) and acceptance rate (20%). The weights can be changed per load. On-time and acceptance come from the event log, smoothed towards a neutral starting value so a carrier with little history isn't judged on one or two results.

- **Tender waterfall.** Each tender has a reply window: road 2 hours, air 4, ocean 24, warehouse 12. Expiry is worked out from the stored deadline, never by a timer. Autopilot moves to the next carrier on a decline or expiry, and books when every leg is covered. Its tender IDs are fixed, so two open tabs can't send the same tender twice.

- **Carrier channel.** Tender emails are saved as Gmail drafts for a person to send. Pasted replies are read by Claude and sorted into accept, decline or unclear, with any counter-rate. A person records the result.

- **Sample data.** Rates and exchange rates (USD at ₹84.5, EUR at ₹91.2) are sample values until freight audit (slice 3) brings in real rate cards and FX entered by finance.

### Slice 3 freight audit as built (13 Dec 2026)

- **New event types.** `RATECARD_PUBLISHED` (versioned; an edit is a new version), `FX_RATE_SET`, `INVOICE_RECEIVED`, `INVOICE_LINE_OVERRIDE`, `INVOICE_DISPUTED`, `DISPUTE_SETTLED`, `INVOICE_APPROVED` and `INVOICE_EXPORTED`. Finance's latest FX entry overrides the sample rates everywhere money is converted, including tender rankings.

- **What each leg should cost.** A leg booked through a tender should cost the accepted all-in rate, so fuel, terminal handling, delivery order or documentation lines are flagged as already included. Any other leg is checked against its carrier-and-lane rate card. Demurrage (discharge to gate-out) and airport storage (arrival to release) are calculated from our own milestones, after the free time on the card, never taken from the invoice.

- **Line checks.** Each line is matched to a shipment by container, BL, AWB, LR or PO number, and must belong to the carrier that billed it. Tolerance is the larger of a percentage or a fixed rupee amount for each charge type (base 2% or ₹500). Duplicates are caught by invoice number and by the same shipment, leg and charge billed twice. GST is passed through and not checked.

- **Holds.** An invoice is held if it bills before the leg is delivered, or before proof of delivery has arrived.

- **Workflow.** Clean invoices can be approved in bulk. Flagged lines are disputed, with a letter (optionally rewritten by Claude) saved as a Gmail draft. A dispute settles when the credit note arrives, or when the carrier is shown to be right. Approved invoices go out as a CSV payment export that someone copies into the ERP.

- **Separation of duties.** If someone edits a rate card, they can't approve invoices checked against that card for 7 days. Rate cards created from market data count as published by System.

- **Accruals.** Every leg that has started and has no approved invoice is accrued at its expected cost. Accruals are grouped by month and by carrier, and legs delivered more than 10 days ago with no invoice are listed for chasing.

### Slice 4 analytics as built (13 Dec 2026)

- **One source of numbers.** Every figure comes from the same projections the other apps use. A single filter row (date range, client, mode) controls the whole page. Archived (compacted) shipments still count, so compaction never erases history.

- **On-time definition.** A shipment is on time if it is delivered within its mode's grace period (ocean 24 h, air 6 h, road 4 h). For shipments booked from orders, it must arrive by the order's required date instead. In-full isn't tracked yet, so the measure is labelled on-time rather than OTIF.

- **Charts.**

  - Weekly on-time rate, with deliveries per week (on time versus late) in a separate chart rather than on a second axis.

  - Delivery against plan by lane: median, with a bar for the middle half of shipments.

  - Carrier on-time trend for each carrier.

  - Unit cost by mode: per TEU, per chargeable kg, per km, per pallet.

  - Exceptions by rule.

  - Every chart has a hover readout and a table view.

- **Client report pack.** Built from the dashboard numbers: headline measures, lanes, weekly trend, late deliveries with their recorded cause, carriers, and shipments in transit. Claude can add an optional executive summary using only those facts. The pack is created as a new Claude Doc in the viewer's own Docs, or copied as Markdown. It stands in for the client portal until there is a real backend.

- **History backfill.** The simulator can add about 150 shipments delivered over the past 60 days, so trends have enough data to read.

## Risks, open questions and graduation path

### Risks

| Risk                                                                 | Impact                                                     | Mitigation                                                                                                   |
|----------------------------------------------------------------------|------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------|
| Real client shipment and invoice data stored in an artifact database | Could breach an employer's or client's data-handling rules | Confirm with IT / InfoSec before loading real data; run on simulator data until cleared                      |
| App roles not enforced by the database                               | An `interact` user could bypass the interface              | Small trusted team; command-bus audit of every write; graduate before scaling                                |
| Breaches only noticed when someone opens the page                    | A late reaction to overnight breaches                      | Wake-up screen; shift handover view; an optional scheduled Claude run that opens the page and sends a digest |
| Projection drift between clients on different code versions          | Inconsistent views                                         | Versioned reducers; a projection stamped with its reducer version is rebuilt on mismatch                     |
| AI extraction errors                                                 | Wrong milestones, wrong invoice approvals                  | Confidence thresholds, confirm screens, evidence links, schema validation                                    |
| Volume growth                                                        | Query and document limits                                  | Archive delivered shipments older than 90 days to a cold collection; paginate everything                     |

### Open questions

- Expected volume: active shipments and events per day? This sets pagination and archive thresholds. - Say about a hundred

- SLA targets per pilot client and mode (the actual numbers). - use benchmarked or made up numbers here

- Which 3–5 carriers / forwarders first? Their CSV and email formats become the first mapping templates. - whichever ones you can find formats for

- Is GST treated as a pass-through or a variance-checked line in freight audit? - pass-through

- Who signs off on using real data in this environment? - No sign off required.

### Graduation path

The kernel is designed to be portable. When external users, true tenant isolation or server-side automation are needed:

1.  Move the event log and projections to Postgres (Supabase). Event-sourced data migrates as a straight replay.

2.  Enforce tenants with row-level security on `client_id`, and launch the client portal.

3.  Move the rules engine and SLA clocks to scheduled jobs (edge functions or cron). Add carrier webhooks and API pulls (DCSA T&T, airline APIs, GPS / telematics for road).

4.  Keep the same React shell and command bus. Only the store adapter changes.

## Built as: slice 5, Evolution (self-modifying code)

The OS now writes, tests, ships, watches and rolls back its own code. This is a test-stage capability, meant to be cut off before customer release.

- **What it rewrites.** It rewrites five kinds of module. The newest is the **customs clearance predictor** (`predictClearanceH`, #844): hours from arrival to clearance, asked once per shipment when its arrival is reported, scored by mean error in hours, and held to the same gate and the same limits on Live. It only informs the "At customs now" list on the Evolution screen: it does not move predicted delivery or raise exceptions. The **ETA predictor** (`predictDelayH`) and the **early-warning rule** (`warn`) are the main ones. It also writes **file importers** (`detect` + `mapRow`) when you teach it a new carrier format in Intake, and **analytics views** (`view`) from plain-English questions in Analytics → Generated views.

- **How a change is judged.** The OS replays up to 160 delivered shipments from the event log, using the facts exactly as they were known partway through each journey. Training and test sets are split by time: the oldest 60% are shown to Claude and the newest 40% are held back. ETA modules are scored by mean error in hours, asked once per shipment at a moment fixed by the plan (10% to 95% of the planned journey; until #838 it was the midpoint of the actual journey, which gave the answer away). Rule modules are scored by F1 for catching late deliveries, across up to 12 snapshots per journey, all before planned delivery.

- **Gate.** New code must beat the live module by a margin. The margin starts at 3% and rises when past backtests have overpromised, measured as the median ratio of live improvement to backtest improvement. Code with runtime errors on more than 2% of cases fails. People can ship only versions that passed.

- **Two limits on Live** (#908, decided by the owner on 22 December 2026). Versions are shared by both workspaces, but Live runs an ETA predictor or a warning rule only if it passed the held-out test and the final check on the team's own deliveries; passing on a simulated world or on practice shipments is not enough. Practice shipments cannot roll back what runs in Live: an automatic rollback counts there only when it was judged on real deliveries. A person can take a version out from either workspace. A rollback in Live goes to the nearest earlier version that has run in Live, or to the built-in one.

- **Supervisor.** Every promoted module is checked again after 6 new deliveries. If it is more than 2% worse there than the version it replaced, it is rolled back automatically, and that version goes live again.

- **Recursive meta-loop.** After every 4 attempts, Claude rewrites the improvement strategy, the instructions it follows when writing code, using what passed and what failed. If a new strategy has a lower pass rate than its parent, the OS reverts to the parent.

- **Autonomous mode.** This is off by default and stored per browser. While the tab is open, it alternates ETA and rule rewrites every 3 minutes, auto-ships winners, and is capped at 12 cycles per session (+12 on demand).

- **Sandbox.** Each module runs in a blob Web Worker. fetch, XHR, WebSocket, IndexedDB, caches, navigator, nested workers and importScripts are removed. The page's content policy still applies, there is a 2–8 s time limit, and the worker is terminated after each run. Inputs and outputs are plain JSON. Modules never touch the database, Gmail or money.

- **Frozen (not evolvable).** The test bench, the sandbox, the event log and the approval gates.

- **Live effect.** A promoted ETA module overrides predicted ETA and drift on every live shipment, so it feeds the ETA-drift exceptions too. The shipped estimate is kept as `builtinEta`. A promoted rule raises `EVOLVED` exceptions with normal SLA clocks.

- **Events.** MODULE_PROPOSED, MODULE_EVALUATED, MODULE_PROMOTED, MODULE_REJECTED, MODULE_ROLLED_BACK, WATCH_CLOSED, STRATEGY_PROPOSED, STRATEGY_ADOPTED, SHADOW_PREDICTED (arrivals a waiting version predicted, before the outcome) and LIVE_CHECKED (each later look at the live version). All are append-only, so the full lineage of every line of self-written code can be audited.

- **Cut-off for sale.** Turn off autonomous mode, freeze the current live modules as the shipped versions, and remove or hide the Evolution route. Alternatively, keep it as a premium "adaptive" tier with human approval only.

## Built as: slice 5b, simulated worlds for evolution

- **One world model.** A single model of hidden physics (`kernel/world.ts`) now drives both the live simulator and the training worlds. It covers port congestion that builds and clears, monsoon, Diwali and Chinese New Year, peak season, port strikes, storms, customs outages, month-end customs rushes, airport capacity crunches, Sunday effects, client document quality, carrier reliability, carrier ETA honesty, and one carrier that gets worse over the last four months. It is a pure function of seed, place and time, so shipments passing the same port at the same time feel the same congestion. Calibrated late rates are about 30% for ocean, 23% for air and 30% for road.

- **Training worlds.** These hold 90 days to 2 years of operations, roughly 2,300 to 22,000 shipments, simulated in memory in a few seconds and never written to the shared database. Settings are seed, volatility (calm, normal, chaotic) and switches for each season or shock type. Seed 2026 is the live world's own past.

- **New network features.** For each remaining step, `route[]` carries the mean delay other shipments picked up at that exact place and step over the last 7 days. `carrierRecent14d` gives the carrier's recent added delay. `month` and `dayOfYear` are included too. All are leakage-free: an observation counts only after it would have been reported.

- **Bench scale.** Up to 3,000 held-out shipments test the ETA predictor and 1,500 test the rule. Trailing history is memoised per day, so a 9,000-shipment world replays in about 3 seconds.

- **Statistical gate.** With large data, new code must win by 1% (3% on small data, both scaled by trust) and be better with 95% confidence. For ETA this is a paired test on per-shipment errors; for rules it is a bootstrap on F1.

- **Tournament rounds.** Claude writes 1, 3 or 5 competing versions per round. All are tested, and only the best passing version can ship. Autonomous mode can run every 1, 3 or 10 minutes, and the strategy is rewritten every 8 attempts.

- **Live checks** still run on live history only, so a module that wins on a simulated world must also hold up on real deliveries.

## Built as: slice 6, Globe and disruption radar

- **Network panel** (`kernel/panel.ts`). About 3,600 simulated journeys from the wider network, covering the last 120 days at 30 a day, run under the same world model as the live simulator. Journeys have stable identities, so every viewer sees the same network. The panel is held in memory only and rebuilt every 20 minutes, or every minute while a triggered event is fresh.

- **Radar** (`kernel/radar.ts`). For every place and step (berthing, sailing, customs, air uplift, road delivery) it compares shipments due in a sliding 3-day arrival window, from 4 days back to 6 days ahead, with that place's own normal over the previous 45 days.

  - *Evidence used:* actual milestones, carriers' revised estimates, and silence (a shipment that is ready, overdue and unreported counts as at least that late). Each item counts only from the moment it was reported.

  - *Adjustments:* each carrier's usual performance and the Sunday effect are removed first. Medians are used so one past disruption does not become the new normal.

  - *Alert rule:* the jump must exceed a per-kind level (16 h port, 10 h customs, 4 h air, 3 h road), with z of at least 4 and at least 3 shipments individually late. Rolled sailings are counted with a binomial test instead of averaged.

  - *Carriers:* each carrier is compared with its peers on the same lanes over 30 days.

  - *Grouping:* three or more road corridors slowing in one country merge into one incident.

- **Blast radius.** For each incident: the tracked shipments still due through it, when they reach it, expected extra hours (fading with distance in time), whether the carrier has already revised its estimate, and whether the shipment would go late.

- **Early warnings.** A shipment that is on time today but would go late, and has no carrier advisory, gets a `RADAR` exception with normal SLA clocks. Its first-seen time is stored once as a `RADAR_RAISED` event.

- **Triggered events.** `WORLD_EVENT` and `WORLD_EVENT_ENDED` add a port strike, storm, customs outage or air capacity crunch to the live simulated world from the moment of triggering. Carriers revise arrivals due in the next 5 days within about 15 minutes. Nothing tells the radar; it has to find the event.

- **Answer key.** Because the world is simulated, each incident shows what the hidden world is really doing. A 60-day day-by-day replay scores the radar: events caught, time to catch, and share of alarm-days that were real.

- **Globe** (`ui/Globe.tsx`, three.js). A dotted-land globe with day and night, real sea lanes (Malacca, Suez, Gibraltar, Hormuz), air arcs, the network as moving lights, tracked shipments coloured by status with trails, columns showing delay being added at each place, and pulsing rings on incidents. It has a 14-day replay in which the radar is recomputed as of each moment, and click-through to shipments.

- **AI.** An incident brief is drafted by Claude from the evidence only.

- **Fix.** Excel (.xlsx) import was a separate code chunk that was never included in the published page; it is now bundled.

## Built as: slice 7, digital twin and the production path

### Digital twin (`kernel/twin.ts`, Twin app)

- **Learned, not told.** The twin never reads the simulator's hidden rules. From reported milestones in the last 28 days it learns:

  - the hours each place and step adds, per carrier where there is enough history;

  - Sunday effects on the road and month-end effects at customs;

  - how far actual times land from each carrier's last estimate;

  - how much of an incoming delay handover slack absorbs (a fitted slope, about 30% in this world).

  Where the last 10 days hold enough evidence they are used alone, so the model follows current conditions.

- **Futures.** Each live shipment is simulated forward 400 times from where it stands. An unreported step followed by a reported one is treated as a data gap, not as something still to come. Incidents the radar has open raise the delay at that place, fading over 7 days.

- **What-if.** A scenario (port strike, storm, customs outage or air capacity crunch, with place, start, duration and severity) is added to the same 400 futures using the same random draws, so the difference between the two sets is the scenario alone.

- **Outputs.** Late-delivery counts with and without the event, expected late deliveries per client, late-days and cost exposure (cost per late day is an editable assumption: ₹18,000 standard, ₹45,000 premium), and per-shipment late chance, most likely delivery date and a 1-in-10 slip date.

- **Scored against outcomes.** The twin is rerun as of 10 and 21 days ago on network journeys that were still on time then, and compared with how they turned out. Only shipments whose outcome is certain by now are scored, so late ones are not left out.

- **Results across six headless checks.**

  - Skill over guessing the average late rate: 9% to 53%.

  - Median delivery-estimate error: better than the built-in ETA in 4 checks, level in 1, worse in 1.

  - Deliveries landing by the 1-in-10 date: 75% to 94% (target 90%).

  - Scenario effects against the simulator's true physics on 100 shipments: +1.0 vs +1, +2.9 vs +2 and +3.4 vs +4 extra late deliveries.

  - Known weakness: when a season is ending (for example the Diwali road rush), the twin extrapolates it and over-predicts lateness.

- **Make it real.** A scenario that starts now can be triggered in the simulator from the Twin page to test the forecast.

### Production path: data-source seams (`kernel/sources.ts`)

- **Rule for all new code:** apps and engines read from `sources`, never from the simulator directly.

- `sources.network` (`NetworkFeed.load(asOf)`) is the wider network's journeys. Today it is the simulated panel; in production it is the full book of business plus AIS and port feeds.

- `sources.truth` is the simulator's hidden world, used only for answer keys. It is null in production, and the answer-key panels hide themselves.

- `SOURCE_MAP` (`kernel/sourcemap.ts`) lists every input area (milestones, truck positions, documents, orders, tender responses, rates and FX, invoices, network traffic, reference data, AI, storage) with what feeds it today, what replaces it in production and the seam in the code. It is shown in Sim & data.

- **For the repo export:** the project is already a standard React, TypeScript and Tailwind app. The kernel (events, projector, rules, radar, twin, evolve) has no UI dependencies and runs headless under Node, which is how it is tested. Still to do at export time: an HTTP `Backend` behind `kernel/store.ts`, server-side Claude calls behind `kernel/ai.ts`, and real providers behind each seam.

## Built as: slice 8, agent ops room

- **Levers** (`kernel/mitigate.ts`). Three moves a 4PL can actually buy: priority customs clearance, priority discharge and an express final leg. Each is a `MITIGATION` event on a shipment. The simulator honours them from the moment they are ordered, and the carrier issues a revised time within minutes. Pulling a lever changes that step only; the rest of the shipment's randomness is untouched.

  - *Strengths:* priority customs cuts 70% of any customs delay, priority discharge cuts 60% of any discharge delay, and express takes 35% off the remaining road transit.

  - *Costs (assumptions):* ₹5,000 for ocean customs (₹4,000 air), ₹7,000 for priority discharge, and ₹6 per km for express with a ₹4,000 minimum. In production, costs come from rate cards and strengths from the measured effect of past expedites.

- **Twin pricing.** For each shipment in the incident's path, every lever still open is simulated on that shipment alone (250 futures, same random draws with and without). This gives late chance before and after, hours saved and exposure avoided.

  - *Check against the simulator's truth, on 170 to 440 shipments per lever:* priority customs 2.5 h forecast vs 2.5 h true, express 8.0 h vs 8.0 h, priority discharge 2.0 h forecast vs 1.1 h true.

- **The room** (`kernel/ops.ts`). About six Claude calls:

  1.  The tower lead sets priorities.

  2.  The carrier desk and customs desk, in parallel, choose among the priced moves.

  3.  Finance approves or cuts.

  4.  Client comms drafts one notice per client, and the tower lead closes.

- **Guardrails.** Agents can only return ids from the priced list; anything else is dropped. The budget is enforced in code. The plan forecast is a fresh twin run with all chosen moves together (400 futures), so every number in a plan comes from the twin. If Claude is unavailable or a desk fails, that desk falls back to a rule (take moves whose avoided exposure covers their cost) and is labelled "by rule".

- **Autonomy.** Three levels, a team setting in the event log (`OPS_LIMITS_SET`) that only an admin changes:

  - *Brief me:* nothing can be ordered.

  - *Propose:* the plan waits for approval. This is the default.

  - *Act alone:* the room orders moves of kinds that have earned it (#247), that cost no more than a per-move limit, pay for themselves, fit the plan's budget and fit what is left of a limit for any 24 hours counted over every plan (#1395); everything else waits. The per-move and 24-hour limits start at zero, so nothing is ordered alone until an admin sets both. `decisionEvents` checks every move against the limits in the log when no person approves, and records `OPS_ACTED_ALONE` with the limit that applied. The header shows the limit on every screen while it is above zero, a banner names who turned it on, changed it or turned it off, and the ops room lists every move that acted alone.

  Emails are drafts only at every level: contacting a client always needs a person.

- **Approval.** Approving writes the `MITIGATION` events, acknowledges and assigns the incident's open exceptions with a comment naming the plan, and records `OPS_PLAN_DECIDED`. Plans are stored whole as `OPS_PLAN` events, including the transcript, so who proposed and approved what can be audited.

- **Outcomes.** A decided plan shows deliveries so far against what the twin expected with and without the plan.

- **Production seam.** The levers become real bookings through carrier, broker and haulier APIs or emails. The agents' Claude calls move server-side behind `kernel/ai.ts`.

## Built as: slice 9, carbon accounting

- **Method** (`kernel/carbon.ts`). The calculation follows the structure of ISO 14083 and the GLEC Framework. Each leg is tonne-km multiplied by a well-to-wheel intensity for its mode, plus a handling amount for each hub.

  - *Distances:* sea legs use the actual sailing route (Shanghai to Nhava Sheva 8,554 km, Nhava Sheva to Rotterdam via Suez 11,789 km), air legs the great-circle distance plus 95 km, road legs the road distance.

  - *Intensities (placeholders):* 13 g ocean, 640 g air and 92 g road per tonne-km; 1.1 kg per tonne per port or airport handling; 0.45 kg per tonne per warehouse day. These are indicative values, not official GLEC defaults.

  - *Carrier efficiency index:* 0.86 to 1.16, simulated. In production this is replaced by carriers' reported intensities.

- **Where it shows.**

  - Shipment detail: total CO2e, tonne-km and intensity, and CO2e and distance per leg.

  - Carrier choice in Orders: CO2e per quote beside rate, transit, on-time and acceptance, with the lowest marked.

  - Analytics, Emissions tab: totals, intensity, air share, and breakdowns by mode, client, lane and carrier.

  - Client report pack: an emissions section with a mode table and a method line.

  - Ops room: an express move shows the CO2e it adds (12% more on that leg).

- **Internal carbon price.** An optional ₹ per tonne CO2e figure in Orders. When set, each quote's emissions are costed and added to its rate for ranking. It is off by default, so existing rankings and autopilot tendering are unchanged.

- **Production seam.** Swap the intensity table for current GLEC default values or carrier primary data, and take actual distances and loads from carrier feeds.

## Built as: slice 10, guided demo

A **Guided demo** button in the top bar opens a strip under it that walks through the whole arc in ten captioned steps. It drives the same apps anyone can use by hand; nothing in it is staged or pre-recorded.

1.  Load a network (about 100 shipments in flight plus 60 days of delivered history).

2.  The network, live, on the globe.

3.  Start a five-day port strike at Nhava Sheva in the simulated world. The OS is not told.

4.  The digital twin sizes a strike like it over 400 futures.

5.  The radar finds it from carriers' revised schedules.

6.  The globe flies to the port and selects the incident.

7.  The ops room is convened on it; the person approves the plan.

8.  Emissions for the last 60 days.

9.  The Evolution engine.

10. End the simulated strike.

**How it is wired.** `ui/Demo.tsx` holds the steps. `ui/demoBus.ts` is a small command bus (`demoSend`, `useDemoCmd`): the demo sends `twin-run`, `globe-focus`, `ops-convene` or `analytics-tab`, and the app that owns the action carries it out, so the demo holds no copy of any app's logic. A command sent before its app has mounted waits for it and is cleared when the step changes.

**One thing differs from normal running.** A demo-triggered event is marked `fast`: carriers' revised schedules land in 0.2 to 1.5 minutes instead of 1 to 15, and the panel and radar re-sense every 20 seconds for the first 12 minutes. In the test the radar raised the incident within 90 seconds. The step 3 caption says this on screen.

**Fix that came out of testing.** A hundred writes started from one click could raise React's update-depth error in browser-only mode, because the local store told listeners inside every write. The local store now tells listeners once per burst, after the write returns (as the shared store does), and the saving counter updates once per burst.

**Checked.** Full ten-step run in a headless browser with stand-in agent replies: twin ran the Nhava Sheva scenario, radar found the incident, ops plan was produced and waited for approval, emissions opened on 60 days, strike ended, no page errors. Regression run clean. Not checked: the run with real Claude agents, and timing on the shared store with several people watching.
## Built as: slice 11, live workspace and My work

**Two workspaces in one store.** A switch in the top bar chooses **Live** or **Sandbox**. Every event written while in Live is stamped `ws: 'live'` at the one place writes pass through; the kernel filters the log to the current workspace before anything is projected. Nothing simulated can appear in Live and nothing live appears in the sandbox. Code the OS wrote for itself (Evolution) is shared by both.

**What is off in Live.** The simulator, the sample generators (shipments, orders, rate cards, invoices), triggered disruptions, the guided demo and the simulated network feed. The radar listens to tracked shipments only. A load booked in Live carries no generated vessel, container or bill numbers, and tenders are sent by a person.

**First run and master data.** An empty Live workspace opens on a four-step setup: add clients, check carriers and places, bring in shipments, publish contracted rates. Clients, carriers and places a team adds are events (`REF_CLIENT_SET`, `REF_PARTY_SET`, `REF_LOCATION_SET`) folded into the reference lists before projection. The sample shippers are offered only in the sandbox; built-in carriers and places in both. Editing is under Network, Master data.

**New shipment.** Freight that is already booked is registered by hand: client, incoterm, weight, real references, and one to five legs with carrier, places and planned dates. The steps around each departure and arrival are placed at typical offsets; no reference is invented. References can be added or corrected later from the shipment (`SHIPMENT_REF_SET`), which is what Intake matches carrier updates on.

**My work.** One person's desk: exceptions assigned to them (most urgent first), the team queue of open exceptions with no owner and a Take it button, decisions waiting (ops plans, intake items, invoices in review), shipments they watch, and shift handover. A handover note is drafted from the person's open work, edited, and saved as an event; the rest of the team sees it at the top of My work until they mark it read.

**A rule change.** An exception's clock cannot start before the shipment was registered, so freight entered part-way through its journey does not arrive already past its SLA.

**Checked.** `worktest` (27 assertions: stamping, separation of the two books, hand-registered legs, references, master data, exception clocks, My work, handover). `smoke16` in a headless browser: sandbox data, assign, hand over, watch; switch to Live, set up a client, register a two-leg shipment, add a reference, visit every app; switch back. No page errors; the earlier regression and guided-demo runs still pass.

**Not done.** SLA values are not editable. Places added by the team appear on the globe after a reload. No saved filters. No client billing or margin. Handover was tested with one user, so the "unread handover from a teammate" banner is covered by the logic test only. In the public artifact the Live book is as public as the link: it is for trying the flow, not for real client data.
