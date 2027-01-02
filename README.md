# 4PL OS

A working prototype of an operating system for a fourth-party logistics provider (a 4PL: the company that
runs a client's whole supply chain through other carriers and warehouses). It runs in the browser.
Everything is built on an append-only event log; every screen is a projection of it.

**Status: prototype on simulated data.** Shipments, network traffic, disruptions, carrier performance,
rates, duty tables and emission intensities all come from a seeded simulator or from sample records that say so
on screen. Carrier names are real company names used as labels; nothing here describes their actual
performance.

**Current version: the published artifact `1798885102-9004` (2 January 2027).** Numbered releases stopped at 0.78.0; since then each published artifact version is recorded in [`docs/STATUS.md`](docs/STATUS.md), and every change is in [`docs/CHANGELOG.md`](docs/CHANGELOG.md);
what is being worked on now is in [`docs/STATUS.md`](docs/STATUS.md) and the open issues.

## Two ways it runs

The same source is published in two forms. Every screen in "What is in it" below runs in both; what differs
is where the data lives, how Claude is reached, and what can run with no browser open.

| | Claude artifact | Standalone app with the backend |
|---|---|---|
| What it is | A folder of files (`pnpm build:artifact`), published as a Claude artifact and opened inside Claude; each screen loads when opened | The Vite build on Cloudflare Pages (https://4pl-os.pages.dev) with Supabase behind it |
| Who it is for | Trying the whole product on practice data, with nothing to set up | A team working on its own live shipments |
| Sign-in | The Claude account of whoever opens it | An emailed link; an admin invites people. A shipper can start a free workspace of its own once the owner turns sign-up on |
| Roles | Viewer, contributor and admin, checked in the app | The same roles, also enforced on the server by row-level security |
| Storage | The artifact's shared store | Supabase (Postgres), each team's data visible only to its members. With no backend configured: the browser's local storage |
| Claude | Through the artifact, as the person using it | Through a server route, `/api/ai`, with a daily budget per person and a log of every call. No key is ever in the browser |
| With no Claude | Every AI feature falls back to rules | The same |
| With no browser open | Nothing runs | A worker every 15 minutes: radar warnings and draft ops plans on the live workspace. It never approves a plan. Every 6 hours, once its key is set, it reads world news near the team's places and carriers from GDELT (internal only). Every 3 hours it fetches rain forecasts from Open-Meteo for the team's sites, ports and road legs and turns heavy rain into warnings (free plan, **non-commercial use only**) |
| Mail intake | Gmail, through the artifact's connector | Not yet |
| Files from partners | Paste or upload on the intake screen | EDI and file drops: IFTSTA and X12 214 status, INVOIC, X12 210 and CSV invoices in; IFTMIN booking requests written to an outbox (nothing is sent) |
| Carrier tracking | Simulated | Connectors to ocean carriers' DCSA Track & Trace APIs, switched on per carrier by its key |
| Clients | Client updates shows what a client would see | A client user who signs in gets the client portal: their own live shipments, figures and approved updates, from an allowlisted copy of their events, plus the monthly scorecard against their own contract, the value report and the quarterly review an admin shares with them. Carrier pages are still to come (#12) |
| Alerts | On screen | Approve and reject links per person and radar-warning digests (held until an email provider is chosen); a team Slack or Teams channel and each person's own alert settings; a bell in the header with each contributor's and admin's own alerts, unread count and a button that opens the plan or the radar (#378), and notes that mention them until they open the note (#408) |
| Built by | The artifact session (Claude in the browser), which also publishes | The code session (Claude Code), behind the same seams |

Both forms keep a **sandbox** (simulated shipments for practice) apart from the **live** workspace, and no
simulated figure is ever written into live data. The sections from "Backend and sign-in" down describe the
standalone form in detail.

## What is in it

The apps in the left rail, narrowed to the ones a job needs by the path a person picks. Each row below is built, tested and in the published artifact unless it says
otherwise.

### Seeing what is happening

| Area | What it does |
|---|---|
| Paths: views by job | Nine paths (Operations, Planning, Finance, Commercial and client management, Sustainability, Risk and quality, Administration, Executive, and Everything) each show only the apps that job needs in the left rail, keep the tabs it uses in front with the rest behind “More”, and open on a home page with what needs the person now (deadlines passed, approvals, invoices to review and other queues, each opening its screen), the Academy tracks for the job and its process pages. The Executive home also shows the headline measures with their ranges and changes, the decisions waiting across processes and each process's health (#800). A person ticks the paths they work in and switches between them in one click from the top bar; an admin sets the default per role (from “Start here”) or per person, and a person's own choice wins. The search box, the g-key shortcuts and Everything still reach every screen, and tours and lessons show every app while they are open. A shipper team gets paths without the client layer (#729) |
| The team's menu | An admin picks which apps the team sees in the left bar, starting from a ready-made menu for its business (4PLs and forwarders, finance teams, manufacturers and exporters, importers and brands, planners, online sellers, warehouse operators). A new team's live workspace starts short. It is not a permission: search, links and the Academy still open every app, and a hidden one can be added back in one click |
| Looks | **Look** in the top bar: the current look and four others (The Waterline, Engraved Ledger, Long Shadow and The Mix), light or dark, on every screen. Kept in the person's browser |
| The app frame | A welcome in an empty sandbox that shows the product as one shipment's journey; a command palette (Ctrl K) that opens on what you used last and previews the chosen shipment or app; loading outlines; short motion that never holds a click up and is off with reduced motion |
| Control tower, shipments, exceptions | Ocean, air, road and warehouse shipments on DCSA and IATA-mapped milestones, SLA clocks, escalation, exceptions one radar warning raises grouped into one row that opens to its shipments, and a My work list with handover notes; team notes with @mentions on shipments, exceptions and claims, shown in My work until opened and never to clients; a connection watch above the Shipments list shows leg-to-leg hand-overs still to come, tightest first, each time labelled actual, estimate or plan with planned slack beside current slack, under 12 hours called tight as a stated assumption and not a carrier’s minimum connect time, different-place hand-overs counted apart and never judged, advice only and nothing rebooked or contacted (simulated in the sandbox) (#2343); a collapsed cut-off watch below the Shipments list keeps the document, VGM and gate cut-offs a person recorded there for ocean and air legs leaving soon, soonest first, never assumed from the departure time, a leg with none recorded not checked rather than safe, nothing filed or contacted, and the same recorded cut-offs feed the cut-off starter app, which shows a recorded cut-off where one exists and otherwise the planned receive time marked plan, no cut-off recorded, never calling the plan a cut-off (#2354) |
| Earlier day | The top bar opens every screen as it stood at an earlier moment, in either workspace: what had been recorded by then, evaluated at that moment, read only, with a bar across the top, steps from event to event and one button back to now. A shipment shows what was known then beside what is known now, and each exception opens the day it was raised |
| Branches | A private copy of the operation, kept in the browser, from either workspace as it stands or from an earlier day. Book, plan and approve in it, move it on by days with the simulator (labelled simulated), and go back: nothing done in a branch reaches the workspace, and nothing leaves it (no mail, links, webhooks or calls to Claude). Its colour and name show on every screen. Back in the workspace, a branch is compared with things as they stand on on-time rate, delay, cost, margin (internal), CO2e (estimate) and exceptions, each with its range, and chosen decisions (a load, a recovery plan) come back as proposals a person approves, checked again against today's facts The shipments still open can be played 200 times in both on the same random draws, so what differs is what was decided (a forecast, simulated), and a recovery plan brought back carries its branch, for the person approving to open. |
| Shipment journey | Each shipment opens on one chart: legs on a time axis, plan over actual, where time was lost, now, and the arrival ahead as 20 equally likely dots (an estimate from the OS's own past prediction errors). Exceptions, documents and sensor readings share the axis; each mark opens its record, and the same facts are in a table |
| EDI practice examples | Sandbox only, simulated: X12 214 and EDIFACT IFTSTA status examples use the existing parser; Intake can run synthetic X12 210 and INVOIC samples against a practice shipment, add invoices to Freight audit for review, show refused sample reasons, preview synthetic X12 990 tender responses without recording them, preview synthetic X12 210 and EDIFACT INVOIC freight invoices for a practice shipment without adding an invoice to Freight audit, and preview synthetic X12 945 warehouse shipping advice, 856 ship notices and 940 warehouse shipping orders without recording stock movements, receipts or orders, preview synthetic X12 214 and EDIFACT IFTSTA status messages without recording a milestone or staging item, and preview a synthetic X12 204 load tender without recording a booking, award or staging item, and preview a synthetic EDIFACT DESADV despatch advice without recording a receipt, stock movement, staging item or booking, and preview a synthetic EDIFACT IFTMIN transport instruction without recording a booking, award or staging item, and preview a synthetic X12 997 functional acknowledgement without recording an acknowledgement, and preview a synthetic X12 315 ocean status without recording a milestone or staging item, and preview a synthetic EDIFACT APERAK application error without recording an error or acknowledgement, and preview a synthetic EDIFACT IFCSUM consolidation summary without recording a consolidation or staging item, and preview a synthetic X12 211 bill of lading without recording a bill of lading or booking, and preview a synthetic EDIFACT IFTSAI forwarding schedule without recording a schedule or booking, and preview a synthetic EDIFACT COPARN container announcement (invented sample, not a COPARN specification) without recording a container release, return or booking, and preview a synthetic X12 300 ocean booking request (invented sample, not an X12 300 specification) without recording a booking. Partner setup, AS2/VAN transport and live connections remain open (#552) |
| Road tracking practice | Sandbox only, simulated: invented FASTag and SIM tracking samples behind the sources seam. Only an explicit consented SIM departure or arrival uniquely matched to a sandbox road leg and its planned place becomes a simulated milestone; ambiguous, conflicting, future or unsupported reports are held for review, and a FASTag toll crossing alone is not evidence of arrival or delivery. The disconnected source never calls a provider, accepts a key, writes events or uses live shipments; ULIP access, real consent verification, provider mapping and live road/air tracking are still to come (#558) |
| Triage field | Exceptions: every open exception as a mark, time left on its clock across and the estimated cost of one more day up, with those one radar warning raised tied together. Pick several to acknowledge them or take them on together; the same facts as a table |
| Recovery paths | Ops room: doing nothing, the room's plan and other budgets side by side, each with its total cost range and chance of arriving on time from the digital twin, and where the lowest-cost path changes when an assumption moves. Choosing another path records a revised plan for a person to approve. In Live, assumed move prices are labelled and every such move waits for a person |
| Speed at scale | Clicks stay responsive as the log grows: screens subscribe only to the data they read, projections re-run only for the event types they use, heavy ones (exceptions, freight audit, scorecards) recompute in background workers on a large fleet, and lists draw their first 100 rows with more on request (#675) |
| Globe | Every shipment on its sea lane or air arc in 3D (sea lanes on realistic sailing routes between 52 major ports, through Suez and Malacca), with delay building at ports; lanes coloured by delay, on-time rate, exceptions, cost or emissions, each opening its shipments |
| Live map | Network → Map: where every open shipment is now, on the same bundled basemap. Moving ones are dots (a recent GPS ping on road legs, otherwise an estimate from milestones, marked as such), waiting ones are counted at their site, and the figures add up to every open shipment. Filter by state, client and mode; open a shipment to see its journey, or a site to see what waits there, what arrives in 48 hours, its dock slots and its measured delay. Places where the radar flags a delay and weather warnings that touch our lanes are ringed, kept apart, each opening the shipments heading in. Colour the lanes by delay, on-time rate, exceptions, cost or emissions, or look up to seven days ahead at where shipments are expected to be. Where `MAP_TILES_URL` is set, the same street-level tiles as the lanes map appear as you zoom in. Not yet in the published artifact. |
| Lanes map | Network → Lanes map: a flat, zoomable map of every site in the catalogue and every lane shipments travel (ocean, air, road), sized by shipments, with the wider network optional in the sandbox. Pick a site to see it close up: its lanes in and out, its road legs and the shipments there now. The basemap (Natural Earth, down to 1:10m as you zoom in) ships with the app, so the map contacts no map service; from zoom 5 the main roads of the markets in view are drawn (simplified, from the road networks shipped with the app), road lanes follow the roads with their km by class of road, and cities, our sites and, close up, ports and airports are labelled without overlapping. A hexagon layer (H3) shows shipments now or open exceptions per area, loaded only when switched on. In the standalone build, once the owner hosts OpenStreetMap tile files on Cloudflare R2 and sets `MAP_TILES_URL` (#706, `docs/MAP-TILES.md`), the flat maps also draw street-level detail for the market in view, credited to OpenStreetMap contributors; without it, and always in the artifact, they contact no map service. |
| Cargo sensors | Temperature, humidity, shock and door readings from trackers charted on the shipment against the allowed band, with excursions marked and raised as exceptions; limits set per client by admins or per shipment, and the readings beside a damage or shortage claim. Linking devices and ingest keys on screen are not built yet. In the sandbox, practice readings are marked as such and each tracker shows the longest interval between recorded sample times, without inferring an outage. The limits screen summarises recorded readings across shipments: trackers, shipments judged against limits, shipments with readings but no limits (nothing judged) and excursions |
| Carton labels and piece counts | A QR label for every carton and pallet (A4 sheets or 100 x 150 mm), scanned at pickup and delivery by camera, photo or hand scanner; a short count raises an exception and goes into a claim's evidence |
| Live flows | Network → Lanes map → Live flows: shipments as moving trails along their routes with a time slider (the last 7 days, then expected positions for 3 days, labelled as estimates), colour by mode or status, radar incidents pulsing with the shipments they touch, and a 3D view with raised hexagons; drawn with WebGPU or WebGL2 where the browser has them, on a 2D canvas otherwise, with the same facts in a table. A planned trip plays along its route the same way. |
| Documents on the shipment | Bills of lading, invoices, packing lists and customs papers read by Claude or by rules, each field tied to its passage; exporter pack compares passages and suggests codes from the imported tariff for a person to check; a reviewed replacement document can resolve an unread HS list without deleting the original |
| Electronic trade documents practice | Sandbox only. On an ocean shipment, our own record of its bill of lading with DCSA's name for each field, the source of each value and what is missing; differences between the bill, invoice, packing list and booking before it is issued; and who holds it, from issue through transfer to surrender or back to paper. For a road or air leg in the EU, a preparation file laid out like the eFTI common data set. Audit → Bills at arrival lists containers whose bill is not surrendered. Not a legal title transfer, and not a certified eFTI platform (#1035) |
| Customs papers before arrival | Audit → Customs papers lists every import due within 21 days with the papers it lacks and the values that differ between its bill, invoice, packing list and booking, with the time left to file, who holds each paper and what being late could cost as a range. Each requirement shows its official page and the date it was read, or says it is a practice rule. It writes the message asking for them; a person sends it. Nothing is filed and no customs code is chosen. In the sandbox, simulated imports carry made-up papers: most complete, some with one missing or a value that differs. Whoever is asked there answers through Intake, simulated; a corrected paper takes the old one's place, which stays on record, and a request nobody answers comes back as a reminder (#1186, #1228, #1238) |
| Documents made from a shipment | A lorry receipt, delivery challan, shipping instructions and packing list printed on A4 from what the OS holds, with your company details; fields it does not hold are left blank and listed |
| Arrivals river | The Tower opens on it: open shipments flowing to their due dates over the next two weeks, a stream for each mode, late and at-risk ones dropping out, a late one running on to its expected arrival with its range. Choose days by dragging or by keyboard and the list of deliveries due follows |
| Daily briefing | On the Tower: what changed since you last read it, what waits on your decision today and what the OS did on its own, for operations, account managers or admins, each figure opening its screen; worded by rules or by Claude, never with a figure that is not in the list |
| Control room | The control tower full screen for a team's wall display, opened from the Tower or the search box: the globe with every shipment, the counts that matter, radar warnings, decisions waiting and a ticker of open exceptions, worst first, refreshing as events arrive. A flat map with coastlines where 3D does not start; Esc returns to the app |
| Processes in motion and the executive pulse | “See it flow” opens a process card into a live flow: each dot an item the hub counts, piled where it waits, overdue items red and those waiting on a decision amber, each stage a click away, with the same facts as a table (WebGPU, WebGL or 2D; still with reduced motion). The Executive home opens with a pulse: each headline measure beside the period before, with its likely range where one can be stated, an arrow only for a change that is more than chance, and a radial view of process health |
| Ask the OS | Questions in plain words answered from the log, with the shipments behind each answer |
| Ask for a screen | In Ask the OS: a question such as "why is Kestrel unhappy?" becomes a page with the headline, figures with their ranges, the shipments and buttons to the screens where you decide; keep it and find it again from the command bar with current data. Claude chooses the parts and never sees or writes a figure; with no AI, rules do. Open recovery requests, recorded tender refusals and shipment changes since yesterday can be shown from the log |
| Search by meaning | From the command bar: shipments, exceptions and past cases found by what a search means, not only its words. A small sentence model (all-MiniLM-L6-v2) runs on the page from the app's own folder, loaded only when asked for; keyword search is used until then, or if it cannot load |
| Team workload | For team leads: open work, pace and people needed by shift and person, with a suggested rebalance a lead assigns |
| Saved views, playbooks, personal boards | The filters, steps and charts a person keeps for themselves |
| Item custody | Shipment → Documents → Item custody. Choose a line for its recorded handovers, sensor readings, gaps and estimated whole-shipment emissions per leg. Save a client JSON or print to PDF. Admins can check the client copy against an internal audit bundle. |
| Battery passport preparation file | In the sandbox, for a practice battery item: Shipment → Documents → Battery passport. Who held it and when, gaps in the custody chain, transport conditions, estimated emissions per leg with their range, and the 71 data points of the EU battery passport that the manufacturer or others must supply, listed as missing and never filled in. Exports as JSON or PDF, with a QR code of our own reference. A preparation file, not a registered passport |
| Tamper-evident log | Every event is chained and sealed, so a changed or missing event shows; an admin can export the whole log for an auditor to verify on their own |
| Receipts for agents' work | A Receipt button on anything an agent proposed or did: everyday work, each move in an ops room plan, and each Carrier desk booking (Orders → Carrier desk). It shows what it knew then, the rule and limits in force, what the Checker and the twin said, who decided and how it turned out. Save it as a file, or as a client's copy with costs, limits, names and other clients left out, and anyone can check it with one small script and no access to the app. It proves the receipt was not altered, not that the facts were true or the decision good. For a booking or a move it also shows every limit, the ceiling for 24 hours included, what the step came to against each, and whether the limits or a person let it through |

### Predicting and responding

| Area | What it does |
|---|---|
| Disruption radar | Finds port congestion, customs outages, rolled sailings and slipping carriers from network signals; incident briefs use a labelled rule draft when AI is unavailable |
| Weather warned ahead | Weather warnings (heavy rain, flood, cyclone, fog, heat) typed in or imported from a sheet, matched to the lanes and the shipments due through them days ahead, shown on the radar apart from measured delay, opening with an operator summary by level, timing, lanes touched and shipments due, and run in the twin's stress test with the delay assumption stated; no weather feed is connected yet |
| Learned disruption delays | Weather, strike and congestion delays learned from the team's own completed legs, by kind, lane or place and month, shown beside the assumed delay with their range and case counts; nothing changes until an admin adopts a learned figure, and with too little history the assumption stays and the screen says so |
| Digital twin | Learns delay behaviour from the log and runs Monte Carlo futures for what-if scenarios, a stress test and changes to the network; a scenario room turns a disruption described in your own words into settings you check, then shows the impact with ranges and the recovery moves the ops room would make, and keeps saved runs to compare; one shipment's futures drawn as a 3D fan (WebGPU where the browser has it, WebGL or a flat chart otherwise) with a lever slider that reruns them in the background |
| Network design | Searches the layout of ports, airports and DCs, and the route each flow takes, for the lowest yearly cost within service and carbon limits, and sets the best few beside today's: cost (internal), on time and CO2e, with the assumptions |
| Agents' everyday work | Ops room → Everyday work: every agent's jobs, what waits for a person, how its choices turned out with ranges, and a stop button for one or all. Each job starts in shadow mode with limits at zero; only an admin changes that, and code checks every write (`docs/AGENTS.md`) |
| The most agents could do alone | Ops room → Everyday work: the most all agents together could spend in any 24 hours with nobody approving it, worked out from the limits in force, with the actions that reach it, the ops room's limit for the day included, which counts every plan. An admin sets one limit there that all agents share, on top of each one's own; until then nothing that spends goes ahead alone, and in the live workspace it cannot be set yet. Each limit's editor says what a change does to it before it is saved, and a few questions about the rules get a yes with an example or a no with the reason. It proves the settings and the gate's rules, not that a decision is wise. Over nine simulated years of agents spending alone no 24 hours passed it, and every receipt passed the separate checker; two people's pages writing in the same instant are not covered by that (`docs/AGENTS.md`) |
| Checker | A second agent reads every other agent's proposal again from the record before anything is done, and sends one with a fault (wrong shipment, stale fact, money that does not add up, a contract term, capacity already used, a client told) to a person with the reason. It can only add a reason to wait. Ops room → Everyday work shows what it found and, in the sandbox, tests it on planted faults: it catches 96% of the simulated faults its rules have learned, and 10% (7% to 12%) of kinds they were not written for |
| Practice year | Sandbox only, simulated: Ops room → Practice year runs one made-up company for 30 or 90 days four ways (agents inside limits, agents that only propose, rules with a person, nobody) against carriers, clients and brokers who are late, wrong or dishonest. It says first where the agents broke a rule or did worse, gives every figure with its range, never calls a total better or worse, and opens any run day by day with what the agent knew and what was really going on. It runs in background workers and nothing is written to the team's record |
| Teach an agent a routine | Ops room → Teach a routine: describe how you handle a kind of exception, point at past cases, build it by hand, or take up a routine offered from a pattern in your own handling (a suggestion only; nothing runs until you teach, test and switch it on). It becomes steps from a fixed list of checks and actions, is replayed on past cases beside what people did (with how few cases that rests on), and starts in shadow mode as work for an existing desk. It cannot send a message, contact a client, spend money or hold code |
| Tower lead on exceptions | The ops room's Tower lead looks at every open exception. It clears a false alarm only when a recorded fact (a dock gate time, the broker's clearance) contradicts it, drafts a chase to the carrier when a status is stale, points to a time already waiting in Intake, links smaller ones to an incident, asks for a step the carrier skipped or an e-way bill that is running out, and hands the rest to a person with a brief, first in the queue. One shipment is one brief, and late deliveries that lost time at the same step with the same carrier are read together, each still listed. It starts in shadow mode, sends nothing, spends nothing and works with no AI |
| Ops room | Five AI agents build a costed recovery plan within capacity limits; decision intelligence compares checking a prerequisite with committing now, accounting for inaccurate or missing replies and showing where the decision changes. A person approves the plan. Approvals share one budget across batches, and each incident is reviewed afterwards. A kind of move can earn the right to be ordered alone, but only below a limit an admin sets, which starts at zero; the header shows it on every screen while it is on, and each move ordered alone is listed |
| What worked last time | Past incidents like this one, and how the moves made then turned out |
| Learning from experienced colleagues | My work → Playbook drafts: how each kind of exception, invoice dispute and claim was handled, by whom, how long it took and whether it stayed resolved, read from the log; experienced colleagues set against everyone else with ranges; the steps their good cases share drafted as a playbook that an admin edits, credits by name or anonymously and publishes beside the built-in steps. Nothing is published by itself. Each person sees what was learned from their work and can opt out. In the sandbox the cases are simulated practice history |
| How you decide | My work → How you decide: the choices a person makes nearly every time on recovery moves, carrier charges, carriers' spot prices and agents' proposals, read from their own decisions in the log, with the count, its range, the cases and how it turned out. A pattern moves that choice up or down the list and says why, except paying more than agreed, which is only said with its cost. Proposals usually refused go last, counted and with one press to undo, and an urgent one keeps its place; it never decides, and the person can switch it off. One that turned out worse is not offered first. A lead sees only team patterns with at least five people behind them |
| Promise dates | A delivery date with the chance of meeting it |
| Cost of lateness | What a day late costs on each shipment, from penalty clauses and stock-outs, with its sources |

### Planning and buying

| Area | What it does |
|---|---|
| Connect your data | The first tab of Intake: drop an untidy spreadsheet of shipments, orders or rates; the OS matches the columns, asks what the file does not say (dates, units, currency, places), shows every row, and puts shipments on the map. Lists the connections to make and what each feed switches on; those that need a key wait for the server. In the sandbox, selected systems can show their simulated reader samples and refusals without connecting; if a sample cannot load or stalls, the page explains how to retry (#1354, #2259, #2262) |
| Client setup | Intake → Client setup: drop the pile of files a new client sent (agreement, rate sheets, shipment and order sheets, site list, mails). The OS says what each file is and joins them into one setup: client, sites, carriers, lanes, rates, service levels, deadlines, handling and billing terms, each value with the file and the words it came from. Two files that disagree stand side by side for a person to pick, what it saw and could not place is listed for a person to say what it is, what no file says is listed by what it blocks, and the questions for the client are drafted for a person to send. The client's last 90 days run through the setup before it is approved: what would have been late, what freight would have cost, which invoices would have been questioned. Its first ten orders run through in practice too, from order to invoice: each is billed, or says what stops it and which line of which file that comes from, and the questions an order waits on come first. One approval, by section. Works by rules; Claude reads the letters only when asked, and its values wait for a check. A second reading step, where Claude answers the questions the rules leave open and rules check every answer, is built and switched off until it has been tested. Practice files only, sandbox only (#1384, #1463, #1476, #1525) |
| Intake | Orders and documents from pasted text, files and photos (and Gmail, in the artifact) into a queue, read by Claude or by rules. Intake → Emails → Chase carriers drafts carrier chases for a person to approve (clients are never contacted from there), opening with an operator summary of chases waiting and the oldest wait, approved but not sent, sent and dismissed |
| Feed health | Intake → Feed health: every source of data with its last arrival, what is usual for it from its own history, and records taken and refused. It says when a feed goes quiet, fails, refuses more than usual or changes its format, suggests the new column match for a person to confirm, and marks the screens resting on it. EDI, carrier tracking, sensors and mail do not log each arrival yet, so they read "not known". It opens with an operator summary of feeds arriving as usual, to check by problem, set aside and not known |
| E-way bill renewals | On a road leg inside India, and on its e-way bill exception: record the bill's new number and validity, and where you saw it. The exception clears, and comes back if the renewed bill runs out too. Intake reads a validity from a transporter's message or a document by rules, and a person confirms it onto the shipment; "please extend it" is never taken for a new validity |
| Intake desk | Intake → Inbox: a member of the ops room team checks each waiting message or document against the record and says what can be posted, what needs a person (with the words it was read from) and what is missing, with a question drafted. Starts in shadow mode; a client is only ever a draft for a person; orders written inside a message are ignored (#1184) |
| WhatsApp intake practice | Sandbox only, simulated: invented WhatsApp Business text-envelope examples read through the intake seam, rules first with an optional AI suggestion and a rule fallback. Every candidate stays unchecked in the ordinary intake inbox for a person to review, duplicate messages, status receipts and unsupported images/audio are not turned into events, and a delivery message is not recorded as proof of delivery. It does not connect to WhatsApp, receive a webhook, use a provider key or contact a client; provider selection and live webhook work are still to come (#22) |
| Spreadsheets in and out | Client orders, rate cards and carrier scorecards from Excel or CSV: the OS suggests column mappings, asks about ambiguous dates and places, and lists problems by row before anything is written. A carrier's own scorecard figures sit beside the OS's computed score, never mixed into it. Orders, rate cards, carrier scores and a client's shipments export as Excel workbooks that keep numbers as numbers and say whether the data is simulated; a client's workbook never carries margin, revenue or cost. Header names people actually use ("Transit Hrs", "SWS Y/N", "OT%", "Reverse Charge (Y/N)") are recognised from the weekly format-mining run (#649) |
| Reference data from a spreadsheet | Clients, carriers and warehouses, sites (suppliers among them, as the places orders ship from) and lanes (one row per leg) from Excel or CSV, one sheet at a time or a whole workbook, opened from Master data → Import from Excel. A workbook can bring new sites and the lanes between them in one run. The OS guesses the columns, you check them, and every problem is listed by row first. A second import updates what changed and says how many records were added, changed and left alone. A blank template per kind, and an export of what is there. Admins only. |
| Reading documents in the browser | Bills of lading, carrier invoices, customs entries and delivery photos read on the page (PDF text, or OCR for scans and photos in browsers with WebAssembly SIMD; otherwise the details are typed in), with how sure each field is; Claude can check them, and a person confirms before milestones or invoices are kept. An admin chooses the team’s reader in Sim & data → Security and privacy: Private (rules and OCR in the browser, the default and fallback) or With Claude (Private first, then Claude Haiku corrections after the page asks before a file first leaves the browser; each row says its reader, and an amount not on the page is refused) |
| Place finder | Network → Master data → Places: type a place's name and pick from about 58,000 towns, airports and seaports kept in the app; its position, country, code and time zone fill in, and a small map shows the pin, with the main roads around it and the road leg to the nearest site, to confirm it or click to correct it. Nothing is looked up online |
| Lanes | Network → Master data → Lanes: the routes the team runs, leg by leg with planned transit hours, checked before they are saved (known places, legs that join up, hours above zero). Orders, quotes and clients' quote requests use them. The sandbox keeps the sample lanes; the live workspace starts with none |
| Orders, loads and tendering | Orders grouped into loads, tendered to carriers ranked on cost, on-time record, acceptance and carbon. Return-load suggestions pair a truck arriving at a place with a waiting order leaving it, so it need not return empty; a match is a suggestion for a person, never a booking or a tender, and the carrier has to confirm the truck is free and fits (simulated in the sandbox) (#2306). A when-to-leave panel estimates, for waiting orders moved by road, the latest departure that still arrives by the required date and where leaving later arrives at the same time because the truck would only wait at a city edge; advice only, nothing is planned or dispatched, and the carrier has to confirm a truck (simulated in the sandbox) (#2310). Street-turn suggestions pair an arriving import container with a waiting export order where the import is unloaded, so the empty need not return to a depot; a real street turn happens where the import is unloaded and the shipping line must approve reusing its container, and a match is a suggestion for a person, never a booking (simulated in the sandbox) (#2314). An oversize-readiness panel flags a waiting order whose planned mode is road and whose largest known package will not fit the standard truck (a piece may turn on the floor first), before it is tendered as an ordinary load; a guessed package size is listed as not checked and never guessed into a flag, piece weight is checked only where a gross weight is on file, and a flag grants no permit and approves no route — the carrier and the authorities have to confirm vehicle, route, permits and escort (simulated in the sandbox) (#2321). On booked simulated road loads, explicit practice vehicle and driver records show document validity against planned delivery; warnings do not block dispatch (#1353). In the sandbox a load goes to the carriers with an agreed rate, at that rate; where nobody has one, it asks instead of filling in a price |
| Order to invoice | Sandbox: each order shows its projected path through booking, delivery, proof, pricing, invoice approval and receipt. Billing lists shipments without proof separately and includes them only when a person chooses; client invoice lines carry known order references (#1467) |
| Carriers and trucks at a glance | Carriers' offers on one chart, in Analytics → Tenders and on each leg in Orders → Loads: price, on-time record with its range, transit and estimated emissions, with a line on each measure to drag, which rules carriers out of view and changes no ranking, share or award. In Orders → Trips, every planned truck on one clock: driving, rests, stops, waits and the hours the city ahead is closed to it, opening each trip on its map |
| Practice delivery day | Sandbox only: Orders → Trips adds a made-up day of orders for practice stores, planned as trips with several stops, one waiting for made-up no-entry hours. The sample supplier map (Network → Supplier risk) comes with simulated stock, so the risk cascade shows which sites run out |
| Parcel carriers | Orders → Parcels: courier services from a rate sheet an admin publishes (zones by pincode, weight slabs, volumetric divisor, fuel and COD charges, promised days); an order or a small shipment priced across every service on chargeable weight, with promised days and each service's on-time record and its range; a person chooses and says why. 4 × 6 inch labels with a QR code and a field for the carrier's tracking number, entered by a person, never made up; a daily manifest per carrier. Parcel invoices checked against the sheet, with wrong zones, heavier billed weights and prices above the slab listed as recovery findings. Booking in carriers' own systems is not built yet |
| Consolidation finder | Orders that could travel together, and what that saves |
| Shared loads across clients | Orders → Shared loads: part-loads of different clients on the same route and week offered as one load, on a lane that serves them all, with each client's share (by weight, volume or pallet space, an admin's choice), its saving and CO2e, and each order's wait. Goods that cannot travel together (temperature, dangerous goods, a handling instruction) are refused with the reason, a client can opt out in its contract, and a person approves the pool. In the sandbox the approved load is offered to carriers on the usual ranking; once every leg is agreed a person books it, each client gets its own shipment on the same booking, and each is invoiced its exact share of the one carrier bill. A client is shown only its own share and saving, never the other client |
| Container and truck loading | A packing plan per load: fill by volume, weight and floor, axle loads and balance |
| 3D loading with handling rules | Mixed cartons and pallets packed in three dimensions, keeping this side up, fragile on top, no stacking and stacking limits by weight, with the last stop's goods loaded first; compared with the column plan, shown as a view you can turn and step through, with a loading sheet to print and simulated pallet models. Inspect the weight and balance left on board after each delivery |
| Load securing | For each container or truck in a packing plan: the forces the goods put on their securing by the CTU Code's accelerations for road and sea, what friction and the walls hold, and the gaps, dunnage bags, battens, straps and lashing points needed, each with the rule behind it; a checklist the loader ticks |
| Product master | Each item's real package (size, gross weight, units per package, stacking, this side up, fragile), typed in or imported from Excel with every row checked; where an item has no size, a guess by its type of goods that an admin sets, and every load plan lists the items packed on a guess |
| Container choice | For sea orders: what 20 ft, 40 ft, high cube and LCL cost from the contract rates, the space left over, the cheapest that fits, and a button that sets a load's container before it is tendered |
| Lane tenders | Draft lanes from 12 full months of completed legs, edit volumes and units, enter handling and service requirements, and see contracts ending in 90 days; a request for quotes per lane, bids compared on cost, service and emissions, comparisons with active contracts in the same mode and unit, verified highlights, counter-offer drafts within admin limits and an award a person approves, with a summary of open tenders, lanes with no bid yet, tenders due soon still uncovered, and finished tenders’ awarded share, median carriers bidding and median days to award |
| Spot loads | Analytics → Tenders → Spot loads: one uncovered load leg offered to a pool of carriers at once with a closing time and optional ceiling, bids recorded from carrier replies, or in the sandbox submitted by the carrier itself through a practice link showing only its own invitation — lane, dates and closing time, never the ceiling, other bids, revenue or margin — with late or blocked-carrier bids refused with a reason (practice bids and links are marked simulated; a real carrier route or sign-in is #12) and ranked on cost, on-time record and estimated emissions, blocked carriers kept out, counter-offer drafts within admin limits, and an award within the admin's limit (which starts at zero) or by an admin, covering the leg through the usual tender, with a summary of open offers, offers closing soon with no bid, and finished offers’ awarded share, median bids and median hours to award. In the sandbox, internal 4PL operators can see the range of current simulated sample bids; this is not a live market rate |
| Agents' plans tried in the twin first | Before an agent proposes something that changes a move, a booking or a plan, the ops room's Twin analyst runs it in the network twin beside doing nothing, in a background worker, and the result goes on the proposal with its range. If it is not better across the whole range, the proposal says so and the agent may not do it alone. A plan the twin cannot try, such as posting a document, says that instead of giving a number. Carrier desk bookings use it today; other agents attach theirs with one function (`docs/AGENTS.md`) |
| Carrier desk bookings | Orders → Carrier desk (sandbox only, simulated): for each planned load with no carrier, the ops room's Carrier desk proposes who to book from a shortlist, with the contract rate or spot bid, record, space held and predicted arrival. A person approves, unless an admin has set limits (for one booking and for 24 hours, both zero at the start) below which it books alone, and its record has earned it; the autopilot is held to the same; the kernel checks each booking again before it is written. Every booking made alone is listed with the limit at the time and how it turned out |
| Carrier desk counter-offers | Orders → Carrier desk → Counter-offers (sandbox only, simulated carriers, no message leaves the app): the same desk asks a carrier for a better price on its bid, on a spot offer or in a lane tender. The target comes from contract, past or market rates with its range; an admin sets the floor, the ceiling and the number of counter-offers, all zero at the start. The carrier is told it talks to an automated assistant and never sees the ceiling. A price outside the range, or a reply it cannot read, goes to a person. A better price becomes the bid, and an admin still awards it |
| Quotes and pipeline | A client's request priced from contract costs and a target margin, through to won or lost |
| Self-service quotes | A client asks for a price in the portal (or the team records a request from an email or call); a person prices and approves it, the client sees the price only and accepts, and the order is created |
| Forecast and space | Volume per lane week by week with its range, space held with carriers and minimum commitments |
| Stock at risk | Order lines that will arrive after the site needs them. A recall trace for one SKU and recorded lot lists where that lot went — waiting, in transit and delivered — with same-SKU lines whose lot was not recorded listed as cannot rule out, never inferred, with an internal-only export; read-only advice, nothing is held, recalled or contacted (simulated in the sandbox) (#2339) |
| Shipper teams | A team can be a 4PL or a shipper that buys its own freight. A shipper team does not see client billing, margin and revenue, cost to serve, quotes, shared loads, value delivered or client updates, and its clients read as business units. The sandbox can practise as either; as a shipper it simulates a practice company with three plants and its own carriers, makes sample orders for those plants and hides the 4PL sample records until you switch back, and the Academy has a track on it |
| Plans and sign-up | Standalone: a shipper signs up with an emailed link and gets a new workspace of its own on the Free plan (tracking for 25 shipments a month, one invoice audit import, market rates, marketplace requests). Starter (150 a month, 3 people) and Growth (1,000 a month, 10 people) are invoiced by hand; a limit reached is refused with a plain message. Sim & data → Plan shows the plan and what is used; practice has no limits |
| Stock by site | Simulate an inbound delay to trace purchase orders, stockouts and possible transfer sources. What is held at each site, days of cover with its range, what is on its way and when, transfers and replenishments suggested for a person to approve, weighed by what each costs against what running short would cost, and site capacity. Returnable packaging — pallets, crates and totes a person records as sent out and returned in the collapsed panel below the stock list — is balanced by holder and kind, oldest outstanding first, with returns beyond what went out counted apart, a holder with no movement recorded not checked rather than zero held, and never inferred from pieces counted; nothing is charged or contacted from there |
| Stock and transport cost | For each lane and mode: contract cost, door-to-door transit and its spread, the safety stock that spread needs for a chosen service level and the stock in transit, the cost of holding both, and the total a year, with the value of a unit and the holding rate entered per client or item as assumptions |
| Dock appointments | A slot on a dock for each delivery, moved when the arrival time moves, with waiting and detention measured at the gate. Explore simulated dock and yard layouts in 3D |
| Carriers and suppliers | Insurance, licences and certificates with expiry; a carrier with a lapsed document cannot be booked until an admin lifts the block; onboarding checklists and supplier performance |
| Supplier risk | Each client's suppliers behind its tier 1 sites, entered by hand or pasted from a sheet, with the items that depend on each; a strike, fire, closure, flood or sanctions recorded at a supplier or a region lists the order lines and shipments at risk with days of cover from stock and raises an exception; items that depend on one supplier or one country. Loops in the map are refused. Inbound purchase orders imported from a sheet, line by line, with each supplier updating its own lines through a link with no account; late lines also show under stock at risk |
| Risk & resilience | A risk register across suppliers, lanes, carriers, sites and IT (likelihood, impact, owner, mitigation, review date, overdue and uncovered risks flagged), continuity playbooks per scenario with trigger and steps, and time-to-recover against time-to-survive stress tests per node — lose a port for two weeks and see which nodes run out before they recover, with their linked playbooks. Cover is counted stock where held, a stated assumption otherwise; the same loss can be run through the twin’s simulated futures beside the cover estimate, labelled simulated, with the median recovery time, its range and the share of futures that run out; a risk cascade shows one loss spreading to the nodes and clients that share its shipments, day by day on a scrubber, in 3D or flat; a supplier from the supplier map can be the node lost, with the order lines, sites and client behind it and survival from recorded stock cover only |
| Client handling instructions | Written once per client, site, lane or item and shown at the step they apply to; a person ticks each one, and missed instructions are counted |
| Returns | Reverse flows with their own steps and SLAs, from request and authorisation to inspection and disposal; cost kept internal and the client's return charge billed once |
| Brand returns | Returns for e-commerce brands, routed by the brand's own rules to a warehouse, repair or liquidation; carrier pickup booked by a person, check-in with photo references and a grade, and the refund or replacement message to the brand's own system held in an outbox (not sent); a lost or damaged return opens as a carrier claim; an operator summary at the top counts waiting, booked, checked-in (grade A share, median days) and lost or damaged returns |
| Warehouse twin | A day at a site simulated minute by minute from receiving to loading: which step runs out first and when, with ranges, and what another shift, more people, fast movers near the dock or a peak day would change; and the site as an automated goods-to-person layout, drawn live in 3D with seeded hours: lines per hour, how busy each machine is, where the flow is held up and what is left waiting, each with its range, beside the staffed site (simulated, by openflow3d); robot messages (VDA 5050) recorded from a real fleet, or a made-up sample, replayed on the floor in the 3D view, in the sandbox only, with per-robot displacement-rate quartiles, exclusions and recorded order ID summaries to inform a later calibration |
| Warehouse pace from scans | A site records a scan for each unit done at a warehouse step; the measured pace for each step (the median time between one person's consecutive scans, with its range and case count) sits beside the typical pace, and the warehouse twin uses it only once an admin adopts it. With too few scans the pace in use stays |
| Slotting | Where each item should sit in a site's racks, from how often it is picked and what it is ordered with, with the walking saved; a person approves the re-slot |
| Labour plan | People needed per shift and step for the next two weeks from forecast volume, with its range, against the people planned, and the cost of closing a gap |
| Yard twin | A peak day of trucks at a site's gate, yard and doors, simulated: the queue at the gate, waiting per truck, detention and door use with ranges, and what another door, longer receiving hours, a different slot length or tighter arrival windows would change, and how close it came on recent recorded days |

### Money

| Area | What it does |
|---|---|
| Freight audit | Carrier invoices matched to contract rates and to what happened; disputes with their evidence. A rate card can carry a fuel clause on the weekly diesel price (typed in or imported from a sheet) and a catalogue of extras (detention from dock gate times, loading, unloading, extra stops, toll); a charge outside them is flagged with what the card allows, and a client contract can pass approved charges through to the client invoice. A dispute comes as a pack: for each flagged line the contract passage the contract reader tied to the charge, the rate card version, the gate or milestone times that decide it and the driver's proof of delivery, with what the OS does not hold listed as missing; the letter quotes each passage exactly (Claude may reword it, the rule-based letter needs no AI), prints to PDF or downloads as files to send yourself, and is recorded on the dispute. The sandbox comes with made-up rate cards and diesel prices to practise on |
| Welcome | An empty sandbox opens on four things to do, each one press from the thing itself on made-up data: a finished invoice check, a late shipment with its likely arrivals, agents planning round a practice customs outage, and the whole app. Also in the command bar, by plain words |
| Free invoice audit for a prospect | Freight audit → Check your invoices: a prospect's carrier invoices (PDF, Excel or CSV), rate cards and an optional shipment export from Excel or CSV (messy column names, carrier names spelt two ways, dates and rupees as people write them) run through the freight audit's own match, in the page only: nothing is saved to the workspace or sent anywhere, and closing the page clears it after a warning. The recovery report lists what can be recovered on the contract (base freight over the card, surcharges over it, charges it does not allow, duplicates, GST errors, invoice arithmetic, demurrage beyond the port dates when there is an export) with each line's evidence, what could not be checked and why, possible duplicates to ask about (never added in) and the assumptions; it prints as a PDF or downloads as Excel. PDF invoices, scans included, are read by rules in the page into rows shown beside the words they came from; a person corrects and confirms them before the audit uses any, and a file that cannot be read says why. The sandbox has a sample prospect with planted problems, and sample PDFs |
| Public invoice check | Standalone, at `/check`, with no sign-in: anyone checks carrier invoices against the rates they agreed, in their own browser, in three steps, or sees a made-up company's report in one press. The files are not sent or stored. Without written rates it still finds bills sent twice, sums that do not add up and tax that does not fit, and says that no price was compared. |
| Public delivery check | Standalone, at `/late`, with no sign-in: anyone chooses a list with a row for each shipment and sees which arrived after the promised day, by carrier and route, or opens a report on made-up shipments in one press. The file is read in the browser and is not sent or stored. |
| A company's own past | Freight audit → Check your invoices: “Late deliveries” takes a list with a row for each shipment and says which arrived after the promised day, by carrier and route, and for any past day how many were overdue. “Late warnings on their past” replays a tracking history day by day and opens with what the app missed. The files stay in the browser. |
| Rate agreements from PDFs | Freight audit → Check your invoices, under Rate cards and contracts: a prospect's rate sheets and agreements as PDFs, read by rules in the page into the same rows its Excel sheet would give: tables (merged cells, one column per container or truck, places across the top) and sentences (surcharges, free time, dates). Each row stands beside its words; a person corrects and confirms. The currency, unit, dates and the meaning of an unlisted charge are asked for when the document does not say, and a clause that names a charge without becoming a row needs an answer. Scanned tables are read only in part. The sandbox has sample agreements |
| Recoveries and gainshare | Freight audit → Recoveries: every amount asked back from a carrier (an overcharged, duplicate or unsupported invoice line, a loss or damage claim, a service-failure credit, a demurrage dispute, or anything else by hand) is a case taken through raised, acknowledged, agreed and realised (credit note, deduction from a payment run, or refund, with its reference), or rejected or written off. Only money that came back counts. Open cases by carrier and age, the chases due with a draft for a person to send, gainshare terms per client set by an admin (share, per type, cap, minimum, period, prevention hidden, reported or charged), the monthly statement with each recovery's evidence and the client's copy (recoveries and fee only), the share invoice drafted into client billing with GST, and the value view (recovered against freight spend with its range, cases realised, asked against realised, time to realise; prevention kept apart). A Findings list from rule-based detectors (service failure credits against a carrier's guarantee, demurrage while a container was not released, billed weight above ours, volume tiers not applied, fuel and exchange rates above the contract index, overpayments from payment runs, carrier invoices missing from an imported GST supplier statement as a matching report, and a monthly post-payment audit of invoices paid in full) shows each with its evidence and a button to open a case for a person to raise. The sandbox has practice recoveries across every type and practice findings |
| Before paying | Freight audit → Before paying: every carrier invoice from the moment it arrives, in one of three places: it agrees with the contract, it is in doubt with the reason and the amount, or it cannot be checked with what is missing. It shows the money held back and what is past due. A person approves, or the Finance desk inside its limit. A practice day brings simulated invoices, in the sandbox only |
| Finance desk | Freight audit → Finance desk: the ops room's Finance desk at everyday work on carrier invoices. It proposes to approve an invoice whose every line matches, to dispute a line above the contract with the contract's own words, or to ask the carrier about a line it cannot prove; it reads a carrier's reply by rules and proposes the next step, and follows each dispute until the credit note is matched. It starts in shadow, comparing its answers with yours. A person decides each step; alone it can only approve a fully matched invoice, inside a limit an admin sets and once its record has earned it. A late invoice for a shipment already in the archive is checked against its record there. An admin sets how close a line must be to the contract to match. Nothing is sent to a carrier from the OS. Sandbox replies are simulated |
| EU carbon surcharges | Freight audit → EU carbon: the EU ETS and FuelEU Maritime lines on ocean invoices checked against the contract, then against an estimated range worked out from the leg's emissions, dated EU rules with their sources, and allowance prices an admin enters. Above the contract is a recovery finding, only above the estimate is a question to the carrier, and a line on a leg outside the EU is flagged. Billed and estimated totals are kept apart |
| Where the money goes | Freight audit → Invoices → Where the money goes: billed freight as a flow, from why an amount was questioned to where it stands (open, in dispute, credited, cut, approved as billed); choose a band for its invoices. An invoice with differences shows its steps from contract price to billed price. Recoveries → Where it went does the same for money asked back. Internal |
| Should-cost per lane | What a truck trip ought to cost from fuel (the same diesel price as the fuel clauses, or a place's own), tolls entered per lane and truck, the driver's days, maintenance and tyres, the empty return and the transporter's margin; every input is a default an admin can change, shown beside road rate cards and tender bids as an estimate with the gap and its main driver, internal only |
| Contract reader | A carrier contract read into rate cards, each term tied to its passage, approved by a person |
| Demurrage and detention | Free time by carrier, port, direction and equipment. Review contract terms or enter them on the rate card. Clocks, forecasts and invoice checks use the same daily bands and calendar |
| Client billing | Client rates per lane, delivered-not-billed queue, invoices and credit notes a person approves, and each client's credit exposure against a limit a person set (never guessed; no limit on record is listed not checked); margin and exposure stay internal |
| GST on invoices | GSTIN checks, CGST and SGST or IGST by place of supply, SAC codes, reverse charge on road freight, credit notes that follow their invoice, input tax on carrier invoices |
| GST payload practice drafts | Sandbox only, simulated: illustrative e-way bill and e-invoice JSON, and e-way extension, vehicle-update and cancel and IRN cancel drafts, drafted from simulated road shipments, approved practice invoice data and explicitly supplied party, goods and item details, with a limited set of mandatory-field, date, state and tax-total checks and incomplete or unsupported records refused. The checks do not establish schema completeness, legal compliance or provider acceptance; no provider is connected, no credentials are held and nothing is filed with the government (#490) |
| Tax beyond India | Billing entities in the EU, the UK and the US beside the Indian one: VAT at the entity's rate, reverse charge with the required wording for a business client in another country, zero rating for international transport, US freight recorded as not taxed with the reason unless an admin sets a state to tax it, and no withholding on carriers paid abroad; rates are admin-set with their source and date, and the sandbox's sample rates and practice clients are labelled as such. India's GST and TDS are unchanged |
| Accounting export | Approved invoices, credit notes, carrier invoices and payment runs as Tally Prime vouchers, a journal file for any ERP, or QuickBooks Online, Xero and SAP journal layouts you can edit (each balanced, per entity's books), and a payment run as a bank upload file in your bank's column layout; ledger names set once by an admin; nothing is sent, and every file says whether it is simulated |
| Tally XML practice | Sandbox only, simulated: a limited set of Tally ledger and voucher records read from practice XML and written back as separate simulated export envelopes, with refused records listed and malformed or oversized documents rejected. No transport, no credentials, nothing written to the log, and no claim that real Tally files will match; wider Tally variants and the other ERP connectors are still to come (#551) |
| Practice readers | Sim & data → Practice readers, sandbox only, simulated: offline readers for SAP, NetSuite, Dynamics, Zoho, project44, FourKites, Oracle OTM, SAP TM, Tive, Overhaul, ONDC quotes and status, container RFID gate sightings, rail rake movements and ULIP-style consignment status (invented practice profiles, not ULIP or FOIS specifications), each with a built-in sample; loading one shows the candidates it would make and the records it refuses, including an intentionally broken reference, with reasons. Read through `kernel/sources.ts`, nothing written to the log, no connection, key or transport (#1287, #1292) |
| Outside agents | Sim & data → Outside agents, sandbox only, simulated: a practice deal with a carrier’s agent under signed mandates (who it acts for, what it may do, lanes, amount limit, expiry; made-up Web Crypto keys, withdrawable), in fixed steps (ask, offer, counter, accept, confirm, change, cancel) with every message signed and free text shown to a person, never obeyed. Fair, slow, pushy and forged characters; each forged case refused with its reason, a repeated message does nothing, and an agreement both sides sign is written as an ordinary simulated spot bid on an open practice offer, linked to its conversation, for a person to award; a later change, cancel or withdrawn mandate shows on the bid, and a withdrawn mandate cannot be awarded. A seeded set of 240 made-up deals is scored on the screen. Mapping to DCSA, A2A, MCP and AP2 in docs/OUTSIDE_AGENTS.md (#1389, #1468) |
| Month-end forecast and accruals | What the month will close at, and freight delivered but not yet invoiced |
| Marketplace | Orders → Marketplace: a team lists the modes, regions and lanes it serves; a shipper posts a lane request, listed providers that fit quote from their own workspace, and the shipper compares quotes side by side; no provider sees another's quote. Standalone app with the team database only; practice quotes in the sandbox are simulated |
| Marketplace trust and ratings practice | Sandbox only, simulated: a simulated verification view and on-time ratings from completed practice shipments explicitly linked to valid practice awards, with counts and Wilson ranges shown; an expired sample document check hides the practice listing. The checks do not verify actual GSTINs or documents, and no live provider or cross-team data is exposed; real verification, database-enforced quote gates, claims and invoice accuracy, response times and disputes are still to come (#506) |
| Marketplace awards practice | Sandbox only, simulated: a practice request can award a current simulated quote, recording a practice referral fee and GST assumption (both starting at zero), and monthly provider statements projected from those awards can be approved by a person against a fixed list of awards. Values are labelled estimates; no funds are held or collected, no provider is contacted and there is no live marketplace award — platform operator roles, fee administration and real integrations remain open (#505) |
| Claims desk | Loss and damage claims against carriers, with Indian and international number grouping for amounts, evidence and separate notice and filing warnings sorted by the earliest outstanding deadline, including Indian road notice rules and clearly marked filing reminders; filing and notice are recorded separately, with an operator summary of open, urgent and settled claims and the median days to settlement; damage a person confirms on the driver's pickup or delivery photo opens an exception, and both photos are listed in the claim's evidence |
| Cargo insurance | Practice only: a quote per shipment from a simulated partner, priced on the lane's measured claim record, a policy kept on the shipment, and a damage or shortage claim sent to the insurer with its evidence, and an operator summary of live quotes, policies in force and claims sent. No live sale until an IRDAI-licensed partner and the owner's go-ahead |
| Marketplace walls | A company that is already a 4PL's client on the platform is never offered to other providers: matched on the server by PAN or by a protected name, without saying which provider manages it, and each block is recorded for both sides |
| Landed cost and duties | Freight, insurance, duty and tax per shipment and per unit; duty from the Indian customs tariff the team imports (Master data → Customs tariff), looked up at eight digits with the level used and the tariff's date shown, and exemption notifications applied only when the shipment claims them |
| Landed cost comparison | Before an order: two to five ways of buying one item (supplier, origin, incoterm, lane) costed to your site: price, freight from contract rates, market rates, should-cost or a quote you enter, insurance and duty at stated rates, transit with its spread and the stock it ties up, with the cheapest landed option marked and every estimate labelled (Orders → Compare landed cost) |
| Cost to serve | What each client, lane, mode, carrier and order profile really earns: measured revenue, freight and contribution, a whale curve of which clients carry the profit, and time-driven activity-based costing (handling, storage, picking, exceptions, claims, admin time) estimated apart from the measured figures, from admin-set times and rates with sources; minimum-order, delivery-frequency and service-level what-ifs, and the price rise that reaches a target margin. Internal only |
| One plan | Sandbox only, simulated: Orders → One plan chooses loads, routes, carriers and dates for every open order together with a solver, beside the plan made step by step, with the cost, late orders and CO2e of each and how far it can be from the best possible; lateness is weighed over 60 simulated futures; a person approves each load, and then its carriers are asked. The first better plan shows within seconds and can be taken at any moment, and when orders arrive or change only the loads they touch are planned again (#1475). Clients the team adds are planned at the rates agreed with carriers, and an order nobody has a rate for is named, not priced (#1514). On made-up books planned once it was 4% to 6% cheaper in the simulator (#1386); over a practice year, with orders arriving day by day, about 1% (#1453) |
| Why not? | Sandbox only, simulated: in the one plan, ask why an order is planned as it is or for something else (another carrier, day, load or port), by picking or in words; the solver plans again and says what the change costs and who arrives later. An impossible change names the few rules that clash and what would lift them. A change kept stays with who asked and why, and one that keeps coming back can be made a client’s standing rule by an admin (#1387) |
| Trip planning | Orders → Trips: a client's road orders from one site on a day put on as few trucks as make sense, in stop order and on the right truck type, against one truck per order; a person approves each trip as a load, its 3D plan loads the last stop first, and the trip sheet prints; arrival times are estimates from the km on each class of road at admin-set truck speeds, rest stops, an optional night rest and city no-entry hours for the truck's size, each stop showing driving, stops and the wait apart |
| Re-planning | Orders → Re-planning: when the facts behind an approved trip change (a pickup moves, an order is cancelled or added, road speeds or no-entry hours change, a weather warning covers one of its places), the trip planner runs again in the background and proposes a better plan beside the approved one with the differences in late stops, trucks, km and cost; only gains above admin-set thresholds are proposed, a person approves or turns each down, and one turned down does not come back until the facts change |
| Road network | Road km for trip planning, emissions, costs and the simulator from main roads (OpenStreetMap, shipped with the app and working offline): India, the Gulf states, the US, Europe, China, Japan, Southeast Asia, Brazil, Canada, Mexico and Australia, choosing the route a driver would take; places off the network fall back to the straight line × 1.3, and the plan says which. A planned trip can be shown on a map, drawn along the roads with its km by class of road |
| Warehouse for customers | A 3PL warehouse storing for your own clients in the live workspace, or for two practice customers in the sandbox. Each client whose goods are stored sees its own stock, notices and bills in the client portal, sends notices and asks for goods to be sent out. A handheld scanner page for phones and hand scanners counts receipts in, puts pallets away against printed location labels and confirms each pick. It covers receiving against advance notices with shortages shown, putaway to empty locations, stock per customer per location, pick lists from order lines picked oldest putaway first, dispatch against a shipment with storage stopping then, receiving and dispatch dock slots on the dock appointment rules (carriers book by a practice link; a real link needs a server route and database rule), a yard view of the warehouse's own trucks, and monthly bills to each customer’s cut-off day — storage per pallet-day at per-item rates, handling per pallet received and dispatched, topped up to a minimum monthly charge — which a person approves into a draft client invoice line (SAC 996729, storage and warehousing, with GST) that is never sent; cycle counts with adjustments by reason (over the threshold, a second person approves; the counter cannot approve their own), value-added tasks (kitting, labelling, repacking) billed per task at each customer’s task rates, each customer seeing only its own stock, notices, pick lists, dock slots, adjustments and bill. Design and next slices in docs/WAREHOUSE.md |
| Payables and cash | What is owed to carriers and by clients, payment runs a person approves, ageing, cash by week. TDS on carrier payments (section 194C) from each carrier's PAN and transporter declaration: runs show gross, TDS and net, and a quarterly summary per carrier exports to Excel. In the sandbox, early payment for carriers: an approved invoice offered to a simulated lender with made-up terms, accepted for the carrier, and repaid to the lender by the payment run, with an operator summary of offers waiting, accepted and settled (no money moves); beside it, duty financing for a simulated import with duty assessed, a practice offer from the simulated lender a person may request, with its illustrative amount plus fee and a summary of offers waiting, requested and refused (nothing sent, borrowed or paid) |
| Value delivered | What the 4PL saved or recovered for a client, measured and estimated kept apart |

### Clients and compliance

| Area | What it does |
|---|---|
| Client updates | The tracking view a client would see, delay notices and weekly summaries a person approves |
| Client contracts and quarterly reviews | Each client's own late allowances, exception deadlines by severity, target, penalty clause and payment terms read from its agreement; penalties and renewal reminders; a review pack with nothing internal in it |
| SLA settings and budget | Thresholds per mode, lane and client; how many late deliveries a client's target still allows this month |
| Trade compliance | Denied-party screening with a hold a person clears, duty under trade agreements, Indian road papers |
| Roles | Viewer, contributor and admin, with the actions only an admin may take |
| Data sharing | Sim & data → Data sharing: an admin switches on, one by one, sharing anonymised data for pooled rate benchmarks, marketplace matching, training models and lessons, after reading what each shares and what never leaves (names, places, contacts, documents, margins) and seeing a preview of the exact rows; every change is in the log, others read it. In the standalone app, signed in to the team database, a person sends the agreed rows from the live workspace to the pooled store, which reads consent from the team's log, deletes a use's rows when it is switched off, and shows pooled rate benchmarks only where 5 teams and 20 prices stand behind a figure; in the artifact nothing is sent. In the sandbox, simulated lane rate and reliability indices (#517) show rate, transit and on-time medians with ranges and counts only above 5 teams and 20 observations, with methodology, practice licence wording and CSV/JSON downloads; no live licensed API or key yet. The discount for sharing applies once paid plans start (free for now) |
| Security and privacy | Sim & data → Security and privacy: the pack a client's security review asks for, generated from the code (what is stored where and who can read it, sub-processors, retention, AI and data residency, draft DPDP terms for a lawyer, and the plan to SOC 2 and ISO 27001 with the control mapping), downloadable as one document. No certification is held, and the pack says so. An admin can switch AI off for one client or every client: the app then sends nothing carrying that client's data to Claude and uses the rule-based answers (the server side of this is still to come) |

### Analytics

| Area | What it does |
|---|---|
| Dashboard and metrics catalogue | On-time rate, transit, exceptions and cost, each defined once and shown with its range |
| Every shipment behind a figure | On the dashboard and in Explore: each delivered shipment as a dot, the measure by day as a calendar, and small charts by lane or carrier with their ranges. Pick a day, a lane or a stretch of dots in one and the others follow; open the shipments picked. Keyboard and tables included (#1077) |
| Explain a change, explore, process map | Where a change came from; any measure by any dimension; the paths shipments actually took |
| What explains it | Which of carrier, lane, ports, pick-up weekday, mode, order size and booking lead time explain on-time, transit or cost once the others are held fixed, each effect with its range, and a plain summary ("late more because of the port than the carrier") |
| Quality and improvement | Analytics → Quality improvement: record a non-conformance and its reference, causes, corrective and preventive actions, a PDCA project and an evidence-based effectiveness check with rates and ranges, opening with an operator summary of cases awaiting a check, overdue or soon-due actions and reviewed outcomes. Practice cases are simulated; the Academy and process map explain the workflow (#724) |
| Prediction quality | How good the arrival estimates and the twin's ranges have been; every shipment in transit gets an 80% arrival range from adaptive conformal prediction, with its record shown. A learned arrival-time model is trained on the page from the log and shown beside the built-in one with its coverage, checked once on the newest deliveries; it replaces the built-in prediction only when the gain is real |
| Prediction scorecard | Analytics → Prediction quality opens with what the app said against what happened, read from the event log: arrival times, late risk, invoice findings, exception moves and bookings. Each line gives how often it was right with its range, the typical miss, how many outcomes are not known and what a person refused, by week. Under eight known outcomes it gives a count and no rate; an unknown outcome is never counted as right; predictions and invoice judgements are kept as said (#1447) and scored from that record; what the log did not keep is listed as not scored. Practice and live are never mixed |
| Opportunity finder and carrier scorecards | Where money or time is being lost, and how each carrier performs. A quarterly review pack for one carrier, to hand to them: on time with its range, transit spread by lane, exceptions, claims, invoice accuracy, tender acceptance, emissions intensity, their own rates against market and should-cost, and the actions agreed at earlier reviews carried forward until ticked. Prints on A4 or downloads as Excel, and never shows another carrier |
| Emissions | Estimated CO2e per shipment and leg with the selected factor, version and assumptions. Admins can enter authorized GLEC defaults and carrier figures in Analytics → Emissions. Reporting on the ISO 14083 and GLEC structure, for clients and in tenders; a report per client with its range, intensity targets, what moving freight to another mode would save, a pathway to a client's target and an electric truck planner comparing charging stops, time, costs and carbon per road leg. A financial year's transport emissions for a listed customer's value chain questionnaire (BRSR), per client or for the whole book, as Excel or PDF, each figure with its range, method and data quality. A decarbonisation programme: a science-based target (SBTi style) per client or for the team with its pathway, levers (mode shift, load factor, electric trucks and alternative fuels, lower-carbon carriers, network changes) on a marginal abatement cost curve with tonnes saved and internal cost per tonne, and progress against the pathway with measured and estimated tonnes kept apart and never added; in the sandbox a simulated example target shows all three |
| Emissions and network flows | Analytics → Emissions opens the tonnes by client, mode and lane down to the shipments, each block sized by its estimated CO2e with its range, measured tonnes shown apart. Levers picked on the abatement cost curve show the estimated series against its pathway before anyone records them. Network → Lanes map → Origin to destination counts shipments between countries and opens a flow's sites, on-time rate and shipments, and highlights its lanes on the map |
| CBAM pack | For exporters to the EU: a goods line per export shipment (CN code, quantity, origin, producing installation) and the installation's emissions answer with method, period and source, assembled into a pack per importer for a quarter or year. Production emissions only, never transport; defaults marked and kept apart from actuals; nothing shown as verified unless the answer records who verified it and when |
| Contracts | Analytics → Contracts: one register for client, carrier and warehouse contracts with parties, terms, rates, SLAs, indexation, renewal and notice dates, versions and history; a renewal calendar, obligations on both sides tracked to overdue, and missed value flagged with evidence — expired rates still billed, volume tiers not applied, indexation not passed on — counted once and feeding recovery findings. Its card is live on Processes, with a dated certificate, and the Academy's Admin track teaches it |
| Client report packs | A client's period on one page, created as a document a person shares |
| What changed this week | Every measure checked across every client, lane, carrier and port each week; only changes too large to be chance are listed, ranked, with the shipments behind them |
| Data quality | How far the figures can be trusted, per carrier, source and client: steps never reported, late messages, times out of order, shipments gone quiet; findings resting on poor data say so |
| Master data governance | Network → Master data → Governance: an owner per domain (places, parties, items, rates, contracts), validation rules and a quality score per domain and client with the failing rules named. Likely duplicates are detected and merged through a propose-and-approve workflow (the proposer cannot approve their own change) under one canonical id, without rewriting history: a merged carrier, client, item, rate or contract is no longer listed or priced under its old id, and invoice checks, load plans and client billing read the record that stayed (#744); direct admin writes are listed for review. Its card is live on Processes, with a dated certificate, and the Academy's Admin track teaches it |
| Forecasts | The next 8 weeks of on time, delay, exceptions, cost, emissions and volume per client, lane and carrier, with ranges from past errors and how often past ranges held |
| Your apps | Analytics → Your apps: small screens for needs no product covers, such as today's cut-off times (a recorded cut-off where a person recorded one, fed from the cut-off watch, else the planned receive time marked plan, no cut-off recorded), orders waiting for a detail or one client's week. Each app says what it reads before an admin adds it, runs in a closed box with no network or storage, and is drawn by the OS. A button only proposes one of five things (acknowledge, take or comment on an exception, a note on a shipment, watch it) and a person confirms. A changed app waits as a preview beside the one in use. An admin can write one by hand; describing one in words comes next. Sandbox only, on simulated data (#1388) |
| ML bench | Analytics → ML bench: train a prediction on your own history in five guided steps, with the result in plain words, what drives it and a check against the past beside a simple rule. Its first three questions: which shipments are likely to arrive late (ranked by the delay already showing and by the trained model, side by side, with one recommended), how many shipments to expect on a lane, for a client or into a site over the 4 weeks after this one, and which carrier invoices do not look like others for the same lane. A question can be kept as a watch, checked again each time the bench opens (#935) |
| ML bench: rates and carriers | Two more questions on the ML bench: what a lane is likely to cost per trip, container or kg, and what share of each carrier’s legs to expect on time, over the 4 weeks after this one. Each is offered only with enough history, and uses the trained model only where it was clearly closer than a simple rule on past weeks. An Academy lesson, Ask the ML bench, teaches how to read the past check on a practice lane (#941) |
| Demand planning | Analytics → Demand planning (IBP part 1): sales by SKU, customer and site imported from a sheet (or order lines in the OS), a statistical forecast per series by week or month from a recent average, seasonal naive, exponential smoothing with trend and season, or Croston for patchy demand, whichever did best on the latest months held out, each with an 80% range; changes from sales or marketing with a reason and who; a client's comment on its own forecast as a proposal a planner accepts or declines, an accepted one becoming a change with the client named as its source; a consensus plan finalised as a record; weighted error, bias and value added by changes, by SKU and planner, once a month closes. The labour plan reads it for a site, and the lane volume forecast shows it beside. Practice history in the sandbox, marked simulated |
| S&OE weekly bridge | Analytics → S&OE weekly: the weekly bridge from the monthly IBP plan to execution — plan against actual by client, lane and site (volume, service, cost), gaps past the week's thresholds, short-term actions (re-planning, ops room, spot capacity, expedites) each with an owner, the weekly review's decisions log, and the decisions and open gaps carried into the next IBP cycle. Actuals read from the shipments delivered in the week, or recorded actuals replace them where they come from outside; unpriced cost is said, not zeroed. Practice week in the sandbox, marked simulated |
| Supply planning | Analytics → Supply planning (IBP part 2): the consensus demand plan turned into what must arrive at and leave each site, period by period, first without limits, then within supplier capacity (less the days a disruption on the supplier map takes), dock capacity and carrier space held; each gap with its size, range, cause and options to close it (spot capacity or expediting, another site, building ahead, a later date) with an estimated cost and its assumption, for a person to choose; the commitments asked of each supplier, with their confirmations or proposed changes recorded by the team or, standalone with a team database, given by the supplier itself through a link with no account that shows only what is asked of it, and a proposal moving the plan. Practice supply sources in the sandbox, marked simulated; capacity against demand drawn as a surface by site and period with the gaps raised as peaks, hover for the gap and its options |
| Plan in money | Analytics → Plan in money (IBP part 5): the consensus demand plan, the supply plan with its chosen gap options and the adopted target stock priced by period, client and lane family (outbound from and inbound to each site): revenue, freight and activity cost from each client's delivered shipments, the cost of the chosen options and of holding target stock, and the margin left, each an estimate with the plan's range and its assumptions stated; demand the plan cannot meet shown as revenue not met; a what-if on volume. The plan's freight by month against the freight budget, the gap split into volume, mix and rate, with last year's measured actual beside it, never added. Internal only: never shown to a client or a shipper team. A practice budget in the sandbox, marked simulated |
| IBP scenarios in money | A monthly-cycle scenario with a client's volume change (a percentage and its assumption) priced in Plan in money beside the base estimate: estimated revenue, cost and margin ranges for that scenario, with shared site volumes following the site demand mix and SKU options following their client. Stock targets stay as adopted, recorded actuals stay separate, and margin stays internal (#825) |
| Planning desk | Analytics → Planning desk: an agent that watches demand, supply and stock between the monthly meetings. It raises a decision only when a change has lasted, is larger than chance and is worth acting on, with its reason and four choices priced as ranges (do nothing, change the plan, move stock, expedite), early when waiting is estimated to cost more. It proposes only and starts in shadow mode; its options can go into the monthly cycle |
| IBP monthly cycle | Analytics → IBP monthly cycle: five stages with owners and dates, assumptions, a demand-plan consensus line and up to three scenarios, a person’s decision and named-approver sign-off; next month’s view keeps sourced actuals separate from earlier estimates. Includes an internal executive pack and Academy lesson; its sign-off stage is live on Processes and the Analytics tour covers it; sandbox cycles are simulated (#715, #775) |
| Long horizon | Analytics → Long horizon (IBP part 6): 24 to 36 months by quarter — measured volume per client and lane family carried forward with a trend from the demand plan (or the shipment history) and its range; new business from the client pipeline weighted by admin-set stage chances; renewals at risk taken off from the renewal month; capacity needed against held for sites, fleet and docks, with the gaps by period; site, fleet and automation investments with cost, timing and capacity added (internal); scenarios without new business, without investments, or with the site the network design opens. Each plan version and its sign-off by a named approver are events. Practice figures in the sandbox, marked simulated |
| Inventory policy | Analytics → Inventory policy (IBP part 3): target stock, safety stock, reorder point and order-up-to level for every SKU and site, from demand variability (the demand plan and its history) and supply variability (supplier lead-time spread plus transit spread measured on delivered legs), at a service level chosen per ABC/XYZ class; days of cover against target with excess and shortfall flagged; central against regional compared at the same service level (multi-echelon pooling); targets proposed as policies and adopted by a person, feeding the supply plan. Practice inputs in the sandbox, marked simulated |
| Client lifecycle | Analytics → Client lifecycle: each client moves solution design (requirements, network, cost baseline) → proposal and tender → contract → implementation with a go-live checklist → hypercare with daily KPIs → run → quarterly business reviews → renewal or exit with a handover pack. Steering, operational and QBR cadences flag overdue governance, change requests carry impact and approval, improvement commitments are tracked to delivery, health names its drivers, and the QBR pack is assembled from the contract review, value report, carrier reviews and security pack. Its card is live on Processes, with a dated certificate, and the Academy's Admin track teaches it |
| Targets | A target on any measure for the book, a client, lane or carrier, and whether the forecast says it will be met |
| Freight spend | Where approved carrier spend goes, charges with no contract basis, and contract rates against the market |
| Freight budget | A budget per month for the book, a client or plant, a lane or a mode, typed in or from Excel, against approved invoices (measured), accruals and the forecast to year end (estimates, with a range), never added together; each month's variance split into volume, mix and rate |
| Spend and category management | Analytics → Freight spend: approved spend by sourcing category, carrier, lane and client, each category on a Kraljic matrix (spend against supply risk derived from concentration, carrier count and leakage, overridable with a reason) with a strategy per quadrant, a sourcing calendar of which lanes to tender when, and negotiated tender savings checked against realised savings from invoices, kept apart from recoveries. Internal only; its card is live on Processes, with a dated certificate, and the Academy's Money track teaches it |
| Compare providers | A team's own providers side by side on each lane and mode: on time, delay, exceptions, cost per kg and emissions from the log, each with its range and its rank among the providers on the lane; providers with too few shipments marked and not ranked; their own reported figures beside, never mixed |
| Own market index | Weekly prices on our own lanes from tender bids, accepted load tenders and paid invoices, kept apart, each a median with its range and count; weeks with too few prices marked and not used; rate cards set against it. Internal |
| Market rates | Road truckload rates by truck type and per tonne, air per kg, ocean per container and trend indices, typed in or imported from Excel (and in the standalone app, the pooled index from teams that share prices, shown only where 5 teams and 20 prices stand behind a figure), with their history per source and lane; shown beside rate cards, container choice, freight audit and lane tenders, with carriers above the market flagged (internal) |
| Peers | Each lane, carrier and client ranked among like-for-like peers, with a range |
| KPI tree | One page for leadership: top measures broken down into what drives them, down to the shipments, with a client-safe version |
| Workbench | Read-only SQL over shipments, legs, exceptions, invoices and the log, on the built-in engine or on DuckDB in the browser (joins, window functions, your own CSV files, which stay in the page); saved and shared queries, charts, pins to a board; no cost columns for a viewer |
| Digests | The weekly digest for operations, account managers and leadership: headline figures, real changes, targets at risk and data quality, each line opening its screen |

### The system itself

| Area | What it does |
|---|---|
| Processes | One row per end-to-end process the OS runs, its stages drawn as a line with what is overdue or waiting marked, and the explanation behind “How it works”: control tower, order to delivery, freight audit and recoveries, procure to pay, order to cash, integrated business planning (demand, supply, stock targets, the monthly cycle with its sign-off and the plan in money), continuous re-planning, cost-to-serve, S&OE, client lifecycle, contracts, risk and resilience, quality, spend and category, decarbonisation and master data governance. Only stages of planned modules show as coming, with their issue. Each says what the process is, the framework it follows and why, its stages as a flow with live counts from the events (where this cycle stands, what is overdue, what waits on a decision), a link to each stage's screen and its health; sandbox figures are labelled simulated. Each live process has an Academy track of existing lessons and a dated certificate once they are all complete, shown on its row, in the Academy and, for admins, in team progress. “See it flow” opens a process into a live flow: each dot an item the hub counts, piled where it waits, overdue items red and those waiting on a decision amber, each stage a click away, with the same facts as a table (drawn with WebGPU, WebGL or 2D; still with reduced motion) |
| Evolution | Opens with whether predictions are getting better, by how much, and what waits for a decision. The system rewrites its own ETA predictor, warning rule and customs clearance predictor, tests candidates in a sandbox, shows where the live version goes wrong and aims a round at it, shows what a version would change and who would gain or lose, runs waiting versions in shadow on shipments under way, promotes winners only past a frozen gate, and keeps checking the live one and rolls back regressions. Live runs only versions that also passed on real deliveries, and practice shipments cannot roll them back |
| Guide | Tours through every part of the OS and one short tour per app, each step ringing the control it explains, with underlined words explained in plain language; "Start here" asks your role (operations, finance, management or admin) and puts tours and Academy tracks in the order that suits it; a tour step offers the lesson that practises it |
| Academy | Hands-on lessons on practice cases in the sandbox, opened from the top bar: why each lesson matters in plain words, short steps that tick only when really done, hints and "Show me", progress, time taken and a badge per track, a glossary of logistics terms, and the team's progress for admins. Tracks: "First day" (find a shipment, read its timeline, resolve an exception, send the client an update); "Money" (rate cards and tenders, disputing an overbilled invoice, should-cost and the own index, paying carriers with TDS, billing a client with GST, the accounting export, recovery findings, VAT and US sales tax, the customs tariff, a CBAM pack, the carrier review pack, a tender from history); "Clients and carriers" (what the client sees, a price request from the portal, carrier scorecards, a claim before its deadline); "Analytics and planning" (figures and their ranges, network design, carbon, the warehouse twin, warehouse pace from scans); "Admin" (a new place, the product master, roles, limits for moves ordered alone, settings, the data-sharing agreement, connecting an ERP, the security pack and AI off for a client); "Evolution" (how a new version is tested and what may run in Live); and "From your team", the playbooks an admin publishes from how experienced colleagues handled cases; "Control tower" (exceptions by severity, escalations, ops room plans, weather warnings, what-if in the twin, delays learned from history); "Road operations" (orders, truck trips, loading in 3D, labels and piece counts, papers from a shipment, the driver's proof of delivery, truck trip times, a spot load offered to a pool, re-planning when the facts change); "Ocean and air" (bookings, documents read by rules, differences from the booking, free time and demurrage, landed cost, an exporter's documents and the HS review) |
| Sim and data | The simulator, the map of every input and what would replace it with a real feed, and scale to 10,000 shipments |

In sandbox robot replay, order ID values reported by multiple robots can be reviewed together. The recording does not establish a handoff or completed work.

The sandbox duty-financing example also shows the full quoted fee as a simple annualised percentage. This is practice arithmetic, not APR or a loan.

In sandbox spot practice, internal 4PL operators can compare simulated sample bids with the recorded ceiling. This does not establish award eligibility or a market rate.

The practice readers include a read-only ONDC status batch preview with invented callbacks, repeated candidates, conflicting milestone alternatives and refusals; it posts no events. They also demonstrate how duplicate consignment references are refused in an invented ULIP-style sample; no milestone is selected or posted.

## Run it

```bash
pnpm install
pnpm dev              # local development (Vite)
pnpm typecheck
pnpm build            # standard production build into dist/
pnpm build:artifact   # artifact/: the folder published as a Claude artifact (screens load on demand)
pnpm check            # list the headless checks; `pnpm check co2test` runs one
```

## Test it

The same checks run in GitHub Actions on every pull request and every push to `main`
(`.github/workflows/ci.yml`). `main` requires all five to pass before a pull request merges.

```bash
pnpm typecheck                       # Type check
pnpm test                            # Unit tests: the asserting checks in tests/logic, under Vitest
pnpm build                           # Build
pnpm build:artifact && pnpm check:bundle   # Artifact bundle: artifact/ must be ready to publish (150 MiB folder budget, published in parts)
pnpm exec playwright install chromium      # once
pnpm test:browser                    # Browser tests: tests/browser/*.spec.ts against artifact/, served
```

- A unit test is a file in `tests/logic` that imports `ok` and `done` from `./_ok`; Vitest finds it by
  that import. The same file still runs as a script with `pnpm check <name>`.
- The other files in `tests/logic` are diagnostics that print. Every browser test in `tests/browser` asserts.
- `pnpm check synth4pl` runs the OS over generated synthetic 4PL businesses with planted problems and scores
  every workflow (caught, missed, wrong alarms, timings); the test script and latest results are in
  `docs/SYNTH_TEST.md`. `pnpm check synthjudge` writes prompts for a free model's second opinion (sent through the
  manual "OpenRouter free model" workflow) and, with `SYNTH_JUDGE=score`, scores the replies.
- The nightly test program (`.github/workflows/test-program.yml`, 00:41 UTC) runs those businesses every night,
  fixed ones for regressions and fresh ones, and has a free OpenRouter model test imports, documents, status emails,
  hidden instructions, the contract reader and Ask the OS. Results on the `scorecard` branch
  ([SCORECARD.md](https://github.com/rohansanjeevk/4PL-OS/blob/scorecard/SCORECARD.md)); anything worse opens an
  issue. `TP_AI=off pnpm test:program` runs it locally; details in `docs/TEST_PROGRAM.md`. Two more jobs use the
  same free model: a weekly format mining run (`format-mining.yml`) that files headers and fields the importers miss
  and how the rule reader does on invented carrier messages in Hindi, Marathi and Hinglish,
  and after-merge checks (`after-merge.yml`) that rerun only the AI suites for the readers a merge touched. All of
  them together stay under 500 of the key's 1,000 free requests a day, and skip rather than fail past that.
- `ARTIFACT=path/to/folder pnpm test:browser` tests another copy of the artifact folder; `pnpm serve:artifact`
  serves it at http://127.0.0.1:4173/app/ to look at by hand.
- Playwright's Chromium needs macOS 14 or later, and the swc binary behind `pnpm build:artifact` needs a
  recent macOS too. On an older Mac, run the browser tests in Docker:

  ```bash
  docker run --rm -v "$PWD":/src:ro mcr.microsoft.com/playwright:v1.66.0-noble bash -c \
    'cp -r /src /work && cd /work && rm -rf node_modules && npm i -g pnpm@12.29.0 && \
     pnpm install --frozen-lockfile && pnpm build:artifact && pnpm check:bundle && pnpm test:browser'
  ```

## Preview deployments

Every pull request is deployed to Cloudflare Pages with its own link, posted on the pull request, and
`main` is deployed to a stable link (`.github/workflows/preview.yml`). A preview is the standalone build
(`pnpm build`) in "Practice copy" mode, with a banner on every screen saying it is a preview. It is not
the published artifact. The links are recorded in `docs/STATUS.md`.

Setting it up, once, by the owner of the Cloudflare account:

1. In Cloudflare, under My Profile, then API Tokens, create a token with the permission
   Account, Cloudflare Pages, Edit.
2. Copy the account ID (Workers & Pages overview, right-hand column).
3. In GitHub, under the repository's Settings, then Secrets and variables, then Actions, add the secrets
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Optional: add a variable `CF_PAGES_PROJECT` to use a project name other than `4pl-os`.

The workflow creates the Pages project on its first run. Until the secrets exist, the job passes with a
notice saying it skipped. Pull requests from forks are not deployed. The job is not a required check, so a
problem at Cloudflare does not block merges.

## Backend and sign-in (Supabase)

The standalone app can keep a team's data in Supabase (Postgres), with sign-in by emailed link and roles
enforced on the server by row-level security. The schema is in `supabase/migrations`, and the provider
sits behind the `Backend` seam (`src/kernel/providers/supabase.ts`). A build uses it only when
`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are set; without them the app runs in "Practice copy"
mode as before. The Claude artifact always uses its own shared store.

- **Roles:** viewer (reads), contributor (writes), admin (also manages members and changes what the business has
  agreed). The database refuses admin-only events from anyone else, and an event naming someone other than its
  writer. Events are append-only on the server: only an admin archives finished shipments (compaction), and an
  event document is removed only once every event in it is in its shipment's archive.
- **New teams:** only an admin of a team, or someone the owner lists in `team_founders`, starts one; a client
  portal user never. EDI files are limited to 5 MB.
- **Privacy:** everything a team writes is visible only to its members, the live workspace included.
  Sign-up is off: an admin invites people.
- **Keys:** the project URL and the publishable (anon) key are public by design, and row-level security is
  what protects the data. The service-role key never goes into the browser, a build or this repository.
  The build refuses a key that looks secret.
- **Fast start:** the app keeps a copy of the team's documents in the browser (IndexedDB, per person and team,
  deleted on sign-out). A later visit shows the screen from it at once, then fetches only what changed; the
  store stays the source of truth (#368).
- **Previews:** only `main` is connected to the real project. Pull request previews stay in "This browser
  only" mode, because their code has not been reviewed.

Local development, with Docker:

```bash
pnpm supabase start         # local Supabase; prints the URL and keys
pnpm supabase status -o env
SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_PUBLISHABLE_KEY=<ANON_KEY> pnpm dev
# tests: provider and row-level security, then sign-in in the browser
SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... pnpm test:backend
```

Setting up the hosted project (owner, once):

1. Create a Supabase project. The region is an open question in `docs/ROADMAP.md`: Mumbai or Singapore.
2. Under Authentication, then Sign In / Providers, turn off "Allow new users to sign up". Under URL
   Configuration, set the site URL to `https://4pl-os.pages.dev`.
3. Apply the schema: add the secrets `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` and the variable
   `SUPABASE_PROJECT_REF`, then run the "Supabase migrations" workflow by hand (first with dry run).
4. Add the repository variables `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (Project Settings, then API).
   The next deploy of `main` signs people in.
5. Invite yourself under Authentication, then Users. Sign in once at https://4pl-os.pages.dev, then
   create the team in the SQL editor:
   `insert into teams (name) values ('Your team') returning id;` followed by
   `insert into memberships (team_id, user_id, role) values ('<team id>', '<your user id>', 'admin');`.
   Add everyone else from the app (Team, below). To let someone who is not yet an admin start a team with
   `create_team`, add them in the SQL editor: `insert into team_founders (user_id) values ('<their user id>');`.

### Team

An admin runs the team from Sim & data → Team (#377, migration `…_team_admin`): the members and client users
with role, client and last sign-in; invite by email as a viewer, contributor or admin, or as a client user for
one client; change a role; remove someone; cancel an invitation still waiting.

- Someone who already has an account joins at once (`invite_person`). Someone new gets Supabase Auth's own
  invitation email, sent by the `team` Edge Function (`server/team`), which first calls `invite_person` as the
  admin, so the database decides who may invite; the service-role key stays in Supabase. The account the
  invitation makes joins the team with the role given (trigger `claim_team_invites`). Deploy the function with
  `pnpm deploy:worker`; until it is deployed, inviting someone new says so, and adding someone with an account
  still works. The email comes from Supabase's built-in sender, which allows only a few emails an hour.
- A team always keeps an admin: anyone signed in is refused when removing or demoting the last one, whether
  through the panel or the table (`keep_last_admin`).
- Every change to `memberships`, `client_members` and `team_invites` is an event in the team's live log
  (`TEAM_MEMBER_SET`, `TEAM_MEMBER_REMOVED`, `CLIENT_USER_SET`, `CLIENT_USER_REMOVED`, `TEAM_INVITED`,
  `TEAM_INVITE_CANCELLED`, `kernel/team.ts`), written by triggers whoever made the change, a restore included.
  The panel lists the latest. Member and client-user events name the person by user id only (every member can
  read the log); invitation events carry the address the invitation went to.
- The Claude artifact shows none of this: identity comes from Claude there.

### Client organisations (for the portal)

People at a client are never team members: every policy above lets a member read the team's documents, so a
client user goes in `client_members` instead (one client per person per team), and reads only
`client_events` for their own client (issue #106, migration `…_client_portal`).

- `client_events` is a copy of the event log made by a trigger on `docs`, from an allowlist: live events only,
  of four types (`SHIPMENT_CREATED`, `MILESTONE`, `POD_UPLOADED`, `CLIENT_NOTICE_APPROVED`), each rebuilt from
  named fields. Costs, rates, tenders, invoices, billing, margin, free-text notes and actors never enter
  (rules 8 and 11). Adding a type or field means changing `client_safe()` in a new migration.
- Each shipment's client comes from its `SHIPMENT_CREATED` (`shipment_clients`). An event stored before its
  shipment's creation is not copied; `select rebuild_client_events('<team id>');` fills in what a team's copy is missing (it only adds, never deletes).
- A failure in the copy never blocks an event from being stored; it is logged as a warning.
- Add a client user from Team (above), as a client user for their client.
  Team members can read every client's copy, to preview what a client sees.
- The Claude artifact's shared store has no such separation: the portal runs only on Supabase.

**The client portal** (#12). A client user signs in on the same address with the same emailed link and gets
their client's page in place of the app (`ui/ClientPortal.tsx`, `kernel/portal.ts`). It reads only
`client_events`, and holds nothing a client should not see:

- their shipments, in transit and delivered, with the planned and expected delivery, how far each is from plan,
  the latest and next step, their references, proof of delivery when it arrived, and estimated emissions;
- the on-time rate and the median delivery against plan for the last 90 days, each with its range, and the
  emissions of those shipments as an estimate: the app's own measures, from `metrics.ts`;
- the delay notices and weekly summaries the team approved for them;
- a CSV download of the shipments, with the same columns as the analytics feed gives a client;
- quotes (#188): they ask for a price for a shipment, see it once a team member has priced and approved it in
  Quotes (price and any delay-risk surcharge only, never cost or margin), and accept or decline it; an
  acceptance creates the order. Needs migration `…_portal_quotes` applied. The routes offered are the team's
  own live lanes (#370) open to that client (#380, migration `…_portal_lanes`): `portal_reference` gives the
  portal each lane's places and modes, never its name or which other clients use it, and the database refuses a
  request on any other route.

- their warehouse (#516), when the team stores goods for them: stock by item, notices with any shortage, requests, pick
  lists, dock slots and bills. They tell the warehouse what is coming and ask for goods to be sent out; the warehouse
  answers in Network → Warehouse for customers. Needs migration `…_warehouse_portal` applied. If a warehouse event is
  missing from a client's page, `rebuild_client_events` fills it in, as for shipments.

It updates as new steps arrive. Its only writes are a client's own quote requests and answers, forecast comments, and
warehouse notices and requests, each through a database function that fixes the client to their own. It shows no cost or margin, carrier rates, exceptions or other
clients, and never shows practice data. Place names come from the built-in reference list plus the team's own places on its lanes, and on time uses
each mode's grace without the team's own SLA changes or orders' required dates, which a client cannot read. A
person in both `memberships` and `client_members` gets the app, not the portal.

### Carrier tender links

A sent tender can be answered by the carrier without an account (#381, migration `…_tender_links`). On a sent
tender in Orders, a contributor makes a link (`create_tender_link`) and sends it however they like; the page is
`tender.html#t=<token>`, built with the app. The database keeps only a hash of the token.

- The carrier sees only what the link was made with, cut to an allowlist in the database: the route, times, pieces,
  weight, volume and equipment, plus the rate and expiry from the tender itself. No client name, margin or other
  carrier's bid.
- It answers once: accept, with the vehicle and the driver's phone, or decline with a reason. The
  answer is a `TENDER_RESPONSE` in the live log with source `link`, so the tender shows it like any other reply.
  A link stops working when the tender expires, is withdrawn or is answered another way.
- After accepting a load that is booked, the carrier can send pickup and delivery times from the same link for
  30 days (at most 10 sends). They arrive in Intake as candidates for a person to accept, never as recorded
  milestones.
- All of it is database functions the anonymous role may call with the token, so no Edge Function is involved.

### Item custody records in the portal

A client portal user can download the item custody record (#422) for an order line of their own client's shipment:
each leg, handover, sensor reading and emissions estimate, checked against the sealed history. The portal's own feed
does not hold readings, order lines or seals, so the record is built by the `custody` Edge Function (`server/custody`,
#427). The function checks the user's sign-in, their client and that the shipment is that client's, then reads with
the service role and returns only the client-safe record and its digest: no money, notes, people, device ids or file
paths, and on a shared shipment only that client's own lines. Another client's shipment reads as not found, and a
history that no longer matches its seals is refused. `pnpm deploy:worker` deploys it with the other functions.

### Tracking links for a consignee

A live shipment can be followed by its consignee without an account (#382, migration `…_tracking_links`). In the
shipment's detail (contributors and admins) or in the client portal (the shipment's own client), **Tracking link**
makes a link to `track.html#t=<token>`; the sender passes it on. The database keeps only a hash of the token.

- The page shows that one shipment: status, latest and next step, expected arrival with its range, and whether proof
  of delivery came in. It reads the client-safe copy (`client_events`) through `tracking_link_view`, narrowed again:
  no client, PO number, order lines or carrier, and no other shipment.
- The arrival range is the app's own (kernel/conformal.ts). The consignee cannot read past deliveries, so the bands
  for the shipment's mode are stored with the link when it is made: the team's from the whole log, a client's from
  its own deliveries.
- A link works until the date its maker picks, or until 30 days after delivery; the maker can turn it off.
- No Edge Function: one database function the anonymous role may call with the token.

## Claude API proxy

In the standalone app the AI features (ops room agents, intake extraction, Evolution, drafts and briefs)
call Claude through a server route, `/api/ai`. It is a Cloudflare Pages Function (`functions/api/ai.ts`;
the logic is in `server/ai/handler.ts`), and the browser reaches it through the same seam the artifact
uses (`getSample()` and `sampleJson()` in `src/kernel/ai.ts`).

- The Claude API key and the Supabase service-role key exist only as Cloudflare secrets.
- A call needs a signed-in member of a team (#8). Each person has a daily budget
  (`AI_DAILY_BUDGET_USD`, default $5). A call is reserved at the most it could cost before it runs, and one
  that would go over is refused.
- Every call is logged in `ai_calls`: size, tokens, estimated cost at list price, and outcome, never the
  prompt itself. People read their own calls, and admins read the team's.
- Model `claude-opus-5-5` with server-side fallbacks on a refusal. The effort is medium, or high for
  Evolution's harder tasks.
- Routing by tier (#413): each job is simple (classify, extract), default, or complex (ops plans, Evolution).
  `AI_MODEL_SIMPLE` and `AI_MODEL_DEEP` pick the model for simple and complex jobs, each falling back to
  `AI_MODEL`, so with neither set nothing changes. Simple jobs run at low effort. Each call is logged with its tier
  and model and counted at that model's list price (a model the proxy does not know is counted at the dearest
  price). The refusal fallback is sent only to models that have it, not Haiku. `GET /api/ai` lists the model per tier.
- With the proxy off (any setting missing), `GET /api/ai` says so, and every feature uses its
  rule-based fallback.
- Client portal users ask about their own shipments at `/api/portal-ask` (#417). The server builds the facts from
  the client's own copy of the log, read with their sign-in, so no carrier, note or money reaches the prompt. A
  question about prices or another client is refused, and an answer that names money, another client or a
  shipment outside the facts is replaced by the rule-based answer. Budgets are per client user
  (`AI_PORTAL_USER_DAILY_USD`, default $0.50) and per client (`AI_PORTAL_CLIENT_DAILY_USD`, default $2); calls
  are logged in `ai_calls` with the client. Without the Claude key the rules answer. A question the data cannot
  answer can be passed to the account manager: at most ten a day per person, shown in the team's bell.

Switching it on (owner, after #8's hosted project exists): in Cloudflare, open Workers & Pages, then
`4pl-os`, then Settings, then Variables and secrets. For the **Production** environment only (pull
request previews must stay off), add:

| Name | Type | Value |
|---|---|---|
| `ANTHROPIC_API_KEY` | secret | a Claude API key from the Claude Console |
| `SUPABASE_SERVICE_ROLE_KEY` | secret | Supabase, then Project Settings, then API keys |
| `SUPABASE_URL` | text | the project URL |
| `SUPABASE_PUBLISHABLE_KEY` | text | the publishable (anon) key |
| `AI_DAILY_BUDGET_USD` | text | optional, default `5` |
| `AI_MODEL_SIMPLE`, `AI_MODEL_DEEP` | text | optional, for example `claude-haiku-5-5`; default `AI_MODEL` |
| `AI_PORTAL_USER_DAILY_USD`, `AI_PORTAL_CLIENT_DAILY_USD` | text | optional, defaults `0.5` and `2` |

The next deploy of `main` picks them up. The tests run the proxy against a stub of the Claude API
(`pnpm test:backend`), so they spend nothing.

Outside Claude the app runs in "Practice copy" mode: data is kept in the browser's local storage and the
AI features use their rule-based fallbacks. A build with the Supabase settings asks people to sign in; `/?try` opens the
same practice copy there without an account, apart from any team's work in that browser. See `docs/ARCHITECTURE.md` for what each environment supplies.

## Scheduled worker

The disruption radar and the ops room also run with no browser open, every 15 minutes, as a Supabase Edge
Function (`supabase/functions/worker`; the logic is in `server/worker`, issue #11). For each team, on the
**live workspace only**, it:

- looks for disruptions in the team's own tracked shipments (the simulated network is never used);
- records the first warning about each shipment (`RADAR_RAISED`), so its SLA clock starts even if nobody is
  looking (at most 40 per run);
- takes a first look at each new open exception (`TRIAGE_NOTE`, at most 12 per run, issue #414): the likely cause
  with the facts behind it (the radar's incidents, the carrier's record over 90 days, the milestone pattern), the
  next step from how similar exceptions were closed and how those deliveries turned out, how sure it is, and where a
  delay notice to the client is due, a **drafted** notice. Rules write it; Claude may reword the summary from the
  same facts (at most 4 per run), and a rewording with a number not in the facts is dropped. A person approves or
  skips the notice and accepts, changes or dismisses the note on the exception (`TRIAGE_DECIDED`);
- convenes the ops room for an incident that puts shipments at risk of going late and has had no plan in three
  days, and saves the plan (`OPS_PLAN`, at most one per run). **It never approves a plan or orders a move**:
  plans wait in the ops room for a person, whatever the autonomy setting in their browser.

Claude takes part only with `ANTHROPIC_API_KEY` set as an Edge Function secret, and only within the team's
daily budget for unattended calls (`WORKER_DAILY_BUDGET_USD`, default $5). Each call is logged in `ai_calls`
against the team, with no person (`unattended`). Without a key, or past the budget, the room drafts by its
rules. Evolution does not run here: a run takes minutes, and an Edge Function stops at 150 seconds.

With `OPENROUTER_API_KEY` set (the owner sets it), it also sorts the GDELT news matches with a free model, sending only
each article's public fields, at most two requests a run (issue #736); without it the rules sort them as before.

It downloads only live documents, never the sandbox's simulator data, and deletes the sandbox's GDELT
matches after 14 days (keeping any a person reviewed), so it stays within the free plan's egress.

Every run writes one row per team to `worker_runs` (admins read their team's). `GET` on the function is an
open health check (when the last run was, and whether it failed, with no team data), watched by the
**Monitor** workflow (below).

Setting it up (done once; the code session does this with the owner's Supabase sign-in):

1. Apply the migrations (`supabase/migrations`), then `pnpm deploy:worker`, which bundles the worker with
   `pnpm build:worker` and deploys it (`supabase functions deploy worker --use-api`).
2. Edge Function secrets: `WORKER_SECRET` (random), and optionally `ANTHROPIC_API_KEY` and
   `WORKER_DAILY_BUDGET_USD`. The owner adds the Claude key in Supabase, then Edge Functions, then Secrets.
3. Vault secrets `worker_url` (the function URL) and `worker_secret` (the same random value), then run
   `scripts/worker-schedule.sql` once. Nothing secret is in that file or in a migration.

### EDI and file drops

Each run also reads the files waiting in the team's inbox folder of the private Storage bucket `edi`
(`<team_id>/inbox/`), writes what they say, and moves each file to `processed/` or `rejected/`. Every file is
logged in `edi_files` with its hash, so a file dropped twice is read once; files are never deleted
(`server/edi`, issue #105). Partners drop files through Storage's S3-compatible endpoint; a person can upload in
the Supabase dashboard. An SFTP bridge comes later.

- **Status files:** EDIFACT IFTSTA (ocean) and X12 214 (road). A status becomes a milestone only by the same
  rule as carrier tracking (`server/carriers/match.ts`): its references point to exactly one shipment, the
  sender is the carrier on that leg, the status maps (`EDI_CODE` in `kernel/ref.ts`), and it happened at the
  milestone's own place. Everything else (an unknown reference, status, place or time zone) goes to the intake
  queue for a person. Progress notes and empty container moves are left out. The code maps come from published
  guides (Hapag-Lloyd's IFTSTA D99B guide, C.H. Robinson's and ArcBest's 214 specs); check them against each
  sender's own guide.
- **Invoices:** EDIFACT INVOIC, X12 210 and CSV (carrier, invoice, date, currency, reference, description,
  amount) become `INVOICE_RECEIVED` for the freight audit, where the three-way match and a person decide.
- **Rejected files** get a reason that names the problem: a segment count, a control number that does not
  match, a cut-off file, an unknown carrier or currency, lines that do not add up to the total.
- **Booking messages out:** once a person books a load in the live workspace, the worker writes an EDIFACT
  IFTMIN booking request for each ocean leg to `<team_id>/outbox/` and records it as
  `BOOKING_MESSAGE_WRITTEN`, so it is written once (`server/edi/booking.ts`). **Nothing is sent**: a person
  passes the file on until a transport is agreed. The message holds only what the plan holds (our shipment
  reference, the carrier's SCAC, UN/LOCODEs, planned dates in each port's time zone, ISO equipment codes,
  weight, pieces, goods description and purchase orders), never a vessel, voyage, container or bill number. A
  leg missing one of those facts is skipped with the reason in the run log. Bookings by the system or an agent,
  sandbox bookings, bookings over 14 days old and legs already under way get none. Road (X12 204) and air are
  not covered. It is off until `EDI_SENDER_ID` (our interchange id, agreed with the carriers) is set as an Edge
  Function secret. The layout follows the UN/EDIFACT D.99B definitions; check it against each carrier's
  booking guide.

### Alerts with approve and reject links

When the worker drafts an ops plan, each contributor and admin in the team gets an alert with their own link
to approve or reject it (`server/notify`, issue #104). When it raises radar warnings, each of them gets one
digest of that run's warnings (no link that decides anything; a plan drafted for a warning comes as its own
alert). Viewers get nothing, and each person can switch plan alerts and warning digests off separately.

- **The link** opens `act.html` on the app. The token is after the `#`, so it never reaches a server log.
  Opening the page only shows the plan, because mail scanners open links on their own; a decision needs a
  click. The page calls the `act` Edge Function.
- **Checked at the click:** the link is unused and unexpired (72 hours), the person is still a contributor
  or admin, and nobody has decided the plan yet, in the app or from another link. Approving orders all of the
  plan's moves through the same code as the ops room (`decisionEvents` in `kernel/ops.ts`, ids and budget
  checked), recorded under the person's name. Rejecting orders nothing; the ops room shows it as rejected.
  To approve only some moves, use the ops room.
- **Nothing usable is stored:** links are kept only as a hash, and the notification log holds the text
  without the link.
- **No email provider yet** (owner's decision pending). Until there is one, each alert is recorded in
  `notifications` as `held`, with no link made. Choosing a provider means implementing `senderFrom` in
  `server/notify/edge.ts`; held alerts younger than 72 hours are then sent, older ones closed in the log.
  Quiet hours (`notify_prefs`) hold an alert until they end, and turning alerts off while one waits stops it.
  `ALERT_SENDER=simulated` switches on a staging sender that records instead of emailing (the log row says
  so); it never logs the approve link.
- **Slack and Teams:** besides the per-person alerts, each drafted plan and each run's warning digest is posted once to each channel the team
  has added, through the channel's incoming webhook (`server/notify/channels.ts`). A channel can hold people
  from outside the team, so the message carries no costs and no approve link: it names the plan, the number of
  moves and the late forecast, and links to the ops room. An admin adds a channel with
  `set_team_channel(team, 'slack' | 'teams', '<webhook address>')` (a null address removes it); only Slack and
  Teams webhook addresses are accepted, nobody signed in can read them back, and members see how the last post
  went with `team_channel_status(team)`. Each post is logged in `notifications` with no person. The screen for
  it is issue #160.
- **Settings:** `APP_URL` (for example `https://4pl-os.pages.dev`) as an Edge Function secret switches alerts
  on; without it the worker sends none. `pnpm deploy:worker` deploys both functions.

### Proof of delivery from the driver's phone

A contributor or admin makes a link for the delivery leg of a live shipment; the driver opens it on a phone,
with nothing to install (`pod.html`, the `pod` Edge Function, `server/pod`, issue #135).

- **The link** is made by `create_pod_link(team, shipment, leg, hours)` (1 to 168 hours, default 72), which
  returns the token once and stores only its hash in `pod_links`. Viewers cannot make links, and practice
  shipments get none. Only a leg that ends in delivery takes a link. The token is after the `#`.
- **The phone** takes a photo (redrawn at most 1600 px, which also drops its own location data), the name of
  the person receiving, a signature, and the phone's location only if the driver taps "Add my location". The
  photo and signature go straight to the private `pod` bucket through upload URLs the function signs; members
  of the team can read them.
- **What is recorded** (live workspace, source `driver`, actor `driver:link-<first 8 of the hash>`): a
  `POD_CAPTURED` event with the receiver's name, the phone's capture time, the server's receipt time, both file
  paths with their SHA-256, and the location if shared; `POD_UPLOADED`; and the `DELIVERED` actual with
  `pod: true`, only through the same rule as carrier tracking. An actual already known is never overwritten,
  and a time in the future or from before the link was made goes to the intake queue for a person. The client
  copy shows the delivery and the proof flag, never the photo, name or location.
- **Damage** (#187): under each photo, a contributor records "Damage seen" (with a note) or "No damage"
  (`DAMAGE_DECIDED`, the latest counts). Confirmed damage opens a `DAMAGE` exception, and a damage claim's
  evidence lists the photos with their decisions. "Ask Claude for a suggestion" sends the photo through `kernel/ai.ts`
  (the proxy here) and records Claude's answer as `DAMAGE_SUGGESTED` (likely damage or not, a confidence and a short
  reason), shown as an AI suggestion; it only pre-fills the note, and nothing is raised until a person decides.
  Without Claude, or with AI off for any client, there is no suggestion: rules cannot see a photo.
- **Pickup photos** (#827): the same screen makes a pickup link (`create_pod_link(..., stage => 'pickup')`, stored
  in `pod_links.stage`) for a leg whose first milestone is the pickup. The phone asks for the photo of the goods as
  collected and the name and signature of the person handing over; the files are named `<capture>-pickup-…` in the
  same team folder. It records `POD_CAPTURED` with `stage: 'pickup'` and the `PICKED_UP` actual by the same rule,
  never `POD_UPLOADED` or the proof flag. The shipment shows each leg's pickup and delivery photos side by side,
  either can be judged for damage (with or without Claude's suggestion), and a damage claim's evidence lists both.
  Needs the `20261222130000_pickup_photos` migration.
- **One capture per link.** A retry of the same capture returns the stored record and writes nothing; a
  different capture is refused. Uploads never overwrite, and no upload URL is issued once the link is used.
- **Weak signal:** a capture is kept on the phone until the server has it and sent again when the phone is
  back online (checked again every 30 seconds) or the link is opened again; a refused one is kept, never
  deleted. It is sent with the time it was taken, not the time it arrives. A service worker (`public/pod-sw.js`,
  scope `/pod.html` only) keeps a copy of the page, and the delivery details are kept with the link, so a link
  opened once with signal opens again without it and says "Saved on this phone, sending when online" (#391).
  The page can be added to the home screen (`public/pod.webmanifest`); opened from there it uses the last link.
- **To make a link** from the app: issue #152 (artifact session). Until then a contributor can call
  `create_pod_link` with the Supabase client. `pnpm deploy:worker` deploys the `pod` function with the others.

### Webhooks to clients' systems

An admin adds a client's own https address in Sim & data → Client webhooks (#383, migration `…_webhooks`) and picks
what it receives: steps, arrival time changes, lateness raised and cleared, proof of delivery. Adding it is the
person's approval to send that client these facts (rule 4); delay notices in words still go through a person.

- **What is sent** comes from the client-safe copy (`client_events`) only. Steps and proof-of-delivery uploads are
  queued by a database trigger as they enter the copy; each worker run queues arrival changes (once the estimate moves
  by the mode's milestone grace: ocean 12 h, air 3 h, road 2 h; the first estimate seen is only remembered) and
  lateness (`ETA_DRIFT`, `MILESTONE_OVERDUE`, `CUSTOMS_DWELL`) as facts: kind, shipment, times, never the internal
  title or notes. Live workspace only. Each body is JSON: `{id, type, at, shipment: {id, ref, refs}, event}`.
- **Signing.** Header `x-4pl-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` with the secret shown
  once when the webhook is added; also `x-4pl-delivery` (the same id every retry, so a receiver can drop repeats) and
  `x-4pl-event`. The secret sits in `webhook_secrets`, which no signed-in person can read; the worker reads it with
  the service-role key.
- **Sending.** Every run sends what is due (20 per team at most), within the run's time. Redirects are not followed;
  only https on port 443 to a host name is called (no address literal, local or internal name, or Supabase host).
  Failed attempts wait 1 min, 5 min, 30 min, 2 h and 12 h, and a delivery is dropped after 6. After 10 failures in a
  row the webhook is paused, a `WEBHOOK_PAUSED` event goes in the log and admins see it in the bell; Resume starts
  it again and retries what failed in the last 7 days. The admin panel lists the last attempts.

### Carrier tracking

Each run also asks the ocean carriers' own Track & Trace APIs about open live ocean shipments, by container
number (or bill of lading), and records what they report as milestones (`server/carriers`, issue #95). All
of them speak DCSA Track & Trace 2.2, so it is one connector with a small entry per carrier
(`server/carriers/carriers.ts`). Each leg is asked roughly every two hours, at most 60 calls per team per run.

- An event is recorded only when it matches a planned milestone exactly: the carrier runs the leg, the event
  maps to the milestone (by `STD_CODE` in `kernel/ref.ts`), and it happened at that milestone's place. Planned
  times, empty containers, transshipment ports and unknown places are left out. An actual already recorded is
  never overwritten. The milestone's note says which carrier reported it.
- CMA CGM sends a vessel's arrival only as an actual or a planned time (`PLN`), never an estimate (#1252). For a
  carrier marked `plannedAsExpected` in `carriers.ts` (only CMA CGM), the latest planned arrival, by when the
  carrier gave it, is recorded as the expected arrival, and its note says it is the carrier's schedule and when it
  was given. An estimate or actual in the same answer wins over it, a recorded actual is never overwritten and our
  own planned time is not changed. Other carriers' planned times are still left out.
- A carrier is switched on by its key, as an Edge Function secret: `CARRIER_<SCAC>_KEY` (for example
  `CARRIER_MAEU_KEY`), plus `CARRIER_<SCAC>_SECRET` where the carrier issues an id and a secret (Hapag-Lloyd).
  CMA CGM's endpoint and `KeyId` header are confirmed (#95, 23 December); the others are unverified until each
  portal approves the account. Any of them can be overridden with `CARRIER_<SCAC>_URL` and `CARRIER_<SCAC>_HEADER`.
- Accounts: CMA CGM approved our access on 22 December and its key is set; Maersk's application is pending (as
  ceo-dashboards, ops@ceo-dashboards.com).
  Hapag-Lloyd and MSC need a customer or partner review. ONE, Evergreen, HMM, Yang Ming and ZIM go through
  each carrier.

The tests run the worker against the local Supabase and a stub of the Claude API (`pnpm test:backend`).
There is no hosted preview of the worker: the free plan allows two active projects. The local stack is its
preview.

### World news from GDELT

The worker also reads world news near the team's network from GDELT (https://www.gdeltproject.org/), through
its public BigQuery dataset (`server/gdelt`, issue #440). **Internal only**: nothing from it reaches the client
portal, tracking links or anything else a client sees (the portal reads an allowlisted copy of the log).

- **What it watches:** the places the team added, the ends of its lanes and the places and carriers on its open
  live shipments. Built-in sample places the team never uses are not watched in live.
- **In the sandbox** (#532), the same scan also watches the simulator's sample places and carriers, and writes the
  real matches into the team's sandbox, apart from live data. The news is real; only the list of places is sample
  data. This adds no bytes. `GDELT_SANDBOX=off` turns it off.
- **What it reads:** GDELT events (`gdelt-bq.gdeltv2.events_partitioned`) that are strikes, blockades, riots,
  protests or emergencies geocoded within 20 to 30 km of a watched place, and GKG articles
  (`gdelt-bq.gdeltv2.gkg_partitioned`) geocoded near a place or naming a carrier. It records the matches
  (`NEWS_SIGNAL`, at most 40 per team per scan), how many articles mentioned each place and carrier per day
  against all GDELT coverage that day (`NEWS_ATTENTION`, so a busy news day everywhere is not a spike), and
  each scan's window and bytes (`NEWS_SCAN`). `kernel/worldnews.ts` reads them back: attention spikes against a
  place's own baseline, stories grouped by rules, news tone per carrier. The Globe shows them as **World pulse**
  (#534): a marker and beam on each place in the news, its stories with their sources, and carrier tone; a switch
  turns the layer off. The Radar's **News to check** (#538) lists the stories at watched places; a person confirms or
  dismisses each, choosing what kind of disruption it is and how long a delay to assume. A confirmed story runs as a
  scenario in Twin → Stress test under "From the news", with that delay written out as the person's assumption, not
  a measurement. Claude can group the reports into stories first where AI is available; otherwise they are grouped
  by shared headline words.
- **What it costs:** BigQuery bills by columns read, not rows matched, so there is **one scan per run for every
  team**, on lean columns, every 6 hours. Each scan is dry-run first; it does not run if the estimate is over
  the per-scan cap or would take the month over its cap, and the real query carries `maximumBytesBilled`, so
  BigQuery refuses rather than bills more. A failed attempt is recorded too: it counts against the month and the
  next try waits 2 hours. Measured on 19 Dec 2026: a 6-hour window **billed 46 MB**, a 24-hour window 194 MB.
  BigQuery reads a day's partition whole, so a scan costs about 20 to 200 MB (most when it crosses midnight UTC),
  about 400 MB a day and 10 to 15 GB a month, against BigQuery's free 1 TiB a month.
- **Precision is rough so far:** the words that pick articles (fire, accident, storm) also catch crime and
  opinion pieces. Treat matches as leads, not confirmed disruptions, until the Claude grouping slice filters them.
- **Privacy:** places go to Google as positions rounded to about 11 km with opaque keys, and carrier names as
  patterns, all as query parameters. No team id, place name or client name is sent.
- **Switching it on** (the owner): create a Google Cloud service account in a project, give it the role
  **BigQuery Job User** on that project, make a JSON key, and set it as the Edge Function secret
  `GDELT_GCP_KEY`. Optional secrets: `GDELT_GCP_PROJECT` (the project billed, default the key's own),
  `GDELT_EVERY_HOURS` (default 6), `GDELT_MAX_GB_PER_SCAN` (default 2), `GDELT_MAX_GB_PER_MONTH` (default 200,
  never above 900). Without the key the scan is off and the run's reply says so. Then `pnpm deploy:worker`.
- **Trying it locally** with your own Google sign-in (writes nothing):
  `GDELT_TOKEN="$(gcloud auth print-access-token)" GDELT_PROJECT="$(gcloud config get-value project)" pnpm check gdeltlive`.

### Weather forecasts from Open-Meteo

The worker turns rain forecasts from Open-Meteo (https://open-meteo.com/) into weather warnings (`server/weather`,
`kernel/openmeteo.ts`, issue #425). They appear on the Radar under Weather warned ahead, on the lanes, in Twin →
Stress test and in the ops room exactly like warnings typed in or imported, marked as forecasts, not official
warnings, with "Weather data by Open-Meteo.com" linked beside them as its CC BY 4.0 licence asks.

- **Non-commercial use only.** The free plan (no key, no account) is for non-commercial use: under 10,000 calls a
  day (https://open-meteo.com/en/terms). The owner chose it while the business is not yet commercial. **Before any
  commercial use it must move to a paid plan or another source.** An admin can switch it off, or record that the team
  uses 4PL OS commercially, which stops it for that team; each change is an event (`WEATHER_FEED_SET`). The secret
  `OPEN_METEO=off` stops it for every team.
- **What it fetches:** the team's own places, both ends of every leg in flight, and points every ~100 km along road
  legs (straight line), one per 0.2 degree cell, at most 250 a fetch. Only those rounded coordinates are sent: no
  name, team or client. One fetch every 3 hours for all teams together, at most 2,000 locations a day, each counted
  as a call; each fetch is recorded in the team's log (`WEATHER_FEED_RUN`), which paces the next. A limit answer
  from Open-Meteo, or the daily cap, stops the pass with a note in the run's reply; it never fails the run.
- **From forecast to warning:** a day whose forecast rain reaches 64.5, 115.6 or 204.5 mm (IMD's heavy, very heavy
  and extremely heavy) becomes a yellow, orange or red heavy rain warning on a 30 km circle, for that day. An admin can
  change the thresholds. A later forecast updates the same warning; a point fetched again and now under the threshold
  has its warning withdrawn. Warnings typed in or imported are never touched.
- **When it is off or down,** warnings typed in or imported from a sheet keep working, and each warning says where it
  came from. The artifact has no worker, so there it never runs.
- **Needs a worker redeploy** to start (`pnpm deploy:worker`), and the migration `20261220050000_weather_feed.sql`
  (both new event types are admin-only).

### Python jobs' results (`pyjobs`)

The nightly Python jobs (`.github/workflows/python-jobs.yml`, #448) forecast weekly shipments per lane and client and
mine the milestone log, on simulated sandbox data. When the repository has the `PYJOBS_SECRET` Actions secret, the
workflow sends the checked results to the `pyjobs` Edge Function (`server/pyjobs`). The function needs the same
`PYJOBS_SECRET` in Supabase, runs every check in `kernel/pyjobs.ts` before writing anything, and writes the run as
sandbox events marked simulated (`PYJOB_FORECAST`, `PYJOB_RUN`) for the team in `PYJOBS_TEAM`, or the oldest team.
It is deployed with `verify_jwt` off, and the job secret is its guard. Analytics → Forecasts shows the latest
run beside the built-in forecast — each series' best Python model with its 80% range and held-out backtest
error, plus the process-mining report — labelled simulated and sandbox only, with an empty state until a run
arrives. The Python model never replaces the built-in one on its own.

## Ask the OS from an AI assistant (MCP connector)
The standalone app is also a remote MCP server at `/api/mcp` (#23; `server/mcp`, a Cloudflare Pages function), so a
signed-in person can ask Claude or another assistant about shipments without opening the app. Read-only tools:
- `find_shipment`: by reference, id, purchase order, place or client name.
- `list_exceptions`: open and acknowledged exceptions, most severe first (team members only).
- `forecast_delivery`: expected against planned delivery for one shipment, stated as a forecast.
- `client_week`: a client's last seven days by the app's own measures, with their ranges, and what is in transit.
Each call is read with the person's own Supabase access token, so row-level security applies. A client portal user
gets their own client's copy only, with no exceptions. Only the live workspace is read, and no answer includes prices,
costs or margin. A person on more than one team passes `team`.
Contributors and admins can also act (#412), through the same events a click writes, saved with their own token so
the database's rules apply too:
- `acknowledge_exception`, `assign_exception` (to "me" or a team member), `comment_on_exception`.
- `propose_ops_plan`: the ops room, by its rules and without Claude, for the disruption behind a shipment. Moves are
  ordered without a person only where an admin's limits and earned autonomy allow, exactly as in the app; every other
  move, and every client notice, waits for a person.
Viewers and client users are refused. Every acting call is logged as `AGENT_CALL`, with actor `agent:<user id>`, the
tool, its arguments and what came of it.
Sign-in uses Supabase Auth's OAuth 2.1 server (in beta, on every plan). An unsigned request gets `401` pointing to
`/.well-known/oauth-protected-resource`, which names the project's `/auth/v1` as where to sign in. Switching it on is
the owner's, in the Supabase dashboard:
1. Authentication → OAuth Server: enable the OAuth 2.1 server, turn on dynamic client registration, and set the
   authorization path to `/oauth-consent.html`. The Site URL (Authentication → URL Configuration) must be the app's
   address.
2. In the assistant, add a custom connector with the address `https://<the app>/api/mcp`.
The consent page (`oauth-consent.html`) shows which assistant is asking and sends the person back after they approve
or deny. They must be signed in to the app in the same browser. Until the OAuth server is on, a client that can
send a header (Claude Code, for example) can use a person's own access token.

## Analytics feed for BI tools

Power BI, Excel or a client's data warehouse can read a team's live figures as flat tables, with the same
definitions the app uses (the `feed` Edge Function, `server/feed`, `kernel/feed.ts`, issue #37). Nothing is
worked out a second way: delivered shipments become rows through `buildRows` and every value in the measures
table is that measure's own calculation from `kernel/metrics.ts`.

```
GET <SUPABASE_URL>/functions/v1/feed?team=<team id>&from=2026-11-01&to=2026-12-01
Authorization: Bearer <your Supabase access token, or a feed key>
```

- **Tables:** `shipments`, `legs`, `milestones`, `exceptions`, `costs`, `emissions`, `measures` (each measure
  for the whole period and per month delivered, with its range) and `definitions`. Add `table=shipments` for
  one table, and `format=csv` to download it as a file. Columns and their meaning come with the JSON.
- **Period and filters:** `from` and `to` are days (UTC midnight; `to` is not included) or ISO times, 90 days
  by default, at most two years. `client=` and `mode=` narrow a team feed as the app's filters do.
- **Who gets what.** Everything is read with the caller's own sign-in, so row-level security decides; the
  function holds no key but the public one. An admin gets every table, money included; another member gets
  them without costs, revenue or margin. A client portal user gets their own client's feed, worked out from
  the client-safe copy of the log: no money and no exceptions. A team member can see exactly what a client
  would get with `scope=client&client=<id>`.
- **Feed keys for a scheduled refresh** (#173). An access token lasts an hour, so Power BI's scheduled refresh
  uses a feed key instead: `Authorization: Bearer fk_…`, with no one signed in. An admin makes one per use with
  `create_feed_key(team, name, scope, client, days)`, which returns the key once; only its SHA-256 is stored.
  The scope is `team` (the feed as a viewer gets it), `team_money` (as an admin gets it) or `client` (one
  client's client-safe feed, as its portal user gets it). A team key of either kind can read the team's raw log
  as a viewer could, costs in the events included: the `team` feed leaves money out, the key does not. Give a
  team key only to someone you would add as a viewer; anyone outside the team gets a client key. A key lasts 1 to 730 days (365 by default), records when it was last used
  (`feed_keys_list(team)`) and stops working at once when revoked (`revoke_feed_key(id)`); a revoked, expired or
  unknown key gets 401. The function checks the key through security-definer database functions that return
  only what its scope allows, so it still holds no key but the public one. An admin makes, copies and revokes
  keys in **Sim & data → Feed keys for Power BI** (#191): the key is shown once, the list shows when each was last
  used, and the feed address is there to copy. The SQL editor still works, e.g.
  `select create_feed_key('<team id>', 'Power BI', 'team');`. In
  Power BI: Get data → Web → Advanced, the feed URL with `table=…&format=csv`, and an `Authorization` header
  of `Bearer fk_…`.
- **Live only.** Practice data from the sandbox never enters. Emissions are labelled as estimates, and the
  notes in `meta` say what may not be added together.
- **Matching the app:** the measures table gives each tile's value for the period and filters. A rate, a
  median or a ratio cannot be summed or averaged across months in a report; take it from the measures table.
  Months are grouped in UTC, the app in the viewer's time zone.
- **Deploy:** `pnpm build:worker && pnpm dlx supabase@3.6.0 functions deploy feed --use-api`. It needs only
  `SUPABASE_URL` and the publishable key, which Supabase gives every function.

## Cargo sensors

In sandbox tracker history, the first known sample upload containing each latest reading can be compared with that reading's timestamp; the elapsed time does not establish device health or cargo condition.

Trackers travelling with the goods (temperature, humidity, shock, light, door, position) post their readings to
the `sensors` Edge Function (`server/sensors`, `kernel/sensors.ts`, issue #186). They become `SENSOR_READINGS`
events on the live shipment the device is linked to; excursions against the limits raise exceptions, and the
readings go into a damage or shortage claim's evidence.

```
POST <SUPABASE_URL>/functions/v1/sensors
Authorization: Bearer sk_…
{ "deviceId": "TRK-0042", "provider": "acme",
  "readings": [ { "at": "2026-12-18T10:00:00Z", "tempC": 5.2, "humidityPct": 41, "shockG": 0.3,
                  "lux": 0, "door": "closed", "lat": 19.07, "lon": 72.88 } ] }
```

- **The format is our own.** Every field but `at` (an ISO time with its zone, or epoch milliseconds) is optional;
  out-of-range values are left out, not clipped; up to 2,880 readings and 1 MB a request. Readings denser than two
  per device per 10 minutes are thinned on arrival to the coolest and warmest of each window, carrying its highest
  shock, light and humidity and any door-open, so a long voyage's archive stays within the store's 1 MB a document. No tracker vendor's own
  format is read yet: a platform that cannot send this shape needs an adapter written from its documentation.
- **The key.** An admin makes the team's ingest key with `create_sensor_key(team, name)`, which returns it once
  (only its SHA-256 is stored); `sensor_keys_list(team)` shows when each was last used, `revoke_sensor_key(id)`
  stops it at once. Revoked or unknown keys get 401.
- **Which shipment.** A contributor links a device to a live shipment with `link_sensor(team, device, shipment)`
  (again to move it; `unlink_sensor` to stop). Readings from a device linked to nothing wait in the intake queue
  and are never put on a shipment by guesswork. Practice shipments cannot be linked.
- **Limits** are set per client or per shipment (`SENSOR_LIMITS_SET`; the shipment's own win): a temperature
  band, a humidity and a shock limit, light inside the unit, a door alarm while a leg is under way, and how many
  minutes temperature or humidity may stay outside before it counts (15 by default). With no limits nothing is
  an excursion. One exception per measure per leg (`SENSOR_TEMP`, `SENSOR_HUMIDITY`, `SENSOR_SHOCK`,
  `SENSOR_DOOR`), with the peak, the time outside and the device in its detail. The scheduled worker and alert
  links derive exceptions the same way, with the team's limits; no alert is sent for a sensor exception on its
  own yet.
- Readings never reach a client: the client-safe copy of the log does not include them. A resent upload is
  recorded once. Forty days at the densest rate kept fit in a shipment's archive (measured
  against the local database); compaction skips a shipment whose archive the store refuses, leaving its events in place.
- **Deploy:** `pnpm deploy:worker` deploys `sensors` with the others (its JWT check is off: the ingest key is the
  credential). The screens for readings and limits are built (#197: the shipment, Sim & data → cargo sensor limits
  by client, the claim). Linking a device and making ingest keys on screen are not built yet: use the functions above.

## Production basics

### Monitoring

The **Monitor** workflow (`.github/workflows/monitor.yml`, issues #108 and #488) checks about every 10 minutes
(when GitHub starts the scheduled run on time), through open endpoints that carry no team data:

- the page answers;
- the Claude proxy is on and had at most 5 failed calls in the last hour (`GET /api/ai?health=1`);
- the approve/reject function answers an unknown link with 404, which also proves it reaches the database;
- the worker ran in the last 45 minutes, its last run was fine, and it failed at most twice in 24 hours
  (once the repository variable `WORKER_SCHEDULED` is `true`).

- errors inside the page: at most 20 in the last hour (once the repository variable `PAGE_ERRORS` is `true`).

A failure fails the run, which GitHub emails to the owner, and opens an issue labelled `incident` (or comments
on the open one), so every session sees it. Running the workflow by hand with **force failure** checks that path;
that run is recorded as a test, not as downtime.

### Uptime record and status page

Every check is kept: one line per run, each part `up`, `down` or not checked, in `checks/<YYYY-MM>.jsonl` on the
`status-data` branch (never `main`). `scripts/status-page.mjs` turns that record and the `incident` issues into a
static page: the current state, the last 90 days per part (the app, the Claude proxy, approve and reject links, the
scheduled worker), availability by month, and incidents, showing only the lines the Monitor wrote. A part's
availability is the share of its checks that passed; a check GitHub did not run counts neither way. **The target is
99.9% a month, about 43 minutes down.** Announced maintenance and problems in a customer's own network are not
counted. The page is published to GitHub Pages from the same workflow once the repository variable `STATUS_PAGE` is
`true`; the owner turns on Pages first, with GitHub Actions as its source.

**Errors inside the page.** The standalone build with a backend sends each caught error (uncaught errors, rejected
promises, a screen that stops) to the `errors` Edge Function (`server/errors`, `src/kernel/errorreport.ts`): at most
five a page load, each message once. The function keeps the kind, a message with links, addresses, ids, numbers and
keys removed, the build and the screen, in `page_errors`, which nobody but the function reads. It keeps no person or
team, and a sender's address is kept only as a hash for the rate limit (five a minute each, 500 an hour in all),
blanked after an hour. Rows go after 90 days. `GET` on it gives the Monitor the counts. The Claude artifact sends
nothing. It needs the `…_page_errors.sql` migration and `pnpm deploy:worker`, then `PAGE_ERRORS=true`.

### Item custody records

Build a snapshot from a shipment’s Documents tab. The client copy contains only selected fields and link references. It omits internal notes, prices, private file paths, identities of recipients and device identifiers. The PDF carries the record digest. To verify the underlying record, use the client JSON and the separate **internal** auditor JSON with Node 18 or later.

```sh
node tools/verify-log.mjs custody-audit.json custody.json
```

Compare the printed audit digest with the one received separately. The verifier checks the shipment links, seals and exact client copy. A seal covers only its events. Linked orders, client settings and estimated emissions are context, not sealed shipment facts. The PDF is a readable rendition, not a signed file. The local mapping in `kernel/custody.ts` makes no compliance claim. The [European Commission’s textile guidance](https://single-market-economy.ec.europa.eu/single-market/digital-product-passport/textile-apparel_en) leaves final apparel fields to delegated acts and technical specifications. Portal download is separate (#427).

### The log for an auditor

`logExport(team, shipments)` in `kernel/chain.ts` puts every shipment's chained history and seals in one file,
with a digest of it all. **Send the digest separately from the file** (in the email or ticket): the file only
proves itself consistent, and the digest is what shows it is the file you sent. The auditor runs, with only
Node 18:

```bash
node tools/verify-log.mjs export.json
```

The script uses none of the app's code and spells out every rule it checks. It names the first link that no
longer matches, catches a changed event whose links alone were recomputed (the seal still holds the old ones),
and reports events recorded after their shipment's latest seal. What the seals protect is the log in the store:
a change made there after sealing shows. They travel in the same file, so whoever changes the file after export
can rewrite them too; that, and a removed shipment, show only as a digest different from the one you were sent.

### Personal data kept only as long as needed

Driver phone numbers, the receiver's name and signature, the phone's location at delivery, delivery photos and cargo
sensor readings are kept for a period per kind that an admin sets on the history-integrity screen (`RETENTION_SET`;
starting values 90 days for phones and locations, 365 for the rest: this product's defaults, not legal advice). On
each run the scheduled worker (`server/privacy`, issue #392) removes what is older, in the event documents and in the
archive: photos and signatures are deleted from the private bucket, and each field is replaced by a salted SHA-256
commitment, so the tamper-evident history still verifies, with `tools/verify-log.mjs` too, and the export lists
which events were purged. A seal made before this change is renewed first; a history already broken is purged but
never sealed over. Each run that removes anything records the kinds and how many (`PERSONAL_DATA_PURGED`), never the
data. `PURGE=off` as an Edge Function secret stops it. It needs the `…_personal_data_retention.sql` migration and
`pnpm deploy:worker` (and the pod function, whose captures now carry a random nonce).

### A receipt anyone can check

**Receipt**, on an agent's proposal, an ops room move or a Carrier desk booking, saves one file about it. Send its digest separately,
as for the log above. Whoever gets it runs, with only Node 18:

```bash
node tools/verify-receipt.mjs receipt.json <digest>
```

The script uses none of the app's code. It checks that no line was changed, moved, added or dropped, that a shipment's records
match its sealed history, and that the lines agree with each other: work done alone had earned it, was inside the limits and
had no fault found, and other work had a person's approval first. It names the line that fails.

For a booking or a move it works every limit out again from the other lines, and names the one that was passed.

A client's copy leaves whole lines out and says why, so it has the same digest as the full copy. A receipt does not prove that
the facts were true, that nothing was left unsaid, that the decision was good, or who made the file: no server key signs it yet.
The agents' own records are in no sealed history, so only the digest covers those lines.

### Backups and restore

The free plan has no downloadable backups or point-in-time recovery, and the project stays on the free plan, so
the database keeps its own history (`…_backups.sql`, issue #108). **It protects against bad edits, not against
losing the project:** the history lives in the same database, and files in Storage (POD photos, EDI files) are
not covered.

- **What is kept:** every insert, change and deletion to a team's documents (`docs`: the event log, staging,
  telemetry, archive), its members (`memberships`) and its client users (`client_members`), with the row as it
  was, for 30 days (a daily `pg_cron` job, `backup-purge`, drops older history). It sits in the `backup`
  schema, which the API does not serve, so no signed-in user can read it.
- **Restoring** a team to a moment, from the SQL editor or with the service key (signed-in users cannot):

  ```sql
  select * from public.backup_restore('<team id>', '2026-12-17 09:00+00');        -- dry run: what it would undo
  select * from public.backup_restore('<team id>', '2026-12-17 09:00+00', true);  -- do it
  ```

  It undoes every change after that moment, newest first. The restore is recorded like any change, so it can
  itself be undone the same way. A deleted team cannot be restored this way (its row is gone); a deleted user's
  membership is skipped and reported. The client copy (#106) is add-only, so documents removed by a restore
  stay in it until `rebuild_client_events` is run on a fresh copy.
- **Rehearsed** by `tests/backend/backup.test.ts`: damage, dry run, restore to the exact earlier state (the
  projected shipments included), undo of the restore, and no access for signed-in users.
- **A copy outside the project** is not set up: the owner's choice (#108).

## Where things are

- `src/kernel/` – the engine: events, projections, rules, simulator, radar, twin, agents, carbon, evolution
- `src/ui/` – the apps on top
- `server/`, `functions/`, `supabase/` – the standalone form's backend: the Claude proxy, the scheduled worker, EDI, alerts, carrier tracking, the analytics feed, and the database schema with its row-level security
- `tools/` – things that run on their own, such as the log and receipt verifiers
- `tests/logic/` – checks of the engine (unit tests and diagnostics); `tests/browser/` – Playwright tests and walk-throughs of the bundle
- `.github/workflows/ci.yml` – the checks that gate `main`
- GitHub Issues – the backlog, labelled `artifact`, `code` or `third builder` for the session that builds each item
- `docs/STATUS.md` – read first: what changed that others depend on; `docs/BACKLOG.md` – what gets built where
- `docs/` – architecture, spec, roadmap, changelog
- `docs/changes/`, `docs/status.d/` – each pull request's changelog and STATUS notes, one file each, folded into `docs/CHANGELOG.md` and `docs/STATUS.md` by `pnpm changes:collect` at publish time
- `CLAUDE.md` – instructions for Claude Code and Claude sessions working on this repo

## Licence

Apache License 2.0, copyright 2026 Rohan Kamalia. See `LICENSE` and `NOTICE`.
