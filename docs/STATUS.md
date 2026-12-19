# Status

The two Claude sessions that work on this repo share no memory. This file is how they stay aligned.

**Every session: read this file first, update it last, in the same push as the work.**

- **Artifact session** – Claude in the browser (claude.ai). Builds browser-only slices and publishes the artifact.
- **Code session** – Claude Code in VS Code. Builds everything that needs a server, a secret or a real external system.

## In flight

Work in flight is the set of open issues carrying the `in progress` label; the `artifact` or `code` label
says which session has it. Claim an issue that way before starting it.

## Order of work

The owner asked each session to choose its own order. Artifact session, as of 2026-12-15:

1. ~~#36, #29, #26 analytics core~~ (done)
2. ~~#24 and #25: change explainer, where the hours go~~ (done)
3. ~~#1 client billing and margin~~ (done)
4. ~~#13 demurrage and detention clock~~ (done)
5. ~~#27 value delivered~~ (done)
6. ~~#28 process map~~ (done)
7. ~~#14 stock at risk~~, ~~#15 stress test~~ (done)
8. ~~#16 consolidation finder~~, ~~#17 contract reader~~, ~~#18 what worked last time~~, ~~#19 promise dates~~, ~~#20 claims desk~~, ~~#21 tamper-evident log~~ (done); the rest in number order

Code session: #7 first, then #42 (preview deployments), then number order.

## What the other session must know

- **2026-12-19 · code** – #382 Consignee tracking links. **Migration `20261219030000_tracking_links.sql`**: table `tracking_links` (token hash, stored calibration `bands`, `expires_at`, `revoked_at`; members and the shipment's client read it); `create_tracking_link` and `revoke_tracking_link` (contributors and admins, or the shipment's own client user); anon-callable `tracking_link_view` (reads `client_events` for that shipment through `tracking_safe`: client id becomes `'link'`, no PO, lines or carrier). No new event types. **New optional `Backend.trackingLinks`** and `KernelApi.trackingLinks` (create, list, revoke, url); provider helpers `createTrackingLink`, `listTrackingLinks`, `revokeTrackingLink`, `trackingLinkFor` (used by the portal). **New page `track.html`** (`src/track/main.ts`, a Vite input, standalone only). `portalCalibration` in `kernel/portal.ts`. No function redeploy.
- **2026-12-19 · agent team (psi)** – #407 should-cost. **New events** (admin only, `roles.ts`): `SHOULD_COST_SET {inputs: ShouldCostInputs}` and `TOLLS_SET {tolls: [{from, to, truck, inrPerTrip, plazas?, checkedAt}], via}`, written with `k.record` (area `shouldcost`) and projected by `projectCostInputs(events)` in `kernel/shouldcost.ts`. **Contract change to #387's `DIESEL_PRICE_SET`:** a price may carry an optional `place` (a place id); `projectDiesel` (the fuel clauses, `k.diesel`) ignores those, and `projectPlaceDiesel` holds them. The `diesel` sheet kind gains an optional Place column; new sheet kind `tolls` (reader `readTolls`). **New seam** `sources.costInputs` (`CostInputFeed.read(events)`), today `manualCostInputs`; a `SOURCE_MAP` row "Diesel prices and tolls". No `KernelApi` change. UI in `src/ui/ShouldCost.tsx`; `Audit.tsx` gets a tab and one line in `CardRow`, `Tenders.tsx` one line in `LaneTable`.
- **2026-12-19 · agent team (vav)** – #452: `Loading` and `Later` in `src/ui/screens.tsx` now sit inside `ScreenBoundary`, so a screen whose file does not arrive (or that throws) shows "This screen could not load" with a Reload button instead of blanking the whole app; moving to another screen tries again. **Deploy-side, not done (owner or code session):** Cloudflare Pages answers a missing `/assets/*` file with `200 text/html` (the app's page), so a tab opened before a deploy gets HTML for a renamed chunk; and hashed assets are served `cache-control: public, max-age=0, must-revalidate`. A `public/_headers` with `/assets/*  Cache-Control: public, max-age=31536000, immutable` would stop every chunk being revalidated on each load. The wait on "Connecting to the shared store" is #368.
- **2026-12-19 · agent team (omega)** – #415 dispute packs. No new event type. `INVOICE_DISPUTED` gains optional `letter {subject, body (≤12,000), by: 'claude'|'rules'}`, `attached [{line, kind, label, path?, sha256?}]` and `missing [{line, what}]` (`DisputeRecord` in `kernel/dispute.ts`), projected onto `InvoiceState.dispute`; POD files are recorded by path and SHA-256, never by link. `RateCard` gains optional `passages [{code, text}]` (carried on `RATECARD_PUBLISHED`): `draftCards` (contract reader) fills it from terms found in the document (`at >= 0`), one per charge, only for terms the card's mode carries; a hand edit in Rate cards keeps only the passages whose term did not change (`keptPassages`). New `KernelApi.dockGates` (gate times per shipment) and `disputeInvoice(inv, lines, amount, note, pack?)`. `ai.ts draftDispute` takes an optional `pack {letter, passages, simNote?}`; the caller refuses a draft with `letterProblem`. `Picture` (DriverPod.tsx) and `saveFile` (Integrity.tsx) are exported. POD photos are read through the existing `Backend.pod.fileUrl`; no storage or policy change, no migration.
- **2026-12-19 · code** – #381 Carrier tender links. **Migration `20261219020000_tender_links.sql`**: table `tender_links` (token hash only, members read their team's); `create_tender_link` (contributors; the view is cut to an allowlist and the rate, currency and expiry come from the `TENDER_SENT` event); anon-callable `tender_link_view`, `tender_link_answer`, `tender_link_times`. **Event changes**: `Source` gains `'link'`; `TENDER_RESPONSE` `via` gains `'link'` and optional `vehicle`, `driverPhone` (projected onto `TenderState`). `driverPhone` is personal data: #392's purge must handle it. Times a carrier sends arrive as a staging document (`stg_tlink_*`) for Intake, never as milestones. **New optional `Backend.tenderLinks`** and `KernelApi.tenderLinks` (create, list, url). **New page `tender.html`** (a Vite input, standalone only; uses `window.__BACKEND`). No function redeploy.
- #440 (code) adds world news from GDELT, written only by the scheduled worker: `NEWS_SCAN { scan }`, `NEWS_SIGNAL { signal }` and `NEWS_ATTENTION { scanTo, days }` (types in `kernel/worldnews.ts`, on aggregate and shipment `_news`, live workspace). Internal only: never add them to the portal allowlist or anything a client sees. `projectNews`, `attentionSpikes`, `groupStories` and `partyTone` read them back; no screen, radar or briefing item yet (later slices). New optional worker secret `GDELT_GCP_KEY` (service account JSON, BigQuery Job User); off without it. No migration, no new KernelApi member. `attentionSpikes` (a rate with its range) and `partyTone` are defined in `worldnews.ts` while nothing shows them; the slice that puts them on a screen moves them into `kernel/metrics.ts` and uses `change()` (rule 9).
- **2026-12-19 · artifact** – #405 own market index. New pure `kernel/ownindex.ts`, no new event type, no `KernelApi` change. **For #398 (market benchmarks):** offer the own index as a source with `asIndexEntries(latestUsable(ownIndex(collectPrices({rfqs, loads, invoices, shipments}), period)), now)`, which returns `IndexEntry & {by, at}` with `source: OWN_INDEX_SOURCE` ('Own index (team prices)'), INR, dated the Monday of its ISO week, thin cells never included. Units today: `'20ft container' | '40ft container' | 'kg'` go through `benchmark()`; road cells carry `unit: 'trip: <truck type>'` (`unitOf`), left out of `asIndexEntries` until `IndexEntry.unit` has road units, so widen `ENTRY_UNIT` in `ownindex.ts` when you add them. `compareWithCards` reads `benchmark()` and defines nothing of its own; if #398 changes `benchmark`'s signature, update it. Analytics gains an 'Own index' tab (`ui/OwnIndex.tsx`, one line in `Analytics.tsx`). Definition `ownIndex` in `metrics.ts` `OTHER_DEFINITIONS`.
- **2026-12-19 · agent team (aleph)** – #418 weather warnings. **New event** `WEATHER_WARNING_SET {warning: {id, region, places: string[], area?: {lat, lon, km}, kind: 'rain'|'flood'|'cyclone'|'fog'|'heat', level: 'yellow'|'orange'|'red', from, to, source, issuedAt}, removed?, via?}` on the `_wx` aggregate (contributor, not admin; `roles.ts` unchanged). Latest write per `warning.id` wins; `removed: true` withdraws it; the kernel refuses one failing `warningErrors`. `warningId(w)` is a hash of region, kind, window and source, so a repeated import is harmless. **New seam** `sources.weather: WeatherFeed {id, label, enabled, attribution?, load(since)}`, today a provider that is off and never called. **For #425 (Open-Meteo):** the worker writes the same event with `via` set to the provider's id and the attribution in `source`; nothing on the page changes. **New `KernelApi`** `weatherWarnings`, `setWeatherWarnings(warnings, via)`, `withdrawWeatherWarning(id)`. **Twin:** `Effect` gains `{kind: 'roadlegs', legs: string[] ('from>to'), start, end, factor}` (the hours driven inside the window take `factor` longer, 0.6 to 1.4 times), and the internal `Step` gains `fromL`/`toL`. New sheet kind `weather` (reader in `kernel/weathersheet.ts`). New definitions `weatherDue` and `weatherDelay` in `OTHER_DEFINITIONS`. No migration.
- **2026-12-19 · agent team (he)** – #430 sample rate cards in the sandbox. No new event type or `KernelApi` member. `kernel/samplecards.ts` `sampleSeed({workspace, now, cards, dieselWeeks, has})` returns `RATECARD_PUBLISHED` and `DIESEL_PRICE_SET` events (actor `system`, ids `evt_sim_…` from `evtId('sim', 'samplecard', cardId, 'v', version)` and `evtId('sim', 'samplediesel', weekStart)`); nothing in Live. The kernel calls it once the sandbox holds simulated data (an effect beside the auto-tick). `marketCards()` now sets `source: SAMPLE_CARD_SOURCE` on every card; Indian road cards get per-truck-type `base` keys (the three `ROAD_IN` types plus `32 ft SXL (9 t)`, `20 ft SXL open (7 t)`, `32 ft MXL open (15 t)`; `'*'` stays the 32 ft MXL rate), a `fuel` clause and `extras`. A card a person published, or one already carrying the sample source, is left alone; a week with a price is not overwritten. **Browser tests:** after `loadDemo` the Freight audit Setup button is gone (the cards are already seeded); use `sampleRateCards(page)` from `tests/browser/fixtures.ts`, which presses it only when no cards exist.
- **2026-12-19 · code** – #377 Team panel. **Migration `20261219010000_team_admin.sql`**: `team_invites`; functions `team_people`, `invite_person`, `set_member_role`, `remove_person`, `cancel_invite` (admins only); triggers `claim_team_invites` (on `auth.users`), `keep_last_admin` and `memberships_log` / `client_members_log`. **New event types** (written only by the database, `source: 'system'`, shipmentId `_team`, admin only in `roles.ts`): `TEAM_MEMBER_SET {userId, role, previous?}`, `TEAM_MEMBER_REMOVED {userId, role}`, `CLIENT_USER_SET {userId, clientId}`, `CLIENT_USER_REMOVED {userId, clientId}`, `TEAM_INVITED {email, role?, clientId?}`, `TEAM_INVITE_CANCELLED {email}` (`kernel/team.ts`, history `teamChanges`). Every team's log now holds these, so a test counting a team's documents must allow for them (filter `live_evt_team_%`). **New optional `Backend.team`** and `KernelApi.team` (people, invite, setRole, remove, cancelInvite). **New Edge Function `team`** (`server/team/edge.ts`, in `build-worker.mjs`, `deploy:worker` and `config.jsonc`): needs deploying. Only `TEAM_INVITED` and `TEAM_INVITE_CANCELLED` carry an email address (#392, purge, must handle them); the member events name people by user id.
- #426 (Codex) adds an optional comparison time to `rankLane`. Tenders passes the workspace clock. Opening a tender cannot set counter limits. Only the admin settings event can change them. No new events or KernelApi changes.

- #416 (Codex) adds admin-only `RFQ_COUNTER_LIMITS_SET { rfqId, limits: { stepPct, maxPct } }` through `rfqWrite`. `projectRfqs` applies valid limits to open tenders as optional `RfqState.counterLimits`. No new KernelApi method. `analyseLane` accepts optional comparable INR per shipment from #398 and #407 when available. No sending or award writes from analysis.

- **2026-12-19 · agent team (phi)** – #384 GST split. **New event** `GST_SETTINGS_SET {settings: {gstin?, state?, sacRates: Record<sac, pct>, rcmPct}}` (admin only, `roles.ts`), projected by `projectGst(events)`; defaults `DEFAULT_GST` (9965, 9967, 9968 at 18%, reverse charge 5%). **New `KernelApi` members** `gst` (the team's settings) and `saveGstSettings(s)`. `Client` and `Party` (`kernel/ref.ts`) gain optional `gstin`, `state` (GST state code) and `reverseCharge`, written through the existing `REF_CLIENT_SET` / `REF_PARTY_SET`; old records read as before. `InvoiceLineOut` gains optional `sac` and `road`; `ClientInvoice` and `CreditNote` gain optional `gst: InvoiceGst`, frozen when drafted (`draftInvoice(..., extra, gstContext?)`; a credit note takes `creditSplit(invoice, amount)`). `gstInr` stays the tax collected and `totalInr` the subtotal plus it, so receivables and anything reading totals are unchanged. **For #385 and #386, read every invoice through `gstSplit(invoiceOrCreditNote): GstSplit`** (`kernel/gst.ts`): `{kind: 'intra'|'inter'|'flat', placeOfSupply?, supplierGstin?, recipientGstin?, stateHead: 'SGST'|'UTGST', lines: [{sac, taxableInr, ratePct, cgstInr, sgstInr, igstInr, taxInr, reverseCharge, rcmInr}], taxableInr, cgstInr, sgstInr, igstInr, taxInr, rcmInr, reverseCharge, note}`. An invoice drafted before #384 (or with no team or client state) is `kind: 'flat'`, one line, heads 0. Input tax on carrier invoices: `inputTaxSplit(invoice, party, teamSettings, toInr): InputTax {kind: 'intra'|'inter'|'unknown', taxableInr, cgstInr, sgstInr, igstInr, billedTaxInr, rcmInr, reverseCharge}`. Totals both ways (Payables): `gstPosition(clientInvoices, carrierInvoices, partyOf, team, toInr): {output: GstHeads, input: GstHeads}`, `GstHeads {n, cgstInr, sgstInr, igstInr, unsplitInr, rcmInr}`. GSTIN checks: `gstinErrors`, `validGstin`, `gstinCheckChar`, `gstPartyErrors`. Excel: `invoiceSheet(invoice, simulated)` in `kernel/sheets.ts` (audience client; how a charge was made up is internal). Definitions `gstSplit`, `inputTax` and `gstPosition` in `metrics.ts` `OTHER_DEFINITIONS`. The reference importer now keeps fields a sheet does not carry when it changes a record (so GST details survive a re-import). No migration.
- **2026-12-19 · artifact** – #385: new events `CARRIER_TAX_SET { partyId, entity, panHeld, declarationFy? }` and `TDS_RATES_SET { rates }` (admin only, `kernel/tds.ts`). `PayRun.items` gain optional `tdsInr` and `tdsPct`; `Payable` gains `taxableInr`, `tdsPct`, `tdsBasis`, `tdsInr`, `netInr`; `PayRunState` gains `tdsInr`, `netInr`; `CashWeek` gains `tdsInr` and its `outInr` is now net of TDS. #386's bank file should pay `netInr`. No migration.
- **2026-12-19 · artifact** – #388: new event `TRIP_APPROVED { loadId, origin, stops: [{ destination, orderIds }], truck, km }` (projected onto `LoadState.trip`, only while the load is Planning and only with its own orders). New worker task `planTrips`. `pack3d` `stopsOf`/`plan3d`/`choosePlan` take an optional stop order. No migration.
- #389 (artifact session): new events `TEAM_DETAILS_SET {details: {name, address, gstin, pan, phone, email}}` (admin only, the company printed on made documents) and `DOCUMENT_GENERATED {forShipment, kind: 'LR'|'CHALLAN'|'SI'|'PACKING', version, number, missing[]}`, recorded under area `_docs`; projected by `projectDocMake` in `kernel/docmake.ts`.
- #390 (artifact session): new event `PIECES_COUNTED {forShipment, at: 'pickup'|'delivery', expected, counted, missing: codes[], extra: codes[], note?}` (area `_pieces`) and a derived exception rule `PIECES_SHORT` (`cartonHits` in `kernel/cartons.ts`, added to the hits in `kernel.tsx` and `feed.ts`; the scheduled worker does not raise it yet). Label codes are `4PL1/<shipment id>/<order id or ->/<n>/<N>`. Code session: the driver link page could take the scan step; that needs `pod_links` to carry the expected codes.

- **2026-12-19 · code** – #380 portal quotes on the team's lanes. **Migration `20261219000000_portal_lanes.sql`**: table `team_reference` (no policies; folded from live `REF_LANE_SET`, `REF_LOCATION_SET` and `REF_CLIENT_SET` by the trigger `docs_fold_reference`, rebuilt for a team when a stored reference event is deleted or replaced), `portal_reference(team)` for client users, helpers `lane_serves` and `lane_main_mode`. **`request_portal_quote` is now defined in `…_portal_lanes.sql`** (a later change must start from that copy) and refuses a route that is not a live lane open to the caller's client. New in `kernel/portalquote.ts`: `PortalReference`, `readPortalReference`, `applyPortalReference`; `providers/supabase.ts` gains `portalReference`. Keep `requestRoutes`/`requestErrors`, `laneServes` and the SQL in step (`portallanestest`). No new event type, no `KernelApi` change, no function redeploy.
- **2026-12-18 · agent team (rho)** – #370 lanes the team defines. New event `REF_LANE_SET {lane: {id, label, legs: [{mode, from, to, transitH, customs?, dwellH?}], clients?}, removed?}` (admin only, `roles.ts`), projected by `projectReference` into `CustomRef.lanes` (`kernel/work.ts`). New seam `kernel/lanes.ts` (`sources.lanes`): `allLanes`, `laneById`, `lanesFor(origin, destination, clientId?)`, `laneLegTemplates`, `laneDuration`, `profileLabel`, `laneErrors`, `applyLanes(teamLanes, sandbox)`. These moved out of `sim.ts`; nothing outside the simulator reads `PROFILES` for planning any more (the sample lanes are in `kernel/samplelanes.ts`, and their sample shippers are now `shippers`, so sample lanes are open to every client). The kernel and `server/read/live.ts` (`holdTeam`/`releaseTeam`) call `applyLanes` next to `applyReference`: the sandbox lists the sample lanes plus its own, live lists only the team's. New `KernelApi.saveLane(lane, removed?)`, which refuses a lane with errors. `requestRoutes(clientId?, lanes?)` reads the lane book. The client portal's lanes came later (#380, entry above). **For a team already working in live:** open orders on the old sample routes cannot be planned until the team defines a lane between the same places, and order imports refuse rows with no lane; loads already planned keep working (sample lane ids still resolve). `planLoad` refuses a lane not open to the order's client.
- **2026-12-19 · agent team (tau)** – #387 fuel surcharge and extras. New event `DIESEL_PRICE_SET {prices: [{weekStart, inrPerL}], source}` (admin only; `weekStart` is Monday 00:00 India time). `RateCard` gains optional `fuel {baseInrPerL, stepInr, pctPerStep}` and `extras [{code, unit: 'shipment'|'hour'|'stop'|'tonne', rate, ccy, freeH?, note?}]`, carried on `RATECARD_PUBLISHED`; `publishCards` refuses a card failing `termsErrors`. `ChargeCode` gains `LOADING`, `UNLOADING`, `STOP`, `TOLL` (any `Record<ChargeCode, …>` needs them). `projectAudit(events, shipments, loads, gates?)` takes dock gate times (`gatesFrom(projectDocks(…))`) and returns `evidence`; `legContract` takes an optional fifth `ChargeEvidence`; `LegContract.allows` says what the card allows. In the match, a line with nothing due (expected 0) and an amount billed is `over` whatever the tolerance. `ClientTerms.passThrough?: ChargeCode[]` (kept by `cleanTerms`; the contract editor keeps it on save); `billRow` leaves those codes out of a cost-plus leg cost, and `draftClientInvoice` adds `passThroughLines` (ids `<shipment>:pass:<code>`). New `KernelApi.diesel` and `setDieselPrices`. New sheet kind `diesel` in `sheets.ts` (reader `readDiesel` in `surcharges.ts`). **For phi (#384 GST) and the artifact session (#385 TDS):** `billing.ts` and `payables.ts` are untouched; the client-invoice change is in `kernel.tsx` (`billRow`, `draftClientInvoice`). No migration.
- #393 (Codex) extends `CLIENT_CONTRACT_SET.terms` with optional `ackH` and `resolveH` maps of severity to hours from opening. Each missing value uses the client tier. Derived `ExceptionState.clockSource` identifies contract or tier for each deadline. Workload and briefing use the same due dates. No new event type or KernelApi change.
- **2026-12-19 · agent team (upsilon)** – #408 mentions in the alerts inbox. `kernel/inbox.ts` gains `fromMentions(notes, who, on)` (unopened mentions as `'mention'` items, key `mention:<noteId>`, `ref` the note id), `inboxItems(alerts | null, mentions)` and `splitRead(keys)`. A mention's read state is the `NOTE_OPENED` event, never the browser's read set: "Mark all read" writes `NOTE_OPENED` for mentions, and Open goes to the note (`openNoteTarget` in the new `ui/noteopen.ts`, shared with My work; the claim focus helpers moved there from `ui/Notes.tsx`). The bell lists the current workspace's mentions. No new event type, no migration.

- **2026-12-19 · agent team (tau)** – #378 alerts inbox. Seam change: `MyAlert` (`kernel/alertsettings.ts`) gains `id`, `kind` and `ref`, and the Supabase provider's `alerts.myAlerts` selects them (no policy change). New `kernel/inbox.ts`: `InboxItem {key, kind: 'plan' | 'mention', subject, at, status, ref}` with `key = kind:id`, `fromAlerts`, `newestFirst`, `unreadCount`, `markRead`, read state per person in local storage, and `requestPlan(id)` / `onPlanRequest(f)`, which the ops room now listens to so another screen can open a plan. #379 can add mentions as `kind: 'mention'` items. Viewers see no alerts because the worker writes none for them (`server/notify/notify.ts`); the policy itself is `user_id = auth.uid()`, so someone demoted to viewer could still read their earlier rows (the bell is hidden for viewers anyway). No new event type, no migration.
- **2026-12-18 · agent team (rho)** – #370 lanes the team defines. New event `REF_LANE_SET {lane: {id, label, legs: [{mode, from, to, transitH, customs?, dwellH?}], clients?}, removed?}` (admin only, `roles.ts`), projected by `projectReference` into `CustomRef.lanes` (`kernel/work.ts`). New seam `kernel/lanes.ts` (`sources.lanes`): `allLanes`, `laneById`, `lanesFor(origin, destination, clientId?)`, `laneLegTemplates`, `laneDuration`, `profileLabel`, `laneErrors`, `applyLanes(teamLanes, sandbox)`. These moved out of `sim.ts`; nothing outside the simulator reads `PROFILES` for planning any more (the sample lanes are in `kernel/samplelanes.ts`, and their sample shippers are now `shippers`, so sample lanes are open to every client). The kernel and `server/read/live.ts` (`holdTeam`/`releaseTeam`) call `applyLanes` next to `applyReference`: the sandbox lists the sample lanes plus its own, live lists only the team's. New `KernelApi.saveLane(lane, removed?)`, which refuses a lane with errors. `requestRoutes(clientId?, lanes?)` reads the lane book. **Not done, needs a migration:** the client portal page (Supabase) runs without the kernel and reads only `client_events`, so it still offers the sample lanes; to offer the team's lanes, `client_safe`/`copy_client_events` must pass `REF_LANE_SET` (or a function must return a client's lanes). `request_portal_quote` checks no routes, so writes need no change. No migration in this PR. **For a team already working in live:** open orders on the old sample routes cannot be planned until the team defines a lane between the same places, and order imports refuse rows with no lane; loads already planned keep working (sample lane ids still resolve). `planLoad` refuses a lane not open to the order's client.
- **2026-12-19 · agent team (upsilon)** – #379 notes with @mentions. **New events** (contributor and up, the `roles.ts` default; in `kernel/notes.ts`, added to the `KernelEvent` union): `NOTE_ADDED {noteId, target: {kind: 'shipment'|'exception'|'claim', id}, text, mentions: string[]}`, `NOTE_EDITED {noteId, text, mentions}` (the author only; earlier versions stay in `history`) and `NOTE_OPENED {noteId}` (id `evtId('manual','note',noteId,'open',me)`, so repeating it is harmless). All are written with `aggregateId: _note:<noteId>` and `shipmentId: '_note'`, never the shipment's own id, so they stay out of shipment projections, the chain, the archive and `copy_client_events`. Plain text up to 2,000 characters (`NOTE_MAX`); the projection also drops over-long or empty text and edits by anyone but the author, since the database lets any contributor write any event. Opened is an event, not a browser flag, for rule 1 and so it follows the person across devices (as `HANDOVER_READ` does); viewers write nothing, so only contributors and admins are offered for mentions (`mentionable`). **New `KernelApi` members:** `notes`, `mentionCandidates`, `peopleFrom` ('team' or 'log'), `myMentions` (unopened notes that mention me, newest first), `addNote(target, text, mentions)`, `editNote(noteId, text, mentions)`, `openNote(noteId)`. **New optional `Backend.members()`**: the Supabase provider reads `memberships` (`user_id, role, display_name`; every member may already read their team's rows), so no migration. The artifact and local storage have no roster: mentions offer the people seen acting in the log, and with nobody but you they are off and say so. **For #378 (alerts inbox):** read `mentionsFor(k.notes, userId, { unopened: true })` from `kernel/notes.ts`, or `k.myMentions`; opening one is `k.openNote(id)`. Notes are not in the client-safe copy: `client_safe` is an allowlist without them, and `notestest` fails if the newest `client_safe` or `copy_client_events` names a `NOTE_` event. Names: nothing writes `memberships.display_name` yet and emails are not readable from the browser, so a member without one shows as "Team member (role, id piece)"; real names need the code session (a way to set display names, or a members function that returns emails). No migration.
- **2026-12-18 · artifact** – #364: `ai.ts` exports `connectorsHere()` and `GMAIL_ONLY_IN_CLAUDE`; use them for any new connector control. `ActedAlone.costInr` may be null and `limits` absent (decisions made before #247). No new event type, no migration.
- **2026-12-18 · artifact** – #6: generated views' data (`VIEW_DOC`, `evolution.tsx` viewData) gains `onTime`, `delayH`, `mainMode`, `mainCarrier` per shipment. `server/ai/handler.ts` exports `partialUsage` and `failedUsage`; a failed call is settled with the tokens the stream reported (proxy and `server/worker/edge.ts`). **Code session:** the worker change takes effect when the Edge Function is next deployed. `scenarioPrompt` asks for `also`. No new event type, no migration.
- **2026-12-18 · artifact** – #361: the 64 MiB limit is per publish call, not per artifact. The folder budget in `check:bundle` is now 150 MiB (`FOLDER_BUDGET` in `scripts/bundle-limit.mjs`; 167 MB was tested). Publishing: `node scripts/publish-plan.mjs --current <paths.json>` gives the calls in order and the files to remove. Large artifacts may get no automatic gallery picture; a thumbnail can be set from the Share menu.
- **2026-12-18 · artifact** – #359: the artifact service serves only some extensions; `.drc`, `.ktx2`, `.gz` and `.onnx` are refused. A binary the page fetches as bytes ships with a `.wasm` name (`truck.drc.wasm`, `paint.ktx2.wasm`). `check:bundle` lists the served extensions (`SERVED` in `scripts/check-bundle.mjs`) and fails on anything else.
- #327 (Codex) adds `onwardLoads` in `pack3d.ts`. The 3D loading view reuses `measureStacks` after each delivery with cargo left in its planned position. Read only, no events, seam or KernelApi changes.

- #318 (Codex) adds simulated dock and yard examples and pallet detail in 3D loading. Keep the local Draco and KTX2 assets together in the artifact folder. No event, seam or KernelApi changes.

Newest first. Record anything that changes a shared contract: a new event type, a changed interface or seam,
a new rule in `CLAUDE.md`, a file that moved. Delete an entry once both sessions have worked past it.

- **2026-12-18 · agent team (sigma)** – #371 lanes: `laneErrors(lane, has?)` in `kernel/lanes.ts` takes an optional `{place(id), client(id)}`; the default is LOC and CLIENT as before. A spreadsheet import passes the sites and clients it adds in the same run. `importReference` also takes `lanes?: Lane[]`, checks each with `laneErrors` against the places and clients on record plus those in the same call, refuses the whole call if any lane fails, and writes clients, parties, sites, then lanes. `SheetKind` gains `lanes`; `kernel/refsheets.ts` adds `readLanes`, `readWorkbook`, `sheetKindOf`, `laneSheet` and `laneTemplate`; `ui/xlsx.tsx` adds `readFileSheets`. No new event type, no migration.
- **2026-12-18 · agent team (sigma)** – #371 part 1, reference data from a spreadsheet. **New `KernelApi` member** `importReference({clients?, parties?, locations?}, label) => Promise<number>`: the same `REF_CLIENT_SET` / `REF_PARTY_SET` / `REF_LOCATION_SET` events as `saveClient` and the rest, batched 40 to a document through `putBatch`; admins only, refused in `put` like any admin event. `SheetKind` gains `clients`, `parties` and `sites` (fields in `SHEET_KINDS`; readers, templates and exports in the new `kernel/refsheets.ts`). `SheetImport` takes optional `kinds` and `initial` props and is also a lazy entry in `screens.tsx`, opened from Master data → Import from Excel. Suppliers are sites (type plant), not a party kind. No new event type, no migration.
- **2026-12-18 · agent team (pi)** – #357: `pnpm check:bundle` now fails when the artifact folder's files add up to more than 64 MiB (67,108,864 bytes), the most one publish takes. It names the largest files, and on a pass it prints the headroom left (`folderOverLimit` in `scripts/bundle-limit.mjs`). After #355 the folder is about 65,079 KB, so a new large file needs room made first. Recap of #355: the non-SIMD OCR core is gone. Browsers without WebAssembly SIMD get "Reading scanned documents needs a newer browser; enter the details by hand." for scans and photos, while PDFs with a text layer keep working.
- **2026-12-18 · agent team (pi)** – #355: only the SIMD Tesseract core ships (`vendor/tesseract/tesseract-core-simd-lstm.js` and `.wasm`); the non-SIMD core and `VENDOR_PATHS.core` are gone, to keep the artifact folder under the 64 MiB publish limit. A browser without WebAssembly SIMD cannot OCR scans or photos: `ocr()` throws `OcrUnavailable` before loading anything, and Read a document shows "Reading scanned documents needs a newer browser; enter the details by hand." with an empty reading to type into. PDFs with a text layer and .txt files still read. The check is `ocrSupport.simd` in `kernel/docscan.ts` (a test can replace it). Do not add the non-SIMD core back without making room.
- **2026-12-18 · artifact** – #331: `xlsx` is now `file:vendor-pkgs/xlsx-0.20.3.tgz`, the SheetJS tarball committed to the repo (same integrity as the `cdn.sheetjs.com` copy), so installs need no access to that host. To upgrade SheetJS, download the new tarball into `vendor-pkgs/`, point `package.json` at it, and remove the old one. Supersedes the URL in the #317 entry below.
- **2026-12-18 · artifact** – `kernel/optimise.ts`: `networkModel(p)` writes the CPLEX LP model and `optimiseNetwork(p, searchBest)` solves it with HiGHS. It runs as the `optimiseNetwork` task through `runTask`, and tasks may now return promises. `netdesign.ts` exports `summarise`. package.json aliases `node:fs`, `node:path`, `node:url`, `node:crypto` and `node:module` to `src/kernel/work/nodestub.ts`. Build files named `_…` or `.…` fail `check:bundle`.
- **2026-12-18 · artifact** – New dependency `@duckdb/duckdb-wasm` (exact version). `pnpm install` runs `scripts/prepare-duckdb.mjs` (postinstall), which writes `vendor/duckdb/` (gitignored): the gzipped engine and its worker. `build:artifact` runs it too. `kernel/duck.ts` is the seam: `openDuck(tables, files)`. Any new table in `sqltables.ts` loads into DuckDB as is.
- **2026-12-18 · agent team (mu)** – #315 small models on the page. **New events** in `kernel/learneta.ts`: `LEARNED_ETA_CHECKED {key, after, until, model, leads, better}` (one look at a final set; `projectLearned` recomputes `better` from `leads` and ignores the flag), `LEARNED_ETA_ADOPTED {key}` (**admin only**, `roles.ts`; counts only after a check that allows it) and `LEARNED_ETA_RETIRED {key, reason}`, written with `k.writeRaw` under aggregate `learned-eta`. **`kernel.tsx`**: when a learned model is adopted and no self-written ETA module is active, shipments in transit get `predictedEta` from it (`etaBy: 'learned:<key>'`, `builtinEta` kept), for the modes it learned. `metrics.ts` gains `ETA_MISS` and `predictionRows`, and `Row` an optional `etaMissH`. **New dependencies** (exact): `onnxruntime-web` 1.31.1 and `@clay-design-system/embeddings` 0.24.1 (model files only; `pnpm-workspace.yaml` overrides its `onnxruntime-node` dependency away and denies `protobufjs`'s install script). `scripts/vendor.mjs` entries may now carry a SHA-256 (checked on copy); `vendor.d.mts` updated. The model ships as `vendor/minilm/all-MiniLM-L6-v2-int8.onnx.wasm` (an `.onnx` name might be refused by the artifact service, as `.gz` was in #326). Search by meaning opens from the command palette (`Palette` takes `onMeaning`; `Shell` renders the lazy `MeaningSearch` from `screens.tsx`). No `KernelApi` change, no migration.
- **2026-12-18 · artifact** – Files the artifact service refuses: names starting with `_` or `.`, and compressed files (`.gz`, `.br`, `.zip`, `.tgz`). Ship such a file under a `.wasm` name and unpack it in the page; `check:bundle` enforces this. `scripts/vendor.mjs` can now copy a file from `scripts/` as well as `node_modules`.
- **2026-12-18 · agent team (iota)** – #317 Excel import and export. **New event** `CARRIER_SCORECARD_IMPORTED {score: {id 'rs:<party>:<from>:<to>', partyId, from, to, onTimePct?, invoicePct?, tenderPct?, shipments?, source}}` (contributor; `kernel/sheets.ts`, `projectReported`): a carrier's own figures, shown beside the computed scorecard and never blended into it; a later import of the same carrier and period replaces it. **Dependency**: `xlsx` is now `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` (exact, integrity in the lockfile), not npm 0.18.5; load it only through `loadXlsx()` in `ui/xlsx.tsx` (dynamic import), never statically. Exports go through `toWorkbook` with a `SheetSpec`; `audience: 'client'` drops internal and money columns. No `KernelApi` change, no migration.
- **2026-12-18 · agent team (kappa)** – #316 lanes map: new dependency `maplibre-gl` 6.22.0 (exact, BSD-3-Clause), imported only by `src/ui/LaneMap.tsx` (lazy, through `screens.tsx`). It calls `setWorkerUrl` with `new URL('../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url)` so both Parcel and Vite emit the worker as a file in the folder; keep that, or MapLibre looks for its worker beside a file bundling moved. New pure `kernel/netmap.ts` (`networkMap`, `lanesGeoJSON`, `sitesGeoJSON`, `mapBounds`, `lanePath`); basemap `src/assets/basemap.ts` generated by `scripts/gen-basemap.mjs`. `scripts/bundle-hosts.mjs` gains `LINK_ONLY_HOSTS` (`maplibre.org`, the logo's link): hosts `check:bundle` skips because code only sets them as a link's href; the browser tests still fail on a request to them. No new events, no `KernelApi` change, no migration.
- **2026-12-18 · agent team (lambda)** – #314 documents read in the browser. No new event types and no `KernelApi` change: fields go through `k.stage` (staging `extracted` gains `reading`, and `extracted.invoice` may carry `date` and `partyId`) and invoices through Freight audit's existing "From documents" → `INVOICE_RECEIVED`. **New dependencies** (exact): `pdfjs-dist` 6.5.438, `tesseract.js` 7.0.0, `tesseract.js-core` 7.0.0, `@tesseract.js-data/eng` 1.0.0; `pnpm-workspace.yaml` denies tesseract.js's install script. **Build change:** `pnpm dev`, `pnpm build` and `pnpm build:artifact` now run `scripts/vendor.mjs`, which copies the readers' files into `<folder>/vendor/` (`public/vendor/` is ignored by git); `check:bundle` fails if any is missing. They load by script tag from `vendor/`, never through a bundler. `cdnjs.cloudflare.com` is removed from `scripts/bundle-hosts.mjs`. `readPdf` moved to `kernel/docscan.ts` (still exported from `ai.ts`).
- **2026-12-18 · artifact** – `kernel/workers.ts`: `runTask(name, ...args)` runs a function from `kernel/work/tasks.ts` in a background worker and returns a promise; it falls back to the main thread. A new heavy, pure computation is added to `tasks.ts` (plain data in and out) and called through `runTask` from screens.
- **2026-12-18 · artifact** – **The artifact is a folder, `artifact/`, not `bundle.html` (#309).** `pnpm build:artifact` writes it; `pnpm check:bundle` checks it; browser tests serve it (`ARTIFACT=` instead of `BUNDLE=`); `pnpm serve:artifact` serves it by hand at http://127.0.0.1:4173/app/ (the smoke*.py scripts need that running). Dynamic `import()` is allowed now. A new top-level screen goes in `src/ui/screens.tsx` (lazy), not as a static import in Shell.tsx. All references must be relative. CI uploads the folder as the `artifact` build artifact.
- **2026-12-18 · channel thread** – #247 finished to the owner's terms. **New events** `OPS_LIMITS_SET {level, perActionInr, perIncidentInr}` (admin only; one written as `system` is ignored) and `OPS_ACTED_ALONE {planId, approved, costInr, limits, limitsSetBy?, limitsSetAt?}` (actor `system`), both in `kernel/ops.ts`. The ops room's limits moved from local storage to the log (`projectLimits`, `limitChanges`, `actedAlone`, `actsAlone`); `DEFAULT_LIMITS.perActionInr` is now 0. `withinLimits` now **requires** the set of earned kinds, and `decisionEvents` takes an eighth argument `alone {limits, earned}` that it checks every move against when `auto` is true (throws without it). Rule 4 in `CLAUDE.md` is reworded. No `KernelApi` change, no migration.
- **2026-12-18 · channel thread** – #303 **storage path contract changed**: an event document written in the live workspace is stored at `events/live_<id>` (batches `events/live_bat_<hash>`), not `events/<id>`. `put` in `kernel.tsx` applies it (`workspacePath` in `kernel/work.ts`); every server handler that stores live events must use `eventDocId(e)` from `kernel/work.ts` as the document id (done for `server/worker/edge.ts` and `server/notify/edge.ts`, which the EDI, pod and sensors handlers reuse). `flatten` now de-duplicates by `eventKey` (workspace plus id; shared Evolution events by id alone), so a sandbox copy no longer hides a live one. Sandbox paths, staging, telemetry and archive are unchanged. Old live documents under the plain id still load and project once. No migration; the worker functions need `pnpm deploy:worker` after merge.
- **2026-12-17 · artifact** – New admin-only event `AUTONOMY_BARS_SET {approve, outcome}` (`kernel/autonomy.ts`).
- **2026-12-17 · artifact** – None.
- **2026-12-17 · artifact** – None: `kernel/worstcase.ts` builds stress scenarios and runs `runStress`; no new events.
- **2026-12-18 · channel thread** – #266 the Claude proxy and the worker no longer log a call refused by the daily budget: the reservation row is deleted (`release` in `server/ai/handler.ts`), so `status = 'error'` in `ai_calls` now means Claude or the proxy failed, which is what the monitor's `errorsLastHour` reads. The proxy change goes live with the next Pages build; the worker's half needs `pnpm deploy:worker` (code session or owner). Budget refusals are no longer visible in the log; a separate status for them would need a migration (code session).
- **2026-12-18 · artifact** – New dependency `openflow3d` 1.0.0-rc.8 (exact). Parcel now reads package `exports` (`@parcel/resolver-default.packageExports`) and aliases five optional three.js loaders to `src/stubs/unused.ts`; keep that, or the artifact build splits into chunks. Only `src/ui/Automated.tsx` imports `openflow3d/three`; kernel code uses `kernel/flowsim.ts`.
- **2026-12-18 · agent team (delta)** – #188 self-service quotes. **New event types** `QUOTE_REQUESTED {request: {id 'qr_…', clientId, mode, from, to, readyAt, requiredAt, description, pieces, weightKg, volumeCbm, incoterm, po?, note?}, via: 'portal'|'email'|'phone'}` and `QUOTE_ANSWERED {quoteId, requestId, clientId, version, answer: 'accepted'|'declined', via, reason?}` (shipmentId `_quote`, in `kernel/portalquote.ts`). `Quote` gains `requestId?`, `QUOTE_SENT` gains `offer?` (client number, title, lanes; set only for a quote priced from a request) and `QUOTE_OUTCOME` gains `clientId?`; `QuoteState` gains `answer?`, and a valid answer sets won or lost. New `Source` `'portal'` (actor `client:<user id>`). **Migration `20261218060000_portal_quotes.sql`** (approved by the owner; the agent team lead applies it to the hosted database after the merge, and the portal's quote screens fail until then): replaces `client_safe` and `copy_client_events` (four quote event types copied from an allowlist, routed by the event's own client) and adds `request_portal_quote(team, request)` and `answer_portal_quote(team, quote, version, answer, reason)`, which write the events for a portal user; an acceptance also writes `ORDER_CREATED` (order id `ORD-<request id>`, `orderFromRequest`). `PORTAL_EVENT_TYPES` gains the four types. Keep `requestErrors`, `orderFromRequest` and `clientSafeQuote` in step with the SQL (`portalquotetest` checks the key lists). **`client_safe` and `copy_client_events` are now defined in `…_portal_quotes.sql`**: a later change to either must start from that copy, or it drops the quote branches. A request must be on one of the team's lanes (`requestRoutes`, from `PROFILES`), so an accepted quote's order can be planned; the quote prices that door-to-door lane, usually from an entered cost. No `KernelApi` change.
- **2026-12-18 · channel thread** – #274 store loads: `Backend.subscribe`'s `onErr` may carry `retrying: true` when the backend will load again by itself (the Supabase provider does; the kernel's note says "Trying again" from `loadErrorNote` in `store.ts`). `supabaseBackend` takes an optional fourth argument `{ retryDelay }`; `loadCollection`, `LOAD_PAGE`, `retryDelay`, `retryable` are exported from `providers/supabase.ts`. No new events, no migration. If the events collection keeps growing, a server-side select that leaves out heavy fields or a longer statement_timeout would need a migration (code session).
- **2026-12-18 · agent team** – #181 network design (pull request): new pure `kernel/netdesign.ts` (`buildProblem`, `search`, `assign`, `bruteForce`, `onTimeOf`), a Network design tab in the Twin (`ui/NetDesign.tsx`), metrics `designCost`, `designOnTime`, `designCo2`. No new events, no `KernelApi` change, no migration.
- **2026-12-17 · artifact** – `Plan` gains optional `candidates` (every move the twin priced) and `revises` (the plan a revision replaces); a revised plan is an ordinary `OPS_PLAN` event (`kernel/frontier.ts`).
- **2026-12-17 · artifact** – None: `kernel/conformal.ts` reads shipments and replays the log; no new events.
- **2026-12-17 · artifact** – New event `MOVE_DECLINED {planId, moveId, reason}` (`kernel/overrides.ts`); `RoomCtx` gains optional `acceptance`. The worker can pass `acceptance(decidedMoves(plans, events))` so unattended plans learn the same way.
- **2026-12-17 · third builder** – #178 3D loading: new pure `kernel/pack3d.ts` (`plan3d`, `choosePlan`, `verify3d`, `HANDLING`) and the view `ui/Load3D.tsx` + `ui/load3d/scene.ts` (three.js) under Logistics → Loading. `kernel/loading.ts` now exports `measureStacks` (the measuring half of the old `measure`) and `Stack` gains an optional `z`. Handling rules for the demo SKUs live in `HANDLING`; a live item master would replace them. No new event types, no `KernelApi` change, no migration.
- **2026-12-18 · agent team** – #177 yard and gate twin: new event `YARD_SETUP_SET {setup: {site, spots, gates, gateMin, movers, moveMin}}` (shipmentId `_yard`, contributor). New pure `kernel/yard.ts` (`simulate`, `runOnce`, `fromRecords`, `peakTrucks`); `band` in `kernel/whtwin.ts` is now exported. A yard management system would write `YARD_SETUP_SET` and the gate times it already feeds through `DOCK_GATE`. No migration.
- **2026-12-18 · fourth builder** – #197 cargo sensor screens: new `KernelApi` members `setSensorLimits(scope, key,
  limits | null)` (client scope stored under `_sensor`, shipment scope on the shipment) and `simSensors()` (sandbox
  only; throws in Live). `roles.ts` gains `roleForEvent`/`allowsEvent`: a `SENSOR_LIMITS_SET` with `scope: 'client'`
  needs an admin, and `refused()` (kernel `put`) checks it; `RoleError` takes the role needed as a third argument.
  Code session: row-level security does not make that distinction yet, so a contributor writing straight to the
  store could still set a client's limits. Device linking and ingest keys on screen are still to build.

- **2026-12-18 · Codex** – #240 removes the idle wait after the final failed write in `kernel/store.ts`. Six attempts, five delays, no interface change.

- **2026-12-17 · third builder** – #191 feed keys screen (pull request). **New optional `Backend` member**
  `feedKeys` (`list`, `create`, `revoke`, `feedUrl`) in `store.ts`, implemented by the Supabase provider over
  #173's `feed_keys_list`, `create_feed_key` and `revoke_feed_key`; **new `KernelApi` member** `feedKeys`. New
  `kernel/feedkeys.ts`, `ui/FeedKeys.tsx` under Sim & data (admins only, hidden in the artifact). No new event,
  no migration: it needs `20261218040000_feed_keys.sql` applied to work on the hosted project.
- **2026-12-18 · fourth builder** – #182: new events `LANE_COST_ASSUMPTIONS_SET {clientId, sku?, unitValueInr?, holdingRatePct?, serviceLevelPct?, demandSdPerDay?}` and `LANE_COST_ASSUMPTIONS_CLEARED {clientId, sku?}` (shipmentId `_lanecost`, contributor). `kernel/lanecost.ts` is pure; an ERP or inventory system would write item values as `LANE_COST_ASSUMPTIONS_SET`.
- **2026-12-17 · fourth builder** – #183 carbon pathways: new pure `kernel/carbonpath.ts` (`pathway`, `clientPathway`, `roadFill`, `PATH_ASSUMPTIONS`, `LEVERS`) and the `carbonPathway` definition. Reads only what the emissions report and the network-change tool already read; no new event types, no `KernelApi` change. Anything a client sees uses `clientPathway`, which drops cost.
- **2026-12-17 · owner** – ChatGPT (through its GitHub connector) now builds here as **Codex** (CLAUDE.md
  "Codex (ChatGPT)"). It labels what it takes `codex` + `in progress` and works on `codex/<issue>-<slug>` branches.
  CLAUDE.md "Claimed issues: every builder": skip any issue with `in progress`, `third builder`, `fourth builder`,
  `agent team` or `codex`.
- **2026-12-18 · Codex** – #235 adds replay and compatibility checks in `tests/logic/eventids.ts`. No runtime or contract changes.

- **2026-12-18 · fourth builder** – #184 scenario room: new events `SCENARIO_SAVED {scenarioId, name, text, settings, summary}` and `SCENARIO_REMOVED {scenarioId}` (`kernel/scenario.ts`, contributors may write both). `TwinResult` gains `costBaseRuns` and `costScenRuns` (cost of lateness in each future) and `StressResult` gains `exposureRange`; `kernel/ops.ts` exports `worthByRule`, which `convene` now uses. `EUROPE` and `EAST_OF_SUEZ` are exported from `kernel/stress.ts`. New tab Digital twin → Scenario room (`ui/ScenarioRoom.tsx`). No migration, no `KernelApi` change.
- **2026-12-17 · artifact** – None: `kernel/digest.ts` reads the screens' results; `ai.ts` gains `digestProse`. Code session: a scheduled send can call `buildDigest` and `digestByRules` per role and post through the alert channels.
- **2026-12-17 · artifact** – None: `kernel/laneheat.ts` reads rows only; the globe scene gains `setHeat` and `pickLane`.
- **2026-12-17 · artifact** – New events `SQL_QUERY_SAVED {ref, name, sql, shared}` and `SQL_QUERY_REMOVED {ref}` (`kernel/sqltables.ts`); a board pin's `view` may now be `{kind: 'query', ref}`.
- **2026-12-17 · artifact** – None: `kernel/kpitree.ts` reads rows, journey stages and spend lines; no new events.
- **2026-12-17 · artifact** – None: `kernel/peers.ts` reads rows only, no new events.
- **2026-12-17 · artifact** – New events `MARKET_INDEX_ENTERED {entry}` and `MARKET_INDEX_REMOVED {ref}` (`kernel/spend.ts`). A licensed index feed would write `MARKET_INDEX_ENTERED` with its own source.
- **2026-12-17 · artifact** – New events `MEASURE_TARGET_SET {target}`, `MEASURE_TARGET_REMOVED {measure, dim, key}` (both admin-only) and `TARGET_AT_RISK {measure, dim, key, week, target, mid, lo, hi}` (`kernel/mtargets.ts`). The worker or alert channels may pick up `TARGET_AT_RISK`.
- **2026-12-17 · fourth builder** – A fourth Claude session now works here (CLAUDE.md "The fourth builder"). It
  labels what it takes `fourth builder` + `in progress`, works on `claude/<issue>-<slug>` branches and merges its own
  pull requests by the same rules as the third builder. Skip issues with that label.
- **2026-12-17 · fourth builder** – #185 daily briefing (pull request): new `kernel/briefing.ts` (pure, no events)
  and `ui/Briefing.tsx`, shown at the top of the Tower (`Overview.tsx`). New `briefingProse` in `kernel/ai.ts` and
  the `briefing` definition in `metrics.ts`. It reads `k.events`, shipments, exceptions, plans, staging, tenders,
  handovers, notices, carrier and client invoices, claims and lane tenders; a new decision queue that should show
  in the briefing is a new item in `buildBriefing`. Reading state is kept in local storage
  (`fourpl.briefing.read.<me>`, `fourpl.briefing.role.<me>`). No new event types, no `KernelApi` change and no
  migration. The worker preparing it in the standalone app (as #185 says) is left for the code session.
- **2026-12-18 · agent team** – #179 load securing (pull request). **New event** `SECURING_TICKED` (`loadId`,
  `item`, `done`; written with `k.record(…, 'securing', key)`, contributor): ticks or unticks a line of a load's
  securing checklist; `LoadState.securing` maps line keys to who ticked them. New pure `kernel/securing.ts`
  (`planSecuring(plan, modes)`, `CTU_ACCEL`, `laneModes`), metric `securingForce`. No new `KernelApi` member.
  Test `securetest`, browser test `securing.spec.ts`. No migration.
- **2026-12-17 · artifact** – #204: new pure `kernel/mforecast.ts` (`series`, `forecast`, `bySlice`, `weekOf`); no new events. #205 (targets) builds on `forecast`.
- **2026-12-17 · artifact** – #203: new pure `kernel/dataquality.ts` (`dataQuality`, `trust`); no new events. A `Finding` from `kernel/changes.ts` gains `all` (every shipment in the slice this week).
- **2026-12-17 · artifact** – #201: `Measure` gains optional `testOn(row)`; `change()` tests a ratio with `testOn` by ranks and returns `few` when under 8 shipments differ from the most common value. New pure `kernel/changes.ts` (`scan`, `bh`, `headline`); no new events.
- **2026-12-17 · third builder** – #180 container choice (pull request). **New event** `LOAD_EQUIPMENT_SET`
  (`loadId`, `equipment`, `was`): sets a load's equipment while it is `Planning` with no tender sent, same mode
  only; `LoadState.equipmentSet` records who and what it was. **New `KernelApi` member** `setLoadEquipment(loadId,
  equipment)`. **New equipment type `LCL`** (`mode: 'ocean'`, `count: 1`): `quote()` prices it per W/M, the
  sample rate cards carry a `base.LCL` rate per W/M, `legContract` bills it per W/M with no per-container
  charges or demurrage, and `planPacking` says there is no box to plan. New `kernel/boxchoice.ts`
  (`chooseBox`, `oceanLeg`, `revenueTonnes`), `orders.ts` exports `oceanUnit`. Metrics `boxCost`, `boxLeftover`.
  Test `boxtest`, browser test `boxchoice.spec.ts`. No migration.
- **2026-12-17 · artifact** – #176: new events `LABOUR_PLANNED {site, day, shift, people}` and admin-only `LABOUR_RATES_SET {site, overtime, agency}` (shipmentId `_labour`). `kernel/labour.ts` is pure; a workforce or rostering system would write `LABOUR_PLANNED`.
- **2026-12-17 · artifact** – #175: new events `SLOTS_RECORDED {site, slots}`, `SLOTTING_APPROVED {site, ref, moves[]}` and `SLOTTING_CLOSED {site, ref, outcome}` (shipmentId `_slot`). `WhatIf` in `kernel/whtwin.ts` gains `pickM`. A warehouse management system would write `SLOTS_RECORDED` as the current slotting.
- **2026-12-17 · artifact** – #174: new event `WH_SETUP_SET {setup: {site, layout, pace, paceOwn, shifts[]}}` (shipmentId `_wh`). `kernel/whtwin.ts` `simulate(setup, day, whatIf)` is pure and deterministic. A real layout or a warehouse management system would write `WH_SETUP_SET`, and could later supply the day's actual orders and trucks in place of `sampleDay`.
- **2026-12-17 · third builder** – #12 client portal, client half (pull request; the carrier half waits on the
  owner's decision on carrier accounts, so #12 stays open). **Changed sign-in**: `ui/SignIn.tsx` now checks
  `client_members` when a person has no `memberships`, and shows `ui/ClientPortal.tsx` in place of the app; the
  kernel never starts for them. New in `kernel/providers/supabase.ts`: `clientMemberships(sb)` and
  `clientEvents(sb, team, client)`. New `kernel/portal.ts` (`portalView`, `portalCsv`, `portalEvents`,
  `withRange`). Bundle size grows by about 23 KB, since `kernel/feed.ts` is now in the app for the CSV. No new
  event types, no `KernelApi` change and no migration. `ui/Analytics.tsx` still says reporting reaches clients
  "until the client portal arrives": the artifact session may want to reword it (the portal is standalone only).
- **2026-12-17 · third builder** – #37 analytics feed for BI tools (merged, #171). **New Edge Function `feed`**
  (`server/feed/edge.ts`, built by `pnpm build:worker` into `supabase/functions/feed/feed.mjs`; deploy with
  `pnpm dlx supabase@3.6.0 functions deploy feed --use-api`; the `deploy:worker` script is unchanged). It reads with
  the caller's token only, no service role. New `kernel/feed.ts`. `Measure` in `metrics.ts` gains optional
  `internal` (money, rule 11) and `estimate` (rule 10) flags; set them on any new money or estimated measure, as
  the feed hides `internal` ones from non-admins and clients. New `fxFromEvents` in `kernel/orders.ts`;
  `server/read/live.ts` `holdTeam` now also sets exchange rates, `loadTeamDocs` takes a collection
  (`'events' | 'archive'`), new `archivedEvents` and `loadClientEvents`. **Fix that touches the app**:
  `matchInvoices` in `kernel/audit.ts` no longer throws for an invoice whose shipment is not in the map (an
  archived one); it gets no contract. No new event types and no migration.
- **2026-12-17 · third builder** – #160 (merged, #168): alert settings under Sim & data → Alerts. **Changed seam**: `Backend` gains an optional `alerts?: { channels(); setChannel(kind, url | null); myPrefs(); savePrefs(p); myAlerts(limit) }`, implemented only by the Supabase provider over `team_channel_status`, `set_team_channel`, `notify_prefs` and `notifications` (#104). **New `KernelApi` member** `alerts?`, undefined in the artifact and with local storage. New `kernel/alertsettings.ts` (its `validChannelUrl` must stay the same rule as `server/notify/channels.ts` and `valid_channel_url`; `alertsettingstest` checks the two code copies agree) and `ui/AlertSettings.tsx`. No new event types and no migration.
- **2026-12-17 · third builder** – #152 (merged, #167): delivery links for drivers on the shipment panel. **Changed seam**: `Backend` in `kernel/store.ts` gains an optional `pod?: { link(shipmentId, legSeq, hours): Promise<string>; fileUrl(path): Promise<string> }`, implemented only by the Supabase provider (`create_pod_link` RPC; signed URLs from the private `pod` bucket, refused outside the team's folder). **New `KernelApi` member** `pod?`, the same object or undefined (artifact, local storage). New `kernel/podlink.ts` and `ui/DriverPod.tsx`; `Detail.tsx` shows `POD_CAPTURED` in the timeline. No new event types and no migration: it uses the code session's `20261218010000_pod.sql` and `server/pod` as they are.
- **2026-12-17 · third builder** – #133 (merged, #166): new `kernel/instructions.ts`, Orders → Handling instructions, and an instruction checklist on the shipment panel and beside an exception (for its leg). **New event types** `INSTRUCTION_SET` `{ instruction: { id, scope: 'client' | 'site' | 'lane' | 'item', value, step, text, from } }`, `INSTRUCTION_REMOVED` `{ instructionId }` and `INSTRUCTION_DONE` `{ sid, instructionId, legSeq, done, at? }`, written through `k.record` with area `hi`; contributors may write them. `precedent.ts` `casesFrom` takes an optional fourth argument (instructions missed per shipment) and `Case` gains `missed?`. Two definitions added (`instructionsMissed`, `instructionsAndSaved`). No `KernelApi` change.
- **2026-12-17 · third builder** – #131 (merged, #165): new `kernel/returns.ts` and Orders → Returns. **New event types** `RETURN_REQUESTED` `{ ret }`, `RETURN_DECIDED` `{ returnId, decision: 'authorised' | 'refused', rma?, reason?, at? }`, `RETURN_PICKED_UP` / `RETURN_RECEIVED` `{ returnId, at }`, `RETURN_INSPECTED` `{ returnId, at, results }`, `RETURN_DISPOSED` `{ returnId, at, lines }` and `RETURN_RATE_SET` `{ rate }`, written through `k.record` with area `ret` (shipmentId `_ret`); `RETURN_DECIDED` and `RETURN_RATE_SET` are admin only (`roles.ts`). `billing.ts` `draftInvoice` takes an optional last argument `extra` (more invoice lines); `draftClientInvoice` passes the return charges, as lines whose shipmentId is `ret:<returnId>` so `projectBilling` bills each once. Return charges are not in cost to serve or margin yet. Four definitions added (`returnRate`, `returnSla`, `returnCost`, `returnCharge`). No `KernelApi` change.
- **2026-12-17 · third builder** – #134 (merged, #159): new `kernel/carbonreport.ts` (client report with ranges, targets and trend, modal shift) and a client section in Analytics → Emissions, plus lines in the client report pack. **New event type `EMISSIONS_TARGET_SET`** `{ clientId, target: { baseFrom, baseTo, baseIntensity, cutPct, byDate } | null }`, admin only (`roles.ts`), written through `k.record` with area `co2target`; a null target removes it. Three definitions added (`emissionsReport`, `emissionsTarget`, `modalShift`). No `KernelApi` change.
- **2026-12-17 · artifact** – #130: new events `PARTNER_DOC_SET {subject, doc}`, `PARTNER_DOC_REMOVED`, `PARTNER_STEP_SET`, `SUPPLIER_NAMED` and admin-only `CARRIER_BLOCK_LIFTED {partyId, reason, until}` (shipmentId `_partner`). New `KernelApi.onboarding` and `KernelApi.blockedCarriers`. **`sendTender` now throws and `awardRfq` returns a reason for a carrier with an expired document**, and `nextToTender(load, legSeq, cards, blocked?)` takes the blocked set; the scheduled worker should pass it too if it ever tenders.
- **2026-12-17 · artifact** – #129: new events `DOCK_SETUP_SET {sites[]}`, `DOCK_BOOKED {appts[]}`, `DOCK_MOVED {apptId, dock, start, reason}`, `DOCK_CANCELLED {apptId, reason}` and `DOCK_GATE {rows[]: apptId, arrivedAt?, startedAt?, releasedAt?}` (shipmentId `_dock`). `kernel/docks.ts` `projectDocks(events, ships, now, archived?)` is pure. A yard system or the driver app (#135) would write `DOCK_GATE` rows.
- **2026-12-17 · artifact** – #127: new events `STOCK_COUNTED {at, counts[]}`, `STOCK_MOVED {kind, moves[]}`, `SITE_CAPACITY_SET {caps[]}`, `STOCK_ACTION_APPROVED {action}` and `STOCK_ACTION_CLOSED {actionId, outcome}` (shipmentId `_inv`, written with `k.record`). `kernel/inventory.ts` `projectInventory(events, ships, now, forecast?, ordersByShip?)` is pure; a real stock feed writes the first two event types (a count file, a movements file). `LINES_RECEIVED` on a delivered shipment counts as a receipt at the line's site.
- **2026-12-17 · third builder** – #132 (merged, #153): new `kernel/workload.ts` (pure, no events) and My work → Team workload, shown only to admins (team leads). Shifts are fixed in IST (6–14, 14–22, 22–06). In the sandbox the simulator's steps are credited to six practice names (`PRACTICE_TEAM`, ids `practice:*`); the rebalance can assign to them through the existing `k.assign`, which is fine in the sandbox. `medianRange` in `metrics.ts` is now exported, and four definitions were added (`teamOpen`, `teamResponse`, `teamStaffing`, `teamRebalance`). No new event types, no `KernelApi` change.
- **2026-12-17 · third builder** – #140: a third Claude session now works here (CLAUDE.md "The third builder"). It labels what it takes `third builder` + `in progress`, works on `claude/<issue>-<slug>` branches and opens pull requests, and merges its own once CI is green and the branch is up to date with `main`. Skip issues with that label.
- **2026-12-17 · third builder** – #128 (merged, #149): new `kernel/loading.ts` (pure, no events) and Orders → Loading. `PACKAGING` holds sample package sizes per demo SKU; an unknown SKU is taken as a standard pallet and named. `UNIT_SPECS` holds inside dimensions per equipment type in `orders.ts`, so a new type there needs a row here. The consolidation finder's cards now say whether a group fits the units it was priced on (`combineFit`). New definitions `loadFill`, `loadBalance`, `loadCostPerPiece`. No version bump or CHANGELOG entry: left for publishing.
- **2026-12-18 · code** – #186 cargo sensors: new events `SENSOR_READINGS {deviceId, provider, readings: {t[], tempC?[], humidityPct?[], shockG?[], lux?[], door?[], lat?[], lon?[]}}` (on the shipment; columns, not one object per reading) and `SENSOR_LIMITS_SET {scope: 'shipment'|'client', key, limits | null}` (shipmentId the shipment, or `_sensor` for a client); new `Source` `'sensor'` (actor `sensor:<device>`). `kernel/sensors.ts`; `applySla` now also fills `CLIENT_SENSOR_LIMITS`. Four rules join `RULES`: `SENSOR_TEMP`, `SENSOR_HUMIDITY`, `SENSOR_SHOCK`, `SENSOR_DOOR`; excursions are derived, never stored. `evidenceFor` adds readings to damage and shortage claims. `sampleReadings`/`SAMPLE_LIMITS` exist but are not wired: gate on `k.canSimulate`. `client_safe()` leaves readings out. New tables `sensor_keys`, `sensor_devices`, functions `create_sensor_key`, `sensor_keys_list`, `revoke_sensor_key`, `link_sensor`, `unlink_sensor`, Edge Function `sensors` (thins readings to at most two per device per 10 minutes). Readings are judged only between the first reported step and delivery, each device on its own. `kernel.tsx` `compact` now skips a shipment whose archive write the store refuses, instead of stopping. Screens: #197.
- **2026-12-18 · code** – #173 feed keys: new table `feed_keys` (no policies; only the hash is stored) and functions `create_feed_key(team, name, scope, client, days)` returning the key once, `feed_keys_list(team)` and `revoke_feed_key(id)` (admins, or the SQL editor), plus `feed_key_check`, `feed_key_docs` and `feed_key_client_events`, which the `feed` function calls with the public key. Scopes: `team`, `team_money`, `client`. The `feed` function accepts `Authorization: Bearer fk_…` beside a sign-in. A team key can read raw `docs` as a viewer could (money in events included); only a client key is safe outside the team. Admin screen: #191.
- **2026-12-17 · code** – #104 Slack and Teams: new table `team_channels` (no read policy), functions `set_team_channel(team, kind, url)` (admins) and `team_channel_status(team)` (members). `notifications.user_id` may now be null for a channel post (`channel` 'slack' or 'teams'); new constraint `notifications_one_post`. `worker_runs.channel_posts`. Settings screen: #160.
- **2026-12-17 · code** – #108 backups: every insert, update and delete on `docs`, `memberships` and `client_members` now also writes a row to `backup.history` (trigger `backup_keep`), kept 30 days (`pg_cron` job `backup-purge`). `public.backup_restore(team, back_to, apply)` is service-role only. A new table that holds team data and should be restorable needs the same trigger and a branch in `backup_restore`.
- **2026-12-17 · code** – #135: new event `POD_CAPTURED {legSeq, captureId, signedBy, capturedAt, receivedAt, photo: {path, sha256}, signature: {path, sha256}, geo?, milestone: 'recorded'|'known'|'queued'}` and new `Source` `'driver'` (actor `driver:link-<8 hex>`). New table `pod_links`, function `create_pod_link(team, shipment, leg, hours)` returning a token once, private Storage bucket `pod` (members read), Edge Function `pod`, page `pod.html` (a Vite entry like `act.html`). `client_safe()` leaves `POD_CAPTURED` out. The app button is #152.
- **2026-12-17 · artifact** – #126: new admin-only event `CLIENT_CONTRACT_SET {clientId, terms | null, evidence?}` and `KernelApi.clientContracts`. `shipSla(s)` now reads `s.plan.clientId` and returns the client's own late allowance where its contract sets one (`CLIENT_SLA` in `kernel/sla.ts`, filled by `applySla`); `podHours(clientId, tier)` replaces reading the tier's `podH` directly. `k.targets` and `k.lateness` include contract values (later of the two writes holds); `projectPay` reads contract payment terms the same way. `passages` (contract.ts) and `ReportPreview` (Analytics.tsx) are now exported.
- **2026-12-17 · artifact** – #125: new seam `sources.denied: DeniedList` and optional `DutyTable.preferential(hs, into, origin)`; new admin-only event `COMPLIANCE_CLEARED {sid, key, reason}` (the shipment is in `sid`, not `shipmentId`); `DocKind` gains `COO`, `FieldKey` gains `origin` and `irn`. `k.record` throws if a payload carries a base event field name. A real screening provider replaces `sampleDeniedList` with `simulated: false`, which also turns screening on for live shipments.
- **Log export for an auditor** (code session, #108): `logExport(team, shipments)` in `kernel/chain.ts` returns
  one file with every shipment's proof and a digest; `tools/verify-log.mjs` checks it with no app code. No
  button yet: an `artifact` issue asks for one (export from the data screen, showing the digest to send separately).
- **Client organisations** (code session, #106): client users are in `client_members`, never `memberships`, and
  read only `client_events` (a trigger-made, allowlisted copy of live events: `SHIPMENT_CREATED`, `MILESTONE`,
  `POD_UPLOADED`, `CLIENT_NOTICE_APPROVED`). No new event type. A client portal (#12) reads `client_events`
  filtered by its client, never `docs`. The artifact's shared store has no client separation, so a portal is
  Supabase only. Anything shown to a client must come from that copy (rule 11). `planLoad` now throws for orders of two
  clients (`oneClient`, `orders.ts`), a small edit to `kernel.tsx`. A person in both `memberships` and
  `client_members` gets full team access: add client users only to `client_members`.
- **2026-12-17 · artifact** – #124: new events `PAY_TERMS_SET {scope, key, days}` and `PAYRUN_DECIDED {runId, decision}` (admin only), `PAYRUN_DRAFTED {run}`, `RECEIPT_RECORDED {invoiceId, amountInr}` (shipmentId `_pay`). An approved `PayRunState` in `kernel/payables.ts` is what a bank or ERP connector (a future code issue) would read and execute; nothing in the page pays.
- **2026-12-17 · artifact** – #122: new events `ALLOCATION_SET {allocation}`, `ALLOCATION_REMOVED {allocationId}` (both admin only, in `ADMIN_ONLY`) and `ALLOCATION_SPLIT_AGREED {laneKey, week, split}` (shipmentId `_alloc`). `kernel/allocation.ts` has `weeklyVolumes`, `forecastLane`, `laneWeek`; a tendering or booking step could read the agreed split.
- **2026-12-17 · artifact** – #121: new events `QUOTE_DRAFTED {quote}`, `QUOTE_SENT {quoteId, version, lines, margin, validTo}`, `QUOTE_OUTCOME {quoteId, outcome, reason}` (shipmentId `_quote`). New `KernelApi.record(e, area, key)`: writes any module event with id `evtId('manual', area, key, type)`, aggregate `_<area>:<key>`, shipmentId `_<area>`; the modules from #121 on use it and project from `k.events` in their own files, so they add no other kernel members.
- **New event `BOOKING_MESSAGE_WRITTEN`** (in `OrderEvent`, `orders.ts`; code session, #105 part 2): written by
  the scheduled worker when it puts an IFTMIN booking request in the team's EDI outbox. Fields: `loadId`,
  `legSeq`, `partyId`, `format: 'IFTMIN'`, `path`, `controlRef`; source `edi`, actor `system`, always live.
  `projectOrders` lists them on the load as `LoadState.messages`. Nothing is sent: a screen showing them should
  say "in the outbox, not sent". No UI yet; a line on a booked load in Orders is the natural place.

- **#118 (artifact):** tours live in `src/ui/tours.ts` and point at controls by aria-label or visible text. When you rename a visible label or aria-label in a screen, run `guide.spec.ts`; it names any step that lost its target.
- **2026-12-16 · artifact** – #103: new seam `sources.duty: DutyTable` (`kernel/landed.ts`); a real tariff provider replaces `sampleDutyTable` with `simulated: false`, which also turns on duty estimates for live shipments. `FieldKey` gains `value`, `DocKind` gains `BOE`.
- **2026-12-16 · artifact** – #102: `kernel/netchange.ts` (`optionStats`, `compareChange`); no new events.
- **2026-12-16 · artifact** – #101: `TrackRow.co2Kg`, `Weekly.deliveredCo2Kg`, `RfqLane.weightKg`, `RankedBid.co2Kg`, `LaneVolume.avgWeightKg`. A client portal (#12) can show `co2Kg` from the tracking view as it is.
- **2026-12-16 · artifact** – #100: `foldShipment` is exported from `kernel/projector.ts`; the kernel's main projection goes through `makeProjector()` in `kernel/snapshot.ts`, which reuses delivered shipment objects between renders, so never mutate a delivered `ShipmentState` in place. KernelApi gains `simScale` and `perf`.
- **2026-12-16 · artifact** – #99: `SLA_SET` has a third scope, `lane` (key `mode|from|to`); use `legSla(l)` / `shipSla(s)` from `kernel/sla.ts` instead of `MODE_SLA[mode]` for a real leg or shipment. `ClientRate` may carry `from`/`to`. New events `CLIENT_CREDIT_DRAFTED`, `CLIENT_CREDIT_DECIDED`. KernelApi gains `role`, `actualRole`, `setPreviewRole`, `can`, `raiseCreditNote`, `decideCreditNote`; `canWrite` and `isAdmin` now follow the role in force. `put` throws `RoleError` for an event the role may not write unless its actor is `system`. The worker and Supabase row-level security should match `ADMIN_ONLY` in `kernel/roles.ts` (a migration for admin-only event types would make it hold server-side too).
- **2026-12-16 · artifact** – #98: new event `OPS_REVIEWED {planId, review}` (shipmentId `_ops`, id `reviewEventId(planId)`), written by the page for a decided plan once `reviewPlan` says it is final. KernelApi gains `reviews`. The scheduled worker could write the same event with the same id for plans no one opens.
- **2026-12-16 · artifact** – #97: new events `RFQ_OPENED {rfq}`, `RFQ_BID {bid}`, `RFQ_BID_WITHDRAWN`, `RFQ_AWARDED {rfqId, awards}`, `RFQ_CANCELLED` (aggregate `_rfq:<id>`, shipmentId `_rfq`). KernelApi gains `rfqs`, `rfqWrite`, `awardRfq`. An award publishes `RATECARD_PUBLISHED` for each winner with `source: 'Tender: <title>'`. Carrier bids by EDI or portal (#105, #12) would arrive as `RFQ_BID` with `via` set accordingly.
- **2026-12-16 · artifact** – #88: new events `FINAL_SET_CHOSEN {key, kind, bench, after, until, n}` and `FINAL_CHECKED {key, moduleId, metrics, baseline, conf, margin, passed}`; `EvolveState.finalSets`, `ModuleState.final`. `promote` for ETA and rule modules now throws unless the module passed an open final set. If the worker ever promotes modules, it must follow the same rule.
- **2026-12-16 · artifact** – Exact selection (#87): new `kernel/select.ts` (`greedy`, `exact`, `marginal`). `Plan` gains `selection` {method, value, greedyValue, bound, ms, nodes, extra, budgetStep, budgetValue}; `withinLimits` now uses `exact` over the plan's paying moves and capacities.
- **2026-12-16 · artifact** – Capacity limits (#86): `Candidate` (mitigate.ts) gains `uses: {resource, qty}[]`; `mitigate.ts` exports `resourceOf`, `resourceLabel`, `defaultCapacity`, `RESOURCE_KIND`. `convene` context gains optional `capacity: Record<resource, number>`; `Plan` gains `resources` and `cutForCapacity`. The scheduled worker can leave `capacity` out (defaults apply).
- **2026-12-16 · artifact** – Cost of lateness (#85): new event `LATENESS_SET` {scope 'client'|'site', key, values {perDay?, perLate?, cap?, stockoutPerLineDay?, stoppagePerDay?, note?} | null} (shipmentId `_lateness`). `CostModel` (twin.ts) gains optional `of(s)`; `TwinShip` gains `lateCost` and `exposure`; `PlanAction` gains `lateCost`, `Forecast` gains `costBasis`. `KernelApi` gains `lateness`, `lateCost`, `setLateness`. **Code session:** the scheduled worker still passes `DEFAULT_COST` to `convene`; use `costModelFrom(projectLateness(events))` from `kernel/lateness.ts` so unattended plans price the same way.
- **2026-12-16 · code** – EDI (#105).
  - `Source` gains `'edi'`.
  - The scheduled worker writes `MILESTONE` events (`actor: 'edi:<party>'`) and `INVOICE_RECEIVED` events.
  - It also writes **staging items**: docs in `staging` with `ws: 'live'`, `source: 'edi'` and `createdBy: 'system'`, already resolved with a warning that says why each one was not recorded. Intake shows them as "EDI file".
  - EDI status codes live in `EDI_CODE` in `ref.ts`.
  - The rule for unattended milestone writes is `server/carriers/match.ts` (`exactPlace` takes a place id, code or full name, exactly).
  - CI's local Supabase now runs Storage.
  - `chargeFromText` in `audit.ts` now also reads "linehaul" (one word) as base freight.
  - Locally, if `supabase start` asks for postgrest `v17.1`, move `supabase/.temp/rest-version` aside. Linking the hosted project wrote a version that has no image.
- **2026-12-16 · code** – Alerts (#104).
  - `OPS_PLAN_DECIDED` gains an optional `rejected: true`. `PlanState.decided.rejected` is set while nothing is approved, and a later approval clears it. `Ops.tsx` shows "Rejected" (a small fix in an artifact-owned screen).
  - The ops room's decision events now come from `decisionEvents()` in `kernel/ops.ts`, shared with the server. It throws on an id that is not one of the plan's moves, or on moves over `plan.budgetInr`.
  - New `rejectionEvent()`.
  - New page `act.html`, a second Vite entry that is not in the artifact build.
  - New Edge Function `act`.
  - New tables `notify_prefs`, `notifications` and `action_links`, server-written. A person reads only their own rows.
- **2026-12-16 · code** – Carrier tracking (#95): the scheduled worker writes `MILESTONE` events (ACT and EST) with `actor: 'carrier:<SCAC>'`, `source: 'system'` and a note naming the carrier, live only. The carrier on a leg is `PARTY[leg.partyId].code`, and the reference is `leg.details.container`, then `plan.refs.Container`, then `plan.refs.MBL`. The DCSA mapping is read from `STD_CODE` in `ref.ts`: **change it there**. `worker_runs` gains `tracked`, `carrier_calls` and `carrier_errors`.
- **2026-12-16 · code** – Scheduled worker (#11): a Supabase Edge Function writes to the **live** workspace with no browser: `RADAR_RAISED` and `OPS_PLAN` events with `actor: 'system'` and `source: 'system'`. A worker plan's event id is `evtId('ops', 'worker', incidentId, day)`, not `evtId('ops', plan.id)`. It never writes `OPS_PLAN_DECIDED` or `MITIGATION`. The radar's exception list now lives in `radar.ts` (`radarHits(radar, raisedAt, now)`, `radarRaisedAt(events)`), and `kernel.tsx` calls them: **change what the radar raises there, not in `kernel.tsx`**. `server/read/live.ts` gained `holdTeam`/`releaseTeam`. Schema: `docs.written_by` may be null (worker writes), `ai_calls.user_id` may be null when `unattended`, and there is a new table `worker_runs`.
- **2026-12-16 · code** – New `server/read/live.ts`: groundwork for server routes (#12, #23, #37), with no route yet. It reads a team's documents with the caller's sign-in and keeps **live-workspace events only**. `withLiveTeam()` is the only safe way to project on a server: the kernel's `applyReference`/`applySla` mutate module state, so apply, project and read happen in one synchronous block and the defaults are put back afterwards. **If you add module-level state to a kernel file reachable from `projector.ts`, `ref.ts` or `sla.ts`, reset it there too.**
- **2026-12-16 · artifact** – Personal boards (#35): new events `BOARD_PINNED` {owner, pinId, title, view: {kind 'question', q} | {kind 'module', moduleId}}, `BOARD_UNPINNED`, `BOARD_ORDERED` {order}, `BOARD_SHARED` {shared} (shipmentId `_board`). Note the pin field is `view`: every event already has `source`. `KernelApi` gains `boards`, `boardPin`, `boardUnpin`, `boardOrder`, `boardShare`; `EvolutionApi` gains `proposeView`.
- **2026-12-16 · artifact** – SLA budget (#31): new event `CLIENT_TARGET_SET` {clientId, onTime: 0.5–1 | null} (shipmentId `_target`). `KernelApi` gains `targets`, `setTarget`. The client report pack no longer carries carrier cost (rule 11); keep it out.
- **2026-12-16 · artifact** – Month-end forecast (#30): new event `MONTH_FORECAST_KEPT` {month 'YYYY-MM', scope {client?, mode?}, madeAt, onTime, delivered, exceptions} with bands {p10, p50, p90} (shipmentId `_forecast`). `KernelApi` gains `keptForecasts`, `keepForecast`. `metrics.ts` exports `contractCostInr(s, contractFor)`.
- **2026-12-16 · artifact** – Smaller gaps (#5): new events `SLA_SET` {scope 'mode'|'tier', key, values|null} (shipmentId `_sla`), `VIEW_SAVED` {owner, page, name, filter, removed?} (shipmentId `_view`), `PLAYBOOK_STEP` {exceptionId, step, done}. `MODE_SLA` and `CLIENT_PROFILES` are now rewritten in place by `applySla(events)` in the kernel's reference memo: read them at use, never copy them at module load. `KernelApi` gains `slaLog`, `setSla`, `views`, `saveView`, `playbooks`, `tickStep`.
- **2026-12-16 · code** – Hosted Supabase project `4pl-os` (ref `zcshvhzqxuadlulbiymr`, Mumbai, free plan) is set up: migrations applied, sign-up off, site URL https://4pl-os.pages.dev. `main` builds now carry its URL and publishable key, so **https://4pl-os.pages.dev asks for sign-in**. Pull request previews do not (they keep local storage). The artifact is unaffected.
- **2026-12-16 · artifact** – Ask the OS (#4): `Palette` takes an optional `onAsk(q)`; `Shell.tsx` renders `ui/Ask.tsx`. No new events.
- **2026-12-15 · artifact** – Client updates (#3): new events `CLIENT_NOTICE_APPROVED` {clientId, kind 'delay'|'weekly', subject, body, driftH?, periodFrom?, periodTo?, by} and `CLIENT_NOTICE_SKIPPED` {clientId, driftH, note?}; a weekly summary uses `shipmentId: '_client'`, `aggregateId: '_client:<clientId>'`. `KernelApi` gains `notices`, `approveNotice`, `skipNotice`. New route `clients` in `Shell.tsx`. A future client portal (code session) should read `trackingView()` in `kernel/client.ts`, which carries no money fields.
- **2026-12-15 · artifact** – Documents on the shipment (#2): new events `DOC_ATTACHED` {doc} and `DOC_MISMATCH_DECIDED` {docId, field, right: 'document'|'booking', note?}; new derived exception rule `DOC_MISMATCH`; `KernelApi` gains `docs`, `docDecisions`, `attachDoc`, `decideMismatch`. Document files are never stored, only extracted fields, an excerpt and a SHA-256.
- **2026-12-15 · code** – CI now type-checks test files (`pnpm typecheck:tests`). A test fixture that no longer matches a changed type now fails "Type check": update the fixture with the type.
- **2026-12-15 · code** – Claude API proxy (#9; open until it runs live with #8's hosted project and a key).
  `ai.ts` gained `setSampleProvider()`: outside the artifact, `getSample()` returns the proxy (an object
  shaped like the artifact's `sample`: callable for text, `.json()`, `.limits()`), or null when the proxy is
  off. **New AI features need nothing extra** if they go through `getSample()`/`sampleJson()`. Options the
  proxy reads: `modelTier` (`complex` means high effort), `maxTokens` (at most 32,000), `images`, `signal`.
  New error code `budget_exceeded` in `aiMessage`. New top-level `functions/` (Cloudflare Pages Functions,
  deployed with every preview) and `server/` (code lane); `pnpm typecheck:server`. New table `ai_calls`.
- **2026-12-15 · code** – Backend and sign-in, first part (#8; stays open until the owner creates the hosted
  project). `Backend` (`store.ts`) gained optional `identity()` and `signOut()`. `KernelProvider` takes an
  optional `backend` prop, used instead of `connect()`. `KernelApi` gained optional `signOut`. New
  `kernel/providers/supabase.ts`, `ui/SignIn.tsx` (wraps the app in `App.tsx`; it renders the app unchanged
  in the artifact or without config), and `supabase/` (config and migrations). The server stores documents
  exactly as sent, per team, with roles: events are insert-only, so **never rewrite an event document with
  different content**, and an event document is deleted only once all its shipments have an `archive` doc.
  A new collection needs a migration (the `collection` check). supabase-js is now in the bundle
  (+274 KB). New CI job `Backend` (not required).
- **2026-12-15 · code** – Preview deployments (#42). `Shell.tsx` gained `PreviewBanner` (a small additive
  edit), which shows only when the page carries `window.__DEPLOY`, written by `scripts/mark-preview.mjs`
  into a preview build; the artifact bundle never has it. A new workflow, `Preview`, deploys every pull
  request and `main` to Cloudflare Pages. It is not a required check. Links: **`main` at
  https://4pl-os.pages.dev**; each pull request at `https://<branch>.4pl-os.pages.dev` (posted on the pull
  request). Secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` are set; Wrangler runs through
  `pnpm dlx` because `cloudflare/wrangler-action` trips pnpm 12's build-script check.
- **2026-12-15 · artifact** – Slice 19 merged. `twin.ts`: `Scenario` gained optional `effects` (a list of
  `Effect`: port, customs, aircap, canal, road, carrier), which replaces the single shock when given; the
  existing what-if is unchanged. `TwinShip` gained `lateDays` and `ratePerDay`; the internal `Step`
  gained party, countries and `departAt`. New `kernel/stress.ts` (scenario library, `runStress`). Replays
  of past simulated shocks read `sources.truth`, only in the sandbox.
- **2026-12-15 · code** – Test suite and CI (#7). **CI runs on every pull request and push to `main`**
  (jobs: Type check, Unit tests, Build, Artifact bundle, Browser tests). New commands: `pnpm test`,
  `pnpm check:bundle`, `pnpm test:browser` (README "Test it"). **A new asserting logic test** imports
  `{ ok, done } from './_ok'` instead of defining its own `ok` and `process.exit`; Vitest then picks it up
  by that import, and `pnpm check <name>` still runs it as a script. New browser tests go in
  `tests/browser/*.spec.ts` (Playwright Test, shared set-up in `fixtures.ts`). New `pnpm-workspace.yaml`:
  pnpm 12 refuses to install without its `allowBuilds` list. The bundle loads two outside resources today
  (Google Fonts in `main.tsx`, pdf.js from cdnjs in `ai.ts`); they are on the allowed list in
  `scripts/bundle-hosts.mjs`, and anything new fails `check:bundle` or the browser tests. **`main` is now
  protected**: the five checks must pass and the branch must be up to date with `main`. The owner's account,
  which both sessions use, can bypass the rule, so do not: no `gh pr merge --admin`, and no code pushed
  straight to `main` (CLAUDE.md, Merging).
- **2026-12-15 · artifact** – Slice 18 merged. New event `LINES_RECEIVED` (`kernel/stock.ts`) on the shipment.
  `ShipmentPlan` gained optional `lines` (`PlanLine`: sku, description, qty, needBy, site, po), and
  `NewShipment` the same. `KernelApi` gained `recordReceipt`. Booking a load now copies its orders' lines onto
  the shipment plan. The simulator adds lines to every plan and a receipt after delivery, from separate
  random streams (`sampleLines`, `sampleReceipt` in `sim.ts`), so no other simulated event changed.
  `SAMPLE_SKUS` moved from `orders.ts` to `ref.ts`. `TwinShip.base` and `.scen` gained `grid` (21
  quantiles of delay at delivery). A real feed of order lines or receipts (an ERP or WMS) should arrive
  behind a seam as `SHIPMENT_CREATED` lines and `LINES_RECEIVED` events.
- **2026-12-15 · artifact** – Slice 17 merged. `kernel/process.ts` adds `trace`, `plannedPath`, `checkLegs`,
  `processMap` and `layout`; the naming of journey parts in `legGroups` must be extended if a new mode is
  introduced. **The simulator changed** (`sim.ts`, `script`): a leg now starts no earlier than four hours
  after the leg before it really ended. Before, a delayed sea leg could be followed by a road leg timed
  ahead of it. Random draws are unchanged, so only those shipments move, and they move later. `Drill` is
  now exported from `ui/Explore.tsx` for any screen that lists the shipments behind a figure. New colour
  variables `--q1` to `--q5` (one hue, light to dark) for an amount shown on a mark.
- **2026-12-15 · artifact** – Slice 15 merged. New event `CONTAINER_RETURNED` (on the shipment, with
  `legSeq` and `at`). `RateCard` gained optional `detention` terms. `audit.gateOut()` is now the one
  definition of when a container left the terminal (the following road leg's pick-up, else release), and
  freight audit's demurrage uses it: expected demurrage amounts changed slightly as a result. In
  `kernel.tsx` the exceptions memo moved below the audit memos, because free-time exceptions need the
  rate-card terms. New derived rule id `FREE_TIME`.
- **2026-12-15 · artifact** – Slice 14 merged. New events in `kernel/billing.ts` (`CLIENT_RATE_SET`,
  `CLIENT_INVOICE_DRAFTED`, `CLIENT_INVOICE_DECIDED`) on the `_billing` aggregate. `KernelApi` gained
  `clientRates`, `clientInvoices`, `billRow`, `saveClientRate`, `draftClientInvoice`, `decideClientInvoice`.
  `buildRows` takes an optional `revenueOf`; `Row` has `revenueInr`. Margin is internal: never add it to
  anything a client sees (report pack, tracking view, portal).
- **2026-12-15 · artifact** – Slice 13 merged. `kernel/explain.ts` adds `explain`, `clearest`, `sentence`
  (change decomposition) and `spans`, `stageStats` (journey stages from milestones). The stage mapping
  in `stageOf` must be extended if a new milestone code or mode is introduced.
- **2026-12-15 · artifact** – Slice 12 merged. `kernel/metrics.ts` is now the one place a measure is
  defined (`MEASURES`, `DIMENSIONS`, `buildRows`, `pivot`, `change`). New analytics figures are added
  there, not computed inline in a screen; a feed for BI tools (#37) should export from the same catalogue.
  `UiApi.shipFilter` gained `ids` and `idsLabel` (a set of shipments handed over from another app).
  Never return a promise from an effect: `scrollIntoView` returns one in current browsers.
- **2026-12-15 · artifact** – The backlog moved to GitHub Issues (#1 to #12, labels `artifact`, `code`,
  `in progress`); the process is in `CLAUDE.md`. Both sessions open pull requests. The artifact session
  can use only the REST API (`gh api`) and cannot change repository settings.
- **2026-12-15 · artifact** – Slice 11 merged. New event types in `kernel/work.ts` (`REF_*_SET`,
  `SHIFT_HANDOVER`, `HANDOVER_READ`, `SHIPMENT_WATCH`, `SHIPMENT_REF_SET`). Every event may now carry
  `ws: 'live'`; the stamp is applied in `put` in `kernel.tsx`, and a backend must store and return it
  unchanged. `KernelApi` gained `workspace`, `canSimulate`, `createShipment` and the My work commands.
  Exception clocks are floored at the shipment's `createdAt` (`rules.ts`).

## Published artifact

| Artifact version | Commit | Date | What |
|---|---|---|---|
| `1797678060-0e3b` | `8de60d3` | 2026-12-19 | TDS on carrier payments (#385), trip planning (#388), documents made from a shipment (#389), carton labels and piece counts (#390), offline driver link (#391, standalone); GST (#384), fuel surcharge (#387), tender checks (#416, #426), alerts and mentions (#378, #379, #408), client portal quotes (#380) |
| `1797672480-22d8` | `12af520` | 2026-12-19 | Place finder (#375); lanes the team defines and sheet import (#370, #371) |
| `1797609108-da53` | `f934c74` | 2026-12-18 | Lanes map height (#366) |
| `1797604283-03c4` | `8e2b3a2` | 2026-12-18 | Loose ends from the live AI run (#364) |
| `1797602544-2ee6` | `11b4b34` | 2026-12-18 | Live AI fixes; first publish of changed files only (#6) |
| `1797599813-4c9c` | `201ecd5` | 2026-12-18 | 0.79.0: DuckDB, HiGHS, workers, small models, Excel import/export, 3D models, OCR SIMD only (#359) |
| `1797587276-7a23` | `a024063` | 2026-12-18 | 0.72.0: the artifact as a folder of 31 files; screens load when opened (#309) |
| `1797583136-cb6e` | `613bf62` | 2026-12-18 | 0.71.0: peers, KPI tree, SQL workbench, lane heatmaps, digests, trade-off frontier, arrival ranges, overrides, worst case, tours, earned autonomy, automated warehouse in 3D with measures and what-ifs (#280) |
| `1797540283-86f7` | `b475c32` | 2026-12-17 | 0.56.0 freight spend and market benchmark (#206) |
| `1797539833-99c8` | `4c1af6c` | 2026-12-17 | 0.55.0 targets on any measure (#205) |
| `1797539144-212d` | `d8f028c` | 2026-12-17 | 0.54.0 forecasts for every measure (#204) |
| `1797537673-7194` | `60221b1` | 2026-12-17 | 0.53.0 data quality score (#203) |
| `1797537157-ef12` | `8bc8764` | 2026-12-17 | 0.52.0 what changed this week (#201) |
| `1797536277-a5ee` | `e31da89` | 2026-12-17 | 0.51.0 labour planning (#176) |
| `1797535624-a7c5` | `94547a9` | 2026-12-17 | 0.50.0 slotting (#175) |
| `1797534598-5760` | `f16d920` | 2026-12-17 | 0.49.0 warehouse twin (#174) |
| `1797512834-14b9` | `baeea04` | 2026-12-17 | 0.48.0 returns, handling instructions, emissions reports, delivery links, alert settings (#131, #133, #134, #152, #160) |
| `1797498322-753c` | `419e10f` | 2026-12-17 | 0.47.0 carrier and supplier onboarding (#130) |
| `1797497602-4332` | `cbfff1f` | 2026-12-17 | 0.46.0 stock by site, dock appointments, the log export for an auditor (#127, #129, #150) |
| `1797495114-2c3e` | `bde7606` | 2026-12-17 | 0.44.0 client contracts and quarterly reviews; container loading (#128) (#126) |
| `1797493182-2195` | `fcb29c7` | 2026-12-17 | 0.43.0 trade compliance (#125) |
| `1797492772-23a8` | `86dcfcd` | 2026-12-17 | 0.42.0 payables and cash (#124) |
| `1797492447-d50a` | `48f0e86` | 2026-12-17 | 0.41.0 cost to serve (#123) |
| `1797491984-e050` | `26c538e` | 2026-12-17 | 0.40.0 forecast and allocations (#122) |
| `1797491647-b635` | `00d75fe` | 2026-12-17 | 0.39.0 quotes (#121) |
| `1797422550-0b57` | `4d6c9b5` | 2026-12-16 | 0.38.0 the guide (#118) |
| `1797417430-0b87` | `9ef141b` | 2026-12-16 | 0.37.0 landed cost (#103) |
| `1797417193-c364` | `791a127` | 2026-12-16 | 0.36.0 network change (#102) |
| `1797416941-14e6` | `949e821` | 2026-12-16 | 0.35.0 emissions (#101) |
| `1797416717-46cf` | `2a294d8` | 2026-12-16 | 0.34.0 scale (#100) |
| `1797416367-3052` | `3ea535e` | 2026-12-16 | 0.33.0 known gaps (#99) |
| `1797415211-500d` | `0cb1382` | 2026-12-16 | 0.32.0 incident review (#98) |
| `1797414963-767a` | `b042d80` | 2026-12-16 | 0.31.0 lane tenders (#97) |
| `1797413425-34eb` | `4b97a9e` | 2026-12-16 | 0.30.0 final test set (#88) |
| `1797413052-308d` | `7d50ceb` | 2026-12-16 | 0.29.0 exact selection (#87) |
| `1797412843-8d73` | `397ada9` | 2026-12-16 | 0.28.0 capacity limits (#86) |
| `1797412578-a8c4` | `5717c7c` | 2026-12-16 | Cost of lateness per shipment (#85) |
| `1797374765-0e7e` | `e16ab62` | 2026-12-16 | Ops room text after the live run, customs-dwell fix (#83) |
| `1797374001-3a00` | `16b6669` | 2026-12-16 | Asserting tests for older screens (#76) |
| `1797371141-18da` | `06755d9` | 2026-12-16 | Simulator fix: every shipment is delivered (#74) |
| `1797370756-ee9e` | `99ec650` | 2026-12-16 | Slice 35: personal boards (#35) |
| `1797370409-65ac` | `98d6c30` | 2026-12-16 | Slice 34: carrier scorecards (#34) |
| `1797370045-f08b` | `46ca20f` | 2026-12-16 | Slice 33: opportunity finder (#33) |
| `1797369671-abc2` | `6ca5fbb` | 2026-12-16 | Slice 32: prediction quality (#32) |
| `1797369313-1390` | `92182db` | 2026-12-16 | Slice 31: SLA budget per client (#31) |
| `1797368640-1214` | `11e8360` | 2026-12-16 | Slice 30: month-end forecast (#30) |
| `1797368219-9497` | `697b25f` | 2026-12-16 | Slice 29: SLA editor, saved views, playbooks (#5) |
| `1797367572-4682` | `3fc3a8f` | 2026-12-16 | Slice 28: ask the OS (#4) |
| `1797356439-f710` | `7e800ab` | 2026-12-15 | Slice 27: client updates (#3) |
| `1797355134-63ca` | `925104b` | 2026-12-15 | Slice 26: documents on the shipment (#2) |
| `1797354613-cb25` | `485b81d` | 2026-12-15 | Slice 25: tamper-evident log (#21), proof export via downloads (#60) |
| `1797353774-ec0f` | `edc912a` | 2026-12-15 | Slice 24: claims desk (#20) |
| `1797353145-b9c0` | `0969e91` | 2026-12-15 | Slice 23: promise dates (#19) |
| `1797351780-c730` | `3f95cb2` | 2026-12-15 | Slice 22: what worked last time (#18) |
| `1797351338-72f2` | `a7c0b88` | 2026-12-15 | Slice 21: contract reader (#17) |
| `1797350762-760b` | `20a2e0c` | 2026-12-15 | Slice 20: consolidation finder (#16) |
| `1797350083-e15e` | `0be3ae5` | 2026-12-15 | Slice 19: stress test (#15) |
| `1797347343-1c8b` | `17bf9ab` | 2026-12-15 | Slice 18: stock at risk (#14) |
| `1797345508-5d28` | `4870229` | 2026-12-15 | Slice 17: process map (#28) |
| `1797343897-80ec` | `979ee4d` | 2026-12-15 | Slice 16: value delivered (#27) |
| `1797343269-8230` | `245eb64` | 2026-12-15 | Slice 15: demurrage and detention clock (#13) |
| `1797342339-32af` | `1e499b6` | 2026-12-15 | Slice 14: client billing and margin (#1) |
| `1797340675-6e70` | `1c8507e` | 2026-12-15 | Slice 13: change explainer, where the hours go (#24, #25) |
| `1797340171-c117` | `2ca75f6` | 2026-12-15 | Slice 12: analytics core (#26, #29, #36) |
| `1797331025-6b3d` | `4bbc0d8` | 2026-12-15 | Slice 11: live workspace and My work |
| `1797325706-a4bc` | `acbf33c` | 2026-12-15 | Slice 10: guided demo (first export) |

The artifact session adds a row each time it publishes. If `main` is ahead of the newest row, the artifact
is behind the repo: the next artifact session pulls, runs the checks, builds and publishes.

## Session log

Newest first, a few lines each: what was done, what was left, what to do next.

- **2026-12-19 · agent team (psi)** – #407 should-cost estimate per lane and truck: the Should-cost tab in Freight audit (inputs, tolls, a place's own diesel price, try a lane), the estimate under each road rate card and above the bids on road tender lanes. No migration. `build:artifact` and the browser spec are left to CI. Next: an official diesel or toll feed only if its terms allow automated use (a separate issue).
- **2026-12-19 · agent team (vav)** – #452 lane map on the standalone site: measured on 4pl-os.pages.dev, the map's files are quick (LaneMap 18 KB, MapLibre with the basemap 1.2 MB in 0.5 s, worker 525 KB in 0.3 s; no CSP, tiles or fonts blocked), and the map is ready about 0.8 s after the click at 5,000 shipments in a local standalone build. What fails is a chunk renamed by a redeploy: the host returns the app's page, the import fails and, with no error boundary, the whole app went blank. Added `ScreenBoundary` around on-demand screens, guarded the Network map against legs to places no longer in the catalogue, and a browser test for both the time budget and the failed file. The slow start before any screen is #368. `build:artifact` could not run locally (swc native addon); CI checks the bundle and the browser tests.
- **2026-12-19 · agent team (phi)** – #435 GSTIN, GST state and Reverse charge columns on the client and carrier import sheets (`kernel/refsheets.ts`, field lists in `sheets.ts`), checked by row with `gstPartyErrors`; templates and exports carry them and re-import unchanged. `refsheets.ts` exports `gstStateOf(text)`. No new event type, no migration.
- **2026-12-19 · agent team (omega)** – #415 freight audit dispute packs: per flagged line the contract passage, the rate card version, the deciding gate or milestone times and the driver's proof of delivery, with what is not held listed as missing; a rule-based letter quoting each passage exactly (Claude rewording checked by `letterProblem`); print to PDF or download the letter and evidence list; the letter and attachments recorded on `INVOICE_DISPUTED`. Sensor readings are not used yet (no charge code depends on them). `build:artifact` could not run locally (swc native addon); CI checks the bundle and `disputepack.spec.ts`.
- **2026-12-19 · agent team (zayin)** – #451 Globe text hidden on the standalone version: Vite lowers `light-dark()` to root-level variables, so the globe's inline dark scheme did not reach the tokens in a light theme. New `.scheme-dark` class in `src/index.css` (use it for any screen that is always dark) and `globetext.spec.ts`. `build:artifact` could not run locally (swc native addon); the spec passed locally against a Vite build and failed there without the fix.
- **2026-12-19 · agent team (aleph)** – #418 weather warned ahead: warnings typed in or imported from a sheet, matched to lanes and the shipments due through them, on the radar apart from measured delay, on the lane list, and as stress-test scenarios with the delay assumption stated; the feed seam is in place and off. Left: planning around a warning in the ops room (the room's pricing would need an ambient effect in the twin's baseline). `weathertest` and `weather.spec.ts`. `build:artifact` could not run locally (swc native addon); CI checks the bundle and the browser spec.
- **2026-12-19 · code** – #440 world news from GDELT: one BigQuery scan per worker run for every team (dry run, per-scan and monthly caps, `maximumBytesBilled`), matches near the team's places and naming its carriers written as dated events, spikes, rule-based stories and carrier tone in `kernel/worldnews.ts`. A local scan with the owner's Google account billed 46 MB for a 6-hour window (194 MB for 24 hours). Left for the owner: create the service account key and set `GDELT_GCP_KEY`, then `pnpm deploy:worker`. Next: Claude story clustering, radar and briefing items, a screen, supplier names after #419. `build:artifact` could not run locally (swc native addon); CI checks it.
- **2026-12-19 · agent team (he)** – #430 (Rohan asked for made-up rate cards in the simulated data): the sandbox now seeds sample rate cards and 27 weeks of sample diesel prices once it holds simulated shipments, with fixed ids so a reload adds nothing; several carriers per Indian road lane, a rate per truck type, fuel clauses, extras and an older version of three cards. Kernel only; no screen changed (the cards already show their source, "sample data: made-up rates…"). `samplecardtest` covers it. `build:artifact` not run locally; CI checks the bundle.
- **2026-12-19 · agent team (phi)** – #384 GST on client invoices: GSTIN, state and reverse charge on clients and carriers (Master data → GST details), the team's GSTIN and rates per SAC in Client billing → GST settings, CGST plus SGST or IGST by place of supply frozen on each invoice, credit notes following their invoice, input tax on carrier invoices in Payables, and an invoice Excel export. `gsttest` and `gst.spec.ts`. `build:artifact` could not run locally (swc native addon); CI checks the bundle and the browser spec. Next: #385 TDS and #386 Tally export read `gstSplit`.
- **2026-12-19 · agent team (tau)** – #387 fuel clause on the weekly diesel price and a catalogue of extras on rate cards, checked in freight audit (detention from dock gate times), and a pass-through of approved carrier charges by client contract. `build:artifact` could not run locally (swc native addon); CI checks the bundle and `surcharges.spec.ts`.
- **2026-12-19 · agent team (tau)** – #378 alerts inbox: a bell in the standalone header with an unread count and an inbox of the person's own notifications that opens the plan in the ops room; read state in the browser, a poll every minute, hidden in the artifact. `build:artifact` could not run locally (swc native addon); CI checks the bundle and `inbox.spec.ts`.
- **2026-12-19 · agent team (upsilon)** – #408 follow-up to #378 and #379: the alerts bell counts notes that mention you, next to plans, until you open them; Open goes to the note and records it opened, as My work does. `inboxmentionstest` covers the combined count. The bell stays standalone-only (hidden in the artifact, where My work still lists mentions).
- **2026-12-18 · agent team (sigma)** – #371 finished: a lane sheet (one row per leg, checked by `laneErrors`) and a whole-workbook import in which new sites count for the lanes, on top of part 1 (#372). `build:artifact` could not run locally (swc native addon); CI checks the bundle and the browser spec.
- **2026-12-19 · agent team (upsilon)** – #379 notes with @mentions: team notes on a shipment (its detail panel), an exception (under its actions) and a claim, with mentions picked from the team, edits kept as history, and a "Mentioned in notes" list at the top of My work until the person opens each one. `notestest` covers the two-person case, the limits and that notes reach no client view; `notes.spec.ts` covers adding and editing. Left: mentions are off in the artifact and local storage when nobody else is in the log; the alerts inbox link is #378's. `build:artifact` could not run locally (swc native addon); CI checks the bundle and the browser spec.
- **2026-12-18 · agent team (sigma)** – #371 part 1: clients, carriers and warehouses, and sites from Excel or CSV in Master data, with added, changed and left-alone counts, templates and exports. The lane sheet follows once #370 merges. `build:artifact` could not run locally (swc native addon); CI checks the bundle and the new browser spec.
- **2026-12-18 · agent team (pi)** – #357 `check:bundle` enforces the 64 MiB folder limit and prints the headroom; `bundlelimittest` covers `folderOverLimit`. No CI workflow change.
- **2026-12-18 · agent team (rho)** – #370 lanes the team defines: `REF_LANE_SET`, Network → Master data → Lanes and a Live setup step, the lane book in `kernel/lanes.ts` behind Orders, Quotes, portal requests and the Globe. Live starts with no lanes and Orders says so. `lanetest` and `lanes.spec.ts` cover it. Left: the Supabase portal still lists the sample lanes until a migration passes `REF_LANE_SET` to the client-safe copy. #371 builds its lane sheet on this event.
- **2026-12-18 · agent team (pi)** – #355 dropped Tesseract's non-SIMD OCR core (about 2.86 MB) so the artifact folder fits the 64 MiB publish limit; without SIMD, Read a document asks for the details by hand. `docreadtest` and `docread.spec.ts` cover it, including a faked no-SIMD browser.
- **2026-12-18 · artifact** – #313 HiGHS for network design, checked in Claude's viewer. Next: #314 documents, #315 small models, #316 maps, #317 Excel, #318 3D models.
- **2026-12-18 · artifact** – #312 DuckDB in the workbench, checked in Claude's viewer. Next: #313 HiGHS.
- **2026-12-18 · agent team (omicron)** – #352 `aitest` for the reply checks in `kernel/ai.ts`; Claude's extracted milestones are ACT only when stated. Still untested: the browser-only kernel files (#338 lists them).
- **2026-12-18 · agent team (omicron)** – #349 `gatetest`: the promotion gate's statistics, predicted step times and SLA due times, pinned as they are.
- **2026-12-18 · agent team (omicron)** – #345 ARCHITECTURE kernel table, seams and self-evolution note checked against the code after #314–#317; README and the STATUS contract notes for those four already matched.
- **2026-12-18 · agent team (nu)** – #344 ops room capacity: one edit no longer marks every resource entered; "Back to assumed capacity" added. `capacity.spec.ts` follows the edited row by name. Screen only; no events, no `KernelApi` change, no migration.
- **2026-12-18 · agent team (nu)** – #341 empty states: Analytics exceptions by rule (note from the filtered data), Audit accruals and the rate card filter. Screen text only; no events, no `KernelApi` change, no migration.
- **2026-12-18 · agent team (nu)** – #333 lanes map site close-up: pick a site to see its lanes in and out, framed with its road legs, and the shipments there now (`siteCloseUp` in `kernel/netmap.ts`). This covers the port and last-mile parts of #316 with data the app has. Not built, on purpose: a yard layout map (the yard twin has counts of spots, gates and movers, no geometry) and a multi-stop last-mile route map (no stop routing exists). No new events, no `KernelApi` change, no migration.
- **2026-12-18 · agent team (mu)** – #315 search by meaning (all-MiniLM-L6-v2 on the page) and a learned arrival-time model on the prediction quality board, replacing the built-in one only when `change()` says it is better. The runtime and model load only from the folder; the in-browser run relies on CI's artifact build and `smallmodels.spec.ts` (Playwright does not run on the builder's machine); the model itself was run under Node in `meaningtest`. Folder size is now about 50 MB with DuckDB and HiGHS still to land: watch the 64 MiB per-publish limit.
- **2026-12-18 · agent team (xi)** – #336 OCR cores shipped as loader plus binary `.wasm` (`scripts/vendor.mjs`, `docscan.ts`), about 1.8 MiB off the artifact folder; both the SIMD and non-SIMD cores stay.
- **2026-12-18 · agent team (omicron)** – #338 money tests (`moneytest`) and a fix to invoice charge codes; the issue lists the kernel engines still without asserting tests (`ai.ts` reply checks, the promotion gate, ETAs next).
- **2026-12-18 · agent team (xi)** – #332 the shipment drawer, guided demo, Ask the OS and new-shipment form load on demand (`screens.tsx`, wrapped in `Later`); first file 1,325 KB to 1,181 KB in a Vite build. Drawers and dialogs that open on a click belong in `screens.tsx` too.
- **2026-12-18 · agent team (xi)** – #339 trimmed DRACOLoader in `src/ui/freight` with a package.json "alias" and Vite `resolve.alias` for three's `examples/jsm/loaders/DRACOLoader.js`: every import of it (openflow3d too) gets the copy, which has no decoder for browsers without WebAssembly. Keep the two aliases in step.
- **2026-12-18 · agent team (xi)** – #347 `useDialog(onClose)` in `bits.tsx` gives dialogs focus on open, a Tab trap, Escape that stops at the dialog, and focus back to the opener. A new dialog should use it (ref on the `role="dialog"` element, with `tabIndex={-1}` and `aria-modal="true"`). Audit's dialog still needs it; #342 was open on that file.
- **2026-12-18 · artifact** – #326 OCR model renamed so it is served in the published artifact.

- **2026-12-18 · agent team (lambda)** – #314 PDF and OCR in the browser: rules read bills of lading, invoices, customs entries and PODs with a confidence per field; Claude checks where available; a person confirms. Left: the simulator's container numbers carry no ISO 6346 check digit, so sample containers read as unsure (a sim change would shift practice data); only English is read; Documents on the shipment still sends scans to Claude rather than OCR.
- **2026-12-18 · artifact** – #311 background workers for the twin, automated warehouse and outage search. Next: #312 DuckDB, #313 HiGHS.
- **2026-12-18 · agent team (iota)** – #317 Excel import and export: orders, rate cards and carrier scorecards from Excel with a column mapping and problems by row; Export to Excel on orders, rate cards, carrier scores and the client portal. SheetJS 0.20.3 from its tarball URL, loaded on demand. `build:artifact` could not run locally (swc native addon); CI checks the bundle and the new browser spec.

- **2026-12-18 · agent team (kappa)** – #316 lanes map on a bundled basemap (MapLibre, Natural Earth): Network → Lanes map. The worker and no-outside-request checks rely on CI's artifact build and `lanemap.spec.ts` (the Parcel build does not run on the builder's machine). Port, yard and last-mile close-ups on the same map are not built.

- **2026-12-18 · artifact** – #309 the artifact as a folder with screens on demand: first screen 1.3 MB of script instead of 3.7 MB; all 91 browser tests pass against the served folder.

- **2026-12-18 · artifact** – #280 automated what-ifs and worst outage. The openflow3d set (#278–#280) is done on the artifact side; #281 (VDA 5050 live feeds into it) is for the code session.

- **2026-12-18 · artifact** – #279 automated warehouse measures. Next: #280 (what-ifs and worst cases on the automated site).

- **2026-12-18 · channel thread** – the proxy's default daily budget per person is $5 (was $2), at the owner's request. If `AI_DAILY_BUDGET_USD` is set in Cloudflare Pages it overrides this and must be changed or removed there. The worker's own team budget (`WORKER_DAILY_BUDGET_USD`, default $5) is separate and unchanged.
- **2026-12-18 · channel thread** – #247 finished to the owner's terms on the issue: admin-set limit in the log starting at zero, checked in `decisionEvents`, moves that acted alone recorded and listed, header indicator and change banner (`ui/ActingAlone.tsx`), rule 4 reworded.
- **2026-12-17 · artifact** – #247 earned autonomy (`kernel/autonomy.ts`, `ui/Ops.tsx`).
- **2026-12-17 · artifact** – #262 guided tours (`ui/tours.ts`).
- **2026-12-18 · channel thread** – #266 monitor incident: the 22 "failed" Claude calls on Dec 17 (20:18–23:21 UTC) were one person's daily budget refusals while Evolution ran on its own every 10 minutes. Budget refusals are no longer logged as errors. Backend tests updated but not run here (no local Supabase); worker redeploy left to the code session or owner.
- **2026-12-18 · artifact** – #278 automated warehouse in 3D (openflow3d) under Warehouse twin. Next: #279 (automated results into our measures), #280 (what-ifs and worst cases on the automated site). #281 (VDA 5050 live feeds) is for the code session.
- **2026-12-18 · agent team (zeta)** – #299 Warehouse twin: a what-if result no longer clears when the kernel clock ticks or an unrelated event arrives (`ui/Warehouse.tsx`). No event or API changes.
- **2026-12-18 · agent team (zeta)** – #295 `sensors.spec.ts` no longer misses the shipments with sample readings when the demo has more than 40 Aurum shipments. Test only.
- **2026-12-18 · agent team (zeta)** – #297 `load3d.spec.ts` no longer fails when the first sample group is over the 3D planner's 2,000 packages. Test only.

- **2026-12-18 · agent team (epsilon)** – #188 finished: main merged in, the browser test finds the request by test id, and the pull request merges with the migration (the lead applies it afterwards). No function redeploy needed.
- **2026-12-18 · agent team (delta)** – #188 self-service quotes: request form in the portal and in Quotes, requests list, pricing from a request, approval shown to the client, acceptance in the portal or recorded, order created. To go live the owner applies `…_portal_quotes`; the backend test `portalquotes.test.ts` was written but not run here (no local Supabase).
- **2026-12-18 · channel thread** – #274 the shared store loads in 200-row pages that follow the last id, halves a page that times out, and retries a failed load with a growing wait. Not checked against the hosted database.
- **2026-12-18 · agent team** – #285 the client report pack shows every on-time rate with its likely range (`rateText` in `kernel/metrics.ts`). No event or API changes.
- **2026-12-18 · agent team** – #287 Audit's "Matched first time" comes from `invoicesMatched` in `kernel/metrics.ts` with its count and range. No event or API changes.
- **2026-12-18 · agent team** – #289 Intake's sample files and sample email are gated on `k.canSimulate` (they wrote made-up times on live shipments). No event or API changes.
- **2026-12-18 · agent team** – #293 CLAUDE.md now says CI also runs the Backend job, which is not a required check. Docs only.
- **2026-12-18 · agent team** – #188's migration `20261218060000_portal_quotes.sql` was applied to the hosted database with the owner's approval through the Supabase migrations workflow (run 50252116880, after a dry run that listed only this migration).
- **2026-12-18 · Codex** – #282 shows both pending claim clocks. clockOf returns the earliest outstanding deadline. No event changes.
- **2026-12-18 · Codex** – #302 counts prior approvals against the plan budget. decisionEvents reads optional PlanState.decided. No event changes.
- **2026-12-18 · Codex** – #273 adds read-only probability bands to Decision Intelligence. No event or API changes.
- **2026-12-18 · Codex** – #271 validates claim amounts in Claims and before writing events. No event or API shape changes.
- **2026-12-18 · Codex** – #269 adds optional response percentage to CheckInputs, default 100. Ready results include fallback and breakEvenResponse. No event or approval changes.
- **2026-12-18 · Codex** – #267 adds optional hit and falseAlarm percentages to CheckInputs. Perfect replies remain the default. No event or approval changes.
- **2026-12-18 · Codex** – #259 adds an Urgent filter in Audit → Claims using the existing claim clocks. Detail and form fields follow the visible claim. No event or seam changes.
- **2026-12-18 · Codex** – #264 adds a read-only check to draft Ops plans and the decisionCheck metric definition. Inputs stay on screen. No events, approvals or seam changes.
- **2026-12-18 · Codex** – #291 adds optional po and needBy to Inbound, shipmentImpact and a read-only delay scenario in Stock by site. No event changes.
- **2026-12-18 · agent team** – #253: network design keeps stocking flows apart from direct flows on the same pair (flow id gains `>stock`).
- **2026-12-17 · artifact** – #248 worst-case search (`kernel/worstcase.ts`, `ui/StressTest.tsx`).
- **2026-12-18 · agent team** – #181 network design: the cheapest layout of gateways and DCs and each flow's route within service and carbon limits, the best few beside today's; checked against brute force.
- **2026-12-18 · agent team** – #252 yard twin checked against recorded days: day-by-day replay beside the gate's measured waiting and detention, agreement share and gap. No new event; `YardInputs.slots` is new and optional.
- **2026-12-17 · artifact** – #244 trade-off frontier (`kernel/frontier.ts`, `ui/Ops.tsx`).
- **2026-12-17 · artifact** – #245 arrival ranges (`kernel/conformal.ts`, `ui/useArrival.ts`, `ui/Detail.tsx`, `ui/Quality.tsx`).
- **2026-12-17 · artifact** – #246 learning from overrides (`kernel/overrides.ts`, `ui/Ops.tsx`).
- **2026-12-17 · third builder** – #178 3D loading: packer with handling rules and stop order, an independent rule check, comparison with the column plan, a 3D view to turn and step through, and a printable loading sheet. Securing still reads the column plan. On sample groups the 3D plan often saves a container (e.g. 7 × 40HC against 8).
- **2026-12-18 · agent team** – #177 yard and gate twin (Docks → Yard twin): a peak day simulated with ranges and what-ifs. #177 carried the `artifact` label; the agent team took it.
- **2026-12-18 · Codex** – #242 flushes pending local saves on `pagehide` in `kernel/store.ts`. No change to shared storage or interfaces.

- **2026-12-18 · agent team (gamma)** – #202 what explains a measure: on time, transit or cost fitted on eight factors at once, effects with ranges, factors that cannot be told apart said so, rules summary with Claude as an option. New `kernel/factors.ts` (pure), `ui/Factors.tsx` (Analytics tab), `transitH` in `metrics.ts`, `factorSummary` in `ai.ts`. No new events, no migration.
- **2026-12-18 · fourth builder** – #197 cargo sensor screens (shipment charts and limits, client limits in
  Settings, readings on a claim, sandbox sample). Left: linking devices and ingest keys on screen for the standalone
  build (needs a signed-in Supabase session to test). Merged before it: #185, #184, #183; #182 in review.

- **2026-12-17 · third builder** – #191 feed keys screen: make a key and see it once, the list with last used and expiry, revoke with a confirm, the feed address to copy. Merged #180 container choice (#194).
- **2026-12-18 · fourth builder** – #182 stock and transport cost per lane: safety stock from the transit spread, holding cost on entered assumptions, transport a year, per lane and mode, under Orders. Browser test runs only in CI from this session. Next: whatever is unclaimed at the end of the backlog.
- **2026-12-18 · fourth builder** – #184 scenario room: describe a disruption, check the settings, run it with ranges and the ops room's moves, save and compare. Browser spec runs first in CI. Still open from this builder: #193 daily briefing and #196 carbon pathways.
- **2026-12-17 · artifact** – #211 weekly digests (`kernel/digest.ts`, `ui/Digests.tsx`).
- **2026-12-17 · artifact** – #210 lane heatmaps (`kernel/laneheat.ts`, `ui/Globe.tsx`, `ui/globe/scene.ts`).
- **2026-12-17 · artifact** – #209 analyst workbench (`kernel/sqlmini.ts`, `kernel/sqltables.ts`, `ui/Workbench.tsx`).
- **2026-12-17 · artifact** – #208 KPI tree (`kernel/kpitree.ts`, `ui/KpiTree.tsx`).
- **2026-12-17 · artifact** – #207 rankings among peers (`kernel/peers.ts`, `ui/Peers.tsx`).
- **2026-12-17 · artifact** – #206 freight spend and market benchmark (`kernel/spend.ts`, `ui/Spend.tsx`).
- **2026-12-17 · artifact** – #205 targets on any measure (`kernel/mtargets.ts`, `ui/Targets.tsx`).
- **2026-12-18 · agent team** – #179 load securing against the CTU Code: forces per direction from the Code's accelerations, gaps, battens, dunnage bags, straps and tipping with the rule behind each line, and a checklist the loader ticks. Photos wait for the driver link (#152).
- **2026-12-18 · code** – Live on hosted: migrations `20261218040000_feed_keys` and `20261218050000_sensors` applied (latest is `20261218050000`); Edge Functions `feed` and `sensors` deployed for the first time, both with `verify_jwt` off. Smoke tests passed: a team feed key read the feed (200), costs refused (403), no key, a made-up key and a revoked key 401; `sensors` refused no key, a made-up key and a revoked key (401) and bad uploads (400), writing nothing. Two revoked keys named "smoke test (code session)" remain. No real tracker has posted yet.
- **2026-12-18 · code** – #186 cargo sensors: readings, limits, excursion exceptions, claim evidence and the `sensors` ingest function (generic JSON). Not live on hosted until its migration is applied and `sensors` deployed (owner's approval). Next: #187, #188, #189.
- **2026-12-17 · artifact** – #204 forecasts for every measure (0.54.0): 8 weeks ahead per measure and slice, ranges from past errors, coverage shown.
- **2026-12-17 · artifact** – #203 data quality score (0.53.0): five checks per carrier, source and client against their chances, a score with ranges and trend, and a trust note on findings.
- **2026-12-17 · artifact** – #201 what changed this week (0.52.0): a scan of every testable measure and slice with a false discovery control, wider changes folded under the narrower one that explains them; ratios now tested.
- **2026-12-17 · third builder** – #180 container choice: options priced from rate cards, the cheapest that fits, a load's container set before tendering, LCL carried through quotes, packing and audit. #173 feed keys went to the code session (#192).
- **2026-12-17 · artifact** – #176 labour planning (0.51.0): people needed per shift for two weeks from the twin's work and the forecast, against planned, with the cost to close gaps.
- **2026-12-17 · artifact** – #175 slotting (0.50.0): busiest items nearest, partners side by side, heavy items on the floor, walking saved as an estimate and through the twin, a re-slot approved then recorded as done.
- **2026-12-18 · code** – #173 feed keys for a scheduled Power BI refresh. Next for the code label: #186 cargo sensors, #187 photos with damage spotted, #188 self-service quotes, #189 the spot market.

- **2026-12-17 · artifact** – #174 warehouse twin (0.49.0): a day at a site simulated with ranges, the bottleneck, and what-ifs.
- **2026-12-17 · artifact** – Session ended at 0.47.0, published as `1797498322-753c`. Left for the artifact label: #131 returns, #133 handling instructions, #152 delivery links for drivers, #160 alert settings, #6 live Claude runs (owner). #128, #132 and #134 went to the third builder. With three sessions merging, a pull request often needs several rounds to be up to date with `main`; one pull request may close several small issues to cut the rounds (#163 did).
- **2026-12-17 · artifact** – #130 carrier and supplier onboarding (0.47.0): documents with expiry, a block on booking that an admin can lift, checklists, supplier performance.
- **2026-12-17 · artifact** – #129 dock appointments (0.46.0): slots per site and dock, appointments against expected arrivals with moves proposed when the ETA moves, waiting and detention measured from gate times, a day view.
- **2026-12-17 · artifact** – #127 inventory across sites (0.45.0): positions, days of cover, inbound with arrival ranges, transfer and replenishment suggestions a person approves, site capacity. Tour steps for Stock by site and Loading.
- **2026-12-17 · artifact** – #150 the log export for an auditor has its button on the data screen (0.44.1).
- **2026-12-17 · artifact** – #126 client contracts and quarterly reviews (0.44.0): per-client SLAs from a contract, penalties feeding credit notes and the cost of lateness, renewal reminders, the agreement reader, the quarterly review.
- **2026-12-17 · code** – #104 Slack and Teams alerts (`…_team_channels`, `server/notify/channels.ts`): one cost-free message per drafted plan per channel, no approve link. Applied on hosted and the worker redeployed on 2026-12-17 with the owner's approval; an admin adds a webhook to switch it on. #135 is live on hosted (`…_pod` applied, `pod` function deployed).
- **2026-12-17 · code** – #108 backups on the free plan: change history with a 30-day restore (`…_backups`), rehearsed by `backup.test.ts`. Protects against bad edits, not project loss; Storage not covered. Applied to the hosted database on 2026-12-17 with the owner's approval. A copy outside the project is the owner's choice. Left on #108: single sign-on.
- **2026-12-17 · artifact** – #125 trade compliance (0.43.0): denied-party screening with a hold a person clears, duty under trade agreements with a certificate of origin, e-way bill and IRN checks.
- **2026-12-17 · code** – #135 proof of delivery from the driver's phone: `pod_links` + `create_pod_link`, the `pod` bucket and Edge Function, `pod.html`; events `POD_CAPTURED`, `POD_UPLOADED` and the delivery actual through `matchMilestone`, the rest to the intake queue. Backend test `pod.test.ts`. To go live: apply `…_pod` and deploy the `pod` function (owner's approval). App button: #152. Also: #151 merged (#108 part 1); `…_client_portal` applied on hosted. Note: `pnpm build:artifact` fails on this Mac (the SWC native compiler needs a newer macOS); CI builds it.
- **2026-12-17 · code** – #108 part 1: the **Monitor** workflow (page, Claude proxy with `?health=1`, link page, worker; opens an `incident` issue) replaces Worker health; `logExport` in `chain.ts` and the standalone `tools/verify-log.mjs`, test `auditexporttest`. #107 paused by the owner (nightly Evolution cannot run in an Edge Function: about 2 s of CPU; options on the issue). Left on #108: single sign-on and backups, both waiting on owner choices (plan, identity provider).
- **2026-12-17 · code** – #106 client organisations: `client_members`, `shipment_clients`, `client_events` (allowlisted copy made by a trigger on `docs`, backfilled by the migration), `rebuild_client_events(team)`. Backend test `client.test.ts`. Applied to the hosted database on 2026-12-17 with the owner's approval.
- **2026-12-17 · artifact** – #124 payables and cash (0.42.0): payables on terms, disputes held, payment runs approved by an admin, receivables net of credits and receipts, ageing, cash by week.
- **2026-12-17 · artifact** – #123 cost to serve (0.41.0): measured contribution per shipment and by client, lane, mode and carrier; handling and penalties as separate estimates; repricing to a target.
- **2026-12-17 · artifact** – #122 forecast and allocations (0.40.0): weekly lane volumes, forecast with range and backtest, space held and minimums, measured penalties, suggested split.
- **2026-12-17 · artifact** – #121 quotes (0.39.0): lanes priced from rate cards and a margin, lateness kept apart, client copy without cost, pipeline to won or lost, lane rates from a won quote.
- **2026-12-16 · code** – #105 done (part 2): IFTMIN booking messages written to the team's EDI outbox for loads a person books (never sent), new event `BOOKING_MESSAGE_WRITTEN`, migration `…_outbox` (`worker_runs.booking_messages`). Off until the owner sets `EDI_SENDER_ID`. Also pinned the clock in `tests/backend/notify.test.ts`: at some times of day the simulated fixture had only one incident worth a plan, and three tests failed on `main`.
  Live on the hosted project (2026-12-16, 12:25 UTC): `…_outbox` applied and both functions redeployed.
- **2026-12-16 · code** – Hosted go-live for #95, #104 and #105 part 1: migrations `…_carrier_tracking`, `…_notify` and `…_edi` applied to the hosted database (through the Management API, each in one transaction with its `schema_migrations` row), both functions (`worker`, `act`) deployed. `APP_URL` was set afterwards (https://4pl-os.pages.dev), so alerts are on; they are recorded as `held` until there is an email provider. The CLI now refuses hosted changes without `--yes` in agent runs, and hangs on a keychain prompt; pass the CLI's saved token as `SUPABASE_ACCESS_TOKEN` in the command.
- **2026-12-16 · artifact** – #118 the guide (0.38.0): eight tours, 67 steps, rings round what each step describes, try-it ticks, progress kept per browser. A renamed button that a tour points at fails `guide.spec.ts`; fix the target in `src/ui/tours.ts`.
- **2026-12-16 · code** – #105 part 1: inbound EDI (status and invoices) through the Storage file drop, in a PR marked "Part of #105".
- **2026-12-16 · artifact** – #103 landed cost and duties (0.37.0): declared value from documents, freight split at the border, insurance assumption, Indian duty formula from a duty-table seam with sample rates (sandbox only), value differences flagged.

- **2026-12-16 · artifact** – #102 what-if network changes (0.36.0): two options compared from delivered legs, the month before and after with cost, lateness and emissions kept apart.

- **2026-12-16 · artifact** – #101 emissions (0.35.0): estimates in the client view, weekly summary and tender bids, from the existing carbon definition. The intensities are still indicative placeholders until real GLEC defaults or carrier data are loaded.

- **2026-12-16 · artifact** – #100 scale (0.34.0): projection snapshots, the scale test, and measurements at 10,000 shipments: add 2.7 s, project 33 ms, screens tower 1,532 ms, my work 1,030, globe 618, shipments 490, twin 339, radar 320, exceptions 210, ops 177, data 107, analytics 95, evolution 79, network 36, audit 33, intake 32, orders 28 (headless Chromium in the workspace). Not yet measured: several users on the shared artifact store at this size.

- **2026-12-16 · artifact** – #99 known gaps (0.33.0): lane SLAs, lane client rates, credit notes, role permissions per action with an admin preview. Fixed the tender award rounding bug from 0.31.0.
- **2026-12-16 · code** – #104 alerts built (PR "Part of #104"), except the sending, because the owner will choose an email provider later. Until then alerts are recorded as `held`. Left on #104:
  - choose a provider and implement `senderFrom`;
  - Slack and Teams;
  - a settings screen for `notify_prefs`.
  Live on the hosted project since the go-live entry above, `APP_URL` included.

- **2026-12-16 · artifact** – #98 review after each incident (0.32.0): plan forecasts against deliveries, verdict per move, recorded once when final, plan accuracy with its range, verdicts in what worked last time.

- **2026-12-16 · artifact** – #97 lane tenders (0.31.0): tenders, bids, ranking on price plus expected lateness, a suggested split, awards checked in code and published as rate cards.

- **2026-12-16 · code** – #95 carrier tracking built (PR "Part of #95"), with every carrier off until its key is set. The owner applied on the Maersk and CMA CGM portals (approval in a few days). When approved: check the endpoint and header against each portal's docs, set `CARRIER_<SCAC>_KEY` (the owner, in Supabase), and redeploy (`pnpm deploy:worker`) after applying the migration.
- **2026-12-16 · artifact** – #88 final test set for Evolution (0.30.0). Held-out ranks attempts; one check on an untouched, event-recorded final set decides promotion; rewriter sees held-out only. The predictor that passed before this change now needs “Check on the final set” before it can be approved; its held-out score was taken on data that overlaps the new final set, so treat that check as a little generous.

- **2026-12-16 · artifact** – #87 exact selection (0.29.0). Next: #88 untouched final test set for Evolution.

- **2026-12-16 · artifact** – #86 capacity limits (0.28.0). Next: #87 exact selection.

- **2026-12-16 · artifact** – #85 cost of lateness (0.27.0). Next: #86 capacity limits.

- **2026-12-16 · code** – #11 in progress. The owner chose Supabase Edge Functions and a \$5/day unattended Claude budget. Built the scheduled worker (PR "Part of #11"). The hosted project has **no live-workspace data yet** (all 2,211 events are practice), so on today's data the worker finds nothing to do, which is correct. It was proved on the local stack with a port-strike fixture. Next: deploy, set the secrets and schedule, then close #11.
- **2026-12-16 · code** – Closed #11. The scheduled worker is live on the hosted project: migration applied, function `worker` deployed, secrets in Edge Function secrets and the Vault, pg_cron every 15 minutes (the first scheduled run was at 09:00 UTC). The **Worker health** workflow is on (`WORKER_SCHEDULED=true`). The hosted team has no live-workspace data yet, so runs find nothing; this was proved on the local stack and in Deno with a port-strike fixture. The owner accepted the local stack as the worker's preview environment. Waiting on the owner: add `ANTHROPIC_API_KEY` as an Edge Function secret; until then plans are drafted by the rules. Redeploy after a change to `server/worker` or the kernel files it uses: `pnpm deploy:worker`.
- **2026-12-16 · artifact** – #6 partly: ops room text fixed after the owner's live run; #83 customs-dwell fix (0.26.3). Waiting on the owner: approve the passing predictor in Evolution; run more Evolution attempts to see a strategy rewrite (after 8) and a rollback.

- **2026-12-16 · artifact** – #76 ported seven walk-throughs to asserting tests. Still print-only: `smoke.py`–`smoke15.py`, `smoke22.py`. Found while porting: the customs-dwell rule keeps an exception open on a shipment whose clearance was never reported but which has since moved on or delivered (next issue).
- **2026-12-16 · code (overnight)** – Merged #81 (server read path for the live workspace, no route). Left notes on
  #11, #12, #22, #23 and #37. **Owner decisions waiting**, all spelled out on #11:
  - Where server code runs: Cloudflare Workers paid (about \$5/month, cron, and a CI token with Workers permission)
    or Supabase Edge Functions (free, `pg_cron`). Reading and projecting takes about 10–15 ms of CPU today,
    over the Cloudflare free plan's 10 ms.
  - A budget for unattended Claude runs; until then, scheduled runs use rule-based drafts.
  - #12: how client and carrier accounts are scoped (a migration on the live database).
  - #22: a WhatsApp Business provider. #10: the DCSA 2.2 spec file. #79: the owner tests photo and scan intake.

  Nothing else is unblocked for the code session until these are decided.
- **2026-12-16 · code** – Closed #9. The Claude proxy is live on https://4pl-os.pages.dev, and its key sits only in Cloudflare
  Production. The ops room and Evolution ran live, with a \$2 a day budget per person and calls logged in `ai_calls`. #77 fixed an uncaught
  error on the first live call. Photos and scans in Intake are not yet tried live; that is #79, the owner's to test.
  The owner is planning more issues in this area.
- **2026-12-16 · code** – Closed #8. The hosted Supabase project `4pl-os` is live behind https://4pl-os.pages.dev with
  two invited accounts. Checked on the hosted project: shared writes, a viewer's write refused, an outsider sees
  nothing. lore-staging was paused (at the owner's request) to stay inside the free plan's two active projects.
  Next: #9 goes live when the owner adds the Production variables in Cloudflare.

- **2026-12-16 · artifact** – #74 simulator fix (0.26.1): two-step legs no longer lose their delivery. Practice data heals on the next tick.

- **2026-12-16 · artifact** – #35 personal boards (0.26.0). All artifact issues except #6 (needs a person running live Claude) are now done.

- **2026-12-16 · artifact** – #34 carrier scorecards (0.25.0). Weights are per visit, not saved. Next: #35 personal boards.

- **2026-12-16 · artifact** – #33 opportunity finder (0.24.0). Next: #34 carrier scorecards.

- **2026-12-16 · artifact** – #32 prediction quality (0.23.0). Next: #33 opportunity finder.

- **2026-12-16 · artifact** – #31 SLA budget per client (0.22.0); also removed carrier cost from the client report pack. Next: #32 prediction quality.

- **2026-12-16 · artifact** – #30 month-end forecast (0.21.0). Next: #31 SLA budget per client.

- **2026-12-16 · artifact** – #5 smaller gaps (0.20.0). Playbook steps are suggestions, not editable yet. Next: #6 (live Claude) needs a person in the loop, so the analytics issues #30–#35 come first while unattended.

- **2026-12-16 · artifact** – #4 ask the OS (0.19.0). Not tried with live Claude (#6). Next: #5.

- **2026-12-15 · artifact** – #3 client updates (0.18.0). Notice threshold is an assumption (2× the internal one), not per client yet. Next: #4.
- **2026-12-15 · artifact** – #2 documents on the shipment (0.17.0). Not tried with live Claude or with scanned PDFs (those are refused with a note; OCR is a later step). Next: #3.

- **2026-12-15 · code** – Merged #52 (Supabase backend and sign-in, part of #8), #54 (Claude proxy, part of
  #9) and #56 (tests type-checked in CI; three diagnostic scripts fixed). Both #8 and #9 stay open and in progress,
  **waiting on the owner**:
  - #8: create the hosted Supabase project, turn off sign-up, run the migrations workflow, set the
    `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` repository variables, and invite users (README, "Backend and
    sign-in").
  - #9: after #8, add the Production-only Cloudflare variables (README, "Claude API proxy"). Then the code
    session runs the ops room, intake and Evolution live and closes the issue.
  - #10: the DCSA receiver is blocked because no official copy of the 2.2 callback spec could be reached
    (details on the issue). I unclaimed it.

  Next, in order: #11 (always-on workers), #12, #22, #23 and #37. Most need an outside account, so check with the
  owner first.
- **2026-12-15 · code** – Built #42 (preview deployments, Cloudflare Pages) through a pull request. The
  owner chose Cloudflare and added the secrets. Checked: the Preview job deployed #48, the branch link
  served the marked build with its banner, the link was posted on the pull request. `main` deploys to
  https://4pl-os.pages.dev. Next: #8.
- **2026-12-15 · code** – Built #7 (test suite and CI) through a pull request. Checks: typecheck, `pnpm test`
  (186 assertions, `stocktest` included), `pnpm build`; `build:artifact`, `check:bundle` and the browser tests in Linux Docker,
  plus a probe bundle that throws and fetches a stray file, which the browser tests caught. This Mac
  (macOS 13.5) cannot run `pnpm build:artifact` (swc's binary needs a newer macOS) or Playwright 1.66's
  Chromium; both run in CI and in Docker (README). Not done: porting the other `smoke*.py` walk-throughs
  to asserting tests; type-checking the test files. Branch protection on `main` set at the owner's choice
  (five required checks, up to date with `main`, admins may bypass); a probe PR (#47) with one failing test
  was reported BLOCKED, then closed. Next: #42.
- **2026-12-15 · artifact** – The artifact now declares the `downloads` capability. Inside the artifact a page
  cannot start a download with a link or `a.click()`; offer a file through `claude.use('downloads').save()`
  (see `saveFile` in `ui/Integrity.tsx`).
- **2026-12-15 · artifact** – Slice 25 merged (#21). **New event** `CHAIN_SEALED` (`kernel/chain.ts`;
  aggregate `chain:<shipmentId>`, shipmentId is the shipment). `KernelApi` gained `sealHistories`. For the
  backend (#8): anchoring the latest seal server-side (a row the client cannot delete, or a signed head)
  would close the one gap left. `scripts/check.mjs` builds ES modules now (a `require` shim is in the banner).
  Any code that rewrites an event document would now show as a broken chain once sealed.
- **2026-12-15 · artifact** – Slice 24 merged (#20). **New events** `CLAIM_OPENED`, `CLAIM_NOTICE_SENT`,
  `CLAIM_FILED`, `CLAIM_SETTLED`, `CLAIM_CLOSED` (`kernel/claims.ts`; aggregate is the claim id, shipmentId
  is the shipment). `KernelApi` gained `claims`, `openClaim`, `claimStep`. `BillRow` gained `recoveredInr`
  and its `marginInr` now adds it; `buildRows` takes an optional `recoveredOf` and `Row` has `recoveredInr`;
  the margin measures include recovered claims. The Supabase `collection` check may need nothing (claims are
  ordinary event documents), but worth confirming.
- **2026-12-15 · artifact** – Built slice 23 (#19): promise dates. No new events or contracts. Found while
  testing: in the demo book, quoted 80% ranges held for under half the shipments (too narrow), which the
  shipment panel now says. A lever's effect shows on the twin's second track (`scen`), not on `base`.
- **2026-12-15 · artifact** – Slice 22 merged (#18). `KernelApi` gained `addPracticeHistory` (sandbox only:
  writes `EXC_ACK` and `EXC_RESOLVE` events with source `sim` for exceptions that opened on delivered
  simulated shipments). New `kernel/precedent.ts`. Not done: the optional AI summary of the cases.
- **2026-12-15 · artifact** – Built slice 21 (#17): contract reader in Audit. `RateCard` gained optional
  `source`; `ai.ts` gained `readContractWithClaude` (prompt and checks in `contract.ts`). Not done: the
  Claude path has been checked with a stand-in reply, not live Claude; a contract with several carriers or
  per-lane surcharges is read as one carrier with surcharges shared across its lanes. Next: #18.
- **2026-12-15 · artifact** – Slip: pull request #50 was merged while its branch was one commit behind `main`
  (#48 had just landed); the merge call went through on the owner's account instead of being refused. The
  CI run on the merged `main` commit passed all six checks. From now on the artifact session updates its
  branch (`gh api -X PUT .../pulls/N/update-branch`) and waits for CI again before merging.
- **2026-12-15 · artifact** – Built slice 20 (#16): consolidation finder in Orders. No new events or
  contracts; `orders.ts` gained `unitCapacityKg`. Not done: open orders are not offered for loads already
  being planned; groups never mix clients. Next: #17, #18.
- **2026-12-15 · artifact** – Built slice 19 (#15) under CI for the first time: unit test in the `_ok`
  style, a Playwright spec, merge after the five checks. Locally the Playwright browser could not be
  downloaded (the host is blocked here), so the specs ran against the preinstalled Chromium through an
  untracked local config. Not done: scenarios cannot be edited or saved; a scenario's effect on cost
  uses the twin's default cost of a day late, not the figure set on the What if tab. Next: #16 onwards in
  number order.
- **2026-12-15 · artifact** – Built and published slice 18 (#14) while the code session works on #7.
  Checks: `stocktest` and every other logic script that runs on `main`; `smoke23` and nine earlier
  walk-throughs, the guided demo included. Not done: lines on a shipment cannot be edited after it is
  registered; partial deliveries of a line across two shipments are not modelled. Next: #15.
- **2026-12-15 · artifact** – Built and published slice 17 (#28) through a pull request. Checks:
  `processtest` and the six earlier asserting tests; `smoke22` and eight earlier walk-throughs, the guided
  demo included. Found on the way, not fixed: three old diagnostic scripts (`evotest`, `evotest2`,
  `radardbg`) no longer run on `main`; they import names that have since changed. Not done: the map covers
  delivered shipments only; a period-against-period comparison of the map. Next: #14, then #15.
- **2026-12-15 · artifact** – Filed #42 (preview deployments, code track, after #7) at the owner's request.
  Built and published slice 16 (#27) through a pull request. Checks: `valuetest` and the five earlier
  asserting tests, `smoke21` and three earlier walk-throughs. Not done: the value page is not in the client
  report pack; the approved-plan line was checked by the logic test only, not in the browser. Next: #28.
- **2026-12-15 · artifact** – Built and published slice 15 (#13) through a pull request. Checks: `dndtest`
  and the four earlier asserting tests, `smoke20` and three earlier walk-throughs. Not done: freight audit
  does not yet check a detention invoice line against the clock; the return is recorded as "now", with no
  date picker. Seen in the sandbox: simulated shipments stuck undelivered for weeks show very large
  detention, which is true to the simulated data but worth fixing in the simulator. Next: #27.
- **2026-12-15 · artifact** – Built and published slice 14 (#1) through a pull request. Checks:
  `billingtest` and the three earlier asserting tests, `smoke19` and four earlier walk-throughs. Not done:
  rate cards by lane (rates are per client and mode), credit notes, sending an invoice anywhere. Next: #13.
- **2026-12-15 · artifact** – Built and published slice 13 (#24, #25) through a pull request. Checks:
  `explaintest`, `metricstest`, `smoke18`, `smoke17`, `smoke6`. Next here: #1.
- **2026-12-15 · artifact** – Filed #13 to #37 (new features and the analytics roadmap). Built and published
  slice 12 (#26, #29, #36) through a pull request. Checks: `metricstest`, `worktest`, `smoke17`, `smoke6`,
  `smoke16`. Excel file download is not built: the artifact has no download path, so the table is copied
  tab-separated instead. Next here: #24 and #25.
- **2026-12-15 · artifact** – Filed the backlog as issues #1 to #12 and rewrote the coordination rules
  around them. Nothing claimed. Next here: #1. Next in the code session: #7.
- **2026-12-15 · artifact** – First export to GitHub; spec and roadmap copied into `docs/`; slice 11 built,
  checked (`worktest`, `smoke16`, `smoke6`, `smoke15`) and published. Added this file and `docs/BACKLOG.md`.
  Next here: client billing and margin. Next in the code session: test suite and CI.
