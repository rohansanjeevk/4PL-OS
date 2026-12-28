# Architecture

## The idea

One append-only log of events is the only thing stored. Shipments, exceptions, orders, invoices, plans,
evolved code and radar sightings are all *projections* of that log, recomputed in the browser. The apps are
views over projections and write new events; they never edit state.

```
inputs (seams) ──> events ──> projections ──> apps
   sources.ts      store.ts    projector.ts     src/ui/*
   intake.ts       types.ts    rules.ts
   sim.ts                      orders/audit/ops/evolve
```

## Kernel (`src/kernel`)

| File | Role |
|---|---|
| `types.ts` | Event union (`KernelEvent`) and projected state types |
| `ids.ts` | Deterministic event ids, hashing, seeded random numbers |
| `store.ts` | `Backend` interface, local-storage backend, shared-database backend, write queue with retry |
| `kernel.tsx` | React provider: connects the store, projects events, runs the simulator tick, exposes the API apps use (`useKernel`) |
| `projector.ts` | Events → shipment state (legs, milestones, ETA, mitigations) |
| `rules.ts`, `sla.ts` | Exception rules and SLA clocks, derived on read |
| `ref.ts`, `config.ts` | Reference data: places, parties, lanes, clients, settings |
| `sim.ts`, `world.ts` | Shipment simulator and the hidden world model (congestion, seasons, shocks, carrier behaviour, triggered overlays) |
| `lanes.ts`, `samplelanes.ts` | The lane book (#370): the one lookup for lanes (`lanesFor`, `laneById`, `laneLegTemplates`, `laneDuration`, `profileLabel`), the team's `REF_LANE_SET` lanes plus, in the sandbox, the simulator's sample lanes; `laneErrors` checks a lane before it is written |
| `panel.ts`, `sources.ts` | The wider network's journeys, and the seams every input arrives through |
| `radar.ts` | Disruption detection from arrival windows and carrier behaviour; backtest against the world model |
| `geo.ts` | Sea-lane waypoints, air arcs, positions along a route |
| `searoutes.ts` | Sea distances between ports (#446): the route table (`src/assets/seakm.ts`, paths in `seapaths.ts`, made by `scripts/gen-searoutes.mjs`), the Cape route when Suez is avoided, and the fallback, each leg saying its source. Carbon and the globe read sea distance only from here |
| `twin.ts` | Step-time distributions learned from reported milestones; Monte Carlo futures; calibration |
| `mitigate.ts`, `ops.ts` | Priced mitigation levers; the ops room's six agents, limits and plans |
| `agents/` | Agents' everyday work (#1181): the contract, the list of duties, the record and the gate on every write. Guide: `docs/AGENTS.md` |
| `checker.ts`, `checkertrial.ts`, `checkerplants.ts` | The Checker (#1189): faults in another agent's proposal, a booking or an ops room move, worked out from the raw log; `readLook` turns Claude's answer into faults and nothing else. The other two plant faults in copies of simulated proposals and count what it catches; loaded on demand |
| `agents/taughtlist.ts`, `agents/taught.ts`, `agents/taughtread.ts` | Routines a person teaches (#1190): the fixed lists of triggers, checks and actions and the refusal of anything else; what a routine does with a case, its replay on past cases (`mineCases`) and `guardTaught`, run in `put`; reading a description (Claude, untrusted) or past cases into steps |
| `leadexceptions.ts`, `leadqueue.ts` | The Tower lead's look at each open exception (#1182), rules only and pure: `clears` adds a recorded step to the shipment's history and runs the exception's rule again, and only then is it a false alarm; otherwise a carrier chase (one per shipment), a time waiting in Intake, a link to an incident, a wait, or a person with a brief. `briefsOf` puts what needs a person into as few briefs as is honest (#1218): one a shipment, and late deliveries sharing an incident or the same step, place and carrier within a week. `judgementFirst` orders the queue. `agents/lead.ts` is the duty `lead.exceptions` on the common contract |
| `carbon.ts` | Tonne-km × intensity emissions per leg |
| `carbonreport.ts` | A client's emissions report by mode, lane and carrier with a range from each mode's intensity spread; reduction targets per client (`EMISSIONS_TARGET_SET`) and the monthly trend against them; what moving part of a lane to another mode would save |
| `returns.ts` | Returns linked to their shipment: request, authorise (admin), pick up, receive, inspect and dispose of, each with an SLA from the step before; the estimated internal cost apart from the client's agreed return charge, billed as invoice lines; return rates by client, lane and item with ranges; sandbox sample returns |
| `instructions.ts` | Client handling instructions by client, site, lane or item and the step they apply to; which apply to each leg of a shipment, ticked when followed; misses counted with ranges by instruction, client and step; missed per shipment for what worked last time; sandbox sample instructions |
| `podlink.ts` | Delivery links for drivers: which legs can have one, why one is refused (artifact, practice shipment, viewer), its lifetime and address (token after the #), and what the driver sent (`POD_CAPTURED`); the link and the photo come through `Backend.pod` (Supabase only) |
| `alertsettings.ts` | Alert settings: which Slack and Teams webhook addresses are accepted and why one is refused, a person's quiet hours and time zone, and the words for the last channel post and each alert; read and written through `Backend.alerts` (Supabase only) |
| `feedkeys.ts` | Feed keys for Power BI's scheduled refresh (#191): the scopes and what each reads, the same form checks as `create_feed_key`, a key's state and days left, and the feed address; made, listed and revoked through `Backend.feedKeys` (Supabase only, admins only); the key is shown once and never stored |
| `intake.ts`, `ai.ts` | Document, email and spreadsheet intake; every model call and connector call |
| `aitasks.ts` | The AI tasks the screens run: their prompts and the checks on the replies. Every call goes through `ai.ts`. Loaded with the screens, not at the start (#1392) |
| `feedhealth.ts` | Feed health (#1205): `feedHealth(sources, now, ctx)`, pure, so the worker can run it: quiet by the feed's own rhythm, changed format with a suggested match, refused more than usual, failing; what rests on each feed; `FEED_ISSUE_SET` sets a problem aside or ends a feed. Practice runs in `practicefeeds.ts` |
| `intakedesk.ts`, `agents/intake.ts` | The Intake desk (#1184): `judge()` turns a staged item into post, person, question or nothing, by rules, from what the readers left on it; the sender by its domain, never kept; instructions in the text only ever send it to a person; questions built from the record, to a carrier as an outreach chase of kind `detail`. The second file puts it on the agents' contract as duty `intake.post`; `agents/intakesettled.ts` shows an item it posted as posted, from the log |
| `orders.ts` | Orders, loads, tendering, carrier ranking, FX |
| `agreed.ts`, `cardsize.ts` | Who a load is offered to and at what price (#1499), sandbox: carriers with a rate card in force for the leg, day, size and client, at the freight audit's own price; a sample client falls back on the practice catalogue, marked as made up; a client the team added gets no price filled in, and the reason for each carrier. `cardsize.ts` says which of a card's prices a size means |
| `agents/rehearse.ts` | Rehearsals (#1188), the Twin analyst's everyday work: a desk's plan (`Trial`) run in `twin.ts` beside doing nothing, on histories redrawn from the log so the range covers luck and thin history; `verdict`, the sentence, and `rehearsalWaits`, which the agents' gate and the booking gate both ask before anything is done alone. Runs as the worker task `rehearse`; the gates read only results the kernel ran itself |
| `bookingagent.ts` | The Carrier desk's bookings (#1173): the pure proposal step (`proposeBookings`), prices from an open spot bid, the freight audit's own contract rule or the sample catalogue, `aloneErrors` (why a booking waits for a person: limits, record, price, dates), `bookingStanding` and `guardAutopilot` (the same record and limits for the autopilot, #1209), the events a booking writes, and `guardBooking`, run in the kernel's `put`, which refuses a booking event that differs from what the log and the admin's limits allow; Claude's advice read by `readAdvice` only preselects a choice for a person |
| `negotiation.ts` | The Carrier desk's counter-offers (#1185, sandbox): the target from contract, past or market rates, `nextMove` (the counter-offer or the end, inside the admin's floor, ceiling and rounds and the counter-offer limits of `spot.ts` and `rfq.ts`), `words` (the only text a carrier reads; it is not given the ceiling), `readReply` (a price or a yes from a reply, by rule; the rest goes to a person) and `guardNegotiation`, run in the kernel's `put`. A better price becomes the carrier's bid; it awards nothing |
| `liveprice.ts` | No made-up price in Live (#1513): `guardLivePrices`, run in `put`, stores a tender only at a card's price today, a price a person typed or a carrier's bid; the rest of the rule is in `agreed.ts` (who is offered), `orders.ts` (older tenders marked `formula`) and `audit.ts` (not taken for a contract) |
| `ask.ts` | Ask the OS: reading a question into filters, retrieval over projections with reasons, fact lines for the model, checking its citations |
| `pages/` | Ask for a screen (#1411): `spec.ts` (a page as a checked list of parts with no figure and no command, kept pages), `rules.ts` (a question into a page with no AI), `claude.ts` (the prompt, which holds no data, and the check on the reply), `fill.ts` (the parts filled from the log, with what a role, team or client may not see left out), `names.ts` (a name not on record), `used.ts` (what the question said that the page does not use, said in amber) |
| `views.ts` | Saved views: per-person named filters as events |
| `playbooks.ts` | Checklists per exception rule; ticks as events |
| `knowhow.ts` | Learning from experienced users (#547): handled cases mined from the log (exceptions, disputes, claims) with actions, time and outcome; experienced colleagues with ranges; drafts from their commonest good sequences; review events and the opt-out; practice handling for the sandbox |
| `monthend.ts` | Month-end forecast: measured so far plus twin draws for open shipments, kept forecasts and their scoring |
| `slabudget.ts` | SLA budget: per-client on-time targets, late deliveries the month can still absorb, shipments ranked by chance of being late |
| `quality.ts` | Prediction quality: carrier estimate errors and the OS's replayed predictions, grouped and judged the same way |
| `predscore.ts` | Prediction scorecard: every claim the log holds or that can be worked out again as of its day, with what became of it; right, wrong, open, unknown, refused and not counted are kept apart |
| `opportunity.ts` | Opportunity finder: carrier, mode, port and consolidation savings with service risk and assumptions |
| `carrierscore.ts` | Carrier scorecards: five parts with evidence, weighted; suggested split by lane |
| `boards.ts` | Personal boards: pins, order and sharing as events; charts from a question by rule |
| `lateness.ts` | Cost of lateness per shipment: client penalties, stock-out and stoppage costs with sources; the flat fallback |
| `select.ts` | Choosing recovery moves: exact branch and bound within budget and capacities, greedy baseline, value of more capacity or budget |
| `rfq.ts` | Lane tenders: tenders and bids, carrier lateness on the lane or mode, ranking on price plus expected lateness, the suggested split, award checks, rate cards from an award |
| `review.ts` | Review after each incident: a decided plan's expected late deliveries against actual, verdict per move, recorded once when final; plan accuracy across reviews |
| `roles.ts` | Role permissions per action: which event types need admin, the check `put` applies, the admin's preview of a lower role |
| `aipolicy.ts` | AI off for a client or every client (#487): `CLIENT_AI_SET` (admin), the projection (switching back on needs an admin on record), and the markers of a client's data that the guard in `ai.ts` holds back |
| `securitypack.ts` | The security pack (#487): every event type by family (`EVENT_FAMILY`, a Record over the event union, so a new type must be mapped), store collections, tables, buckets, sub-processors, the control mapping to SOC 2 and ISO 27001 and the certification plan; `packMarkdown()` is `docs/security/pack.md` and the screen's download; `certificationClaims` finds a claim of a certification or test |
| `snapshot.ts` | Projection snapshots: delivered shipments reused until an event about them arrives; the kernel's projector |
| `netdesign.ts` | Network design: candidate gateways and DCs, flows and their routes from the log (transit from delivered legs, cost from the sample rate catalogue, CO2e from carbon.ts), the cheapest assignment within service and carbon limits, a local search over open facilities, and a brute-force check for small cases; writes nothing |
| `netchange.ts` | What-if network changes: an option's figures from its delivered legs, and a share of volume moved between two options |
| `roadtime.ts` | Road transit time for trucks (#459): driving from km by class of road (`roadMatrixByClass` in `roads.ts`) at admin-set speeds (`ROAD_TIMING_SET`, defaults stated as assumptions), rest stops, an optional night rest, and waits for city no-entry windows by weekday and truck size (`NO_ENTRY_SET`, sample windows sandbox only); `legTime` gives the parts, used by `planTrips` when `settings.timing` is set |
| `replan.ts` | Continuous re-planning (#696): approved trips still being planned grouped by site, client and day with a fingerprint of the facts they are made from (`planGroups`), the check in a background worker (`replanTrips`: `evalTrips` for the plan as approved beside `planTrips`), thresholds (`REPLAN_THRESHOLDS_SET`, admin) and `judge`, proposals raised once per fingerprint (`REPLAN_RAISED`), approved or turned down by a person, and the steps that record an approval through the existing commands (`approvalSteps`) |
| `landed.ts` | Landed cost and duties: declared value, contract freight split at the border, insurance assumption, Indian duty formula, the duty-table seam with sample rates |
| `tariff.ts` | The Indian customs tariff at eight digits (#460): `TARIFF_IMPORTED` schedules from the team's spreadsheet with their date and source, `lookupTariff` at 8, 6, 4 digits and the chapter with the level said, exemption notifications (`TARIFF_EXEMPTION_SET`) applied only when a shipment claims them (`DUTY_EXEMPTION_CLAIMED`), `tariffTable` behind `sources.tariff`; a sample schedule in the sandbox only |
| `quote.ts` | Quotes: a lane priced from its cheapest rate card and a target margin, the lateness estimate apart, the client's copy, the pipeline, rates from a won quote, win rate |
| `portalquote.ts` | Self-service quotes: a client's request, the draft and offer from it, the client-safe allowlist (same as the migration's), the client's quotes, the order an acceptance creates |
| `allocation.ts` | Weekly lane volumes, the forecast and its backtest, carrier allocations and minimums, penalties incurred, the suggested split of unbooked volume |
| `costserve.ts` | Cost to serve: measured contribution per delivered shipment, roll-ups with the middle half of margins, handling and penalty estimates apart, the price rise to a target |
| `payables.ts` | Paying carriers and cash: payables on terms, payment runs checked in code, receivables net of credits and receipts, ageing, cash by week |
| `financeaudit.ts`, `agents/finance.ts` | Finance's everyday work (#1183): the next step for each carrier invoice (approve, dispute, question, follow, accept, counter, settle, chase, escalate) from the match, `dispute.ts`, `eucarbon.ts` and `recovery.ts`; a carrier's reply read by rules (`readReply`), always untrusted text; `mayGoAlone`; the stages of a dispute (`followed`). `agents/finance.ts` fits it to the agents' contract as the duty `finance.audit` |
| `recovery.ts` | Recovery ledger and gainshare (#566): cases asked back from carriers (from audit lines, claims or by hand) through raised, acknowledged, agreed, realised, rejected or written off; an open list of types; ageing, chase dates and chase drafts; prevention kept apart; gainshare terms per client (admin), the monthly statement with cap and minimum over the period, the client's copy and the share invoice lines for billing; practice cases for the sandbox |
| `acctexport.ts` | Accounting export (#386): vouchers from approved client invoices, credit notes, carrier invoices and payment runs (GST through `gstSplit` and `inputTaxSplit`, TDS where a run fixed it), Tally Prime XML, a journal CSV and a bank upload CSV per run in an editable column layout; ledger names and bank details (`ACCT_SETTINGS_SET`, admin) and each download (`ACCT_EXPORTED`); every file says whether it is simulated |
| `compliance.ts` | Trade compliance: denied-party screening and the hold, clearances, duty under trade agreements, Indian road papers; the denied-list seam with made-up names |
| `clientcontract.ts` | Client contracts: terms per client, penalties from the clauses, the feeds into targets, the cost of lateness and payment terms, renewal reminders, the agreement reader, the quarterly review |
| `clientcontractread.ts`, `clientreview.ts` | The agreement reader and the quarterly review of `clientcontract.ts`, loaded with their screens (#1392) |
| `inventory.ts` | Stock by site: positions from counts, receipts and dispatches, the rate of use and days of cover, inbound with its arrival range, transfer and replenishment suggestions, site capacity, sample stock for the sandbox |
| `docks.ts` | Dock appointments: site setups, slots on the site's clock, bookings and moves checked in code, gate times, waiting and detention, proposals when the ETA moves, the day view, sample records |
| `onboarding.ts` | Partner documents with expiry, the carrier block and its lift, onboarding checklists, supplier performance, sample documents |
| `whtwin.ts` | Warehouse twin: site layout and roster, a minute-by-minute day with docks and staging as limits, 30 runs with ranges, what-ifs, sizing from stock records, sample setups |
| `slotting.ts` | Slotting: locations at two levels, picks and partners from the site's records, the proposal, walking per order, moves approved and recorded as done |
| `labour.ts` | Labour planning: work per unit as the twin counts it, the forecast index and weekday shape for a site, people needed per shift against planned, the cost to close a gap |
| `yard.ts` | Yard and gate twin: a peak day of trucks through the gate, yard spots, yard moves and doors from the dock setup, arrival spread and door times from gate records, 30 runs with ranges, what-ifs, the twin replayed on recorded days against the gate |
| `changes.ts` | What changed this week: every testable measure over every slice, last 7 days against 28, Benjamini-Hochberg control, impact ranking, wider findings folded under the narrower one that explains them |
| `dataquality.ts` | Data quality: steps never reported, late messages, times out of order, silent shipments and conflicting times per carrier, source and client, scored against their chances; the trust note |
| `demand.ts`, `demandfc.ts` | Demand planning (#712, IBP part 1): sales history events, series by SKU, customer and site at week or month grain, the forecast methods and their choice by holdout with ranges (`demandfc.ts`, run in the worker as `demandForecast`), overrides, the consensus plan (`planFor`, `planLines`) and its final record, accuracy pairs, the site index the labour plan reads, practice history for the sandbox |
| `soe.ts` | S&OE weekly bridge (#719): the week's share of the IBP plan per client, lane and site with gap thresholds, actuals from delivered shipments or recorded actuals that replace them, plan against actual and gaps by client/lane/site, suggested short-term actions, decisions log and reviews, the carry into the next IBP cycle, practice week, processes hub card |
| `supplyplan.ts` | Supply planning (#713, IBP part 2): supply sources per SKU and site (`SUPPLY_SOURCE_SET`), the unconstrained and constrained plan by site, lane family and period from the consensus demand plan within supplier, dock and carrier capacity (`supplyPlan`), gaps with ranges from the demand range and costed options (estimates), chosen options (`SUPPLY_OPTION_CHOSEN`), supplier commitments and their replies (`SUPPLY_COMMITMENT_SET`), practice sources for the sandbox |
| `planningdesk.ts`, `agents/planning.ts` | The Planning desk (#1187): each closed week of sales since the consensus plan against its range, supplier cuts and disruptions recorded since, and counts under the adopted safety stock; when a change is lasting and more than chance (`checkDemand`, `chanceBar`), four priced options day by day over 56 days, raised early when waiting for the monthly meeting costs more; the duty `planning.stock` on the agents' contract. Proposes only; no event of its own |
| `stockpolicy.ts` | Inventory optimisation (#714, IBP part 3): inputs per SKU and site from the demand plan, sales history, supply sources, transit spread and positions (recorded inputs stand in), ABC/XYZ classes and admin service levels, safety stock z·√(L·σd² + d²·σL²), reorder point and order-up-to target, central-versus-regional two-tier comparison at the same service level, policy proposals and adoption feeding `supplyPlan`'s `targetStock`, practice inputs, processes hub card |
| `mforecast.ts` | Forecasts for every measure: weekly values from the catalogue, the level of the last 6 weeks, ranges from the method's past errors at each horizon, coverage |
| `kernel/mtargets.ts` | Targets on any measure and their standing from `mforecast.forecast` |
| `kernel/spend.ts` | Freight spend from approved carrier invoices, leakage, and the typed-in market benchmark |
| `kernel/moneyflow.ts` | Where the money goes (#1076): invoiced and asked-back money as cells from a reason to an outcome, summed into nodes and bands; one invoice from contract price to billed price |
| `kernel/ownindex.ts` | The own market index (#405): prices from tender bids, accepted load tenders and approved invoices' base freight, per lane, unit and ISO week, as medians with ranges; thin weeks marked; offered to `benchmark()` as "Own index (team prices)" |
| `kernel/datasharing.ts` | The data-sharing agreement (#545): four uses with plain terms and a version, `DATA_SHARING_SET` (admin), consent history and spells, withdrawal from the moment it is recorded; the anonymiser (`previewRows`: lane by region, ISO week, rounded prices and medians, groups too small to hide a client dropped) and `handOff` (live workspace and consented uses only) for `sources.sharing` |
| `kernel/dataindices.ts` | Lane rate and reliability indices (#517), sandbox slice: simulated opted-in contributions pooled by region lane, mode, unit and ISO week; rate, transit and on-time medians with quarter-point ranges and counts only at 5 teams and 20 observations with no team above 40%; methodology, practice licence, CSV/JSON downloads and the future API shape. No live data, licence, key or network |
| `kernel/peers.ts` | Percentiles among like-for-like peers, with ranges |
| `kernel/kpitree.ts` | The KPI tree: top measures broken down by mode, carrier, lane, stage and charge |
| `kernel/sqlmini.ts`, `kernel/sqltables.ts` | The workbench: a read-only SQL engine and the tables it reads, by role |
| `kernel/laneheat.ts` | Lane heatmaps: a catalogue measure per lane and its colour step |
| `kernel/spatial.ts` | Spatial building blocks (#445): distance from a point to a lane (`nearLane`), lane corridors (Turf buffers), H3 cells for lanes and areas, `indexLanes` / `lanesInArea` / `lanesNear`, the hexagon heatmap. Loads H3 and Turf, so import it on demand only |
| `kernel/digest.ts` | Weekly digests per role, by rules, with an optional Claude wording checked against the figures |
| `kernel/frontier.ts` | The trade-off frontier: the best plan at each budget, run through the twin, and revised plans |
| `kernel/conformal.ts` | Arrival ranges with a stated coverage: split and adaptive conformal prediction on the OS's own errors |
| `kernel/overrides.ts` | Learning from overrides: acceptance per kind of move, reasons, and the higher bar for kinds people turn down |
| `kernel/worstcase.ts` | Worst-case search: the combination of disruptions that would hurt the shipments in flight most |
| `kernel/autonomy.ts` | Earned autonomy: which kinds of move the room may order alone, from approvals and outcomes |
| `flowsim.ts` | Automated warehouse seam (#278): our site setup → an openflow3d goods-to-person scenario; seeded headless runs with ranges; the live simulation for the 3D view |
| `flowwhatif.ts` | Automated warehouse what-ifs and worst outage (#280): paired runs on the same seeds, change with range and a clear/not clear reading; a step-by-step search over machine outages |
| `duck.ts` | DuckDB seam for the workbench (#312): a fresh in-memory database per set of tables and CSV files, then no file or network access; our time functions rewritten to macros; one SELECT or WITH |
| `workers.ts` | Background work (#311): `runTask` runs a function from `work/tasks.ts` in a pool of module workers (up to 4), main-thread fallback; same answer either way |
| `optimise.ts` | Exact optimisation with HiGHS (#313): network design as a mixed-integer model (open facilities, one compliant route per flow, carbon cap); gap to the search and the cost of each limit; the search is the fallback |
| `client.ts` | Client updates: the client-safe tracking view, delay notices due, rule drafts and the fact check on rewrites, the weekly summary |
| `docs.ts` | Shipping documents: rule and Claude readers with checked passages, differences from the booking, the DOC_MISMATCH exception |
| `docread.ts`, `docscan.ts` | Documents read in the browser (#314): PDF.js text and Tesseract OCR from files in the page's own folder (`vendor/`, copied by `scripts/vendor.mjs`), rules into fields with a confidence each, Claude as checker only; confirmed fields go to the intake inbox and freight audit |
| `sheets.ts` | Spreadsheets in and out (#317): column mapping guessed from headers, every row checked before orders, rate cards or carrier scorecards (`CARRIER_SCORECARD_IMPORTED`) are written; workbooks from a `SheetSpec` that say whether the data is simulated, with a client's never carrying money columns (`exportColumns`); SheetJS is loaded only through `ui/xlsx.tsx` |
| `sheetclean.ts`, `shipsheet.ts` | "Connect your data" (#1204): an untidy sheet to plain rows (header under title rows, column matches on top of `guessMapping`, how dates, weights and currency are written, each open point a question), and the shipments reader: names settled against the place list, rows joined into legs, a repeat recognised, a later file's changes as events, an import taken back out (`SHIPMENT_WITHDRAWN`) |
| `setupcrew.ts`, `setuptables.ts`, `setupsheet.ts`, `setupgrid.ts`, `setuptext.ts`, `setupleft.ts`, `setupcharge.ts`, `setupapply.ts`, `setuprehearsal.ts`, `firstorders.ts` | "Client setup" (#1384, #1463, #1476): a new client's pile of files to one setup. The crew names each file, reads it with `sheetclean.ts`, `clientcontract.ts` and `contract.ts`, and gives a list of items: each a value with its file and passage, or a question. It is one function of the files and the answers so far, so nothing is kept between runs. A sheet with unknown headings is read by what its cells hold and proposed as one question. `setupgrid.ts` turns a price table with a column per carrier into one row per price; `setupleft.ts` reads the text a second time and makes a question of whatever no rule used, never a value. The rehearsal runs the shipment file's last 90 days through the settled values; the apply step turns approved sections into the reference events that exist today and lists what it leaves out. `setupcharge.ts` reads what the client pays on top of the carrier's price. `firstorders.ts` runs the first ten orders of the client's sheet through events held in memory and the same projections, audit and billing as everywhere else, writes nothing, ranks what stopped them, and puts the open questions in the order they are worth asking. Practice files only (`PRACTICE_ONLY`), sandbox only. Scores: `docs/SETUP_CREW.md` |
| `setupreader.ts` | Claude answers the questions the setup crew leaves open (#1525). **Off** (`CLAUDE_READS_SETUP`). `readSetup()` sends numbered lines and the open questions, takes only a choice, a typed value or the columns of a sheet with new headings, each with its line, and `checkAnswers()` decides by rules what is kept. What is kept goes to the crew as `Told.answers` with `Told.read` (the lines) and `Told.columns`; a person's answers win. The screen part is `ui/SetupReader.tsx`. What a real test would cost is in `docs/SETUP_CREW.md`. |
| `datafeeds.ts` | The list of feeds (#1204): sources as a person confirmed them, each import with what was taken and refused, `feedSources` for the screen and feed health (#1205), the connections to make and what each feed switches on, and the `FeedServer` seam (`sources.feeds`, off until #1206) |
| `netmap.ts` | The flat lanes map (#316): sites and lanes as GeoJSON for the MapLibre map under Network → Lanes map, sea lanes along the globe's routes; no reference, vessel or time drawn |
| `basemapdata.ts` | The maps' detailed basemaps (#705): Natural Earth 1:50m and 1:10m files (`scaleAt`/`scaleRanges` decide which draws at which zoom) and Natural Earth populated places, fetched from the app's folder on demand |
| `maplabels.ts` | Map labels that never overlap, denser by zoom (`layoutLabels`), the road regions in view and the road layer's GeoJSON (#705); the shared MapLibre side is `ui/mapkit.ts` |
| `meaning.ts`, `meaningload.ts` | Search by meaning (#315): the BERT tokenizer, mean pooling, the texts indexed and the keyword fallback; the loader for ONNX Runtime Web and all-MiniLM-L6-v2 from `vendor/`, only when asked for |
| `learneta.ts` | A learned arrival-time model (#315): ridge regression on `features.ts` correcting the built-in prediction, judged 3 days and 1 day ahead on a final set looked at once (`LEARNED_ETA_CHECKED`); an admin may adopt it (`LEARNED_ETA_ADOPTED`) only when `change()` calls it a real improvement |
| `learnetacheck.ts` | The one look at the final set that decides whether the learned model may be adopted (#1392) |
| `briefing.ts` | The daily briefing (#185): what changed, what waits on a decision today and what the OS did alone, by role, each item naming the screen it came from |
| `scenario.ts` | The scenario room: a what-if in plain words turned into settings by Claude or rules, checked by a person, run through the twin with ranges and the moves the ops room would make |
| `carbonpath.ts` | Pathways to a client's carbon target (#183): levers month by month with their share, range, internal cost and effect on transit; all estimates with stated assumptions |
| `lanecost.ts` | Cost per lane with inventory (#182): transport cost, transit spread, safety and in-transit stock and their holding cost per lane and mode |
| `sensors.ts`, `sensorview.ts` | Cargo sensors (#186, #197): readings as `SENSOR_READINGS` events, limits, excursions that raise exceptions and back claims; what the sensor screens draw |
| `claimamount.ts` | Reading a claim amount from text without a decimal comma inflating it |
| `decisioncheck.ts` | Value of checking a recovery move's prerequisite before paying for it: scenarios, not measured savings |
| `work/worker.ts` | The background worker for `workers.ts`: runs one task from `work/tasks.ts` per message |
| `providers/supabase.ts`, `providers/claude-proxy.ts` | Standalone providers: Supabase behind the `Backend` seam (row-level security is the guard), and the Claude proxy in the shape of the artifact's `sample` capability |
| `chain.ts` | Tamper evidence: per-shipment SHA-256 chains, seals, verification naming the first broken link, proof export |
| `claims.ts` | Claims against carriers: evidence from the event log, notice and time-bar clocks by mode, recovered amounts into margin |
| `promise.ts` | Delivery dates at a stated likelihood from the twin, the lever cost of an earlier date, and how quoted dates held |
| `precedent.ts` | How exceptions like this one were closed before: similar cases by rule, place, carrier and mode, grouped by action, with deliveries saved |
| `contract.ts` | Carrier contracts read into terms beside their passages (Claude, checked against the text, or rules), unclear clauses listed, rate cards drafted for approval |
| `consolidate.ts` | Open orders on the same client, lane and week that are cheaper as one load: saving, CO2e and the cost of waiting |
| `loading.ts` | How goods sit in a container or truck: packages per SKU (sample sizes), a floor plan of stacked columns, fill by volume, weight and floor, axle loads or container balance, and whether a consolidation group fits the units it was priced on |
| `parcel.ts` | Parcel carriers (#698): services from a flat rate sheet (zones by pincode prefix, slabs, divisor, fuel and COD, promised days) published by an admin (`PARCEL_SERVICE_PUBLISHED`), chargeable weight, `rateShop`, bookings with the reason and no tracking number, tracking numbers and deliveries entered by a person, labels and daily manifests, parcel invoices audited against the booked version into recovery findings; sample sheet and practice data for the sandbox only |
| `product.ts` | The product master (#462): items with their real package as events (`PRODUCT_SET`, `PRODUCTS_IMPORTED`), types of goods with an assumed density and package (`PRODUCT_CATEGORY_SET`, admin), `projectProducts`, the sheet reader with its checks, `densityOf` for network design; `packOf` in `loading.ts` falls back from the item to the sandbox's sample sizes, the type of goods and the standard pallet |
| `pack3d.ts` | 3D loading: each package placed as a box with its handling rules (sample: this side up, fragile, no stacking, and the weight its stacking limit allows on top), at least 75% of its base supported, delivery stops loaded last-first so nothing for a later stop blocks an earlier one; centre of gravity and axles measured with `measureStacks` from `loading.ts`; `verify3d` checks every rule on its own, and `choosePlan` keeps the 3D plan only when it places everything in no more units than the column plan, which stays the baseline |
| `boxchoice.ts` | Container choice for sea orders: 20 ft, 40 ft, high cube and LCL priced from the contract rate cards on the sea leg (LCL by the revenue tonne), box counts from the packing plan, the cost of the space left over, and the cheapest that fits; a person sets the load's container with `LOAD_EQUIPMENT_SET` before tendering |
| `boxcost.ts` | What each container option costs and which is cheapest; `boxchoice.ts` keeps the types and the lane's sea leg (#1392) |
| `securing.ts` | Load securing against the CTU Code for each unit of a packing plan: the Code's acceleration rows (road, rail, sea areas A to C), the worst leg of the route per direction, friction, wall resistance, gaps, door-end battens, dunnage bags, top-over straps, lashing points and tipping, each line with the section it comes from; the loader's ticks are `SECURING_TICKED` events |
| `workload.ts` | Team workload for team leads: open and expected exceptions per person and shift (IST), time to acknowledge and resolve with ranges, people needed against the volume forecast, and a suggested rebalance that assigns only when pressed; practice names stand in for the simulator in the sandbox |
| `stress.ts` | Named shocks run through the twin against the book in flight: late deliveries, cost, extra freight and CO2e against the baseline, resilience by client and lane |
| `stock.ts` | Order lines against need-by dates: stock at risk by client and site (on the ETA or the twin), and order-line OTIF |
| `processes.ts`, `processstatus.ts` | The Processes hub (#728): every end-to-end process as data (what it is, framework and why, stages with their screens, the Academy track as lesson ids, live or coming with its issue); certificates (`PROCESS_CERTIFIED`, `projectCertificates`); live counts per stage, where a process stands and its health from existing projections (`processstatus.ts`, kept apart so the Academy does not load them) |
| `process.ts` | The paths shipments actually took, from the event log: traces, a directly-follows graph, variants, each leg against its plan, and where to draw it |
| `value.ts` | What the OS delivered in a period: measured and estimated figures, kept apart, each with its evidence |
| `dnd.ts` | Demurrage and detention clocks per ocean container leg, their cost and forecast, and the free-time exception |
| `billing.ts` | The sell side: client rates, revenue and margin per shipment, client invoices approved by a person |
| `audit.ts` | Freight audit and pay: rate cards, three-way match, disputes, approvals, accruals |
| `analytics.ts` | KPI and report calculations |
| `explain.ts` | Why a figure moved (exact split by group, performance against mix) and lead time by journey stage |
| `factors.ts` | What explains a measure: on time, transit or cost per shipment fitted on eight factors at once by pivoted least squares, effects against a comparable value with robust ranges, factors that cannot be told apart, the rules summary and Claude's facts |
| `metrics.ts` | The catalogue of measures and dimensions: one definition per figure, grouping, ranges, and the test for real change against noise |
| `stats.ts` | The ranges around a share and a median, which `metrics.ts` passes on. The kernel imports them from here, so the catalogue is not in the first screen (#1392) |
| `portal.ts` | The client portal (#12): a client user's page worked out from their client's copy of the live log (`client_events`): their shipments through `trackingView`, the on-time, median-against-plan and emissions measures with their ranges, approved updates and proof of delivery, and the CSV of the client feed. Reads nothing else and writes nothing. Shown by `ui/ClientPortal.tsx` from `ui/SignIn.tsx` |
| `feed.ts` | The analytics feed for BI tools (#37): a team's or one client's live figures as flat tables (shipments, legs, milestones, exceptions, costs, emissions, measures, definitions), built with `buildRows` and each measure's own calculation; money only in an admin's feed, exceptions only in a team's, emissions marked as estimates. Served by `server/feed` (Edge Function `feed`) |
| `work.ts` | Workspaces (live and sandbox), team master data, shipments registered by hand, My work and shift handover |
| `weather.ts`, `weathersheet.ts` | Weather warnings (#418): `WEATHER_WARNING_SET`, `projectWeather`, `warningErrors`, the match to lanes (`lanesHit`) and to shipments in flight (`dueThrough`, `weatherView`), the delay assumed by kind and level, and `weatherDef`, a warning as a twin stress scenario on its own dates; the sheet reader. A feed plugs in at `sources.weather` (off) |
| `notes.ts` | Notes with @mentions on shipments, exceptions and claims (#379): `NOTE_ADDED`, `NOTE_EDITED`, `NOTE_OPENED` on their own `_note:` aggregate, `projectNotes`, `notesFor`, `mentionsFor`; internal, never in the client-safe copy |
| `academy.ts`, `glossary.ts`, `lessons/` | The Academy (#542): tracks of lessons, practice cases set up in the sandbox (`SITUATIONS`), step checks, `LESSON_*` progress events and `projectLessons`; the glossary of terms lessons link to; the tracks themselves (see "Academy lessons" below) |
| `paths.ts` | Paths, views by job (#729): the one list of paths (apps in the rail, tabs in front, what the home counts, Academy tracks, process links), the shipper edition's paths, `PATHS_CHOSEN` and `PATH_DEFAULT_SET` and the order that decides a person's paths (`resolvePaths`), `splitTabs` for the "More" menu; the frame side is `ui/paths.tsx` and the home `ui/PathHome.tsx` |
| `features.ts`, `evolve.ts`, `evolution.tsx`, `sandbox.ts` | Self-evolution: features, the frozen scoring harness, the improvement loop, the worker sandbox |
| `apps/` | Your own apps (#1388): `contract.ts` (an app is a name, what it may read from a fixed list, and `function app(data)` returning a screen described as data; `readScreen` checks and cuts what comes back; `APP_*` events and `projectApps`), `feed.ts` (the data for one run, field by field, only what was asked for), `run.ts` (one run in `sandbox.ts`, 3 seconds), `commands.ts` (the five things a button may propose, in the host's words), `starters.ts` (three hand-written apps). Sandbox workspace only. Drawn by `ui/apps/AppScreen.tsx`. A new part of a screen or a new command is added here, never in an app |

## Apps (`src/ui`)

`Shell.tsx` is the frame and router (hash routes, one-key shortcuts). One file per app: `Overview` (tower),
`Globe` (+ `globe/scene.ts`, three.js), `Radar`, `Twin`, `Ops`, `Shipments`, `Detail`, `Exceptions`,
`MyWork`, `NewShipment`, `Setup` (first run of Live, master data), `Intake`, `Network`, `SimData`, `Orders`, `Audit`, `Analytics` (with `Explore` and `Explain`), `Evolution`. `Demo.tsx` and `demoBus.ts`
drive the guided demo by sending commands to the apps; `Academy.tsx` and `LessonBar.tsx` are the Academy. Shared pieces are in `bits.tsx` and `format.ts`.

Apps other than Overview and Shipments load on demand (#309): `screens.tsx` wraps each in `lazy()`, so the
artifact build gives each its own file, fetched the first time the screen is opened. A new top-level app goes
there. The artifact is the folder `artifact/`; every reference in it is relative because Claude serves it
under a sub-path.

## Academy lessons

The Academy (`ui/Academy.tsx`, route `#academy`) lists tracks; an open lesson runs in the lesson bar
(`ui/LessonBar.tsx`) above whatever screen the learner is on. The engine is `kernel/academy.ts`; the content is
`kernel/lessons/`.

- A **track** (`Track`) has an id, a title, a blurb, a badge name, its lessons and optionally the tour that
  introduces the same ground. Add it to `TRACKS` in `kernel/lessons/index.ts`.
- A **lesson** has `why` (the narrated intro: why it matters, in plain words), `minutes`, `steps`, `wrap` (said at
  the end) and optionally `situation`, the name of a practice case in `SITUATIONS`.
- A **practice case** is a `SituationBuilder`: `(learner, lessonId, attempt, now) → { events, facts }`. It must be
  deterministic, build its events from the simulator's own pieces (`makePlan`, sample lines) with `source: 'sim'`,
  date them before `now`, and give its shipment an id and an `LSN-` reference from the learner and attempt, so
  every learner gets the same case under their own reference and "Start again" makes a fresh one. The facts
  (shipment id, reference, right answers) are stored on `LESSON_STARTED`. `planLessonStart` refuses outside the
  sandbox; `k.startLesson` writes `LESSON_STARTED` and the case as one document.
  A track's own cases can sit in their own file that adds them to `SITUATIONS` when it loads
  (`lessons/opscases.ts`, with `practiceShip` for a shipment on any sample lane timed to one of its steps).
- A **step** has `do` (one short sentence), `hint` (generous: where to click, what to look for), optionally `show`
  (`route`, tabs to `click`, the `target` to ring as in the guide's tours, and `open: 'shipment' | 'exception'`),
  `done` (said when it passes), and exactly one of `check` or `ask`. `check(ctx)` is a pure predicate over
  `ctx.since` (events recorded since the lesson began, so the case's own events never count), `ctx.facts`,
  `ctx.me` and `ctx.ui` (`route`, the open shipment); `didOnShipment(ctx, type)` covers the common case. `ask`
  is a question about what is on screen with `choices(facts)` and `answer(facts)`. Text may be a function of the
  facts and may link glossary terms as `[[ETA]]` or `[[shown words|ETA]]`.
- Progress: the bar writes `LESSON_STEP_DONE` when the current step passes and `LESSON_COMPLETED` after the last,
  with `k.record(…, 'lesson', key)`; ids are fixed by learner, lesson, attempt and step, so a repeat is harmless.
- Practice cases may live beside their track: `kernel/lessons/businesscases.ts` (#543) adds its builders to `SITUATIONS` when imported. A case that needs a rate card writes the sandbox seed's own card and diesel events (`sampleSeed`), so the ids match and nothing is written twice.
- "From your team" is built from the log, not listed in `TRACKS`: `withTeamTrack` (`kernel/lessons/fromteam.ts`) turns published know-how playbooks (#547) into lessons with one question each. Screens read tracks with `ui/useTracks.ts`.
- **Tours** (#544): one short tour per app in `ui/apptours.ts` (static data: steps with `route`, `click`, `target` and a body that may link glossary terms; `lesson` names the lesson offered at the end). Every screen in `screens.tsx` belongs to a tour's `screens` or to `NOT_APPS` (`tests/logic/apptourstest.ts`). "Start here" (`ui/StartHere.tsx`) records the person's role as `TOUR_ROLE_SET`; `kernel/tourroles.ts` orders app tours, tours by area and tracks for it.
- `lessonErrors(TRACKS)` (run by `tests/logic/academytest.ts`) refuses duplicate ids, a step with no check or
  question, a missing hint, an unknown practice case and a glossary link to a term not in `glossary.ts`.

## Workspaces

One store holds two books. `put` stamps every event written in the live workspace with `ws: 'live'`; the
kernel filters the log to the current workspace before projecting anything, so no screen can mix them.
A live event document also has its own path, `events/live_<id>` (`workspacePath`, `eventDocId` in
`work.ts`), so the same event written in both workspaces is two documents, and `flatten` de-duplicates an
event within its workspace (`eventKey`). The scheduled worker and the other server handlers store live
events under the same id, so one written by both is stored once. Live documents stored before this under
the plain id still load. Evolution events are shared. Team master data (`REF_*_SET` events) is folded into the reference lists in
`ref.ts` before projection: the sample shippers are offered only in the sandbox, built-in carriers and
places in both. In Live the simulator, sample generators, triggered disruptions and the simulated network
feed are off, booked loads carry no generated references, and tenders are sent by a person.

## Seams: what to replace to go to production

| Seam | Today | Production |
|---|---|---|
| `store.ts` `Backend` | local storage, the artifact's shared database, or Supabase standalone (`providers/supabase.ts`) | a real event store (Postgres) with auth and row-level rules |
| `sources.network` | simulated network panel | visibility provider, carrier and port feeds |
| `sources.truth` | the simulator's world, used as an answer key | `null` |
| `sources.market` (`market.ts`) | market rate figures and trend indices: the log's figures, typed in or imported from a sheet (`MARKET_INDEX_ENTERED`, `MARKET_FIGURES_IMPORTED`) | a licensed rate feed (#400), the team's own prices (#405), as more `MarketProvider`s |
| `sources.sharing` (`datasharing.ts`) | off: nothing leaves the team; the preview shows what would | the pooled data store (#546), receiving consented, anonymised rows |
| `sources.lanes` (`lanes.ts`) | the lanes the team defines (`REF_LANE_SET`), plus the simulator's sample lanes in the sandbox | the same events, or a lane export from a TMS or contract system |
| shipment milestones | simulator tick, manual entry, intake | carrier APIs / EDI, mapped to the same milestone events |
| `ai.ts` `sampleJson` | the artifact's Claude capability, or the Claude proxy standalone (`providers/claude-proxy.ts`, `server/ai`) | the same proxy, with the team's budget |
| `ai.ts` Gmail functions | the artifact's Gmail connector | Gmail or Microsoft Graph with the user's sign-in |
| identity in `kernel.tsx` | the artifact's user capability, or Supabase sign-in and `memberships` standalone | your own sign-in and roles |
| `carbon.ts` intensities | indicative placeholders | current GLEC defaults or carrier primary data |
| `audit.ts` rate cards, FX | sample figures | contracted rates and a rates feed |

The Data sources table in the app (`Sim & data`) lists every input area and its current provider; keep it
in step with `SOURCE_MAP` in `sourcemap.ts`.

## Self-evolution, briefly

Modules (ETA predictor, early-warning rule, customs clearance predictor, file importer, analytics view) are written by the model, run in
a blob Web Worker with network and storage blocked, and scored by a harness the model cannot change:
time-ordered 60/40 split, a required margin over the live module, and 95% confidence. Snapshots are timed from the
plan, never from the actual delivery, which would give the answer away; the test carries a version (`HARNESS`), and a
score from an earlier version decides nothing. A winner must then pass
on an untouched final set of the newest deliveries, recorded by event, never shown to the rewriter, and retired
once it decides a promotion or after five failures. Winners are promoted
as events; a supervisor rolls back a module that underperforms on live deliveries; every eighth attempt the
strategy text itself is rewritten. Everything is an event, so the whole history can be replayed.
`projectEvolve(events, workspace)` applies two limits on Live (#908): a version runs there only with a held-out pass and a
final pass on Live's own deliveries (`provenReal`), and an automatic rollback judged on practice shipments is ignored there.
Separately, the learned arrival-time model (`learneta.ts`) is trained on the page and judged the same way; an
adopted model sets predicted delivery only while no self-written ETA module is active.

## Interface conventions

- Dense operations layout; system font stack; tabular numbers.
- Chart series colours `#257de0` and `#f47230`; status colours (red, amber, green) are reserved for status.
  An amount shown on a mark uses one hue from light to dark (`--q1` to `--q5`), never a rainbow.
  One axis per chart, a legend for two or more series, hover detail on every mark.
- Sentence case, plain words, units on numbers.

## Related documents

- `docs/SPEC.md` – technical spec with a "built as" section per slice (live copy: https://claude.ai/artifact/QKfQjhxRJmuKP7Ggr9x7PN)
- `docs/AGENTS.md` – agents: modes, limits, the two runtimes and how to add one
- `docs/ROADMAP.md` – from MVP to a real 4PL OS: target architecture, feeds, roadmap, costs (live copy: https://claude.ai/artifact/PAKAHPteUe4zTzEhMQyGCf)
- Published artifact: https://claude.ai/artifact/LCoiPLr7KNSPtGzm62Gqnx
