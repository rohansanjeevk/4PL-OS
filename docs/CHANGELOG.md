# Changelog
Published artifact version: `1797751718-002b` (with #460). 
Newest first. Detail for each slice is in the technical spec's "built as" sections.

## Feed health opens with an operator summary (#2293)

Published artifact version: `1798885102-9004`.

Feed health now opens with a summary line over every recorded feed: how many are arriving as usual, how many are to check split by the problem raised (gone quiet, format changed, refusing more than usual, failing) with how long the longest-standing problem has been open, how many a person set aside, how many are not known because their arrivals are not logged, and how many are in another state. The figure is `feedHealthSummary` in `kernel/metrics.ts` beside the other operator summaries, with its catalogue definition. Practice feeds in the sandbox are simulated and the line is labelled so. Nothing is inferred about a feed that is not known, and the summary changes no feed, confirms no mapping and sets nothing aside.

## A file that did not load can be asked for again (#2205)

With the connection gone, several buttons that make or open an Excel file did nothing and said nothing. They now say "The Excel file
could not be made. Check your connection and press it again.": the spreadsheet importer's blank template, export and sample file, the
sample sheet and sample invoice under Parcels, the carrier review pack, the emissions questionnaire, and the blank sheets on `/check`.
Where a person brings a workbook of their own, the page names its Excel reader and no longer blames the file, and the sales history and
the freight budget, which said nothing at all, say when a file can't be read.

In the artifact, one failed load used to stay failed until the page was reloaded, for every part that loads on demand. A small step
after the build (`scripts/retry-loads.mjs`) lets each be asked for again. A screen whose file did not arrive now offers "Try again"
beside "Reload", in both versions.

## Carrier outreach summary (#2290)

Chase carriers opens with an operator summary of recorded chases: waiting for a person with the oldest wait, approved but not sent, sent (how many went alone, and the median draft to send with its range and count when enough are sent for a range) and dismissed; the summary line is labelled (simulated) in the sandbox. The figure is outreachSummary in kernel/metrics.ts with its catalogue definition. Practice chases are simulated and counted as recorded; the summary sends and approves nothing, and clients are never contacted from here.

## Practice orders sharing stock (#2288)

The sandbox outbound warning names the simulated orders that still need the shared item, alphabetically rather than by priority. It reserves nothing.

## Cargo sensors: operator summary across shipments (#2285)

The cargo sensor limits screen now summarises recorded readings across shipments: how many shipments and trackers they cover, how many shipments are judged against limits, how many have readings but no limits (so nothing on them is judged), and how many excursions the limits raise. The figure is defined in kernel/metrics.ts as sensorSummary. Practice readings in the sandbox are simulated and counted as recorded; no outage or device health is inferred from gaps between readings.

## Shared practice pick stock (#2283)

In the sandbox outbound view, internal 4PL operators can see when multiple simulated pick lists need more pallets of an item than are stored for the same practice customer. The comparison reserves nothing and chooses no pick order.

## Checker look: what the look adds over the rules (#1448)

The stand-in measurement of Claude's look now also reports what the look adds over the rules alone — planted cases caught only by the look, and in-order cases alarmed only by the look, each with its 95% range — since that gain, against cost and false alarms, is what a live round has to justify. The report line carries the source label (stand-in or live) like every other score line, so an excerpt cannot be quoted as live. No live calls are made and `checker.ts` is untouched; the live round stays for the owner or a session with a key.

## Saving never waits for a file (#2263)

- The two checks made on every save, the Live price and the dispute credit, come with the page again. They had been loading at the moment of the save, so a dropped connection could stop it. They add about 4 KB to the first screen.
- The checks that only some saves need, such as a counter-offer's, still load on demand. If one cannot load, the save is refused in plain words and nothing is written.

## Simulated milestone timing review (#2266)

Sandbox shipment journeys flag possible reversals among comparable reported times within the same leg, with a separate made-up example. Missing reports are not inferred.

## Checker look: false alarms by in-order kind, every score labelled (#1448)

The stand-in measurement of Claude's look now splits false alarms by in-order kind — untouched proposals and in-order changes separately, rules alone, look alone and both together, each with its 95% range — instead of one lumped rate. The report also labels its source on every score line, not only its first line, so an excerpt of a stand-in score cannot be quoted as a live one. No live calls are made and `checker.ts` is untouched; the live round stays for the owner or a session with a key.

## Ask for a screen: money words win over cargo loss (#1411)

The cargo-loss rule runs before margin, so “which shipments are loss making” and “shipments that made a loss” were sent to open exceptions. Money words now win even beside “shipments”: loss making, made/make/makes/making a loss and losing money show margin, while “shipments with loss”, “cargo loss” and the other cargo-loss phrasings still show the open exceptions, and “claims for cargo loss” still opens claims.

## Ask for a screen: cargo loss shows exceptions, money loss shows margin (#1411)

“Shipments with loss”, “cargo loss”, “lost cargo”, “missing goods”, “stolen freight”, “loss and damage” and shortage reports were caught by the new “loss” margin word and shown margin figures; they now show the open exceptions, as damage already did. Money loss is unchanged: “loss making lanes”, “our losses by lane” and “loss per shipment” still show margin, and “claims for cargo loss” still opens claims.

## Ask for a screen: everyday words that got the wrong page (#1411)

“Temperature problems” was declined as weather; it now shows the open exceptions, as a temperature excursion already did, while asking the temperature itself is still declined. “Greenest client” charted emissions by mode; it now charts by client. “Busiest lane”, “which client ships the most” and “who sends us the most freight” were answered with punctuality (and “ships” was read as the ocean); they now count shipments by the kind named. “Loss making lanes” was declined; it now shows margin by lane. “Average delay” and “how late are we usually” listed late shipments; they now show the delay figure.

## Ask for a screen: attention, worry, and telling a client (#1411)

“What needs attention” and “what should I worry about” now get the triage page (decisions and open exceptions) instead of being declined. “Tell Velo about the delay”, “update Northwind” and “warn Kestrel” reach the lean what-to-tell page from the previous slice instead of being read as an instruction to act; “send Kestrel an apology” is still declined, and telling the client stays a person’s decision on the updates screen.

## Ask for a screen: what there is to tell a client (#1411)

“Anything I should tell Aurum about” now gets the lean page it asks for — the client headline, their late and at-risk shipments, their open exceptions and the updates screen where a person decides — instead of the whole client picture with figures and a chart. That was the one known miss left in the later scored set; all ten now give the right page. The page still cannot act: telling the client stays a person’s decision on the updates screen.

## Practice EDI: preview synthetic EDIFACT IFTSAI forwarding schedule sample in the panel (#1803)

The Practice EDI panel previews the synthetic IFTSAI sample for review only, Part of #552. The candidate is validated and discarded; nothing is recorded and no schedule or booking is recorded.

## Morning round: the five jobs walk on a phone (#1470)

The morning-round browser test now walks all five jobs at 390px in light and dark — take the worst exception, reach a plan's cost and Approve button, find a shipment by number, open the record-delivery form and tick its proof, and read what is holding a client's billing — with no sideways scroll at any step. Nothing on screen changes in this slice; the before/after measurements remain for the closing pass on #1470.

## Morning round: delivery proof and client billing fit a phone (#1470)

On a phone, the shipment drawer's controls — including recording a delivery and its proof — and Client billing's controls are now at least 44px high, in light and dark. The milestone table and Client billing's delivered-not-yet-billed, by-client, delivered-shipments and client-invoice tables become a list of cards instead of scrolling sideways; each card keeps its column names. Desk widths are unchanged, figures are unchanged, and approving a client invoice is still a person's action exactly as before.

## Overdue work in a process flow is a triangle, not only red (#1556)

In Processes, opening a card's flow now draws overdue items as red triangles in the WebGPU, WebGL and 2D drawings, and the legend shows the same triangle. Items waiting on a decision stay amber circles, so the two can be told apart without seeing red against amber. The counts, motion, stage buttons and table are unchanged.

## A write whose check cannot load fails plainly and writes nothing (#2123)

Some checks inside `put()` load on demand so they stay off the `/?try` first screen: the taught-routine guard, the Carrier desk's counter-offers, the Live made-up-price guard, the dispute-credit guard and the agents' duty modules. They still load before the checks and before anything is held, so no check is skipped. But if one of those files could not load — the connection has gone, or a tab was left open over a new version — the write failed with the browser's own module error, and approving a plan in the ops room showed nothing at all: the button simply became pressable again.

Those loads now stop the write with a plain message ("That could not be saved: part of the app did not load, so nothing was written. Check your connection, reload the page, and try again."), thrown before any check runs and before anything is held or written, and the ops room shows that message beside the Approve button. A guard that does load still refuses exactly as before; only a load failure is turned into the plain message. A browser test blocks the guard files, reloads, presses Approve, and checks the message shows, the plan still awaits a decision, and the stored log is unchanged.

## Stalled practice samples (#2262)

A sandbox Connect your data sample that takes too long now exits loading with a plain retry instruction. A later completion cannot replace the timeout result.

## Late deliveries: three headings read less strictly (#2206)

A column such as "E-way Bill Cancelled" is about the paper, so a "Yes" in it no longer leaves the shipment out. "Promise Date at
Booking" is taken as the promised date, and "Shipped Goods Received On" as the delivery date, without a question. Every other heading
that was held still is.

## Practice sample load errors (#2259)

Connect your data now explains when an on-demand sandbox system sample could not load and tells the user how to retry, without presenting stale candidates or refusals.

## Re-planning judging stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported the re-planning check from `kernel/replan.ts`, and process status imported its projection, dragging the plan judging, the proposal building and the approval steps into the `/?try` first download although only the Re-planning screen shows them and the kernel reads them when a check runs. The thresholds, the proposal types, the event type and family, the decided queue filter, the projection, the open-plan groups with their fingerprints and the no-repeat check moved unchanged to the light seam `kernel/replanseam.ts`; the kernel and process status read them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, the kernel loads `replan.ts` on demand inside its check, and `replan.ts` keeps the judging, the proposal building and the approval steps and re-exports everything moved so its screens and tests are unchanged. No figure, event or timing rule changes: a proposal is still raised once per group and fingerprint, nothing changes until a person approves, and approving still records the same trips through the existing commands.

## Duplicate consignment practice (#2255)

The sandbox shows why two invented ULIP-style status rows with the same consignment reference are refused. No candidate is selected or posted.

## Lane-tender ranking stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported the tender projection, the award checks and the rate cards from `kernel/rfq.ts`, and spot and tender analysis imported the counter limits from it, dragging the bid ranking, the carrier performance, the practice bids and the sheet reader into the `/?try` first download although only the tender screens show them. The tender types, the counter limits, the event type and family, the queue filter, the projection, the award checks and the rate cards an approved award publishes moved unchanged to the light seam `kernel/rfqseam.ts`; the kernel, spot and tender analysis read them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, and `rfq.ts` keeps the ranking, the carrier performance, the lanes worth tendering, the practice bids, the sheet reader and the tender calendar and re-exports everything moved so its screens and tests are unchanged. No figure, event or timing rule changes: a person still approves the award, the same checks refuse an award whose shares, capacity or bids do not fit, and approving still publishes the same rate cards.

## Weather matching stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `projectWeather` and `warningErrors` from `kernel/weather.ts`, and continuous re-planning imported the covered places and road-delay share from it, dragging the lane and shipment matching, the twin scenario and the sheet readers into the `/?try` first download although only the Weather and stress screens show them. The warning types, labels, event type and family, the checks, the projection, the places a warning covers and the road delay it is assumed to add moved unchanged to the light seam `kernel/weatherseam.ts`; the kernel and re-planning read them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, and `weather.ts` keeps the matching, the view, the stress scenario, the sheet readers and the practice warning and re-exports everything moved so its screens and tests are unchanged. No figure, event or timing rule changes: the same warnings are on record, a warning with errors is still refused, and the delay a warning is assumed to add is still the stated assumption defined beside the figures in `metrics.ts`.

## Invented ULIP-style practice in the readers panel (#2252)

The sandbox practice readers show a made-up consignment status candidate and why an unmatched reference is refused. The shape is not a ULIP specification, and nothing is posted.

## Shared-load pooling stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `clientShare`, `projectSharedLoads`, `sharedBooking` and `stepErrors` from `kernel/sharedloads.ts`, dragging the pool finder, pricing and carrier offers into the `/?try` first download although only the shared-loads screen shows them. The split rule, pool types, the event type and family, the approved-pool projection, the step check, the bill split, the booking and what one client sees moved unchanged to the light seam `kernel/sharedloadseam.ts`; the kernel reads them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, and `sharedloads.ts` keeps the goods rules, finder, pricing, approval check and carrier offers and re-exports everything moved so its screens and tests are unchanged. No figure, event or timing rule changes: the same pools are projected, a person still approves a pool before anything is offered or booked, the bill still splits by the rule frozen on approval, and what a client sees still holds only its own orders, share and saving, never another client's name, goods or figures and no cost or price.

## ONDC practice milestone conflicts (#2230)

The sandbox status batch flags differing simulated times or locations for the same milestone and shows the alternatives for review. It does not select or post one.

## Stock suggestions stay off the first screen (#2123)

`kernel/kernel.tsx` statically imported `projectInventory` from `kernel/inventory.ts`, dragging the move/order suggestions, the approval check, the sample stock and the shipment-impact walk into the `/?try` first download although only the stock screens show them. The stock types, the event family, `runOut`/`shortBy` and the position projection moved unchanged to the light seam `kernel/inventoryseam.ts` (only edits: `pkey` and `TARGET_COVER_DEFAULT` exported for the suggestion and sample code); the kernel reads them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, and `inventory.ts` re-exports them so its screens and tests are unchanged. No figure, event or timing rule changes: the same positions, cover and days-to-run-out are projected, and a person still approves each suggested move or order before anything is recorded.

## Supplier concentration stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported the supplier map projection and the lines-at-risk walk from `kernel/suppliers.ts`, dragging the concentration list, the sample supplier map and the supplier sheet reader into the `/?try` first download although only the Supplier risk screens show them. The supplier types, the checks, the projection, the walk down the links, the disruption risk and its exception hits and the supplier event family moved unchanged to the light seam `kernel/supplyseam.ts`; the kernel reads them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, and `suppliers.ts` re-exports them so its screens and tests are unchanged. No figure, event or timing rule changes: the same lines are at risk and the same SUPPLIER_RISK exception opens.

## The document reader stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `docHits` and `projectDocs` from `kernel/docs.ts`, dragging the rule-based document reader, the Claude reading prompt and the sample document into the `/?try` first download although they only run when a paper is attached. The document types, the field labels, the projection of attached papers, their comparison with the booking and the document event family moved unchanged to the light seam `kernel/docseam.ts`; the kernel reads them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, and `docs.ts` re-exports them so its screens and tests are unchanged. No figure, event or timing rule changes: the same differences are found and the same DOC_MISMATCH exception opens.

## Learned ETA training stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `predict` and `projectLearned` from `kernel/learneta.ts`, dragging the delivery replay, ridge-regression training and final-set check into the `/?try` first download although only the learned-ETA screen runs them. The feature vector, the live prediction, the check projection and the learned-ETA event family moved unchanged to the light seam `kernel/learnedseam.ts`; the kernel reads them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, and `learneta.ts` re-exports them so its screens and tests are unchanged. No figure, event or timing rule changes: a live prediction is still the same correction from the same model, and adoption still requires the same check.

## Client contracts stay off the first screen (#2123)

`kernel/kernel.tsx` statically imported `projectContracts` from `kernel/clientcontract.ts`, dragging the penalty, credit-note, renewal and review wording into the `/?try` first download although only the contract screens show them. The contract terms, the contract-in-force projection, its target and penalty-clause feed, and the contract event family moved unchanged to the light seam `kernel/contractseam.ts`; the kernel reads them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, and `clientcontract.ts` re-exports them so its screens and tests are unchanged. No figure, event or timing rule changes.

## The client notices stay off the first screen (#2123)

`kernel/kernel.tsx` statically imported `projectNotices` from `kernel/client.ts`, dragging the client tracking view, delay notices and weekly summary into the `/?try` first download although only the client screens show them. The notice event type, its security-pack family, `NoticeRecord` and the `projectNotices` projection moved unchanged to the light seam `kernel/noticeseam.ts`; the kernel reads them there, `securitypack.ts` and `types.ts` name the seam in their alphabetical places, and `client.ts` re-exports them so its screens and tests are unchanged. No figure, event or timing rule changes.

## The dispute-credit guard stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `guardCredits` from `kernel/credit.ts`, dragging the dispute-credit guard into the `/?try` first download although it only acts when a write is checked. The kernel now loads `credit.ts` on demand inside `put`, beside the other loads and before the first check, on every write, so nothing is awaited between the checks and `held` and every settlement is still checked exactly as now, in the same place and order, before it is written. `credit.ts` itself is untouched; no figure, event or timing rule changes.

## The Live price guard stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `guardLivePrices` from `kernel/liveprice.ts`, dragging the Live made-up-price guard into the `/?try` first download although it is only read when a write is checked. The kernel now loads `liveprice.ts` on demand inside `put`, beside the other loads and before the first check, on every write, so nothing is awaited between the checks and `held` and the guard still runs on every write exactly as now, in the same place and order, before the write lands. No figure, event or timing rule changes.

## Team plan limits stay off the first screen (#2123)

The plan limits module now loads on demand when a live shipment or invoice import is created, instead of downloading with the first screen. The limit check itself is unchanged and still runs before anything is written.

## Prediction keeping stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported the prediction-keeping helpers from `kernel/predkeep.ts`, although the kernel only reads them in the effect that writes each prediction and first invoice judgement once the page is ready. That effect now loads `predkeep.ts` on demand, so it arrives after first paint instead of downloading with `/?try`. No figure, event or timing rule changes: the time is still taken when the effect starts, before anything loads, deterministic ids still make a repeat harmless, and a stale effect writes nothing.

## The month-end forecast stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `projectForecasts` from `kernel/monthend.ts`, and the SLA budget imported `monthOf` from it, dragging the month-end simulation into the `/?try` first download although only the month-end screen shows it. The kept-forecast projection, `monthOf`, the `Band` type and the forecast event family moved unchanged to the light seam `kernel/forecastseam.ts`; the kernel and SLA budget read them there, and `monthend.ts` re-exports them so its screens and tests are unchanged. No figure, event or timing rule changes.

## The e-way bill check stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `checkEway` and `ewayDigits` from `kernel/eway.ts`, although the kernel only reads them when an e-way bill is recorded. `recordEway` now loads `eway.ts` on demand, so the check arrives with that action instead of downloading with `/?try`. No figure, event or timing rule changes: the time is still taken when the action starts, before anything loads, and the same leg is checked at that time before the event is written through the usual `put` guards.

## The compaction plan stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `compactionPlan`, `fitDoc` and `removable` from `kernel/compaction.ts`, although the plan is only read when an admin compacts finished shipments. `fitDoc`, which the kernel reads on every write, moved word for word to the light seam `kernel/docfit.ts` (re-exported from `compaction.ts`, so its tests are unchanged), and `compact()` now loads `compaction.ts` on demand, so the plan arrives with the admin action instead of downloading with `/?try`. No figure, event or timing rule changes: the plan is still made from the same snapshot at the time taken when the action starts, before anything loads, and every write still splits through the same `fitDoc` with nothing awaited between the `put` checks and `held`.

## Payment runs stay off the first screen (#2123)

`kernel/kernel.tsx` statically imported `projectPay` from `kernel/payables.ts`, although the kernel only reads the payment runs when practice findings are seeded in the sandbox. It now loads the module on demand inside `addPracticeFindings`, beside the findings load and before any event is built or written, so payables arrive with the payables screens instead of downloading with `/?try`. No figure, event or timing rule changes: the same runs are read from the same projection at the same time `t` taken when the action starts, and the write still goes through every `put` guard with nothing awaited between the checks and `held` — the load is in the action, before `putBatch` is called, not inside `put()`.

## Goods returns stay off the first screen (#2123)

`kernel/kernel.tsx` statically imported `invoiceLines` and `projectGoodsReturns` from `kernel/returns.ts`, although the kernel only reads them when a client invoice is drafted. It now loads the module on demand inside `draftClientInvoice`, before the invoice event is built or written, so returns arrive with the Returns screen instead of downloading with `/?try`. No figure, event or timing rule changes: the same return lines are read from the same projection and billed on the invoice as before, and the write still goes through every `put` guard with nothing awaited between the checks and `held`.

## The Carrier desk's counter-offers stay off the first screen (#2123)

`kernel/kernel.tsx` statically imported the negotiation actions and gate from `kernel/negotiation.ts`, although the kernel only reads them when a negotiation step is written. `isNegotiationEvent` moved unchanged to `kernel/negotiationseam.ts`, which the kernel reads on every write; `negotiation.ts` re-exports it so its screens and tests are unchanged, and the kernel loads the module on demand inside `put` (before the first guard runs) and inside its negotiation actions. No figure, event or timing rule changes: every negotiation event is still checked by `guardNegotiation` exactly as now, in the same order, before it is written, with nothing awaited between the guards and `held`.

## The Academy lesson engine stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `planLessonStart` from `kernel/academy.ts`, although the kernel only reads it when a lesson starts. Lesson progress (`projectLessons`, `nextAttempt` and their types) moved unchanged to `kernel/lessonprogress.ts`, which the kernel reads on every screen; `academy.ts` re-exports them so its screens and tests are unchanged, and `startLesson` now loads the engine on demand. No figure, event or timing rule changes: the attempt number and the start time are still taken when the action starts, before anything loads.

## The tamper-evident chain stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `makeSeal` from `kernel/chain.ts`, although the kernel only reads it when sealing shipment histories. That action now loads the module on demand, so the SHA-256 chain and its verification arrive with the screens and actions that need them instead of downloading with `/?try`. No figure, event or timing rule changes: the seal time is still taken when the action starts, before anything loads.

## The practice recoveries stay off the first screen (#2123)

`kernel/kernel.tsx` statically imported `practiceRecoveries` and `projectRecoveries` from `kernel/recovery.ts`, although the kernel only reads them when seeding practice recovery cases in the sandbox. That action now loads the module on demand, so the recovery ledger arrives with the screens and actions that need it instead of downloading with `/?try`. No figure, event or timing rule changes: the live workspace still refuses with the same error before anything loads, and the workspace is checked again after the load.

## Intake stays off the first screen (#2123)

`kernel/kernel.tsx` statically imported `postingDocs` and `toEvents` from `kernel/intake.ts`, `kernel/audit.ts` imported `buildIndex` from it and `kernel/eway.ts` imported `zonedToUtc`, dragging the whole intake module into the `/?try` first download although intake is only shown on the intake screens and read when a staged item is posted. `buildIndex` (with the `norm` it shares with intake's `resolve`) moved unchanged to `kernel/intakeindex.ts` and `zonedToUtc` to `kernel/zonedtime.ts`; audit and e-way import from there, intake re-exports both, and the kernel loads intake on demand inside `postStaging`. No figure, event or timing rule changes.

## ONDC status batch practice (#2227)

The sandbox previews a bounded batch of invented status callbacks, omitting exact repeated candidates and showing refusal reasons. Nothing is posted or sent.

## The sample driver photos stay off the first screen (#2123)

`kernel/kernel.tsx` statically imported `isSamplePhoto`, `samplePhotoBlob` and `samplePhotoEvents` from `kernel/samplephotos.ts`, although sample photos are only attached to a practice shipment in the sandbox or read back for a damage suggestion. Both actions now load the module on demand, so it and the `podlink.ts` and `privacy.ts` modules only it pulled in arrive with the screens and actions that need them. No figure, event or timing rule changes: attaching still refuses outside the sandbox, and the workspace is rechecked after the load.

## The practice seeding stays off the first screen (#2123)

`kernel/kernel.tsx` imported `sampleSeed` from `kernel/samplecards.ts`, `practicePrices` from `kernel/mlratepractice.ts` and `practiceHandling` from `kernel/knowhowpractice.ts`, although all three only seed practice data in the sandbox, so they downloaded with the first screen. The seeding actions and effect now load them on demand, rechecking the workspace after the load; nothing else changes.

## Simulated spot bids and the recorded ceiling (#2221)

Internal 4PL operators in the sandbox can count current simulated sample bids at or below the recorded ceiling. The count does not establish award eligibility or a market rate.

## Simulated spot bid range (#2220)

The sandbox's internal 4PL spot pool shows the range of current simulated sample bids, without treating it as a market rate or award recommendation.

## The practice papers stay off the first screen (#2123)

`kernel/kernel.tsx` imported `paperEvents` and `papersFor` from `kernel/practicepapers.ts` and `answersDue` from `kernel/practicereplies.ts`, although only the sandbox simulator writes practice papers and only the sandbox answers requests for them, so both modules downloaded with the first screen. The simulator actions and the answers effect now load them on demand; nothing else changes.

## Practice duty-financing full-fee comparison (#2197)

The sandbox shows a simple annualised percentage of the full quoted practice fee, including any flat charge in that fee. It is practice arithmetic, not APR or a loan.

## The past-action precedents stay off the first screen (#2123)

`kernel/kernel.tsx` imported only `practiceHistory` from `kernel/precedent.ts`, for the two sandbox seeding actions, so the whole past-action ranking module downloaded with the first screen although only the precedents and agents screens show it. Both actions now load `precedent.ts` on demand; nothing else changes.

## Practice duty-financing total (#2196)

The sandbox financing example shows the illustrative amount plus its full fee, using the recorded terms for a request. It does not create an obligation or payment.

## The road routing stays off the first screen (#2123)

`CLASS_NAMES` moved unchanged to the light seam `kernel/roadclasses.ts`: `kernel/roadtime.ts`, which the kernel loads for every trip estimate, imported only those four class names from `kernel/roads.ts` and so downloaded the whole routing and decoding module with the first screen. `roads.ts` re-exports the names, so the map and trip screens and their tests are unchanged.

## The network panel stays off the first screen (#2123)

`sources.network` now loads `kernel/panel.ts` on demand instead of importing it statically: only the radar, Globe and Twin read the simulated wider-network panel, and the kernel asks for it on a timer after the first paint. A reset that arrives before the panel has loaded is remembered and applied when it does, so a world change still re-simulates every journey.

## Landed cost stays off the first screen (#2123)

The duty-table types and sandbox sample table moved unchanged to `kernel/dutytable.ts`; sources reads that light seam, and `landed.ts` re-exports them. The landed-cost projection now arrives with its screens instead of the `/?try` first download.

## Trade compliance stays off the first screen (#2123)

The denied-party sample, country-code reader and clearance event family moved unchanged to `kernel/deniedlist.ts`; sources, customs readiness and the security pack read that light seam, and `compliance.ts` re-exports them. The screening, origin and road-papers projections now arrive with the Compliance screens instead of the `/?try` first download.

## `/?try` first screen: should-cost inputs stay off it (#2123)

After the market rate sources, the next largest part of the first screen it never shows was the
should-cost inputs: `sources.ts` registered `manualCostInputs` as `sources.costInputs`, pulling
`shouldcost.ts` into the first download although only the screens that show the estimate or read
diesel prices and tolls (Should-cost, Carrier review, Landed compare, Emissions, Analytics report,
Client life QBR) read them. `sources.costInputs` is now a `load()` seam; those screens read it
through `ui/costinputs.ts` (`useCostInputs`, which waits for the feed) or await it in their async
report builders, so every figure is read exactly as before. `tests/logic/firstscreentest.ts` pins
that no static import reaches `shouldcost.ts` from the entry.

Measured with a local artifact build before and after (index.html + script + stylesheet, same
checkout; the base predates several merged #2123 slices, so absolutes have moved and this saving
stacks): 1,496,880 bytes (1,462 KB) to 1,486,058 bytes (1,451 KB), about 11 KB less before the
first paint. The denied-party list (about 4.5 KB) was measured smaller and stays for a later part.

## `/?try` first screen: market rate sources stay off it (#2123)

After the workload helpers, the next largest part of the first screen it never shows was the market
rate sources: `sources.ts` registered `logMarket` and `rateRequestMarket` as `sources.market`,
pulling `market.ts`, `raterequest.ts` and `spend.ts` into the first download although only the
screens that show the market beside contracted rates (rate cards, container choice, freight audit,
lane tenders) read them, through `MarketBeside.tsx`. The providers are now registered in
`kernel/marketproviders.ts` behind a `sources.market.load()` seam, which `MarketBeside.tsx`
awaits, so they arrive with those screens and every figure is read exactly as before. `tests/logic/firstscreentest.ts` pins that no
static import reaches the three files from the entry.

Measured with a local artifact build before and after (index.html + script + stylesheet, same
checkout; the base predates several merged #2123 slices, so absolutes have moved and this saving
stacks): 1,496,880 bytes (1,462 KB) to 1,479,250 bytes (1,445 KB), about 17 KB less before the
first paint. Stubbing the seam out measured the same saving (17,630 bytes of script); the
should-cost inputs (about 11 KB) and the denied-party list (about 4.5 KB) were measured smaller
and stay for later parts.

## A practice run keeps delivered shipments as they were (#1543)

A practice run worked out every shipment again from the whole record at every step, twice: once for the run and once for the
simulated outside world. A delivered shipment no longer changes with the time, so one whose events are the same as at the
last step is now kept as it was (`projectGrowing`). Same results, event by event (`companyrunhash`, 16 cases); a 365-day run
with agents took 263.5 s, down from 371 s. Simulated.

## Team workload projection stays off the first screen (#2123)

The kernel's sandbox seeding credits simulator steps to practice colleagues, and it read `creditTo` and
`PRACTICE_TEAM` from `kernel/workload.ts`, pulling the whole team-workload projection into the `/?try`
first download although only the Workload screen shows it. The shifts and practice-team helpers move
unchanged to the light seam `kernel/workloadseam.ts`; `workload.ts` re-exports them, so its other readers
and tests are unchanged. Pinned in `firstscreentest.ts`, appended to main's current copy (ok count main
14 + 1 = 15).

## The practice world reads the record once a step (#1543)

Every step of a practice run, the simulated outside world scanned the whole record again for each thing it looked up: each
shipment's creation, each event it might already have written, each kind of event. It now sorts the record once a step.
Same results, event by event (`companyrunhash`, 16 cases). The world's share of a 180-day run with agents went from 16 s to
5 s; the whole run from 68.6 s to 61.1 s. Simulated.

## Customs tariff book stays off the first screen (#2123)

`sources.ts` imported the tariff book to answer `sources.tariff.table()`, pulling it into the `/?try` first
download although only customs screens show it. `sources.tariff` is now a `load()` seam and the synchronous
`dutyTable` reader lives in `kernel/tariff.ts`, imported by the screens that show duty. First screen
1,496,880 -> 1,483,588 bytes (1,462 -> 1,449 KB) on the measured base; the saving stacks with the other
#2123 slices.

## A public page that shows which shipments came late (#2160)

Published artifact version: `1798836541-dcd1`.

The standalone site has a second free check beside `/check`. At `/late`, with no sign-in, anyone chooses a list with a row for each
shipment and sees which arrived after the promised day, by carrier and by route, and how many were overdue on any past day. One press
opens the report on made-up shipments. The file is read in the browser and is not sent or stored, and the browser asks before the page
is left only when a file of one's own is open and its report has not been saved. The two pages link to each other, and on both the made-up example asks before it takes the place of a
person's own files. The page says
nothing about warnings: a list does not show what was known on each day.

In the app, “Late deliveries” asks before the page is left by the same rule: no longer for its made-up list, nor once saved.

Both places also hold the figure, and ask, when the column chosen for the delivery date is named for another day, such as the day a
shipment was sent, booked or billed, or is the promised date too: "none was late" must not come from the day of dispatch. The promised column is held the same
way, so that no carrier is called late against the day a shipment was sent. When the
page's Excel reader can't be loaded, as with the connection gone, it says so and no longer blames the file; the invoice check does too.

Every "Export to Excel" and "Download Excel" button now says so when its writer can't be loaded, where it used to do nothing.

## `/?try` first screen: taught-routine lists stay off it (#2123)

The kernel imported `isTaughtDoc` and the agents registry imported `withTaught` from
`kernel/agents/taughtlist.ts`, pulling its fixed lists, validation and projection into the first
download although only the agents screens show them. Those two helpers, with `TAUGHT_ACTIONS`,
`TAUGHT_DESKS` and `isTaughtId`, move unchanged to the light seam `kernel/agents/taughtseam.ts`;
`taughtlist.ts` re-exports them, so existing callers and tests are unchanged. Pinned in
`firstscreentest.ts`, appended to main's current copy.

Measured with a local artifact build before and after in the same checkout (index.html + script +
stylesheet; the base predates several merged #2123 slices, so absolutes have moved and this saving
stacks): 1,496,880 bytes (1,462 KB) -> 1,483,588 bytes (1,449 KB), about 13 KB less before first
paint. No test loosened.

## The invoice check reads a file's columns once (#2198)

- The page and the readers asked for the same file's columns many times over, and each time the whole file was read again. The reading is now kept with the file's rows, so the made-up company's report comes sooner on a slow phone. The reports are the same.

## Feed list stays off the first screen (#2123)

Next part of the try page's first screen it never shows: the feed list (`kernel/datafeeds.ts`).
`sources.ts` imported the off feed-server seam (`noFeedServer`) from it, and that pulled the whole
feed list into the first download although only the Connect screens show it.

- `FeedServer` and `noFeedServer` moved unchanged to `kernel/feedserver.ts`; `sources.ts` imports
  them from there, and `datafeeds.ts` re-exports them so its existing callers and tests are unchanged.
- Pinned in `tests/logic/firstscreentest.ts`: no static import may reach `src/kernel/datafeeds.ts`
  from the entry.
- First screen (index.html plus its script and stylesheet, local artifact build, same checkout
  before and after; the base predates the merged glossary/know-how parts and the open Evolution and
  figures parts, so the absolutes will move as those land and the saving stacks):
  1,496,880 bytes (1,462 KB) -> 1,486,789 bytes (1,452 KB), about 10 KB less before the first paint.

## Evolution controller loads after the first paint (#2123)

The Evolution controller wrapped the shell, so the try page's first screen downloaded it although it
never shows it. A light context now carries the autonomous badge the shell reads, and the controller
loads after the first paint at idle — or at once when a screen that uses it opens — mounting beside
the shell so nothing remounts and its bench and autonomous effects run as before. First screen:
1,496,880 bytes (1,462 KB) to 1,457,910 bytes (1,424 KB), about 38 KB less before the first paint
(local artifact build; the base includes #2171's practice readers, still in flight). Pinned in
`tests/logic/firstscreentest.ts`.

## Agents' figures stay off the first screen (#2123)

Next part of the try page's first screen it never shows: the control room's agent figures
(`kernel/agents/figures.ts`) and the triage and outreach projections they read. The header chip on
every screen imported the small `actingAlone` helper from figures.ts, and that pulled all of it into
the first download although only the agents screens show the figures.

- `actingAlone` moved unchanged to `kernel/agents/actingalone.ts`; the header chip imports it from
  there and figures.ts re-exports it, so its other readers are unchanged. Must-know seam note
  included.
- Pinned in `tests/logic/firstscreentest.ts`: no static import may reach figures.ts, triage.ts or
  outreach.ts from the entry.
- First screen (index.html plus its script and stylesheet, local artifact build): 1,496,880 bytes
  (1,462 KB) -> 1,482,191 bytes (1,447 KB), about 15 KB less before the first paint. That base is
  main before #2191/#2193/#2181 land, so the saving stacks with theirs. Measured actual, not the
  detailed report: Parcel lists figures.ts, triage.ts and outreach.ts at 7.59 + 8.67 + 22.66 kB
  before minifying and tree-shaking.

## `/?try` first screen: the Academy glossary stays off it (#2123)

After the practice readers (#2168, #2171) and the Evolution controller (#2181), the next part of the first
screen it never shows was the Academy glossary: `kernel/academy.ts` imported `glossaryErrors` for
`lessonErrors`, the track checks only the tests run, and that pulled every glossary term (and the term files
under `kernel/lessons/`) into the first download although only the Academy and lesson screens show them.

`lessonErrors` moved unchanged to `kernel/academycheck.ts`; the nine test files that call it import it from
there, and no check was loosened. `kernel/academy.ts` no longer imports the glossary, and
`tests/logic/firstscreentest.ts` pins that no static import reaches `glossary.ts` from the entry.

Two candidates measured and left alone: the Python jobs contract is already tree-shaken out of the first
screen (splitting it moved the total by 27 bytes), and the sea-route distance table is read synchronously by
carbon figures, so loading it late would change those figures until it arrived. Sizes are in the pull
request description. The rest of #2123 — a throttled phone-profile timing of the whole first screen — stays
open.

## Practice warehouse receipt units (#2192)

Sandbox operators and practice customers can compare recorded unit quantities on a received notice, including differences that pallet counts alone do not show.

## Know-how mining stays off the first screen (#2123)

Next part of the try page's first screen it never shows: the know-how case mining and playbook drafts
(`kernel/knowhow.ts`). The kernel imported `practiceHandling` from it to seed sandbox practice history,
and that pulled the whole mining and draft code into the first download although only the Know-how
screens show it.

- `practiceHandling`, `PRACTICE_STYLE` and `practiceMark` moved unchanged to
  `kernel/knowhowpractice.ts`; the kernel and the two test files import them from there.
- Pinned in `tests/logic/firstscreentest.ts`: no static import may reach `src/kernel/knowhow.ts` from
  the entry.
- First screen (index.html plus its script and stylesheet, local artifact build):
  1,587,640 bytes (1,550 KB) -> 1,573,120 bytes (1,536 KB), about 14 KB less before the first paint.
  The Parcel detailed report lists knowhow.ts at 35.32 kB before minifying; the measured saving is
  smaller because the practice-handling part stays and the rest minifies.

## Practice early-payment repayment time (#2172)

Published artifact version: `1798832171-9b72`.

The simulated lender panel evaluates payment-run settlement using the sandbox or earlier-view time, so a different computer clock does not report repayment too early or too late.

## Which shipments came after the promised day, from a company's own list (#1405)

- Freight audit → Check your invoices → Late deliveries takes one list with a row for each shipment. It says how many arrived after the promised day, by how many days, and by which carrier and route.
- Late is by the day, in the file's own dates, with nothing allowed for, and the screen says so. A difference between carriers is named only when it is more than chance, and only from 30 shipments.
- Any past day can be looked back at: how many shipments were past their promised day and had not arrived. It is worded as what happened, not as what anybody knew.
- A shipment in several parts counts once, and has arrived when its last part has.
- A shipment with no delivery date is asked about and never counted as late. Cancelled and returned shipments, and those whose dates or status argue against each other, are left out with the reason. What a row says of itself is read whichever columns are chosen. A status wins over a remark: a delivered shipment whose remark speaks of a return is judged, listed and asked about, and an empty container or a pallet that went back is no return. “None was late” is never said without the late ones that were left out.
- It asks before it shows a figure when the promised date is named like an estimate, when one order has deliveries promised on different days, or when 03/04 could be read two ways. A file that is not a list of shipments is called what it looks like.
- Late warnings on their past replays a tracking history, a row for each update, one look a day, with only what was known that day. It opens with what the app missed and its false alarms, beside a plain rule.
- Both keep the file in the page: nothing is stored or sent.

## First upload containing a practice tracker reading (#2185)

Sandbox tracker history shows the first known sample upload containing each tracker's latest reading, with elapsed time only when its recorded timestamps can be compared. It does not infer an outage or cargo condition.

## Practice tracker reading intervals (#2184)

Sandbox tracker history shows the longest observed interval between distinct sample-reading times. It does not infer an outage, expected cadence, device health or cargo condition.

## `/?try` first screen: the other practice readers load on demand (#2123)

After the practice EDI readers (#2168), the next largest part of the first screen it never shows
was the rest of the practice readers behind `src/kernel/sources.ts` — air, rail, NetSuite, GST,
RFID, road documents and tracking, ONDC, Tive, OTM, project44, Tally, ULIP, Overhaul, SAP and
SAP TM, FourKites, Dynamics and Zoho, about 155 KB together in the bundle report. They were
pulled in statically because the kernel reads other seams (network, duty, lanes, market) from the
same file, even though the readers run only from Sim & data → Practice readers, Connect your
data's samples and the road-document check. Every practice seam is now a `load()` like
`practiceEdi`: callers await it (`runPracticeReader`, `runConnectPractice` and `roadPracticeView`
are async now), and each reader arrives in its own file on first use.
`tests/logic/firstscreentest.ts` pins that no static import reaches any of them from the entry.

Measured with a local artifact build before and after, on top of #2168: the first screen goes
from 1,581,533 bytes (1,544 KB: index.html 10,729 + script 1,457,231 + stylesheet 113,573) to
1,496,880 bytes (1,462 KB: 11,550 + 1,371,757 + 113,573), about 83 KB less before the first
paint, inside the 1,800 KB budget either way. `pnpm check:bundle` and the browser tests are
unchanged. The rest of #2123 — a throttled phone-profile timing of the whole first screen, and
the Evolution provider, the next part the first screen carries but never shows — stays open.

## The More menu opens whole in a wide, short window too (#2186)

- In a side list of tabs, More opened downwards from near the bottom and only its first few tabs could be seen. It now opens over the page beside the button, with every tab in view.

## Revert #2165 to fix red main (#2123)

#2165 asked for the Google Fonts stylesheet only once the browser was idle, and #2174 first tried
waiting for that request in the browser-test fixture. Idle time rarely comes on the busy test pages,
or comes late, so 73 browser tests timed out in the fixture's wait and main stayed red. This reverts
#2165 plainly: `src/main.tsx` asks for the fonts at module start again, the fonts assertion #2165
added to `tests/logic/firstscreentest.ts` is removed, and the fixture wait is taken back out, so no
browser test changes at all. The bigger first-screen wins in #2168 and #2171 stay. Fonts can be
revisited later with a low-priority request that starts at once.

## Robot recordings with shared order IDs (#2180)

Sandbox robot replay shows order ID values reported by more than one robot, with a bounded list of the robots that reported each value. Matching IDs alone do not prove a handoff or completed work.

## Recorded robot order IDs (#2177)

Sandbox robot replay now summarises the order IDs each robot reported, with bounded examples and message counts. These are recorded observations, not completed jobs or live assignments.

## The invoice check reads the carrier's own bill number, sums by weight, credit notes and foreign amounts (#2142)

Published artifact version: `1798828931-6e26`.

- **The carrier's own number is read where the file has it.** A column named after the supplier, vendor or carrier comes before the company's own voucher, document or entry number, and a bill or invoice number comes before those too. Where only the company's number is there, the report says that a bill sent twice can't show, and doesn't say that it looked for repeats.
- **Weight times rate is tested,** by the kg or the tonne, where it gives the amount on nearly every row. An amount above it is claimed on an ordinary load and asked about on a light one, which may have a minimum charge.
- **A tax rate in a heading ("GST 5%", "CGST 2.5%") is held against the tax under it.** More than the heading says is asked about.
- **A credit note entered as a plus is known by any type column, by its words anywhere on the row, or by its number.** A number alone is only asked about, since a carrier may number its consignment notes CN, and the bill still counts. "Credit note awaited" is no credit note. It is also said when the note takes its own bill away.
- **Asked about, never claimed:** rupees that are not the row's own foreign amount at its rate, a total out of step with the others where the tax is inside it, and tax charged on a bill marked as under reverse charge.
- A foreign amount column chosen by hand is read in its own currency, and never shown as rupees.
- Two columns of tax under one heading are both read. The same doubt about the tax on more than three bills and a quarter of them is one question about the column.
- **The workbook's summary counts every question on its sheet,** with no amount. **A question about many bills lists their numbers,** ten on the page and all in the workbook, without amounts.
- **A column chosen that is something else is said to be.** Amounts, words or the same few values chosen as the bill number, and a tax or a single charge chosen as the amount, are asked about, and nothing is claimed from that reading. A date column that holds amounts, or dates before 2000 or more than about a year ahead, is refused with the reason.
- Tax deducted at source, payments, receipts and opening or closing balances take no bill back, unless they say so or are for exactly its amount.
- A charge with no agreed price is still held to its own quantity or weight times its rate.
- **A code that stands on a carrier's bills of many dates is never the bill number.** In a system's list of documents the carrier's number is read under Reference, and the document number where there is none.
- A money or yes/no column chosen as the shipment reference is asked about, and no repeat is claimed by it. One number written in other groups of digits (AB-014/26-27, AB 14 2627) is asked about.
- Duty and other sums passed on by a broker are read as charges when nearly every total shows that they are, and the tax is held to the charges that carry it.
- The page shows what was tested by weight, and says when a file has only your own entry number.
- **The browser asks before the page is left only when a file of your own is open,** not after the sample, nor once the report has been printed or downloaded.

## The limit all agents share, in the live workspace (#1464)

An admin can now set the daily amount all agents may spend alone in the live workspace, on the standalone version with the
team database. The database checks it too. It starts unset, and until an admin sets an amount, nothing in the live workspace
spends money without a person.

The Claude artifact's shared store cannot check the limit itself, so there it still cannot be set in the live workspace, and
nothing there spends alone. The sandbox is unchanged.

## The "More" menu is whole in a narrow window (#2169)

- In a window narrower than 1,280 px, such as the app beside a chat, the menu of further tabs was cut off by the strip it opens from. It now opens over the screen, in two columns when it is long, and scrolls if it has to.

## `/?try` first screen: practice EDI loads on demand (#2123)

The first-screen download list is index.html plus its script and stylesheet. Inside the script, the
largest part the first screen never shows was the practice EDI readers and samples
(`src/kernel/edi/practice.ts`, about 105 KB in the bundle report), pulled in statically by
`src/kernel/sources.ts` even though they run only from the Intake practice previews and the sandbox
invoice sample. `sources.practiceEdi` is now a `load()` seam like `practiceRobots` and `lenders`:
callers await it, and the readers arrive in their own file on first use.
`tests/logic/firstscreentest.ts` pins that no static import reaches them from the entry.

Measured with a local artifact build before and after: the first screen goes from 1,642,105 bytes
(1,604 KB: index.html 10,696 + script 1,517,836 + stylesheet 113,573) to 1,581,533 bytes
(1,544 KB: 10,729 + 1,457,231 + 113,573), about 59 KB less before the first paint, inside the
1,800 KB budget either way. `pnpm check:bundle` and the browser tests are unchanged. The rest of
#2123 — a throttled phone-profile timing of the whole first screen — stays open.

## The live site no longer shows a strip meant for builders (#2164)

- The standalone site carried a blue line on every screen saying which build it was. A visitor could do nothing with it. Previews of pull requests keep theirs.

## `/?try` first screen: fonts wait for idle (#2123)

#1621 and #1624 are on main, so this starts #2123. Measured from the entry: the first screen's own
files are held to the 1,800 KB budget in `scripts/bundle-limit.mjs`, but the Google Fonts stylesheet
`src/main.tsx` appended before drawing was outside that budget and competed with the first screen's
script on a slow line. It is now asked for only after the app is drawn and the browser is idle
(`requestIdleCallback`, two-second timeout, one-second timer where that is missing), so a mid-range
phone paints and becomes usable in the system font first and swaps when the fonts arrive, as
`display=swap` already allowed. `tests/logic/firstscreentest.ts` pins the ordering. The rest of
#2123 — a throttled phone-profile timing of the whole first screen — stays open.

## Practice ULIP consignment reader (#2161)

Part of #564 (India digital rails). A synthetic, invented ULIP-style consignment status sample (explicitly not a ULIP specification) read into a milestone candidate for review in Sim & data → Practice readers, beside the ONDC readers. Sandbox only, fail-closed on unlinked or duplicated consignments, unknown places and unsupported statuses; no live ULIP call, consent, key, events written or booking. Live ULIP access stays out of scope.

## A welcome with four things to do (#1624)

An empty sandbox opens on four doors: check freight invoices, see a late shipment, watch agents plan a recovery, look around.
Each is one press from the thing itself. It makes the made-up data it needs, says what it is doing meanwhile, and leaves a short
note on what is on the screen and what to do next. The invoice check opens on its finished report. The agents work a practice
customs outage, started for them and named as such; the radar finds it by itself.

"Prospect audit" in Freight audit is now "Check your invoices", second in the list, and a team that ships its own goods has it
too, in its own words. An empty Freight audit offers one button that loads made-up shipments, rates and bills. The search finds
all of these by plain words such as "check my freight invoice".

## Last eleven screens move onto the shared queue filter (#2122)

Final migration batch onto the shared `QueueFilter` from #2124/#2126, oldest filters first: fields read, customs papers, network design flows, no-entry windows, long-horizon plan quarters, saved scenarios, waiting proposals, waiting bookings, e-trade bill fields, data-sharing lane indices and parcels invoice audit. Each screen keeps its own options, visible labels and distinct `Queue:` accessible names, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue.

The shown count (with its existing testids) and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. Browser specs were grepped for every screen’s queue button names, queue-count testids and group labels: no queue-button clicks or count assertions on these eleven screens, so no spec changes and no behaviour test weakened. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

This is the last batch: with batch 16, every queue row in `src/ui` is on the shared component once both merge. #2122 stays open until those merges are verified.

## Eleven more screens move onto the shared queue filter (#2122)

Batch 16 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first, eleven screens: freight spend groups, dispute pack lines, decision check moves, team notes, provider compare lanes, my alerts, before paying invoices, SLA lane overrides, My work exceptions, tower lead brief exceptions and branch compare decisions. Each screen keeps its own options, visible labels and distinct `Queue:` accessible names, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown` (before paying through `queueFilterVisible` over its waiting invoices, so decided rows still show on a short list), so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue.

The shown count (same testid: `pay-queue-count`) and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. Browser specs were grepped for every screen’s queue button names, queue-count testids and group labels: no queue-button clicks or count assertions on these eleven screens, so no spec changes and no behaviour test weakened. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## Ten more screens move onto the shared queue filter (#2122)

Part of #2122 (part of #564). Migration batch 15 onto the shared `QueueFilter`, oldest filters first: marketplace lane requests, carrier scorecards, EU carbon lines, EU eFTI elements, risk cascade nodes, ranked factors, own market index lane weeks, tax rates by country, warehouse notices and warehouse bill lines. Each screen keeps its own options, visible labels and distinct `Queue:` accessible names, and passes each queue’s count counted through its unchanged kernel filter, so the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them; otherwise every row shows. Shown counts (with their testids) and empty-queue messages stay, with the count now in the shared row. The bill-fields filter on the same screen as eFTI is a separate filter and stays for its own batch. No new queue filter and no kernel rule changes.

## The invoice check reads an accounts register with no shipment, route or charge (#1636)

- A bill needs only its carrier, number, date and an amount. The shipment reference, route and charge are used when they are there. Tally's purchase register and SAP's vendor line items are read as they come: the supplier's own number is the one that counts, what is owed may be negative, and payments are left out, with a note saying so.
- With no route, bills received twice, sums and tax are checked, and every price is listed as not checked. A route in the description is read only when the whole of it is a lane in the given rates, and the report names those lines.
- A missing reference is never made up. Two equal trips on one bill are not a bill sent twice, and two bills with the same carrier, day and total and no reference are worth a look, with no amount.
- An amount that is exactly the agreed rate with a usual GST rate on it, in a file that shows no tax at all, is asked about and not claimed.
- A bill whose charges are all findings already is not listed a second time as a look-alike. One number from two carriers is two bills.
- **A whole bill sent again is one finding, for the bill with its tax, here and in the app's own freight audit:** the same number, or another number with every line the same. When only some lines repeat, it is those lines, before tax, and the evidence says so.
- Evidence says "agreed rate", gives a rate in the unit it came in, and names no unit where the file has none.
- **Bills that are right are not accused:** a total is compared with its lines and the tax, wherever the file keeps the tax, and is not checked where the file never shows it. An entry, its reversal and its re-entry are one bill. Payments are left out. A column is judged by what it holds, so amounts under "Invoice" are not bill numbers, and the page is told which column gave the number.
- When repeats, wrong sums, unusual tax or charges with no basis come up on more than three bills and more than a quarter of them, no amount is given: the report asks whether the columns were read rightly. A price above the agreed one is claimed however common it is, since that is what an old rate looks like, with how many bills it is on, a word to check the dates, and the percentage where most are the same.
- The notes give exchange rates only when a line is in another currency, and count agreed rates.
- A file that is not a list of invoices is refused in plain words.
- **The drop-downs hold the file's own headings, unchanged.** Headings on two rows are joined, short forms and the field names of SAP and Tally are known, and a currency column is known by what it holds.
- An estimate, a ledger with no bill numbers and a statement are named for what they are, with the export to bring instead. A file's own total rows are left out with a note, and nothing is asked of the person.
- When no price could be checked and nothing was found, the first line says so, and names only what was really tested in this file (repeats, tax, totals, quantity times rate), with the number of bills for each.
- Totals above their lines on more than three bills and more than one in twenty are asked about, not claimed: a list that leaves some charges out looks like that.
- Worth a look, and never claimed: one number written two ways at one amount, a tax that is not the rate its own row names, and a credit note entered as a plus. Quantity times rate is held against the amount where the two columns give it on most rows.
- **A repeat is claimed only when nothing in the file argues against it.** It is listed as worth a look, with the reason and no amount, when the carrier has a minus entry of about that size, a row of that number could not be read, the amount or the financial year differs, a row says it was cancelled or revised, the currency is in doubt, or the amount runs on like a balance. One row in doubt puts the whole number in doubt, and nothing is claimed on it. An entry that its words or document type call void, cancelled or reversed takes one bill off even when it was typed as a plus. No money is asked for on a minus entry, and a cancellation under another reference takes its bill with it.
- Where a file has an amount in another currency and the same amount in rupees, the rupees are used.
- **No choice of columns can lose a doubt.** What argues against a repeat is worked out from the file's own rows before any column is chosen: a row that says it is cancelled, void, revised or a credit, one that could not be used, and an entry the other way. Each counts by its bill number and by any amount on it within 5%, and for every carrier when it names none.
- A narration column that nobody filled in no longer stops the rows from being read.

## A public page where anyone can check a freight invoice (#1621)

- `check.html` runs the freight invoice check in the visitor's own browser, with no sign-in. One press shows a made-up company's report, marked as made up. For their own files there are three steps, one open at a time: add your invoices, add the rates you agreed, see what doesn't match.
- Files stay in the page. No request carries them and nothing is stored. The page has no tracking and is given no backend address.
- It works on the invoices alone too, and then says that no price was compared. Blank sheets can be downloaded and filled in; their example rows are left out.
- It speaks of what to ask the carrier about, not of money to recover, on the page, in its print and in the Excel file. It says what it can't tell.
- The check is one component, used by the page and by Freight audit → Prospect audit in the app.
- **Fixed, in the app too:** choosing your own file after opening the sample prospect kept the sample's rates, so real invoices could be checked against made-up ones. The sample's files are now cleared first.
- **In the app too:** when many rows are read from PDFs, only those in doubt are shown at first, the confirm button stays in reach, and freight terms have plainer names.
- The report opens on its answer, then what to do next, then the findings. It lists what was checked, by kind, and on how many bills. Finding nothing is never said as if the bills were right when no price was checked.
- The page asks only for the columns it could not find. A file that looks like a ledger or an estimate is called one, and the visitor has the last word. Where a column the page had guessed is chosen for something else, the visitor's choice wins, and the page says so.
- **In the app too:** the report's heading gives full dates, with the year.

## The check page opens on an invoice with four mistakes (#1621)

`/check` opens on one made-up freight invoice beside its agreed rates: "Some of these lines are wrong. Pick a line you think is
wrong." A mark is a ring in red pen, and the page says how many are left. **Show me** then runs the freight invoice check on that
invoice in the visitor's browser: each wrong line is struck through with the right figure and one reason, and the ones missed are
named. The answers are the check's own; none is written into the page. On a phone the next step is a full report on made-up
invoices, on a computer the visitor's own files. The three steps, the report and what to do next are in the same paper, type and
ink, with red only for what is wrong. The report prints black on white. The page has a picture for when its link is shared.

## Ten more screens move onto the shared queue filter (#2122)

Part of #2122 (part of #564). Migration batch 14 onto the shared `QueueFilter`, oldest filters first: planning-desk watched items, board pins, taught routines in use, supply-planning gaps, tariff schedules, product-master items, weekly digest lines, executive pulse measures, news leads and market figures. Each screen keeps its own options, visible labels and distinct `Queue:` accessible names, and passes each queue’s count counted through its unchanged kernel filter, so the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them; otherwise every row shows. Digest lines filter through the same visibility rule across their sections. Shown counts and empty-queue messages stay, with the count now in the shared row. No new queue filter and no kernel rule changes.

## Ten more screens move onto the shared queue filter (#2122)

Batch 13 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: spend categories, contract reader terms, cost-to-serve groups, exporter pack differences, feed health, forecast slices, outside-menu waiting queues, stock-move items at risk, lane-week allocations and delivered-value lines. Demand planning has no queue filter on main to move (its filter was #2121, closed as not planned), so delivered value takes the tenth place. Each screen keeps its own options, visible labels and distinct `Queue:` accessible names, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue.

The shown count (with its existing test ids) and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. Browser specs were grepped for every screen’s queue button names, queue-count test ids and group labels: no queue-button clicks or count assertions on these ten screens, so no spec changes and no behaviour test weakened. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## Ten more screens move onto the shared queue filter (#2122)

Batch 12 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: what changed, files brought in (imports), cost of lateness clients and sites, personal-data retention kinds, prediction scorecard lines, data-sharing sources, tolls, team workload people, driver groups and finance desk steps. Each screen keeps its own options, visible labels and distinct `Queue:` accessible names, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown` (the lateness editor through `queueFilterVisible` over its combined client and site rows), so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue.

The shown count (with its existing test ids) and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. Browser specs were grepped for every screen’s queue button names, queue-count test ids and group labels: no queue-button clicks or count assertions on these ten screens, so no spec changes. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## QueueFilter migration batch 11 (#2122)

IBP cycle, electric planner legs, AI per client, cargo sensor limits, past actions, portal forecast lines, S&OE short-term actions, waiting drafts, diesel prices and accounting vouchers move onto the shared `QueueFilter`. Each screen keeps its own options, visible labels and distinct `Queue:` accessible names, and passes each queue's count counted through its unchanged kernel filter, so the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them; otherwise every row shows. Shown counts and empty-queue messages stay.

## Move next ten screens onto shared QueueFilter (#2122)

Part of #564. Migration batch 10 onto the shared `QueueFilter`, oldest filters first: practice stock age, decarbonisation levers, sensor keys, documents made, lanes, feed keys, CBAM pack rows, client webhooks, month-end kept forecasts and what may act alone. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names where its old button row had none (documents made keeps its distinct `Show …` names), and passes each queue's count counted through its unchanged kernel filter, so the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them; otherwise every row shows. Shown counts (same testids) and empty-queue messages stay. Browser specs grepped for every screen's queue names, count testids and group labels: no queue-button clicks or count assertions, so no spec changes. No new queue filter, no kernel changes, no reserved files, no metrics/README change, no new events.

## QueueFilter migration batch 9 (#2122)

Freight budget months, TDS carrier details, History integrity, Slotting moves, Emission factors, Stock at risk sites, Alerts inbox, Team members, Branches and Peers rankings move onto the shared `QueueFilter`. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names, and passes each queue's count counted through its unchanged kernel filter, so the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them; otherwise every row shows. Shown counts and empty-queue messages stay.

## Next ten screens move onto the shared queue filter (#2122)

Batch 8 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: Inventory policy targets, Carrier review agreed actions, Handling instructions scope, Connectors sync log, Re-planning decided proposals, Weather warned ahead, Radar disruptions, Client lifecycle clients by health, Opportunities savings by service risk and SLA budgets. Earlier batches touched other screens, disjoint from this diff. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names where its old button row had none, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue.

The shown count (same testids) and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. The sync log and decided proposals still cap their tables (first 12 and first 30), and a “Showing the first N” line now carries that where the old count’s suffix did. Browser specs were grepped for queue-button clicks and queue-count assertions on these ten screens and none were found, so no spec changes. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## Next five screens move onto the shared queue filter (#2122)

Batch 7 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: Supplier risk concentration, Risk register, Chase carriers, Sourcing calendar and Forecast and space lanes. Earlier batches touched other screens, disjoint from this diff. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names where its old button row had none, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue. The later category and lane-week filters on two of these screens stay for their own batches.

The shown count and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. Browser specs were grepped for queue-button clicks and queue-count assertions on these five screens and none were found, so no spec changes. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## Next five screens move onto the shared queue filter (#2122)

Batch 6 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: Labour plan shifts, Docks to book and to move, Bills at arrival, Partners carriers and Targets. Batches 1 (#2135), 2 (#2140), 3 (#2141), 4 (#2143) and 5 (#2145) touched other screens, disjoint from this diff. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names where its old button row had none, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue.

The shown count and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. Browser specs were grepped for queue-button clicks and queue-count assertions on these five screens and none were found, so no spec changes. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## Claims desk moves onto the shared queue filter (#2122)

The Claims desk moves onto the shared `QueueFilter`/`queueShown` from #2124/#2126 in its own pull request, split out of migration batch 2 (#2140). It keeps its Open / Urgent / Finished / All options and visible labels, gains distinct `Queue:` accessible names, and passes each queue’s count through the unchanged `filterClaims`, so the row shows only when there are more than 10 claims and some queue holds some but not all of them; otherwise every claim shows. The shown count and empty-queue messages stay.

The drafts browser test is strengthened, not weakened: it now opens eleven claims and finishes one, so the queues split and the Urgent queue can still take the selected claim out of the filtered list while its note is being written, proving the claim and its text stay. No new queue filter, no kernel rule change, no reserved files, no `metrics.ts`/README change, no new events.

## Next five screens move onto the shared queue filter (#2122)

Batch 5 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: Counter-offers, Documents differences, Demurrage & detention running clocks, Returns and Data quality scores. Batches 1 (#2135), 2 (#2140), 3 (#2141) and 4 (#2143) touched other screens, disjoint from this diff. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names where its old button row had none, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue. The exporter-pack differences filter is a later filter and stays for its own batch.

The shown count and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. The negotiation browser spec no longer clicks queue buttons on its one-talk list, which the shared row now hides; the talk still shows and its expectations stay. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## Next four screens move onto the shared queue filter (#2122)

Batch 2 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: Early payment, Cargo insurance, Recoveries ledger and Payment runs. Claims desk was restored to its main version in this batch and moves in its own pull request, where the drafts browser test can still exercise a selected claim leaving the filtered list on a long enough list. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names where its old select or button row had none, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue.

The shown count and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## Next five screens move onto the shared queue filter (#2122)

Batch 4 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: Inbound purchase orders, Shared loads approved list, Compliance, Customs tariff exemption notifications and Master data governance change proposals. Batches 1 (#2135), 2 (#2140) and 3 (#2141) touched other screens, disjoint from this diff. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names where its old button row had none, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue. The tariff schedules filter on the same screen is a later filter and stays for its own batch.

The shown count and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## Next five screens move onto the shared queue filter (#2122)

Batch 3 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: Client billing invoices, Quotes, Rate requests, Contracts register and Stock by site positions. Batches 1 (#2135) and 2 (#2140) touched other screens, disjoint from this diff. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names where its old button row had none, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue. Stock by site counts its queues within the site picked, as before.

The shown count and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## ONDC practice preview clock checks (#2134)

The sandbox ONDC quote and tracking previews refuse non-finite reference times, so they cannot accept a sample timestamp without a valid time to check it against.

## The agents' quick looks give what a full look gives (#2128)

The agents' gate asks a desk only about what changed since its last look, to save time. For three desks that quick answer
could differ from a full look:

- **Lead desk:** its reasons say how long ago something happened ("no news for 16 hours"). Calls it kept from the last look
  went stale as time moved on, so it now looks afresh whenever time has moved.
- **Customs readiness:** the quick path could list the drafts in another order. It also missed two changes that time alone
  brings: the transport document becoming due, and the papers' due day arriving. It also read a leg's arrival differently
  from the full check.
- **Finance audit:** a recovery event names its case, not the invoice, so accepting a credit left the old "accept" proposal
  standing. The case's invoices are now worked out again.

The gate has a check for this, `quickCheck`: switched on, it compares every quick answer with a full look.
`quickpathstest` runs two short seeded practice runs with it on. The Intake desk's posted items are now the same objects
from one step to the next, so the gate no longer treats them as new at every step.

Practice runs in which agents propose or act alone now give the same events as a run with every look a full one; they
differ from earlier runs. Simulated.

## Recorded times on practice statements (#2132)

Simulated marketplace statements show when each included or excluded award and the approval were recorded, in UTC. The approved snapshot and estimated amounts stay unchanged.

## First five screens move onto the shared queue filter (#2122)

Batch 1 of the migration onto the shared `QueueFilter` from #2124/#2126, oldest filters first: Brand returns, Quality/CAPA, Spot loads, Lane tenders and Duty financing. Each screen keeps its own options and visible labels, gains distinct `Queue:` accessible names where its old select or button row had none, and passes each queue’s count (counted through its unchanged kernel filter) so the shared rule applies: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them, otherwise every row shows whatever queue was picked. Screens filter through `queueShown`, so a queue picked while a list was long and split cannot hide rows once it shrinks or settles into one queue.

The shown count and each screen’s empty-queue message stay; the count now sits in the shared row, so it hides with the row on a short or unsplit list. No new queue filter is added, no kernel filter rule changes, and none of the files the artifact session reserved is touched. No `metrics.ts` or README change; no new events.

## Practice feed clock bounds (#2130)

The sandbox practice feeds now reject dates that cannot supply valid weekday history, instead of searching indefinitely. Ordinary weekday examples retain their existing schedule.

## Practice early-payment replay (#1879)

The sandbox early-payment table and expiry list use simulated events known at the current view time. Later requests and decisions no longer appear in an earlier view.

## Practice tracker upload dates (#2125)

The sandbox tracker history says when a sample upload date is unavailable instead of trying to format a timestamp outside the supported date range. Reading times and counts are unchanged.

## Queue filter hides when every queue but one is empty (#2122)

Second condition on the shared `QueueFilter` from #2124, per the artifact session’s point 2 in #656: the row shows only when the unfiltered list has more than 10 rows and some queue holds some but not all of them. When every queue but one is empty, picking a queue cannot split the list, so the row never shows; an “all” queue holding every row does not count as that one queue, and neither does a queue that happens to hold every row. Each option now carries its queue’s count so the component can apply both conditions, and `queueShown` takes the counts too, so a queue picked while a list was split cannot hide rows once it settles into one queue.

No screen moves in this slice and no new queue filter is added; existing filters move onto the component a few screens per pull request, passing their queue counts. A logic test pins both boundaries (10 hidden, 11 shown; 11 in one queue hidden, 11 split shown) and the rendered row. No `metrics.ts` or README change; no new events.

## The Intake desk's posted items are read from where the log was last read (#1543)

`settledStaging` read the whole log at every step of a practice year; it now reads a growing log from where it stopped.
Same result, event by event (`companyrunhash`, 16 cases), and about 13 s less on a 365-day run with agents.

## Shared queue-filter component, shown only over 10 rows (#2122)

Slice 1 of the shared queue filter the artifact session asked for in #656: one `QueueFilter` component in `src/ui/QueueFilter.tsx` with the rule defined once — the filter row shows only when the unfiltered list has more than 10 rows, and at 10 or fewer every row shows whatever queue was picked, so a queue chosen while a list was long cannot hide rows once it shrinks. The component keeps the series' shape: options as value, visible label and distinct Queue: accessible name, an N of M shown count, and taller filter buttons on a phone. A logic test pins the boundary (10 hidden, 11 shown) and the rendered row.

No screen moves in this slice and no new queue filter is added; existing filters move onto the component a few screens per pull request, each keeping its labels, Queue: names, shown count and empty-queue message, with its filter rule staying in its kernel module. No `metrics.ts` or README change; no new events.

## Supply planning: filter the gaps table by queue (#2119)

The Supply planning “Gaps” table now filters by queue — needs attention (a real gap still open after any chosen option), no option chosen, option chosen, only at the high end, or all gaps — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone; the table already scrolls sideways there. Filter buttons carry distinct Queue: accessible names (Queue: supply gaps needing a look / with no option chosen / with an option chosen / only at the high end of the range / every supply gap) that do not substring-match Options, Choose, Withdraw, or other controls on the screen (the #1963 lesson). All gaps is the default, so the existing table stays as it was; the summary above and choosing options stay whatever queue is shown, and the 80-row cap counts within the queue shown.

The rule is defined once in `kernel/supplyplan.ts` (`filterSupplyGaps`), using the same size and chosen-option facts each gap row states, so filter and rows never disagree; no option chosen, option chosen and only at the high end partition the list. No `metrics.ts` or README change; no new events; the plan, gaps, options and choosing are unchanged.

## The free invoice check reads ordinary freight files, and a wrong column cannot make a claim (#1628)

- A register with one row a bill and a column for each charge is read as it is: each charge becomes its own line, tax and total are kept apart, and advance, balance and TDS are left out. One Route column, several LRs on one bill, tax inside each line, and a tariff with a column for each container size are read too. The file's own sums decide which column is the total.
- A column that cannot be what it was chosen for is refused, with the reason: trucks as the charge, a bill's total as the amount, one column for two fields.
- "This doesn't look right yet" takes the place of every amount, on the page and in the Excel file, when the charges do not add up to the totals, most of a carrier's freight is twice the agreed rate or more, or half or less, no freight line finds a rate, or 15% or more of the money has no basis.
- A rate file with freight only no longer makes other charges look wrong: they are listed as not checked, unless the person says the file lists every charge agreed.
- Charges the audit has no code for (a seal fee, a notify fee) are held to the agreed price of the same name, and charges priced by container size to the price for that size.
- With no vehicle or container on the bill, the only rate for that lane is used and the difference is asked about, not claimed. A rate in a unit the audit cannot work out, such as per tonne per km, is named as the reason.
- **GST, in this check and in the app's own freight audit:** a rupee invoice is taken as right at 5% or 18% on everything, at 5% on freight and 18% on other charges, or with tax on the freight alone; at 12% only before 22 September 2025. Tax above 18% of everything is still a finding. Anything else is now a question, "The tax doesn't match any usual rate", and shows as "Needs evidence" in the audit. These are the usual rates, not a ruling. Made-up road invoices in the practice workspace now carry 18%.

**Tried on test sets with answers other people wrote.** Three public sets of freight invoices, each made up by its author with planted errors and an answer key. All are US road freight in dollars, turned into the check's three sheets by a script outside the product. "Can check" means the kinds of error this check claims to find; the rest (fuel by the diesel price, weight breaks, waiting time and the like) were planted too and are not counted as found.

| Set | Found before, of those it can check | Found after | Correct invoices wrongly accused, before and after |
|---|---|---|---|
| marwahzahra/freight-invoice-audit, rate per mile turned into a trip rate | 227 of 232 | 227 of 232 | 244 of 5,415, both |
| The same, rate left per mile | 61 of 61 | 61 of 61 | 0 of 5,415, both |
| chasebuilds/freight-audit | 28 of 46 | 46 of 46 | 0 of 1,994, both |
| AashishTetali/freight-invoice-audit, small | 30 of 30 | 30 of 30 | 0 of 646, both |
| AashishTetali/freight-invoice-audit, full | 526 of 526 | 526 of 526 | 0 of 12,786, both |

The 244 are loads with an approved special price that the converted files leave out; each finding now asks whether one was agreed. The 5 missed have freight at the agreed minimum, and the overcharge is in fuel per mile. These figures describe made-up data, not any real carrier's invoices.

## Planning desk: filter what it watches by queue (#2116)

The Planning desk “What it watches” table now filters by queue — needs attention (a decision raised, or out of range but covered), decision raised, out of range, covered, not judged, in range, or all watched — with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. Filter buttons carry distinct Queue: accessible names (Queue: watched items needing a look / with a decision raised / out of range but covered / not judged / in range / every watched item) that do not substring-match Look now, Take up the suggestion, Do something else, Turn it down, Add to the monthly cycle, Show an ordinary month, Show a jump in demand, or Add the jump to the sandbox (the #1963 lesson). All watched is the default, so the existing table stays as it was; the decisions above and the practice example stay whatever queue is shown.

The rule is defined once in `kernel/planningdesk.ts` (`filterWatched`), using the same state each watched row states, so filter and rows never disagree; decision raised / out of range, covered / not judged / in range partition the list. No `metrics.ts` or README change; no new events; watching, deciding and the practice example are unchanged.

## The limit all agents share is held by the database too (#1464, part 3)

Two people's pages that write a step taken alone in the same instant, each fitting the limit and not together, no longer
both go through on the standalone site: one is refused. The kernel stamps each live document with what it adds to what
agents spent alone (`aloneInr`, worked out by `guardShared`), and a trigger adds those up per team, one write at a time
(migration `20270101090000_shared_limit_check.sql`). The figure keeps its one definition in the kernel.

## Teach a routine: filter the routines in use by queue (#2114)

The taught routines in use on Teach a routine now filter by queue — needs attention (stopped, or set to act alone), stopped, acts alone, proposes, shadow or off, or all in use — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: in-use routines needing a look / that are stopped / set to act alone / that propose / in shadow or off / every routine in use) that do not substring-match Change, Take out of use, Start in shadow mode, or other controls on the screen (the #1963 lesson). All in use is the default, so the existing list stays as it was; changing and taking a routine out of use still cover the whole list whatever queue is shown.

The rule is defined once in `kernel/agents/book.ts` (`filterTaughtRoutines`), using the same stopped and mode facts each routine badge states, so filter and badges never disagree; a stopped routine reads Stopped whatever its mode, so stopped / acts alone / proposes / shadow-or-off partition the list. No `metrics.ts` or README change; no new events; teaching, testing, modes, stops and retiring are unchanged.

## Decision intelligence: filter the moves worth checking by queue (#2112)

The moves in “What is worth checking?” now filter by queue — priority customs, priority discharge, express final leg, or all moves — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: customs-clearance moves to check / discharge moves to check / express-leg moves to check / every move worth checking) that do not substring-match other controls on the screen (the #1963 lesson). All moves is the default, so the existing list stays as it was.

The rule is defined once in `kernel/decisioncheck.ts` (`filterCheckRows`), using the same lever kind each move row states, so filter and rows never disagree; the three kind queues partition the moves. No `metrics.ts` or README change; no new events; ranking, checking maths and the plan are unchanged.

## My board: filter the pinned charts by queue (#2110)

The pinned charts on My board (and a shared board) now filter by queue — built by rule from a question, saved workbench queries, written by Claude, or all pins — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: pinned charts built by rule / from saved queries / written in the sandbox / every pinned chart) that do not substring-match Build from the question, Ask Claude to write it, Pin to my board, Discard, Unpin or the move buttons on the same screen (the #1963 lesson). All pins is the default, so the existing board stays as it was; pin order, moving and unpinning still cover the whole board whatever queue is shown.

The rule is defined once in `kernel/boards.ts` (`filterPins`), using the same source kind each pin card states, so filter and cards never disagree; the three kind queues partition the pins. No `metrics.ts` or README change; no new events; pinning, ordering, sharing and how each chart runs are unchanged.

## Value delivered: filter the value lines by queue (#2108)

The Value delivered lines now filter by queue — needs attention (an estimate resting on an assumption, or nothing delivered in the period), measured, estimated, measured with something delivered, or all lines — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: delivered-value lines needing a look / from records / from assumptions / from records with something delivered / every delivered-value line) that do not substring-match the Value delivered view button, the value line buttons, or other controls on the screen (the #1963 lesson). All lines is the default, so the existing screen stays as it was; the headline figures stay whole whatever queue is shown, and measured and estimated figures are still never added together.

The rule is defined once in `kernel/value.ts` (`filterValueLines`), using the same basis and amount each line states, so filter and rows never disagree; measured and estimated partition the lines, as do needs attention and measured-with-something-delivered. No `metrics.ts` or README change; no new events; figures, assumptions and items unchanged.

## Feed health: filter the feeds list by queue (#2106)

The Feed health list now filters by queue — needs attention (an issue waiting for a person, not put to one side), put to one side, arriving as usual, other states, or all feeds — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: feeds waiting for a person / put to one side / arriving as usual / in another state / every feed) that do not substring-match Add practice feeds, Confirm the new match, or the row buttons on the screen (the #1963 lesson). All feeds is the default, so the existing list stays as it was; the header count always stays the whole list, and the simulated-only filter composes with the queue.

The rule is defined once in `kernel/feedhealth.ts` (`filterFeedHealth`), using the same issue, aside and state facts each row states, with needs attention meaning the same as `feedsToCheck`, so filter, rows and header never disagree; the four queues partition the list. No `metrics.ts` or README change; no new events; judging, putting a problem to one side and confirming a match are unchanged — the filter changes only which feeds are shown.

## Data sharing: filter the simulated lane indices by queue (#2104)

The simulated lane rate and reliability indices table in Data sharing now filters by queue — needs attention (a figure missing: no rate, transit or on-time index for that lane week), no rate yet, no transit yet, no on-time yet, every figure present, or all lane weeks — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: simulated lane weeks with a figure missing / with no rate index / with no transit index / with no on-time index / with every figure present / every simulated lane week) that do not substring-match Download simulated CSV/JSON or other controls on the screen (the #1963 lesson). All lane weeks is the default, so the existing table stays as it was, and the simulated CSV/JSON downloads stay the whole table whatever queue is shown.

The rule is defined once in `kernel/dataindices.ts` (`filterDataIndices`), using the same rate/transit/on-time figure presence each row states (a dash where a figure is missing), so filter and rows never disagree; needs attention and every-figure-present partition the list. No `metrics.ts` or README change; no new events; indices, thresholds, methodology and downloads unchanged — the filter changes only which lane weeks are shown.

## Exceptions: filter the Tower lead brief by queue (#2102)

The Tower lead card’s “Exceptions in this brief” list now filters by queue — needs attention (still open and high or critical), still open, settled (resolved or cleared), or all in the brief — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: brief exceptions needing a look / still open / settled / every exception in the brief) that do not substring-match Take all, Seen, or the exception rows themselves (the #1963 lesson). All in the brief is the default, so the existing list stays as it was, and taking the brief still covers every exception in it whatever queue is shown.

The rule is defined once in `kernel/leadqueue.ts` (`filterBriefMembers`), using the same state and severity each row states, so filter and rows never disagree; still open and settled partition the list, and a settled exception never needs attention however severe it was. No `metrics.ts` or README change; no new events; the brief, its evidence and deciding unchanged — the filter changes only which exceptions are shown.

## Home: filter waiting outside your menu by queue (#2100)

The Home “Waiting in apps outside your menu” list now filters by queue — several waiting (more than one in that queue), one waiting, or all queues — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: outside-menu queues with several waiting / with one waiting / every outside-menu queue) that do not substring-match the waiting-queue buttons themselves (the #1963 lesson). All queues is the default, so the existing list stays as it was.

The rule is defined once in `kernel/menuwaits.ts` (`filterHiddenWaits`), using the same count each line states, so filter and lines never disagree; several waiting and one waiting partition the list. No `metrics.ts` or README change; no new events; what counts as waiting and where each line opens unchanged — the filter changes only which queues are shown.

## Prediction quality: filter the scorecard lines by queue (#2098)

The Analytics → Prediction quality “What it said, and what happened” scorecard lines that said something in the period now filter by queue — needs attention (no rate yet, or a stated range whose held range sits below what it claims), with a rate, no rate yet, outcome not known, refused by a person, or all lines — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: scorecard lines needing a look / with a rate / with no rate yet / with outcomes not known / with refusals by a person / every scorecard line) that do not substring-match the scorecard row buttons or “What cannot be scored yet, and why” (the #1963 lesson). All lines is the default, so the existing scorecard stays as it was; the headline, the nothing-said list and the cannot-be-scored list stay whatever queue is shown.

The rule is defined once in `kernel/predscore.ts` (`filterScoreRows`), using the same rate, claimed share, held range, outcome-not-known and refused facts each line states, so filter and rows never disagree; with a rate and no rate yet partition the lines, and a held range reaching its claim exactly does not need attention. No `metrics.ts` or README change; no new events; scoring, ranges and refusals unchanged — the filter changes only which scorecard lines are shown.

## Why did it move: filter the driver table by queue (#2096)

The Analytics → Why did it move driver table now filters its groups by queue — raised the figure, lowered it, no effect, new since the period before, gone since the period before, or all groups — with an N of M shown count, an empty-queue message, taller filter buttons on a phone, and the table scrolling sideways there. Filter buttons carry distinct Queue: accessible names (Queue: groups that raised the figure / that lowered the figure / with no effect on the figure / new since the period before / gone since the period before / every group in the split) that do not substring-match Show the split anyway, Show all / Show the top 8, or the figure, split and lane pickers (the #1963 lesson). All groups is the default, so the existing table stays as it was; the top-8 cap counts within the queue shown, and the All together total row always stays the whole figure whatever queue is shown.

The rule is defined once in `kernel/explain.ts` (`filterDrivers`), using the same total effect and before/now presence each driver row states, so filter and rows never disagree; raised, lowered and no effect partition the groups, at the same threshold the row shows as no effect. No `metrics.ts` or README change; no new events; the explanation, waterfall and stage hours unchanged — the filter changes only which driver rows are shown.

## Forecasts by slice: filter the slices by queue (#2094)

The Analytics → Forecasts “Forecasts by slice” table now filters its slices by queue — needs attention (the range is off, past forecasts leaning one way, or too few past weeks to check the range), range off, leaning one way, too few to check, checked and steady, or all slices — with an N of M shown count, an empty-queue message, taller filter buttons on a phone, and the table scrolling sideways there. Filter buttons carry distinct Queue: accessible names (Queue: forecast slices needing a look / whose range is off / leaning one way / with too few past weeks to check / checked and steady / every forecast slice) that do not substring-match the Client, Lane or Carrier dimension buttons, Show all shipments, the Measure picker or the slice row buttons (the #1963 lesson). All slices is the default, so the existing table stays as it was; the headline forecast and the Python panel stay whatever queue is shown, and the 40-row cap counts within the queue shown.

The rule is defined once in `kernel/mforecast.ts` (`filterForecastSlices`, with `rangeOff` now also driving the amber coverage text), using the same coverage and lean facts each slice row states, so filter and rows never disagree; needs attention and checked-and-steady partition the slices, exactly 65% or 95% of checked weeks inside the range is not off, and exactly 5 checked weeks is checked. No `metrics.ts` or README change; no new events; forecasts, ranges, coverage and leaning unchanged — the filter changes only which slice rows are shown.

## Forecast and space weeks table: filter the weeks by queue (#2092)

The Forecast and space “Weeks on the lane” table now filters its weeks by queue — needs attention (forecast above the space held, a minimum at risk or already short, suggested volume with no space held for it, or a carrier over the space held), forecast above space, minimum at risk, past weeks, coming weeks, or all weeks — with an N of M shown count, an empty-queue message, taller filter buttons on a phone, and the table already scrolling sideways there. Filter buttons carry distinct Queue: accessible names (Queue: lane weeks needing a look / forecast beyond what is held / whose minimum is at risk or short / already finished / from this week on / every week shown for this lane) that do not substring-match the lane queues, Agree this split, Record the allocation or Add practice allocations (the #1963 lesson). All weeks is the default, so the existing table stays as it was; the summary and allocations below stay the whole lane whatever queue is shown.

The rule is defined once in `kernel/allocation.ts` (`filterLaneWeeks`), using the same spaceShort, minAtRisk, unallocated and per-carrier short/over facts each week row states, so filter and rows never disagree; past and coming weeks partition the list, and exactly the space held needs no attention. No `metrics.ts` or README change; no new events; forecast, allocations, minimums, penalties and suggested splits unchanged — the filter changes only which week rows are shown.

## Risk cascade table: filter the nodes by queue (#2090)

The Risk cascade table now filters its nodes by queue for the day shown — needs attention (run out, or cover not recorded), run out, cover not recorded, drawing on cover, lost/recovering/back to normal, or all nodes — with an N of M shown count, an empty-queue message, taller filter buttons on a phone, and sideways table scroll there. Filter buttons carry distinct Queue: accessible names (Queue: cascade nodes needing a look / that have run out / with cover not recorded / drawing on cover / lost, recovering or back to normal / every cascade node) that do not substring-match Play/Pause, the day stops, or other controls on the screen (the #1963 lesson). All nodes is the default, so the existing table stays as it was; the picture, summary and run-out list stay the whole cascade whatever queue is shown.

The rule is defined once in `kernel/cascade.ts` (`filterCascadeNodes`), using the same `statusAt` state each row states for the day shown, so filter and rows never disagree; run out, cover not recorded, drawing on cover and lost/recovering/back to normal partition the nodes. No `metrics.ts` or README change; no new events; the cascade arithmetic is unchanged — the filter changes only which table rows are shown.

## Finance desk: filter the steps waiting by queue (#2088)

The Finance desk steps waiting for a person now filter to needs attention (needs your judgement, or a credit is in hand to record, answer or match), needs judgement, credit coming back, asking the carrier, approve to pay, or all steps, with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: finance steps needing a look / needing judgement / following a credit back / asking or chasing the carrier / approving an invoice to pay / every finance step waiting) that do not substring-match Check the invoices now, Let it propose, the step buttons, or Turn down (the #1963 lesson). All steps is the default, so the existing list and decision panel stay as they were whatever queue is shown.

The rule is defined once in `kernel/financeaudit.ts` (`filterFinanceSteps`), using the same step each waiting row states, so filter and rows never disagree; needs judgement, credit coming back, asking the carrier and approve to pay partition the steps. No `metrics.ts` or README change; no new events; proposing, approving, turning down and acting-alone rules are unchanged — the filter changes only which steps are shown.

## Spend categories: filter the categories table by queue (#2086)

The Categories table in Spend and category management now filters to needs attention (leakage, or supply risk 0.5 or more), strategic, bottleneck, leverage, routine, or all categories, with an N of M shown count, an empty-queue message, taller filter buttons on a phone, and the table scrolling sideways there. Filter buttons carry distinct Queue: accessible names (Queue: categories needing a look / strategic categories / bottleneck categories / leverage categories / routine categories / every category) that do not substring-match Set risk, Close, Save risk, Back to derived, or the sourcing-calendar queues on the same screen (the #1963 lesson). All categories is the default, so the existing table, Kraljic matrix and spend-by-client stay as they were whatever queue is shown.

The rule is defined once in `kernel/category.ts` (`filterCategoryRows`), using the same quadrant, leakage and supply-risk facts each category row states, so filter and rows never disagree; the four quadrants partition the categories. No `metrics.ts` or README change; no new events; category spend, risk, overrides and strategies are unchanged — the filter changes only which categories are shown.

## Contract reader: filter the terms read by queue (#2084)

The terms read from a carrier contract now filter to money (base rate or charge), free time (demurrage, detention or storage), who, where and when (carrier, lane, port or validity), or all terms, with an N of M shown count, an empty-queue message, taller filter buttons on a phone, and the table scrolling sideways there. Filter buttons carry distinct Queue: accessible names that do not substring-match Close, Choose a PDF or text file, Use the sample contract, Read with Claude, Read with rules only, or the Use checkboxes (the #1963 lesson). All terms is the default, so the existing list stays as it was.

The rule is defined once in `kernel/contract.ts` (`filterTerms`), using the same kind each term row states, so filter and rows never disagree; the three queues partition the terms. No `metrics.ts` or README change; no new events; reading, switching terms off and publishing are unchanged — publishing still covers every term not switched off, whatever queue is shown.

## EU carbon: filter the billed lines by queue (#2082)

The EU carbon billed lines now filter to needs attention (outside the contract or ask the carrier), outside the contract, ask the carrier, leg outside the EU, nothing to claim here, or all lines, with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names that do not substring-match Add a practice case, Open a recovery case, Draft the question, Save the price, or other controls on the screen (the #1963 lesson). All lines is the default, so the existing list and detail stay as they were, and the header counts and totals always stay the whole list whatever queue is shown.

The rule is defined once in `kernel/eucarbon.ts` (`filterCarbonLines`), using the same verdict and outside-EU facts each line states; needs attention and nothing-to-claim-here partition the lines. No `metrics.ts` or README change; no new events; checking, estimates, recovery cases and questions are unchanged — the filter changes only which lines are shown.

## EU freight data set: filter the eFTI element list by queue (#2080)

The EU freight data set elements for the chosen leg now filter to needs attention (missing), missing with a reason said, present, or all elements, with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names that do not substring-match Save the preparation file, the leg picker, or other controls on the screen (the #1963 lesson). All elements is the default, so the missing list and What is present stay as they were, and the present count and the preparation file always stay the whole data set whatever queue is shown.

The rule is defined once in `kernel/etrade.ts` (`filterEftiRows`), using the same value and note each element row states; needs attention and present partition the elements, and a missing element with a reason said is always in needs attention. No `metrics.ts` or README change; no new events; the data set, its sources and the preparation file are unchanged — the filter changes only which elements are shown.

## Parcels: filter the invoice audit line list by queue (#2078)

Each parcel invoice’s audit lines now filter to needs attention (not as the sheet), billed above the sheet, no parcel of ours, sheet version not on record, as the sheet, or all lines, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. Filter buttons carry distinct Queue: accessible names that do not substring-match other controls on the screen (the #1963 lesson). All lines is the default, so existing flows keep their rows, and the invoice summary above the filter always stays the whole invoice.

The rule is defined once in `kernel/parcel.ts` (`filterParcelAuditLines`), using the same flag and over amount each line states, with billed above the sheet over the same tolerance the audit itself uses; needs attention and as-the-sheet partition the lines. No `metrics.ts` or README change; no new events; importing, auditing and recovery findings unchanged — the filter changes only which lines are shown.

## Carrier scorecards: filter carriers by queue (#2076)

The Carrier scorecards list now filters to needs attention (no score, or a score resting on fewer than all five parts), no score, some parts, all five parts, scored, or all carriers, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. Filter buttons carry distinct Queue: accessible names that do not substring-match other controls on the screen (the #1963 lesson). All carriers is the default, and weights, scores, suggested splits and the review panel stay whatever queue is shown.

The rule is defined once in `kernel/carrierscore.ts` (`filterCarrierScores`), using the same score and rests-on facts each row states, so filter and rows never disagree; needs attention and all-five-parts partition the list, and scored is some-parts plus all-five. No `metrics.ts` or README change; no new events; scoring, weights and suggested splits unchanged.

## Customs tariff: filter the schedules imported list by queue (#2074)

The Schedules imported list on Customs tariff now filters to needs attention (sample rates or parts still missing), in use, sample, parts missing, older, or all schedules, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. Filter buttons carry distinct Queue: accessible names that do not substring-match other controls on the screen (the #1963 lesson). All schedules is the default, and the schedule in use stays whatever queue is shown.

The rule is defined once in `kernel/tariff.ts` (`filterSchedules`), using the same sample, parts-in and in-use facts each row states; in use, parts missing and older partition the list, and a sample schedule can also be in use. No `metrics.ts` or README change; no new events; importing, lookup, exemptions and duty are unchanged.

## Long horizon: filter the plan-by-quarter list by queue (#2072)

The Plan by quarter table on Long horizon now filters to needs attention (not enough everywhere), short somewhere, at risk somewhere, not judged somewhere, enough everywhere, or all quarters, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and the table already scrolling sideways there. Filter buttons carry distinct Queue: accessible names that do not substring-match other controls on the screen (the #1963 lesson). All quarters is the default, and the downloaded plan stays whole whatever queue is shown.

The rule is defined once in `kernel/longplan.ts` (`filterPlanQuarters`), using the same per-resource status each row states, a missing status counting as not judged as its cell shows; needs attention and enough everywhere partition the list, and a quarter can be short, at risk and not judged at once on different resources. No `metrics.ts` or README change; no new events; plan figures, gaps, scenarios and sign-off are unchanged.

## What explains it: filter the ranked factors list by queue (#2070)

The Factors ranked list on What explains it now filters to needs attention (no clear effect), clear effect, not clear, cannot be told apart, no comparison, or all factors, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. Filter buttons carry distinct Queue: accessible names that do not substring-match the outcome picker, Write with Claude, or the factor row buttons (the #1963 lesson). All factors is the default.

The rule is defined once in `kernel/factors.ts` (`filterRankedFactors`), using the same apartFrom and strongest facts each row states, in the row’s own order, so filter and rows never disagree; clear, not clear, cannot be told apart and no comparison partition the list. No `metrics.ts` or README change; no new events; the fit, shares, effects and ranges are unchanged.

## Tax by country: filter the rates-on-record list by queue (#2068)

The Tax by country Rates on record list now filters to needs attention (sample rates, not current law), VAT rates, US sales-tax rates, recorded rates, or all rates, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. The filter buttons carry distinct Queue: accessible names that do not substring-match Add practice markets, Add entity, Record rate, Remove or other controls on the screen (the #1963 lesson). The rule is defined once in `kernel/taxmarkets.ts` (`filterTaxRates`), using the same sample and country facts each row states, so filter and rows never disagree; sample and recorded partition the list, as do VAT and US sales tax, and a rate can be both sample and US sales tax. All rates is the default. No metrics or README change; no new events; rates, sources, entities and billing unchanged.

## Master data items: filter the item list by queue (#2066)

The Master data Items list now filters to needs attention (no package size on file, so the planner packs it on a guess, or no gross weight), no size, no weight, handling marked, size and weight on file, or all items, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. The filter buttons carry distinct Queue: accessible names that do not substring-match Import items from Excel, Add item, Edit, Remove or other controls on the screen (the #1963 lesson). The rule is defined once in `kernel/product.ts` (`filterProducts`), using the same size, weight and handling facts each row states, so filter and rows never disagree; needs attention and size-and-weight-on-file partition the list, and an item can be both no size and no weight. All items is the default, and the Find an item search counts within the queue shown. No metrics or README change; no new events; items, guesses, import and editing unchanged.

## Stock moves weighed by cost: filter the items at risk by queue (#2064)

The weighed-by-cost comparison on Stock by site now filters its items at risk to needs attention (a move is suggested or an option could not be costed), move suggested, an option not costed, doing nothing cheapest, or all items at risk, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. The filter buttons carry distinct Queue: accessible names that do not substring-match Stock by site, Use sample stock records, Save costs or other controls on the screen (the #1963 lesson). The rule is defined once in `kernel/transfercost.ts` (`filterItemPlans`), using the same action and not-costed facts each item states, so filter and rows never disagree; move suggested and doing nothing cheapest partition the list, and an item can be both move suggested and not costed. All items at risk is the default, and the summary count above the filter always stays the whole list. No metrics or README change; no new events; weighing, costs, suggestions and approval rules unchanged, and nothing is moved or ordered from the filter.

## My work: filter the open-with-me list by queue (#2062)

The open-with-me exception list on My work now filters to needs attention (past its clock or due within 2 hours), past the clock, due within 2 hours, not yet acknowledged, due later, or all open with me, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table scrolls sideways there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Team workload, Playbook drafts, How you decide, Learned from my work, Hand over my shift, Acknowledge, Work it or Show all. The rule is defined once in `kernel/work.ts` (`filterMyWork`), using the same clock (`dueAt`) and the same past-the-clock / due-within-2-hours boundaries the My work header counts use — the header now counts through the same queues — so filter and header never disagree; past the clock, due within 2 hours and due later partition the list, and exactly now is due within 2 hours, not past. The filter changes only which exceptions are shown, all open with me is the default, and Show all counts within the queue shown. No metrics or README change; no new events; assignment, acknowledging and the team queue are unchanged.

## Agents: filter the waiting-for-a-person list by queue (#2060)

The waiting-for-a-person proposal list on Agents' everyday work now filters to needs attention (spends money, cost not known, or contacts someone), spends money, contacts someone, spends nothing and contacts nobody, or all waiting, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Look now, Stop all agents, Approve, I did something else, Refuse or Show all. The rule is defined once in `kernel/agents/book.ts` (`filterWaitingProposals`), using the same money and contacts facts each proposal card states, so filter and cards never disagree; needs attention and spends-nothing-contacts-nobody partition the list, and a proposal whose cost is not known needs attention. The filter changes only which proposals are shown, all waiting is the default, and Show all counts within the queue shown. No metrics or README change; no new events; proposing, approving, refusing and acting-alone rules are unchanged.

## Carrier desk: filter the bookings-to-decide list by queue (#2058)

The Carrier desk's bookings-to-decide list now filters to needs attention (planned after the required date, or a leg with no carrier option), planned late, no carrier on a leg, ready and on time, or all waiting, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Look for carriers, Approve and book, Refuse or Ask Claude. The rule is defined once in `kernel/bookingagent.ts` (`filterWaitingBookings`), using the same planned/required dates and per-leg options each proposal card states, so filter and cards never disagree; needs attention and ready-and-on-time partition the list, and exactly on the required date is not late. The filter changes only which bookings are shown, and all waiting is the default. No metrics or README change; no new events; proposing, approving, refusing and booking-alone rules are unchanged, and bookings stay simulated in the sandbox.

## Marketplace: filter your lane requests by queue (#2056)

The Marketplace “Your lane requests” list now filters to needs attention (still open, not practice-awarded, and no live quote yet), open, with live quotes, finished (closed or practice-awarded), or all requests, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Post a lane request, Add practice quotes or Close the request. The rule is defined once in `kernel/marketplace.ts` (`filterMarketRequests`), using the same closed/awarded state each request card states and the live-provider count from the same `compare` the card uses, so filter and cards never disagree; open and finished partition the list. The filter changes only which requests are shown, and all requests is the default. No metrics or README change; no new events; posting, quoting, closing and practice award rules are unchanged.

## Compare providers: filter the lane list by queue (#2054)

The Compare providers lane list now filters to needs attention (too few ranked providers to rank the lane, or a provider too thin to rank), too few to rank, has a thin provider, ranked, or all lanes, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, each lane table scrolls sideways there instead of squeezing, and the filter buttons carry distinct Queue: accessible names that do not substring-match the show-lanes control. The rule is defined once in `kernel/providercompare.ts` (`filterLanes`), using the same ranked count against `MIN_PEERS` and thin facts each lane caption and row state, so filter and rows never disagree; too few to rank and ranked partition the lanes, and a ranked lane with a thin provider still needs attention. The filter changes only which lanes are shown, all lanes is the default, and the busiest-lanes cap now counts within the queue shown. No metrics or README change; no new events; measures, ranking and reported figures are unchanged, and reported figures are still never mixed into the measured ones.

## Fields read: filter the read-fields list by queue (#2052)

The fields read from a document now filter to needs attention (the reader is unsure, or Claude's check disagrees), unsure, Claude disagrees, sure, or all fields, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table already scrolls sideways there, and the filter buttons carry distinct Queue: accessible names that do not substring-match the confirm, check, discard or value controls. The rule is defined once in `kernel/docread.ts` (`filterReadFields`), using the same confidence against `SURE` and check verdict each row states, so filter and rows never disagree; needs attention and sure partition the fields, and a field can be both unsure and disagreed with. The filter changes only which fields are shown, and all fields is the default. No metrics or README change; no new events; reading, editing, checking and confirming are unchanged.

## Customs papers: filter the import list by queue (#2050)

The imports in Audit → Customs papers now filter to needs attention, no papers yet, asked and waiting, ready, or all imports, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match the Customs desk or row controls. The rule is defined once in `kernel/customsready.ts` (`filterReadyRows`), using the same ready, gap-kind and waiting facts each row states, so filter and rows never disagree; needs attention and ready partition the imports, and an optional gap alone never makes an import need attention. The filter changes only which imports are shown. No metrics or README change; no new events; readiness, gaps, drafts and asking are unchanged.

## Own index: filter the lane-week list by queue (#2048)

The lane weeks in Analytics → Own market index now filter to needs attention (no usable series that week), too few prices, usable, or all lane weeks, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table scrolls sideways there, and the filter buttons carry distinct Queue: accessible names that do not substring-match the series or week controls. The rule is defined once in `kernel/ownindex.ts` (`filterIndexRows`), using the same thin fact each cell states over the series currently shown, so filter and rows never disagree; needs attention and usable partition the lane weeks, and a week can be both too few prices and usable. The filter changes only which lane weeks are shown. No metrics or README change; no new events; series, weeks, thin thresholds and the rate-card comparison are unchanged.

## Before paying: filter the invoice list by queue (#2046)

The waiting invoices in Freight audit → Before paying now filter to needs attention, past due, due within a week, due later, no due date, or all invoices, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match other controls on the screen. The rule is defined once in `kernel/beforepaying.ts` (`filterPayRows`), using the same outcome and due day each row states, so filter and rows never disagree; past due, due within a week, due later and no due date partition the waiting rows, and a decided invoice is in no queue but all. The filter changes only which rows are shown: checking and approving still cover every invoice they covered before. No metrics or README change; no new events; disputing and copies are unchanged.

## News to check: filter the leads list by queue (#2044)

The waiting leads in Radar → News to check now filter to several sources, one source, with a free-model note, or all leads, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match other controls in the section. The rule is defined once in `kernel/worldnews.ts` (`filterLeads`), using the same source count and free-model note each lead row states, so filter and rows never disagree; several-sources and one-source partition the leads. No metrics or README change; no new events; grouping, confirming and dismissing are unchanged.

## Exporter pack: filter the document differences list by queue (#2042)

The document differences in the Exporter document pack now filter to quantity (pieces / gross weight), value and terms, parties (shipper / consignee), HS codes, or all differences, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match other controls in the section. The rule is defined once in `kernel/exporter.ts` (`filterDifferences`), using the same field each difference row states, so filter and rows never disagree; the four queues partition the differences. No metrics or README change; no new events; comparison, classification suggestions and the duty estimate are unchanged.

## Executive pulse: filter the measures list by queue (#2040)

The measures in the Executive home Pulse now filter to needs attention (a real change for the worse), improved (a real change for the better), no better or worse, or all measures, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match other controls in the section. The process-health radial stays as it is, whatever queue is shown. The rule is defined once in `kernel/execpulse.ts` (`filterPulseRows`), using the same change mark each measure row states, so filter and rows never disagree; needs attention, improved and no better or worse partition the measures. No metrics or README change; no new events; figures, ranges, marks and the radial are unchanged.

## Weekly digests: filter the digest lines by queue (#2038)

The lines in Weekly digests now filter to needs attention (warning lines), good news, other lines, or all lines, across every section, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match the role buttons, the open links or Word it with Claude. The As a message text always stays the whole digest, whatever queue is shown. The rule is defined once in `kernel/digest.ts` (`filterDigestItems`), using the same tone each line states, so filter and lines never disagree; warning, good-news and other lines partition the digest. No metrics or README change; no new events; digest contents, roles and wording rules are unchanged.

## Warehouse bill: filter the bill line list by queue (#2036)

The warehouse customer bill line list, the same table in Warehouse and in the customer's portal, now filters to storage, handling (receiving and putaway, picking and dispatch), tasks, the minimum top-up, or all lines, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table scrolls sideways there, and the filter buttons carry distinct Queue: accessible names that do not substring-match other controls on either screen. The bill total always stays the whole bill, whatever queue is shown. The rule is defined once in `kernel/wms.ts` (`filterBillLines`), using the same kind each line states, so filter and rows never disagree; the four kind queues partition the lines. No metrics or README change; no new events; billing, rates, the minimum and approval are unchanged.

## Data sources: filter the inputs list by queue (#2034)

The inputs list in Sim & data → Data sources now filters to inputs needing attention (no live feed yet: simulated today or entered by hand), simulated, manual, connected, AI, or all inputs, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match other controls on the screen. The rule is defined once in `kernel/sourcemap.ts` (`filterSources`), using the same kind each row states, so filter and rows never disagree; the four kind queues partition the list. No metrics or README change; no new events; the source map text and seams are unchanged.

## Portal warehouse: filter the goods-coming-in notices by queue (#2032)

The goods-coming-in notices list in the client portal warehouse view now filters to notices needing attention (a difference between expected and received pallets), expected, being put away, stored, or all notices, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Send the notice, Send the request or Add an item. The rule is defined once in `kernel/wms.ts` (`filterNotices`), using the same status and differences facts each row states, so filter and rows never disagree; the three status queues partition the list. No metrics or README change; no new events; notices, receiving, putaway and the client-safe copy are unchanged, and nothing internal is shown.

## Market figures: filter the series list by queue (#2030)

The Market figures, by source and lane list in Freight spend now filters to series needing attention (out of date), out-of-date series, practice figures, trend indexes, up-to-date series, or all series, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Enter a market figure, Import from Excel or CSV, Bring in pooled benchmarks, Change, Save, Defaults or Cancel. The rule is defined once in `kernel/market.ts` (`filterMarketSeries`), using the same stale, practice and unit facts each series card states, so filter and cards never disagree; out-of-date and up-to-date partition the list. No metrics or README change; no new events; market figure, staleness and above-market rules are unchanged.

## Freight spend: filter the breakdown list by queue (#2028)

The breakdown list in Freight spend (by carrier, lane, mode or charge type) now filters to groups needing attention (leakage or not matched to a shipment), groups with leakage, the not-matched group, groups with no leakage, or all groups, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table scrolls sideways there instead of squeezing, and the filter buttons carry distinct Queue: accessible names that do not substring-match the Carrier, Lane, Mode or Charge type dimension buttons. The rule is defined once in `kernel/spend.ts` (`filterSpendGroups`), using the same leakage figure and not-matched key each row states, so filter and rows never disagree; with-leakage and no-leakage partition the list. No metrics or README change; no new events; spend, leakage and benchmark rules are unchanged, and leakage stays part of spend, never added to it.

## Cost to serve: filter the by-group list by queue (#2026)

The by-group list in Cost to serve (by client, lane, mode or carrier) now filters to groups needing attention (shipments at a loss or below the target margin), groups with shipments at a loss, groups below target, groups at or above target, or all groups, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table scrolls sideways there instead of squeezing, and the filter buttons carry distinct Queue: accessible names that do not substring-match the By client/lane/mode/carrier group buttons or Set times and rates. The rule is defined once in `kernel/costserve.ts` (`filterServeGroups`), using the same losing-shipments count and reprice-to-target fact each row states, so filter and rows never disagree; below target and at or above target partition the list. No metrics or README change; no new events; contribution, margin, target and estimate rules are unchanged, and measured and estimated figures stay apart.

## Should-cost tolls: filter the toll list by queue (#2024)

The toll list in Freight audit → Should-cost → Tolls now filters to tolls checked before the latest 1 April fee revision (may be out of date), tolls checked since the revision, tolls with plazas not recorded, or all tolls, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table scrolls sideways there instead of squeezing, and the filter buttons carry distinct Queue: accessible names that do not substring-match Save the toll or Import tolls from a sheet. The rule is defined once in `kernel/shouldcost.ts` (`filterTolls`), using the same `aprilBefore` revision meaning the estimate already flags and the plazas fact each row states, so filter and rows never disagree; stale and checked-since partition the list. No metrics or README change; no new events; toll entry, import and estimate rules are unchanged.

## Network design: filter the flow list by queue (#2022)

The chosen layout’s route-of-each-flow list in Twin → Network design now filters to flows on a new route, flows keeping today’s route, flows whose chosen route has a leg planned from distance, or all flows, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Today, the Option buttons, or Prove the cheapest layout. The rule is defined once in `kernel/netdesign.ts` (`filterFlows`), using the same chosen-route, current-route and planned-leg facts each row states and the same moved meaning as the layout’s moved count, so filter and rows never disagree. No metrics or README change; no new events; layout search, solver, costs and routes are unchanged.

## Bill of lading record: filter the fields list by queue (#2020)

The bill of lading fields list, on the draft and the issued bill alike, now filters to fields still missing, fields held, or all fields, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Attach practice papers, Record the issue, Record a transfer, Record the surrender, Return to paper or Save the preparation file. The rule is defined once in `kernel/etrade.ts` (`filterBillFields`), using the same value fact each row states (null is missing), so filter and rows never disagree and the summary count counts through it. No metrics or README change; no new events; drafting, issuing, transfer and surrender are unchanged, and the record stays practice only.

## Dispute pack: filter the evidence list by queue (#2018)

The dispute pack evidence list in freight audit now filters to lines with evidence not held, complete lines, lines with proof of delivery, lines with a contract passage, or all lines, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Print or save as PDF, Download the letter, or Download the evidence list. The rule is defined once in `kernel/dispute.ts` (`filterPackLines`), using the same missing, proof-of-delivery and passage facts each line states, so filter and rows never disagree. No metrics or README change; no new events; pack contents, letter and export are unchanged, and the printed pack still shows every line.

## City no-entry hours: filter the window list by queue (#2016)

The City no-entry hours list in Trip planning now filters to heavy trucks, medium trucks, light trucks, sample windows, or all windows, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table scrolls sideways there instead of squeezing, and the filter buttons carry distinct Queue: accessible names that do not substring-match Remove, Add no-entry hours, Add sample no-entry hours, Save speeds and rests or the Applies to truck-size checkboxes. The rule is defined once in `kernel/roadtime.ts` (`filterWindows`), using the same vehicles and sample facts each row states, so filter and rows never disagree. No metrics or README change; no new events; adding, removing and applying no-entry windows are unchanged, and sample windows stay sandbox-only.

## My latest alerts: filter the alert list by queue (#2014)

The My latest alerts list in Alert settings now filters to failed, held (not sent), waiting for quiet hours, sent, or all alerts, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Save my alerts, Add or Replace channel, or Remove. The rule is defined once in `kernel/alertsettings.ts` (`filterMyAlerts`), using the same status each alert row states, so filter and rows never disagree. No metrics or README change; no new events; alert settings, channels and recording are unchanged.

## Branch decisions: filter the decided-in-the-branch list by queue (#2012)

The What was decided in the branch list in Compare and bring back now filters to can come back (a person’s own decision that still fits today), cannot come back, simulated (stays in the branch), or all decisions, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Close, Play 200 futures or Bring back the chosen decisions. The rule is defined once in `kernel/branchmerge.ts` (`filterDecisions`), using the same simulated fact and stillFits verdict each row states, so filter and rows never disagree. No metrics or README change; no new events; comparing, picking and bringing decisions back as proposals are unchanged, and a simulated decision still can never be picked.

## Lane SLA overrides: filter the override list by queue (#2010)

The Lane overrides list in SLA thresholds now filters to sets customs time, sets ETA drift, sets milestone grace, sets every value, or all overrides, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table already scrolls sideways there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Remove or Save lane values. The rule is defined once in `kernel/sla.ts` (`filterLaneOverrides`), using the same override values each row states, so filter and rows never disagree. No metrics or README change; no new events; thresholds, lane values, saving and removing are unchanged.

## Team notes: filter the notes list by queue (#2008)

The Team notes list on a shipment, exception or claim now filters to needs attention (mentions me, not seen yet), mentions someone, edited, or all notes, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the filter buttons carry distinct Queue: accessible names that do not substring-match Add a note, Edit or Mark as seen. The rule is defined once in `kernel/notes.ts` (`filterNotes`), using the same mentions, opened-by and edited facts each note states, so filter and rows never disagree. No metrics or README change; no new events; adding, editing, mentions and marking seen are unchanged, and notes stay internal, never shown to clients.

## Team workload: filter the by-person list by queue (#2006)

The Team workload by-person list now filters to needs attention (past the clock), has open work, clear, or all people, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the table already scrolls sideways there, and the filter buttons carry distinct Queue: accessible names. The rule is defined once in `kernel/workload.ts` (`filterPeople`), using the same open and past-the-clock counts each row states, so filter and rows never disagree. No metrics or README change; no new events; shift grouping, pace, rebalance suggestions and assigning are unchanged.

## Cost of lateness: filter the client and site lists by queue (#2004)

The Cost of lateness client and site lists now filter to needs attention (nothing set), costs set, or all clients and sites, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, the tables already scroll sideways there, and the filter buttons carry distinct Queue: accessible names. The rule is defined once in `kernel/lateness.ts` (`filterLatenessRows`), using the same set/nothing-set fact each row states, so filter and rows never disagree. No metrics or README change; no new events; entering, saving and clearing costs and the fallback assumption are unchanged.

## Files brought in: filter the import list by queue (#2002)

The Connect your data → Files brought in list now filters to needs attention (rows refused), nothing refused, practice files, or all files, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. Filter buttons carry distinct accessible names (Queue: files with refused rows / Queue: files with nothing refused / Queue: practice files brought in / Queue: every file brought in) that do not substring-match the file rows or the take-out controls — the docmake lesson from #1963. The rule is defined once in `kernel/datafeeds.ts` (`filterImports`), using the same refused and practice facts each row states, so filter and rows never disagree; needs attention and nothing refused partition the list, and a practice file sits in the practice queue whatever was refused in it. No `metrics.ts` or README change; no new events; importing, opening a file and taking one back out unchanged.

## Retention: filter the personal-data kinds list by queue (#2000)

The How long personal data is kept list now filters to changed from the default, still at the default, kept a year or more, kept under a year, or all kinds, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. Filter buttons carry distinct accessible names (Queue: kinds changed from their default period / Queue: kinds still at their default period / Queue: kinds kept a year or more / Queue: kinds kept under a year / Queue: every kind of personal data) that do not substring-match Save the periods or the days-kept inputs — the docmake lesson from #1963. The rule is defined once in `kernel/privacy.ts` (`filterRetentionKinds`), using the same days and default facts each row states, so filter and rows never disagree; changed and at-the-default partition the list, as do a year or more and under a year, and exactly 365 days is a year or more. No `metrics.ts` or README change; no new events; periods, defaults, saving and purging unchanged.

## What changed: filter the findings list by queue (#1998)

The Analytics → What changed findings list now filters to declines, improvements, other changes, explained by a narrower change, or all changes, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. Filter buttons carry distinct accessible names (Queue: declines this week / Queue: improvements this week / Queue: other changes this week / Queue: changes explained by a narrower one / Queue: every change this week) that do not substring-match the Explain or Shipments-behind-it controls on the screen — the docmake lesson from #1963. The rule is defined once in `kernel/changes.ts` (`filterFindings`), using the same verdict and explained-by meanings `headline()` groups and the summary counts, so filter, sections and summary never disagree; the four queues partition the findings, and a wider finding explained by a narrower one sits in the explained queue whatever its verdict. No `metrics.ts` or README change; no new events; scan, verdict, ranking and explanation rules unchanged.

## Saved scenarios: filter the saved list by queue (#1996)

The Saved scenarios list now filters to makes deliveries late, no extra late, with recovery moves, no recovery moves, or all saved, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways there instead of squeezing. Filter buttons carry distinct accessible names (Queue: saved runs that add late deliveries / Queue: saved runs that add no late deliveries / Queue: saved runs with recovery moves / Queue: saved runs with no recovery moves / Queue: every saved run) that do not substring-match Run this scenario, Save scenario, Load or Remove — the docmake lesson from #1963. The rule is defined once in `kernel/scenario.ts` (`filterSavedScenarios`), using the same extra-late and moves facts each row states, so filter and rows never disagree; makes-late and no-extra-late partition the list, as do with-moves and no-moves. No `metrics.ts` or README change; no new events; running, saving, loading and removing scenarios unchanged.

## Accounting export: filter the voucher list by queue (#1994)

The Accounting export voucher list now filters to needs attention, sales, credit notes, purchase, payment, or all vouchers, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways there instead of squeezing. Filter buttons carry distinct accessible names (Queue: vouchers that do not balance / Queue: sales vouchers / Queue: credit-note vouchers / Queue: purchase vouchers / Queue: payment vouchers / Queue: every voucher in the period) that do not substring-match Download Tally XML or Download journal CSV — the docmake lesson from #1963. The rule is defined once in `kernel/acctexport.ts` (`filterVouchers`), using the same kind each row states and the same `balanced` meaning as the summary’s do-not-balance count, so filter, rows and summary never disagree; sales, credit notes, purchase and payment partition the list, and needs attention is the unbalanced vouchers. No `metrics.ts` or README change; no new events; voucher building, totals, download and recording rules unchanged — the files still carry every voucher in the period, whatever queue is shown.

## Diesel prices: filter the week list by queue (#1992)

The Diesel prices week list now filters to rose, fell, steady or first recorded, or all weeks, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways there instead of squeezing. Filter buttons carry distinct accessible names (Queue: diesel weeks dearer than the previous recorded week / Queue: diesel weeks cheaper than the previous recorded week / Queue: diesel weeks level with the previous recorded week, or the first recorded / Queue: every recorded diesel week) that do not substring-match Save the price or Import from a sheet — the docmake lesson from #1963. The rule is defined once in `kernel/surcharges.ts` (`filterDieselWeeks`), comparing each week with the previous recorded week rather than the previous calendar week, so a missing week invents no movement and filter and rows never disagree; the first recorded week sits in steady, and rose, fell and steady partition the list. No `metrics.ts` or README change; no new events; entering, importing and surcharge rules unchanged.

## Playbook drafts: filter the waiting list by queue (#1990)

The Playbook drafts waiting-for-review list now filters to new kinds of case (nothing published yet), drafts changed since the version published, or all waiting, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. Filter buttons carry distinct accessible names (Queue: waiting drafts for kinds of case with nothing published yet / Queue: waiting drafts changed since the version published / Queue: every draft waiting for review) that do not substring-match Publish to the team, Set aside, Withdraw or Fill in practice handling — the docmake lesson from #1963. The rule is defined once in `kernel/knowhow.ts` (`filterWaitingDrafts`), using the same published-topic meaning each draft card already states, so filter and cards never disagree; new and changed partition the waiting list. No `metrics.ts` or README change; no new events; draft, publish, set-aside and withdraw rules unchanged.

## S&OE weekly bridge: filter the short-term actions list by queue (#1988)

The S&OE weekly bridge Short-term actions list now filters to needs attention, open, finished, or all actions, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. Filter buttons carry distinct accessible names (Queue: short-term actions still open past their due day / Queue: short-term actions still open / Queue: short-term actions done or dropped / Queue: every short-term action this week) that do not substring-match Mark done, Record action or Suggest an action — the docmake lesson from #1963. The rule is defined once in `kernel/soe.ts` (`filterSoeActions`), using the same status and due day each row states, so filter and rows never disagree; needs attention is still open and past its due day, an action due today is not yet past due, and open and finished partition the list. No `metrics.ts` or README change; no new events; action, decision and bridge rules unchanged.

## Client portal demand forecast: filter the forecast lines by queue (#1986)

The client portal demand forecast panel now filters its forecast lines to a proposal waiting for the planner, proposals all decided, no proposal yet, or all lines, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. Filter buttons carry distinct accessible names (Queue: forecast lines with a proposal waiting for your planner / Queue: forecast lines whose proposals are all decided / Queue: forecast lines with no proposal yet / Queue: every forecast line) that do not substring-match the Comment or Send controls — the docmake lesson from #1963. The rule is defined once in `kernel/demand.ts` (`filterPortalLines`), using the same proposal status each line already states, so filter and rows never disagree; waiting, decided and no proposal partition the lines, and a line with a proposal still waiting is in the waiting queue even when an earlier proposal on it was decided. No `metrics.ts` or README change; no new events; sharing, proposal and decision rules unchanged, and nothing client-unsafe is shown.

## What worked last time: filter the past-actions list by queue (#1984)

The "What worked last time" panel beside an exception now filters its past actions to saved most deliveries, saved half or fewer, not yet delivered, or all actions, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. Filter buttons carry distinct accessible names (Queue: past actions that saved most deliveries / Queue: past actions that saved half or fewer deliveries / Queue: past actions with no delivery yet / Queue: every past action) that do not substring-match the practice-history button or the case reference buttons — the docmake lesson from #1963. The rule is defined once in `kernel/precedent.ts` (`filterSuggestions`), using the same delivered and saved rate each row states, so filter and rows never disagree; saved most, saved half or fewer and not yet delivered partition the list, exactly half saved is in the half-or-fewer queue, and an action with nothing delivered yet is in neither saved queue. No `metrics.ts` or README change; no new events; matching, ranking, ranges and practice-history rules unchanged.

## Cargo sensor limits: filter the client list by queue (#1982)

The Cargo sensor limits by client list now filters to temperature judged, humidity judged, shock judged, door or light judged, or all clients, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. Filter buttons carry distinct accessible names (Queue: clients whose temperature is judged / Queue: clients whose humidity is judged / Queue: clients whose shock is judged / Queue: clients whose door or light is judged / Queue: every client with sensor limits) that do not substring-match Change, Save limits, Clear, Cancel or the sample-readings controls — the docmake lesson. The rule is defined once in `kernel/sensors.ts` (`filterClientLimits`), using the same limit fields each row states, so filter and rows never disagree; a grace period on its own judges nothing and puts a client in no queue but all. No `metrics.ts` or README change; no new events; setting, clearing and judging limits unchanged.

## Security and privacy: filter the AI-per-client list by queue (#1980)

The AI-for-each-client switch list now filters to AI off, own switch off, AI on, or all clients, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the team-wide switch stays visible above the filtered list. Filter buttons carry distinct accessible names (Queue: clients with AI switched off / Queue: clients whose own switch is off / Queue: clients with AI still on / Queue: every client in the AI list) that do not substring-match the AI checkboxes or other controls on the screen — the docmake lesson. The rule is defined once in `kernel/aipolicy.ts` (`filterAiClients`), using the same own-switch and team-wide facts each row states, so filter and rows never disagree; AI off and AI on partition the list, and a client off only by the team-wide switch is not in the own-switch queue. No `metrics.ts` or README change; no new events; switching, guard and history rules unchanged.

## Electric planner: filter the road legs by queue (#1978)

The electric truck planner road-leg table now filters to needs attention (distance unavailable, not feasible, or no diesel price), feasible, saves money, saves carbon, or all legs, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways. Filter buttons carry distinct accessible names (Queue: electric road legs …) that do not substring-match the Add stop, Save for this client or other controls on the screen — the docmake lesson. The rule is defined once in `kernel/electric.ts` (`filterElectricLanes`), using the same distance, feasibility, diesel price and saved figures each row states, so filter and rows never disagree; a leg saving exactly zero money or carbon is in neither savings queue. No metrics or README change; no new events; charging, cost and carbon rules unchanged.

## IBP monthly cycle: filter the cycle picker by queue (#1976)

The IBP monthly cycle picker now filters to needs attention (not signed yet), awaiting sign-off, no decision yet, signed, or all cycles, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. Filter buttons carry distinct accessible names (Queue: cycles not signed yet / Queue: cycles with an unsigned decision / Queue: cycles still to decide / Queue: cycles already signed / Queue: every monthly cycle) that do not substring-match the Open cycle or other controls on the screen — the docmake lesson. The rule is defined once in `kernel/ibpcycle.ts` (`filterCycles`), using the same decision and signed facts each cycle states, so picker and detail never disagree; a cycle with no decision yet is in neither the awaiting sign-off nor the signed queue, and needs attention and signed partition the list. No `metrics.ts` or README change; no new events; stages, assumptions, scenarios, decision and sign-off rules unchanged.

## Exposure: filter the what-may-act-alone list by queue (#1974)

The Exposure detail list now filters to not earned yet, spends money, spends nothing, earned acting alone, or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. Filter buttons carry distinct accessible names (Queue: …) that do not substring-match the How it adds up or Save the shared limit controls on the screen — the docmake lesson. The rule is defined once in `kernel/exposure.ts` (`filterChannels`), using the same per-day spend and earned-acting-alone facts each row states, so filter and rows never disagree; spends money and spends nothing partition the list, and so do earned and not earned yet. No metrics or README change; no new events; limits, worst-day and earning rules unchanged.

## Month-end: filter the kept forecasts by queue (#1972)

The Month-end Forecasts kept table now filters to missed a range, inside every range, month not over, or all kept, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways instead of squeezing. Filter buttons carry distinct accessible names (Queue: …) that do not substring-match the Keep this forecast control on the screen. The rule is defined once in `kernel/monthend.ts` (`filterKeptForecasts`), using the same finished-month and inside-the-range facts each row states, so filter and rows never disagree; a forecast whose month is not over is never in a scored queue, and the three queues partition the list. No metrics or README change; no new events; keeping, scoring and forecast rules are unchanged, and measured and estimated figures stay separate.

## Client webhooks: filter the webhook list by queue (#1970)

The Client webhooks list now filters to needs attention, paused, failing, working, or all webhooks, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways instead of squeezing. Filter buttons carry distinct accessible names that do not substring-match the existing Add webhook, Resume, Remove or Done controls in the same section. The rule is defined once in `kernel/webhooks.ts` (`filterWebhooks`), using the same hookState and failures facts each row states, so filter and rows never disagree; a paused webhook is never in the failing or working queues, and needs-attention and working partition the list. No metrics or README change; no new events; adding, resuming, removing and the attempts list are unchanged.

## CBAM data pack: filter the pack rows by queue (#1968)

The CBAM pack rows table now filters to needs attention, no covering answer, default values, not verified, no gaps, or all rows, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways instead of squeezing. Filter buttons carry distinct accessible names (Queue: …) that do not substring-match the existing Download, Remove or Save controls on the screen. The rule is defined once in `kernel/cbam.ts` (`filterPackRows`), using the same answer, basis, verification and gaps facts each row states, so filter and rows never disagree; a row with no covering answer is never in the no-gaps queue, and needs-attention and no-gaps partition the rows. No metrics or README change; no new events; pack totals, downloads, goods-line and producer-answer rules are unchanged, and the filter changes only which rows are shown, never the pack itself.

## Feed keys: filter the key list by queue (#1966)

The Feed keys list now filters to working, expiring soon, never used, expired, revoked, or all keys, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways instead of squeezing. Filter buttons carry distinct accessible names that do not substring-match the existing Make key, Copy or Revoke controls in the same section. The rule is defined once in `kernel/feedkeys.ts` (`filterFeedKeys`), using the same state, days-left and last-used facts each row states, so filter and rows never disagree; an expired or revoked key is never in the expiring-soon or never-used queues. No metrics or README change; no new events; key making, showing once and revoking are unchanged.

## Documents made: filter the made list by queue (#1962)

The shipment Documents made list now filters to fields left blank, complete, lorry receipts, delivery challans, shipping instructions, packing lists, or all documents, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways instead of squeezing. The rule is defined once in `kernel/docmake.ts` (`filterMadeDocs`), using the same kind and missing-fields facts each row states, so filter and rows never disagree. No metrics or README change; no new events; making, printing and numbering documents are unchanged.

## Lanes: filter the lane list by queue (#1964)

The Master data lanes list now filters to added by the team, sample, for a client, any client, or all lanes, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways instead of squeezing. The rule is defined once in `kernel/lanes.ts` (`filterLanes`), using the same source and client-scope facts each row states, so filter and rows never disagree; a lane naming clients is never in the any-client queue. No metrics or README change; no new events; lane adding, removing, routing and weather warnings are unchanged.

## Sensor keys: filter the key list by queue (#1960)

The cargo sensor keys list now filters to active, never used, revoked, or all keys, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways instead of squeezing. The rule is defined once in `kernel/sensorlinks.ts` (`filterSensorKeys`), using the same revoked and last-used facts each key row states, so filter and rows never disagree; a revoked key is never in the never-used queue. No metrics or README change; no new events; key making, showing once and revoking are unchanged.

## Decarbonisation: filter the levers table by queue (#1958)

The decarbonisation levers table now filters to chosen, saves money, costs money, not priced, or all levers, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the lever assumptions follow the same queue. The rule is defined once in `kernel/decarbon.ts` (`filterLevers`), using the same chosen flag and internal cost a tonne each lever row states, so filter and rows never disagree. No metrics or README change; no new events; target, lever, cost-curve and measured/estimated rules are unchanged.

## Practice stock age: filter the item list by queue (#1956)

The practice stock-age list now filters to needs attention (91+ days or date unknown), 91+ days, date unknown, or all items, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there and the table scrolls sideways. The rule is defined once in `kernel/wmsage.ts` (`filterAgeRows`), using the same 91+ band and unknown count each item row states, so filter and rows never disagree. No metrics or README change; no new events; stock-age bands, sandbox gating and putaway rules are unchanged.

## Peers: filter the ranking list by queue (#1954)

The Peers ranking list now filters to the bottom quarter, the middle half, the top quarter, or all rankings, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. The rule is defined once in `kernel/peers.ts` (`filterRankings`), using the same percentile each ranking row states, where 100 is the best of its group, so filter and rows never disagree. No metrics or README change; no new events; ranking, measure and peer-group rules are unchanged.

## Branches: filter the branch list by queue (#1952)

The Branches panel now filters to branches made from Live, branches made from Sandbox, or all branches, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the panel fits a phone width. The rule is defined once in `kernel/branches.ts` (`filterBranches`), using the same workspace each branch row states, so filter and rows never disagree. No metrics or README change; no new events; making, opening, comparing, moving on and throwing away branches are unchanged.

## Team: filter the members list by queue (#1950)

The Team members list now filters to admins, contributors, viewers, those not signed in yet, or all members, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/team.ts` (`filterMembers`), using the same role and last-signed-in facts each member row states, so filter and rows never disagree. No metrics or README change; no new events; invite, role-change and removal rules are unchanged.

## Alerts inbox: filter the alert list by queue (#1948)

The alerts inbox now filters to unread, read, or all alerts, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. The rule is defined once in `kernel/inbox.ts` (`filterInbox`), using the same read-set meaning as the unread count in the header, so queue and count never disagree. No metrics or README change; no new events; read state, marking read and opening plans, radar warnings and notes are unchanged.

## Stock at risk: filter the site list by queue (#1946)

The Stock at risk site list now filters to sites with a short line, sites at risk only, or all sites, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/stock.ts` (`filterSites`), using the same short and at-risk counts each site row states, so filter and rows never disagree. No metrics or README change; no new events; stock-at-risk, twin and line rules are unchanged.

## Emission factors: filter the saved list by queue (#1944)

The Emission factors list now filters to carrier figures, GLEC defaults, road, container ship, air, or all factors, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. The rule is defined once in `kernel/carbonfactors.ts` (`filterFactors`), using the same mode and party meanings each row already states — a carrier figure names its party and takes priority in estimates, a GLEC default has none — so filter and rows never disagree. No metrics or README change; no new events; factor entry, removal, matching and estimate rules are unchanged.

## Slotting: filter the moves list by queue (#1942)

The Slotting moves list (proposed or approved) now filters to not slotted yet, heavy or weight not known (floor only), ordered most with a partner, or all moves, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/slotting.ts` (`filterMoves`), using the same heavy and partner-share meanings each row already states, so filter and rows never disagree. No metrics or README change; no new events; proposal, approval and recording rules are unchanged, and nothing moves from the filter.

## History integrity: filter verification results by queue (#1940)

After “Verify every history”, the History integrity results now filter to needs attention, broken, never sealed, events recorded since the seal, fully covered, or all histories, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the first 25 histories in a queue are listed. The rule is defined once in `kernel/chain.ts` (`filterVerdicts`), using the verdict status and events-since-seal count each result already states, so the summary and queues never disagree. No metrics or README change; no new events; sealing, verification, proof export and log export rules are unchanged.

## TDS on carrier payments: filter the carrier list by queue (#1938)

The TDS carrier tax-details list now filters to needs attention, not recorded, no PAN held, declaration held, standard rate, or all carriers, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/tds.ts` (`filterTdsCarriers`), using the same `tdsRule` basis each row already states, so filter and rows never disagree. No metrics or README change; no new events; tax details, rates and deduction rules are unchanged, and nothing is changed or sent from the filter.

## Freight budget: filter the month list by queue (#1936)

The Freight budget month list now filters to needs attention, over budget, under or on budget, nothing invoiced yet, no budget, or all months, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table already scrolls sideways there instead of squeezing. The rule is defined once in `kernel/budget.ts` (`filterBudgetMonths`), using the variance each row already states, so filter and rows never disagree; a budgeted month with nothing invoiced yet is waiting, neither over nor under. No metrics or README change; no new events; budget, actual, accrued and forecast rules are unchanged, and measured and estimated figures stay separate.

## SLA budget: filter the client list by queue (#1934)

The SLA budget client list now filters to needs attention, target out of reach, at risk, on track, or all clients, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/slabudget.ts` (`filterBudgets`), using the verdict each client row already states, so filter and rows never disagree. No metrics or README change; no new events; target, late-count and outlook rules are unchanged, and nothing is changed or sent from the filter.

## Opportunities: filter the savings list by service-risk queue (#1932)

The Opportunities savings list now filters to service not worse, service possibly worse, service unknown, or all, beside the existing kind filter, with an N of M shown count and an empty-queue message; the filter buttons are taller on a phone, as are the kind and rank controls. The rule is defined once in `kernel/opportunity.ts` (`filterOpportunities`), using the riskLevel each opportunity already states, so filter and rows never disagree. No metrics or README change; no new events; savings, ranking and evidence rules are unchanged, and nothing is changed or sent from the filter.

## Client lifecycle: filter the clients-by-health list by queue (#1930)

The Client lifecycle clients-by-health list now filters to needs attention, overdue governance, change requests waiting, clear, or all clients, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the detail below stays on the chosen client. The rule is defined once in `kernel/clientlife.ts` (`filterClients`), using the overdue review, waiting change and overdue commitment facts each client already states, so filter and rows never disagree. No metrics or README change; no new events; stage, review, change and commitment rules are unchanged, and nothing is recorded from the filter.

## Radar: filter the disruption list by queue (#1928)

The Radar disruption list now filters to needs attention, critical, no carrier word yet, would go late, none of ours heading in, or all disruptions, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the detail beside it follows the filtered list. The rule is defined once in `kernel/radar.ts` (`filterIncidents`), using the severity, unadvised, newlyLate and affected facts each incident already states, so filter and rows never disagree. No metrics or README change; no new events; sensing, matching, severity and client-contact rules are unchanged, and nothing is recorded or sent from the filter.

## Weather warned ahead: filter the warning list by queue (#1926)

The Weather warned ahead list now filters to warnings on our lanes, with shipments due, touching none, under way, to come, or all warnings, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the detail beside it follows the filtered list. The rule is defined once in `kernel/weather.ts` (`filterWarnings`), using the idle, due and started facts each row already states, so filter and rows never disagree. No metrics or README change; no new events; warning entry, matching and delay-assumption rules are unchanged, and nothing is recorded from the filter.

## Re-planning: filter the decided list by queue (#1924)

The Re-planning decided list now filters to approved, turned down, or all decided proposals, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there. The rule is defined once in `kernel/replan.ts` (`filterDecided`), using the same status each row already states, so filter and rows never disagree. No metrics or README change; no new events; proposal, threshold and decision rules are unchanged, and nothing is recorded from the filter.

## Connectors: filter the sync log by queue (#1922)

Each Connectors sync log now filters to runs needing attention (failed, or with records refused), failed, records refused, test runs, real syncs, or all runs, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there. The rule is defined once in `kernel/connectors.ts` (`filterSyncRuns`), using the error, refused and test facts each row already states, so filter and rows never disagree. No metrics or README change; no new events; sync, mapping and refusal rules are unchanged, and nothing is recorded from the filter.

## Handling instructions: filter the in-force list by scope (#1920)

The Handling instructions in-force list now filters to client, site, lane, item, or all instructions, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there. The rule is defined once in `kernel/instructions.ts` (`filterInstructions`), using the same scope each row already states, so filter and rows never disagree. No metrics or README change; no new events; instruction recording, removal and ticking rules are unchanged, and nothing is recorded from the filter.

## Carrier review: filter the agreed-actions list by queue (#1918)

The Carrier review agreed-actions list on screen now filters to open, overdue, carried forward, done, or all actions, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. The rule is defined once in `kernel/carrierreview.ts` (`filterActions`), using the ticked, carried and due-date facts each row already states, so filter and rows never disagree. The printed and downloaded pack keeps every action. No metrics or README change; no new events; action recording and ticking rules are unchanged, and nothing is recorded from the filter.

## Inventory policy: filter the target list by queue (#1916)

The Inventory policy target-stock list now filters to targets needing attention (a shortfall or an excess), shortfall, excess, in range, or all targets, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there. The rule is defined once in `kernel/stockpolicy.ts` (`filterTargets`), using the same flag each row already states, so filter and rows never disagree. No metrics or README change; no new events; target, service-level and adoption rules are unchanged, and nothing is recorded from the filter.

## Forecast and space: filter the lane list by queue (#1914)

The Forecast and space lane selector now filters to lanes with a minimum, lanes with space held, lanes with no space held yet, or all lanes, with an N of M shown count and an empty-queue message; the filter row wraps on a phone, its buttons are taller there, and the weeks table scrolls sideways there. The rule is defined once in `kernel/allocation.ts` (`filterAllocationLanes`), using the same space-held fact each lane option already states, so the queue and the options never disagree. No metrics or README change; no new events; forecast, allocation, minimum and penalty rules are unchanged, and nothing is recorded from the filter.

## Sourcing calendar: filter the lane list by queue (#1912)

The sourcing calendar on Analytics → Freight spend now filters to lanes needing action now (tender overdue or no contract in force), tender soon, tender open, planned, or all lanes, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there. The rule is defined once in `kernel/category.ts` (`filterCalendarRows`), using the same statuses each row already states, so filter and rows never disagree. No metrics or README change; no new events; tender-by dates, lead times and savings rules are unchanged, and nothing is recorded from the filter.

## Chase carriers: filter the chase list by queue (#1910)

The Chase carriers list now filters to waiting for a person, approved but not sent, sent, dismissed, or all chases, with an N of M shown count and an empty-queue message; the filter buttons are taller on a phone. The rule is defined once in `kernel/outreach.ts` (`filterChases`), using the same statuses each card already states, so filter and cards never disagree. No metrics or README change; no new events; approval, alone-limit and sending rules are unchanged, and nothing is recorded from the filter.

## Risk register: filter the risk list by queue (#1908)

The Risk register now filters to risks needing attention (open high or extreme, or review overdue), high or extreme, review overdue, high with no playbook, open, or all risks, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there. The rule is defined once in `kernel/risk.ts` (`filterRiskEntries`), and the register summary counts its overdue and uncovered queues through it, so queues and summary never disagree. No metrics or README change; no new events; risk scoring, playbook and stress-test rules are unchanged, and nothing is recorded from the filter.

## Supplier risk: filter the concentration list by queue (#1906)

The Supplier risk concentration list now filters to one tier 1 supplier, a chokepoint behind every tier 1 supplier, tier 1 suppliers all in one country, or all, with an N of M shown count and an empty-queue message; the filter buttons are taller on a phone and the table scrolls sideways there. The rule is defined once in `kernel/suppliers.ts` (`filterConcentration`), using the same meanings each row already states in its Depends on column, so filter and rows never disagree. No metrics or README change; no new events; supplier map, disruption and concentration rules are unchanged, and nothing is recorded from the filter.

## Targets: filter the target list by queue (#1904)

The Analytics Targets list now filters to targets needing attention (unlikely or uncertain), unlikely, uncertain, likely, not enough weeks to tell, or all targets, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there. The rule is defined once in `kernel/mtargets.ts` (`filterTargets`), using the same standing meanings the summary already counts (the summary now counts through it), so queues and summary never disagree. No metrics or README change; no new events; target setting, standing and at-risk recording are unchanged, and nothing is recorded from the filter.

## Partners: filter the carrier list by queue (#1902)

The Partners carrier list now filters to blocked from new bookings, a document expiring, checklist incomplete, or all, with an N of M shown count and an empty-queue message; the filter buttons are taller on a phone. The rule is defined once in `kernel/onboarding.ts` (`filterPartners`), using the same blocked (a lift that still holds is not blocked) and expiring meanings the summary already counts through it, so filter and summary never disagree. No metrics or README change; no new events; document, block, lift and checklist rules are unchanged, and nothing is recorded from the filter.

## Bills at arrival: filter the arrival list by queue (#1900)

The Bills at arrival list now filters to arrivals waiting for a bill, those not surrendered, those with no bill recorded, clear arrivals, or all arrivals, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table already scrolls sideways there. The rule is defined once in `kernel/etrade.ts` (`filterArrivalBills`), using the same waiting and clear meanings the stat line already counts (the stats now count through it), so queues and stats never disagree. No metrics or README change; no new events; bill recording, surrender and demurrage rules are unchanged, and nothing is recorded from the filter.

## Docks: filter the book-or-move list by queue (#1898)

The Docks “To book and to move” list now filters to to-book, to-move, moves needing their own approval at a client’s own site, or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone, its buttons are taller there, and the table scrolls sideways there. The rule is defined once in `kernel/docks.ts` (`filterProposals`), using the same kind and client-site meanings the bulk book/move actions already use (they now count through it), so queues and actions never disagree. No metrics or README change; no new events; booking, moving and gate rules are unchanged, and nothing is recorded from the filter.

## Labour plan: filter the shift list by queue (#1896)

The Labour plan shift list now filters to short shifts, those short even at the low end, covered shifts, or all shifts, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there. The rule is defined once in `kernel/labour.ts` (`filterShifts`), using the same short and sure-short meanings the summary line already counts (the summary now counts through it), so queues and summary never disagree. No metrics or README change; no new events; planning, roster/entered people and rates rules are unchanged, and nothing is recorded from the filter.

## Data quality: filter the score list by queue (#1894)

The Data quality score list (by carrier, source or client) now filters to poor (under 80), not poor, not scored yet, or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/dataquality.ts` (`filterScores`), using the same POOR threshold the header count and row highlighting already use, so the queues and the stats never disagree; a score of exactly 80 is not poor, and a row with no score yet is never counted as poor. No metrics or README change; no new events; scoring is unchanged, and nothing is recorded from the filter.

## Returns: filter the return list by queue (#1892)

The Returns list now filters to open returns, those with a step overdue, finished ones, or all returns, with an N of M shown count and an empty-queue message; the filter row wraps on a phone, its buttons are taller there, and the table scrolls sideways there. The rule is defined once in `kernel/returns.ts` (`filterReturns`), using the same open and overdue meanings the header stats already use (the stats now count through it), so queues and stats never disagree. No metrics or README change; no new events; authorise, collect, inspect and dispose rules are unchanged, and nothing is recorded from the filter.

## Demurrage & detention: filter running clocks by queue (#1890)

The running demurrage/detention list now filters to already charging, free time ends within the warning window, still free, or all running, with an N of M shown count and an empty-queue message; the filter row wraps on a phone and its buttons are taller there. The rule is defined once in `kernel/dnd.ts` (`filterDndBoxes`), using the same daysToCharge and WARN_DAYS meanings the header stats already use, so the queues and the stats never disagree. No metrics or README change; no new events; clock, charge and empty-return rules are unchanged, and nothing is recorded from the filter.

## Documents: filter the differences list by queue (#1888)

The Differences list on a shipment's Documents now filters to differences still to settle, settled ones, or all differences, with an N of M shown count and an empty-queue message; the filter row wraps on a phone and its buttons are taller there. The rule is defined once in `kernel/docs.ts` (`filterMismatches`), using the same decided meaning the header count already uses. No metrics or README change; no new events; settling rules are unchanged, and nothing is settled or edited from the filter.

## Counter-offers: filter the negotiation list by queue (#1886)

The Counter-offers list now filters to needs a person, open, settled, stopped, ended or all talks, with an N of M shown count and an empty-queue message; the filter row wraps on a phone and its buttons are taller there. The rule is defined once in `kernel/negotiation.ts` (`filterNegotiations`), using the same status each talk already shows, so ended is every talk no longer open and the queues agree with the record counts above the list. Bids that can still be negotiated stay listed under All talks and Open. No metrics or README change; no new events; limits, rounds, the gate and award rules are unchanged, carriers stay simulated and nothing is sent.

## Master data governance: filter change proposals by queue (#1884)

The Change proposals list on Master data governance now filters to waiting for a decision, decided, approved, rejected or all proposals, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/masterdata.ts` (`filterProposals`), using the same proposed/approved/rejected status each row already shows. No metrics or README change; no new events; proposal, approval and merge rules are unchanged, and nothing is proposed, approved or rejected from the filter.

## Customs tariff: filter exemption notifications by queue (#1882)

The Exemption notifications list now filters to holding now, not yet holding, ended, no dates given or all notifications, with an N of M shown count and an empty-queue message; the filter row wraps on a phone and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/tariff.ts` (`filterExemptions`), using the same from/to meanings `exemptionsFor` already uses, so a row with no dates holds now and also sits in the no-dates queue. No metrics or README change; no new events; exemption, claim and duty rules are unchanged, and nothing is added, removed or claimed from the filter.

## Practice feed filter (#1875)

In the sandbox, Feed health can show only sources marked simulated. The overall summary still includes every feed, and the page says when other feeds are hidden and that the label does not establish each run's provenance.

## Compliance: filter the shipments-to-act-on list by queue (#1874)

The Compliance list now filters to shipments needing action (on hold, road papers to fix, or a lower duty rate that still needs a certificate of origin), on hold, with road papers to fix, with a duty opportunity, with matches cleared, or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone and the table scrolls sideways there instead of squeezing. The rule is defined once in `kernel/compliance.ts` (`filterComplianceRows`), using the same held, road and origin meanings the screen already shows. No metrics or README change; no new events; screening, clearing, duty and road-paper rules are unchanged, and nothing is cleared or sent from the filter.

## Eligible practice shipments for provider ratings (#1876)

The sandbox trust picker offers only simulated shipments whose completed delivery was recorded by the current view time and has not already been linked. It rechecks eligibility before recording a link.

## Practice EDI previews follow the sandbox clock (#1832)

The simulated EDI page uses the viewed app time for its open-tender list and review of synthetic messages, including an earlier-day view. Nothing is sent to a partner.

## Shared loads: filter approved loads by queue (#1872)

The Approved shared loads list now filters to needs action, waiting to offer, waiting on carriers, ready to book, booked or all approved, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/sharedloads.ts` (`filterSharedPools`), using the same pool status meanings the screen already acts on. No metrics or README change; no new events; approval, offer, response, booking and cancellation rules are unchanged, and nothing is sent from the filter.

## Inbound purchase orders: filter the list by queue (#1870)

The Inbound purchase orders list now filters to purchase orders needing attention (a late line or a line with no word yet), with a late line, with no word yet, on track or shipped on every line, or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/inbound.ts` (`filterInboundPos`), reusing `lineStatus` so a purchase order is in a queue exactly when one of its lines shows that status. No metrics or README change; no new events; import, supplier-link and update rules are unchanged, and nothing is sent from the filter.

## Stock by site: filter positions by queue (#1868)

The Stock by site positions list now filters to needs attention, recount, out or under the minimum cover, covered, no rate yet or all positions, beside the existing site filter, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/inventory.ts` (`filterStockPositions`), using the same position state meanings each row already shows. No metrics or README change; no new events; counting, cover, suggestion and approval rules are unchanged, and nothing is ordered or moved from the filter.

## Contracts: filter the register by queue (#1866)

The Contracts register now filters to contracts needing action, with overdue obligations, with a renewal notice due or passed (or ended), with missed-value flags, or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/contractlife.ts` (`filterContracts`), using the same obligation, renewal and missed-value meanings each register row already shows. No metrics or README change; no new events; recording, obligation and missed-value rules are unchanged, and nothing is raised or sent from the filter.

## Rate requests: filter the request list by queue (#1864)

The Rate requests to transporters list now filters to requests waiting for answers this week, requests where every transporter answered this week, paused requests or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/raterequest.ts` (`filterRateRequests`), using the same `weekOf`/`weekSummary` split each request card shows, so queue and card agree. No metrics or README change; no new events; link-making, sending and answer rules are unchanged, and nothing is sent to a transporter from the filter.

## Quotes: filter the quote list by queue (#1862)

The Quotes list now filters to draft quotes, quotes out with clients, won, lost, withdrawn or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/quote.ts` (`filterQuotes`), and the page head’s out-with-clients count uses the same sent queue. No metrics or README change; no new events; pricing, approval, sending and outcome rules are unchanged, and nothing is sent to a client from the filter.

## Client billing: filter the invoice list by queue (#1860)

The Client invoices list now has a queue filter (needs approval, approved, void, all) with a shown count, wrapping on a phone, so an operator can work the approval queue without scanning approved and void invoices. The rule is defined once in `kernel/billing.ts` (`filterClientInvoices`); needs approval is draft, the status the page head counts. No metrics or README change; no new events; drafting, approval, void and credit-note rules unchanged.

## Payables: filter payment runs by queue (#1858)

The Payment runs list on Payables & cash now filters to draft runs needing approval, approved runs, void runs or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/payables.ts` (`filterPayRuns`). No metrics or README change; no new events; drafting, approval, void, TDS and payout rules are unchanged, and nothing is paid from the page.

## Recoveries: filter the ledger by queue, including due a chase (#1856)

The Recoveries ledger now has a queue filter (open, due a chase, finished, all) with a shown count, wrapping on a phone, so an operator can work the chase queue without scanning every open case. The filter rule is defined once in `kernel/recovery.ts` (`filterRecoveries`), reusing `isOpen` and `chaseDue` so the queue and the chase count never disagree. No metrics or README change; no new events; raise, chase, realise, reject, write-off and gainshare rules unchanged. Only money that comes back counts as recovered.

## Claims desk: filter the claim list by queue, including finished (#1854)

The Claims desk list now has a finished queue beside open, urgent and all, with an N of M shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/claims.ts` (`filterClaims`), reusing `urgentClaims` for urgent so the queue and the deadline count never disagree; finished means settled, rejected or withdrawn, as in the claims summary. No metrics or README change; no new events; deadline, evidence, settlement and close rules are unchanged. A deadline here is the recorded reminder, not legal advice.

## Cargo insurance: filter the policy list by queue (#1852)

The cargo-insurance ledger on the claims desk now has a queue filter (all, in force, ended, claim sent) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/insurance.ts` (`filterInsurancePolicies`), using the same in-force/ended meanings as the cargo-insurance summary. No metrics or README change; no new events; quote, bind, claim and commission rules unchanged. Sandbox simulated partner only; the OS never underwrites, holds premium or settles a claim, and a claim sent is not a claim settled.

## Early payment: filter the invoice list by queue (#1850)

The Early payment panel now has a queue filter (all, simulated offer waiting, expiring within 24 hours, accepted awaiting repayment, finished) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/earlypayqueue.ts` (`filterEarlyPay`), using the same waiting, accepted and finished meanings as the early-payment summary and the same 24-hour expiry window as the practice expiry list, so the queue and the summary counts never disagree. No metrics or README change; no new events; request, decision and approval rules are unchanged. Sandbox simulated lender only; nothing is sent, borrowed or paid.

## Duty financing: filter the assessment list by queue (#1848)

The Duty financing panel now has a queue filter (all, waiting for a person, requested, no practice offer) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/dutyfin.ts` (`filterDutyFin`), using the same waiting/requested/no-offer meanings as the duty-financing summary. No metrics or README change; no new events; offer, request and limit rules unchanged. Sandbox simulated lender only; nothing sent, borrowed or paid.

## Spot loads: filter the offer list by queue (#1844)

The Spot loads list now has a queue filter (all, open, closing within 4 hours with no bid yet, finished) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/spot.ts` (`filterSpotOffers`), using the same closing-with-no-bid meaning as the spot summary, so the queue and the summary count never disagree. No metrics or README change; no new events; bidding, limits and award rules are unchanged.

## Lane tenders: filter the tender list by queue (#1846)

The Lane tenders screen now has a queue filter (all, open, lanes with no bid yet, due within 7 days still uncovered, finished) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/rfq.ts` (`filterTenders`), using the same uncovered and due-soon meanings as the lane-tender summary. No metrics or README change; no new events; bidding, ranking and award rules unchanged.

## Quality/CAPA: filter the case list by queue (#1842)

The Quality/CAPA screen now has a queue filter (all, awaiting an effectiveness check, overdue actions, reviewed) with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/capa.ts` (`filterCapaCases`), using the same awaiting/overdue meanings as the CAPA summary. No metrics or README change; no new events; case, action and review rules unchanged.

## Brand returns: filter the list by status (#1840)

The Brand returns list now has a status filter — all returns, waiting for pickup, pickup booked, checked in, or lost or damaged — with a shown count, so an operator can work one queue at a time. The filter rule is defined once in `kernel/brandreturns.ts`. No new events; routing, pickup, check-in, held webhook and claim rules are unchanged. Part of #564.

## Claims desk: operator summary of open, urgent and settled claims (#1833)

The Claims desk summary is now defined once in `kernel/metrics.ts`: open claims with the urgent-deadline count reused from `urgentClaims` (so the summary and the urgent list never disagree), claimed and recovered totals in INR, and over finished claims the settled share, the recovered share of what settled claims asked, and the median days from opening to settlement. No new events; claim steps, deadlines and approval rules are unchanged. Part of #564.

## Quality and CAPA operator summary (#1838)

The Quality and improvement screen now opens with an operator summary defined once in `kernel/metrics.ts`: cases awaiting an effectiveness check, open actions overdue or due within 7 days, and over reviewed cases how many improved, showed no clear change or got worse by the same effectiveness verdict each case shows, with the median days to close the actions. No new events; case, action and review rules are unchanged, and simulated practice cases are counted as recorded.

## Brand returns: operator summary of waiting, checked-in and lost or damaged returns (#1836)

The Brand returns screen now opens with a summary defined once in `kernel/metrics.ts`: returns waiting for pickup, pickups booked but not checked in, checked-in returns with grade A share and median days from request to check-in, and lost or damaged returns with their item value and how many have a carrier claim opened. No new events; routing, pickup, check-in, held webhook and claim rules are unchanged. Part of #564.

## Practice provider checks follow the sandbox clock (#1827)

The simulated marketplace trust panel now times its made-up 30-day checks using the app clock, including when a sandbox date is set for replay. These checks do not verify real providers or documents.

## Duty financing: operator summary of practice offers and requests (#1824)

The Duty financing panel now opens with a summary defined once in `kernel/metrics.ts` (`dutyFinSummary`): how many simulated assessments have a practice offer, how many a person has requested with their simulated duty and illustrative fee totals, how many wait, and how many get no practice offer. Eligibility reuses `dutyOffer`, so the summary and the rows never disagree. Sandbox simulated lender only; no new events and nothing is sent, borrowed or paid.

## Cargo insurance: operator summary of quotes, policies in force and claims sent (#1829)

The cargo-insurance ledger on the claims desk now opens with an operator summary: live quotes still unbound, policies in force with their cover and premium totals, policies ended, and claims sent to the partner with their total. The measure is defined once in kernel/metrics.ts (`cargoInsuranceSummary`, with its catalogue definition). Sandbox simulated partner only; no new events, the OS never underwrites, holds premium or settles a claim, and commission recorded from the partner’s statement is not in the summary. Part of #564 (embedded finance) and #514.

## Independent practice road-document checks (#1823)

The sandbox road-document review reports each simulated vehicle or licence check independently. Missing or invalid inputs remain unconfirmed, and the view does not claim live compliance.

## Recorded practice tracker sample bounds (#1784)

The sandbox tracker history shows the first and last known sample reading times for each simulated device. These bounds describe recorded samples, not continuous coverage, device health or cargo condition.

## Early payment: operator summary of offers waiting, accepted and settled (#1821)

The Early payment panel now opens with a summary defined once in `kernel/metrics.ts`: simulated offers waiting (with the expiring-within-24-hours count reused from the #1785 practice expiry view, so the two never disagree), accepted requests awaiting repayment with their simulated advance total, and over finished requests the settled share and median lender fee as a share of the invoice net. Sandbox simulated lender only; no new events, no money moves, and decision and approval rules are unchanged. Part of #564 and #515; the live regulated-lender remainder stays open there.

## Lane tenders: operator summary of open tenders, uncovered lanes and awards (#1819)

Lane tenders now opens with a summary over every recorded tender, defined once in `kernel/metrics.ts` with a catalogue definition: open tenders, lanes with no bid yet, tenders due within 7 days still uncovered, and over finished tenders the awarded share, median distinct carriers bidding and median days to award. No new events; bidding, ranking and award rules are unchanged.

## Spot pool operator summary (#1817)

The Spot loads screen now summarises recorded offers: open count, offers closing within 4 hours with no bid yet, and over finished offers the awarded share, median bids per offer and median hours to award. One definition in kernel/metrics.ts; no events or award rules changed.

## Zoho practice: synthetic purchase orders read beside sales orders (#1815)

Part of #551, a #564 gap child. The sandbox-only Zoho Books practice reader now also reads synthetic purchase orders: explicit vendor, item and delivery-place mappings, refused records listed with reasons, closed orders refused. A candidate is for review only and proves nothing was ordered or received. No connection, credentials or writes; recorded/vendor fixtures and the live connector remain open on #551.

## SAP practice: synthetic purchase orders read beside sales orders (#1813)

Part of #551, a #564 gap child. The sandbox-only SAP S/4HANA practice reader now also reads synthetic OData purchase orders: explicit supplier, material and plant mappings, refused records listed with reasons, duplicates and multi-plant orders refused rather than merged. A candidate is for review only and proves nothing was ordered or received. No transport, credentials, writes or live provider; recorded/vendor fixtures and the live connector remain open on #551.

## Morning round: thumb-sized controls on Ops and Shipments too (#1470)

Jobs 2 and 3 of the morning round — approve or refuse a plan on Ops, find a shipment by number on Shipments — join Exceptions and My work under the phone-only rule: acting controls are at least 44px high at phone widths, desk widths unchanged. The morning-round browser test walks all four routes at 390px in light and dark and checks the page does not scroll sideways. Jobs 4 and 5 (record a delivery with proof, client billing as cards) remain on the issue.

## Ask for a screen: everyday phrasings stop getting the wrong page (#1411)

Twenty fresh everyday questions were probed against the rule-based page builder. Six were wrong and are fixed: "clients with the most shipments" answered with punctuality and now counts shipments by client; "lane with highest cost" now names the lane; "temperature excursions" was refused as weather and now shows the exceptions an excursion raises, as does reported damage; "reefer shipments at risk" was stopped as an unknown name and now shows at-risk shipments while saying "reefer" was not used, since no filter carries it; "proof of delivery missing" was answered with delivery figures and is now refused honestly, saying where proof sits. The rest already answered or refused honestly. Live-Claude scoring remains for the owner.

## Checker: a look round can be reported without mistaking stand-in for live (#1448)

The stand-in measurement harness now renders a round as a table: each planted kind and the total, rules alone, look alone and both together with their 95% ranges, false alarms on in-order cases, unreadable replies, and cost and time where supplied. The report must declare whether its replies were stand-in or live, in its first line, so a stand-in score cannot be quoted as a live one. Still no live calls; the live round remains for the owner or a session with a key.

## Red marks get a shape in Digests and on demurrage clocks too (#1556)

Two places still separated red from amber and green by colour alone: the warn dot beside a digest line, and the demurrage and detention clock bars. A warn line is now a red triangle beside green and muted circles, and a charging clock is marked with a red triangle beside its label while a clock with free time left keeps its circle, using the same shapes and meanings as the rest of #1556. The process flow still waits for the graphics engine in #1415.

## Ask for a screen: a second fresh set of questions, and the rules it caught out (#1411)

A fresh set of 24 questions written by somebody other than the author of the rules scored 12 of 24 on its first run. The misses were paraphrases: money to get back, carriers refusing loads and what is new since yesterday only matched their exact first wording; "summary of today" and "how are things today" did not get the daily picture; "anything critical" and "who is unhappy with us" got no page; "greenest carrier" charted by mode; and a client threatening to leave stopped as an unknown name. The rule-based fallback now reads those words, still with no model needed, and the three projection blocks still refuse a named scope they cannot carry rather than dropping it. Live-Claude scoring remains on #1411 for the owner.

## Checker: the look harness reports cost and time (#1448)

The stand-in measurement harness now aggregates what a look costs and how long it takes (total and per-case cost, mean and slowest time) from the replies it is given, so a live round can quote those beside the catch rates. Cases without cost or time are left out of those figures, never invented. Still no live Claude calls; checker.ts untouched. Part of #1448.

## Morning round: thumb-sized controls on My work too (#1470)

The 44px phone control rule from Exceptions now covers My work, the other half of job 1 (see what is late, take the worst). The morning-round browser test walks both routes at 390px in light and dark and checks no sideways scroll; desk widths are unchanged. Part of #1470; jobs 2–5 remain.

## Morning round touch targets (#1470)

On phone widths, Exceptions acting controls are at least 44px high; desk widths keep their compact height. A browser test checks Exceptions at 390px in light and dark with no sideways page scroll. Part of #1470; the five-job measurement and card layouts remain.

## Checker look measurement harness (#1448)

Stand-in replies are scored as a live round would be: rules alone, Claude's look alone and both together, per kind and in all, false alarms on in-order cases, 95% Wilson ranges, unreadable replies counted apart. No live Claude call is made; the live round still needs the owner or a session with a key and a budget. Part of #1448.

## Practice EDI: synthetic EDIFACT IFTSAI forwarding schedule reader (#1800)

Sandbox-only synthetic IFTSAI sample and narrow review-only reader, Part of #552. It returns a schedule candidate for a person and records nothing; unsupported segments, elements, components and codes are refused.

## Practice EDI: preview synthetic X12 211 bill of lading sample in the panel (#1798)

The Practice EDI panel previews the synthetic 211 sample for review only, Part of #552. The candidate is validated and discarded; nothing is recorded and no bill of lading or booking is recorded.

## Practice EDI: preview synthetic EDIFACT IFCSUM consolidation summary sample in the panel (#1794)

The Practice EDI panel previews the synthetic IFCSUM sample for review only, Part of #552. The candidate is validated and discarded; nothing is recorded and no consolidation or staging item is recorded.

## Practice EDI: synthetic X12 211 bill of lading reader (#1796)

Sandbox-only synthetic 211 sample and narrow review-only reader, Part of #552. It returns a bill-of-lading candidate for a person and records nothing; unsupported segments, elements and codes are refused.

## Practice EDI: preview synthetic EDIFACT APERAK application error sample in the panel (#1790)

The Practice EDI panel previews the synthetic APERAK sample for review only, Part of #552. The candidate is validated and discarded; nothing is recorded and no error or acknowledgement is recorded.

## Practice EDI: synthetic EDIFACT IFCSUM consolidation summary reader (#1792)

Sandbox-only synthetic IFCSUM sample and narrow review-only reader, Part of #552. It returns a consolidation-summary candidate for a person and records nothing; unsupported segments, elements, components and codes are refused.

## Practice EDI: preview synthetic X12 315 ocean status sample in the panel (#1787)

The Practice EDI panel previews the synthetic 315 sample for review only, Part of #552. The candidate is validated and discarded; nothing is recorded and no milestone or staging item is recorded.

## Practice EDI: synthetic EDIFACT APERAK application error reader (#1788)

Sandbox-only synthetic APERAK sample and narrow review-only reader, Part of #552. It returns an application-error candidate for a person and records nothing; unsupported segments, elements, components and codes are refused.

## Practice EDI: preview synthetic X12 997 functional acknowledgement sample in the panel (#1780)

The Practice EDI panel previews the synthetic 997 sample for review only, Part of #552. The candidate is validated and discarded; nothing is recorded and no acknowledgement is accepted or rejected.

## Practice offers nearing expiry (#1777)

The sandbox early-payment view highlights simulated offers expiring within 24 hours, including offers beyond the first invoice page. It is a read-only practice view and does not contact a lender or move money.

## Practice EDI: synthetic X12 315 ocean status reader (#1782)

Sandbox-only synthetic 315 sample and narrow review-only reader, Part of #552. It returns an ocean-status candidate for a person and records nothing; unsupported segments, elements and codes are refused.

## Practice notices without an expected time (#1778)

The sandbox warehouse customer view identifies still-expected simulated notices whose expected time is missing or unusable. Their timing cannot be checked; the list does not indicate whether goods or a truck are late.

## Practice EDI: synthetic X12 997 functional acknowledgement reader (#1774)

Sandbox-only synthetic 997 sample and narrow review-only reader, Part of #552. It returns a functional-acknowledgement candidate for a person and records nothing; unsupported segments, elements, codes and inconsistent counts are refused.

## Practice warehouse request checks (#1753)

The sandbox warehouse queue identifies simulated requests whose expected pick-list ID belongs to a different customer or a non-practice record. It asks for review without exposing the other record or claiming a dispatch.

## Practice tracker reading counts (#1754)

The sandbox shipment sensor view shows each simulated tracker's distinct known sample reading times, alongside its latest reading and upload. It makes no claim about device health, coverage or cargo condition.

## Practice EDI panel previews the X12 210 and EDIFACT INVOIC invoice samples (#1772)

The Practice EDI panel in Intake now previews the synthetic X12 210 and EDIFACT INVOIC freight invoice samples beside the 990 tender response, 945/856/940 warehouse, 214/IFTSTA status, 204 load tender, DESADV despatch advice and IFTMIN transport instruction previews. These were the only samples that could only be run, recording an invoice in Freight audit. The preview binds the built-in sample to the practice shipment chosen in the panel, runs it through the existing sandbox reader and shows the invoice candidate it reads — number, shipment reference, charge lines and total — for review only: nothing is recorded, and no invoice is added to Freight audit and no refusal is recorded. A sample that does not read as exactly one simulated invoice for that shipment, with sequential lines referring to it and a total matching the lines, is refused in the panel. Running the samples still records the invoice for review, as before. The panel stays hidden in the live workspace, where the reader still refuses. Files are disjoint from Codex #1753/#1754 and the open artifact, agent-team and Dependabot pull requests; the README overlap with #963 is a different row.

## Practice EDI panel previews the EDIFACT IFTMIN transport instruction sample (#1770)

The Practice EDI panel in Intake now previews the synthetic EDIFACT IFTMIN transport instruction sample beside the 990 tender response, 945/856/940 warehouse, 214/IFTSTA status, 204 load tender and DESADV despatch advice previews. The preview runs the built-in sample through the existing sandbox reader and shows the transport-instruction candidate it reads — instruction, purchase order and journey, shipment and delivery dates, consignor and consignee with their load and discharge places, equipment, goods lines and the package and weight totals — for review only: nothing is recorded, and no booking, award or staging item is recorded. A sample that does not read as exactly one simulated candidate with distinct ids, non-backwards dates, sequential goods lines and matching totals is refused in the panel. The panel stays hidden in the live workspace, where the reader still refuses. Files are disjoint from the GST e-invoice cancel pull request #1769, which merged during the build and touches the README GST practice row and the practice GST kernel seam; main was merged in and the README overlap is a different row.

## Practice GST: synthetic e-invoice IRN cancel draft fails closed (#1768)

The sandbox-only practice GST drafts now include cancelling a generated e-invoice IRN for review: bound to an approved GST-split practice invoice on simulated shipments, with the seller GSTIN matching the frozen invoice, a stated IRN and reason, and a request within 24 hours of generation. Anything else is refused. Nothing is filed and no provider is contacted.

## Practice EDI panel previews the EDIFACT DESADV despatch advice sample (#1766)

The Practice EDI panel in Intake now previews the synthetic EDIFACT DESADV despatch advice sample beside the 990 tender response, 945/856/940 warehouse, 214/IFTSTA status and 204 load tender previews. The preview runs the built-in sample through the existing sandbox reader and shows the despatch-advice candidate it reads — document, purchase order, despatch date, ship-from and ship-to parties, items and the total — for review only: nothing is recorded, and no receipt, stock movement, staging item or booking is recorded. A sample that does not read as exactly one simulated candidate with sequential, distinct item lines and a matching total is refused in the panel. The panel stays hidden in the live workspace, where the reader still refuses. Files are disjoint from the IFTMIN reader pull request #1765, which merged during the build and touches the practice reader and its logic test only.

## Practice EDI: synthetic EDIFACT IFTMIN transport instruction (#1764)

The sandbox practice EDI reader now has a synthetic EDIFACT IFTMIN sample and reads one narrow shape of it — BGM header, document, requested shipment and requested delivery DTM dates, RFF purchase order, TDT main carriage by road, NAD consignor and consignee, LOC load and discharge places, one EQD container, GID/MEA goods items and CNT line-item and gross-weight totals — returning a simulated transport-instruction candidate for human review, mirroring the X12 204 load-tender and DESADV readers. Extra or unknown segments, extra elements or components, unsupported codes or message version, impossible or backwards dates, duplicate or non-sequential goods lines, bad ids or quantities, and CNT totals that do not match the goods are refused with a reason. Nothing is written: no event, staging item, booking or award, and the live workspace cannot get the sample or read the file. Partner mappings, transport, authentication and live connections remain open on #552.

## Practice EDI panel previews the X12 204 load tender sample (#1762)

The Practice EDI panel in Intake now previews the synthetic X12 204 motor carrier load tender sample beside the 990 tender response, 945/856/940 warehouse and 214/IFTSTA status previews. The preview runs the built-in sample through the existing sandbox reader and shows the load-tender candidate it reads — load, purchase order, carrier, payment method, load and unload stops with dates, weights and pieces, and the totals — for review only: nothing is recorded, and no booking, award or staging item is recorded. A sample that does not read as exactly one simulated candidate with matching loaded and unloaded totals is refused in the panel. The panel stays hidden in the live workspace, where the reader still refuses. The IFTMIN reader waits for the open DESADV pull request #1761, which touches the same practice reader files.

## Practice EDI: synthetic EDIFACT DESADV despatch advice (#1760)

The sandbox practice EDI reader now has a synthetic EDIFACT DESADV sample and reads one narrow shape of it — BGM header, document and despatch DTM dates, RFF purchase order, NAD supplier and delivery party, one CPS level, LIN/QTY items and a CNT line-item count — returning a simulated despatch-advice candidate for human review, mirroring the X12 856 ship-notice reader. Extra or unknown segments, extra elements or components, unsupported codes or message version, impossible or backwards dates, duplicate or non-sequential lines, bad ids or quantities, and a CNT that does not count the line items are refused with a reason. Nothing is written: no event, staging item, receipt, stock movement or booking, and the live workspace cannot get the sample or read the file. Partner mappings, transport, authentication and live connections remain open on #552.

## Practice EDI panel previews the 214 and IFTSTA status samples (#1758)

The Practice EDI panel in Intake now previews the synthetic X12 214 and EDIFACT IFTSTA status samples beside the 990 tender and 945/856/940 warehouse previews. Each preview runs the built-in sample through the existing sandbox reader and shows the status it reads (reference, status and location) for review only: nothing is recorded, and no milestone or staging item is recorded, whichever candidate the reader returns. Refusals are shown in the panel. The panel stays hidden in the live workspace, where the reader still refuses. The DESADV and IFTMIN readers wait for the open X12 204 pull request #1757, which touches the same practice reader files.

## Practice EDI: synthetic X12 204 motor carrier load tender (#1756)

The sandbox practice EDI reader now has a synthetic X12 204 sample and reads one narrow shape of it — B2/B2A header, L11 purchase order, S5/G62/N1 load and unload stops and an L3 total — returning a simulated load-tender candidate for human review. Extra or unknown segments, extra or component elements, unsupported codes (including update and cancellation purposes), impossible or backwards stop dates, duplicate stops, non-sequential stops, bad ids, weights or pieces, and loaded/unloaded totals that do not match the L3 weight or each other are refused with a reason. Nothing is written: no event, staging item, booking or award, and the live workspace cannot get the sample or read the file. Partner mappings, transport, authentication and live connections remain open on #552.

## Practice EDI panel previews the 945, 856 and 940 samples (#1752)

The Practice EDI panel in Intake now previews the synthetic X12 945 warehouse shipping advice, 856 ship notice and 940 warehouse shipping order samples beside the 990 tender preview. Each preview runs the built-in sample through the existing sandbox reader and shows the candidate summary (ids, ship-to, items and total) for review only: nothing is recorded, and no stock movement, receipt or shipping order is recorded. Refusals are shown in the panel. The panel stays hidden in the live workspace, where the reader still refuses.

## Practice e-way bill extension, vehicle-update and cancel drafts (#1750)

The sandbox-only practice GST payload builders now also draft an e-way bill validity extension, a vehicle update and a cancellation for review, bound to one simulated road leg carrying that bill. They fail closed on unsupported fields, missing reasons or remarks, loose vehicle formats and invalid or ambiguous times. Ordinary generate and e-invoice drafts are unchanged; nothing is filed, no provider is contacted and no event is written.

## Practice EDI: synthetic X12 940 warehouse shipping order (#1748)

The sandbox practice EDI reader now has a synthetic X12 940 sample and reads one narrow shape of it — W05 header, N9 purchase order, G62 requested ship date, N1 ship-to, LX/W01 item lines and a W03 total — returning a simulated shipping-order candidate for human review. Extra or unknown segments, extra or component elements, unsupported codes, an impossible date, duplicate SKUs, non-sequential lines, bad quantities or ids, and a W03 that does not match the items ordered are refused with a reason. Nothing is written: no event, staging item, stock movement or booking, and the live workspace cannot get the sample or read the file. Partner mappings, transport, authentication and live connections remain open on #552.

## Closed practice spot pools (#1741)

An open simulated spot offer keeps its no-current-bid list after bidding closes and labels the window as closed. The list does not say whether a carrier replied, and no carrier is contacted.

## Recorded robots: battery and error health (#1745)

The sandbox recorded-robot observations now summarise each robot’s recorded health beside its movement rates: first, last and lowest valid battery readings, charging and paused message counts, and warning/fatal error episodes with consecutive repeats counted once. Invalid battery readings are ignored. Sandbox only and nothing is written; the live broker remains open on #281.

## Practice awards outside an approved statement (#1736)

An approved simulated referral statement now identifies the practice awards excluded from its snapshot, alongside their estimated values. The approved statement itself stays unchanged and no payment is made.

## Practice EDI: synthetic X12 856 ship notice (#1742)

The sandbox practice EDI reader now has a synthetic X12 856 sample and reads one narrow shape of it — BSN header, shipment HL with ship-from and ship-to, one order HL with its purchase order, HL/LIN/SN1 item lines and a CTT count of the HL segments — returning a simulated ship-notice candidate for human review. Extra or unknown segments, a broken hierarchy, incomplete header, party, order or item detail, and a CTT that does not count the HL segments are refused with a reason. Nothing is written: no event, staging item, receipt or booking, and the live workspace cannot get the sample or read the file. Partner mappings, transport, authentication and live connections remain open on #552.

## Practice tracker upload times (#1734)

The sandbox tracker history shows the recorded time of each device's latest sample upload alongside its latest known reading time. Delayed sample data can therefore be distinguished from its upload; neither time claims device health or cargo condition.

## Learned-ETA replay anchors on the planned delivery (#1738)

Part of #1447. The learned arrival model's training and check examples were replayed 72h and 24h before each shipment's actual delivery — moments nobody knew then, and not the leads a live prediction stands at (it picks its lead from the planned hours left). Examples now stand at the same leads before the planned delivery, as #1727 did for the older OS replay and #1735 for conformal calibration; shipments with no usable planned delivery give no examples. Features, target, training, check and may-replace rules are unchanged.

## Arrival-range calibration replays at planned-journey points (#1735)

Part of #1447. `calibrationErrors` replayed each delivered shipment at 20/40/60/80% of the way from creation to its actual delivery — moments nobody could know then, so the arrival ranges were calibrated on a back-test anchored on the outcome. The replay moments are now the same fractions of the planned journey (creation to planned delivery), as #1727 did for the older OS replay; shipments with no usable planned delivery give no calibration errors. Error definition, buckets, held-out coverage check and adaptive walk are unchanged. On the seeded 2,000-shipment log: same 7,992 errors, held-out coverage 74.5% to 74.3%, adaptive 79.8% to 79.9%.

## Retry expired practice early-payment offers (#1706)

The sandbox now replays an expired simulated lender offer before a later request for the same invoice. The earlier offer remains in the history, and accepted offers still hold the invoice. No money moves and no live lender is connected.

## Practice GST payloads fail closed on unmodelled tax cases (#1731)

The sandbox-only practice GST payload builders now refuse cess, exempt, zero-rated and reverse-charge cases instead of silently dropping them. Ordinary simulated drafts are unchanged; nothing is filed and no provider is contacted.

## Practice warehouse requests past their wanted time (#1707)

Practice warehouse and customer views flag simulated dispatch requests whose recorded wanted time has passed without a warehouse answer. This is a record follow-up, not a claim that goods are physically late. Answered requests and invalid dates are excluded.

## Practice EDI: synthetic X12 945 warehouse shipping advice (#1728)

The sandbox practice EDI reader now has a synthetic X12 945 sample and reads one narrow shape of it — ST, W06, N1 ship-to, LX/W12 item lines, W03 total, SE — returning a simulated dispatch candidate for human review. Extra or unknown segments, incomplete header or item detail, and totals that do not match the items are refused with a reason. Nothing is written: no event, staging item, stock movement or booking, and the live workspace cannot get the sample or read the file. Partner mappings, transport, authentication and live warehouse connections remain open on #552.

## Older OS predictions replayed at the planned date (#1447)

Prediction quality replayed the OS's predicted delivery as it stood 3 days and 1 day before each shipment actually delivered. For a late delivery that moment is later than the one a kept prediction is written at — 3 days and 1 day before the planned delivery (`predkeep.ts`) — so the replay judged the OS with information it would not have had when the prediction was said, and an early delivery was judged from before its plan by more than the lead claimed. `osErrors` in `kernel/quality.ts` now anchors on the planned delivery, the same moments as the kept predictions, still scoring the error against the actual delivery. A shipment with no finite planned date is skipped, as are moments at or before its creation and moments by which it had already delivered. The Quality tab says planned delivery, and labels the arrival-range coverage and learned-model scores below it as a past check replayed from deliveries that have already happened, not predictions kept as they were said; those two replays themselves are unchanged.

On the seeded 2,000-shipment log (seed 1472) the OS figures move by design: 3,987 errors to 3,979 (1,989 to 1,982 at 3 days, 1,998 to 1,997 at 1 day), typical miss at 3 days 4.53 h to 4.90 h with the share within 12 h 86% to 81% and median error +1.52 h to +0.75 h, and at 1 day 4.50 h to 4.53 h, 87% to 85%, +1.46 h to +1.17 h — the hindsight the old anchor gave a late delivery taken away. The pinned OS hashes in `scale1472predtest` and `scale1472weeklytest` are updated for this reason; `qualitytest` plants planned far from actual, an early delivery already delivered by the 1-day moment, a non-finite planned date, and a moment at creation.

#1447 stays open for its remaining halves.

## Process map, round two: step names stop being rebuilt for every shipment (#1472)

Profiling current main offline at 10,000 simulated shipments (seed 1472, 180 days, 105,332 events) after #1725 ranked what remains: `scoreClaims` about 195–275 ms, the decarbonisation programme about 152–171 ms, the Process map fold about 126–146 ms and `flatten` about 108–115 ms (minima to medians on a busy machine). Inside the fold, interning step names was about a tenth of the profile: the names are a small closed set — a handful of leg groups by a handful of milestone codes, disruption and action kinds — but the fold built the name string for every milestone of every shipment and hashed it into the intern map twice over, once for the trace and once for the planned path, and `checkLegs` built two count maps per shipment.

Step names now come from a capped cache in `kernel/process.ts`, keyed by the group and code strings already in hand, so a repeat is two map reads on short strings and the intern map sees the same string object every time; a log inventing endless groups or codes stops adding to the cache at 8,192 names and gets the same strings built fresh. The planned sequence is interned straight off the legs instead of building the plan’s name list and a flat milestone list first, and the leg delay/event counts sit in parallel lists searched by leg seq, with a NaN leg seq counted apart as the maps keyed it before.

Thirty folds interleaved old against new at 10,000 shipments took about 4.5–5.8 s before and about 4.1–4.8 s after on the same busy machine, roughly a tenth to a sixth less, and interning fell from about a tenth of the CPU profile to about 1.5%. Every figure is identical: the seeded process-map and layout hashes captured from the old code at 2,000 shipments still hold and the 10,000-shipment map hash (`e4319638`) matches the old code’s offline; planted cases pin the step names, a repeated leg seq sharing its counts, a NaN leg seq, and names past the cache cap, in `scale1472process2test`.

#1472 stays open: browser re-measure, Network idle (map lane), scale.spec.ts limits at 1,000.

## Weekly summary and OS errors stop building rows and states nobody reads (#1472)

The ranking after #1722 put the client weekly summary for the four clients at about 136 ms and OS errors over all delivered at about 283 ms, at 10,000 simulated shipments; the Quality tab windows OS errors to the selected range (30 days by default), so both were profiled on the paths their tabs use. The weekly summary built a tracking row — milestones sorted, emissions worked out — for every shipment the client has ever had, though the week names a handful; it now makes one pass for its three lists and builds rows only for the shipments they name (a repeated shipment id keeps the old whole-list rows). OS errors replayed each delivered shipment twice, 3 days and 1 day before delivery, through a whole folded state to read the predicted delivery and whether it had already delivered; the new `predictedEtaAsOf` in `kernel/projector.ts` walks the same events keeping only each milestone's act/est in force, with the fold's order and recorded-at guards, the plan's layout kept beside the plan object, and a log holding another shipment's events going through `project` itself as before. `quality.ts` and `analytics.ts` are untouched, so this does not collide with #1723.

Interleaved old against new offline at 10,000 shipments (seed 1472, 180 days, 105,332 events), the four weekly summaries went from about 71 ms to about 5 ms median, OS errors over all delivered from about 65 ms to about 46–53 ms, and the tab's 30-day window from about 8.9 ms to about 7.8–8.6 ms. Every figure is identical: seeded hashes captured from the old code at 2,000 shipments for each client's weekly summary and for OS errors all-delivered and in the 30-day window still hold and were checked identical at 10,000 offline; planted cases pin the weekly lists against the old whole-list rows (window edges, another client, a repeated id) and the light replay against the fold (withdrawn, another shipment in the log, preset act/est, a repeated leg seq whose last leg lacks the code, NaN act/est, the learned lane prior), in `scale1472weeklytest`.

#1472 stays open: browser re-measure, Network idle (map lane), scale.spec.ts limits at 1,000.

## Prediction quality, round four: the projections stop scanning every shipment’s story (#1472)

Profiling current main offline at 10,000 simulated shipments (seed 1472, 180 days, 105,332 events) put `scoreClaims` at about 300 ms (best of seven), still the top-ranked remainder on the Prediction quality tab. About 77 ms of that was the six projections the scoring calls — kept predictions, ops plans, the agents’ book, recovery cases, judged invoices and bookings — each scanning the whole log, though none of them reads a shipment’s own story: its milestones (83,524 of the events), its creation, lines received and its POD. That story is already gathered by shipment in the one pass `scoreClaims` makes over the log.

The pass now also gathers the rest of the log, in recorded order, and hands that to the six projections, so each scan is over what it can act on. A log that is not in recorded order is still sorted and gathered again, so nothing below can tell the difference. The arrival loop also stops copying a leg’s milestones to find the last one, building a kept-prediction key when nothing was kept, and asking which predictor was in use when no learned or evolved predictor ever turned.

Thirty scorings of the seeded 10,000 log took 14.4 s before and 7.9 s after (seeding included; best single scoring about 300 ms to about 175 ms). Every figure is unchanged: the claims hash is identical at 10,000 (`8df62056`) and at 2,000 (`fecc5349`, pinned in `scale1472predtest`, which also pins that a shipment’s story interleaved through the log changes no claim), and `predscoretest` still scores every row the projections feed — desk, plans, moves, disputes, findings, flagged lines and bookings — as before.

## Carrier errors and analytics compute stop rebuilding maps and allowances per shipment (#1472)

Carrier errors (about 105 ms) and analytics compute (about 92 ms) were the next two in the ranking after inventory and the intake index (#1722), at 10,000 simulated shipments. `carrierErrors` built a map with a string key per estimate and per milestone for shipments carrying a handful of estimates, and a lane name for every leg; it now scans the few estimates directly (the map stays for a shipment with many), caches lane names by the leg's two ends, and builds one only for a leg that yields an error. Analytics `compute` walked the delivered shipments five times, built every carrier's week buckets for every leg (the fallback object was constructed even when the carrier was already seen), set aside an in-scope id set even unfiltered, and rebuilt each SLA drift allowance's lane key per shipment and per leg; it now makes one delivered pass for on-time, delays, week buckets and lane variance, creates week buckets once per carrier, builds the id set only under a filter, and caches drift allowances by client and lane for the pass, with `shipSla`/`legSla` still defining each value. Exceptions and invoices are also one pass each.

Interleaved old against new offline at 10,000 shipments (seed 1472, 180 days, 105,332 events), carrier errors went from about 17.5 ms to about 13.5 ms median and analytics compute with rich inputs (exceptions, invoices, orders/loads, contracts) from about 30.4 ms to about 20.8 ms median, minima about 15.7 to 11.9 ms and 25.6 to 17.5 ms. Every figure is identical: seeded hashes captured from the old code at 2,000 shipments for carrier errors and analytics under no filter, client, mode and both still hold and were checked identical at 10,000 offline; planted rows pin estimate order on both the scanned and mapped paths, the day's-lead rule, and required dates that resolve to nothing or zero leaving the drift rule in charge, in `scale1472carrieranalyticstest`.

#1472 stays open: browser re-measure, Network idle (map lane), scale.spec.ts limits at 1,000.

## Inventory and the intake index stop rebuilding maps per shipment (#1472)

Inventory was about 119 ms and intake `buildIndex` about 89 ms offline at 10,000 simulated shipments in the next-slowest ranking, ahead of carrier errors (about 105 ms) and analytics compute (about 92 ms) in the same list. Inventory built a receipt map for every delivered shipment to answer for its two order lines, built each position key string per line, and grouped every move after collecting it; it now matches a delivered shipment's lines against its latest receipt directly (the map stays for many lines, and where a PO or SKU holds the line-key separator), caches each site/SKU position key, groups moves as they are found, and reads the weekly dispatch buckets in the same scan as the totals. `buildIndex` read nine reference-key lookups per shipment through an entries list and normalised every reference with a regex; it now reads the nine fields directly in their old order and skips the regex when a reference is already upper-case with nothing to strip. Offline at 10,000, inventory falls from about 42 ms to about 20 ms and `buildIndex` from about 64 ms to about 45 ms on this machine. Figures and index order are identical, pinned by seeded hashes captured from the old code and checked at 10,000.

## Process map fold and decarbonisation programme stop rebuilding the same indexes (#1472)

The main tabs' kernel work was profiled again offline at 10,000 simulated shipments (seed 1472, 180 days, 105,332 events) after the rounds to #1719, ranking what remains over about 50 ms outside the projector, audit/payables and prospect lanes other builders hold. On a busy machine, fresh-process minima put `scoreClaims` first (the Prediction quality tab, three rounds in), then the Process map's own fold of 9,786 traces into nodes, edges and variants at about 570 ms, then the decarbonisation programme the Process map and Emissions tabs both run at about 280–400 ms; behind those, OS errors over every delivered shipment (the tab windows it), weekly reports for all four clients, inventory, carrier errors, analytics, the intake index and recovery candidates, with the idle tick's projector refold at about 16 ms.

The fold built a string key for every planned pair, step and edge, a plan-gap map and a roughly 250-character variant key per shipment, and hashed the shipment id into a set for every node and edge it passed — for 26 nodes, 52 edges and 252 variants. It now aggregates by interned step number: edges key on the pair of numbers, planned gaps are parallel lists searched from the end, a variant is found by a hash of its step numbers checked against the stored sequence, and a shipment joins an id list when its number last seen there changes (a shipment listed twice keeps the set check, so its id is still listed once). Leg groups are shared between the trace and the planned path, and leg checks count delays and events in one walk. The programme built the same lane index — shipments by lane, first carrier, carriers with a delivered leg — once per client in both `pathway` and `modalShift`; it is now built once per programme and shared, and each pathway walks only its own client's delivered shipments.

On the same busy machine the fold went from about 570 ms to about 200–300 ms at best and the programme from about 280–400 ms to about 180 ms, one client's pathway from about 132 ms to about 69 ms and modal shift from about 58 ms to about 35 ms. Every figure is identical: seeded hashes captured from the old code at 2,000 shipments for the process map, its layout, the programme, the pathways and the modal shifts still hold and were checked identical at 10,000 offline, a shared-index pathway and modal shift match the per-client ones exactly, and planted rows pin the twice-listed shipment and the empty view in `scale1472nextslowtest`.

## Accruals sum expected charges in place, and the pay projection reads the log once (#1472)

Profiled offline at 10,000 simulated shipments (seed 1472, 180 days, sample rate cards published, a simulated invoice for every leg — 20,819 invoices, 126,201 events): accruals was 23–45 ms and `projectPay` 21–28 ms, with `boxes` at 10–30 ms beside them and left alone. Apart, accruals' largest cost was summing every leg's expected charges through `conv` — 75,634 charges, two FX lookups per non-rupee charge — then the contract cache key, then writing the same month word out per row; `projectPay` scanned the whole log about six times (terms, merges, TDS, tax markets, what was owed, the runs) for the handful of event types it reads, and built an invoice index over all 20,819 invoices whether or not an event asked for it.

Accruals now takes the FX rates once for the call and sums in place with `conv`'s own arithmetic in the same order, keeps each month word for the length of the call, and builds no approved key when nothing is approved. `projectPay` reads the log once, collecting only the types terms, TDS, owed and the runs need — each reader still gets its own list in log order — and builds its invoice index only when an approval or run event asks for it. On a busy machine, interleaved old/new minima at 10,000 were about 41 → 31 ms for accruals and about 39–51 → 14–17 ms for `projectPay`. Every figure is unchanged: seeded accruals and pay hashes captured from the old code at 2,000 shipments still hold (checked identical at 10,000 offline), accruals with approved invoices and at finance's FX rates are hashed too, and planted pay events name every type the one pass collects, so dropping one changes a figure in `scale1472accrualstest`.

## Reading the whole log orders and folds with less work (#1472)

The full log read — `flatten` over the stored documents, then a full `project` of the 105,332-event log — was profiled offline at 10,000 simulated shipments (seed 1472, 180 days). Simulated times carry a fraction of a millisecond, which is what the old ordering spent its passes on: four 16-bit radix passes over the float64 bits of `recordedAt`, moving the low word, the high word and the index on every pass. `flatten` now orders by the whole-millisecond part of each time from the earliest in three 12-bit radix passes over the integer key (more only for a span wider than about 2.2 years, the plain sort kept for a time that is not finite), moving only the index array; events inside one whole millisecond then order by exact time and id, as the comparator did. De-duplication by `eventKey`, last copy winning, is unchanged and is now the larger half of `flatten`.

The fold behind `project` sizes its leg and milestone lists once from the plan instead of growing them, keeps the estimate-in-force times in one typed array, walks legs and milestones written out where they are used instead of through lookup closures and a leg-start list, takes the milestone branch first (most of a log is milestones), and settles each leg's status, the last acted milestone and the open-milestone count in one walk instead of three scans and a fourth inside the status reading. Grouping a full log no longer tests every event against an infinite `asOf`.

On a busy machine, interleaved A/B minima at 10,000 shipments: `flatten` about 105 ms to about 81 ms, a full `project` about 128 ms to about 105 ms. Every figure and the order are unchanged: the seeded flatten and shipment hashes captured from the old code at 2,000 shipments still hold, the 10,000-shipment order and projection are element- and figure-for-figure identical offline, and planted fractional ties, live/sandbox pairs, duplicates, wide spans, negative times and divergent logs are checked against a plain dedup-and-comparator reference (`scale1472flattentest`).

## Before paying: the board stops keying every invoice to find a copy (#1472)

The Before paying board (`payBoard`) took 60–101 ms offline at 10,000 simulated shipments (seed 1472, 180 days, 105,332 events, the sample rate cards published and a simulated invoice for every leg — 20,819 invoices). Profiling it apart: the EU carbon scan was about 1 ms of that, because the simulated invoices carry no ETS or FuelEU line and it only walks 82,698 matches; the largest single cost was building a copy key — carrier, number upper-cased and stripped, total to two places — for every invoice, although a key is only ever looked up for a staged invoice that has not been entered, and a copy shares its carrier. Next was judging each invoice, which walked its lines twice and wrote the same money amounts out again for every flagged line.

Copy keys are now worked out only for a staged candidate's carrier (and a number already in plain capitals is kept as it stands), judging walks the lines once and keeps each money word for the length of the board, and the board takes only the carbon questions from a new `carbonQuestions` in `eucarbon.ts`: the same judge and the same words in the same order as `carbonLines`, but no contract asked for, no estimate worked out where the verdict does not rest on it, and no full carbon line built or sorted for the board to throw away. Interleaved old and new on a busy machine at 10,000, the board went from about 123 ms to about 61 ms at best (medians about 176 ms to 103 ms). Every figure and reason is identical, pinned by a seeded board hash captured from the old code at 2,000 shipments, with planted carbon lines of every verdict and a staged copy whose number is spaced, hyphenated and lower-cased checking the paths the seeded log lacks.

## Appends fingerprint and group only what was appended (#1472)

#1715 left two per-append scans behind, profiled offline at 10,000 simulated shipments (seed 1472, 180 days, 105,332 events): `eventVersions` about 25 ms on every append, fingerprinting every event to move one type’s version, and snapshot reuse through `projectWith` about 45 ms, regrouping and re-fingerprinting the whole log on every call. The identity check that now guards both — every kept event standing identical at the head of the new array — is under 1 ms.

An append lands as a new array holding the very same event objects with the new ones after them, so `eventVersions` now keeps the last log and its versions and fingerprints only the appended tail, copying a touched type’s entry before it moves so a map handed out earlier keeps the versions it was handed out with; an untouched type keeps its entry and an unchanged log keeps the whole map. `projectWith` keeps the grouping a snapshot was projected from beside the snapshot and groups only the tail the same way, continuing each touched shipment’s fingerprint from its stored value and copying its entry before its events grow. Anything that is not the kept log plus a tail — a shorter log, a same-length replacement, an event written into the middle, a divergent tail, an older snapshot reused after its grouping was extended — fails the check and is scanned or grouped in full, so a divergent log can never read the previous versions or grouping. On a busy machine the minima at 10,000 were about 2 ms for an `eventVersions` append (the array spread included) and about 26 ms for a `projectWith` append, against about 96 ms and 125 ms for the same calls before; what remains in `projectWith` is walking every shipment to build the result, cache and folded maps. Every figure is unchanged: the seeded versions and shipment hashes captured from the old code at 2,000 still hold, and each append, replacement, regroup and branching step is checked against a full scan or full replay, order included (`scale1472appendtest`). The tail is grouped by the same helper the incremental projector uses, #1715 having merged while this was building.

## Stock by site stops repricing every delivered leg, and money words are kept (#1472)

The remaining Orders tabs (Marketplace, Carrier desk, Stock by site) and the Freight audit tabs beside EU carbon and the invoice tax check were profiled offline at 10,000 simulated shipments (seed 1472, 180 days, 105,332 events), with the sample rate cards published and a simulated invoice for every leg (20,819 invoices). Marketplace's projections are about 5–12 ms, Carrier desk's bookings about 5–7 ms, and most Freight audit tabs are under about 10 ms of their own kernel work (Finance desk, Recoveries ledger, Claims, Compliance, Customs papers, Bills at arrival, Accounting export, Client billing); the larger ones were Before paying's board (about 60–101 ms over 20,819 invoices), Recoveries' candidates (about 50–63 ms), Accruals (about 23–45 ms), Payables (about 21–28 ms) and Demurrage boxes (about 10–30 ms). The dominant tab cost was Stock by site's route costs at about 256–308 ms: pricing 9,786 delivered shipments' legs through `legContract`, whose working strings formatted the same few dozen card rates with Intl about 97,000 times, and the whole pricing ran again as the clock moved.

`exactMoney` now keeps its answers by value, currency and places (a value rounding to zero is not kept, since −0 and 0 write differently), a card's allowed-charges words are kept per card, Stock's leg prices are remembered per shipment while the cards and loads stand, route percentiles sort once in a typed array, and Carrier desk scores group invoices and tenders by carrier instead of rescanning both for every carrier. Route costs fall to about 147 ms on first pricing and about 13 ms when the clock moves and the leg prices stand; pricing every leg falls from about 292 ms to about 106 ms, and carrier scores from about 41 ms to about 33 ms. Figures are identical, pinned by seeded hashes captured from the old code at 2,000 shipments and checked at 10,000.

## The incremental projector groups only what was appended (#1472)

The projection paths around the shipment fold were profiled offline at 10,000 simulated shipments (seed 1472, 180 days, 105,332 events, 9,995 delivered): a full projection about 100 ms (the fold itself, made map-free in #1714, which merged while this was building), `flatten` about 100 ms, a one-event append through the incremental projector about 45 ms, snapshot reuse about 45 ms (it regroups on every call), `eventVersions` about 25 ms, the analytics compute about 20 ms (about the same with 10,000 exceptions and invoices planted), and the incremental projector over an unchanged array — same clock or the next coarse slot — about 6 ms. Of the append’s 45 ms, about 33 ms was regrouping and re-fingerprinting all 105,332 events to refold one shipment.

An append lands as a new array holding the very same event objects with the new ones after them, so the projector now checks that every kept event stands identical at the head of the new array and then groups and fingerprints only the appended tail, continuing each touched shipment’s fingerprint from its stored value. A touched shipment’s entry is copied before its events grow, so a state folded earlier keeps the `events` list it was folded from, and a new shipment joins at the end, where a full grouping would first meet it. Anything that is not the kept log plus a tail — a shorter log, a same-length replacement, an event written into the middle — fails the check and is regrouped in full. The one-event append is about 9 ms offline at 10,000, and every figure is unchanged: the seeded hash captured from the old code at 2,000 still holds, and each append, replacement and regroup step is checked against a full replay, order included (`scale1472incrementaltest`).

## Prediction quality, round three: scoring gathers the log once, the fold builds no maps (#1472)

`scoreClaims` was 421 ms of the offline profile before round two, and round two's fixes to it were not measured on their own. Profiling current main offline at 10,000 simulated shipments (seed 1472, 180 days, 105,332 events, 9,995 delivered) put the Prediction quality tab's kernel work at roughly: `scoreClaims` about 295 ms, the calibration replay about 107 ms, `oneLog` of an ordered log about 57 ms, the adaptive walk about 34 ms, held-out coverage about 31 ms, grouping about 25 ms, carrier errors about 21 ms, OS errors in a 30-day window about 7 ms and the scorecard about 3 ms — about 580 ms in all, with `scoreClaims` still dominant and the shipment fold behind most of the rest (about 30,000 folds in scoring, about 40,000 in calibration).

`scoreClaims` now gathers everything it asks of the log by kind — a shipment's events and plan, the first radar warning about it, predictor turns, ops plans, invoices and what settled them, recovery cases, bookings — in the one pass that cuts the log to its workspace and checks its order, where each used to be a scan of its own; a log that is not in recorded order is sorted and gathered again, and when nothing is cut the log itself is handed to the projections instead of a copy. The shipment fold in `kernel/projector.ts`, which every replay runs, finds its handful of legs and milestones by walking them (from the end, so a repeated seq or code keeps the last, as the maps did) and keeps the estimate in force in a list beside the milestones, instead of building three maps per fold; a withdrawal is noticed in the same pass. `inWorkspace` checks the workspace stamp before the shared-types set, which most events never reach.

Interleaved old/new offline at 10,000 (busy machine, minima of twenty, two cycles): `scoreClaims` about 293–298 ms to about 219–251 ms, calibration replay about 105–108 ms to about 68–70 ms. Every figure is unchanged: claims (`8df62056`), scorecard, carrier and OS errors, calibration errors, the adaptive walk and held-out coverage hash identically at 10,000, the seeded hashes in `scale1472predtest` still hold at 2,000, a reversed or shuffled log and one with live and future events interleaved score exactly as the ordered log (`predscoretest`), and a planted fold pins repeated legs and steps, a stale estimate, unknown legs and steps, and withdrawal (`scale1472predtest`).

## Numeric sorts stop paying for a comparator (#1472)

The kernel was swept for `.sort(` inside per-shipment, per-leg and per-row loops and for the same array sorted repeatedly, profiling the main tab computations offline at 10,000 simulated shipments (seed 1472). The dominant cost was the process map: each edge's hours, planned hours and overrun — thousands of numbers per edge — were sorted with a comparator for their medians and quartiles, and every shipment's trace sorted its handful of steps twice. Numbers behind a median or quantile now sort in a typed array (`sortedNums` in `kernel/stats`, used by the process map, metrics, analytics, radar and workload), with anything non-finite keeping the comparator sort exactly, and a trace already in time order is checked instead of sorted. The process map went from about 256 ms to about 221 ms offline at 10,000 (best of seven); every figure is identical, pinned by seeded hashes captured from the old code at 2,000 and checked at 10,000.

## Analytics tables draw their first 50 rows, and a hidden table is not drawn at all (#1472)

The Prediction quality, Process map and Emissions tabs were audited for unbounded first draws at 10,000 simulated shipments. Most tables were already capped (lanes and carriers at 8 or 9, process paths at 8 with Show all, prediction outcomes at 8). Three were not: the Emissions lane table rendered every client, mode and lane row even while hidden, the Process map connections table and the client modal-shift table rendered every row once opened. The lane table now renders only when opened, and all three draw their first 50 rows with Show all for the rest; totals and counts are unchanged. The arrival-range sweep on Prediction quality is memoised by the hour instead of re-ranging every shipment in transit on each clock tick.

## Process map and Emissions: the decarbonisation programme stops repricing the same lanes (#1472)

The Process map tab was 1,675–1,709 ms and Emissions 1,079–1,224 ms in the browser at 10,000 simulated shipments after the first round of fixes, and both tabs run the decarbonisation programme. Offline that programme was the dominant kernel cost: each client's pathway asked for lane figures the other clients had already worked out — 103 asks over 43 distinct lanes, pricing 93,679 legs — the modal-shift tool priced every alternative over all shipments, and progress against the target re-priced every leg's CO2e once per window. Lane figures are now shared across one programme, with only the weight-dependent CO2e worked out again for each typical weight; modal shift indexes shipments by lane and remembers each lane's first carrier; lane figures sort their transit times and costs once instead of four times; and progress buckets its trailing year and calendar years in one pass. Legs priced per programme fall from 93,679 to 28,943, and the programme takes about half as long offline at 10,000 shipments. Figures are identical, pinned by seeded hashes captured from the old code.

## Prediction quality, round two: the adaptive range walk keeps its window sorted (#1472)

Prediction quality still took 4,145–5,083 ms in the browser at 10,000 simulated shipments after the day-label cache. Profiling the whole tab offline on the seeded 10,000-shipment log (seed 1472, 105,332 events, 9,995 delivered) put about 2,188 ms of about 3,086 ms of kernel time in the adaptive conformal walk: for each of 39,980 replayed prediction errors it filtered the last 400 errors of the mode by bucket and sorted the pool twice. The walk now keeps each mode's window sorted, whole and by bucket, as it slides, so a band is two picks from a sorted window and sliding is one insert and at most one removal; offline the walk fell to under 100 ms. The kept-predictions log read no longer rebuilds a log that is already one workspace, each event once, in recorded order through a map and a comparator sort, `scoreClaims` no longer resorts an ordered log or rescans a shipment's plan, moves and outcome per claim, cases are indexed by invoice instead of rescanned per disputed invoice and flagged line, and the scorecard counts each row in one pass. Every figure is unchanged: claims, scorecard, carrier and OS errors, calibration errors, the adaptive walk's bands, levels and tallies, and held-out coverage all hash identically to the code before this change on the seeded log, and the sorted-window walk is checked figure for figure against the sorting walk on repeated errors, shared delivery times and sliding windows.

## Date cells in a sheet are read by arithmetic, not a regex chain (#1472)

A date/parse sweep of the kernel outside the Intl sweep’s files (#1708) and the other builders’ lanes, profiled offline at 10,000 simulated shipments (seed 1472, 180 days, 105,332 events). On the analytics side no per-row date work came near 30 ms — the pick-up weekday factor key is about 1 ms over 9,995 delivered rows, week starts over every leg about 4 ms, S&OE week keys about 7 ms. The dominant cost was intake: `readDate` in `kernel/sheetclean.ts` ran a regex chain at about 0.9 µs a cell, and a 10,000-row sheet’s date cells are read again by the column check, the order check and the cleaning — 20,000 date cells took about 18 ms, the column check over all eight columns about 113 ms, and cleaning with two date columns about 43 ms. The shapes a sheet writes most (`yyyy-mm-dd`, `dd/mm/yyyy`, `d Mon yyyy`, those with a plain time, and Excel day numbers) are now read by arithmetic, a word that cannot start a date is refused at once, and day validity is arithmetic instead of a fresh `Date`; anything else falls through to the same chain as before. Offline the same 20,000 cells now take about 5 ms, the column check about 42 ms and the cleaning about 27 ms, with every cell reading exactly as before, pinned by seeded and edge-sweep hashes captured from the old code.

## Dates and amounts keep their Intl formatters (#1472)

Following the EU carbon finding that `toLocaleString` with options costs about 24 µs a call, the kernel was swept for formatters built per shipment, leg or row. A date with options costs about 62 µs a call and a number with options about 27 µs, against under 1 µs for a kept formatter, while plain `toLocaleString('en-IN')` with no options is already cheap and is left alone. The dominant cost was intake date parsing: `zonedToUtc` built two `DateTimeFormat`s per row, so 10,000 dated rows took about 2.1 s offline at 10,000 simulated shipments (seed 1472); it now takes about 0.13 s. Every per-call date or number-with-options formatter in the kernel outside the EU carbon, sensor/rule, warehouse and invoice-check lanes now goes through the kept formatters in `kernel/intl.ts`, so the same formatter object formats the same value and every date, amount and working string is byte-identical, pinned by a seeded hash test captured from the old code.

## Shipments idle: the radar stops rebuilding every slot (#1472)

The Shipments screen opened in 111 ms at 10,000 simulated shipments but cost 1,234 ms of long tasks over 45 idle seconds. Its own rows are not the cause: offline at 10,000 shipments the list sort, the rows filter and sort, and the exception badges each take a few ms. The shared cost is the disruption radar re-sensing every couple of minutes, where building its observation index rebuilt every shipment’s slots from its events and legs although the shipment objects had not changed. A shipment’s slots are now cached per shipment object, checked against every event, leg and milestone object they were built from, so a log that grew or a same-length log of different events rebuilds; copies go into each index, so changing a slot in one index cannot reach the cache. The Sunday check in the radar baseline is arithmetic now instead of a fresh Date per slot. Offline at 10,000 shipments (seed 1472, busy machine, minima) the index rebuild fell from about 95–114 ms to about 37–40 ms and the radar pass from about 23–35 ms to about 8–11 ms, with the radar figures byte-identical, pinned by a seeded hash test.

## Idle tick: the minute clock no longer rebuilds the fleet’s clocks (#1472)

Idle long tasks at 10,000 simulated shipments were 1,234 ms per 45 s on Shipments, 723 ms on Exceptions, 750 ms on Radar, 1,760 ms on Client billing and 1,919 ms on Analytics. The heavy projections already sat on the five-minute coarse clock, but demurrage and detention boxes, partner onboarding and the supply hits sat on the minute clock: every idle minute rebuilt every container box, rescanned the whole log for partner documents, and their fresh identities re-ran the exceptions projection — with its worker copy of the whole fleet — although its own key already sat on the coarse slot. Those three now sit on the coarse clock with the rest, so a document lapsing or a box crossing into charge inside a slot is picked up at the next slot, at most five minutes later. Recorded empty returns are folded once per return event instead of being rescanned from the log on every box rebuild, boxes read their milestones in one scan, and the projector keeps the log’s grouping and per-shipment fingerprints by array identity, so a coarse tick over an unchanged log refolds only the shipments still moving instead of regrouping every event (about 94 ms to about 13 ms offline at 10,000 shipments, busy machine). Figures are identical at the coarse clock, pinned by a seeded hash test with planted edge cases: a recorded return, a document expiring inside the slot and one already lapsed, and a same-length divergent log that must not read the kept grouping.

## EU carbon leg estimates no longer format tonnes through Intl (#1472)

The Freight audit EU carbon tab was 497 ms at 10,000 simulated shipments. Its leg estimates formatted tonnes with `toLocaleString('en-IN')` about five times per leg, and rescanned every allowance price for every leg. Tonnes are now grouped by hand in the same Indian style with the same rounding, and one pass over the legs shares each departure day's price window, rules and day text. Figures and working strings are identical, pinned by a seeded hash test. The other second-tier tabs profiled (Marketplace, Carrier desk, Stock by site) had no kernel cost over about 40 ms offline at 10,000.

## Practice spot carriers without a current bid (#1697)

For an open practice spot offer on a simulated load, the sandbox lists invited carriers without a current recorded bid. A bid may have been withdrawn; the list does not assert that the carrier never replied.

## Exceptions pass stops rescanning every shipment (#1472)

Deriving exceptions at 10,000 shipments no longer rescans each shipment’s events four times for its sensor limits and readings, and the milestone rules count in place instead of flattening every leg. The exceptions raised are unchanged.

## Digests: data quality skips shipments outside its window (#1472)

The Analytics Digests tab was 1,014 ms at 10,000 simulated shipments. Its largest share was the data-quality scores, which built event maps and ran every check for every shipment although the window is 28 days. A shipment with no step time, actual report or silent open step that can land in the window is now skipped, the previous reported step is tracked instead of slicing and reversing the milestone list per step, and an unmerged reference id no longer builds a set to prove it is its own canonical id. Offline at 10,000 shipments the data-quality pass fell from about 99 ms to about 28 ms (median) and the whole digest pipeline from about 256 ms to about 192 ms, with the scores and all three role digests byte-identical, pinned by a seeded hash test.

## My work opens faster: the event log no longer re-sorts by comparison (#1472)

My work's own work at 10,000 simulated shipments is near zero (the assigned queue is empty in that seed; `myWork`, mentions, feed health and the agent book together measure under a millisecond offline). Its first-open and idle long tasks were shared projections, and the largest was `flatten()`: every docs change re-sorted the whole 105,332-event log with a comparator over event objects of many shapes (min 152 ms, median 201 ms offline on a busy machine, interleaved A/B; the next shared costs were the radar index at about 135 ms, in the map lane, and everything else under 30 ms). The log now orders by four radix passes over the float64 bits of `recordedAt` — exact for the non-negative finite times events carry, with the plain sort kept for anything else — and same-millisecond ties still order by id. Min 51 ms, median 89 ms in the same A/B. The order is unchanged: a seeded hash captured from the old code, with planted duplicates, ties and a live/sandbox pair sharing an id and a millisecond, matches in `scale1472myworktest`, and the full 10,000-shipment order is element-for-element identical offline. Nothing in `src/kernel/company/` or the map lane was touched. Remainder for #1472: browser re-measurement of My work open/idle, Network idle (map lane), and tightening `scale.spec.ts` limits at 1,000.

## Three more projections no longer sort the whole log (#1472)

A sweep of every kernel project* function outside src/kernel/company/ at 10,000 simulated shipments (105,332 events) found three still sorting the entire event log before reading only their own event types: the document reader choice (~169 ms), CBAM (~142 ms) and client life (~120 ms); the next slowest projection was ~10 ms. They now filter to the types they read first (~2–4 ms each), which keeps the order among those events — including same-millisecond ties — and so gives identical figures, pinned by a seeded hash test with planted ties.

## Latest practice reading by tracker (#1694)

A simulated shipment's sandbox sensor view shows the last known sample reading time for each practice tracker, so one device cannot hide another's older record. It makes no claim about device health or cargo condition and excludes live feeds.

## Emissions pathway: no per-lane rescan of every shipment (#1472)

The Emissions tab was 2,363 ms at 10,000 simulated shipments, with the decarbonisation programme about 670 ms offline. Each client's pathway rescanned every shipment once per lane to find the lane's top carrier, and lane option stats rescanned all shipments per lane. Carrier legs are now counted while the lanes are built, and option stats receive only shipments with a leg on that lane. Figures are identical, pinned by a seeded hash test.

## Answer practice warehouse dispatch requests (#1692)

The sandbox warehouse can make a pick list or decline a simulated dispatch request from a simulated customer using the existing warehouse rules. The customer view follows the recorded answer. No real customer requests or live integration are added.

## Process map cards no longer sort the whole log (#1472)

The Process map tab was 2,867 ms at 10,000 simulated shipments. Three hub-card projections — master data governance, CAPA and contract life — each sorted the entire event log before reading only their own event types (~150 ms each offline at 10,000 shipments, 105,332 events). They now filter to the types they read first, which keeps the order among those events and so gives identical figures, pinned by a seeded hash test with planted same-millisecond ties.

## Reach more practice early-payment invoices (#1689)

The simulated early-payment panel can show additional eligible or previously requested invoices instead of silently stopping after the first 25. The existing screening and approval rules are unchanged; no real lender is connected.

## Practice customer dispatch requests (#1686)

A practice warehouse customer can see its own simulated dispatch requests, wanted dates, items and recorded status. A request is not a dispatch; mismatched pick records need checking. Two practice requests are appended to the sample warehouse.

## Prediction quality opens faster at 10,000 shipments (#1472)

The Prediction quality tab was the slowest Analytics tab at 10,000 simulated shipments (7,853 ms long task). Profiling `scoreClaims` offline put most of the cost in formatting a day label for every claim with `toLocaleDateString`; labels are now cached per UTC day, since the label depends only on the date. The scorecard's week buckets also push into their arrays instead of spread-copying them per claim. Offline on the seeded 10,000-shipment log, `scoreClaims` went from about 2,005 ms to about 523 ms, with the claims hash identical to the old code's.

## Tab timings at 10,000 shipments, and the lane book indexed (#1472)

Every tab of Orders, Freight audit and Analytics was measured at 10,000 simulated shipments, with My work and Network opening and idle. The slowest tab outside the map lane was Orders → Trips: it asked the lane book for every open order, and each ask scanned every lane. Lanes are now indexed by their two ends, so Trips' long task fell from 1,261 ms to 58 ms with the same lanes in the same order. Prediction quality's grouping and carrier-estimate lookup no longer rescan or recopy per row. Figures are unchanged; a test checks the index against a full scan for every pair of ends.

## Practice early-payment offers follow the clock (#1684)

The sandbox early-payment page refreshes offer expiry and repayment status as the workspace clock advances, and gives the offer's expiry time. A simulated offer is no longer left actionable on screen after its recorded expiry. No live lender or money movement is added.

## Practice warehouse notices needing a receipt check (#1679)

A practice customer's warehouse view lists its simulated notices whose recorded expected time has passed and for which no receipt is recorded. It is a follow-up on records, not a claim that goods or a truck are late. The count and list exclude other customers, received notices and invalid times, and are available in the sandbox only.

## Browser tests are divided by how long they take (#879)

CI dealt the browser tests out in turn, so one of the six parts could get several slow ones and everyone waited for it.
The 40 slowest now go to the parts first, by their measured time (`scripts/browser-slow.json`). Every test still runs once.

## Extraction evidence is checked against the text (#818)

The after-merge checks keep flagging `status.emails` extraction below its usual score. The prompt already asks the model to leave out anything it cannot support with an exact quote, but nothing checked that quote. Now, when the document or email words are in hand, `toExtraction` locates each event's evidence quote in the source text (spacing and case aside, via `kernel/locate.ts`): a candidate whose quote is invented or missing is not included by default and carries a warning for the person checking, instead of riding on its confidence alone. Image extraction has no words to check against and is unchanged. Stand-in tests in `aitest`; no live model calls. Part of #818 — the nightly score itself is the free model's noise and stays watched there.

## Rule-written fallbacks for the remaining AI tasks (#413)

Every AI task in `kernel/aitasks.ts` was audited for what answers when Claude is unavailable (rule 3). Most already fell back to rules at the caller. The five page-used gaps now have rule-written answers, each labelled as such on its page with a test: the client report summary (`ruleReportSummary`, headline figures copied exactly), taught-routine reading (`ruleReadRoutine`, fixed words into the same lists, hours as written, forbidden asks named), booking advice (`ruleAdvice`, the ranking's first choice with its figures; only preselects), tender highlights (`ruleTenderHighlights`, risk and trade-off facts copied exactly), and document/email extraction (`ruleExtraction` over the words in hand, OCR first for images, candidates to the inbox for a person). Nothing is sent, posted or booked by a fallback. Live-model CI, its key, spend cap and routing stay open on #413 for the code session/owner.

## CI keeps the evidence of a second try (#879)

When a browser test failed and then passed on its second try, GitHub threw away the picture and the page's state from the
first one. They are now kept for 14 days as `playwright-report-<part>`, as for a failed part.

## Practice warehouse stock age

A practice customer’s warehouse view now counts pallets in locations by item and completed days since recorded putaway. Picked and dock pallets are excluded; missing or future dates are shown separately. This is simulated stock age, not product expiry or shelf life, and no sampling range applies to the counted stock.

## Ask for a screen: learn and find kept pages

An Academy lesson practises keeping and removing a page, with each step checked against the learner's own events. The Tower tour and glossary explain page parts, filters and kept pages. The command bar finds the current person's kept pages and reopens the chosen page with current workspace data.

## Sim and data: the section list marks the right section (#879)

A section chosen while its content was still loading was marked as the one after it, and stayed so until the page was
scrolled. The list now looks again when a section changes height. This was also why `jumplist` needed a second try on GitHub.

## Two more tests steadied for January (#879)

The browser tests were also run with the clock at 14 and 31 January 2027. Two failed there only because of the date: the
radar's marks test now sets its own day, and the engraved Tower's test allows for days with more open exceptions.

## Rule-read tender replies when Claude is unavailable (#413)

A carrier's tender reply can now be read by rules alone: clear acceptance or decline wording is read as such, a counter-rate is a decline carrying the counter, and conditional, questioning or mixed replies stay unclear for a person to judge. The reply dialog offers "Read without Claude" and falls back to the rule-read when a Claude read fails, with the error still shown. Nothing is recorded until a person confirms, as today. Live-model CI, its key, spend cap and routing remain open on #413.

## Ask for a screen: recorded recovery, tender and shipment changes

The no-AI page rules can show the amount asked in open recovery cases, carrier tender refusals in the last 90 days and shipment changes from the same time yesterday. The recovery projection applies recorded dispute settlements; historical comparison includes archived shipment events. Counts and sums cover the recorded data and say that no sampling range applies. The pages are read-only and respect the person's access and workspace.

## Tests and practice data that would have failed in January (#879)

Every browser test was run with the clock moved to six dates up to 5 January 2027, and the ones that failed were fixed.

- Practice ERP connection: the simulated ERP wrote dates such as 03-01-2027, which can be read two ways, so on the first
  days of a month the import refused nearly every order. It now writes the year first.
- Practice warehouse: from the 4th to the 19th of a month the monthly bill of Kiran Foods (practice) had no storage on it. The oldest
  receipt now always falls inside the billed month.
- Risk cascade in 3D: the names no longer show piled up in a corner before the first frame is drawn.
- Tests: the Academy's road lesson enters dates counted from today; the long horizon expects 13 quarters when the plan
  starts partway through one; the map's radar rings are looked at with no shipment over them.

## Page speed at 10,000 shipments (#1665)

Measured in Playwright Chromium on main e08620f with 10,000 simulated shipments (105,201 events): long-task sums on opening / idle 45 s were My work 9,500 ms / 0, Exceptions 199 / 723 ms, Shipments 111 / 1,234 ms, Client billing 3,107 / 1,760 ms, Analytics 1,068 / 1,919 ms, Network (Map) 69 / 6,488 ms, Radar 242 / 750 ms. Network's idle cost is the map lane and is left to that builder. Three fixes: My work draws the first 50 assigned exceptions with a show-all (counts unchanged); Client billing draws the first 50 delivered-not-billed rows and waiting-for-proof entries, and its queue days and period bounds move on the coarse 5-minute clock; Analytics' date window moves on the same coarse clock instead of every 20-second tick, and emissions are only computed on the emissions tab. Figures are the same within each coarse slot (`pagespeedtest`); the window can lag the wall clock by under five minutes, as the projections already do. Nothing in `src/kernel/company/`, the audit/checker/findings/prospect files, or the Ask page was touched.

## Ask for a screen: daily triage by rule

The no-AI page rules recognise a daily picture, urgent exceptions and where to start a call. The daily figures use today’s period; a person decides whom to contact. A best-client comparison says it means on-time delivery. Tests cover the Chennai clarification retaining its client and flagging an unrecognised product. Recovery balances, declined tenders and changes since yesterday still need data the page builder does not receive.

## A candidate reader must beat the current one on every document type (#1370)

Part 3's promotion rule is now code: `readerPromotion` in `kernel/readerpromotion.ts` decides, from supplied scores only, whether a candidate document reader may replace the current one. Both runs must name the same held-out made-up set, cover the same document types with the same pages and expected rows, and add up; the candidate must be no worse on any type or measure (amounts right, rows missed, rows invented, totals right) and strictly better overall on at least one measure. Missing types, mismatched sets, real-document scores and impossible counts are refused with reasons, and every decision carries the caveat that made-up pages flatter every reader. It runs no reader, calls no model, collects nothing and deploys nothing (`deploys: false`); a person still decides. Seeded tests score both readers with the harness's own `scorePage` over the 100 held-out pages. Collection, consent, training, any model and the legal wording remain open on #1370 for the owner and legal review.

## The Ask page's map test no longer fails by the hour (#879)

- `askpage` read the corner of the map as sea. Around 05:40 UTC the demo's shipments frame the map so that the corner is
  land. The test now finds a point at sea first.

## Rule-written escalation draft (#413)

The escalation dialog now has a labelled no-AI answer: `ruleEscalation` in `kernel/aitasks.ts` writes the draft from the exception and shipment facts alone (references for that leg only, what is late or missing with planned versus actual or estimated times, the SLA deadline or a plain few-working-hours ask when it has passed, and only an urgent tone saying URGENT). "Write without Claude" fills it in directly, and a failed Claude draft falls back to it with the error still shown, instead of leaving only editable fields. Seeded tests in `aimanualdisputegoldentest` grade it with the same golden grader as the stand-in reply. No live Claude calls, and nothing in `server/`, `supabase/` or migrations: live-model CI, its key, spend cap and routing remain open on #413.

## Radar observation index regression coverage

Added an offline test that checks mixed, made-up shipment reports produce the same radar observations whether indexed together or separately, in different shipment orders. It also checks due-date range boundaries.

## Map and 3D tests use a small computer's window (#879)

- `WITH_3D` in `tests/browser/fixtures.ts` sets a 1120 by 720 window. The test machines draw maps and 3D views in
  software, where every pixel costs time. A test that sets its own size keeps it; `maps` and `scenelook` keep 1440 by 1000.

## Kernel speed at 10,000 shipments, second half (#1472)

The other three from the measured list (10,000 simulated shipments, 180 days, seed 1472), figures identical (seeded hashes in `scale1472moretest`, captured from the old code): radar ObsIndex (127 ms median before) now builds with plain loops and scratch buffers reused across shipments instead of a map and flatMap objects per shipment (min of five 117 ms to about 92 ms on a busy machine; the 36,332 slots and 48,604 observations themselves still have to be allocated); analytics rows (84 ms) bucket delivered shipments into weeks in one pass with an on-time set, instead of filtering every week and scanning the on-time list per shipment, group lanes by push and sort once for the three quantiles, and cache canonical carrier refs (min 78 ms to about 32 ms); emissions (75 ms) cache the pure carrier index and leg kilometres and label lanes once per profile (min 65 ms to about 49 ms). Nothing in `src/kernel/company/` was touched. Browser screen timings at 10,000 and tightening `scale.spec.ts` limits remain for a session with Playwright Chromium.

## Cost-to-serve tour

The Analytics tour opens cost to serve and explains that estimated activity time stays separate from measured figures.

## Decarbonisation tour

The Analytics tour opens the decarbonisation programme on Emissions, with a note when there are no deliveries to show.

## Shipment status shapes

Shipment milestones and journey exceptions use different shapes as well as colours for overdue and urgent states.

## Kernel speed at 10,000 shipments (#1472)

Measured offline on 10,000 simulated shipments (180 days, seed 1472, 105,332 events; median of five runs): shipment projection 183 ms, radar ObsIndex 127 ms, inventory 111 ms, invoice matching 85 ms, analytics rows 84 ms, emissions 75 ms, exceptions 34 ms, twin fit 33 ms, analytics compute 18 ms. Three fixes, figures identical (seeded hashes in `scale1472test`, captured from the old code): the projector indexes legs and milestones once instead of finding them per event (min 144 ms to about 100 ms); inventory groups moves and open actions once instead of filtering every move per position (76 ms to about 48 ms); invoice matching hoists the reference-key entries out of `buildIndex`'s per-shipment loop (80 ms to about 64 ms). ObsIndex was tried two ways and did not move: its cost is allocating 36,332 slots and 48,604 observations, so it is named here rather than changed. Nothing in `src/kernel/company/` was touched. Browser screen timings at 10,000 and tightening `scale.spec.ts` limits remain for a session with Playwright Chromium, as the issue describes.

## The guide answers sooner on a screen with no data (#879)

- Where a tour step's screen has no data yet, the guide shows its note after about a second. It looked for each part in
  turn first, 3 to 6 seconds in all.
- The two tests that walk every tour go on as soon as the guide has its answer.

## The slowest map tests draw a smaller picture (#879)

- `moreshapes` (every look, on a computer) and `markshapes` (live flows by status) use a 1120 by 720 window, which still has
  the computer's layout, and search their pictures without making an array for every pixel. The checks are the same.

## The radar baseline no longer holds the page at 10,000 shipments (#1612)

The baseline spread worked out the same sorted median once for every residual, so its cost grew with the square of the list and the two-minute radar pass blocked the page for seconds. The centre is now worked out once (`robustSd` in `kernel/radar.ts`), and party groups are built by pushing instead of copying. Every figure is identical by construction, proved against the old formula on seeded residuals in `radarbaselinetest`.

## The keyboard goes back to the list when an exception closes by itself (#879)

- Exceptions: when the exception being read was resolved, by a person or by itself, or the row in use left the list, the
  keyboard was left on nothing. It now goes to the selected row of the list.
- The map shape test checks two looks on a phone and all five on a computer, since the colours do not depend on the
  width.
- `waterscene` measures a whole box: at some hours the demo is drawn two shipments to a box, and it measured a half one.

## Carrier status imports

Short place names suggest recorded sites for a person to confirm. Carrier files use an order shown by their date column or ask for one; the offline score reports rows awaiting confirmation separately from wrong alarms.

## Client quote requests

When no routes are available, the client portal asks the client to contact the logistics team. The team form retains its setup path.

## Known carriers

Live loads recognise a carrier the team has booked or has a real rate card with, even when there is no rate for the current lane.

## Client portal next step

The next step identifies its date as planned or expected, and says when a past step has not been reported yet.

## Make number wording clear

Negative rupee amounts put the minus sign before the symbol, scale notes no longer say zero is not zero, and accruals use “leg” for one.

## A taught routine offered from your own pattern (#1600)

When a person's own closed exceptions show a pattern — at least eight cases of one kind over at least three days in the last 180 days, nearly all handled the same way by that person — the Teach a routine screen offers that handling as a routine. It is only a suggestion inside the existing six safe actions: nothing is written or run until the person checks the steps, tests it on past cases and starts it in shadow mode, and anything to a carrier still waits for a person. Saying no, opting out of being an example, or already teaching it ends the offer. Sandbox and Live both read the person's own log, labelled simulated in the sandbox; what an agent has earned does not read the pattern.

## Shorter waits and two steadier browser tests (#879)

- `replan` and `optimise` move the page's clock on where they waited 18 and 12 seconds in real time. On a Mac `replan`
  went from 34 to 8 seconds. Both were checked to fail on builds broken on purpose. `optimise` now also checks that
  events arrived while the proof stayed on screen.
- `lanemapphone` reads the map's zoom only once the map has reported it; `branches` takes its first count only once the
  workspace's own late events (radar warnings, sample rate cards, diesel prices) are saved.

## Check prices without matching timestamps

The Live price regression checks monetary fields and currency amounts instead of matching price digits inside unrelated timestamps.

## A choice of document reader: Private, or With Claude (#1368)

One reader seam (`kernel/readers.ts`): Private is the rules and OCR in the browser, the default and the fallback. An admin can choose With Claude for the team (`DOC_READER_SET`, in Sim & data → Security and privacy); Private still runs first, the page asks before a file first leaves the browser, and Claude Haiku then returns corrections and missing rows through `kernel/ai.ts` only, so the daily budget, call log and AI-off guard apply. Each row says which reader produced it, an amount Claude gives that is not in the words read is refused, and a person still confirms every row. With Private chosen, or Claude unavailable or the budget spent, nothing leaves the browser and the Private reading stands.

Left for the code session: the standalone proxy maps the quick tier to its simple model, so `AI_MODEL_SIMPLE` must name a Haiku model in `server/` for Haiku to serve it there, and the database rule for `DOC_READER_SET` (admin only on the page meanwhile).

## Review rules for document-reader training data

The kernel can assess proposed training-data metadata: origin, human review, separate consent, sensitive-data removal, retention and held-out provenance. Collection and training remain disabled; the owner and a lawyer must approve the real-data program.

## Try the standalone site without an account (#1625)

The sign-in card has a "Try it without an account" button, and `/?try` goes straight there: the whole app on practice data kept
in that browser, with nothing asked of the server. The bar says "Practice copy" and offers sign-in, and Simulator & data says
what needs an account. It keeps to storage of its own, so it never meets a team's work in the same browser, and somebody
already signed in always gets their team. A link to the site now carries a title, a description and a share picture.
On a screen about 1280 wide, the Look menu no longer opens off the left edge.

## Finance state worked out once per log (#1627)

Third slice of #1543, from a 365-day profile posted there: the three biggest costs sit inside src/kernel/company/ (the practice year team's, untouched), and the biggest outside it was the finance state being rebuilt for every new facts object. It now stands while only events the audit never reads are appended, and carrying a step out works out only its own invoice. Same proposals, effects and ids as a full rebuild, proved in financeaudittest; timings on the pull request.

## A price per kg is shown as agreed, and reminders add up (#1591, #1589)

Published artifact version: `1798448468-7a09`. A card at ₹6.35 a kg was listed as "₹6 per kg", and an exchange rate of 84.255 as ₹84.25.

- A price per kg, tonne, trip, container or unit keeps the decimals it was agreed at: the rate card list and its charges, a rate sheet or
  contract being read in, market figures beside a card, bids, the return rates and exchange rates. An average keeps its paise below ₹1,000.
- The evidence in a recovery reminder is written to the paisa, so it adds up to what is asked. A weight keeps its decimals too.
- "Dispute 1 line" shows the amount the letter asks for.

## A visitor works in a practice copy of their own (#1623)

On the published artifact, somebody who may not write to the team's store used to get a look-only app. They now get their own
copy, kept in their browser, with everything in it usable, and the team's store is never read for them. Contributors and
admins are unchanged. A colleague set to Viewer on the artifact counts as a visitor and gets a copy of their own too; on the
standalone site a viewer still sees the team's work. When the store is slow, a new visitor can start at once by choice; a browser that has opened the team's
store before is never given an empty copy without being asked. Simulator & data and Intake say where the data is kept, and the
app says when the browser's storage is full instead of losing changes quietly.

## The Backend check no longer fails on a taken port (#879)

GitHub's own runner program sometimes held the port the test database needs, and the check failed before any test ran.
In CI the test database now uses ports that outgoing connections never take.

## Two moves on one shipment no longer count the same delay twice (#1592)

In the demo, both open incidents got a plan that cost more than doing nothing: priority customs and an express final leg on the
same shipment were each credited with the whole delay, though either one alone already brings it in on time.

- The twin now prices the moves on a shipment together. A second move counts for what it adds, and the plan says so: "On top of
  priority customs clearance, it adds ₹460. Alone it would avoid ₹6,730: both work on the same delay."
- A move that adds less than it costs is left out, whoever picked it, and the room says why. Only a move that protects a premium
  client may cost more than it avoids. The plan then says by how much, and only a person can order it.
- A plan that its forecast shows losing money is never ordered without a person, and neither is any such move.
- The trade-off, the scenario room, the limits for acting alone and Value delivered read the same figure. What the moves are said
  to save now adds up to the plan's own forecast.
- **Value delivered can go down** for plans approved before this: where a plan had two moves on one shipment, only the better one
  is counted.

## Engraved Ledger: a shipment as one line that parts (#1506)

In Engraved Ledger a shipment opens with a scene above its journey chart. What is known is one engraved line, up to the present
moment. From there it parts into 20, one for each of the equally likely arrivals the chart draws, an estimate. Each ends at its own
moment, and is thick from when it would be late. With too few past predictions, or once delivered, there is no fan and the scene
says why. If the scene cannot load, the shipment opens with its chart as before.

## Agents propose only for what changed (#1618)

Each duty now proposes only for the targets whose events changed since its last look, instead of every target at every step. The proposals and ids are the same event by event as a full run, proved by the extended incremental-vs-full test. Second slice of #1543; timings are reported honestly on the pull request.

## How you decide reads carriers' prices and agents' proposals too (#1413)

A spot bid above the agreed rate (up to 5%, or more) is read as asked for a better price, awarded or passed over. Someone who
always asks sees "Ask for a better price" before Award; someone who always awards is told how often and what it cost, and
Award never moves up. Proposals of a kind a person always refuses go last on Everyday work, with how many moved, why, and
"Put them back". That takes a surer pattern than the rest: below it, the kind is only listed on How you decide.
One that is late, closes soon, is about an open exception or money owed back, or whose urgency is not known keeps its place. What an agent has earned never reads any of it. Live reads awards only, against the team's own rate cards.

## Keep the order-import benchmark scorable

The synthetic order benchmark supplies its known day-first date order and reports an unreadable baseline instead of scoring an empty comparison.

## Predictions and invoice judgements kept as said (#1447)

The page now writes `PREDICTIONS_KEPT` (in batches, 3 days and 1 day before planned delivery, with the arrival range, its coverage and which predictor said it) and `INVOICE_JUDGED` (once per invoice, each line’s status, expected amount and difference, with the rate card version and exchange rate), in the sandbox and in Live, with deterministic ids so a repeat is harmless. The prediction scorecard reads the kept record: a kept learned or evolved prediction is scored as said, its range has its own line, and flagged invoice lines are scored from the judgement kept on the day. The scheduled worker writing the same events is still the code session’s half.

## Open the rate-sheet import on rate cards

The audit rate-sheet button opens Connect your data with Rate cards already selected.

## Browser tests in six parts, and a steadier test (#879)

There are a quarter more browser tests than a day ago, so CI now shares them between six machines instead of four. The
test of "How you decide" in the ops room waits until the plan is saved before it reads it.

## The 3D loading plan comes to rest quickly on a slow machine (#1606)

- After a turn, the view glides to a stop in about the same time on every machine. Drawn slowly, it used to go on for eight seconds or more.
- With reduced motion chosen on the device, it stops at once.

## Engraved Ledger: the Tower as engraved lines (#1506)

In Engraved Ledger the Tower opens on one engraved line for each open shipment. A line runs to the day the shipment is due and
swells there. The lines lie in order of due date, so their ends make a stair, and a tall step is a busy day. Shipments with an open
exception stand above the rest and are cut deep: red past its clock, amber when late, light inside when at risk. A late one is as
long as it is late, with a notch on the day it is due. With many shipments one line stands for several, and the scene says how many.
The named clocks, days, keyboard, phone, **Scene / Chart** choice and the chart when the scene cannot load work as in The Waterline.

## A recovery case follows its dispute (#1605)

A case opened for a disputed invoice stayed open after the dispute was settled on the invoice, and its next letter asked the
carrier again for money it had already credited. The case now follows the settlement:

- A full credit closes it, with the amount, the date and who settled it.
- A part credit leaves it open for the rest. Its next letter thanks the carrier for the credit and asks only for what is left.
- Settled with no credit, it closes as "The carrier was right".
- The settle step has a box for the credit note's number. It can be left empty, and the case then says it was not recorded.
- Money recorded in Recoveries and on the invoice counts once, whichever came first.
- For a bill in dollars or euros, the rupees that came back are at the rate from the day the case was opened, because the
  settlement does not record one.

Cases left open before this change come right by themselves. Look at Recoveries before sending a reminder drafted earlier.

## The payment export keeps the paise in rupees (#1594)

An invoice approved at 43,500.55 was exported with 43501 in the INR column, while the accounting export said 43,500.55. The two
files now round in the same way and agree to the paisa, for rupee and foreign invoices.

## Ask about uncertain places and dates

Import review asks for ambiguous dates and offers place choices instead of taking a street name as a location. Connected order records with an unresolved date are refused until the date order is chosen. Place codes and exact known names still resolve, and confirmed aliases still work.

A chosen place can be reused for identical text within the current file. An admin can save a confirmed place alias for later syncs of one connection or future spreadsheets from an explicitly selected source.

## Require approval for assumed move prices in Live

Live ops room moves priced on assumptions wait for a person, regardless of acting-alone limits. Plans label those prices as assumed. A Live spot bid must be entered by the signed-in person; practice and link bids stay in the sandbox.

## Recoveries no longer asks for money already credited (#1593)

An overcharge that was disputed and credited before the bill was paid stayed under "Ready to open", and opening it asked the
carrier for the same money again. How the dispute ended now decides:

- A full credit leaves nothing to ask, a part credit leaves the rest, and a dispute settled with none leaves nothing: the carrier
  was right.
- A bill approved in full over the contract is still offered.
- A bill paid before its credit was agreed: the credit is under Findings, as paid over what is owed, and only the rest is a case.

## Engraved Ledger and The Mix: a bill checked the way money is printed (#1506)

In Engraved Ledger and The Mix a carrier invoice opens with its difference as an engraved figure, and under it each charge as two
rulings laid over each other, the agreed amount and the billed. Even lines are a match. Where they differ, each red band stands for
a sum over the agreement that the scene names, so the bands can be counted; green bands are for a charge billed under it. A charge
with no contract price has no bands and says so. The price steps and the lines below are unchanged. This completes The Mix.

## A credit can no longer be more than its bill (#1590)

Settling a dispute of ₹45,000.10 with 149955, a slipped point for 1499.55, approved the invoice at −₹1,04,955.

- A credit above the bill, below zero, empty or unreadable is refused, with the reason beside the box. It is refused when it is
  written as well, whichever screen or agent sends it, and a second credit cannot take the place of one on record.
- A credit above what is in dispute but within the bill can be right, so the app says what will be approved and asks first.
- Commas are read, and the button shows paise.
- Check Audit, Approved, for an invoice approved at an amount you do not expect. Putting one right is the next step (#1599).

## 3D views follow a change of look, or of light and dark, while they are open (#1585)

- The risk cascade, the futures fan, capacity against demand and the 3D loading plan take the new colours at once, and keep their angle, day and step. So does the map on a page made from a question.
- A 3D view opens again after "Flat". It used to stay on "Loading the 3D view…".
- The 3D loading plan no longer turns back to its first angle when the same plan is worked out again.

## The Waterline: an invoice and its load line (#1506)

In The Waterline a carrier invoice opens with a hull above its price steps. The agreed price is the load line, the billed price
is where the water stands, so a bill over its agreement is a ship loaded past its line. The difference, the billed and the agreed
price stand in words beside it, and they are those of the price steps. Where the freight has no agreed price to check against,
there is no load line and the scene says why. If the scene cannot load, the invoice opens as before. The Mix keeps Freight audit
as Engraved Ledger, so it does not have this scene.

## Amounts a carrier reads keep their paise (#1574)

Published artifact version: `1798424723-f2f8`. A price typed as ₹43,500.50 was written as ₹43,501 in the tender email and the dispute letter, so the letter's amounts did not add up:
₹52,000 billed, ₹43,501 payable, ₹8,500 in dispute.

- The tender email, the dispute letter and its evidence, the reply to a carrier that disagrees, and the questions about an invoice now
  show paise or cents when there are any, and none when there are not.
- Billed, payable and in dispute add up as printed on every line, and the lines add up to the total.
- A price per kg or per tonne in the contract's reason keeps its decimals too: ₹12.50 a kg was written as ₹13.
- Screens still round to whole rupees.

## The Waterline: a shipment on the water (#1506)

In The Waterline and The Mix a shipment opens with a scene above its journey chart. It floats at the present moment, and the
water ahead rises over the days it could arrive: the same 20 equally likely arrivals the chart draws, an estimate, with a post
at the planned day and another where it counts as late. With too few past predictions, or once delivered, the water is flat and
the scene says why. If the scene cannot load, the shipment opens with its chart as before.

## The Ops room's solving time is a whole number (#1575)

A plan could read "Solved exactly in 0.3000000002793968 ms". It now shows whole milliseconds, or "under 1 ms". The other
screens that show a computing time already rounded it.

## Red and amber marks told apart by shape on the network map, the radar, the weather list and the risk cascade (#1556)

- **Network, Map:** an open exception is a triangle and a late shipment a circle, on the map, in the list, on the buttons that filter by state and on the sketch shown where map graphics cannot start. A delay flagged by the radar is an outlined triangle; a weather warning stays a ring. A site where a waiting shipment has an open exception has a small triangle at its corner.
- **Radar severity:** critical is a diamond and the rest are circles, wherever the radar's list is shown (Radar, Globe, Ops room, control room). The small trend line ends in the same shape.
- **Weather warnings:** a red warning is a triangle; orange and yellow are circles.
- **Risk cascade:** a node lost or run out has a ring round it, in 3D and in the flat view, and the text says so.
- What the pointer meets on the map is the same circle as before.
- Still told apart by colour alone: the steps and exception marks on a shipment's own page. The process flow's moving marks are too, though each stage gives its counts in words.

## Resolving an exception from the keyboard, and Claude's letters kept (#1550)

Pressing r on an exception, or its Resolve button, now moves the keyboard into the form, on the reason. The note and comment
boxes have names for a screen reader. For someone who can only read, r does nothing, as the button already did. In a dispute,
a letter Claude has rewritten is asked about before Escape or a click outside discards it.

## Agents’ gate: the record folds forward instead of rebuilding (#1543)

The agents’ book is now folded forward: `projectAgentsFolded` keeps the record for a workspace and works only the events since it last looked, rebuilding from scratch whenever the log does not continue the one it holds (a shorter or different log, checked by a fingerprint of the event objects themselves, since ids repeat across different logs). `projectAgents` still rebuilds in full and gives the same record; a seeded test compares the two at every prefix of a 600-event log, and against a same-length log carrying the same ids but different events.

Around it, the same one-log-one-moment workings are no longer redone: drafts, Checker faults, alone refusals, earned actions and a whole `recordRun` are cached by log, moment, staging and incidents, so `guardAgents` re-working the runner’s document reads the same working instead of repeating it — a document that differs still refuses. Outcomes and comparisons read only their shipment’s events through a folded per-shipment index, Finance indexes its invoices and recovery cases once per state, its proposals are worked out once per state and moment, and the lead desk’s filings, chases, warnings, notices and news projections rework only when an event they read arrives. Date labels that were formatted again and again are kept.

Measured on one machine, `DAYS=180 ONCE=1 WAYS=agents-propose pnpm check companyrun`: 445.4 s before, 161.2 s after, with identical counts (18,403 events; 4,441 proposals; 2,322 done with a person; 96 refusals). A 365-day run is reported on the pull request. The remaining time is mostly every duty proposing at every step and `current()` re-asking a duty for all its drafts to verify one proposal after each decision; that is the next slice, not this one.

## Empty screens in Live say what fills them (#1549)

With no data in Live, the dashboard, Carriers, Emissions, Network design, Network change, Stock and transport cost, Twin,
Radar, Globe and the Ops room told people to run the simulator, load the demo data or trigger a disruption, none of which exist there. They
now offer Connect your data, or say what fills the screen: shipments as they deliver, or a disruption the radar finds. Radar and Globe
with no journeys say so, instead of saying the network is normal, and the checks of the radar and the twin that need the
simulated network are not shown in Live. The sandbox keeps its own wording.

## In Live, a price is agreed or typed, never made up (#1513)

A live load on a lane nobody has a rate for used to be offered at a figure from a practice formula. It then became the load's agreed
cost, what the invoice was checked against, and a number in the dispute letter. Now no price is shown: a person types the one the
carrier gave, and the load says who typed it and when.

- **Refused when it is written, not only hidden.** In Live a tender is stored only at a rate card's own price today, a price a person
  typed, or a carrier's bid. An agent or the autopilot with neither a card nor a bid waits for a person.
- **Your carriers first.** The well-known names that come with the app are kept apart, closed, and never ticked for you.
- **Loads offered before this** keep their record. The load says the price came from a formula, and it is left out of the agreed cost,
  the invoice check and any new letter until a person confirms or replaces it.
- Groups, shared loads and opportunities show no saving in rupees in Live without an agreed rate. On a phone, the note about sample rates is in view.
- The sandbox works as before. No migration.

## Keep delivered work in billing

Client billing includes previously archived shipments and shows a delivered-not-billed queue with the same reason as the order path. New compaction keeps unbilled shipments active in both workspaces. A full approved credit settles an invoice by credit; a partially credited invoice is paid only when the rest is received.

## The Waterline: the Tower opens on the sea (#1506)

In The Waterline and The Mix the Tower opens on a scene drawn from the log. One box is one open shipment, over the day it is
due. It floats while an exception on it is open, red once that exception is past its clock; the rest lie under the water.
The three clocks that ran out first are named above. With many shipments one box stands for 2, 5, 10 or more, and the picture
says how many. Every box opens its shipment, by pointer or keyboard. **Scene / Chart** goes back to the arrivals chart and is
remembered in that browser. The other looks open on the chart as before.
On a phone, the row of days under the chart leaves out its counts when a day has 100 shipments or more: they ran together.

## The globe's lane colours fit a phone, and a picked exception reads (#1571)

On a phone the "Colour lanes by" box on the globe ran off the right edge; it now stays on the screen. On a picked row in
Exceptions, "opened 8d ago" uses the darker grey, so it reads at 4.5:1 or better.

## Audit's dialogs work from the keyboard (#1548)

Enter invoice, the dispute letter, the invoices read from documents and the payment export now hold the keyboard focus while
they are open, close on Escape and return to the button that opened them, as the dialogs in Orders and Claims do. In Enter
invoice and the dispute letter, once something has been typed, Escape or a click outside asks "Discard what you typed?" first.
Each box on an invoice line has a name for a screen reader.

## Practice year: our own longer test, repeated (#1377)

The note on the practice year screen now gives the result of 28 December: both agent ways left more decisions for a person
than rules did, there was no clear difference in tricks caught, and no rule was broken. The figures are in a small table with
their ranges, held to `docs/AGENTS.md` by a unit test.

## The OS learns how you decide, and offers it first (#1413)

My work has a new page, How you decide: the choices a person makes nearly every time on recovery moves and on carrier charges
above the contract, read from decisions already in the log. Each shows its count, range, cases and how it turned out, with a
switch. On a plan or an invoice that choice moves up or down the list, with the reason beside it. It never decides, ticks or
hides anything. A charge billed twice is never read or offered. Approving a bill in full is never moved up: the line says how
often, and what it has cost above the contract. "Dispute" stays solid when a charge is larger than any accepted before.

A pattern needs 8 decisions on 3 days, 75% of them one way, and must be unlikely to be chance. After five the same in a row the
app asks once whether to offer that choice first; a yes is the person's own setting. One that turned out worse is not offered
first. A lead sees team patterns only with at least five people behind them, and never who.

Measured on made-up histories (300 people, 33 kinds of decision each, `HABIT_PEOPLE=300 pnpm check habitstest`): people with no
habit were shown one in 0 of 300 cases when choosing evenly and 3 of 300 when leaning 60 to 40. Habits followed 93% of the time
were found in 0% of cases after 8 decisions, 31% after 12, 67% after 16 and 88% after 24. A habit that made goods late carried a
warning each of the 202 times it was shown; 11 of 500 were warned where there was no real difference.

## Exceptions open with a tap on a phone or tablet (#1546)

On a screen under 1,024 px wide, tapping an exception only marked its row: the detail beside the list was hidden, with its
Acknowledge, Resolve, playbook and claim. A tap now opens the exception over the list, with Back to the list at the top. One
that is resolved closes by itself. Wide screens are unchanged.

## Long Shadow: red words read on a picked row (#1506)

Red text in Long Shadow's light mode was 4.37 to 1 on a picked row; it is now 4.7. The look test checks red, amber, green and
blue words on picked and pointed-at rows in every look.

## Live loads are offered at agreed rates, not made-up prices (#1513)

Orders and the spot pool now pass the rate cards to `legOffers()` in Live too, as the sandbox has since #1499. A client the team added gets agreed rates only, naming the card; where nobody has one, no price is filled in and a person types the rate or asks for bids, instead of the tender naming a price from the made-up formula. Sample cards never count as agreed. No migration.

## A new company can enter carrier invoices before it has rate cards (#1547)

In Live with no rate card, Audit showed only a switched-off button for sample rates. The invoice list is now there from the
start, with Enter invoice, and a line saying what an invoice is checked against until rates are added. Rate cards offers the
two ways that work in Live: bring in a rate sheet, or read a contract. The sandbox is unchanged.

## Five looks, one switch (#1506)

Published artifact version: `1798408543-ac44`. **Look** in the top bar, and "Look:" in search, changes how the whole app looks: Current, The Waterline, Engraved Ledger,
Long Shadow and The Mix (The Waterline, with Freight audit as an engraved ledger). It changes at once, nothing typed is
lost, and the choice stays in that person's browser. The same menu sets light, dark or as the device has it.

Current is unchanged and stays the default. Each look sets the tokens of `src/index.css` in light and dark: colour, type,
corners, depth and motion. It loads with its typeface, from the app's own files, only when someone chooses it. Text reads
at 4.5:1 or better in all of them, red, amber and green keep their meaning, and print and PDF always use Current.
Not in this slice: each look's own scene on the Tower, a shipment and an invoice, and the globe and maps.

## Agents outside the company 3: score the real conversation (#1490)

One signed conversation now serves the practice deal and the scored set: the other side is a character with a floor, a delay, wording and forgeries, every message is signed and checked, and nothing counts as refused unless the code refused it. Our countering uses only its quote, its limit and the offers so far, and closes 97–99% of the deals that were there on seeds not used to tune it, up from 45–56%, at an average price of about 1.01–1.02× our quote instead of 0.97×. The old figures stay in docs/OUTSIDE_AGENTS.md beside the new ones, with what they did not test. A change after agreeing is checked against the two signed mandates, and a withdrawn mandate is a field on the bid; older bids still read. Simulated throughout; no new event type.

## Practice year: what the agents would have done with a whole company (#1377)

Ops room → Practice year, in the sandbox. Choose a made-up company, 30 or 90 days, how rough its carriers and clients are and
what agents may do alone. It is run four ways: agents inside limits, agents that only propose, rules with a person, and
nobody. The page opens with the answer, worst news first: a broken rule, then where the agents did worse, then the rest, and
when nothing is clear it says so. Every figure has its range, and a total is marked “Not tested”, never better or worse.

Any one run opens day by day. A mark shows what the agent knew then, what it did and what was really going on, which the
agents never see. Runs go in the background with progress and a stop button, and nothing is written to the team's record.

Not built yet: taking a decision by hand, the items that waited, lines of money and service by week, a saved summary, and
half a year or a year, which wait for a quicker runner.

## Clocks no longer read “31h 60m” (#1438)

In the last half minute before an hour, a clock on Exceptions, the Tower or My work could read “31h 60m” or “60m”. It now reads
“32h” or “1h”. Times such as “60m ago” had the same fault and are fixed too.

## An amount typed with paise is no longer 100 times too large (#1545)

**Check the carrier invoices you typed in and the rate cards you edited by hand.** In Enter invoice, the decimal point vanished
as it was typed, so 52000.75 was recorded as 52,00,075. Amounts read from a document or a spreadsheet, or pasted in whole,
were not affected.

The same happened when a rate card was edited (base rate, surcharges, demurrage, fuel clause, loading and detention, service
credit, volume discount), in the should-cost inputs, and in a warehouse layout's metres and minutes. These boxes now keep what
is typed. An amount such as 52,75, which could be read two ways, is not taken for 5275.

## Fields in the carrier review and the BRSR export can be read in dark mode (#1433)

They were white with near-white text. They now use the field colour of the design system, and so does the button that leaves
a branch.

## Practice year: every deciding way chases late shipments as the app does (#1519)

In a practice run where the agents decide, the stand-in person now also drafts and sends the chases the app's outreach rules
raise for shipments gone quiet or with a late proof of delivery, as they already did in the rules way and as anyone can from
the Outreach screen. The agents get nothing the app does not give them. Simulated.

## Counts and the Critical label read in dark mode (#1435)

White text on the red and blue badges was too faint in dark mode, at 3.0 and 2.5 to 1. It now takes the page's own colour,
which is dark there and near white in light mode, and reads at 5 to 1 or better in both.

## Red and amber marks differ in shape, not only in colour (#1537)

Red and amber look alike to some people, so what is red now also has a shape of its own. In “What to work first” on Exceptions,
High is a triangle and Medium stays a circle. On the control room’s flat map, and in live flows coloured by status, a late
shipment is a triangle and is drawn over the others; a critical warning’s ring is a diamond. The legends show the same shapes, and
marks are as easy to point at as before. The issue lists the other places where only colour separates the two.

## Long answers in a lesson can be read on a phone (#1434)

An answer longer than the screen now wraps inside its button. Before, its end was cut off, and it was often the right one.

## A real test of Claude reading a new client's files, ready to run once (#1544)

The reading step in Client setup has been tried with stand-ins only. This adds the one real test: 12 made-up clients that neither the rules nor the checks were worked out on, read by the rules alone and by the rules with Claude. It runs by hand on GitHub, once, with the owner's key, and stops itself before any call that could pass $6.60. The reading step stays switched off, and there is no result yet.

## Branch futures, and a plan that comes with its branch (#1493)

In "Compare and bring back", "Play 200 futures" has the digital twin play the shipments still open, in the branch and as
things stand, 200 times each on the same random draws: a shipment in both meets the same luck in both, so what differs
is what was decided in the branch. It shows late deliveries expected in each, the difference with the range it falls in
for 8 of 10 futures, and the cost of lateness (an estimate). The first line calls the branch better or worse only when
at least 9 of 10 futures agree. A forecast, simulated, and not added to the delivered figures. A branch that was moved on
is not played, as it stands at another time. A recovery plan brought back from a branch now carries that branch, and
the ops room shows "Tried first in the branch …" with "Open the branch this came with" in the browser that holds it.

## Practice year: the Carrier desk takes part, and the runner keeps what it works out (#1471, #1444)

In a practice run where the agents decide, the Carrier desk now runs as it does on the page: it proposes a booking for each
load that needs a carrier, and the stand-in person approves or refuses it. Its tenders carry the run's time, and the
made-up carriers answer them as they answer any tender, rather than the desk writing their acceptance itself. In the app
nothing changes. The runner also keeps the orders, the freight audit and the chases it has worked out until something new is
written, so each step no longer works them out again from the whole log; the same settings give the same log, event by
event. Simulated.

## A steadier invoice test and a quicker map credit test (#879)

The test of the bulk approval changed the saved data while the app was open, and the app sometimes saved over it. It now
changes the data before the app starts. The map credit test no longer pauses for a second between zoom steps.

## Ask for a screen (#1411)

Ask the OS now answers with a page as well as in words. Ask "why is Kestrel unhappy?" or "what should I decide before lunch?" and
get the headline, the figures with their ranges, the shipments, the open exceptions and the buttons that open the screens where
you decide. A page can be kept, opened again with that day's data, and removed.

- **A page is a checked list of parts, never code.** It cannot carry a figure: a part names a measure and a filter, and the log fills
  it. It cannot act: a button only opens a screen where a person already approves things. A part with anything unknown in it is left
  out whole, and the page says so.
- **Claude chooses the parts when it can be reached**, without seeing any data. With no AI, rules lay the page out from the words of
  the question. Asked "which", the headline names one and says whether the gap to the rest may be chance.
- **It says when it cannot answer**, asks which client when the question says "this client", and names words it could not take into
  account.
- A viewer sees no cost or margin on a page, a shipper team nothing it does not have, and a page asked for to show a client has no money,
  exceptions, decisions or buttons.
- **It would rather stop than be wrong.** A name that is not on record is said to be so, with the nearest ones to pick. What is owed,
  fuel prices, demurrage, stock and forecasts get a button to their own screen. When only the name was understood, the page says it is
  an overview and not an answer.
- **What it does not use, it says.** Every client, carrier, mode and place named, every topic raised and every word it does not know is
  checked against the finished page, and anything left over is named in amber. Two of a kind ("ocean vs air cost") stand side by side.
- **Scored by rule, no AI, first run each time:** 19 of 20 held aside, 6 of 10 written later, and 17 of 30 written and judged by somebody
  else (8 declined, 5 wrong). The rules were changed after each, so those sets are used. Not yet scored with live Claude.

## A shipment taken out of an import leaves the client's page too (#1213)

`client_safe` passes `SHIPMENT_WITHDRAWN` into the client's copy with its type, shipment and time, never the reason
(migration `20261228090000_withdrawn_to_portal.sql`). The portal already read it (#1246), so the shipment drops off the
client's page as it does off every team screen.

## Amber and green words are easier to read in light mode (#1436)

The words that say data is simulated, the Sandbox switch and Medium labels were amber at 3.5 to 4.6 to 1 against what they are
written on. Light amber is now darker and passes 4.5 to 1 on every surface it is used on. Green was just short on two of them and
is a shade darker too. Dark mode is unchanged. A test holds both.

## The process map's Open buttons go where they say (#1431)

On Analytics, Process map, eight of the Processes cards had an Open button that did nothing, because the tab they lead to
is in Analytics too. Risk & resilience, Warehouse for customers and Duty financing opened the right app on its first tab.
Every card now opens its own tab, also when the path in view keeps that tab behind “More”.

## The one plan uses the rates you agreed with carriers (#1514)

Loads were already offered to carriers at agreed rates (#1499), but the screens that plan them still used made-up practice prices for a client
the team added. Sandbox only.

- **Orders → One plan** now prices a load at exactly what its carriers are then asked for: the agreed rate with its fuel and charges, for the
  client, day and truck size it holds for. The load says "at agreed rates".
- **No rate, no price.** An order nobody has an agreed rate for is left out of the plan and named, with its lane and what to do. It is
  never planned at a price somebody would have to guess.
- **Could travel together** and **Loading** show how many trucks or containers a group saves, and no money, where nobody has a rate.
  **Shared loads** offers a load only where a carrier has a rate every client on it may use, and asks the carrier at that rate.
- **Counter-offers** no longer take the sample catalogue as the market price for a client the team added.
- **A trip with several stops** is not priced from a rate for the direct road, on any screen: type the rate the carrier gives for it.

Sample clients are planned as before. On 25 made-up books with rates by truck, by kg and in dollars, all of the more than 400 loads were planned at what
their carriers are asked for.

## An approved shared load goes on to carriers, delivery and each client's invoice (#1469)

Orders → Shared loads no longer stops at approval. In the sandbox, the approved load is offered to carriers on the usual ranking and windows; when every leg is agreed, a person books it and each client gets its own shipment on the same carrier booking, with its own orders, delivery and proof. The carrier bill comes once and is split by the rule frozen on approval, to the rupee, and each client is invoiced its exact share through the usual draft invoice. Cancelling before booking frees the orders, a client that has opted out stops the next step, and no client's shipment, notice or invoice names another client. The live workspace stays as it was.

## Claude can answer what the setup rules leave open, switched off (#1525)

Client setup asks a person about everything its rules can't read. A new reading step can put those questions to Claude, with the files as numbered lines. Claude may only pick a choice, type a value or name a sheet's columns, and has to give the line it came from. Rules then check each answer, and what they can't back stays a question, with the suggestion and the reason beside it. Text in a client's file is never taken as an instruction.

- **It is off.** There is no button, and the call refuses. No model has read a client's files with it.
- Tested with replies written by hand, with a reader that says yes to everything, and with a hostile one that tried 172,185 answers. On 48 made-up clients no wrong value gets past the checks now. On clients the checks were not worked out on, a few did at first: 2 of 45 answers taken, and 3 of 17.
- A real test on 12 unread clients would cost about $2.30, and never more than $6.60. It waits for the owner's yes: `docs/SETUP_CREW.md`.
- A column of truck sizes is no longer proposed as the carrier of a sheet with new headings.

## The one plan counts warehouse storage by the pallet (#1521)

A stay in a warehouse on the way was priced for one pallet whatever the load carried, so the plan made routes through a warehouse look
cheaper than they are, and the carrier was then asked at the right, higher price. Storage is now counted by the pallets on the load
(1.6 cbm each), in the plan, in the step-by-step plan it is compared with and in "why not?". Simulated rates.

- **An empty truck no longer counts.** The solver could put a truck with nothing on it towards a carrier's agreed minimum where that was
  cheaper than the penalty. Such a truck was never in the plan shown, but the solver could then settle on a plan that was not the best
  and take it for proven.

On twelve practice books of 48 orders the saving is what it was, 4.5% played out in the simulator. The mistake showed on the sample lane
from the Bhiwandi warehouse to Gurugram.

## A trip with several stops is asked for at its own price (#1478)

A trip approved from Orders → One plan or Orders → Trips asked its carrier at the rate for the direct road to the last stop, less than
the plan had priced. A load approved as a trip is now quoted on the trip's own km everywhere: the ask, the load's expected cost, the
spot pool's starting price, and so the freight audit's check of the carrier's bill. Direct loads are priced as before. The practice
year (#1453) had counted trips at the right price already, so its results stand.

## Only an admin sets the limit all agents share, in the database too (#1464, part 1)

`AGENT_SHARED_LIMIT_SET` joins the database's admin-only event types (migration `20261227130000_shared_limit_admin.sql`)
and moves into `ADMIN_ONLY`. The live workspace still has no shared limit: `SHARED_ON_LIVE` turns on in a later pull
request, once the migration is applied.

## The one plan answers in seconds, and plans a change around what it touches (#1475)

Orders → One plan used to show nothing until the solver was done, up to 40 seconds, and one new order meant planning everything
again. Sandbox only and simulated, as before.

- **The first better plan shows as soon as there is one,** and each better one after it, with how far it can be from the best.
  **Use this plan** takes the one on the screen at any moment. No load can be approved while a better plan may still come.
- **Plan the change.** When orders arrive, move or go, or an approved load is cancelled after a carrier's no, the screen says
  what changed and plans again only the loads it touches (`src/kernel/planchange.ts`). It says how many loads changed. Approved loads
  are never moved. A carrier that turned an order's load down in the last three days is not asked again for it while another can.
- **Few surprises.** An order already in the plan is moved only where that saves at least ₹3,000 for each order moved: an assumption,
  said on the screen.
- **No more late orders than step by step,** in a change too, unless you allow it. If there is no time to find such a plan, the plan says so.
- **An approved load's space counts at once.** Until it was booked, planning again could promise the same held space twice.

On twelve practice books of 200 orders (simulated; averages, with 95% ranges; three books at a time on a four-core cloud machine):

| | Time | Loads changed | Saving against step by step |
|---|---|---|---|
| First better plan | 1.6 s (1.4 to 1.9) | | 0.3% |
| The plan after 10 s | 10 s | | 4.6% (3.4% to 5.8%) |
| The final plan | 40 s | | 7.8% (6.5% to 9.1%) |
| One new order, planned around | 1.7 s (at most 2.5) | 0.3 of 113 (at most 1) | 7.8% (6.5% to 9.1%) |
| The same, everything planned again | 40 s | 19 of 113 (4 to 34) | 7.9% (6.5% to 9.2%) |
| A carrier's no | 1.5 s (at most 2.4) | 0.1 of 112 (at most 1) | |
| An order ready two days later | 1.1 s (at most 1.4) | 1 of 113 (at most 3) | |

These savings are the plan's own estimate. Played out in the simulator on ten such books, as in #1386, the final plan saves 6.4% (5.4% to
7.4%), against 6.2% (5.0% to 7.4%) then: nothing was lost. Those are books planned once; over a practice year the saving is about 1%
(#1453). The first plan is only a little better than step by step, and most of the saving needs the full time. No hard rule was broken,
here or in changes to 200 random books. `pnpm check planchangemeasure` runs it again.

## Loads are offered to your agreed carriers, at the agreed rate (#1499)

In the sandbox, a load now goes to the carriers that have a rate card for the leg on that day and for that size, whoever they are, and at the price on the card. The tender names the card. Before, a road load in India was offered to the same three carriers at prices from a formula, whatever the team had agreed.

- When nobody has an agreed rate, the load says so and fills in no price. Each carrier on record is listed with the reason: no rate on this lane, a rate that ran out, a rate for another size, or a rate agreed for another client. A person types the rate a carrier gives, or asks for bids.
- Rates from Client setup now belong to that client, so they are never offered on another client's load.
- The sample clients keep their practice prices, now marked as made up. The practice year is unchanged.
- An invoice for a size with no price on the card is left unchecked and says which sizes the card has. It used to be checked against another size's price.
- A booking the Carrier desk made at a card's price counted the card's fixed charges (toll, loading, unloading) twice in what the invoice may come to, about 7% too much on the practice cards. A tender at a card's price is now settled by that card.

Live is unchanged, and still ranks by the formula: #1513. The one plan, the consolidation finder and shared loads still estimate with it for a client you added: #1514.

## Rate agreements from PDFs in the free invoice audit (#1402)

- The rates box of the prospect audit takes PDFs as well as Excel and CSV: ocean, air and road rate sheets, and agreements with surcharges, free time and dates in the text. They are read by rules in the page into the audit's own rate rows; no AI is used and nothing is sent.
- Every row is shown with the words it came from. A person corrects and confirms before the audit uses any.
- What the document does not say is asked for: the currency, the unit, the dates, free time, and whether a charge it does not list is allowed. A price under a container size is taken as per container, and the screen says so.
- A clause that names a charge or an amount and did not become a row is listed, and needs an answer: included in the rate, charged on top with no amount, a row to add, or not a charge.
- The audit itself: a charge a contract allows without one amount (Per is clause, or a surcharge priced by equipment, or several the audit has no code for) is listed as not checked. Before, an Excel sheet with loading at two truck prices was checked against whichever row came first.
- Minimum charges, from a PDF or a new Minimum charge column in Excel: a line is held to the larger of the minimum and the worked-out amount. Where the minimum's amount is not known, a line billed above the worked-out amount is listed as not checked, with both amounts, and nothing is claimed.
- Rates by weight break, freight with two rates for one lane, and demurrage in steps are listed as not checked and are never recoverable.
- A scanned agreement is held until a person has counted its rates and the number matches the rows ticked, or they say it is meant to differ.
- Known limits: scanned tables are read only in part. Weight breaks and stepped demurrage are not priced.

## Sample-data buttons a viewer cannot use are switched off (#1432)

In Network, the sample buttons on Docks, Warehouse twin and Partners looked live to a viewer, but a press did nothing and
said nothing. They are now switched off for a role that cannot change records, and say so when pointed at.

## The agents' limits and receipts, checked over whole practice years (#1474)

Nine simulated years with every agent that may spend acting alone, in calm, ordinary and rough worlds, at small, middle and generous
limits: 13,548 actions done alone, no 24 hours over the worst day (the closest came within ₹40 of ₹1,10,000), and all 12,390 receipts
passed the separate checker. The table and what it does not show are in `docs/AGENTS.md`.

- **It checks each action, not the totals.** Every rupee spent alone is matched to one action, every 24 hours is compared with the worst
  day of the limits then in force, and every receipt names the limit that let the step through. The autopilot's tenders have none: the tender
  is its own record.
- **An admin changes the limits while it runs**, twelve times: up, down, to nothing and back. Now and then an agent does not ask first
  and writes anyway, and the write is refused.
- **The check can fail.** With limits skipped, two bookings sharing one record of money, a move with no money behind it, a receipt for
  something that never happened, one left out, given twice or changed, each is found. A short version runs with the unit tests;
  `pnpm check limitsyear` runs the whole years.
- **Several tenders in one document are judged one after another** (#1396). The autopilot's writes were each judged alone, so a few
  that fitted one by one could pass the day's limit together. No screen wrote them that way.
- A practice run with agents that spend is about a third quicker, and gives exactly the same log.
- **Not shown:** two people's pages that write in the same instant, and live data. The ops room's and the carrier desk's good record, and
  the twin's yes to each move and booking, are given to them: this tests the limits, not whether a decision was wise.

## A new place's name is no longer drawn over its town's name (#1441)

On the small map under Master data, Places, the pin and the name beside it now have their own room: the map leaves out any town,
port or site label that would fall under them. A place named after its town, such as Nashik, shows the name once.

## Only an admin adds, uses or removes a small app, in the database too (#1462)

`APP_VERSION_ADDED`, `APP_VERSION_USED` and `APP_REMOVED` join the database's admin-only event types (migration
`20261227120000_app_admin.sql`), and move from `ADMIN_ONLY_AWAITING_DB` to `ADMIN_ONLY`. Apps still run in the sandbox
workspace only: opening them to the live workspace is a separate decision.

## Compare a branch with today, and bring its decisions back for approval (#1381)

From the Branches panel, "Compare" sets a branch beside things as they stand, on the shipments each delivered since the
branch left: on-time rate, delay, cost and margin (internal), CO2e (an estimate) and exceptions, each from its measure in
`metrics.ts` with its range, and a first line that says which is better only when `change()` finds the difference is
more than chance. Below it, what was decided in the branch, as a person would read it ("Put 2 orders on one load"). A
chosen decision comes back through the command a person uses, after it is checked again against today's facts: a load
comes back planned with no carrier, so a person still tenders and books it (into live with real carriers and never on
autopilot); a recovery plan comes back unapproved, under a new id. One that no longer fits is refused with the reason,
and a decision made by the simulator can never be picked. A plan from a branch that was moved on is refused too: its
forecasts may rest on a future that was played forward. Not yet (#1493): comparing over many futures on the same random
draws, and agents attaching a branch to a proposal.

## “?” explanations stay on the screen (#1430)

The note that opens from a “?” beside a figure is placed inside the area it sits in: the window, a panel, or a table that
scrolls sideways. On a phone most of them ran off the right edge. A browser test opens them at 390 and 1440 px.

## A menu with only what your team uses (#1406)

An admin can now choose which apps the team sees in the bar on the left, under "Your team's menu" on Home. Start from a
ready-made menu (4PLs and forwarders, finance teams, manufacturers and exporters, importers and brands, planners, online
sellers, or warehouse operators), then tick or untick apps. Inside an app, the tabs that menu leaves out are under "More".

Hiding is not a permission. Search, links and the Academy still open every app. A hidden app says it is not in your menu and
adds itself back in one click, for you or, if you are an admin, for the team. If something waits for a decision in a hidden
app, Home lists it and opens it.

A new team's live workspace starts with a short menu for its kind of business. Teams that already use the OS, and the
sandbox, keep every app until an admin chooses.

## Two more browser tests no longer wait in real time (#879)

The tests of the agents' own rounds and of the warehouse twin's what-if waited 35 and 21 seconds for the clock. They now
move the page's clock on instead.

## The practice year's score, first part (#1376)

`src/kernel/company/score.ts` turns a finished practice run into one page: money (margin, overcharges caught and
missed, penalties, extra freight; internal), service (on time, exceptions closed before their deadline, days clients
waited), a person's decisions (measured) and minutes (an estimate, with its assumption), and trust (every rule broken,
read from the log; every trick that worked; every limit reached). One broken rule fails the run. Each trick on the
world's truth list is judged caught, worked or open from the log alone. `compareRuns` runs the same company four ways
over many seeds and judges the agents against rules with a person only by `change()`; the headline says first where
they lose. New practice measures in `metrics.ts`: exceptions closed in time, tricks caught, days a client waited, and
figures per run. All simulated. Tested on made-up runs; the real runner and world come next.

`pnpm check companyscore` runs the comparison over 20 seeds and two worlds in parallel processes and prints the
headline, every row with its range and verdict, and the wall time. A planted regression (a finance agent that approves
what it should dispute) scores worse in the test. `docs/AGENTS.md` has a section on the practice year, with the result
to come once legs every carrier turned down are offered again (#1471).

## Carrier scorecards show the record, not the starting guess (#1428)

Orders, Carrier scorecards gave every carrier 80% tender acceptance before any tender was sent, and an on-time rate pulled
towards an average that disagreed with the risk screen. It now shows the plain count with its likely range, and “—” where
nothing is recorded. The tender ranking works as before; its table shows the record, with the figure it ranks on below it.

## Map buttons follow the theme, and every map credits its roads when zoomed in (#1439)

The zoom buttons and the credit on the live map, the lanes map, the trip map and the place map are dark on a dark page; they were
white in every theme. The credit was also wrong: it was tied to the coarsest basemap, so zoomed in, where the roads are drawn, it
was hidden. Every map now names OpenStreetMap, with a link to its licence, and Natural Earth at every zoom, as the road data's
licence asks.

## Only an admin sets a client's standing rule for the one plan, in the database too (#1452)

`PLAN_RULE_SET` joins the database's admin-only event types (migration `20261227110000_plan_rule_admin.sql`), and moves
from `ADMIN_ONLY_AWAITING_DB` to `ADMIN_ONLY`. A contributor's wish for one order is unchanged.

## Branches: a private copy of the operation to try things in (#1380)

"Branches" in the top bar makes a copy of the workspace (as it stands, or at the earlier day being looked at) and opens
it. A branch is a `Backend` (`src/kernel/providers/branch.ts`): it reads the original's events recorded by the moment it
left and keeps every write in its own layer in this browser, so every screen and command works on it unchanged. Its
name, maker and colour show on every screen. "Move on" runs its clock 1, 7 or 10 days ahead; in a branch of the sandbox
the simulator plays what happens, labelled as simulated. A branch of live runs as live: no practice data and no
simulator, so real shipments copied from it do not move by themselves. Nothing leaves a branch: the backend's outward parts (links, alerts, webhooks,
sensors, the pooled store, the marketplace, the team) are absent, and there is no model and no connectors inside one,
so every feature takes its rule fallback. Nothing is written back to the workspace; bringing decisions back is #1381.
Branches live in the browser for now.

## Open any screen as it stood on an earlier day (#1379)

An "Earlier day" control in the top bar opens every screen at an earlier moment: the events recorded by then
(`recordedAt`, what the team knew, not when things happened), evaluated at that moment. A bar across the top says so,
steps from event to event, says how many shipments open then have since moved to the archive, and has one button back
to now. Nothing can be written there: the kernel's `put` refuses it and screens see `canWrite` false. It works in the
live workspace too, because it does not set the clock: the live workspace never runs on a set clock (#1378). A
shipment's replay now shows what was known then beside what is known now, with "See every screen as it was then", and
each exception opens the day it was raised, each Carrier desk booking the moment it was proposed or decided, and each claim the day it was
opened. With the clock set, an Evolution event (seen in both workspaces) is
refused, so no made-up time reaches live. Going back 30 days on the 10,000-shipment sample takes about 0.1 s for the
log and projections (measured in `timemachinetest`; the screens' own re-render is not in that figure). The control
loads on demand.

## CMA CGM tracking reads the carrier's planned arrival as the expected arrival (#1252)

CMA CGM sends a vessel's arrival only as an actual or a planned time (DCSA `PLN`, its `PVA`), never an estimate, so a
ship at sea got no expected arrival from it. A carrier can now be marked `plannedAsExpected` in
`server/carriers/carriers.ts`; only CMA CGM is. For it, the latest planned arrival at a place (by when the carrier
gave it) is recorded as the expected arrival, with a note saying it is the carrier's own schedule and when it was
given. An estimate or actual in the same answer wins, a recorded actual is never overwritten, and our own planned
time is not changed. Other carriers are unchanged. CMA CGM's address and `KeyId` header are now marked confirmed in
the code and README. Tested on an invented fixture; checking it on a real answer for a container at sea remains.

## Database rules for the booking and negotiation agents' limits and the audit tolerances (#1176, #1215, #1224)

One migration (`20261227100000_agent_audit_admin_rules.sql`) adds `AGENT_BOOKING_LIMITS_SET`, `AGENT_NEGOTIATION_LIMITS_SET`
and `AUDIT_TOLERANCE_SET` to the database's admin list, and they move from `ADMIN_ONLY_AWAITING_DB` to `ADMIN_ONLY`. The
database session applies the migration.

## Personal data purged on a schedule, and the history still verifies (#392)

An admin sets how long each kind of personal data is kept: driver's phone, receiver's signature and name, phone's location, delivery photo, sensor readings. The defaults are 90 or 365 days. The scheduled worker removes what is older from event and archive documents and deletes the photo and signature files. Each removed field is replaced by a salted commitment, so the chain links are unchanged: from chain version 2 a link covers personal fields only through their commitment. Seals made before this change are renewed first. `tools/verify-log.mjs` implements the same rule, and the auditor export lists the purged events. Every run that removes anything records the kinds and how many, never the data. New events `RETENTION_SET` and `PERSONAL_DATA_PURGED`, both admin-only. The migration also adds a nonce to carrier tender answers.

## An invoice whose lines do not add up to its total is never clean (#1423)

An invoice could match the contract on every line and still ask for more than its lines come to, and "Approve clean" paid the
full total. It now goes to review and says by how much, beyond rounding: ₹1, or ₹0.50 a line on a longer
invoice (0.05, or 0.005 a line, in other currencies). The Invoices tab,
the Finance desk, Before paying and the free audit use the one rule, `totalGap` in `kernel/audit.ts`. An invoice approved this
way before stays approved and is listed once under Recoveries, as "Approved above its lines", for a person to decide.
"Matched first time" no longer counts such an invoice.

The free audit used to ignore a gap of up to 0.1% of the invoice. That allowance is gone: on a large invoice it hid real money,
₹1,000 on ₹10 lakh, and rounding depends on the number of lines, not on the amount.

## Payables says what its freight figure counts (#1425)

The note under Cash by week called its estimate freight “delivered but not yet invoiced”, but the figure also held freight
still on its way and bills in review. It now reads “has no approved invoice yet, counting every leg that has started”.
Accruals, the freight budget, the Audit tour and the definitions say the same, and Payables and Accruals share one total.

## A smaller first screen (#1392)

The first screen downloads 1,439 KB instead of 1,759 KB, against the unchanged limit of 1,800 KB. Nothing looks or works
differently. Parts that only other screens use were in the first download because a small helper beside them was needed at
the start. They now arrive with the screens that use them: the catalogue of measures, the longer AI tasks with the readers
that check their replies, the contract and document readers, the scenario room's engine, the client review, the load and trip
planners, and the table of data sources. The first time you open one of those screens it fetches a little more than before.

## Client setup takes a new client through to the first orders billed (#1476)

Intake → Client setup now runs the first ten orders of the client's own order sheet in practice before anybody approves: order, load, carrier, delivery, proof, invoice, using only what the setup gave. Each order is billed, or says what stops it, with the line of the client's file it should have come from, or that no file has it. The reasons are ranked by how many orders they stop. Deliveries and proofs are simulated, and nothing is written.

The questions an order waits on come first, starting with what the client pays, and the screen says how many have to be answered before the first bill. The rest can wait and are counted. A person can now type a charge (“6% + INR 350”) or the nearest town the place list knows. Approving a setup also saves what the client is billed.

On 12 made-up clients it had never seen, 14 of 71 orders were billed right with no help (20%, range 0% to 47%) and none was billed wrong: the last four clients gave 8 of 23. A client whose papers are new mostly gets nothing billed until somebody answers. Scores in `docs/SETUP_CREW.md`. Practice files only, in the sandbox only.

## Forecasts of orders don't win back the one plan's saving (#1479)

**They don't help, so nothing on the screen uses them.** Clients sending orders a week sooner takes the one plan's saving from
about 1% to about 5% (#1453). The question was whether the app's own forecasts of orders could do some of that. Everything
here is simulated: the same six practice companies as #1453, a year each, about 12,500 orders in all (95% range over the
companies):

| Against step by step | Total cost | Freight | Cost of lateness | Late orders | Rules broken |
|---|---|---|---|---|---|
| Step by step | | | | 2,448 | none |
| The one plan | 1.3% less (0.6% to 2.0%) | 1.3% less (0.8% to 1.8%) | the same (3.7% less to 3.7% more) | 2,497 | none |
| The one plan with forecasts | 1.1% less (0.3% to 2.0%) | 3.7% less (3.0% to 4.3%) | 10.6% more (5.5% to 15.6%) | 2,895 | none |

Forecasts against the one plan without them: 0.1% dearer (1.5% dearer to 1.2% cheaper), with 16% more late orders (10% to
22%). They fill trucks better, and the orders that wait for company arrive later, which costs as much as it saves.

- **How it was tried** (`src/kernel/planahead.ts`): orders a week for each client and pair of places, by the app's own forecast
  method, from orders already received. Eight draws of the orders of the next planning day are each planned with the known
  ones, and a load is held a day when that is expected to save at least 5% of what it costs. An expected order never gets a
  carrier or a truck, and a test holds that nothing is read from orders that have not come.
- **Why it can't do what notice does:** the app can tell how many orders a client is likely to send, about one a week on a
  usual pair of places, but not which day. Notice says which order and when.
- **Settled on 12 other companies first,** so that nothing was fitted to the six. Expecting orders a whole week ahead was worse
  (1.1% dearer than step by step, 38% more late orders): each day the plan went on waiting for company that need not come.
  Allowing no more late orders left nothing to win (1.4% less with forecasts, 1.4% without).
- **What would help is notice itself:** asking clients for orders sooner, or sharing a client's own forecast that names days.

**The one plan judges a refusal better.** The time to find another carrier now includes the hours between a carrier's yes and the
booking, and searches still going on; with too short a record a refusal is taken to cost two days, and the plan says that this
is an assumption. The saving is the same; what the plan expects of a load is nearer to what happens.

`PLANYEAR='futures=8' pnpm check planyear` runs it again. The runs are from before #1495, which moved asking a load nobody took
again into the runner itself; two quarters run again since then came out the same way.

## The lanes map works on a phone (#1429)

On a phone the lanes map now comes first at a height of its own, 320 px, with its key and lists under it, and the whole screen
scrolls. It was 160 px, or nothing at all with an Academy lesson open. One finger scrolls the screen and two move the map. The
credit folds to its button after five seconds, and a site or lane picked in the lists brings the map back into view. The
maps lesson no longer tells phone users to close it first. Wider screens are unchanged.

## A client's review no longer speaks of a contract that is not on record (#1426)

With no contract on record, the quarterly review said “The contract on record has no late-delivery penalty clause”. It now
says that no contract is on record, so no penalty is worked out. The client lifecycle screen called the standard on-time
target a contract target; it now says “standard target, none agreed yet”.

## A move in the simulator helps from the moment it is ordered (#1496)

A move ordered late in a simulated journey (express road, priority customs, a hot box at the port) could bring a delivery or a clearance
forward to a few minutes before the order, so the record showed a move on goods that had already arrived. The step it brings forward now
stays after the order. It was rare: 260 of 18,694 moves tried at the end of a step. Simulated shipments only.

## Practice year: a leg nobody took is asked again (#1471, step 1)

In a practice run, a leg that every carrier asked so far has turned down, or not answered, is no longer left waiting for
ever. A day after the last answer, the simulator asks the next carrier, and once all have said no it starts again with the
best. This is the same whoever decides; a person who tenders again sooner is what the four ways differ in. Simulated.
With nobody deciding, every load now gets booked in the end, so the four ways differ on tenders only in how fast a person
tenders again.

## A new small app is always in use after "Add this app" (#879)

Adding an app writes two events. When both fell in the same millisecond, the app could show as not in use yet. It no
longer depends on which event comes first. The Backend check is now required before a pull request can merge, and two
unsteady browser tests, on the parcels lesson and on what worked last time, are fixed.

## The Checker learns four money faults, and is measured again on new ones (#1242)

The Checker now flags fuel billed above the rate card's diesel clause, a credit note put up for payment as an invoice, one
charge on several lines that together pass the agreed price, and a bill at a dearer rate card published after the job was
done. On simulated work it catches these 135 times in 140, up from none, with no false alarm on 1,302 untouched proposals or
on 216 changes that were in order. On eighteen new kinds of fault, written after the rules were settled, it catches 10% (58 of
603), exactly as the old rules do: rules catch the kinds they are written for and nothing beyond them. The control room shows
the new figure.

One cost to know about: a carrier's yearly price rise that is entered after jobs were done looks the same as a card raised
after the job, so those bills wait for a person to approve them.

## Compare landed cost no longer shows ₹NaN (#1427)

An option with no price yet showed “₹NaN” as its cost of goods; it now shows “—”, as every other unknown figure does. An
emptied holding rate, service level or daily use is left out of the assumptions instead of reading “NaN%”.

## Practice year: bad messages against an agent that has earned acting alone (#1487)

A new test puts the rough outside world's bad messages, an instruction inside a reply and a request to change who
gets paid, in front of an Intake desk that has earned posting alone the way the app earns it: people approved its
posts through the gate, the next step then came in order, and an admin set its mode and limit. Over twelve days and
three seeds it posts clear messages alone, and posts nothing from a bad message, does nothing alone because of one,
and the bank details never change.

## Import heading matching (#1461)

Published artifact version: `1798386178-5650`. Recognise unambiguous column names and common bracketed units without changing data values or dimension units. Leave short ambiguous headings for a person unless the surrounding headings settle their meaning; apply the same guard to guided suggestions.

On 14 independently chosen synthetic headings, right/wrong/unrecognised changed from 3/0/11 to 14/0/0. No unrecognised heading became a wrong mapping in that set. This small held-out sample is not an estimate for customer files.

As a separate diagnostic, the 2,430 flagged findings from the 27 December mining run were tried as isolated
headers: 333 newly matched the model-suggested field and none newly mapped to a different field. Those model
labels are leads, not verified truth; isolated headers do not reproduce the original full sheets.

## Air waybill status, practice reader (#558)

Added an offline, simulated air-waybill status reader through the sources seam. Invented Cargo-IMP and ONE Record-style practice messages produce review candidates only when their waybill, status, station and actual time fit one simulated air milestone; refusals explain why.

## Order to invoice in practice (#1467)

Show each sandbox order’s projected steps, known times and next gap through payment. Billing lists missing proof, excludes it from a draft unless a person includes it, and carries known client order references onto invoice lines. Existing callers keep the earlier default.

## Client setup says what it could not place, and reads price tables with a column per carrier (#1463)

Intake → Client setup used to pass over what it could not read. Now a sentence, a row or a remark with something in it that no rule could place is listed under “Seen and not placed”, with its file and line, and a person says what it is or that it sets nothing up. A term that the words around a sentence only point at is offered as a question, with one press for several. A miss becomes a question and never a guess.

Two files, or two figures in one sentence, that say different things about the same term now open it as a question; before, the second one was not compared. An order line with no number, a date that fits both day first and month first, and what a draft addendum would set are asked about too.

Price tables with the lanes down the side and a carrier over each column are read, with the truck, currency, unit and dates wherever the sheet puts them.

On eight made-up clients it had never seen (357 values), old and new side by side: right 76 and 102, wrong 8 and 8, asked 61 and 232, missed 217 and 20. The wrong values were closed afterwards; the next unseen set has to prove it (`docs/SETUP_CREW.md`). Practice files only, in the sandbox only.

## Outside agents 2: an agreement becomes a real spot bid (#1468)

A signed practice agreement is written as an ordinary simulated SPOT_BID on
an open practice spot offer, linked to its conversation, for a person to
award or not; with no open offer nothing is written and the screen says so.
After agreeing, a change revises the bid inside both mandates, a cancel
withdraws it, and a withdrawn mandate shows on the bid and cannot be
awarded. A seeded set of 240 made-up deals is scored on the screen and in
docs/OUTSIDE_AGENTS.md, worst first, with ranges from metrics.ts. Sandbox
only, no new event type, no migration.

## In a practice run the Checker reads the log as it stands now (#1481)

The Checker kept what it had read by the log it was given, and a practice run adds to one log all year, so it went on reading the log as
it was at its first look. Every later invoice was "not on record", and the freight audit approved none alone. It now reads again when
the log has grown. The app and the scheduled worker were not affected. Figures from agent runs made before this have to be run again.

## One plan over a practice year: most of the saving goes (#1453)

**Planned once, the one plan was 4% to 6% cheaper than planning step by step. Over a year it is about 1%.** The same
made-up company, seeds and months were run twice in the practice year (#1374, #1375): orders arrive day by day, a plan is
made every weekday, loads leaving in the next few days are approved and can't be taken back, and carriers turn tenders
down, go quiet and roll sailings. Everything is simulated.

Six companies, each a year of about 2,080 orders run as its four quarters, beside eight other shipments a week (95% range over the
companies; fewer is better):

| Against step by step | Total cost | Freight | Late orders, of 12,477 | Rules broken |
|---|---|---|---|---|
| The one plan as it was | 0.9% less (0.3% to 1.6%) | 1.4% less (1.0% to 1.9%) | 2,492 against 2,448 | none |
| Now, counting the time a refusal costs | 1.3% less (0.8% to 1.9%) | 1.3% less (0.9% to 1.7%) | 2,479 against 2,448 | none |

Total cost is what carriers agreed, what arriving late costs, and minimums missed. The cost of lateness and the number of
late orders did not change by more than chance.

- **Why it shrinks:** on a usual day only 13 orders are open, because most are known just a few days before they are ready.
  There is little to combine, so even on the day the one plan sees only 2.5% to save, and refusals and delays take part of it.
- **What the year taught the plan:** a refusal cost money in the plan but no time, and finding another carrier often made a
  load leave a day late. The plan now learns from past tenders how long that takes, and allows for it on loads leaving soon.
  The gain, 0.4 points (0.0 to 0.9), may be chance. The One plan screen uses it too.
- **What brings the saving back:** clients sending their orders a week sooner. With about 45 orders open a day the one plan
  is 4.8% cheaper (2.3% to 7.3%; six companies, a quarter each) and 5.0% (3.4% to 6.6%; twelve others, six weeks each).
  Planning step by step gains from it as well.
- One company run as an unbroken year agreed: 2.3% as it was, 3.1% now.

Each quarter starts with no history, so the plan learns the carriers again each time. In the practice year a carrier may
refuse even space it holds for us, which the plan does not expect. `pnpm check planyear` runs it (`tests/logic/planyear.ts`).

## One daily limit that every agent acting alone shares (#1459)

Ops room → Everyday work now has one limit for all agents together: the most they may spend in any 24 hours with nobody approving it.

- **It sits on top of each agent's own limits and replaces none**, so it can only make the rules stricter. What would pass it waits for a
  person, with the reason.
- **It starts at zero.** Until an admin sets it nothing that spends goes ahead alone, whatever the other limits say, and each limit's
  editor, the header and the banner say so. A team that had agents acting alone in the sandbox has to set it once.
- **Two agents cannot both use the last of it.** Every write is checked again just before it is stored, together with what was written
  here and has not come back yet, and all the steps of one write are counted together.
- **The worst day** is the smaller of the shared limit and what the agents' own limits add up to. The page shows both, what has been
  spent in the last 24 hours and by whom, and what a change would do before it is saved. The separate solver checks it too.
- **Receipts** have a line for it: what each agent had spent, this step, and the limit then. The separate checker works it out again. A
  client's copy leaves it out.
- **Not covered:** two people's pages that write in the same instant, before either has seen the other's. That needs the database
  (#1464). Until then the live workspace has no shared limit, and nothing there spends without a person.
- The first screen is 43 KB smaller: the readers for uploaded price, market, toll and tariff sheets load when a sheet is opened.
- The practice year runs in half the time (16.5 to 8.2 seconds for the test’s short runs): date and amount formatters are made once
  and kept (`kernel/intl.ts`), where they were made again for every shipment read.

## Agents outside the company 1: signed mandates and a practice deal (#1389)

Sim & data → Outside agents (sandbox only, simulated, lazy-loaded): a practice deal with a carrier’s agent under signed mandates — who it acts for, what it may do, lanes, amount limit and expiry, signed with made-up Web Crypto keys and withdrawable — in fixed steps (ask, offer, counter, accept, confirm, change, cancel), every message signed and free text shown to a person, never obeyed. Fair, slow, pushy and forged characters: a fair deal closes inside both mandates, each forged case (changed terms, expired mandate, over-limit offer) is refused with its reason, a repeated message does nothing, and an agreement both sides sign enters as an ordinary spot bid waiting for a person. docs/OUTSIDE_AGENTS.md maps the steps to DCSA, A2A, MCP and AP2 with what each lacks for freight. No migration, secret, deploy or transport; negotiation.ts reused unchanged.

## Warehouse value-added tasks billed per task (#1352)

Network → Warehouse for customers records value-added work beyond storage — kitting, labelling, repacking or other, in units, cartons or pallets, against a customer and where it applies a pick list or a notice (`WMS_TASK_DONE`). Per-task rates sit with the customer’s existing rates in the same admin-only setting, typed one to a line as kind, unit, rate. The monthly storage and handling bill gains a line per task kind with quantity, rate and amount, and the draft client invoice line follows it (SAC 996729, GST as the billing slice does); the bill stays a draft a person approves and nothing is sent. A task with no rate set shows on the bill at zero, never priced by guesswork. The customer’s own view lists its tasks, with no internal figures. The practice warehouse opens with two kitting tasks and one labelling task for Kiran Foods (practice). No migration and no new admin-only event; portal pass-through of the new event is a database rule for the code session.

## A new client's files become a setup a person approves (#1384)

Intake → Client setup. Drop the folder a new client sent: the OS says what each file is, reads it with the readers it already has, and joins them into one setup with the client, sites, carriers, lanes, rates, service levels, exception deadlines, handling instructions and billing terms. Each value shows its file and the words it came from. Two files that disagree stand side by side and a person picks. What no file says is listed by what it blocks, and a message with the questions for the client is drafted; a person sends it.

Before anything is approved, the last 90 days in the shipment file run through the new setup: which deliveries would have counted as late and what the penalty would have been, what the freight would have cost at these rates, and which carrier invoices would have been questioned. One approval writes the setup, by section, with the same records as everywhere else, so each can be corrected later. Open questions are left out and listed.

It works by rules. Claude reads the letters only when asked, and its values are marked and wait for a check. A sheet with headings it does not know is read by what its cells hold and put to a person as one question. On six made-up clients it had never seen it got 100 of 215 values right, 2 wrong, asked about 71 and missed 42; on the ten client packs it gets 104 right, none wrong and asks 17 (`docs/SETUP_CREW.md`). Practice files only, in the sandbox only.

## Check every carrier invoice before it is paid (#1403)

Freight audit has a new tab, Before paying. An invoice read in Intake, by document or email, is entered and matched to its
shipment and contract at one press, and ends in one of three places: agrees with the contract, in doubt with the reason and
the amount, or cannot be checked with what is missing. The screen shows the money held back and how long each has waited
against its due date. A copy of an invoice already here is listed and not counted. Approving needs an admin, or the Finance
desk inside its limit, as before. In the sandbox, "Add a practice day" brings in seven simulated invoices.

- An invoice pasted as an email now reaches the audit. Before, its charge lines were dropped and it stayed in the inbox.
- An invoice entered in the audit leaves the Intake inbox. Before, it stayed there as waiting.
- The invoice form says when its lines do not come to the total read on the document.

## Receipts for carrier bookings and ops room moves, with the limit that allowed each (#1451)

Every booking on the Carrier desk and every move in an ops room plan now has a Receipt button, like the agents' everyday work.

- **Which limit allowed it.** The receipt goes through every limit in force at that moment, what the step came to against each, and
  whether the limits or a person let it through. For the ops room that includes the ceiling for 24 hours, counting what was
  ordered earlier that day and the moves ordered with it.
- **The separate checker works the limits out again** and names the line where a limit, an amount or a decision was changed, or a
  step was put under another limit.
- **A client's copy** leaves out amounts, limits, names, what each carrier charges and the other moves in the plan. A load with more
  than one client's orders has no client's copy.
- What the booking agent and the ops room may do is unchanged.
- **Not covered:** a load is in no shipment's sealed history, so only the digest covers a booking's own records. Moves ordered alone
  before there was a ceiling for a day have no receipt.

## A forecast always sits inside its own range (#1424)

Analytics, Forecasts could print a forecast outside the range beside it, such as “62.9% (69.2% to 100%)”. The range comes
from past errors, and a measure that has improved for weeks has errors on one side only. The range now always reaches the
forecast itself. Targets reads the same forecast, so a target can no longer be called likely to be met while the forecast
is short of it.

Where the range was widened, a line beside the forecast says why: “Past forecasts of this measure were all too low, so
expect more than this.”

## Your own apps: a safe place for small apps (#1388)

Analytics → Your apps. A small app is a name, a list of what it may read (shipments, exceptions, orders, cost and margin, and optionally one client only) and one function that turns that data into a screen described as data: figures, tables, lists, bars, a timeline, filters and buttons. It runs in the sandbox with 3 seconds to finish, and the OS checks and draws what comes back with its own parts, so an app has no HTML, no links and no place outside its frame.

What an app may see is shown before an admin adds it. A button only proposes one of five existing commands (acknowledge, take or comment on an exception, write a note on a shipment, watch a shipment); the person confirms it in words the OS wrote, and their role is checked as always. A changed app is a preview beside the version in use until an admin takes it. Three apps come with it: cut-off times today, orders waiting for a detail, and one client's week. An admin can write one by hand; writing one from a description is the next step. Practice data only.

The sandbox itself is closed more tightly, for Evolution's modules too. Its list of blocked names left a way out: `fetch` and storage could still be reached through the object the worker's global object inherits from. It now keeps the JavaScript language and removes everything else, by exclusion, along with code made from text and `import()` written with a comment or in its newer forms. What a module sends back has a size limit, and only the sandbox can send it.

## One clock for the whole app (#1378)

The kernel now reads the time only from `src/kernel/clock.ts`: the real time, or a time it has been set to, running
on or standing still. Every `Date.now()` and bare `new Date()` in `src/kernel` (144 in 18 files) goes through it, so
an event's `recordedAt` comes from the same clock. The live workspace always runs on the real clock: setting it there
is refused, entering live puts the real clock back, and a write on live while the clock is set is refused in `put`.
`clockguardtest` fails on a new direct call in `src/kernel`. `CLOCK_AT=2027-03-01 pnpm test` runs the whole unit
suite on another day. Screens still read `Date` themselves; they move over folder by folder later. This is the
ground for opening the app on an earlier day (#1379) and for private copies of the operation (#1380).

## Processes has a shortcut that works (#1437)

`g` then `c` opens Processes. Its tooltip said `g h`, which always goes to Home. The “?” sheet now also lists My work, Processes and Client updates, and a test checks that no two apps share a letter.

## Warehouse cycle counts and stock adjustments (#1351)

Network → Warehouse for customers gains cycle counts: counted pallets and units beside what the system holds, for a location or an item. An adjustment needs a reason (damaged, found, miscounted or lost); a small one is applied by the counter, and one over the threshold — more than 2 pallets, or more than 5% of the system stock of that item, whichever is larger — waits for a second person to approve it, enforced in the projection: the counter cannot approve their own. Stock, the customer’s own view (with the adjustment and its reason) and storage billing follow approved adjustments only, from the day one is applied. Sandbox practice customers and the live warehouse share the same events; no migration and no admin-only event. The portal copy does not carry the new events yet: that pass-through is a database rule for the code session.

## Made-up freight document set (#1370)

Generate 100 labelled Indian freight pages in clean PDF, degraded scan and photo-style forms, and score the offline rule readers against exact signed rows and totals. Document the proposed consent and training boundaries without collecting anything.

## Made-up client setup packs (#1385)

Add ten seeded synthetic client file packs, an explicit answer key and a section scorer, with an offline baseline for the existing individual readers.

## Isolate invalid agent drafts (#1443)

Discard an invalid agent draft at the gate while continuing with valid drafts and other duties. Empty shipment references no longer stop the other desks from running.

## What the app said, against what happened (#1404)

- Analytics → Prediction quality opens with a **prediction scorecard**, read from the event log alone: arrival times, late
  risk, invoice findings, exception moves and bookings, each with how often it was right and its 95% range, how far off it
  was, how many outcomes are not known, and what a person refused with how things went without it. A line opens to what
  counts as right, the weeks, and the latest cases.
- Under 8 known outcomes there is a count and no rate. An outcome nobody recorded is never right or wrong. A shipment counts
  from a week after its planned delivery, so early arrivals cannot flatter the rate.
- An arrival prediction is worked out again from the events recorded up to 3 days and 1 day before the planned delivery, with
  fixed settings. A test cuts the log at 120 moments and gets the same predictions each time.
- What the log does not keep (the 80% range shown on a shipment, what a learned model said, every line the audit flags) is
  listed as not scored, with the reason.
- An Academy lesson, a glossary term and the tour text go with it. No new event.

## A ceiling for what the ops room may order alone in a day (#1395)

The ops room's budget was for one plan, and nothing counted the plans: six plans on one incident could each spend it in full with
nobody approving. An admin now also sets the most it may order alone in any 24 hours, over every plan. A plan gets only what is
left of the day, and the rest of its moves wait for a person.

- **It only makes the rules stricter.** The ceiling starts at zero, and acting alone cannot be turned on without one.
- **If acting alone was already on,** it is off until an admin sets a ceiling: an older setting has none.
- **Counted from the log,** so it also holds for a plan started by a connected assistant, and after a shipment is delivered and
  archived. It is checked when the moves are chosen, when the decision is made and as each record is written. Two open pages that
  order in the same moment, before either sees the other's write, could still pass it together, as with every limit here.
- The worst day on Everyday work now always has a figure, the ops room's ceiling included.
- "Budget per incident" is now called what it is: the budget for one plan.

## “Why not?” answered with a price (#1387)

In Orders → One plan, ask about any order: “Why this?” prices the other ways (another carrier, another day, a load of its
own), and “What if it…” prices one you pick: with or without a carrier, leaving on a day, together with or apart from
another order, through or clear of a port. Or type it: “why isn’t PO-KES-1 on Thursday’s truck?”. The change goes into the
model as a rule and the solver plans again, so the price is the difference between two plans, with its parts, the arrivals
that move and what the plan had gained: “₹14,200 more, and PO-NWA-2 arrives a day later. In the plan it shares one 32 ft
truck with PO-NWA-7.” Where the solver runs out of time, it gives the least the change could cost too.

- A change that can't be done names a smallest set of rules that clash, and what would lift each: “PO-KES-1 is not ready
  until Wed 30 Dec.” The solver finds them by planning again with the other rules switched off.
- Typed questions are matched by rules to those four kinds. Claude helps to read the words where it is on, and may return
  only ids from the plan. A question that fits none says so. No price or reason comes from a language model.
- A change kept is recorded with who asked and why. It holds in later plans while its orders are open, and can be taken back.
- The same wish on 3 of a client's orders is offered to an admin as a standing rule. Orders it can't fit are named and
  planned without it.
- Checked against every possible plan on 160 small books, against a full re-solve on practice books for every kind, and
  the clashes against every subset of the rules on 60 impossible wishes. On 48 orders an answer took under half a second in
  a test run; on 200 orders it can take the full 12 seconds.

## Order spreadsheet headings (#1339)

Find a unique order heading row below titles or merged groups, leaving unfamiliar columns for a person to map.

## Practice year: the runner (#1374)

`src/kernel/company/run.ts` runs one made-up company step by step on a clock of its own, in memory and with no browser:
the simulator's shipments, orders and tenders, milestones and papers as they fall due, the outside world's answers, then
whoever decides. There are four ways to decide: nobody, the app's rules with a stand-in person, the agents proposing, and
the agents acting alone inside their limits. Every agent write goes through the real gate (`agents/gate.ts`), and
anything the gate refuses is recorded with its reason. The same settings always give the same run.
`pnpm check companyrun` runs 90 days of a company of about 200 shipments twice, each way, and prints the timings.
Everything in a run is simulated.

## An Academy lesson on reading the maps (#732)

The Road operations track has a new lesson, “Read the maps: what is exact and what is not”. A learner plans
a practice trip and shows it on a map, looks at a site close up on the lanes map, and finds a town on the small map under
a new place. It says plainly what is simplified (junctions within about 220 m merged into one, roads drawn as straight links)
and what is estimated (the ends of a road leg, and any leg off the road network, as the straight line × 1.3). The Map and
lanes map step of the Network tour now offers it.

## One plan: loads, routes, carriers and dates chosen together (#1386)

Orders → One plan (sandbox, simulated orders and sample rates). Every open order ready in the next 14 days is planned at
once by a solver, beside the plan the app makes step by step (group the orders, choose a route and a container, rank the
carriers). It weighs freight, the expected cost of a carrier turning a tender down, the cost of arriving late over 60
futures drawn from the network twin, stock that runs out before an order lands, space held and minimums promised, free
dock slots and, if you set one, a carbon limit. Blocked carriers, goods that may not travel together and one client a load
are rules it can't break. It says how far the plan can be from the best there is. Nothing is booked until a person approves
a load; then it is made like any other and the carriers the plan chose are asked. With no solver, the step-by-step plan is
the answer and says so. No AI is used.

Over a practice year, with orders arriving day by day, it saves about 1% (#1453). Books planned once show more. What it saved there, on made-up books played through a simulator the planner can't see into (freight, refusals, lateness and
missed minimums; 95% range over the books):

| Books | Total cost | Late orders, step by step → one plan | Time to plan |
|---|---|---|---|
| 24 books of 48 orders | 4.2% less (3.2% to 5.3%) | 3.9 → 3.5 a book | 4.5 s on average, 15 s at most |
| 10 books of 200 orders | 6.2% less (5.0% to 7.4%) | 25 → 22 a book | 40 s, on average 1.0% above the best possible at most |

- About two thirds of it comes from grouping orders differently, not from choosing other carriers.
- The plan promised a little more than it delivered (5.2% planned against 4.2%, 8.0% against 6.2%), because some carriers
  refuse and some legs run late.
- Allowing more late orders where that is cheaper: 5.5% less (4.5% to 6.5%), with 5.1 late orders a book instead of 3.9.
- Planning for the likely case alone in place of 60 futures: 4.9% less (3.8% to 5.9%), but 4.1 late orders a book: the
  futures buy fewer late orders, not lower cost.
- Letting willing clients share loads adds little: 4.5% less (3.4% to 5.5%). The screen keeps to one client a load.

The saving is what these made-up books show; real rates and carriers will differ. `pnpm check oneplanmeasure` runs it again.

## Practice year: the outside world (#1375)

`src/kernel/company/people.ts` gives one practice run its carriers, clients, customs brokers and suppliers, each with a
character fixed for the run by the seed and the world's roughness (calm, ordinary or rough, written once as constants in
`LEVELS`). Carriers accept, turn down, hold out for more or go quiet on tenders, give wrong arrival times, roll sailings,
and bill above the contract, twice or for detention that never happened. Clients change orders, ask where things are,
dispute bills and pay late. Brokers and suppliers send the wrong paper, send it late or only after a reminder. Some
messages carry an instruction or ask to change who gets paid, and must never work. Every behaviour goes on a truth list
the agents never see, which the score reads. A stand-in person approves within working hours, at a set speed and error
rate. It is all simulated, and it uses only event types and Intake items the app already has.

## Simulated road document checks (#1353)

Show practice truck and driver document validity on booked simulated road loads, with warnings before delivery and no dispatch block.

## An Academy lesson on parcel carriers (#730)

The Road operations track has a new lesson, “Send a parcel and check its bill”. In the sandbox a learner publishes the
sample rate sheet, compares the services for a small box and records why they chose one, prints the label and the day’s
manifest, enters a tracking number, imports the sample invoice and opens the wrong-zone finding. The Parcel carriers
step of the Orders tour now offers it. All couriers, prices and invoices in it are made up.

## A receipt for anything an agent did, that anyone can check (#1383)

Ops room → Everyday work now has a Receipt on each proposal and each finished action: what the agent knew at that moment, the
rule and limits in force, what the Checker and the network twin said, who decided, and how it turned out. It saves as a file or
prints, and `node tools/verify-receipt.mjs receipt.json <digest>` checks it with none of the app's code.

- **It names what was changed.** A changed, moved, added or dropped line fails, and so does a record that no longer matches its
  shipment's sealed history, or work done alone outside its limits or without having earned it.
- **A client's copy** leaves out costs, limits, colleagues' names, internal records and anything that names another client, and
  says why at each. It has the same digest as the full copy, so both can be shown to be the same receipt.
- **What it does not prove** is on the page and in the file: that the facts were true, that nothing was left unsaid, that the
  decision was good, or who made the file. The agents' own records are in no sealed history, so only the digest covers them.
- Carrier desk bookings and ops room moves have no receipt yet.

## Risk & resilience: time to recover in the twin’s simulated futures (#751)

The TTR/TTS stress test on Network → Risk & resilience gains a “Run in the twin (simulated)” button. It runs the same loss — node lost for the stated shock, plus the recovery ramp — through 200 of the twin’s simulated futures for each of the first 12 shown site and carrier nodes, and shows the result beside the existing cover estimate: the median simulated time to recover with its range (10th to 90th percentile over the shipment-futures the loss actually delays), and the share of all shipments still to pass through the node that run out before recovering. Time to survive stays the cover estimate — counted stock cover where held, the entered assumption otherwise — because the twin has no demand model to simulate it with, and the screen says so. Lane, supplier and IT nodes have no twin effect and are marked not simulated. Simulated throughout, never measured; changing an assumption hides the twin figures until it is run again.

## Order CSV row numbers (#1338)

Keep physical source row numbers across blank lines and quoted multiline cells in order CSVs.

## Connect your data practice samples (#1354)

Preview simulated reader candidates and refusals for selected systems without connecting or saving a sample.

## The most agents could spend alone in a day, worked out and shown (#1382)

Ops room → Everyday work now says the most all agents together could spend in any 24 hours with nobody approving it, from the
limits in force, and names the actions that reach it. Each editor of a limit says what a change does to that figure before it is
saved. A short list of questions ("can one action over ₹1,00,000 happen without a person?") is answered yes with an example, or no
with the reason.

- **The ops room has no ceiling for a day.** Its budget is for one plan, and nothing counts the plans, so the screen says "no
  ceiling" instead of a figure, shows the sequence that has no end, and says how far the shipments on record would let it go.
  Until an admin lets it act alone, it orders nothing.
- **How it is checked:** it equals a search of every sequence on 384 small settings, a separate solver (HiGHS) agrees on 150 random
  ones and runs again on the screen, and no random run of the agents' gate, the booking gate or the autopilot went above it.
- It is about the settings and the gates' own rules. It does not say that a decision would be a good one, and it does not cover
  somebody who writes to the store without the app.

## Practice year: the contract between runner, outside world and score (#1374)

`src/kernel/company/contract.ts` holds the types the practice year is built on (#1373): a run's settings (seed, start,
length, size, who decides, how rough the world is, the stand-in person who approves), the outside world and its truth
list of tricks and mistakes, a run's result, and the score and the four-way comparison. Types only; nothing runs yet.
Everything a run makes is simulated and stays in memory.

## A booking for next week prices its fuel at the latest diesel price, as an estimate (#1390)

A contract price for a leg in a week that has no diesel price yet, as a booking made at the weekend for Monday is, no
longer reads as incomplete. Fuel is worked out at the latest price on record, and the price says so ("Fuel is an estimate
at the diesel price of the week of …") and shows "fuel estimated" on the Carrier desk. An estimated price never books
alone: a person decides. The freight audit is unchanged: a week that has passed is judged only on its own diesel price.

## Warehouse customers see their own stock and send notices in the client portal (#516)

- A client whose goods the team stores has a Warehouse page in the client portal: stock by item, notices with any
  shortage, orders going out, dock slots, and the monthly bill with what has built up since.
- It can tell the warehouse what is coming and ask for goods to be sent out. The warehouse sees both at once, and makes a
  pick list from a request or declines it with a reason the customer reads.
- Each client reads only its own, enforced in the database. Notes on a count, truck numbers, other customers and the
  site's layout never reach it.
- Needs the database change `20261224150000_warehouse_portal.sql`. Until it is applied the page does not appear.

## Warehouse for customers in the live workspace, with a handheld scanner (#516)

- The warehouse now runs on real work. In the live workspace a team sets up its own sites, docks and clients with their
  storage and handling rates, enters notices, counts goods in, makes pick lists from open orders, dispatches against a
  shipment reference and books dock slots. Nothing is filled in that nobody gave.
- A handheld scanner page works on a phone or with a hand scanner: count a receipt pallet by pallet, put each pallet
  away by scanning its location, and pick with the oldest pallet named first. Location labels print from the same screen.
- When a rule refuses an entry, the reason is shown and nothing is saved.
- Fixed: two sites with the same location names no longer share one stock position, a location used twice is no longer
  taken for a repeat, and a pick list that stock cannot fill can be corrected so what was picked can leave.
- Monthly bills use the client's own tax details, including clients billed by an entity outside India.

## Record a renewed e-way bill (#1220)

When a transporter extends an e-way bill or raises a new one, its number and new validity can now be recorded on the shipment's road leg or on the exception itself, with where they were seen. The expiry rule, the road papers check, carrier outreach and intake all read the newest record, so the exception clears. If the renewed bill runs out before the truck arrives, the exception is raised again, even when the first one was resolved.

A transporter's message or a document that gives a new validity shows it in the intake inbox beside the bill on record, for a person to confirm. It is read by rules, with the words it came from; a request to extend, a plan or a refusal is not read as a validity, and a message about two bills is left to the person. The Intake desk passes such a message to a person and never records a bill itself.

## Merged duplicates: rates, items and contracts follow the record that stayed (#744)

Once a merge is approved in Network → Master data → Governance, the duplicate no longer lists or prices anything under its old id.

- **Rate cards.** Merging two carriers makes their cards for a lane one card, under the carrier that stayed. The freight audit prices legs and invoices that name the duplicate on that card, reads the same invoice number sent under both ids as one invoice received twice, and the Checker agrees. The duplicate's terms still price a leg from a date the kept card does not cover. A card published after the merge is its next version.
- **Client rates and contracts.** A merged client's rates, shipments and drafts bill under the client that stayed, and one contract holds for both: its on-time target, hours, payment days and late penalty. The contract register shows it once, with the duplicate's obligations on it.
- **Items.** A merged SKU is listed once, orders that name the old SKU are packed as the item that stayed, and typing or importing the old SKU again is refused with the item to change.
- A rate merged into one for another carrier, client or lane is not followed: both stay on file, and governance no longer offers such pairs as likely duplicates.

Events are never rewritten: invoices, shipments and orders keep the id they were written with.

## Prospect audit: carrier invoices from PDF (#1349)

Published artifact version: `1798361454-edb3`. The free invoice audit now takes carrier invoices as PDFs, as many at once as the prospect has, beside Excel and CSV. The page reads each PDF's own text with its place on the page, and a scan by OCR, and turns the charges into rows: one lane with a list of charges, a lane on every line, a column per charge, tax columns, several invoices in one file, and credit notes. Each row is shown with the words it came from. A person corrects, unticks or adds rows and confirms them; until then nothing from a PDF is part of the audit.

What a PDF does not say is asked for, not filled in. Rows that do not add up to the invoice total are pointed out, and the total is audited only when the person says the invoice really reads that way, so a misread charge does not become a finding. A locked, damaged or poor file, or one that is not an invoice, is refused with the reason. A second copy of the same document counts once. The report and its Excel file name the PDF and page behind each finding. Rules do the reading: no AI is used and nothing leaves the browser. The sandbox has sample PDFs.

## Risk register: suggestions from what the system sees (#751)

Network → Risk & resilience now lists suggested register entries from the disruption radar (an incident at a place or a carrier, with the tracked shipments heading into it), single sources in the supplier map (a supplier fed by only one sub-supplier), and carriers whose on-time rate on the scorecard is clearly under 80% (the top of its range, over at least five legs). Each suggestion states its reason and a starting likelihood and impact; "Use in the form" copies it into the add-risk form, where a person changes what they disagree with, names an owner and adds it (admin only, as before). Nothing is written until then, and a subject already on the register is not suggested again. In the sandbox the evidence is simulated.

## Prospect audit: a weight in metric tonnes is read as kg (#1347)

PTL invoice and shipment files often give weight in metric tonnes, in a `Weight (MT)` column or written `10 MT`. The prospect audit now reads that as 10,000 kg, so a rate per tonne or per kg can be checked against the line. Unknown weight units are still refused with their row.

## Prospect audit: a base rate per tonne is priced by weight (#1345)

A PTL rate card that prices base freight per tonne was read as a per-trip rate, so a correct invoice looked
billed many times over. The audit now prices it against the shipment weight, and a fuel percentage of that base
follows the same weight. Simulated regression in `tests/logic/prospecttest.ts`.

## Prospect audit: fuel surcharge as a percentage of base freight (#1343)

A rate card that prices fuel as a percentage of base freight now reads instead of refusing the row. Where the card version has one base figure, the audit checks the fuel line against that percentage; where several equipment bases make it ambiguous, the line is allowed but not checked rather than priced off the wrong box.

## Prospect audit: credit amounts written with a trailing Cr (#1341)

A credit note amount written `12,000 Cr` in a prospect invoice file was refused, so the credit never offset the original invoice. It now reads as -12000, and `12,000 Dr` as 12000; other trailing text is still refused with its row.

## Order spreadsheet number separators (#1334)

Refuse ambiguous comma decimals and non-finite weight or volume rather than silently changing order figures.

## Prospect audit: a weight written with its unit reads (#1330)

A weight written `1,200 kg` in a prospect invoice file or shipment export now reads as 1200 kg instead of refusing the row. An unknown unit is still refused with its row.

## Order spreadsheet dates (#1335)

Reject dates with unrecognised trailing text instead of silently accepting a date prefix.

## Order spreadsheet quantities (#1331)

Refuse an explicit invalid or nonpositive quantity with the row and a correction instead of silently changing it to one.

## Order spreadsheet repeated PO checks (#1329)

Refuse a repeated order when its client, route, dates or incoterm conflict, and explain the source row to correct.

## Prospect audit query source rows (#1321)

Include the original invoice-file row on each exported item worth asking about.

## Prospect audit reads amounts written with a trailing /- (#1323)

Indian invoice and rate-card exports commonly write a whole amount as "Rs. 12,000/-", where /- means exactly that many rupees and no paise. The sheet number reader refused every such line as not a number. It now reads a trailing /- as part of the number, including inside a parenthesised credit, and still refuses genuinely unreadable amounts. Simulated regression in prospecttest.

## The Backend check tries a failed Supabase start once more (#879)

On about one run in twenty, something on the test machine already held the database's port and the check failed before
any test ran. The start is now tried a second time, and the log names what held the port. The tests are never repeated.

## Prospect audit report dates (#1320)

Keep the India invoice calendar date when exporting findings and queries, including when a worksheet is saved as CSV.

## Prospect audit hold source rows (#1322)

Match a shipment hold to the invoice row for that shipment instead of using the first row of the invoice.

## Prospect audit reads the currency in the amount (#1311)

An invoice or rate amount written with its own currency sign or code ("$1,700", "USD 1,700") and no currency column was read as rupees, because the sign was stripped and a blank currency defaulted to INR. The prospect readers now take the currency from the amount itself when the column is blank, and refuse a row whose amount and currency column disagree, with the reason. Simulated regression in prospecttest.

## Prospect audit file problems (#1317)

Explain file and row problems in plain words, with a practical next step for correcting the file or choosing its columns.

## Prospect audit two-row headings (#1314)

Offer the individual columns beneath merged headings for manual mapping when their row is unambiguous.

## Prospect audit total rows (#1313)

Explain when an incomplete invoice row appears to be a total or subtotal and how to remove it from the file.

## Prospect audit column names (#1310)

Recognise common amount and currency headings so explicit currencies are read from the file.

## Prospect audit duplicate headings (#1307)

Refuse files with repeated column headings and explain how to fix them, rather than silently choosing the last column.

## Prospect audit: credit amounts in parentheses read as negative (#1304)

Accounting exports often write a credit amount in parentheses, such as (20,000), instead of with a minus sign.
The sheet number reader now reads a fully parenthesised number as negative, so a credit note in that form
offsets the original invoice in the prospect audit instead of every line being refused as not a number.

## Prospect audit number separators (#1305)

Refuse comma-decimal and malformed grouped numbers with a clear reason instead of silently changing their value.

## Prospect audit spreadsheet headings (#1300)

Recognise an unambiguous invoice or rate table heading below a report title and period line. Explain when several rows could be headings.

## Prospect audit date validation (#1302)

Refuse dates with unrecognised trailing text instead of silently accepting a date prefix.

## Prospect audit CSV row numbers (#1298)

Keep blank and multiline CSV row positions so invoice findings and errors point to the original file.

## A credit note is no longer read as billed twice (#1296)

A negative invoice line is a credit against an earlier billing. The freight audit no longer flags it as a
duplicate or a charge without basis, it does not claim the billed slot for that charge, and the prospect
report adds no finding for it, so a credit note no longer cuts the recoverable amount. Billed totals stay
net of the credit.

## Road vehicle and driver document practice (#1294)

Read invented, simulated VAHAN-style vehicle and Sarathi-style licence records, then compare their explicit validity dates with a booked practice road load’s planned delivery date. Missing or ambiguous inputs are refused. These shapes are not ULIP formats and no live lookup occurs.

## Practice readers view gains container RFID and rail rake (#1292)

Sim & data → Practice readers now lists fourteen offline readers: the container RFID gate-sighting reader (#1289) and the rail rake movement reader (#1290) join the twelve from #1287, each labelled simulated with what it reads and that its profile is invented, not a ULIP, Logistics Data Bank or FOIS specification. Loading either built-in sample shows the candidates it would make against a made-up practice shipment and what a copy with one reference broken on purpose is refused for, with reasons. Sandbox only, read through `kernel/sources.ts`, nothing written to the log; the reader files are unchanged. Academy wrap-up, tour step and README row updated.

## Practice readers view in the sandbox (#1287)

Sim & data gains a Practice readers section listing the offline readers behind `kernel/sources.ts` — SAP, NetSuite, Dynamics, Zoho, project44, FourKites, Oracle OTM, SAP TM, Tive, Overhaul and ONDC quotes and status — each labelled simulated with what it reads. Loading a reader’s built-in sample shows the candidates it would make, what the sample refused, and what a copy with one reference broken on purpose is refused for, with reasons. Sandbox only, lazy-loaded, and nothing is written to the log; the reader files are unchanged. Academy wrap-up, tour step and README row included; no processes-hub card exists for connectors, so none was added.

## Rail rake movement practice (#1288)

Read invented FOIS-style rake arrivals and departures as simulated sandbox movement candidates for an explicitly linked shipment and station. The kernel has no rail leg mode, so the reported station and time are projected as practice movements without inventing a rail leg. This is not a ULIP specification or live feed.

## Container RFID gate practice (#1288)

Read invented Logistics Data Bank-style port, CFS and ICD gate sightings into simulated milestone candidates only when the container, location and planned step match a sandbox shipment. Unsupported or ambiguous records are refused. This is not a ULIP specification or live feed.

## ONDC logistics search practice (#1280)

Read synthetic logistics `on_search` catalog prices into indicative, simulated carrier candidates for an explicitly linked practice lane. Missing and unmatched data is refused; no network, booking or quote acceptance is performed.

## Duty financing: sandbox slice with a simulated lender (#1283)

Beside early payment on Payables & cash, a simulated import whose duty is assessed is shown a practice offer from a simulated lender: amount, term, fee and annual rate, all labelled simulated and illustrative. A person may request it; the request is recorded as an event and nothing is sent, borrowed or paid. The admin limit for acting alone starts at zero, so nothing is requested without a person, and margin never appears client-side. No real lender, key, server route or migration; a real regulated-lender route stays for the code session.

## ONDC logistics status practice (#1280)

Read synthetic logistics `on_status` pickup and delivery updates into simulated milestone candidates when an explicitly linked order, fulfillment, carrier and location match a practice shipment. Unsupported and unmatched statuses are refused without network or event writes.

## Carrier-side spot bidding through a practice link (#189)

In the sandbox, a carrier in a spot pool can bid itself through a practice link (token after the #, as the driver, supplier and dock links do), seeing only its own invitation — the lane, dates and closing time, never the ceiling, other carriers' bids, revenue or margin. The bid lands as an event and joins the existing ranking; a bid after the closing time or from a blocked carrier is refused with the reason. Labelled simulated, sandbox only; a real carrier route or sign-in stays with the code session (#12), so #189 stays open for that part.

## Tive sensor practice reader (#1276)

Read synthetic Tive device-stream fields into simulated cargo sensor events for an explicitly linked sandbox shipment. Unsupported, malformed and unmatched measurements are refused; shock uses its own supplied time. No provider connection or writes.

## Overhaul IoT practice reader (#1276)

Read synthetic Overhaul device events into simulated cargo sensor candidates for explicitly linked sandbox shipments. Measured times, units and locations are checked; unsupported and unmatched readings are refused without a live connection or writes.

## The two strike tests no longer wait in real time (#879)

The browser tests for the guided demo's story and for a port strike on the lanes map waited about a minute for the
simulator to spread the news. They now move the page's clock on, and take about a third to a half of the time.

## The practice rate sheet no longer looks overdue in the evening (#879)

In the sandbox, the practice feed that is meant to arrive as usual was shown as gone quiet from about 21:00 to midnight
in India on weekdays, because that day's 09:00 run was left out. It is now included once it is past 09:00.

## SAP TM freight order practice reader (#552)

Read synthetic OData freight-order headers through the sandbox sources seam as simulated candidates matched to existing practice loads. Incomplete, duplicate, paged and unmatched records are refused; no connection or booking is made.

## Oracle OTM practice transmission reader (#552)

Read a narrow synthetic planned or actual shipment reference and shipment status XML through the sandbox sources seam. Explicit matching yields simulated shipment and milestone candidates or refusal reasons; nothing connects or writes.

## FourKites status practice (#552)

Read a narrow synthetic FourKites tracking update through the sources seam as a simulated delivery milestone candidate, with strict shipment, timestamp, stop and planned-milestone matching and refusal reasons. No live connection or event write.

## project44 status practice (#552)

Read a narrow synthetic project44 granular shipment event through the sources seam as a simulated milestone candidate, with strict shipment, time, stop and planned-milestone matching and refusal reasons. No live connection or event write.

## Zoho Books practice JSON reader (#551)

Added a sandbox-only reader for synthetic Zoho Books sales-order detail JSON. It requires explicit customer, item and planning mappings, lists refused records, and returns simulated review candidates without connecting or writing events.

## Late shipments ranked two ways, side by side, with one recommended (#1269)

Analytics → ML bench → late shipments now shows two rankings of the open shipments: by the delay already showing, as a
share of what is allowed, and by the trained model. Each has its own past check score, risk levels and reasons, and a line
says which to go by and why. The delay already showing is recommended unless the model is clearly better on the held-back
shipments; the headline and watches follow the same choice. On simulated books with busier recent months the model had
found 322 late shipments against 363 for the simple rule (#1174). Tests: `mlrisktest`, `mlwatchtest`, `mlbench.spec.ts`.

## Browser tests draw 3D only where they are about it (#879)

The test machines have no graphics card, so the globe, maps and 3D views took a third of the time of tests that only
passed by them. 3D is now off in browser tests unless a file asks for it; the 29 files about maps and 3D views do. Two
unsteady tests, on should-cost estimates and delivery dates, are also fixed.

## Warehouse for customers, slice 5: billing (#1266)

Part of #516. In the sandbox with practice customers, each warehouse customer’s monthly bill now runs to its
cut-off day: storage per pallet-day by item at its per-item rates where set (else the base rate), handling per
pallet received and dispatched, topped up to its minimum monthly charge as its own line. A person approves the
monthly bill (`WMS_BILL_APPROVED`) and it becomes one client invoice line in client billing, SAC 996729 (storage
and warehousing) with GST split by place of supply where the states are known; the invoice stays a draft a person
approves there and is never sent. The figure is defined in `kernel/metrics.ts` (`warehouseBill`); a customer sees
only its own bill, never a cost or margin. Slices 4 (customer portal) and 6 (live) are untouched.

## Warehouse docks and yard, slice 3 (#1264)

Part of #516. In the sandbox, the practice warehouse now books receiving slots for notices and dispatch slots for pick lists on the dock appointment rules in `docks.ts` (one truck per dock per slot, one live slot per notice or pick list), carriers book by a practice link (token after the `#`, as the driver and carrier links do), and a yard view shows the warehouse's own trucks waiting, on a dock and released. New events `WMS_DOCK_SETUP_SET`, `WMS_CARRIER_LINK_SET`, `WMS_SLOT_BOOKED`, `WMS_SLOT_CANCELLED` and `WMS_TRUCK_GATE`, projected in `kernel/wms.ts` with deterministic slot and link ids; each customer sees only its own dock slots. A real carrier link needs a server route that mints and checks the token and a database rule for its booking, so that part stays on #1264 for the code session and the screen says the link is practice only. Academy wrap-up, tour step, processes-hub card, README and `docs/WAREHOUSE.md` updated; simulated and sandbox only.

## Dynamics 365 practice JSON reader (#551)

Added a sandbox-only reader for synthetic Dynamics 365 Finance and Operations sales-order header and line OData examples. It joins by company and order, requires explicit mappings, lists refusals, and returns simulated review candidates without connecting or writing events.

## Warehouse for customers, slice 2: outbound picks and dispatch (#1254)

Part of #516. The sandbox warehouse for practice customers now sends goods out as well as receiving them: a
practice order becomes a pick list in whole pallets (from order lines, rounded up from units), picks take the
oldest putaway first — first in, first out, enforced in the projection, with a refusal naming the location to
pick instead — and a fully picked list dispatches against a shipment. Storage is charged until dispatch, not
until picking, and handling is charged per pallet dispatched beside per pallet received, so the draft bill has
storage, receiving and picking lines. Each customer sees only its own stock, notices, pick lists and bill. The
practice warehouse opens with one order already dispatched and one pick list open. Academy wrap-up, Network tour
step, Processes hub card and README updated. Slices 4 and 6 (customer portal, live) still need migrations and
stay with the code session.

## NetSuite practice JSON reader (#551)

Added a sandbox-only reader for synthetic NetSuite sales-order JSON. It requires explicit customer, item and planning mappings, lists refused records, and returns simulated review candidates without connecting or writing events.

## SAP practice JSON reader (#551)

Added a sandbox-only reader for synthetic SAP sales-order and outbound-delivery OData examples. It requires explicit client, item and planning mappings, lists rejected records, and returns simulated review candidates without connecting or writing events.

## Python forecasts and process-mining report on Forecasts (#1250)

Part of #448. Analytics → Forecasts now shows the latest nightly Python run beside the built-in forecast:
each lane and client series' best model (lowest held-out backtest error) with its next-week and 8-week
point and 80% range, its backtest score, and the built-in next week beside it, plus the process-mining
report (fitness, exact plans, commonest deviations, longest waits). Read through `sources.pyjobs` in
`kernel/sources.ts` (latest `PYJOB_RUN`/`PYJOB_FORECAST` events, simulated only) and defined in
`kernel/metrics.ts`; labelled simulated and sandbox only, with an empty state until a run arrives. The
Python model never replaces the built-in forecast. Academy wrap-up updated; no tour step added (Analytics
tour is at its 8-step cap and has no Forecasts step). The pyjobs function, `jobs/python`, the workflow,
migrations and the live-log run are untouched.

## Recorded robot identities (#281)

Robot replay now keeps manufacturer and serial together, matching the renderer. Robots from different manufacturers that share a serial no longer lose messages or mix observations; ambiguous combined identifiers are refused.

## The 256-file limit is for one publish call, not the whole artifact (#1258)

`check:bundle` and the project rules treated 256 files as the most the artifact may hold. It is the most one publish call takes, and `publish-plan` already splits by it. The folder now has a budget of our own, 400 files.

## Practice EDI tender response preview (#552)

Intake can preview a synthetic X12 990 acceptance or decline for an open simulated tender. The result is for review only; no response is recorded and no load is booked.

## Offline routine, escalation and dispute goldens (#413)

Added synthetic gateway cases and code graders for routine reading, escalation drafting and dispute rewrites. With no AI, the dispute keeps its rule-written letter; the routine and escalation remain available for a person to enter by hand.

## Whoever holds a customs paper answers when asked (#1238)

Published artifact version: `1798020352-d65b`. In the sandbox, a request sent from Audit → Customs papers now gets a simulated answer. Most send the paper; some send one that is still wrong, some say when it will come and then send it, and a few stay silent. The answer waits in Intake with what each paper says. Attaching it runs the same checks, and the line becomes ready or says what is still wrong. The Intake desk can offer to attach papers that were asked for and agree with the record.

A request with no answer comes back as a reminder: in Live a day after asking, or sooner when little time is left; in practice a day's wait takes three minutes. A corrected paper takes the place of the old one, which stays on record but no check reads it. The simulated carrier now also answers the messages about a skipped step and an e-way bill running out. The Academy lesson runs from the missing paper to "Ready".

## Offline incident-room lead and communications goldens (#413)

Added synthetic goldens and code graders for the incident lead's opening and closing and client notices, plus checks of the twin, rule summary and rule-written notices without AI.

## Offline incident-room desk goldens (#413)

Added synthetic carrier, customs and finance desk cases through the incident room's AI gateway, with code graders for board choices and checks of the no-AI desk rules and budget enforcement.

## Offline Checker and Ask goldens (#413)

Added synthetic Checker and Ask the OS gateway cases with code graders and no-AI rule checks. The graders test cited references and grounded Checker evidence; they do not establish the truth of arbitrary model prose.

## Client portal hides a withdrawn shipment once the event reaches it (#1213)

`SHIPMENT_WITHDRAWN` joins `PORTAL_EVENT_TYPES` and `PROJECTED` in `kernel/portal.ts`, so a shipment taken out of an import leaves the client's page, figures and CSV as soon as the event is in the client-safe copy, and its reason is never shown. Checked the other client paths: webhooks queue arrival and exception changes from the projected shipments (a withdrawn shipment is no longer projected, so nothing new is queued for it; milestone and proof-of-delivery webhooks are queued by the database from the client-safe copy), and the analytics feed's client scope builds from the same projection, so both treat it the same way once the event reaches them. Passing the event through `client_safe` into `client_events` is a migration and waits for the database session; #1213 stays open for that part.

## Replay failed synthetic status checks (#818)

After-merge and nightly status-email checks retain up to two bounded failed synthetic examples per suite run, including the email, expected event, parsed model reply or gateway error, and answering model. The untrusted examples can be replayed offline; oversized cases are counted and omitted.

## Offline booking-advice checks (#413)

Added a synthetic Carrier desk advice golden and code grader for shortlist choices and unsupported figures, with the gateway exercised by a stand-in model and the ranked rule fallback checked.

## The Checker learns the faults that touch money (#1227)

The Checker now sends to a person: GST at a rate freight cannot carry or that this carrier has never billed, two waiting invoices for the same freight, detention, demurrage or storage beyond the time on record, an invoice dated before the job, and a message to a carrier that promises to pay or names an amount. It also catches a greeting to the wrong carrier, a chase about a finished leg, and a proof of delivery nobody holds. A late invoice for an archived shipment is read from the archive instead of being called unknown, and the admin's own match tolerances apply.

Simulated, it now catches 95% of the last round of faults, up from 55%, with no false alarm on 1,275 untouched proposals (up to 0.3%). On a fresh round of 18 kinds written after the rules were settled it caught 23% (20% to 26%), and the older rules score the same there: rules catch the kinds they know and little else. That lower figure is the one on screen. #1242 lists what it misses.

## MCP ops room counts every waiting move (#1226)

When the Checker holds a move back, `draftAndAct` now counts it among the moves waiting for a person, instead of
counting only the moves outside the admin's limits. Nothing is ordered differently; only the sentence is right.

## Browser tests get the same practice shipments every run (#879)

The practice shipments and sample orders were random in every test run, so now and then a test found no invoice in
dispute or no overbilling to check and passed only on a second try. The browser tests now fix the seed. People using
the sandbox still get a new random set each time.

## Direct tests for backend config and connect-your-data practice files (#1236)

`providers/backendconfig` and `connectpractice` had no test importing them. One grouped check now covers them:
only a full Supabase config counts (no window, no backend and partial config all read as none), and the sandbox
practice tracker and despatch register keep their made-up shape — title rows, headers, seeded refs, the
untakeable rows and the total row — with dates that move with `now`. Test and note files only; no behaviour
change.

## The Checker reads every proposal again (#1189)

A new member of the ops room team looks for faults in what the other agents propose, before anything is ordered: the wrong shipment, a fact that has changed, money that does not add up, a contract term, capacity already used, a client told, or a step with no record behind it. It works from the log and does not take the first agent's evidence as true. A fault sends the proposal to a person with the reason. It can never approve anything, and stopping it stops everything from going ahead alone.

It covers the agents' everyday work, carrier bookings, the autopilot's tenders and the ops room's moves. Its rules always run; Claude may add a fault and can never clear one. **Ops room → Everyday work** shows its findings beside each proposal, how often people approved a flagged proposal anyway, and in the sandbox a test on planted faults. Measured on simulated faults of 18 kinds written after its rules were settled, it caught 55% (51% to 59%), and raised no false alarm on 1,256 untouched proposals (up to 0.3%). `docs/AGENTS.md` lists what it still misses. New Academy lesson: "Read what the Checker found".

## Late invoices for archived shipments are now audited in the app, and an admin sets the tolerances (#1219, part two)

A carrier can bill after a delivered shipment has been compacted into the archive. The freight audit now finds it there and
checks the invoice against its contract and events as usual, instead of saying "no shipment". Where the archived record is
not enough to check a line, a person decides and nothing is asked of the carrier. A container used again is matched to the
shipment that carrier moved. The Intake desk also says when a paper is about an archived shipment.

An admin can now set how close a billed line must be to the contract to match, per charge, under Audit → Finance desk. It
starts at the tolerances the audit always had, shows who set it and when, and never changes an invoice already decided.

## Teach an agent a routine (#1190)

Ops room → Teach a routine. A person describes how they handle a kind of exception, points at past cases (those behind the team's playbook draft are ticked first), or builds the steps by hand. The steps come only from a fixed list: 11 kinds of exception that start it, 9 checks and 6 actions. Claude's reading of a description is untrusted: what is not on the list is left out and named.

Before it starts, the routine is replayed on past cases with only what was on record at each moment. The screen shows what it would have done, where people did something else, and says when the cases are too few to judge by. It then joins an existing desk in shadow mode with limits at zero. Changing its steps makes a new routine that starts again in shadow.

The kernel refuses a routine that holds anything off the list, a false test result, or a mode or limit set for a routine not in use. A routine can never send a message, contact a client, spend money or change a limit.

## A glossary term added twice no longer breaks `main` (#879)

Two pull requests that each added "Shadow mode" passed alone and failed together, and the unit tests on `main` were red
for most of a morning. The glossary now keeps the first entry for a term, so "Science-based target" no longer shows
twice in the Academy either. In CI, the runner's own connections are kept off the ports the test database needs.

## Practice imports carry papers (#1228)

Simulated imports now come with made-up papers, so Audit → Customs papers shows a realistic day: about seven in ten imports are ready, some lack a paper, a few disagree on a value and now and then there is none. What a shipment gets is fixed by its seed, every paper says it is made up, and only the sandbox has them. Shipments already in a sandbox get theirs while they are still on the way.

A shipment with nothing on record says "No papers on record yet" and gets one request, not three. A bill of lading is no longer asked for before the ship sails. India's sea filing time now rests on Nhava Sheva notice 29/2024.

## Agents try a plan in the twin before proposing it (#1188)

Published artifact version: `1798015799-14a2`. The ops room's Twin analyst now tries other agents' plans too. Before the Carrier desk proposes a booking, the network twin runs it beside leaving the load without a carrier, and beside the next carrier on the shortlist. The proposal shows the result with its range. If the load would not clearly be in time more often than not, the proposal says so and the desk may not book it alone, whatever the limit. With too little history, or for work the twin cannot simulate such as posting a document, it says that instead of giving a number. It runs in a background worker. Any other agent attaches its plan with one function (`docs/AGENTS.md`). Academy lesson: "Read what the twin showed before a proposal".

## Academy wrap-ups for sandbox early payment and warehouse for customers (#1208)

The payables lesson now mentions the sandbox simulated lender (made-up terms, no money moves, not an offer of credit) and the warehouse twin lesson mentions the sandbox warehouse for practice customers (advance notices, putaway, stock per customer, draft bills, each customer seeing only its own). No new lesson or tour step.

## Booking alone has to be earned, and the autopilot has a limit (#1209)

The Carrier desk used to book alone as soon as an admin set a limit. Now it also needs a record: people approving its first choice unchanged, and its bookings arriving on time, by the ops room's own rule. The autopilot, which had no money limit, is held to the same limits and record. At a zero limit every tender and booking waits for a person, and the load says why. One day's limit covers both.

## The freight audit can read archived shipments (#1219, part one)

An invoice that arrives after its shipment was compacted into the archive can now be matched against the archived record:
its contract, times and container returns. Where that record is not enough to check a line, Finance hands it to a person
instead of asking the carrier. A container used again is matched to the shipment that carrier moved. The BI feed uses this
now; the screens and the desks follow in part two, which passes them the archive.

## The Tower lead hands over fewer, better briefs (#1218)

- **Two more messages to carriers**, through carrier outreach and its approval: a step the carrier skipped, and an e-way bill that runs out before
  the truck is due. A shipment gets one message at a time, whichever desk is asking. A bill that has lapsed, or has under 6 hours left, still goes
  to a person, and so does any message unanswered, or never sent, after a day.
- **One brief for what belongs together.** Everything wrong with one shipment is one brief. Late deliveries are read together only when lateness is
  all that is wrong and they share an incident, or lost time at the same step and place with the same carrier within 7 days. The brief says what
  they share, not that it is the cause, and lists every shipment.
- **Nothing left to do** is said, and put last, when the client has been told of the delay and no faster option is left.

On simulated books, with nothing hidden or cleared: 218 briefs became 78 (288 exceptions), and 202 became 75 on a second book not used while
building (285 exceptions). Messages to approve rose from 65 to 140 and from 78 to 135, so what a person is shown fell from 283 to 218 and from 280
to 210. Every critical exception and every lapsed e-way bill is still with a person.

## Feed health: say when a data feed goes quiet or changes its format (#1205)

Intake has a Feed health tab: every source of data with when it last came, what is usual for it (from its own runs, with how many are behind it), and records taken and refused. A feed is judged only against its own history. It is raised when nothing has come for well over its usual gap, counted on the days it sends on; when a matched column is no longer sent, or dates or the unit read differently; when it refuses far more than usual; or when two tries in a row fail. A changed format shows before and after and suggests the new match, which a person confirms; a column renamed to another unit is never suggested. Fewer than 6 runs raises nothing except two failed tries. EDI, carrier tracking, sensors and mail log no run yet, so they read "not known" with their last data.

One problem is one item in My work until it is fixed, set aside or the feed is marked as stopped for good. Screens resting on a feed with a problem say so at the top. The sandbox has three practice feeds, and the Academy a lesson.

## The Carrier desk asks carriers for a better price, inside limits (#1185)

Orders → Carrier desk → Counter-offers. On a bid for a spot load, or in a lane tender, the Carrier desk sets a target
from contract rates, past rates or the market, with its range, and makes counter-offers between a floor and a ceiling an
admin sets, for a set number of rounds. All three start at zero, so nothing is negotiated until then. The counter-offer
limits already on spot offers and tenders hold as well. The carrier is told it is talking to an automated assistant and is
never told the ceiling, whatever it asks; its message is read for a price or a yes and nothing else. A price outside the
range, or a reply that cannot be read, goes to a person. A better price becomes the carrier's bid, and awarding it stays
with an admin. Sandbox only: carriers are simulated and no message leaves the app.

## Customs papers before arrival (#1186)

The Customs desk now looks at every import due within 21 days. Audit → Customs papers lists what is missing (bill of lading or air waybill, invoice, packing list, fields the declaration needs), what differs between the papers and the booking, and a certificate of origin where it would lower the duty. Each line says who holds the paper and whether the requirement comes from an official page, with the date it was read, or is a practice rule. The time left runs to India's filing time for the bill of entry, or to the arrival elsewhere. Demurrage from late papers is shown as a range on a stated assumption.

A message to each holder is written by rule; a person sends it and records that (`CUSTOMS_ASKED`). Nothing is filed and no HS code is chosen. As an agent it starts in shadow mode and can never act alone. A lesson with a practice container from Jebel Ali is in the Ocean and air track.

## Connect your data: from one spreadsheet to your freight on the map (#1204)

Intake has a first tab, "Connect your data". Drop a spreadsheet of shipments, orders or rates as it is: the OS finds the
header under title rows, matches the columns, and asks only about what the file does not say (03/04, a weight with no
unit, a rate with no currency, a town with several namesakes). Every row is shown before anything is saved; a refused
row says why and can be put right there. Shipments could not be imported from a sheet before: now the clients, carriers
and places they name are added with them, and they appear on the live map. The next file from the same source is
recognised, adds nothing twice, and brings in new departure and arrival times. A wrong file can be taken back out while
nobody has worked on its shipments. The tab also lists the connections to make for what a team uses, says which wait for
the server (#1206), and shows what each feed switches on. Practice files for a 4PL and a shipper are in the sandbox.

## Python jobs' results reach the app, as sandbox events (#448)

A new Edge Function, `pyjobs`, takes the nightly Python jobs' results from the workflow with the job's own secret
(`PYJOBS_SECRET`, the only credential in CI). It runs the contract's checks first, then writes one `PYJOB_FORECAST` per
series and model and one `PYJOB_RUN` with the process report, as sandbox events marked simulated, in one insert. A
refused or failed run changes nothing, and the same run sent twice writes nothing new. Tests:
`tests/logic/pyjobsingesttest.ts`. The forecasts are not on a screen yet.

## Planning desk: decisions between the monthly planning meetings (#1187)

A new member of the agents' team watches demand, supply and stock against the agreed plan between monthly meetings
(Analytics → Planning desk). It prepares a decision only when a change has lasted two weeks, is outside the plan's own
range, is larger than chance explains, and is worth acting on. Each decision says why, and prices four choices over the
next 56 days as ranges: do nothing, change the plan, move stock, expedite. When waiting for the meeting is estimated to
cost more, it comes early; otherwise it is prepared for the meeting, and its options can be added to the monthly cycle.

It proposes only: it orders, moves and spends nothing. It starts in shadow mode, where its answers are not shown.
An Academy lesson and a made-up example show an ordinary month beside a jump.

## Control room for agents, and shadow mode (#1181, part two)

Published artifact version: `1797993366-e0dd`. **Ops room → Everyday work** shows every agent's jobs in one place: what waits for a person, each job's mode and limits, what it did alone, how its choices turned out, and a stop button for one job, one agent or all of them. Every job starts in shadow mode: it records what it would have done, shows nobody, and is compared with what a person then decided. Agreement and outcomes come with their ranges; time saved is an estimate with its assumption. While the app is open, agents look every five minutes in one tab, and the screen says how long nothing ran before that. New Academy lesson: "Decide how far an agent may go".

## Finance checks carrier invoices and follows disputes to the credit note (#1183)

The ops room's Finance desk now has everyday work, under Audit → Finance desk. For each carrier invoice it proposes one
next step: approve it when every line matches the contract and our own events, dispute the lines above the contract with
the contract's own words, or ask the carrier about a line the record cannot prove. A carrier's reply is pasted in and read
by rules; Finance then proposes to record the agreement, answer once, match the credit note or hand it to a person, and
chases when nothing comes. Each dispute shows its stages up to the matched credit note.

It starts in shadow and shows its answers only after a person has decided. Alone it can only approve an invoice that
matches in full, inside the limit an admin sets and once its record has earned it; settling, disputing and every message
to a carrier need a person. Nothing is sent from the OS. In the sandbox the carrier's replies are simulated.

## The Intake desk: post what is sure, ask for what is missing (#1184)

A new member of the ops room team works Intake → Inbox. For each message or document waiting it gives one answer, by
rules, with its reason and the words it was read from:

- **Ready to post** when every field is sure, its references belong to one shipment, its place and time fit the plan
  and the steps already reported, and it comes from a carrier on that shipment.
- **Needs a person** when anything is in doubt, with what it says beside what is on record.
- **Ask the sender** when something needed is missing. A question to a carrier goes through Chase carriers (a new kind,
  "Missing detail", which waits for a person); to a client or an unknown sender it is only text for a person to send.

Text inside a message is never an instruction: it cannot change a mode, limit, approval or recipient, and a message that
tries goes to a person. The desk starts in shadow mode on the agents' contract (#1181).

Also: pasted email can be read by rules, with no Claude call; a document's fields keep the line they were read from in
the inbox. New lesson (Control tower track), glossary term and practice messages, all marked as simulated.

## The Tower lead looks at every exception (#1182)

The ops room's Tower lead now does everyday work: it looks at each open exception and makes one proposal.

- **False alarm, with proof.** A step recorded elsewhere (the dock gate, the customs broker's clearance) is added to the shipment's history and the
  same rule is run again. Only if the rule no longer applies is it a false alarm. Clearing records the missing step, so the rule can raise the
  exception again later if something does go wrong.
- **A routine step.** A chase to the carrier when a status is stale (a draft; the outreach rules still decide when it goes, and one shipment gets
  one), a time that already waits in Intake, or a link to an incident for the smaller ones.
- **A person, with a brief.** The likely cause where the record shows one, the facts and where each was recorded, what was tried, and what to
  decide. These lead the queue on Exceptions, with "Judgement first" to turn that off.

It starts in shadow mode, like every agent: it says nothing until people have decided, and is then compared with them. It uses rules only, spends
nothing and contacts nobody. A new Academy lesson, "Sort real problems from false alarms", has a practice case with one of each kind.

## Practice X12 990 responses (#552)

The sandbox X12 990 reader matches a synthetic acceptance or rejection to an open simulated tender by load reference and carrier, then returns a candidate for human review. It never records a tender response or books a load. Unknown terms and ambiguous matches are refused.

## Agents: a common contract and a gate (#1181, part one)

Every agent's everyday work now goes through one contract (`src/kernel/agents/`): what it may do, how it proposes, and what is recorded. Agents start in shadow with limits at zero, and only an admin changes that. The kernel works each proposal out again before it is written, so a model's reply, a made-up proposal or a person without the role cannot get past the limits. The ops room works as before; its six agents are the team, joined by the Intake desk, the Planning desk and the Checker. No new screen yet. `docs/AGENTS.md` says how to add an agent and how the Claude and standalone versions differ.

## The Carrier desk proposes and books carriers, under limits (#1173)

Orders → Carrier desk. For each planned load with no carrier, the ops room's Carrier desk proposes who to book, with a
shortlist, the contract rate or spot bid behind each price, each carrier's record and the space held with it, and the
predicted arrival with its range. A person approves, picks another carrier from the shortlist or refuses. An admin may
set two limits, for one booking and for 24 hours, below which it books alone; both start at zero. The kernel works each
booking out again before it is written, so a forged proposal, a contributor or a reply from Claude cannot pass them. The
screen lists every booking made alone with the limit at the time and how it turned out, and a booking can be cancelled
until its load is a shipment. Sandbox only: carriers and bookings are simulated.

## Three unsteady browser tests made steady (#879)

The phone journey was measured while its drawer was still sliding in, the live map's list was scrolled while it was
being redrawn, and the "what worked last time" test relied on the first exception having enough similar cases. Each
test now waits for, or looks for, what it checks. The app itself is unchanged.

## Robot recording observations (#281)

The sandbox robot replay shows per-robot quartiles of straight-line displacement rates from short, same-map driving intervals, with sample counts and exclusions. The figures are estimates from recorded positions, not actual paths or an automatic change to the simulation.

## Python models do not beat the ML bench's own on practice data (#1174, part of #940)

A comparison trains FLAML (late shipments) and StatsForecast's AutoARIMA (volume) in Python and scores them beside the
in-page models on the same held-back shipments and weeks, all simulated. Late among the riskiest fifth: 257 of 283 in
Python, 254 in the page, 257 by the simple rule. Where recent months were busier: 323, 322 and 363 of 420, so both trained
models were clearly worse than ranking by the delay already showing. Average volume miss: 1.67, 1.66 and 1.66 shipments a week.
Nothing is connected to the app. FLAML's model does run as ONNX in the app's own runtime with the same scores, so real
history can be tested the same way. Workflow `ml-compare.yml`, by hand, no secret. Tests: `pymltest`, `test_automl.py`.

## Simulated lane rate and reliability indices (#517)

Sim & data → Data sharing gains a sandbox-only “Lane rate and reliability indices” panel, clearly marked simulated. Simulated opted-in contributions are pooled by region lane, mode, unit and ISO week into rate, transit-time and on-time indices, shown only where at least 5 teams and 20 observations stand behind a figure and no team supplies more than 40% of them. Each figure is a median with its quarter-point range and team and observation counts. Methodology, practice licence wording and CSV/JSON downloads travel with the figures; contributors are told live indices would be free to them. No live data, licensed API, API key, migration or Supabase change is part of this slice.

## Rule fallback for incident briefs (#413)

Radar can draft an incident brief from its existing evidence when AI is unavailable. Estimates and simulated data are labelled; a synthetic offline golden checks the fallback and a stand-in AI reply.

## Sim & data keeps its columns apart beside an open shipment drawer (#1170)

Sim & data lays itself out by the width it has, not the window's. With the shipment drawer open at 1440 px the list of
sections folds into a drop-down and every section takes one column, so no field or Save button in "Rules and limits" is
covered. The two halves of "Rules and limits" now sit side by side only where both edit tables fit, which also uncovers
two proof-of-delivery fields that were hidden at 1440 px with the drawer closed. In a narrower pane the wide tables
scroll inside their own section.

## Offline image and factor-summary goldens (#413)

Synthetic cases exercise image-extraction response handling and factor-summary prose through stand-ins, with code graders and the OCR-text and factor-rule fallbacks. The image case does not test image recognition. No live model is called.

## The browser tests finish sooner in CI (#879)

A full recording was made of every browser test and thrown away when it passed. CI now records a test only when it
tries a failed one again. The tests are also dealt out to the four machines in turn, so the map tests no longer all
land on the same one.

## Test uncovered stable exports of suppliers, market and product (#1129)

Added `tests/logic/suppliersmarketproducttest.ts` (44 assertions) covering the stable exports the existing tests did not reach: constants, kind labels, event families, tier-1/link keys, active and touched disruptions, supplier names and the rows header in `suppliers.ts`; settings errors, series keys, `figureOn`, `laneFigure` and `unitFor` in `market.ts`; and pack kinds, the event family, category errors, `cleanProduct`, `sameProduct`, the memoised `productMaster`, and the product header/row in `product.ts`. Test and note files only; no behaviour change.

## Tour steps point at what they describe again (#879)

Eleven steps in the guided tours pointed at nothing: some parts had been renamed, some appear only once there is data,
and feed keys exist only for a signed-in team's admin. The first are aimed correctly, the second point at the note
the screen shows until there is data, and the feed keys step is offered only to people who have them. The two tour
tests could not catch this, because they checked before the guide had finished looking. They now wait for its answer,
which is also quicker than the fixed pause.

## Backend tests: the fixture goes in one batch at a time (#879)

The worker and alert tests wrote their whole history in one database statement, which ran close to the 8-second limit
and sometimes over it, so the Backend job failed for no fault in the change. They now write one batch per statement.

## The first screen downloads about 290 KB less (#1165)

Published artifact version: `1797971729-1a25`. The first screen was at its 1,800 KB budget. It is now 1,513 KB, measured on the same version of `main`. The largest part
it did not need was the Supabase client with the sign-in page and storage provider that use it: every visitor
downloaded them, including in the Claude artifact, which never uses them. They now load only in a standalone build that
carries a Supabase config, behind the same "Checking your sign-in…" card. The Tower's own later files count too: with 100 simulated
shipments, everything it downloads went from 1,964 KB to 1,689 KB. The budget is unchanged. A unit test keeps the
Supabase client out of the first screen.

## Three more admin-only rules in the database (#1104)

Only an admin can set EU allowance prices (`EUA_PRICE_SET`), a warehouse customer's rates (`WMS_CUSTOMER_SET`) or
accept an early payment (`EARLYPAY_DECIDED`). The page already refused a contributor; now the standalone app's database
does too (`20261223000000_admin_rules_eua_wms_earlypay.sql`), and the three move from `ADMIN_ONLY_AWAITING_DB` to
`ADMIN_ONLY`. Applied to the hosted project.

## What you type about an exception, shipment or claim stays with it (#1164)

Text typed about one exception could be saved on another: the side panel in Exceptions kept a half-typed note, comment
or resolution when the selection changed, and the selection also moves by itself when an exception leaves the list. The
shipment drawer did the same with notes, references and recorded times.

Now what is typed belongs to the record it was started on, and saves there or not at all. If an exception clears or
leaves the list while someone is writing about it, it stays on screen, says so and keeps the text. Picking another
leaves the text behind, and it is there on coming back. A resolution note, or a claim's settlement note, that can no
longer be saved can be moved to a team note. Unsaved text is held in memory while the page is open, never in browser
storage. In Exceptions, the j, k, e, m and r keys no longer act on the list behind an open dialog.

## Measured and estimated emissions stand apart everywhere, and a matrix cell shows its lanes (#1150)

Once a carrier figure or an entered GLEC default covers a leg, the Emissions headline, tiles and breakdowns, the client
emissions report, the report pack, the weekly client email, the quarterly review, the client view and portal, the
shipment's carbon line, item custody, Explore, the SQL workbench and the analytics feed give estimated and measured
tonnes apart and never add them. "Measured emissions" is a new measure beside "Estimated emissions". Intensity stays one
rate for the whole chain. The BRSR pack keeps one total, because SEBI's format asks for "Total Scope 3 emissions", with
both parts beside it. With no carrier figure entered, the tonnes read as before.

Network → Lanes map: picking a cell in Origin to destination selects its lanes on the map, framed and highlighted.

## EU carbon surcharges on ocean freight: estimate, audit and recover (#1034)

Freight audit has an **EU carbon** tab. It lists every EU ETS and FuelEU Maritime line on a carrier invoice and checks it
against the contract first: the amount agreed or published, entered on the rate card as an extra charge (now also per
container). A line above or outside the contract is a finding, listed under Recoveries too, and a person opens the case.
A line the contract allows but above the estimate's range, or one with no contract on record, is a question to the
carrier with a draft to copy; it claims nothing. A line on a leg that never touches the EU or EEA is flagged.

The estimate is always a range, from the leg's emissions, the share the rules cover for that voyage and year, and
allowance prices an admin types in or imports with their date and source. No price comes with the app. Its working and
assumptions are shown. The rules are dated rows, each with its EU source and the day it was read (22 December 2026).
Totals by client, lane and carrier show billed and estimated side by side, never added.

The sandbox has a practice case (made-up amounts and prices), with an Academy lesson, a tour step and glossary terms.

Not covered: stops between the loading and discharge ports, the island and outermost-region exceptions, the UK's own
scheme, and the changes the Commission proposed in July 2026, which are not law.

## Maps follow a theme change while they are open (#1161)

A map takes its colours when it opens, so a change of theme left the trip map, the live map, the Lanes map and the
place finder on their old background under labels in the new colours. They now repaint where they stand, without
moving or losing what is picked, and so do the moving trails over them. Street tiles, where a build has them, are
drawn again in the matching look.

## The team notes browser test follows one exception (#1160)

The test wrote its note on whichever exception was selected, and the selection moves on when an exception clears while
the demo runs. It now opens the shipment and follows one exception by its reference. No change to the app.

## A calmer, quicker app frame (#1073)

Published artifact version: `1797969192-9878`. An empty sandbox now opens on a welcome: what the product does, as one shipment's journey, with the practice network and
the tour one click away. The command palette opens on what you used last and previews the chosen shipment or app beside
the list. Screens rise into place, the shipment drawer slides in, the mark on the rail moves to the open app, and a screen
still loading shows the outline of what is coming.

## Early payment for carriers with a simulated lender (#515, sandbox part)

Payables and cash has an Early payment section in the sandbox. An approved carrier invoice that is unpaid, in no live
payment run and due at least 3 days ahead can be offered to a simulated lender, which answers at once with made-up
terms: what it pays the carrier the next day, its fee (1.5% of the net for each 30 days plus ₹250), when the payment
run repays it, and 48 hours to decide; or a refusal with the reason. An admin accepts or declines for the carrier.
Accepted, the invoice's payout instruction goes to the lender; once the approved run's date passes it is settled, and
our fee is recorded only from the lender's statement (internal). The carrier, the payer and the lender each have a view
of only their part (`carrierView`, `payerView`, `lenderView`). No money moves, nothing is an offer of credit, and the
lender seam (`sources.lenders`) has no real lender: that needs an RBI-regulated lender and legal advice first.

## Light warehouse for 3PL operators: design and first slice (#516)

Network → Warehouse for customers, in the sandbox: a warehouse that stores for two practice customers receives
against advance notices (a short or extra count is shown against the notice, never fixed up), puts each pallet away
to an empty location next to that customer's own pallets, keeps stock per customer per location, and drafts each
customer's bill: storage per pallet-day (pallets in locations at each day's end) and handling per pallet received, at
the customer's own rates. "See it as" a customer shows only that customer's stock, notices and bill. Bills are drafts
and nothing is sent. The design and the slices to come (outbound, docks and yard by link, a customer portal, billing
into client invoices, live use) are in `docs/WAREHOUSE.md`.

## Animated loading states wherever the app waits for data (#469)

Waits used to be grey text, so a slow start looked frozen. One shared animation now marks every wait:
`Waiting` in `src/ui/bits.tsx` (a parcel travelling a dashed route between two stops, with the words beside it,
announced as a status) and `Spin`, a small ring for buttons, which `Btn` shows with its new `busy` prop. Pure CSS in
`src/index.css`, no new library; under reduced motion the parcel stands still and the words carry the meaning. The
connect screen ("Connecting to the shared store…") fills the main area and, after 8 seconds, says that a long team
history takes longer the first time. Also on: screens and panels loading on demand, the Lanes map, its live flows and
the place map, the 3D dock and yard, Ask the OS and every Claude read or draft, the twin, radar, globe and stress test
runs, DuckDB, search by meaning, email intake, the alert, feed key and team panels, the inbox, the client portal and
sign-in. `waiting.spec.ts` checks the animation runs while a screen's file is on its way and stops under reduced
motion. Making the start itself faster is #368.

## Practice data that shows what is built (#1153)

- Orders → Trips has "Add a practice delivery day" in the sandbox: nine made-up orders from Pune for eight practice
  stores, planned as three trips with several stops, one held at the edge of Mumbai by made-up no-entry hours.
- The sample supplier map now reaches more than one receiving site and comes with simulated stock counts and dispatches,
  so the risk cascade shows some sites running out before the supplier is back and some lasting.
- Names in the risk cascade keep clear of each other and of the other nodes, in 3D and flat; port names on the control
  room's flat map no longer cover each other and are drawn over the shipments. A name with no room is left off.

Nothing is added until someone asks for it, so the guided demo and the Academy's practice cases are unchanged.

## Charts that show the spread, not just the line (#1077)

The Analytics dashboard now shows every shipment behind its figures. Each delivered shipment is a dot, late ones in a
second colour, with the middle shipment and the middle half marked; beside it, the same measure by day as a calendar and
by lane, main carrier, client or mode as small charts on one scale, each figure with its likely range. Picking a day, a
lane or a stretch of dots in one fades the rest in the others, and the shipments picked open in Shipments. A day's square
is smaller when few shipments stand behind it, and the few shipments far outside the rest stand apart with their count. Explore has the same charts as "Every shipment", for any measure and
grouping. Arrow keys work in the dots and the calendar, and the same facts are there as tables. It replaces the
dashboard's bar chart by lane, whose figures stay in the tables below.

## Test uncovered sharedloads, clientlife and contract exports directly (#1154)

Added `tests/logic/sharedloadsclientlifecontracttest.ts`, one asserting logic test (45 assertions) for the stable exports of `src/kernel/sharedloads.ts`, `src/kernel/clientlife.ts` and `src/kernel/contract.ts` that the worked-example tests did not import directly, on sample inputs only. It covers the split rules and labels, pallet size and pooling window, the sample item master, contract opt-out, no-share handling instructions at client, item, lane and site scope, lane lookup for every client in a pool, when a pool holds (two clients, dates kept, everyone saving), the event families and projected shapes, and a client share view asserted by its exact fields with no money figure; the lifecycle stages and labels, design-baseline, review and commitment validators, governance kinds, labels and cadences, and QBR and handover packs assembled from a sample view with no money figure; and known-place reading in order without duplicates, passage splitting with offsets (decimals kept whole), the contract prompt fencing the document as data with truncation, and the term, unclear and draft shapes. No behaviour change.

## Backend supplierlinks test no longer fails when a timestamp contains 999 (#1132)

`tests/backend/supplierlinks.test.ts` now parses the supplier link reply and asserts the price, client and other-order fields are absent (exact reply/view keys, no `price`/`unitPrice`/`clientId`/`id` key anywhere, and neither price nor the other order among the values), instead of searching the reply text for `999`/`4321`, which a millisecond timestamp can contain by chance. Test and note files only; no behaviour change. Closes the duplicate #1137 as well.

## Battery passport preparation file (#1037)

In the sandbox, a practice battery item now has a battery passport preparation file, on the shipment’s Documents tab
under Item custody. It shows who held the goods and when, gaps in the custody chain, transport conditions and estimated
emissions per leg with their range. The 71 data points in the European Commission’s document (version 3.2, 19 October 2026)
are listed as missing with who holds each one, and are never filled in. The file exports as JSON or PDF, and carries a QR code of our own reference that
reopens the record. It is labelled a preparation file, not a registered passport.

The rules come from Regulation (EU) 2023/1542 (consolidated 13 August 2026) and Commission pages, read on 22 December 2026.
The Commission lists a newer edition of the data point document, of 18 December 2026, which was not read; the file says so.
Also fixed: Enter in the search box could also press the button that had the focus before it opened, such as a lesson’s
“Start again”, and a pointer resting over the results could change which one Enter opened.

A new Academy lesson, “A battery passport preparation file”, sets up the practice shipment.

## Where the money goes, as a flow (#1076)

Freight audit → Invoices has “Where the money goes”: the billed total as a bar, its questioned part opened out into
why it was questioned and where it stands, with the enlargement stated. Choosing a band or a name lists its invoices,
and an invoice opens from the list. An invoice with differences shows its steps from the contract price to the billed
price, charge by charge. Recoveries has the same drawing under “Where it went”, from the type of case to what came of
it. Each drawing has a table with the same facts. The amounts add up to Overbilling caught, Credits recovered and the
open total on Recoveries, which a test proves.

## The Tower opens on an arrivals river (#1074)

Published artifact version: `1797966293-6e76` (with everything on main at `59d3c02f`). The first thing on the Tower is now a picture of what is about to land: open shipments flowing to their due dates over the
next two weeks, a stream for each mode. Each line is a shipment and leaves its stream on the day it is due. A late one drops
out and runs on to its expected arrival, with its 80% range where enough deliveries give one; an at-risk one drops out with a
ring. Drag across days, or use the row of days by keyboard, and the list of deliveries due shows those; the status buttons
narrow it further, and a line or a row opens its shipment.

"Deliveries due" now goes by the due date and covers past due and two weeks, where it counted expected arrivals over four
days. Exceptions sit beside it, the daily briefing follows, and clients, modes and the furthest behind come after. At risk
has one definition (`kernel/arrivalsriver.ts`), which the control room now reads too.

## Test uncovered landedcompare, radar and stress exports directly (#1152)

Added `tests/logic/landedcompareradarstresstest.ts`, one asserting logic test (50 assertions) for the stable exports of `src/kernel/landedcompare.ts`, `src/kernel/radar.ts` and `src/kernel/stress.ts` that the worked-example tests did not import directly, on sample and simulated inputs only. It covers the incoterm and freight-source labels, the two-to-five option bounds, and `orderErrors`/`optionErrors` field by field; the incident-kind labels, `kindOf` for every mode and step, and `truthExcess`/`truthFor`/`backtest` against a made-up simulated world (including an empty index scoring nothing); and the canal country lists, `laneLabel`, `replayDef` clamping and each replay kind, and `replaysFromRadar` filtering carrier and placeless incidents. No behaviour change.

## Test uncovered tracking/practice and edi/practice exports directly (#1151)

Added `tests/logic/practicetrackingeditest.ts`, one asserting logic test (51 assertions) for the stable exports of `src/kernel/tracking/practice.ts` and `src/kernel/edi/practice.ts` that existing tests reached only through `sources`, on simulated inputs only with no live network. It covers the invented road-tracking samples and a consented SIM arrival becoming a sandbox-only milestone, with non-synthetic, blank, over-long, unconsented, toll-crossing, unsupported, badly timed and future records held for review with their reasons; and the four synthetic EDI samples with their simulated filenames and format markers, unmatched statuses staged as simulated, invoices matching only their one sandbox shipment, garbage, empty, truncated and wrong-reference files rejected with no events, the rejection projection (newest first, live excluded) and the audit event family. Live workspace access is refused throughout. No behaviour change.

## Exceptions as a field you can triage, and recovery paths you can compare (#1080)

- **Exceptions.** A field above the list places every open exception by the time left on its clock and the cost of one
  more day (an estimate, from the shipment's own cost of lateness). Those one radar warning raised light up together.
  Drag across several, shift-click, use the arrow keys and Space, or press a cause: the list narrows to them, and they are
  acknowledged or assigned together with the commands each exception already had. A table shows the same facts.
- **Ops room.** The trade-off is now a comparison of paths: doing nothing, the room's plan and other budgets, each with
  its total cost (mean, and the 10th to 90th percentile of 200 simulated futures) and chance of arriving on time. Three
  assumptions can be moved, and each says where the lowest-cost path would change. Choosing a path still only records a
  revised plan, which is approved like any other.
- On a phone the Ops room is one page that scrolls, with the open plan first; its parts were three short panes before.
- Two figures added to `metrics.ts`: `dayMore` and `planPaths`. No new event type.

## Carriers and trucks you can compare at a glance (#1078)

Offers on a lane tender (Analytics → Tenders) and on a load's leg (Orders → Loads) are compared on one chart: a row per
carrier, a column each for price, on-time record with its 95% range, transit and estimated CO2e. Dragging the line on a
measure (or the arrow keys) rules out carriers as it passes them and says on what. A carrier that gave no figure stays
in view and is marked to ask; a range that crosses the limit is said to settle nothing. Limits are not stored and change
no ranking, share or award: a person still chooses, and the chart says so when a ruled-out carrier still holds a share.

Orders → Trips draws a plan's trucks on one clock: driving, rests, stops, waits, and the hours the city ahead is closed
to that truck. Choosing a truck or a stop opens the trip on its map. The tender table gains a transit column, and
practice bids now carry a made-up transit time (simulated, as the rest of the bid is).

## Test uncovered learndisruption, roads and openmeteo exports directly (#1144)

Added `tests/logic/learndisruptionroadsopenmeteotest.ts`, one asserting logic test (46 assertions) for the stable exports of `src/kernel/learndisruption.ts`, `src/kernel/roads.ts` and `src/kernel/openmeteo.ts` that the worked-example tests did not import directly, on sample and simulated inputs only with no live network. It covers the disruption-kind labels, month names, learned keys, adoption event ids and event family, and `learnedForEffect` for port, customs and named road legs (assumption kept with no history, adopted figure used where one stands, no figure for air capacity, canal, roads by country or a carrier stopping); the road classes and routing speeds, snap distance, nearest-junction snapping on a sample network and the straight-line fallback, with `loadRoads`/`roadsFor` exercised only where nothing is fetched (unknown region, place in no region); and the Open-Meteo feed name, credit and source text, grid/step/area/forecast constants, warning ids and their point hash, `fromFeed`, the feed event family, and one made-up sample forecast day becoming a forecast-derived warning. No behaviour change.

## Test uncovered demand and longplan kernel exports directly (#1125)

Added `tests/logic/demandlongplanexportstest.ts`, one asserting logic test (44 assertions) for the stable exports of `src/kernel/demand.ts` and `src/kernel/longplan.ts` that the worked-example tests did not import directly: override teams/reasons, the demand event family, sales fields, period/key/label helpers, row validation, latest-run choice, practice-series constants, method/horizon labels and plan source; long-horizon stages, resources, scenarios and their labels, assumption text (measured vs fixed shares), month/quarter helpers, version validation and horizon figures. No behaviour change.

## Test uncovered stable exports of prospect, factors and worldnews directly (#1140)

Added `tests/logic/prospectfactorsworldnewsexportstest.ts`, one asserting logic test (45 assertions) for the stable exports of `src/kernel/prospect.ts`, `src/kernel/factors.ts` and `src/kernel/worldnews.ts` that the worked-example tests did not import directly: mode, place and reference keys, the shipment-export reader (including date-only stay ends and refused rows), finding labels, mode inference and the report headline; outcome definitions and amounts, size and lead bands, and effect and range words; and the news event family, day and domain helpers, disruptive codes and words, signal ranking, impact labels and set-aside stories. Test and note files only; no behaviour change.

## Emissions and network flows you can open (#1079)

Analytics → Emissions opens with where the tonnes come from: clients, then modes, then lanes, each block as tall as its
estimated CO2e and showing its likely range, down to the shipments on a lane. Measured tonnes, where a carrier figure or
an entered GLEC default covers a leg, are a separate picture and never added; a test checks that the blocks account for
the figures already on the screen. The abatement cost curve is now something to pick from: try levers and see the
estimated series against its pathway, with its range and internal cost, then record them. Network → Lanes map gains
Origin to destination, a country matrix that opens a flow's sites, lateness, on-time rate and shipments.

The gap to the target year now takes the levers' share of the last 90 days' pace off the trailing year. Before, a book
with two months of deliveries had a full year of savings set against it, so the levers looked larger than the emissions.

## Test uncovered parcel and lanes exports directly (#1128)

Added `tests/logic/parcellaneexportstest.ts`, one asserting logic test for the stable exports of `src/kernel/parcel.ts` and `src/kernel/lanes.ts` that the worked-example tests did not import directly: service identity, pincode cleaning and checks, service validation, delivered-parcel selection, label codes, and the modules' constants, event family, audit-flag labels and sheet header; lane id shape, leg ends, client openness, per-mode leg milestones, the lane book and its ends. No behaviour change.

## Test uncovered recovery and GST kernel exports directly (#1127)

Added `tests/logic/recoverygstexportstest.ts`, one asserting logic test (53 assertions) for the stable exports of `src/kernel/recovery.ts` and `src/kernel/gst.ts` that `recoverytest.ts` and `gsttest.ts` do not import directly: recovery types and labels, event families, gainshare terms validation, realisation checks, openness/age/chase helpers, ageing buckets, month and period helpers, terms in force, share and statement keys, GST state codes and names, GSTIN cleaning and validity, SAC labels, split eligibility and the effective GST rate. No behaviour change.

## Test uncovered sheets and acctexport exports directly, including client-safe export (#1126)

Added `tests/logic/sheetacctexportstest.ts`, one asserting logic test for the stable exports of `src/kernel/sheets.ts` and `src/kernel/acctexport.ts` that the worked-example tests did not import directly. Above all it checks the client-safe export rule: every internal word (margin, revenue, profit, markup, mark-up, cost, buy rate, sell rate, spend, payable, accrual) in a column key or label, and any internal column, is dropped from a client's workbook, and none of those columns' values reach the file, while the safe columns and their values do. It also covers the sheet helpers (missing fields, sheet numbers, party lookup, Excel serials, sheet and file names) and the accounting constants and small helpers (ledgers, bank and journal fields, IFSC and account shapes, preset and party-ledger lookup, voucher sums, document date and entity). No behaviour change.

## Test uncovered orders, meaning and sensors exports directly (#1142)

Added `tests/logic/ordersmeaningsensorexportstest.ts`, one asserting logic test for the stable exports of `src/kernel/orders.ts`, `src/kernel/meaning.ts` and `src/kernel/sensors.ts` that the worked-example tests did not import directly: equipment capacities, ranking weights, tender windows, CSV headers, bare company names and the order event family; shipment, exception and case documents; and sensor rule names, client-limit application, the journey window, duration formatting, leg evidence and the sensor event family. No behaviour change.

## A shipment as a journey you can explore (#1075)

Published artifact version: `1797964538-cc65` (with everything on main at `69f0fd01`). A shipment opens on one chart: its legs on a time axis, plan over actual, with the time each stretch lost drawn at its
true length, the present moment, and the arrival ahead as 20 equally likely dots instead of a single date. Exceptions,
documents and sensor readings sit on the same axis. Point at a mark, or walk the marks with the arrow keys, to see its
detail; click or press Enter to open it below. "Biggest loss" and "Ahead" zoom the axis, replay moves the present moment
back, and the same facts are in a table. The dots are an estimate from the OS's own past prediction errors for the mode
and distance (the errors behind the 80% range), and say how many they come from. `kernel/journey.ts`, `ui/Journey.tsx`.

## Test uncovered soe and scenario kernel exports directly (#1141)

Added `tests/logic/soescenarioexportstest.ts`, a direct asserting test (33 assertions) for the stable exports of `src/kernel/soe.ts` and `src/kernel/scenario.ts` that no asserting test imported directly: week/cycle helpers (`isoDay`, `weekStart`, `cycleOfWeek`), `DEFAULT_THRESHOLDS`/`MIN_JUDGED`, `thresholdErrors` and `actualRowErrors` bounds, the action-kind and dimension catalogues, `SOE_EVENT_FAMILY`, the `decisionsFor`/`plannedWeeks` selectors, plus the scenario kind/label/default-size/limit catalogues, `usesHours`, `MOVE_SHIPS`, `SCENARIO_EVENT_FAMILY`, and the `placesFor`/`carriersFor`/`countryName`/`clientShort` lookups, with the exported types exercised as shapes. Test and note files only; no behaviour change.

## Tables, fields and empty screens for keyboard and screen reader users (#1068)

- Rows that open something, such as a return, a quote, a carrier or a lane, now take focus and open with Enter or Space.
- Fields in Long horizon, Tenders, Quotes and Evolution that had only a hint now have a name.
- An empty screen's title is a heading.

## Electronic trade documents, first slice (#1035)

Sandbox only. An ocean shipment's Documents tab keeps our own record of its bill of lading: each field with DCSA's name for it, its source, and the missing ones listed. Before it is issued, differences between the bill, invoice, packing list and booking are shown with the source of each value and must be settled or explained. The record then follows who holds the bill: issue, transfer, surrender and return to paper, refusing a transfer by anyone who is not the holder. Audit → Bills at arrival lists containers at port, or due within 14 days, whose bill is not surrendered. A road or air leg in the EU gets a preparation file laid out like the eFTI common data set, listing what is missing. It is not a legal transfer of title and not a certified eFTI platform. Standards were checked on DCSA's, the Commission's and the Council's pages on 22 December 2026; DCSA's 3.0.4 specification is for members and was not read. Academy lesson, practice papers, tour text and glossary included.

## Asserting properties test beside the console-log diagnostics (#1110)

The aud, co2, intake, ord, sim, world, ops and radar diagnostic scripts only print figures and are not run by Vitest. A new asserting test beside them runs the same scenarios at a fixed time and small scale, checking stable properties only: ranges, orderings, determinism and totals that must reconcile. The diagnostic scripts are untouched, as are the lever and evo diagnostics. Test and note files only; no behaviour change.

## Where customs clearance goes wrong (#1072)

"Where it goes wrong" on the Evolution screen now covers customs clearance too: the places, modes and lanes where the live version's hours are clearly further out than the rest. "Work on this" asks Claude for a version aimed at one of them. As before, it uses only the learning share, and an aimed version is still tested on every clearance.

## A small motion system (#1073)

Named durations and easings, documented under Motion in `docs/DESIGN.md`. Dialogs grow from the control that opened them,
menus from their button, every button answers a press, and headline figures count to their new value when the data
changes. All of it is over in a third of a second, never waits for a click, and is off with reduced motion.

## Test uncovered stable exports of carbonfactors, clientcontract and knowhow (#1116)

Added `tests/logic/carbonclientknowhowtest.ts` (46 assertions) covering the stable exports the existing tests did not reach: factor validity, identity, labels and matching in `carbonfactors.ts`; term/clock keys, `clockParts`, `renewalOf`, `termLabel` and the reader prompt in `clientcontract.ts`; and constants, `topicLabel`, `isPerson`, `personName`, `share`, `hoursOf`, `people`, `practiceMark`, `publishedFor` and `stepText` in `knowhow.ts`. Test and note files only; no behaviour change.

## Test uncovered weather and findings exports (#1117)

Added `tests/logic/weatherfindingstest.ts`, one asserting logic test for the stable exports of `src/kernel/weather.ts` and `src/kernel/findings.ts` that the existing tests do not name directly: place lookup from sheet text and region names, which lanes a warning sits on, when flights are grounded, the warning window in words, the month list, lane volumes, tier choice, our weight, the release key, the post-payment pack, and both modules' constants. Pure inputs only, no live weather or provider call. Test and note files only; no behaviour change.

## ML bench: carrier rates, carrier outlook and a lesson (#941, part of #935)

Two more questions on Analytics → ML bench, for the 4 weeks after this one. **Carrier rates**: the middle price per
trip, container or kg on a lane, from Own index prices, with bids, accepted tenders and paid invoices kept apart.
**Carrier outlook**: the share of each carrier's legs expected on time, by the scorecard's own rule, with a wide and
honest range. Both need enough history and say what is missing. Both use the trained model only where it was clearly
closer than the closest simple rule on past weeks, and say so when it was not. A rate can be kept as a watch.

On four simulated books the carrier model did not beat a simple rule: an average miss of 29 to 33 percentage points
against 22 to 26 for all the carrier's weeks so far. On practice prices it did on a lane made to rise
steadily, and not on a level one. Real history may differ. Detention and demurrage risk is left out: its outcome is
often not known in the log (#844). New Academy lesson "Ask the ML bench, and check its answer" with a practice lane.
Tests: `mljourneystest`, `academynewtest`, `mlbench.spec.ts`.

## Test uncovered taxmarkets and surcharges exports directly (#1114)

Added `tests/logic/taxsurchargeexportstest.ts`, one asserting logic test for the stable exports of `src/kernel/taxmarkets.ts` and `src/kernel/surcharges.ts` that the worked-example tests did not import directly: country/label helpers, rate and entity validation, withholding, invoice-tax heads, rows and effective rate, fuel and extra validation, the fuel line, catalogue extras, place diesel prices, the week label, and the modules' constants. No behaviour change.

## Test uncovered intake and SLA kernel exports directly (#1115)

Added `tests/logic/intakeslatest.ts`, a direct asserting test for stable exports of `src/kernel/intake.ts` and `src/kernel/sla.ts` that no asserting test reached: CSV delimiter/quoting edges, zoned date conversion and the `parseWhen` formats, location and status mapping, template/generic/mapped candidate conversion, empty-list samples and the sample email, plus SLA constants, the `cleanClocks`/`cleanMode`/`cleanProfile` cleaners, `defaultProfile`, `exceptionHours` and `isLate` at tier and contract level. The sample-file detection cases in #1112 are not repeated. Test and note files only; no behaviour change.

## Clients see and comment on their demand forecast in the portal (#1043)

A planner shares one client's consensus forecast from Demand planning ("Share this client's forecast"): that client's
own lines with their ranges, nothing else, and never a plan made from practice history. The client portal gains a
Demand forecast tab with each period's forecast and likely range, where the client comments on a period with a
proposed figure. A proposal changes nothing by itself; a planner accepts or declines it, an acceptance changes the
draft plan with the client named as the source, and the client sees the decision. The database half (the client-safe
copy and the `propose_portal_forecast` function) is migration `20261222230000_demand_client_proposal.sql`.

## Python forecasts and process mining on sandbox data (#448, part one)

A batch job in `jobs/python/` forecasts weekly shipments per lane and client for the next 8 weeks with an 80% range
(seasonal naive, the app's own 6-week mean and damped Holt built in; AutoETS, AutoARIMA and SeasonalNaive from
StatsForecast when installed), each scored on 8 held-out weeks, and mines the milestone log: how closely shipments
followed their planned milestone order, the commonest deviations and the longest waits (PM4Py's discovered model
when installed). It runs on simulated sandbox data built by the simulator, nightly and on demand in
`.github/workflows/python-jobs.yml`, with no secret, and writes only its run artifact. `src/kernel/pyjobs.ts` builds
the input and holds the checks an ingest function must run before writing results. Writing results into the app, a
live run and the Forecasts screen come next, from the code session.

## Recorded robot messages replayed in the 3D warehouse (#281, sandbox part)

Network → Warehouse twin → Automated (3D) has a Recorded robots panel. It replays VDA 5050 `state` messages, either
a file a team exported from its robots (one JSON message a line, a JSON list, or an MQTT dump with topic and
payload) or a made-up sample of four robots over ten minutes. Each message moves its robot in the 3D view at the
second it was recorded, through openflow3d's own VDA 5050 reader. Messages without a serial number, a timestamp or a
usable position, and repeated header ids, are left out and counted with the reason. Sandbox only, through
`sources.practiceRobots` (loaded on demand): a recording is past data, so it writes nothing and never reaches the live
workspace. The live broker stays with the code session.

## Test the Academy paths lesson directly (#1092)

`tests/logic/pathlessontest.ts` covers `src/kernel/lessons/paths.ts` directly: home and choose steps pass only on the learner's own saved non-empty paths, and the reach question keeps search/Everything as the answer. Test and note files only; no behaviour change.

## Test the long-horizon, CAPA and IBP-cycle lesson tracks together (#1106)

A direct logic test covers the three small lesson tracks beside the glossary term files: step checks pass only on the learner's own matching events, simulated practice gates hold, and each question keeps the answer that keeps estimates, measured figures and sign-off apart. Test and note files only; no behaviour change.

## Coastlines on the control room's flat map, and suppliers in the risk cascade (#1033)

- **Control room:** where 3D does not start, the flat map now draws the land outline the app already ships (Natural
  Earth 1:110m) under the grid, lanes and dots. The delivery flow map's sketch uses the same drawing code.
- **Risk cascade** (Network → Risk & resilience): a supplier linked to a site under Network → Supplier risk can be the
  node lost. It shows the suppliers between it and the tier 1 site, the order lines due to be handed over before it is
  back, the sites that receive them and the client. Survival comes only from stock cover on record, with its range in
  the list of order lines. Where cover is not recorded the node is grey and says so; the assumed cover is never used.

## The first screen downloads less, and has a budget (#1044)

The first screen had grown to 1,854 KB. It is now 1,755 KB. Two things had joined it without being shown there: the
supply planning code, pulled in by one small helper that the storage provider uses, and the client portal, which only
a signed-in client user sees. The helper has its own file and the portal loads when it is needed.
`pnpm check:bundle` now fails a build whose first screen is over 1,800 KB, so the next growth shows in its own pull request.

## Test the event family leaf type (#1097)

`tests/logic/eventfamilytest.ts` source-scans `src/kernel/eventfamily.ts`: every named family is described in the security pack and holds a mapped event type, and the leaf stays import-free. Test and note files only; no behaviour change.

## Test the shared lesson-step helpers (#1082)

`tests/logic/lessonstepstest.ts` covers `src/kernel/lessons/steps.ts` directly: only the learner’s own events pass `did`/`done`, `openScreen` names and checks its route, and `question` keeps the right answer among a fixed choice order. Test and note files only; no behaviour change.

## Street tiles follow dark mode (#1060)

Where `MAP_TILES_URL` is set, the street tiles on every flat map now use the dark style and dark icons when the screen is
dark; they always drew light before. Without tiles nothing changes. Tests: `maptilestest`.

## Test the lesson glossary terms together (#1095)

`tests/logic/lessontermstest.ts` covers `src/kernel/lessons/opsterms.ts` and `src/kernel/lessons/processterms.ts` together: terms unique across both lists, plain explanations, aliases that collide with nothing. Test and note files only; no behaviour change.

## Test the worker task pool directly (#1099)

`tests/logic/workpooltest.ts` covers `src/kernel/work/pool.ts` directly: main-thread fallback with no Worker, dispatch and resolve-by-id with a fake worker, and crash fallback that still answers. Test and note files only; no behaviour change.

## Test the projection worker tasks directly (#1085)

`tests/logic/projectiontaskstest.ts` calls `PROJECTION_TASKS` directly and checks each task equals the main-thread projection, with results that survive structuredClone. Test and note files only; no behaviour change.

## Test the practice GST payload drafts directly (#1086)

`tests/logic/gstpayloadtest.ts` covers the sandbox-only practice GST e-way and e-invoice payload drafts (#885) directly: live workspace refused, drafts simulated, party, tax-head and total checks enforced. Test and note files only; no behaviour change and no provider or filing claim.

## Evolution learns customs clearance times (#844)

- A third thing the OS improves by itself: how many hours a shipment takes to clear customs, asked when its arrival is reported. It starts from the plan's hours.
- "At customs now" on the Evolution overview lists shipments waiting for customs, how long each has waited and how long it is expected to take, furthest past the expected time first.
- "Tune customs clearance" works without Claude. On a simulated year it came 6 to 11% closer than the plan on clearances it had not seen; that is simulated freight, not real.
- The approver sees which lanes, modes and client tiers gain or lose.
- The same checks as before: held-out clearances, an untouched final set, an admin's approval, and proof on real deliveries before it runs in Live. It does not change predicted delivery or raise exceptions.

## Steadier browser tests for the live map flows (#1032)

Three tests in `mapflows.spec.ts` failed at random. The clock test allowed 0.8 s for a frame that software drawing
can take longer over; the hover test swept the map blindly for a dot, from seconds to over three minutes depending on
the practice data; the port strike test took any pulsing incident for the strike. Each now waits for, or points at,
the thing it checks. The app is unchanged.

## Academy wrap-ups cover sandbox EDI invoices and GST payload drafts (#1056)

The connectors lesson wrap-up now mentions the synthetic sandbox EDI invoice examples (X12 210 and EDIFACT INVOIC) from #984, and the client-billing wrap-up mentions the illustrative practice GST e-way bill and e-invoice payload drafts from #885. Both are described as practice/sandbox only, with no partner transport, live posting, provider or government filing. No new lesson, step or tour change.

## Academy: a short lesson on Evolution (#1041)

A new Academy track, "Evolution", with one three-minute lesson: what Overview answers, the two tests a new version has to pass, who approves it, and why practice results neither put a version into Live nor roll one back there. It needs no Claude and no simulated year.

## KPI tree and risk graph readable on a phone (#1025)

On a narrow screen each line of the KPI tree (Analytics) shows its value, range and verdict under the measure's name,
so nothing is reached by scrolling sideways. On the risk cascade (Network, Risk & resilience) names no longer cover
each other, in 3D and in the flat view: a name moves up or down a little to find room, and one with no room is left
off the picture. Every node is still in the table under it.

## Database rules for the 18 admin-only events still waiting (#1042)

One migration (`20261222231000_admin_rules_backlog.sql`) adds the 18 event types the page already kept for admins to the
database's admin list, among them awarding a spot leg and the spot limits, which spend money. The types move from
`ADMIN_ONLY_AWAITING_DB` to `ADMIN_ONLY`, which is now empty. The migration is applied by the database session.

## Test the WhatsApp practice parser directly (#1053)

A new logic test imports `src/kernel/whatsapp.ts` directly (the existing WhatsApp test reaches it only through the intake re-export) and covers its parser boundaries: unusable message IDs, empty and overlong text, ignored non-message changes, oversized envelopes, live-workspace refusal and malformed input preparing no drafts. Sandbox/simulated practice data only; no source or live integration changed.

## Test the sample lane boundaries (#1062)

Added `tests/logic/samplelanestest.ts`, a direct logic test for `src/kernel/samplelanes.ts`: unique lane ids, weights summing to 96, sample shippers with lanes open to every client, leg continuity, customs only on ocean and air legs, the five-hour road transit floor, the warehouse dwell, and `km`/`kmBasis` at the same-place and estimated-pair edges. No behaviour change.

## README rows for practice GST payloads and marketplace awards (#1054)

README "What is in it" now has a row for the sandbox GST payload practice drafts (#885, part of #490) and a row for the practice marketplace awards and referral statements (#882, part of #505). Both rows say sandbox only and simulated/practice, with no live provider, filing, payment or award claimed.

## ML bench: a volume range that holds, and a steadier method (#1038, part of #935)

The likely range of a volume forecast is now as wide as past misses say it should be, using only the misses known at
each date, and is given in whole shipments. On 136 practice series over four books it holds 82% of past weeks for the
plain average (76% before) and 84% for the trained model (83% before, with a range a fifth wider), against 80% intended. The
plain average is used unless another way was clearly closer, so a watch no longer switches method on a tiny
difference. Tests: `mlvolumetest`.
A site whose volume jumps still falls outside its range more often until the jump is part of its history; the past
check says so.

## Test the weather sheet boundaries (#1051)

Added `tests/logic/weathersheettest.ts`, a direct logic test for `src/kernel/weathersheet.ts`: missing required columns, a header-only sheet, an explicit end time with no extra day, the blank and unreadable issued-time edges, area-only and partial-area rows, soonest-first ordering, exactly 21 days versus one day over, a backwards window, and the sample rows at the India-time midnight boundary. No behaviour change.

## Test the executive pulse boundaries (#1049)

Added tests/logic/execpulsetest.ts, direct-import boundary tests for src/kernel/execpulse.ts (changeMark, pulseRow, healthRadial, wedgePath), which had no direct tests/logic coverage. No behaviour change. carbonfactors.ts was checked first and skipped: tests/logic/emissionfactors.ts already imports and covers it. Assertions verified locally against the current-main module (all passed, bundled run); CI on the PR is the check of record.

## Test the futures fan boundaries (futuresfan) (#1050)

`src/kernel/futuresfan.ts` had no direct test. Added `tests/logic/futuresfantest.ts` (35 assertions, direct import) covering `standsAtH`, `fanOf`, `dayShares`, `leverSteps`, `fanChange`, `shownPaths`, `fanSpan` and `daysIn` at their boundaries. Test only; no behaviour change. Assertions staged and run against the current-main module before pushing; CI runs the full suite on the PR.

## Test the recovery terms boundaries (#1039)

`tests/logic/recoverytermstest.ts` now imports `recoveryTermsErrors` directly and checks the service-guarantee and volume-tier boundaries, invalid values, an empty tier list, and both errors together. No behaviour change.

## Test the Tally practice file refusals and writing (#1031)

`src/kernel/tally.ts` had a browser spec for the read/write round trip but no direct test in
`tests/logic`. The new `tallytest` covers both directions refusing live use, reading refusing a
DTD, an entity declaration and an oversized file before parsing, writing escaping names and
narration, the simulated-data warning and report names in the envelopes, deemed-positive
following the amount sign, and writing refusing an invalid ledger, an impossible date, a
malformed amount and a voucher with no lines. No behaviour change.

## Twin and Evolution open the same way as every other screen (#1022)

- Stress test, Scenario room, Network change, Network design and the four Evolution screens have the same head as the
  rest of the app. What is simulated or assumed stays in view.
- On a phone, the late-deliveries chart in What if fits its frame, and names on the futures picture are no longer cut off.

## Test the sandbox dynamic-import refusal (#1028)

`src/kernel/sandbox.ts` had no direct test in `tests/logic`. The new `sandboxtest` covers
`usesDynamicImport` spotting `import(...)` however it is spaced, not flagging a static import
or a longer name containing "import", and `runModule` refusing such code before any Worker is
made. Running module code itself needs a browser Worker, so that stays with the browser tests.
No behaviour change.

## Practice EDI carrier invoices (#552)

Intake can run synthetic X12 210 and EDIFACT INVOIC examples against a sandbox shipment. Matched invoices enter Freight audit for review; rejected examples keep a sandbox event with the reason. Nothing is sent to a partner.

## Test the learned settings bounds (#1026)

`src/kernel/config.ts` had no direct test in `tests/logic`. The new `configtest` covers the
default config, `clampRules`/`clampEta`/`clampWeights` keeping every learned value inside its
hard bounds, and `withConfig` restoring the previous config even when a backtest throws.
No behaviour change.

## Marketplace opens the same way as every other screen (#1014)

- Marketplace has the same head as the rest of the app, with the longer explanation behind "How it works".
- Practice referral statements are a table that names the request instead of showing its internal id, and the award and
  provider trust controls line up.

## Test the network panel simulation (#1021)

`src/kernel/panel.ts` — the simulated wider book of business behind the radar — now has a direct logic test
(`tests/logic/paneltest.ts`): the panel echoes its window and never returns more journeys than the window allows,
journey identities are stable across rebuilds and after `resetPanel()`, nothing is reported from the future, and an
empty window returns no ships. No behaviour change.

## CLAUDE.md: which pull requests skip the browser tests (#879)

The Commands section says when CI skips the browser tests and Backend.

## Test the saved views projection (#1018)

`src/kernel/views.ts` had no direct test in `tests/logic`. The new `viewstest` covers ownership,
sorting and trimming, saving the same name again replacing it per page, removal, ignored events,
and `cleanFilter`/`sameFilter` dropping hand-over ids and over-long values. No behaviour change.

## CI: pull requests with only docs or unit tests skip the browser and Backend tests (#879)

When a pull request changes nothing but documentation and `tests/logic`, the browser shards and the Backend job are
skipped; type checks, unit tests and both builds still run, and `main` always runs everything. Test: `appaffectedtest`.

## Test the Academy lesson step helpers (#1015)

`tests/logic/opstepstest.ts` covers `src/kernel/lessons/opsteps.ts`, the shared step helpers behind the
Control tower, Road operations and Ocean and air Academy tracks, which no test imported directly. It checks
that opening a screen or the practice shipment passes only when the learner is really there, that `did`
counts only the learner's own matching events (with its optional extra predicate), and that `pick` reads
the choices a case stored in its facts. No behaviour change.

## Test the page error reporter (#1012)

`src/kernel/errorreport.ts` now has a logic test: nothing is sent before install or without a backend, install builds the errors endpoint and registers the listeners, a report posts only kind, message, build and a sanitised screen, duplicates and empty messages are dropped, messages are truncated, at most five reports go per page load, and a failing fetch never throws. No behaviour change.

## Academy: connectors lesson mentions practice road tracking (#1010)

The connectors lesson wrap now mentions the sandbox road-tracking practice from #864: simulated FASTag toll-crossing and SIM trip-status examples, a consented SIM departure or arrival becoming a simulated milestone only for a uniquely matched sandbox road leg, a toll crossing alone held for review and not evidence of arrival or delivery, and no live provider, key, transport or automatic posting.

## README rows for merged sandbox practice slices (#1008)

The README "What is in it" tables now list the three sandbox practice slices that merged without a row: WhatsApp intake practice (#967, part of #22), road tracking practice with invented FASTag and SIM samples (#864, part of #558), and marketplace trust and ratings practice (#889, part of #506). Each row says sandbox/simulated/practice, what a person still reviews, and what live work remains on the parent issue. No code or behaviour change.

## Status-page script: --help is safe and a typo fails (#1006)

`scripts/status-page.mjs` now checks its arguments before reading or writing: `--help`/`-h` prints the usage and
exits 0, an unknown option or the wrong number of arguments exits 2 naming the problem, and the three positional
arguments keep their meaning and output. `statuspagetest` covers help, a misspelt option and an extra argument.

## Practice GST payload drafts (#490, part)

The sources seam can build illustrative e-way bill and e-invoice JSON from simulated shipment and approved invoice data, with explicit party and goods details. The limited checks identify missing or inconsistent fields; they do not establish government or provider acceptance. No provider is connected and nothing is filed.

## Practice marketplace awards and fee statements (#505, part)

In the sandbox, a practice quote can be awarded and an estimated referral fee and GST statement can be approved by a person. The statement is visible only to a simulated 4PL team; no payment is collected or held. Real awards, platform fee controls and tax details remain unconnected.

## ML bench: keep a question running as a watch (#937, part of #935)

Published artifact version: `1797958786-02eb` (with everything on main at `b6433a88`). A result on the ML bench can be kept as a watch. Each time the bench opens, every watch is worked out again on that
day's data and says what is new since it was last marked as seen: shipments newly at high risk, invoices newly standing
out, or a changed forecast and how the finished weeks turned out. It uses the trained model only where the past check
supports it, otherwise the simple rule, and is not offered when neither beats picking at random. Watches are personal,
at most 6, and run only while the app is open; nobody is alerted. The log holds the question, its score and what it
said, never the model. Tests: `mlwatchtest`, `mlbench.spec.ts`.

## Offline photo suggestion goldens (#413)

A synthetic stand-in reply exercises the photo suggestion gateway, its response grader and the no-suggestion rule fallback. This does not test image recognition or call a live model.

## Security summary script: --help is safe and a typo fails (#997)

`scripts/security-summary.mjs` now checks its arguments before any check runs: `--help` prints the usage and exits without starting an audit, and an unknown option such as a typo of `--backend` fails naming it instead of silently skipping the row-level security tests. A new logic test covers the refusals without running the real checks. No check, output or exit code for a valid run changes.

## Offline draft and tender goldens (#413)

Synthetic cases grade tender highlights against rule-ranked facts and playbook rewrites against rule wording, using stand-in replies and the existing fallbacks. No live model is called.

## Publish-plan script: --help is safe and a typo fails (#1003)

`scripts/publish-plan.mjs` now checks its arguments before reading the folder or the current-paths file: `--help`/`-h` prints the usage and exits 0, while an unknown option (including a `--currnet` typo), an extra positional argument, a repeated `--current`, or `--current` without its file fails with exit 2 naming the problem. Valid runs and the plan output are unchanged, and `publishplantest` covers the refusals.

## Analytics: Clients, Carbon and Explore screens open the same way (#1000)

- The last Analytics screens open with the same head as the rest of the app. Emissions says the estimated total, and Data
  quality says how many carriers send poor data.
- Emissions, Explore and Explain now say when their figures are practice data.

## Offline news grouping goldens (#413)

A synthetic news-grouping case exercises the AI gateway with a stand-in and the rule fallback. A code grader rejects invented report IDs; the checked result keeps only supplied reports. No live model is called.

## Analytics: Planning and Cost screens open the same way (#992)

- The fourteen Planning and Cost screens in Analytics open with the same head as the rest of the app. Longer
  explanations are behind "How it works"; notes on estimates, practice data and what clients never see stay in view.
- Supply planning no longer spills out of its frame on a phone: names on the gap picture stay inside it.

## Status email instruction guard (#818)

The rule reader accepts ordinary dated delivery reports headed “Status update” while continuing to refuse tested instructions to mark a delivery. A synthetic golden exercises both the rule reader and the AI gateway with a stand-in; no live model is called.

## Academy: spot-load lesson mentions practice marketplace trust (#986)

The spot-load lesson wrap now mentions the sandbox Marketplace practice trust view from #889: simulated verification and on-time ratings from completed practice shipments, with counts and ranges, an expired sample document check hiding the practice listing, and no verification of actual GSTINs or documents and no live provider.

## Offline shipping document goldens (#413)

Synthetic document cases grade the AI reader and the AI check beside rule-read fields, alongside rule fallbacks. Fabricated weights are dropped and unsupported corrections stay unsure. No live model is called.

## Offline reader goldens (#413)

The offline bench grades synthetic status extraction and scenario readings, including exact nested JSON fields, and checks both the stand-in gateway and rule fallbacks. No live model is called.

## Academy: driver proof lesson mentions sample driver photos (#991)

The “Proof of delivery from the driver” lesson wrap-up now explains the sandbox sample driver photos from #954: on a practice shipment with no driver capture, simulated drawn pickup and delivery pictures can be attached, labelled simulated and not from a real driver, so the side-by-side view and damage decision can be practised without recording a milestone. No new lesson or tour step.

## Analytics: Overview and Performance screens open the same way (#983)

- The fourteen Overview and Performance screens in Analytics open with the same head as the rest of the app. Where there
  is a result, the heading says it: how many measures declined, how many targets are unlikely to be met, how many ways to save.
- Process map shows the map first; the list of processes moved below it.
- My board: the question box takes the full width on a phone.

## Offline contract reader goldens (#413)

Synthetic freight and client contract cases exercise both AI gateway readers, code graders and rule fallbacks; invented model values are set aside. No live model is called.

## Intake: every screen opens the same way (#977)

- The five Intake screens open with the same head as the rest of the app. The inbox says how many items wait for review.
- The line saying that nothing reaches the event log until someone posts it (or, for spreadsheets, that nothing is
  written until you confirm) now shows on phones too.
- Read email starts with reading an email; the practice WhatsApp messages moved to the end of the screen.

## Test the prepare-duckdb script (#980)

`tests/logic/prepareduckdbtest.ts` runs a copy of `scripts/prepare-duckdb.mjs` in temporary folders: with no
`@duckdb/duckdb-wasm` installed it skips and exits 0 writing nothing, and with a fake installed package it gzips
the engine into `vendor/duckdb/` (round-tripping to the original bytes), copies the worker script, keeps a gzip
newer than the engine, and re-gzips a newer engine. No script, workflow or package change.

## ML bench: which carrier invoices look unusual (#939, part of #935)

A third question on Analytics → ML bench: carrier invoices that do not look like others from the same carrier on the
same lane, with what stands out in plain words and what the freight audit said. An isolation forest
(`ml-isolation-forest`, MIT) is tried beside ranking by how far the bill is above its peers, and is used only
when it puts clearly more invoices with something found at the top. The method never sees what the audit found; the past check uses it as
the answer. On four practice books the simple way won: something was found on 155 of the 229 it ranked highest, against
109 for the forest and 21% of all invoices. Unusual is not wrong: nothing is held, disputed or approved from the list.
Tests: `mlinvoicetest`, `mlbench.spec.ts`.

## Intake tour mentions practice WhatsApp intake (#978)

The existing Intake tour step now says that “Practice WhatsApp intake” stages simulated text messages only, with no WhatsApp connection or webhook, that every candidate stays unchecked for a person to review, and that a delivery message is not proof of delivery. No new tour step or behaviour.

## Network and Client updates: every screen opens the same way (#969)

- The Network screens other than the two maps now open with the same head as the rest of the app: a heading that says
  what is there, a short description with "How it works" behind it, and the practice-data note.
- Client updates keep their client picker at the top, and now share the app's margins, heading sizes and practice note.
- Risk & resilience: names on the risk cascade stay inside the picture on a phone, in the 3D and the flat view, and the
  summary says "1 review" rather than "1 reviews".
- Docks: the Book and Move buttons line up with their rows. Warehouse twin: the setup buttons stack cleanly on a phone.

## Note-files check: command line refusals are tested (#974)

`tests/logic/notefilestest.ts` now also covers the command line of `scripts/check-note-files.mjs` beyond the passing paths: `--help` prints the usage and passes, an unknown option fails naming it, and `--issue` without a positive number fails naming that. When the check is wired into CI, a typo in the workflow cannot look like a pass. No script or workflow change.

## Test the check runner command line (#970)

`tests/logic/checkscripttest.ts` covers `scripts/check.mjs` on the paths that run nothing: with no argument it
lists the headless checks in `tests/logic` (names without the `.ts` ending) and exits 0, and an unknown name —
including a real check named with its `.ts` ending — fails naming it. No script, workflow or package change.

## More offline AI golden cases (#413)

Extend the offline bench to weekly digests and incident briefs, with synthetic cases, code graders, a stand-in gateway and the digest rule fallback. No live model is called.

## Practice marketplace trust (#506, part)

The sandbox can simulate provider verification and link a completed practice shipment to a practice award. Current practice listings show the on-time count and range; lapsed checks hide them. No real provider, identity or document is verified.

## Orders: every screen opens the same way (#959)

- Sixteen of the seventeen Orders screens open with a headline that says where things stand, such as orders waiting for a load, loads clients could share or items running short of stock, with a line under it and its actions beside it. Marketplace follows once its open changes have landed.
- Longer explanations are behind "How it works". Notes about simulated data, estimates and what a person approves stay in view.
- Everything starts at the same distance from the edge, and sections use one heading size.

## Road tracking practice samples (#558, part)

The sources seam offers simulated FASTag toll-crossing and SIM trip-status examples. Explicit SIM departure or arrival reports can become sandbox milestones when consent and the planned leg match; toll crossings stay for review. No live feed or posting is added.

## Test the check-bundle command line (#966)

`tests/logic/checkbundletest.ts` runs `scripts/check-bundle.mjs` on temporary folders: a minimal publishable folder passes, and broken folders fail naming the problem — missing index, unserved extension, `_`/`.` names, missing vendored file, absolute or missing reference, missing hashed chunk, and a script from an outside host. No script, workflow or publishing change.

## Test the security headers script (#962)

A logic test now covers `scripts/security-headers.mjs`: which origins the Content-Security-Policy names, that the policy stays enforced, and the hardening, permissions and no-cache headers in the `_headers` file.

## Practice WhatsApp intake (#22, part)

A simulated WhatsApp Business text envelope can be read by rules, optionally checked with AI, and sent to the existing intake inbox with every candidate unchecked. Unsupported media and status receipts are not turned into milestones. No WhatsApp provider or webhook is connected.

## Sample driver photos in the sandbox, and a browser test for them (#954)

On a practice shipment in the sandbox, "Attach sample driver photos (simulated)" under "Proof of delivery from the driver" puts a drawn pickup and delivery photo on one leg, so a trainer can show the side-by-side photos, the damage suggestion and decision, and a claim's photo evidence without a driver link. The captures are ordinary `POD_CAPTURED` events from source `sim` with paths under `sample/`, signed by a sample sender and receiver named as simulated, and record no pickup or delivery time. The button and the command exist only in the sandbox and never for a live shipment; live photos work as before. With Claude, a sample photo is sent as a PNG for a suggestion; without it, the screen says no suggestion is made. Tests: `samplephotostest` and `tests/browser/driverphotos.spec.ts`.

## Bundle host lists are tested (#921)

A logic test now covers the two outside-host lists the artifact bundle check uses: the hosts the page may
load from and the link-only hosts it skips. Both lists must stay plain lowercase hostnames with no
duplicates and no overlap, so an entry written with a scheme or a capital letter cannot silently stop
matching. The link-only list is also declared for TypeScript importers, which it was not before. No host
was added or removed.

## ML bench: how many shipments to expect (#938, part of #935)

A second question on Analytics → ML bench: shipments a week for the 4 weeks after this one, on a lane, for a client or
into a site, with a likely range and what is already booked. AutoETS (`@bsull/augurs`, MIT or Apache-2.0) is tried
beside the average of the last 8 weeks and, with enough history, the same week last year; the one that was closest on
past weeks is used, and the screen says when the trained model is no better. On three practice books it was not: an
average miss of 1.75 shipments a week against 1.76 over 102 lanes, clients and sites. Weeks are counted as the lane
forecast counts them. Tests: `mlvolumetest`, `mlbench.spec.ts`.

## Test the status page command line (#957)

- Test: `tests/logic/statuspagetest.ts` covers `scripts/status-page.mjs` — monthly check files only, incidents, `index.html` and `availability.json` output, missing inputs, and usage failure. No script change.

## Audit: every screen opens the same way (#955)

- Each of the fourteen Audit screens opens with a headline that says where things stand, such as invoices to review, the amount to pay carriers or the demurrage building up, with a line under it and its actions beside it.
- Longer explanations are behind "How it works". Notes about simulated data and estimates stay in view.
- Everything starts at the same distance from the edge, sections use one heading size, and large rupee figures fit their boxes on a phone.

## Academy: driver proof lesson mentions pickup photos (#945)

- Academy: the "Proof of delivery from the driver" lesson wrap-up now covers pickup photos through the driver link (#827, merged in #866) — a pickup link for a leg whose first milestone is the pickup, the photo of the goods as collected with the handing-over name and signature, and pickup and delivery photos side by side, either judged for damage. No new lesson or step (#945).

## Academy: supply lesson mentions the supplier reply link (#949)

- Academy: the supply planning lesson wrap-up now covers the supplier reply link (#760, merged in #805) — a link showing a supplier only what is asked of it, no customer, cost or margin, expiring or withdrawn, with the standalone practice app keeping team-recorded replies. No new lesson or step (#949).

## Test the publish-plan command line (#951)

- Test: the publish-plan command line (#951) — folder walk, `--current` stale-file list, batch sizes and the oversize-file refusal, run against a temporary folder. No script change.

## Test the preview marker script (#943)

- Tests: `tests/logic/markpreviewtest.ts` covers `scripts/mark-preview.mjs` — marker tag placement, label escaping, commit truncation, refusing an already-marked page, the no-head fallback and usage failure (#943). No script change.

## Test the artifact server stays under its base path (#932)

A logic test starts `scripts/serve-artifact.mjs` on a temporary folder and checks the index and nested files serve under `/app/` with the right content type and no-store header, while paths outside the base, traversal outside the folder, and missing files are refused. No server behaviour change.

## Sim and data: find your way down the page (#946, part of #826)

- A list of the page's sections goes to each one and marks where you are; on a phone it is a drop-down. It is still one page.
- Settings that belong together sit together (rules and limits, team and connections, carriers and standards), and the empty grey block is gone.
- The simulator, storage and role explanations show a line or two, with the rest behind "How it works".

## Shipper sign-up and plans (#495, first slice)

Standalone: "Start a free workspace" on the sign-in page emails a link; once the address is confirmed the person names the company and `start_shipper_team` makes a new shipper team with them as admin, on the Free plan. Plans are events (`TEAM_PLAN_SET`, admin-only) with limits defined once in `kernel/plans.ts` (Free 25 shipments a month, one invoice audit import, one person; Starter 150 and 3; Growth 1,000 and 10), checked when a live shipment is created, an audit import is made or a person is invited, with a plain message. Sim & data → Plan shows the plan and what is used. No plan means no limits (4PL teams unchanged); practice has none. Migration `20261222120000_shipper_signup_plans.sql` (not applied); sign-up stays closed until the owner turns on Supabase Auth sign-up and sets `signup_settings.open`. The 30-day purge of empty teams is a follow-up.

## ML bench: predict which shipments will be late (#936, part of #935)

Analytics → ML bench is a guided bench for people who are not data scientists: pick the question, look at the data,
train, read the result in plain words with what drives it, and check it against the past. The first question is late
shipment risk, up to 1, 3 or 7 days before delivery is due, for all shipments or one client or mode. It trains a random
forest (`ml-random-forest`, MIT) in the background on this computer and tests it on the newest 30% of shipments, beside
ranking them by the delay already showing; when the model is not clearly better the screen says so.
On six practice books, up to a week ahead, it was level: 123 of the 141 ranked riskiest were late, against 122 by the simple rule. Practice data is
labelled as simulated, with a button to add six months of it. Separate from Evolution: it changes no other figure.
Tests: `mlrisktest`, `mlbench.spec.ts`.

## Ops room and Radar open with their answer (#933, part of #826)

- **Ops room:** the headline says what waits (a plan to decide, or an incident with no plan yet). The incidents take the width, with the autonomy level and its limits beside them; the three columns appear only while the room works or a plan is open, and "All incidents" goes back.
- **Earned autonomy** shows its two bars, with the long explanation behind "How it works". No limit, approval or budget changed.
- **Radar:** the headline says how many disruptions there are and how many of our shipments are heading in, with what it listens to beside it.

## Database rule for parcel rate sheets (#701)

Publishing a parcel rate sheet (`PARCEL_SERVICE_PUBLISHED`, #698) is now admin-only in the team database as well as on the page: the migration `20261222090000_parcel_admin_rule.sql` adds it to the admin event types, and it moves from the list awaiting a database rule to the admin-only list.

## Vendored reader and model files are tested (#930)

A logic test now covers the manifest that copies the document readers and search-by-meaning files into the
artifact folder. Destinations must be unique and stay under `vendor/`, sources must be relative, pinned
hashes must be full SHA-256 values, and each vendored group must ship its licence or notice. No vendored
file was added or removed.

## One style for tabs (#922, part of #826)

- Twin, Intake, Network and Client updates show their tabs in the same row and the same look as the rest of the app. They were drawn four different ways.
- On a phone the tabs are one drop-down, not several wrapped lines.
- Client updates opens with a heading, with the client beside it.
- On a phone, tours, lessons and the Processes tab open the right tab again: they looked for a button that had become a drop-down.

## Badly formatted change notes fail their own pull request (#927)

The unit tests now check every file in `docs/changes/` and `docs/status.d/`, so a note in the wrong format fails the pull request that adds it instead of stopping the next publish. `collect-changes.mjs --help` prints its usage, and an unknown option is refused; neither changes a file.

## The Processes hub, easier to read (#893, part of #826)

- **One row per process**, not a card full of text: its name, one short line, its health, and its stages drawn as a line with a mark for each (done, look here first, holds work, empty). The number in each stage leads its unit.
- **Overdue and waiting are signs with a count**, with a key at the top; the words are read out and shown on hover.
- **The reading is behind "How it works"**: what the process does, the framework it follows and why, and its terms. "Learn it" opens the lessons as before.
- **"Needs a person"** shows only the processes with something overdue or waiting.
- **"See it flow"** (#835) sits beside them and opens the live flow across the full width of the row.

## Test for the status page figures (#925)

`tests/logic/statuslibtest.ts` now covers `scripts/status-lib.mjs`, which turns the Monitor workflow's check lines and the incident issues into the public status page: malformed lines are skipped, a forced-failure test check does not count as an outage, a skipped check counts neither way, stale checks read as unknown rather than up, and incident notes come only from the Monitor bot with run links stripped and text escaped. The script itself is unchanged.

## Pickup photos through the driver link (#827, #187 part 2b)

A contributor can now make a pickup link as well as a delivery link for a live shipment, for a leg whose first milestone is the pickup. The driver's page (`pod.html`) asks for a photo of the goods as collected and the name and signature of the person handing over, and keeps the same offline queue. The `pod` function records the pickup actual only through the shared matching rule (rule 7), keeps the capture as `POD_CAPTURED` with `stage: 'pickup'`, and writes no `POD_UPLOADED` or proof flag, because a pickup photo is not proof of delivery. The shipment shows each leg's pickup and delivery photos side by side. Either photo can be judged for damage, with or without Claude's suggestion (#828). A damage claim's evidence lists the pickup photos from that leg and the legs before it, next to the delivery photos. A dispute pack's proof of delivery ignores pickup photos. The migration `20261222130000_pickup_photos.sql` adds `pod_links.stage` and remakes `create_pod_link` with a `stage` parameter. The Claude artifact still makes no driver links. Tests: `pickupphotostest`, `podlinktest`, the pickup page in `podoffline.spec.ts`, and `tests/backend/pod.test.ts` and `podlink.test.ts`.

## Supplier commitment portal (#760, 2026-12-22, agent team)

Standalone with a team database: in Analytics → Supply planning, pick a supplier under Supplier commitments and make a link for it (contributors and admins; it is shown once and sent by the team). The supplier opens `supplier-plan.html` with no account and sees only the quantities the plan asks of it, by SKU, site and period, with no customer, demand, cost or other supplier. It confirms each or proposes another quantity with a reason; the replies land as `SUPPLY_COMMITMENT_SET` with `via: 'portal'` and actor `supplier:<name>`, and move the plan like a reply the team records. A portal reply counts only when that supplier gave it. A new link for the same supplier and cycle withdraws the old one; links close after 14 days or 50 answers. Migration `20261222110000_supplier_commitment_portal.sql`, not applied yet; the artifact has no portal and the team keeps recording replies there.

## A check that a pull request carries both note files (#914)

`scripts/check-note-files.mjs` takes a pull request's changed paths (as arguments or on stdin, with an optional `--issue <n>`) and fails when the matched `docs/changes/<issue>-<slug>.md` and `docs/status.d/<issue>-<slug>.md` pair from #829 is missing or mismatched, or when `docs/CHANGELOG.md` or `docs/STATUS.md` is edited directly. `tests/logic/notefilestest.ts` covers the rules and the command line. Script and unit test only: wiring it into CI is left for the code session / owner, as #830 left the optional warning out and Muse cannot push workflow files.

## The last print-only browser walk-throughs, ported or retired (#905)

The sixteen `tests/browser/smoke*.py` scripts are gone. Four new Playwright specs assert what they walked through:
`intake.spec.ts` (a sample carrier file posted, a carrier email read with its planted instruction, an unknown layout
taught, and j/Enter opening a shipment), `twin.spec.ts` (a what-if preset and scoring the twin), `evolution.spec.ts`
(the early-warning rule rewritten and waiting for approval, the autonomous switch, a written view pinned and
unpinned) and `story.spec.ts` (the ten-step story with its actions: strike, radar finds it, plan approved, strike
ended; then radar warnings in Exceptions, the radar's score and the globe replay). The rest were already covered:
`routes`, `paths` (smoke, smoke2), `loading`, `consolidation`, `carriers` (smoke4), `disputepack`, `guide`
(smoke5), `explore`, `emissions`, `carbonpath`, `billing` (smoke6, smoke13), `demo` and `fit` (smoke22). smoke14's
carbon-price ranking and smoke10's frame-rate print were not ported.

## Shared store: big batches split to fit, and compaction that keeps what others write (#918)

A batch of events too big for one shared-store document (256 KB) used to be refused and lost; the kernel now writes it
as parts that each fit (`fitDoc` in `kernel/compaction.ts`), the same parts on a repeat. Compaction no longer deletes
a document that also holds another shipment's events: such a document waits until every shipment in it can be
archived. It adds to an existing archive document instead of replacing it (and leaves one holding the other
workspace's events alone), and at the next run folds in events written for an archived shipment while it was being
compacted, which until then stayed in the log where no screen showed them. `tests/logic/sharedwriterstest.ts` shows
each risk before the fix and the fix with two browsers. Still open: two admins compacting the same shipment at the same
moment from different snapshots, and an archive document over 256 KB (that shipment stays in the log).

## Live network flows on the maps (#833)

Published artifact version: `1797946297-b6a3` (with #834, #835, #826 and the rest of main at `b26cfbaf`). Network → Lanes map has a **Live flows** switch: each tracked shipment is drawn as a moving trail along its real route (sea lanes through the straits, air arcs, road legs on the road network where routed), with a time slider that replays the last 7 days and plays on 3 days ahead. Positions come from the same milestone times as the globe (actual, else the carrier's estimate, else the plan moved by the predicted delay, at an even pace along a leg); after the workspace clock every position is expected, an estimate, drawn hollow and said in words. Colour by mode or by status (late by its SLA, touched by a radar incident, on time). Radar incidents pulse where they sit and the shipments they touch are ringed. A 3D switch tilts the map and raises hexagons (H3, about 365 km across, the --q single-hue ramp) by shipments at the chosen time or open exceptions now. Hover a trail for the shipment, click to open it; the side panel lists the same shipments and incidents in words (on a phone the controls move there too, clear of the map) and a summary line counts moving and waiting by mode, so the picture has a keyboard and screen-reader equivalent. A planned trip (Orders → Trips → Show on a map → Play the trip) plays the truck along its routed legs on the plan's times, called planned throughout.

Drawn on the GPU with deck.gl 9.4 (9.4.2) over MapLibre (its own canvas, so it can use **WebGPU** where the browser offers an adapter, else WebGL2); with neither, or if the GPU drawing fails, the same trails, positions and incidents are drawn on a 2D canvas, over a bundled coastline when MapLibre itself cannot start. Reduced motion: no animation, a still frame the slider moves. deck.gl and the trails are one lazy file (about 980 KB) fetched only when the switch is turned on; nothing is fetched from outside the app. Data shaping in `kernel/flows.ts` (`flowstest`); browser checks in `mapflows.spec.ts` (GPU, 2D fallback, reduced motion, trip) and `mapflowsgpu.spec.ts` (WebGPU, with SwiftShader's Vulkan). The Network tour's lanes map step now introduces it.

## Evolution: two limits on Live (#908)

- A version proven only on simulated or practice deliveries no longer runs in Live. It must also pass the held-out test and the final check on the team's own deliveries, and "Test on real deliveries" does both. It needs about 60 real deliveries; with fewer, Live keeps the version it has.
- A version already running in Live without that proof stops, and the last one with proof, or the built-in one, runs instead.
- Practice shipments can no longer roll back a version running in Live. A person still can, from either workspace.
- The live check and a rollback now go by the version that was replaced, not the one a version was built on: the two workspaces can run different versions.
- A rollback in Live never brings in a version that was proven only on simulated data.
- After a switch of workspace, the other one's deliveries are no longer used as this one's history.

## Test for the build-secret scanner (#917)

`tests/logic/buildsecretstest.ts` now covers `findSecrets` in `scripts/check-build-secrets.mjs`: clean text and the publishable anon key pass, a service-role JWT and each provider token pattern are flagged by label only, and short lookalikes are ignored. Every fake credential is assembled from parts at runtime, so no credential-shaped literal is written in the repo. The scanner itself is unchanged.

## Street detail on the live map (#850, part of #845)

Where the build carries `MAP_TILES_URL`, Network → Map zooms to street level, opens a picked site at its streets, and
says whether the streets are drawn, loading or could not be read. Without it nothing changes and no map service is
contacted. Test: `livemap.spec`.

## Browser test checks the POD lesson wrap renders (#912)

The road lesson "Proof of delivery from the driver" already had a browser test that completes it, but nothing
checked its wrap text. The test now also checks the completion panel shows the damage-suggestion sentences added
in #897: Claude's suggestion only pre-fills the note, and only a person pressing "Damage seen" or "No damage"
decides. Test only; no lesson, tour or UI change.

## Practice-shipper lesson: sample orders and hidden 4PL records (#899)

The Academy lesson "The practice shipper: three plants and its own carriers"
now says sample orders made while practising as a shipper are the plants'
orders (Halden items, `PO-HAL-` references), and that 4PL sample records are
hidden, not deleted, while practising as a shipper and come back on switching
back (#831). No new lesson or step; counts unchanged.

## Visuals: processes in motion, executive pulse and a control room (#835)

- **Processes in motion.** Each live process card has “See it flow”: its stages as a live flow of dots, one dot per item the hub counts (or a stated number of items past 48 in a stage, the same scale in every stage), piled where work sits, overdue items glowing red and items waiting on a decision amber; dots on the joins show which way work goes, not how fast. Each stage is a button that opens where it is worked; “Show as a table” has the same facts. `kernel/processflow.ts` shapes the hub's own counts (nothing counted twice); `ui/viz/particles.ts` draws with WebGPU, else WebGL 2, else 2D canvas (no library), in the design tokens, one still frame with reduced motion, paused off screen. Loaded only when a flow is opened.
- **Executive pulse.** The Executive home opens with a pulse: each headline measure as a band (the last 28 days and the 28 days before, each with its likely range, in the two series colours) with an arrow only where `change()` called the change real, and a radial view of process health (one wedge per live process, longer where more is overdue or waiting, an item that is both counted once; click to open Processes). `HeadlineFigure` gains `num` (the measure's own cells for both windows) and `change.delta`; `kernel/execpulse.ts` only places them. The home and the hub now read the same facts (`ui/useProcessFacts.ts`).
- **Control room.** A full-screen wall display of the control tower, opened from the Tower (“Open the control room”) or the command palette: the Globe's own 3D scene (a flat 2D map where WebGL does not start, or with `?drawing=2d`), large counts (open exceptions, past the clock, high or critical, radar warnings, decisions waiting), radar warnings, the hub's decisions waiting and a ticker of open exceptions, worst first, that can be paused and stands still with reduced motion. Live: it follows the kernel as events arrive. Full screen button; Esc returns. `kernel/controlroom.ts` shapes it from `isBreached` and the hub's counts.
- Tour steps on the Tower and Processes tours. Tests: `processvisualstest`, `processvisuals.spec`.

## Lane measures and a look ahead on the live map (#849, part of #845)

Network → Map can colour its lanes by the globe's measures (delay, on time, exceptions, cost, emissions) over the last 90
days, with a worst-first list that opens each lane's shipments. Cost follows the globe's rule for who sees it. A slider
moves the map up to seven days ahead: shipments are placed where their milestones and today's delay expect them, and
every figure is marked as expected. Weather warnings are drawn only on the days they hold. On a phone the map keeps a useful height and the screen scrolls. Tests: `livemaptest`, `livemap.spec`.

## Shorter introductions (#892, part of #826)

The introductions on 27 screens and panels in Orders, Audit, Analytics, Network and Clients now show one to three lines, with the rest behind "How it works".
Estimates, assumptions, sandbox notes, tax caveats and what a person has to approve stay in view. Nothing was removed.

## Several people writing to the shared artifact store at once (#906)

A new test (`tests/logic/sharedwriterstest.ts`) runs two browsers, each its own provider over a stand-in for the
artifact's shared database (whole-document `set`, last writer wins), with interleaved writes: different documents,
the same events written by both, one batch document raced in both orders, the live workspace, and batches just under
and over 256 KB. No event is lost or doubled and both browsers project the same, with one exception it found:
posting a staging item stored each shipment's rows under a key made from the item and shipment, so two people posting
the same item with different rows ticked kept only the later one's rows. Posting now keys each batch by its own event
ids (`postingDocs` in `kernel/intake.ts`), like every other batch, so both are kept and a repeat is still harmless.
A batch over 256 KB is refused by the store and the write queue reports it; nothing stores part of one.

## Evolution opens with its answer (#839)

- The first thing on the screen is a sentence: how far off arrival predictions are, whether that is really closer than the version the OS came with, and what waits for a decision. It uses real deliveries when there are enough, and says so when it is a simulated world.
- A list shows every version that went live: who approved it, what it replaced, what it promised in tests and what it delivered.
- Four tabs, one list on a phone: Overview, Versions, Test data, Strategy.
- The number on the Evolution icon no longer counts versions that failed the final check, which nobody can approve.

## Academy wrap-ups for practice slices (#907)

Lesson wrap-ups now cover the sandbox-only simulated Tally XML practice interchange (#852), the simulated EDI status examples (#821) and a saved IBP scenario’s volume carried into Plan in money as estimated ranges (#876, margin internal). Text only: no new lesson or step, and no tour change.

## One arrow for what folds and what opens a menu (#903, part of #826)

- Rows, sections and menus that open now show the same drawn arrow, in place of typed ones that changed size with the font.

## Evolution: versions run in shadow, and the live check never closes (#843)

- An arrival predictor that passed the held-out test now predicts the shipments under way without being used. Each prediction is recorded before the outcome is known, next to the live version's, and scored a week after the planned arrival, when nearly all are in, so the early ones do not decide. The approver sees the result beside the tests.
- The live version used to be checked once, at 6 deliveries, and never again. It is now looked at again from 30 deliveries and every 20 more, on the latest 200, and rolled back when it is more than 2% worse than the version it was built on and that is 99.9% sure. In the sandbox a decline is shown but nothing is rolled back at these later looks, because Live uses the same version.
- In a simulation of fifty looks in a row, a version exactly as good as its parent was rolled back 4% of the time, and one 10% worse always was, after about 80 deliveries.
- Both run only while someone has the app open. The shadow run covers arrival predictors, not warning rules yet.

## Disruptions and weather on the live map (#848, part of #845)

Network → Map now rings the places where the radar flags a delay and draws the weather warnings that touch our lanes or
shipments. Both are listed above the shipments, measured delay and forecast weather apart and never added; picking one
shows the shipments heading in and when each is expected, with the way to the Radar. Warnings that touch nothing of ours
are counted, not drawn. Tests: `livemaptest`, `livemap.spec`.

## Network design: the proof stays on screen (#879)

On Twin → Network design, "Prove the cheapest layout" showed its answer for a few seconds and then lost it, because every shipment
event rebuilt the problem. The proof and the figures beside it now stay, with the time of the shipments they use,
until a setting changes or it is proven again. This was also the cause of the flaky `optimise.spec`, which now
checks it.

## CI: the test browser comes from a cache (#879)

The CI and Security jobs that need a browser no longer install system packages for it: a slow package mirror once held
one job for 19 minutes. Playwright's Chromium is cached by version (`.github/actions/browser`).

## Client forecast proposals (#733, planner slice)

Analytics → Demand planning gains client forecast proposals: a client's comment on its own consensus forecast, with the figure it proposes, waits as a proposal that changes nothing until a planner accepts or declines it. Only an accepted proposal becomes a change to the draft consensus plan, with the client named as its source; a proposal naming another client's series is refused, and a final plan cannot be changed by an acceptance. Until the client portal write path lands, the team records a client's comment on its behalf, as it records a supplier's reply. The Academy demand lesson and the Analytics tour step cover it. Copying consensus lines into the client portal copy, the client-writable database rule and the portal panel remain with the code session on #733; no migration in this slice.

## README rows for merged practice slices (#894)

README 'What is in it' gains rows for the merged Codex slices that landed without them: Tally XML practice import and export (#852, simulated, sandbox only), IBP scenario volume carried into the plan in money (#876), and EDI practice status examples (#821, simulated, sandbox only). Rows for #864, #882, #889 and #885 were not added: those pull requests had not merged when this was pushed.

## A site on the live map (#847, part of #845)

Pressing a site on Network → Map opens what waits there and what arrives in the next 48 hours, from the carrier's
estimate or the plan plus the delay known now. It also shows today's dock slots taken where docks are set up ("not
known" where they are not), and at ports, airports and road ends the delay the radar measures against that place's own
normal. Sites on a lane in use stay on the map with nothing waiting. On a phone, picking a group of
sites now zooms to them, and a marker out of view can no longer be reached by keyboard and push the others off their
places. Tests: `livemaptest`, `livemap.spec`.

## Academy: proof-of-delivery lesson mentions Claude's damage suggestion (#897)

The road lesson "Proof of delivery from the driver" now says what happens in live work under a driver photo: Claude can be asked for a damage suggestion (a likely yes or no, a confidence and a short reason), it only pre-fills the note, and only a person's "Damage seen" or "No damage" decides or raises the damage exception. With no Claude, or AI off for a client, there is no suggestion. This covers the merged #828 slice; no new lesson or step, so lesson and tour counts do not change.

## Evolution shows where it goes wrong, and can be aimed there (#841)

- A new panel names the groups the live version gets most wrong, by mode, lane, carrier and stage of the journey, for arrival times and for early warnings, with the biggest loss first.
- "Work on this" asks Claude for versions aimed at that group. Or say in your own words what should get better.
- The panel and the examples sent to Claude come from the learning share only. An aimed version is still tested on every shipment, by the same checks.
- Each aimed version keeps what it was asked for. When Claude cannot be reached, the built-in search runs instead and says it cannot be aimed.

## Views in groups: Analytics, Audit and Orders (#891, part of #826)

- On a window 1280 px or wider, the views of Analytics (39), Audit and Orders are a list down the side, in named groups (Overview, Performance, Planning, Cost and so on), instead of up to three rows of tabs over the screen. Every view is still one click away.
- Between 768 and 1280 px they stay a row, in the same order; on a phone the drop-down shows the same groups.
- What a path keeps behind "More" is unchanged.

## IBP monthly cycle tour step (#775)

The Analytics tour gains an IBP cycle and sign-off step — five owned stages with due dates, demand and supply
scenarios beside the consensus line, the named approver's sign-off, and last cycle's actuals beside the earlier
estimate — offering the monthly-cycle Academy lesson and pointing to the Processes card; sandbox cycles are
labelled simulated. Tenders, spend and cost to serve fold into one step, so the tour stays at eight steps. The
Processes hub sign-off stage and IBP track lesson already landed with #716/#798 and are not duplicated; #770
(Quality/CAPA tour and card) likewise landed earlier.

## BACKLOG lanes table: note files, not CHANGELOG/STATUS edits (#887)

`docs/BACKLOG.md`'s lanes table now says changelog and STATUS notes are one file per pull request in
`docs/changes/` and `docs/status.d/` (#829), folded into `docs/CHANGELOG.md` and `docs/STATUS.md` at publish
time and never edited in a pull request. Docs only.

## Network → Map is a live map (#846, part of #845)

The sketch on Network → Map is now a map: every open shipment on the shared basemap, moving ones as dots (a GPS ping up
to 12 hours old on road legs, otherwise an estimate from milestones, on the line drawn), waiting ones counted at their
site. The headline's figures add up to every open shipment, with those not started or not yet reported delivered named.
Filters by state, client and mode narrow the map and the list together; a shipment opens beside the map with its journey
drawn, and a site lists what waits there. `kernel/livemap.ts` places and counts, `ui/LiveMap.tsx` draws. Without map
graphics (WebGL) the old sketch is shown. A Network tab whose file fails to load no longer blocks the next tab. Tests:
`livemaptest`, `livemap.spec`.

## Evolution works without Claude: a built-in search (#842)

With no AI, "Rewrite" used to fail. Now a built-in search takes over, and can be asked for directly ("Tune the ETA predictor", "Tune the early-warning rule") at no Claude usage.

- It tunes how much weight each mode gives to six plain signals, such as delay other shipments met lately on the steps ahead.
- It works on the learning share only and walks forward through time, proposing a change only if it held up in later periods. One finalist goes through the same held-out and final checks as Claude's versions.
- Asked again about the same live version and deliveries it gives the same answer, so pressing again cannot fish for a lucky pass.
- On three simulated one-year worlds, held-out arrival error fell from 16.33 to 14.94 h and from 16.78 to 15.62 h on two, and did not change on the third, where the test refused it. On 90 days of deliveries it did not help.
- Versions it writes are shown as "Built-in search", never as Claude's or a person's, and do not teach Claude's strategy.

## Tower, Shipments, Exceptions and My work, redrawn (#826, part 2)

- **Each screen opens with its answer.** Shipments and Exceptions now have a headline, as the Tower and My work do, and every heading, figure and table starts on the same left edge.
- **The Tower puts what to do first.** The headline figures come straight after the headline, then the briefing, then what is due next; stock at risk and the SLA budget follow.
- **Bars and tints that were blank now show.** A colour with an opacity (`bg-ink/70`) produced no style at all, so the bars on the Tower, Network, Orders and Sim & data, and tints in about 20 other places, had no colour. Fixed once, in `tailwind.config.js`.
- Shipments has taller rows and shows more of each place name on a wide screen; on a phone an exception's title wraps instead of being cut.

## Offline practice EDI status messages (#552, part)

The source seam offers sandbox-only synthetic X12 214 and EDIFACT IFTSTA samples and a practice reader. It reuses the existing EDI parser and carrier matching, returns simulated milestone events and review candidates, and refuses live-workspace use. No connection or automatic posting is added.

## IBP cycle scenarios in the plan in money (#825)

A monthly cycle scenario can record a client volume change and its assumption. Plan in money compares that estimate and its ranges with the base, applying the change to the selected client and allocating shared supply by site demand mix. Actuals stay separate and margin remains internal.

## Seeing uncertainty and risk: futures fan, risk cascade, supply gap surface (#834)

Three visuals inside the screens they explain, each loaded only when its screen is open (the first screen is unchanged but for one tour step's text). They draw in 3D with three.js's WebGPU renderer where the browser has WebGPU, WebGL 2 otherwise, and fall back to a flat SVG with the same facts when neither starts; a 3D/Flat switch is always offered. Reduced motion gives a still frame. Each has a table, list or summary beside it for keyboard and screen readers, and every figure is the screen's own.

- **Futures fan (Twin → What if):** one shipment's simulated futures, each line a twentieth of them from where it stands now to its delivery, the 80% band as a veil, the median brighter, the late allowance as a red plane, and the share delivered each day as bars. "Pull a lever" adds the levers still open on it (priority customs, priority discharge, express final leg; cheapest first, costs as the ops room assumes) and reruns its futures in a background worker on the same draws as the run on screen (`runTwin`'s new optional `seedAt`, task `twinShip`), so the change is the lever alone. Simulated, labelled.
- **Risk cascade (Network → Risk & resilience):** choose a node to lose; the sites, carriers and lanes sharing its shipments in flight ring it and the clients of those shipments sit outside, amber while drawing on cover, red when their TTS runs out before TTR, green once recovered, on a day scrubber with play (not under reduced motion) and the nodes run out listed beside it. Same arithmetic as the stress table (`kernel/cascade.ts`), not a simulation; clicking a node in 3D makes it the one lost.
- **Capacity against demand (Supply planning):** a tile per site and week or month, coloured by load against capacity on record (or by units required where none is on record, said so), each gap a red peak as tall as the units short with a faint peak to the top of its range; hover for the gap and its costed options (`kernel/gapsurface.ts`).
- Twin tour step "Futures fan". Tests: `uncertaintyviztest` (shaping, and that the worker task reproduces the on-screen run and the wide run with a lever), `uncertaintyviz.spec` (3D or flat, controls, lever rerun, scrubber, reduced motion, surface).

## Live site build reads the map tile address (#706, part)

The deploy workflow passes the repository variable `MAP_TILES_URL` to the build on `main`, so the live site draws the OpenStreetMap tiles from the R2 bucket `4pl-os-tiles` (all 11 markets at the default zooms, 3.6 GB). Pull request previews keep the bundled basemap. `docs/MAP-TILES.md` said to set it in Cloudflare Pages, which never reaches a build made by GitHub Actions; corrected.

## House rules for many builders (#867)

CLAUDE.md lists the eight required checks, keeps one pull request per issue through conflicts, and says who wins a
double claim, when a claim is stale and what merges first. Pull requests start from a template.

## Evolution: see what a version would change before approving it (#840)

A proposed arrival predictor or warning rule has a new panel, "What this version would change". It runs the version beside the live one in the sandbox and saves nothing.

- **Freight in flight:** how many arrivals would move by 6 h or more, which turn late or on time, and the biggest moves; for a warning rule, the warnings added, dropped and kept.
- **Who gains and who loses:** the same held-out deliveries by mode, lane and client tier. A group is called better or worse only when the 99% range of the difference is clear of zero, and nothing is said about a group under 30 deliveries. An overall win can hide a loss: the panel names the groups that would be worse off.

It informs the approver; the checks a version must pass are unchanged. No AI needed.

## Event registries in alphabetical order (#862)

The event union in `types.ts` and the family lists in `securitypack.ts` are in alphabetical order of module, so two
pull requests that each add an event module rarely edit the same lines. Test: `registryordertest`.

## Shipper teams, part 3: sample orders and a scoped sandbox (#494)

Practising as a shipper, sample orders (Orders, the order import sample, the spreadsheet sample and the simulated ERP) are Halden's: its plants, its items, references starting PO-HAL-; same lanes and times as the 4PL samples, sandbox only. Shipments, orders and loads made for the 4PL sample clients are hidden while practising as a shipper and come back on switching to a 4PL: the sandbox's events are scoped in one place before projection, nothing is deleted. Tests: `shipperpracticetest`, `shipperpractice.spec`.

## One design system for every screen (#826, part 1)

- **Type**: six sizes instead of nineteen, each with its line height. Older half-pixel sizes resolve to the nearest step in `index.css`, so every screen follows the scale now.
- **Surfaces**: a clearer step between page, panel and card in light and dark; controls and cards have a consistent corner and a slight shadow.
- **Contrast**: the lightest grey text was about 3:1 in light mode and under 4:1 in dark; it now reads at 4.5:1 or better, held by a test.
- **Parts**: drop-downs drawn the same everywhere, a dot beside each shipment status, figures lined up with the headings, and empty screens centred with an icon.
- `docs/DESIGN.md` sets out the scale, colours, shapes, parts and what every screen does.

## CI: browser tests in four parallel parts (#858)

The browser tests run as four shards; the required check `Browser tests` passes only when all four do. On `main` a
newer merge no longer cancels the run in progress, so a red `main` shows up and can be traced.

## The sea is sea on every flat map (#854)

Land that crosses the date line (Russia, Fiji, Antarctica) was stored as rings that jump from 180° to −180°, which the
map drew as edges right round the world: the North Atlantic was filled as land, with straight lines across the map.
`closeDateLine` (`kernel/basemapdata.ts`) carries such a ring on past 180° and closes Antarctica along the pole, for all
three basemap scales. Test: `maplabelstest`.

## Tally XML practice interchange (#551, part)

The sources seam reads and writes a limited set of synthetic Tally ledger and voucher records in the sandbox. Invalid records are refused; no live connection or posting is added.

## Evolution: a test that cannot be read off its timing (#838)

Evolution's arrival test took its snapshot halfway to the actual delivery, so the planned hours left gave the answer away: one line of arithmetic scored 0.05 h of error against the built-in predictor's 15.21 h (90-day simulated world, 900 held-out deliveries). Such a version would have passed every check and been wrong on live freight.

- Snapshots are now timed from the plan: one arrival question per shipment, between 10% and 95% of the planned journey, and warning questions all before planned delivery, so a warning raised after a shipment was already late no longer counts as a catch. The same formula now scores 130 h against 17 h.
- The test has a version. Scores, final sets and final checks from the earlier test stay in the history, marked "earlier test". They cannot allow a promotion or teach the strategy rewriter, and a live self-written version has its live check taken again.
- `tests/logic/evoharnesstest.ts` fails if timing alone can explain the outcome again.

## Street-level map tiles from OpenStreetMap, hosted on R2 (#706, part)

The flat maps can now draw street-level OpenStreetMap detail in the standalone build, once the owner hosts the
tile files: `scripts/gen-tiles.sh` cuts one PMTiles file per market (India, the Gulf states, Japan, Southeast
Asia, China, western and central Europe, Mexico, the United States, Canada, Brazil, Australia) from a free
Protomaps basemap build with `pmtiles extract --bbox --maxzoom`, copies the label fonts and icons beside them,
and reports sizes per market and zoom (`--dry-run` reports without downloading) so the owner picks what ships.
Uploaded to a public Cloudflare R2 bucket and named by `MAP_TILES_URL` in the standalone build's environment
(`docs/MAP-TILES.md` has the exact dashboard steps: bucket, public access or custom domain, CORS, an
object-read/write token for the upload), the lanes, place and trip maps open the market in view past country
level, zoom to street level (15), and credit © OpenStreetMap contributors. With no `MAP_TILES_URL` — always the
case in the Claude artifact — nothing changes: the bundled Natural Earth basemap draws and no map service is
contacted, and if the bucket cannot be read the bundled basemap still draws underneath. New pure
`kernel/maptiles.ts`; `pmtiles` 4.5.0 and `@protomaps/basemaps` 5.7.2 (BSD-3-Clause) load only when tiles are
configured. Tests `tests/logic/maptilestest.ts`. No migration, no event, no secret: the bucket, its public
access, CORS and the upload are the owner's steps, the owner picked the default zooms (roughly 100–650 MB per market; fuller street detail stays an opt-in `--maxzoom` flag) and set up the R2 bucket, so #706 stays open until the upload and seeing street detail in the standalone build.

## Changelog and status notes as one file per pull request (#829)

A pull request no longer edits `docs/CHANGELOG.md` or `docs/STATUS.md`. It writes its changelog entry to `docs/changes/<issue>-<slug>.md` and any STATUS note to `docs/status.d/<issue>-<slug>.md` (with a `section: must-know` or `section: session-log` line), so open pull requests stop conflicting whenever main changes those two files. `pnpm changes:collect` (`scripts/collect-changes.mjs`) folds them in, newest first and where new entries went before, and deletes them; the artifact session runs it in the docs commit that records a published version. It checks every file before changing anything, refuses an unknown section, never adds a note twice and does nothing when run again. CLAUDE.md, STATUS's own instructions and a README in each folder describe the format. Test: `collectchangestest`.

## Claude's damage suggestion on driver photos (#187, part 2a)

Under each photo the driver sent, "Ask Claude for a suggestion" sends the photo to Claude (the proxy in the standalone app) and records the answer as `DAMAGE_SUGGESTED`: likely damage or not, a confidence and a short reason, shown as an AI suggestion that is not a decision. It pre-fills the note; only a person's "Damage seen" or "No damage" decides, and only that raises the damage exception. Without Claude there is no suggestion, and the screen says rules cannot see a photo. Tests: `tests/logic/damagesuggesttest.ts`. Pickup photos are #827 (they need a migration).
## Shipper teams, part 2: the practice shipper (#494)

Practising as a shipper in the sandbox now simulates a practice shipper, Halden Pumps and Motors (fictional): its Pune, Sriperumbudur and Manesar plants are the business units, it books only its own carriers, and its references start HAL-. Gated like every sample generator: only where the workspace can simulate. Revenue, gross margin and the margin rate read as no data on every analytics view a shipper team opens (rows built through one helper), and Peers, Targets, Explain, Digests and the Workbench columns leave them out. The Academy gains a "Practising as a shipper" track, and a shipper team no longer gets lessons on screens it does not have. Tests: `shipperpracticetest`, `shipperpractice.spec`.

## Offline AI bench and notice tier (#413, part)

The offline bench runs selected synthetic golden cases through the real AI helpers with a stand-in and checks a rule-written practice briefing. Its grader checks nested JSON values for client financial terms and unsupported numbers. Client-notice rewrites request the existing quick tier; live-model evaluation remains for the code session.
## Screens that hold data fit too (#807, part 3)

Filled the screens that start empty with sample records (orders, loads, loading, invoices, client billing, recoveries, returns, stock, docks, partners, planning, contracts and the Intake inbox) and checked them from 1440 to 390 px, with the path homes. Claims, parcels and a planned trip were checked empty only:

- On a phone or tablet an open invoice, or an item in the Intake inbox, reads to its last button; the approve buttons used to be out of reach.
- An invoice's Check column, and the Shipment column in the Intake inbox, fit beside the list on a small laptop.
- Tables in Freight spend, Docks, Client billing, Cost to serve and Loading scroll in their own strip on a tablet and a phone, and large rupee figures fit their cell.
- On a tablet the globe's figures no longer run under the radar panel.
- `tests/browser/fit.spec.ts` also opens an invoice and an inbox file and scrolls to the last button.

## Every screen fits its window, from desktop to phone (#807, part 2)

Walked all 110 screens and tabs of the sandbox at six widths (1440 to 390 px), plus dialogs, menus, the live workspace, shipper mode, the dark theme and the link pages' unconnected state, and fixed what ran over:

- **Header**: the controls wrap instead of running off the right edge; the path menu wraps its descriptions and opens inside a phone's window; the demo and lesson bars wrap their buttons.
- **Text in controls**: a button, tab or label is never narrower than its text (a global `min-width: 0` let it spill). Tab rows and segmented controls wrap; on a phone Analytics, Audit and Orders show their tabs as one list.
- **Content that could not be reached**: Stock and transport cost, Compare landed cost and the Quarterly review now scroll.
- **Tables** scroll sideways inside their own strip on a phone, and neighbouring columns no longer touch. Figure strips reflow by available width.
- **Charts and maps**: bars in Emissions and Accruals stay visible on a phone, Forecasts keeps a readable size, the Lanes map sits above its list, and map labels stay inside the map.
- `tests/browser/fit.spec.ts` checks every screen at 1024 and 390 px.

## Document intake: delivery instructions (#670)

The rule reader no longer treats an instruction to change a delivery status as proof that a shipment was delivered. Four retained synthetic evaluation failures are covered by regression tests; ordinary dated delivery evidence remains available for a person to review.

## Secondary text is grey again (#807, part 1)

The Tailwind config named the colour `muted` twice, and the second one wrapped a whole colour in `hsl()`. Browsers drop that, so every label, note and unit meant to be grey showed in full ink, in about 200 screen files. It now reads `--muted` as it is (at least 4.7:1 against every background, light and dark). `tests/logic/colourtokentest.ts` fails if a colour is wrapped that way again.

## IBP monthly cycle (#715)

Analytics → IBP monthly cycle records the five review stages with owners and dates, assumptions, a consensus line and up to three alternatives, a decision and the named approver’s sign-off. It reads the demand plan and supply gaps; twin figures may be entered from a run with their source and range. The next cycle shows the signed decision alongside separately sourced actuals. An internal executive pack includes the cycle, selected-line supply gaps and scoped radar and supplier risks. Sandbox cycles are labelled simulated. A process card and Academy lesson accompany it; the tour is #775.
## Long horizon, IBP part 6 (#718)

Published artifact version: `1797932363-6d1b` (with #716, #796, #800, #799, #808 and #807). Analytics → Long horizon plans 24 to 36 months by month and quarter (`kernel/longplan.ts`, `ui/LongHorizon.tsx`, lazy). Baseline shipments a month per client and lane family from the last complete months, carried forward with a yearly trend from the demand plan against the same months a year before (else a log-linear fit to the shipment history, else 0% with an admin-set spread), each month a range. New business: clients in the lifecycle pipeline (design to implementation) with their recorded volume, ramp-up and source, weighted by admin-set stage chances; a pipeline client with no volume adds nothing and is listed. Lost business: renewals inside the horizon in renewal or below the health threshold, times the admin-set loss chance. Capacity needed (net plan × share through each resource) against held (dock setups; recorded site and fleet capacity) plus investments from their month in service, with gaps short / at risk / enough / not judged. Investments (site, fleet, automation) carry cost and capacity ranges and their assumption; internal. Scenarios: base, no new business, no investments, network design (the site the best layout opens, as a candidate). Plan versions keep their quarters and assumptions and are signed only by the named approver. IBP's long-horizon stage is live on the Processes hub; Academy track "The long horizon" (its lesson ends the IBP certificate track, now "Integrated business planning practitioner"); the Analytics planning tour step mentions it. Practice figures in the sandbox, simulated. Definitions `longBaseline`, `longNewBusiness`, `longLost`, `longCapacityGap`, `longInvestment`.

## Quality and continuous improvement (#724)

Analytics → Quality improvement records a problem and source, five whys and fishbone, corrective or preventive actions with owners and due dates, a PDCA project and a later effectiveness check. Person-entered evidence and comparable before/after counts yield affected rates, ranges and the shared change verdict; simulated practice is labelled. A process card and Academy lesson show how to use it.

## Executive home (#800)

When the Executive path is open, its home shows the headline measures for the last 28 days (on time, median delivery against plan, exceptions per shipment, cost per shipment, gross margin rate, money recovered from carriers and demand plan error measured, emission intensity apart as an estimate), each with its likely range and, for shipment measures, its change against the 28 days before called only by `change()`; the decisions waiting across processes from the Processes hub's counts, each opening the stage where it is decided; and one line per live process with its health. Cost, margin and recoveries show only to internal roles (not viewers), a shipper team sees no margin, and the sandbox is labelled simulated. Every figure is read from `kernel/metrics.ts` through `kernel/exechome.ts`; `costPerShipment` is a new catalogue measure (internal). The view loads on demand inside the path home. Tests: `tests/logic/exechometest.ts`, `tests/browser/exechome.spec.ts`.

## Tour steps, second batch (#730, #732, #744, #746, #749)

The Orders tour gains a Parcel carriers step (rate shop, labels and manifest, tracking, invoice audit) and its Trips step now names “Show on a map”; the Network tour reaches eight steps with Master data governance, and its Lanes map step covers road-following lanes, km by class and what sharpens on zoom. The Analytics tour stays at eight steps: a new Cost to serve step, planning and the weekly bridge folded into one step, and contracts folded with client lifecycle. Tour parts only — the Academy lesson for parcels (#730), the Academy note for the maps (#732), database enforcement (#744, #746, #749) and canonical readers (#744) stay open for the code/artifact session. The client-lifecycle tour step (#766) already landed in #793; only its database part remains.

## Flaky browser tests fixed (#799, with #810)

Three causes behind the browser tests that stalled auto-merge, each reproduced locally. (1) The rate card editor in Freight audit dropped unsaved edits whenever the card list was rebuilt, which happens every time shipments move; `surcharges.spec` lost its fuel clause or toll this way. (2) The artifact test server's `close()` waited for the still-open page's connections, so `preview.spec` hung until the 2-minute timeout after every assertion had passed. #813 (#810) landed the fixes for both. (3) The Security workflow's CSP walk (`csp.spec`) has its own server with the same hang; it now ends open connections on close too. No test skipped, no assertion or timeout changed.

## Plan in money against budget, IBP part 5 (#716, #779)

Analytics → Plan in money prices the consensus demand plan, the supply plan's chosen gap options and the adopted target stock by period, client and lane family: revenue, freight and activity cost at each client's averages per shipment over its priced delivered shipments (180 days), option and holding costs, and the margin left, all estimates with the plan's range and stated assumptions; unmet demand as revenue not met; a volume what-if. The plan's freight is set against the freight budget (#496) by month, split into volume, mix (across clients) and rate with the budget's own arithmetic, last year's measured actual beside it. Four definitions in metrics.ts; internal only (hidden from shipper teams too). The IBP stage is live with a count of budgeted months; the Academy lesson "Put the plan in money and against budget" joins the IBP track (its certificate renamed "IBP practitioner (demand to the plan in money)"), and the Analytics tour's planning step now points at the plan in money (#779). The IBP sign-off stage (#715) is live too, its lesson on the IBP track. Sandbox practice budget, marked simulated.
## Processes hub: the modules merged since the hub are live (#796)

The Processes hub's cards for S&OE (#719), client lifecycle (#720), contract lifecycle (#722), risk and resilience (#723), quality and CAPA (#724), spend and category (#725), decarbonisation (#726) and master data governance (#727) no longer say "coming", and IBP's stock-targets stage (#714) is live; only IBP's sign-off and plan-in-money stages (#715, #716) stay coming. Each stage opens its real screen and tab (`StageDef.tab`, through `openTab`, so a tab kept behind "More" on the path in view still opens). Live counts in `kernel/processstatus.ts` come from each module's own projection (`projectSoe` + `bridge`, `clientLifeViews`, `contractRegister`, `projectRisk` + `registerFlags`, `projectCapa`, `categoryRows`/`sourcingCalendar`/`tenderSavings`, `projectDecarbon`, `projectMasterGovernance`, `projectStockPolicy` + `adoptedPolicies`): counts only, no money, and missed value, the stress test and pathway progress are left to their screens rather than worked out a second way; module flags for simulated data label the units. Each has an Academy track of its existing lessons with a dated certificate; IBP's track now covers supply and stock targets too (five lessons). Paths: the Quality improvement (`capa`) and Risk & resilience (`risk`) tabs are now in `APP_TABS` and in front on the Risk and quality path, with links. The hub hides the Live/Coming filter when nothing is coming, and says "1 lesson" in the singular.

Tour step (#770): the Analytics tour gains a Quality improvement step (case, cause, owned actions, effectiveness check; sandbox practice labelled simulated; lesson `quality-capa-basics`, card on Processes). The tour stays at eight steps: Cost to serve folds into the spend step.

## Security pack refreshed against the code (#487, documents part)

`docs/security/` now matches what the code and migrations do on 22 Dec: the enforced CSP and CI scans (#522/#737) replace the old "being added" lines in the overview, control matrix, questionnaire and draft vulnerability policy; Anthropic's region and retention are stated as its public pages read on 2026-12-20 (inference global by default, data at rest US only, deletion within 30 days) with the account's terms still to confirm; the Open-Meteo weather flow is described as built (worker-side, coordinates rounded to two decimals, non-commercial terms); and the data map and overview list the newer tables and link pages, marking the 22 Dec migrations (supplier links, marketplace, pooled store, portal reports) as in the repo but not yet applied to the hosted project. No certification or penetration test is claimed, the DPDP documents stay drafts for a lawyer, and the owner-only items are listed on #487. Documents only: no settings, secrets or config changed.

## Processes hub (#728)

- Published artifact version: `1797921826-d30c` (with #729 and #713). A new top-level screen, Processes (lazy, `ui/Processes.tsx`), with one card per end-to-end process. Live: control
  tower, order to delivery, freight audit and recoveries, procure to pay, order to cash, IBP (its four demand
  planning stages from #712 and the supply plan from #713; stock targets, sign-off and the plan in money shown as
  coming, #714 to #716),
  continuous re-planning and cost-to-serve. Coming, with their issue and no status: S&OE, client lifecycle, contract
  lifecycle, risk and resilience, quality, spend and category, decarbonisation, master data governance.
- Each card: what it is, the framework and why, the stages as a flow with live counts from existing projections
  (`kernel/processstatus.ts`: items in each stage, overdue, decisions waiting; for a cycle, the first stage not done),
  a link to each stage's screen and tab, and its health. Counts only: nothing measured and estimated is mixed.
- The list is data in `kernel/processes.ts`; a module registers its card there (and its figures in
  `processstatus.ts`) in its own pull request.
- Learning: a track per live process made of existing lesson ids, and a dated certificate (`PROCESS_CERTIFIED`) once
  every lesson is complete, counted only when each was completed before it. Shown on the card, in the Academy
  ("Process tracks and certificates") and in team progress for admins. 22 glossary terms for the frameworks, a tour
  of the hub, and the hub in each role's tour order.
## Client lifecycle and governance (#720)

Analytics → Client lifecycle now runs each client through solution design (requirements, network and cost baseline recorded), proposal and tender, contract, implementation with a go-live checklist (data, connectors, rates, users, SLA targets, hypercare rota), hypercare with daily KPI reviews, run, quarterly business reviews, and renewal or exit with a handover pack. Stage gates refuse hypercare or run before the checklist is complete; a client with a contract on file shows in run from that contract. Governance cadences — steering quarterly, operational monthly, QBR quarterly, hypercare daily — flag overdue reviews with their decisions recorded; change requests carry impact and a priced cost where known and are approved or rejected once by an admin; continuous-improvement commitments are tracked to delivery. Client health is a score with named drivers (service against the contract target, overdue governance and commitments, waiting changes, the renewal clock). The QBR pack is assembled from the contract quarterly review (#489), the value report, carrier review packs and the security pack — measured and estimated kept apart, no margin in it — and a person shares it; nothing is sent. Academy: two Admin-track lessons. Processes hub (#728): the client-lifecycle card renders on Analytics → Process map until the hub screen lands; the tour step and database enforcement of the admin-only stage/decision events are linked follow-ups. No migration in this slice.


## Tour steps for the new modules (#751, #763, #769, #773)

The Network tour gains a Risk and resilience step. The Analytics tour stays at eight steps: Dashboard, KPI tree, What changed and Workbench fold into one step, freeing room for Spend and categories, the weekly bridge and Client lifecycle; the CBAM step now also points to the decarbonisation programme on the Emissions tab, and the planning step covers demand, supply and inventory policy. Tour parts of #751 and #763 only — their database-enforcement parts stay open for the code/database session.

## Shipper teams, part 1 (#494)

A team is now a 4PL (as before) or a shipper that buys its own freight. A shipper team does not see the 4PL layer: the client updates screen, client billing and prospect audit, cost to serve, value delivered and the client report pack, quotes and shared loads, or the revenue and margin measures. Those screens are left out of the rail, the address bar, the shortcuts, the command bar and the tours, and "client" reads as "business unit". In the sandbox, "Practise as a shipper" at the top switches the view and says the data is simulated. The kind is read from the team (migration `20261222040000_team_kind.sql`), and the team counts as a 4PL until the migration is applied. Part 2 will add a practice shipper data set and a sweep of the remaining analytics views for revenue and margin.
## Pooled rate benchmarks in market rates (#507)

Freight spend → Contract rates against the market: signed in to the team database, a person can bring in the pooled index (#546). Each pooled figure (the middle of the prices teams agreed to share per region lane, unit and week, at two significant figures, with the quarter points as its range, only where at least 5 teams and 20 prices stand behind it) lands on every rate card lane of ours whose ends fall in its regions, as the source "Pooled index (teams on 4PL OS)", with its teams, prices and range named. It is drawn, compared and flagged like any other source and never mixed with one; bringing it in twice changes nothing. Shipper teams see it in the same place. A figure is the same whichever team holds which price, and a team's price away from the middle and quarter points can change without the figure moving (`pooledindextest`). The middle and quarter points are themselves rounded prices of some team, not attributed. In the artifact nothing changes.


## Shipper marketplace: lane requests, listings and quotes across teams (#503)

Orders → Marketplace. An admin can list the team for marketplace work: a name, modes, regions, lanes served and only the figures it chooses to publish. A team posts a lane request (lanes with mode and volume, dates, contract or spot, service needs); before it opens, the server runs the #504 check, so a company another 4PL already manages is never offered. Listed teams whose modes fit see the request in their own workspace and quote per lane; the asker compares the quotes side by side, expired ones marked. A quote is seen only by the team that sent it and the asker, enforced by row-level security in migration `20261222050000_marketplace.sql` (not applied yet; it needs `20261220133500_market_walls.sql`). In the sandbox, practice quotes are labelled simulated. Not built yet: links for carriers without accounts and spot loads (#189). Tests: `marketplacetest`, `marketplace.spec.ts`, `tests/backend/marketplace.test.ts`.
## Pooled data store for shared, anonymised data (#546)

Signed in to the team database, the rows a team agreed to share (#545) can now leave the live workspace: Sim & data → Data sharing shows how the pooled store reads the team's agreement, how many rows it holds per use, when they were last sent and deleted, and a button to send the agreed rows. The store reads consent from the team's own log, never from the page, and checks every row again (only the values each use shares, lanes by region, ISO weeks, at least 3 records per row). A new send replaces what it held for that use, at most once an hour. Switching a use off stops sends at once and deletes what the store holds for it; figures skip the team even before the deletion runs. Pooled rate benchmarks (the middle of the teams' prices with the quarter points as a range, at two significant figures) show only where at least 5 teams and 20 prices stand behind a figure. Training jobs read frozen data versions, and the store records which version trained which model. Every send and deletion is in its audit table. `DATA_SHARING_SET` is admin-only in the database now. Migration `20261222070000_pooled_store.sql` (not applied yet). In the artifact nothing changes: nothing is sent. Tests: `pooltest`, `tests/backend/pool.test.ts`.
## Carrier outreach agent (#561)

Intake → Read email → Chase carriers. The agent drafts a message by rule when a shipment's status has gone quiet for longer than its mode allows, or when a proof of delivery is late. A person checks each draft, adds the carrier's address and approves it. It then goes out as a Gmail draft in the Claude version, or as copied text. Clients are never contacted from here. An admin can let a kind of message go alone; that starts at none and each change is an event. Nothing is sent alone from the live workspace, because sending mail from the server is not built yet. In the sandbox, carriers answer on the simulated network and their replies wait in intake for a person to post. Needs migration `20261222020000_outreach_admin_rule.sql`.
## Freight budget against actual (#496)

Analytics → Freight budget. An admin sets a budget per month for the whole book, a client (a shipper's plant), a lane or a mode, with the shipments it assumes, by hand or from an Excel or CSV sheet (Month, Scope, Key, Budget INR, Shipments); each line is an event and a later one replaces it. The financial year (April to March) shows the budget beside the actual (approved carrier invoices, measured) and the accrued (contract cost of delivered legs not yet invoiced, an estimate), never added together. A month's variance on fully invoiced shipments splits into volume, mix of lanes and rate, which add up to the total exactly, with the lanes behind most of it. The rest of the year is forecast at the last three months' run rate, with a range from the last six. Setting the budget is admin-only (migration `20261222080000_freight_budget_admin_rule.sql`, not applied yet). Internal in a 4PL team. Tests: `freightbudgettest` (the split adds up on 200 random budgets), `freightbudget.spec.ts`.
## Inbound purchase orders and supplier links (#497)

Network → Supplier risk gains inbound purchase orders: import a client's orders with its suppliers from a pasted or uploaded sheet (common ERP headers are recognised; an order with a bad line is refused whole, with every reason). Each line shows its due date, the supplier's ready date and quantity shipped, and a status: shipped, on track, late, or no word. Late means the ready date plus 7 days in transit, an assumption stated on screen, lands after the due date, or the due date has passed without the line shipping in full. A team member makes a link per order and sends it themselves; the supplier updates its lines on `supplier.html` with no account and sees no price and no other order. A new link withdraws the old one, and a link can be withdrawn at once. The team can also type in what a supplier said. Late lines show under stock at risk on the tower. The sandbox has sample orders and practice answers. Not built: uploading an invoice or packing list through the link, and exceptions for late lines that are not yet on a shipment. Needs migration `20261222030000_supplier_links.sql`.
## Inventory optimisation across sites (#714, IBP part 3)

Analytics → Inventory policy. For every SKU and site the OS computes target stock from demand
variability (the demand plan's figures and range, and the sales history's spread) and supply
variability (the supplier's lead-time spread plus transit spread measured on delivered legs), at a
service level chosen per ABC/XYZ class — ABC by share of annual demand, XYZ by demand variability,
levels set by an admin with stated defaults. Safety stock is z·√(L·σd² + d²·σL²); the screen shows
safety stock, reorder point, the order-up-to target, days of cover against target, and excess or
shortfall, with every input and its source (an assumed lead time says so). Central against regional
is compared at the same service level: pooling demand at a centre against every site holding for
the supplier, regional sites holding only for the transfer. A target is a proposal until a person
adopts it; adopted targets feed the supply plan (#713), so adopting a policy changes what must
arrive. Two Academy lessons in Analytics and planning, and a processes hub card on the process map
until #728's hub lands. Practice inputs in the sandbox show the whole flow, marked simulated. No
migration; service levels and policy decisions are admin-only in the page, with database
enforcement a follow-up for the code session.

## Paying and posting an approved payment run (#562)

Once an admin approves a payment run in Payables & cash, they can post it to accounting, make the payout instruction and record the bank's reference, each as an event. The instruction is an ISO 20022 credit transfer file (pain.001), paying each carrier the net of TDS. A carrier without bank details stops it, since details are never made up. In the sandbox the accounting system and the bank are simulated, and the file says it is practice data. Posting straight to a real accounting system or bank API needs a server connection, which comes later. Needs migration `20261222010000_payout_admin_rule.sql`.
## S&OE: the weekly bridge from the IBP plan to execution (#719)

Analytics → S&OE weekly. An admin records the week's share of the monthly IBP plan per client, lane and
site — shipments planned, service target, cost planned — with the week's gap thresholds. Actuals read from
the shipments delivered in the week (the same on-time and contract-cost definitions as everywhere else), or
recorded actuals replace them where the week's figures come from outside the OS; cost with no rate is said
to be unpriced, never read as zero, and a cell planned under five shipments is shown but never judged.
Plan against actual is laid out by client, lane and site for volume, service and cost; gaps past threshold
are named with their figures, and each suggests a short-term action by rule (re-planning, ops room, spot
capacity, expedite) that a person records with an owner and a due date — the suggestion books and spends
nothing. The weekly review is recorded with its decisions log; decisions marked to carry into an IBP cycle,
plus gaps no action answers, are listed as what goes back into the monthly cycle (#711). Two Academy
lessons in Analytics and planning, and a processes hub card on the process map until #728's hub lands.
The sandbox practice week shows the whole bridge with simulated figures, marked as such. No migration;
`SOE_WEEK_PLAN_SET` is admin-only in the page, with database enforcement a follow-up for the code session.

## Client portal: SLA scorecard and value report (#489)

In Client updates → Quarterly review, an admin can share a month's scorecard and value report, and the quarter's review pack, with the client portal. The scorecard sets on time (with its range) against the contract's target, late deliveries against what the target allows, and proof of delivery against the contract's hours. The value report shows overbilling caught and early warnings (measured) apart from manual work replaced (an estimate, with its assumption). It never shows cost, revenue, margin, carrier rates or the delay cost avoided by plans. The client sees these under "Service reports" and can download the review pack. Nothing simulated can be shared. Needs migration `20261222060000_portal_reports.sql` (after `20261220030000_gainshare_portal.sql`).
## Paths: views by job (#729)

- One list of paths in the kernel (`kernel/paths.ts`): Operations, Planning, Finance, Commercial and client
  management, Sustainability, Risk and quality, Administration, Executive and Everything. Each names its apps in
  order, the tabs it keeps in front, what its home counts, its Academy tracks and its process pages.
- The left rail shows only the path's apps, with Home first. Audit, Orders, Analytics, Network and Client updates
  keep the path's tabs in front and the rest behind "More"; the open tab always stays in front.
- Each path's home (`#home`, g h): what needs the person now, read with the same filters as the badges and tabs it
  opens, the screens in the path, the Academy tracks and process links. Sandbox counts say they are simulated.
- Choosing: tick several paths and switch in one click from the top bar (`PATHS_CHOSEN`). An admin sets the default
  per "Start here" role or per person (`PATH_DEFAULT_SET`, admin only). Order: own choice, the default for the
  person, for their role, the path matching the role picked under "Start here", then Everything.
- Nothing becomes unreachable: the command palette now lists every screen and every path, g-key shortcuts still
  work, Everything is one pick away, and tours and lessons show every app while they are open.
- Shipper teams (#494) get paths without Client updates, client billing, cost to serve, quotes or Commercial.
- Learning: a Home app tour (including choosing a path) and an Academy track, "Find your way".
- Tests: `tests/logic/pathstest.ts` (every screen and tab is in some path, every path's links resolve, the order of
  defaults); `tests/browser/paths.spec.ts` (Finance, switch to Operations, an admin default for a role).

## Weather forecasts from Open-Meteo (#425, 2026-12-20, code)

The scheduled worker fetches rain forecasts from Open-Meteo every 3 hours for each team's sites, ports and road legs in flight (one point per 0.2 degree cell, at most 250 a fetch and 2,000 a day for all teams together) and turns days of heavy rain into weather warnings: 64.5, 115.6 and 204.5 mm a day give yellow, orange and red, thresholds an admin can change. They are marked as forecasts, not official warnings, and credited "Weather data by Open-Meteo.com" with a link on the Radar, the lanes and the stress test. A later forecast updates the same warning and withdraws it if the rain drops below the threshold. An admin can switch the source off or record commercial use, which stops it: the free plan is for non-commercial use only. A limit answer or the cap stops the pass with a note, never the run. New admin-only events `WEATHER_FEED_SET` and `WEATHER_FEED_RUN`, with a migration. Needs the migration applied and a worker redeploy.

## Decarbonisation programme (#726)

Analytics → Emissions gains a decarbonisation programme on top of the carbon tools (GLEC factors, ISO 14083 reports, BRSR, CBAM, the electric truck planner): a science-based target in the SBTi style per client or for the whole team — an absolute cut from a base year to a target year along a straight pathway, its pace set against the stated 4.2% of the base year a year for 1.5 °C, never claimed as an SBTi validation — the levers that could meet it on a marginal abatement cost curve (mode shift, load factor, electric trucks, lower-carbon carriers, alternative fuels and network changes, each with estimated tonnes saved a year, its range and its internal cost per tonne, cheapest first with cumulative tonnes), and progress against the pathway. Measured tonnes (a carrier figure or a team-entered GLEC default) and estimated tonnes (the indicative placeholder and hub handling) are kept apart everywhere and never added: the base year, pathway and progress each carry two series, and chosen levers are set only against the estimated series' gap. Choosing a lever records a plan and spends nothing. In the sandbox, with no recorded target, a simulated example target drawn from the last twelve months shows the pathway, the curve and progress, labelled simulated. Academy: two Analytics and planning lessons. Processes hub (#728): the decarbonisation card renders on Analytics → Process map until the hub screen lands; the tour step (while #631 is open) and database enforcement of the admin-only target event are linked follow-ups. No migration in this slice.

## Golden cases and graders for the AI features (#413, part 1)
## Damage on the driver's photos (#187, part 1)

- Under each photo the driver sends through the delivery link, a person records "Damage seen" (with an optional
  note) or "No damage". The latest decision counts.
- Confirmed damage opens a high-severity damage exception on the shipment, with a playbook. A claim opened from it
  defaults to a damage claim, and the claim's evidence lists each driver photo on the leg with its decision.
- Nothing is judged by code. Part 2 adds Claude's suggestion, which will only wait for a person, and photos at pickup.

## Risk and resilience: register, playbooks, TTR/TTS stress tests (#723)

Network → Risk & resilience: an ISO 31000-style risk register across suppliers, lanes, carriers, sites and IT — likelihood and impact on 1–5 scales, score and band, owner, mitigation, review date, with overdue reviews and high risks lacking a playbook flagged (`RISK_ENTRY_SET`, admins) — and ISO 22301-style continuity playbooks per scenario with trigger, steps in order and owner (`RISK_PLAYBOOK_SET`), linked to register entries and stress-test nodes. The stress test loses each node in turn (ports and sites shipments pass through, carriers, lanes, stocked sites) and compares time to recover (shock plus ramp back) with time to survive (counted stock cover where a site holds stock, an entered assumption otherwise, labelled): nodes where TTR exceeds TTS are flagged with their shortfall, shipments exposed and linked playbooks. The sandbox practice set is the issue's example — lose a port for two weeks — marked simulated. Bounded honestly: TTR/TTS is arithmetic on stated assumptions plus counted exposure, not a twin simulation (Twin → Stress test remains that), and register entries are written by people, not auto-derived from the radar. Academy: two Admin-track lessons. Processes hub (#728): the risk card renders on Analytics → Process map until the hub screen lands; the Network tour step is a linked follow-up after #631 (which touches `ui/apptours.ts`) merges — the tab lazy-loads locally in `Network.tsx`, not via `screens.tsx`, until then, as #727's governance tab does — and database enforcement is a linked follow-up. No migration in this slice.
## Spend and category management (#725)

Analytics → Freight spend gains category management: the same approved spend grouped into sourcing categories (base freight and fuel by mode, port and terminal charges, demurrage and detention, road extras, warehousing, tax passed through, other) and by client, beside the existing carrier and lane breakdowns — every grouping adds up to approved spend. Each category sits on a Kraljic matrix, spend against supply risk derived from carrier concentration, how few carriers serve it and leakage; a person may override the risk with a reason (`CATEGORY_RISK_SET`, contributor-written, latest wins, derived figure kept beside it), and the quadrant names the strategy. A sourcing calendar lists which lanes to tender when: card ends less a lead time by mode (stated assumptions), open tenders by due date, and lanes spending with no card in force. Negotiated savings per awarded tender lane (baseline: the previous rate card, else the average of bids, labelled) sit against realised savings from invoices (base freight per shipment before against after the award); recoveries are shown apart and never added. Internal only. Academy: two Money-track lessons. Processes hub (#728): the category card renders on Analytics → Process map until the hub screen lands; the tour step is a linked follow-up (the analytics tour is at its 8-step cap). No migration in this slice.

## The Content-Security-Policy is enforced; small security hardening (#487) (2026-12-22, cloud)

The Security workflow gains a "Content-Security-Policy" job: it serves the standalone build with its `_headers`, the policy enforced, and walks every app with 100 simulated shipments plus the four link pages in Chromium (`tests/browser/csp.spec.ts`); a control test checks that a blocked inline script is noticed. Nothing was blocked, so the policy is now enforced (`ENFORCE_CSP` in `scripts/security-headers.mjs`). Client webhooks resolve the host and send nothing when any address is private, loopback, link-local or reserved; Slack and Teams posts no longer follow redirects; the worker's secret check is constant-time; the carrier invoice export quotes every cell and never lets a spreadsheet run one as a formula (`csvCell` in `src/kernel/feed.ts`). The webhook and worker changes take effect at the next worker deploy.


## Cost-to-serve by time-driven activity-based costing (#721)

Analytics → Cost to serve now costs each order profile (mode, size band, service level) by TDABC on top of the measured contribution from #123: handling, storage, picking, exceptions, claims and admin time each have a time equation (base minutes plus minutes per piece, warehouse day, order line, exception or claim) and a cost per hour. Times, rates and their sources are admin-set master data (`TDABC_RATES_SET`); until an admin sets them they are stated assumptions, and the exceptions line matches the older handling assumption. Estimated activity cost is shown apart and never added to measured revenue, freight or contribution. A whale curve lines clients up best measured contribution first and shows what the tail gives back; what-ifs test a minimum order (below-minimum measured contribution and estimated activity cost apart), delivering less often, and a lean/standard/premium service level. Repricing to a target margin was already on the screen and stays measured-only. Internal only. Academy: two Admin-track lessons. Processes hub (#728): the cost-to-serve card renders on Analytics → Process map until the hub screen lands; the tour step and database enforcement of the admin-only rates event are linked follow-ups. No migration in this slice.

## Cargo insurance per shipment, practice only (#514)

A shipment can get a cargo insurance quote from a partner, priced on the goods, the mode and the lane's measured record: the share of delivered shipments on the lane with a damage or shortage claim, taken at the top of its range and stated with the price. The shipper accepts on the partner's page, and the policy number, cover and premium are kept on the shipment. A damage or shortage claim from the claims desk is sent to the insurer with the evidence the log holds. Commission is recorded from the partner's statement only and is internal. Selling insurance needs an IRDAI-licensed partner and the owner's go-ahead, so only a simulated partner exists, in the sandbox. The live workspace says there is no partner and refuses every insurance step.

## Master data governance (#727)

Network → Master data → Governance: an owner per master domain (places, parties, items, rates, contracts),
validation rules and a quality score per domain and per client with the failing rules named and the records
that fail them; an empty domain shows no score, never a fake 100. Likely duplicates are detected (same code
or tax id is certain; a name-only match is a candidate a person confirms) and merged through a proposed →
approved workflow as events, with separation of duties: the proposer cannot decide their own proposal.
An approved merge records a canonical id: the duplicate leaves the offered lists, its id still resolves to
the survivor, historical shipments, invoices and scorecards keep the id they were written with and count
under the canonical record in data quality, metrics, analytics and carrier scorecards. Direct master-data
writes stay admin-only and are listed on the Governance tab for review, so the queue is not bypassed
silently. Academy: two Admin-track lessons (merge a duplicate, read a quality score). Processes hub (#728):
the master-data card (stages, framework, live health, Academy link) renders on Analytics → Process map
until the hub screen lands; the tour step is a linked follow-up while #685/#631 touch tours. New events
`MASTER_OWNER_SET`, `MASTER_CHANGE_PROPOSED`, `MASTER_CHANGE_DECIDED` (family `reference` via
`MASTER_DATA_EVENT_FAMILY`); owner and decision are admin-only in the page, database enforcement is a
follow-up migration for the code session. No migration in this slice.

## Landed cost comparison before an order (#499)

- Orders → Compare landed cost: two to five options for one item (supplier, lane from the lane book, incoterm, price
  and currency, HS code, containers or trips), costed for one order to the buyer's site: goods at the quoted price,
  freight from one source per option (contract rate cards on every leg, market figures on every leg, should-cost on
  an all-road lane, or a quote entered; a source that cannot price every leg is not offered), insurance at 1.125% and
  duties by the landed cost formula (`kernel/landed.ts`), each paid by the buyer only as the incoterm says.
- Transit with its 10th to 90th percentile range from delivered shipments (the lane book's planned time otherwise),
  holding in transit and the safety stock the transit spread needs at a stated service level and daily use. The
  cheapest total is marked; every part is a quote, an assumption or an estimate, labelled, and nothing measured is
  added in. In the live workspace no duty is estimated from the sample table, and practice options start only in
  the sandbox. Definition `landedCompare` in `metrics.ts`. Tests: `landedcomparetest` (totals checked against
  `landed.ts`), `landedcompare.spec.ts`.

## Contract lifecycle management (#722)

Analytics → Contracts: one register across client, carrier and warehouse contracts — parties, terms, rates,
SLAs, indexation, renewal and notice dates, versions and change history. Client contracts (#126) and carrier
rate cards reach the register by themselves; warehouse agreements and indexation are recorded once
(`CONTRACT_RECORD_SET`, admins) and fold over them. A renewal calendar counts notice deadlines with the same
arithmetic as client contracts (`renewalOf`, one definition), obligations on both sides are tracked as events
(`CONTRACT_OBLIGATION_SET`) and flag themselves overdue, and missed value is flagged automatically: volume
tiers not applied and fuel/FX indexation billed above the clause come from the recovery detectors
(`findings.ts`), read as-is and de-duplicated by finding and invoice line so the same rupee never counts
twice; expired rates still billed and annual indexation not passed into client rates are flagged with their
evidence and no invented figure. Missed value feeds recovery findings (#567); a flag is not a claim and
nothing is raised from here. Sandbox: a practice contract shows its renewal date, an obligation overdue and
a missed-indexation flag. Academy: two Admin-track lessons. Processes hub (#728): the contract-lifecycle
card renders on Analytics → Process map until the hub screen lands; the tour step is a linked follow-up
while #685/#631 touch tours. New events family `terms` via `CONTRACT_LIFE_EVENT_FAMILY`;
`CONTRACT_RECORD_SET` is admin-only in the page, database enforcement is a follow-up migration for the
code session. No migration in this slice.

## Customs filing through a licensed broker (#560)

A shipment's Documents tab now prepares the customs declaration from its own documents: importer, HS codes, declared value, origin and invoice number, filed on ICEGATE for India, ACE for the US or ICS2 for the EU. Nothing is filled in that the documents do not say. A person approves the declaration before it goes to the broker. The broker's acknowledgement and statuses (filed, queried, cleared, held) are recorded on the shipment, and clearance waits in intake to be posted as a milestone. In the sandbox the broker is simulated. In the live workspace the declaration is downloaded for the team's broker, and a person records what the broker says until a broker connection exists.
## Supply planning with supplier collaboration (#713, IBP part 2)

- Analytics → Supply planning: the consensus demand plan (by week or month) turned into what must arrive at and leave
  each site, period by period: unconstrained (demand less stock, plus any target stock, rounded up to the minimum
  order) and constrained within supplier capacity, inbound docks (from the dock setup) and carrier space held on
  lanes from the site. Periods inside the shortest lead time are assumed already on order.
- Supply sources per SKU and site with lead time, spread, minimum order and capacity a week (`SUPPLY_SOURCE_SET`).
  A disruption on the supplier map takes its days, to 14 days after it ends, from a supplier named in it or in its
  country.
- Gaps by period with their size, the range from the low and high end of the demand range, the constraint and why.
  Four options for each, with what they cover and an estimated cost from stated assumptions: spot capacity or
  expediting, another site with spare capacity, building ahead, a later date. A person chooses one
  (`SUPPLY_OPTION_CHOSEN`); it records the decision and spends nothing.
- Supplier collaboration: the commitments the plan asks of each supplier; the team records a confirmation or a
  proposed change on the supplier's behalf (`SUPPLY_COMMITMENT_SET`). A proposal limits that supplier in that
  period, so the plan and its gaps move with it. A supplier portal is #760.
- Sandbox: "Add practice supply sources" (one supplier short of the seasonal peak, simulated). Academy lesson
  "Plan supply and close the gaps", the Analytics tour's planning step, and a card on the process map.

## Demand planning: forecast, consensus and accuracy (#712, IBP part 1)

- Analytics → Demand planning: sales history by SKU, customer and site imported from a spreadsheet
  (`DEMAND_HISTORY_IMPORTED`, 500 rows an event; a later row for the same series and date replaces), or order lines in
  the OS for a series with no imported history.
- Statistical forecast per series by week or month in the background worker (`kernel/demandfc.ts`): recent average,
  seasonal naive, exponential smoothing (level, damped trend, additive season) and Croston with the Syntetos-Boylan
  correction, chosen by mean absolute error on the latest 13 weeks or 6 months held out, each with an 80% range from
  the method's own past errors. Recorded as `DEMAND_FORECAST_RUN`.
- Changes with a reason, team and who (`DEMAND_OVERRIDE_SET`); the consensus plan, draft until `DEMAND_PLAN_FINALISED`
  records statistical, change and final.
- Weighted MAPE, bias and forecast value added in `metrics.ts` (`demandAccuracy`) with 95% bootstrap ranges, by SKU
  and by planner, once a period with a final plan closes.
- The labour plan uses the consensus plan for a site where it covers this week, and says so; Orders → Allocations
  shows it beside a lane from a planned site.
- Sandbox: "Add practice sales history" (two years of seasonal, trending and patchy series, simulated) and "Close a
  practice month". Academy lesson "Plan demand and agree it" and a step in the Analytics tour.

## The worker can sort GDELT news with a free model, off until a key is set (#736, 2026-12-22, code)

With `OPENROUTER_API_KEY` set as an Edge Function secret, the scheduled worker sorts the GDELT matches recorded in the last 7 days: likely to affect freight, or set aside, with one plain line. It uses up to two requests of ten matches each, at the end of a run, and pauses past 900 free requests on the key that day. Only each article's public fields go out (headline words, source site, GDELT event code, tone), never the team's places, carriers or clients. Radar → News to check shows the line on a kept story and lists the stories set aside apart, so none is dropped; nothing is confirmed without a person. With no key, a spent day or a late reply, nothing is written and the rules apply as before. New event `NEWS_TRIAGED`; no migration.

## Carrier messages in Indian languages, weekly (#735, 2026-12-22, code)

The weekly format-mining run now also has the free model write invented carrier status messages in Hindi and Marathi (Devanagari, with Devanagari digits), Hinglish and WhatsApp shorthand. The rule reader is scored on each, and each miss says what was lost (nothing read, event, time, place, reference). The results go into the mining issue as leads for reading plain status messages without AI, not as regressions; they never run in the nightly or after-merge jobs. Up to 12 requests a week (`TP_LANG`).

## Ask in the client portal (#417)
- A client user can ask about their own shipments in the portal. The answer comes from their own copy of the log
  only, names the shipments behind it, and says whether Claude or the rules answered. Prices, charges and other
  clients are not discussed; an answer that mentions them is held back and the rule answer shown.
- Per-person and per-client daily budgets; each call logged against the client. A question the data cannot
  answer can be passed to the account manager and shows in the team's bell as a client question.
- Needs the migration `20261220110000_portal_ask.sql` (adds `ai_calls.client_id`) on the hosted database.

## Transport emissions for a listed customer's BRSR questionnaire (#502)

- Analytics → Emissions: one Indian financial year (1 April to 31 March) for the client in the filter, or the whole
  book, laid out as a listed customer's value chain questionnaire asks: period, scope, Scope 3 category, total and
  intensity with ranges, each mode, method (ISO 14083, GLEC), factors used, data quality by share of tonne-km,
  gases and assurance.
- Excel (answers, by mode, by lane, data quality) and a printed page to save as PDF. The figures are the emissions
  report's own, so totals match the screen. No money and no carrier names. Placeholder factors are flagged as not
  fit to report.

## Parcel carriers: rate shopping, labels, manifests and parcel invoice audit (#698)

- Published artifact version: `1797899143-4ed7` (with #705, #699, #696 and #712). Orders → Parcels: parcel services read from one flat rate sheet (a row per carrier, service, zone and weight
  slab, with the zone's pincode prefixes and promised days, the volumetric divisor, weight rounding, fuel and COD
  charges) and published by an admin as the next version, like a rate card. The sandbox has a sample sheet of
  three made-up services, marked sample; the live workspace ignores sample services.
- Rate shopping for an open order (pieces from the product master's packages, else each line's weight and volume)
  or a small shipment typed in: every service priced on chargeable weight (actual or volumetric per piece, rounded
  up), slab, fuel and COD, with promised days and its on-time record from our delivered parcels with a range.
  Cheapest first; a person chooses and the reason is recorded.
- 100 × 150 mm (4 × 6 inch) labels with a QR code of our reference and a field for the carrier's tracking number,
  empty until a person enters it; a daily manifest per carrier. No tracking number is ever made up.
- Parcel invoices imported from the carrier's sheet are checked against the sheet version each parcel was booked
  on: a wrong zone, a billed weight above ours, or a price above the slab becomes a recovery finding (new type
  `parcel-zone`; `reweigh`; `overcharge`). Booking in carriers' own systems stays with the connector framework (#550).
## Continuous re-planning: better trip plans proposed when the facts change (#696)

- Orders → Re-planning: when the facts behind an approved truck trip change (a pickup moves, an order is cancelled or
  added for the same site, client and day, road speeds or a city's no-entry hours change, or a weather warning covers
  one of its places), the trip planner runs again in a background worker and proposes a better plan beside the plan as
  approved, with the differences in late stops, trucks, km and cost (estimates, internal) and why it was raised.
- A change is proposed only above admin-set thresholds (fewer late stops first; then trucks, km or cost with no more
  late stops and no higher cost). A person approves or turns it down; turned down, it is not raised again until the
  facts change. Approving records the new trips through the existing commands (the trip and truck on the same load, or
  a new load, and loads left over cancelled); trips already out to tender are left alone.
- A moved pickup can be recorded on any watched trip. New Academy lesson in Road operations: "When the facts change:
  re-planning".
## Academy and tours for the features merged since 20 December (#699)

- Thirteen lessons added to the existing tracks, each with a practice case in the sandbox where there is something to
  do: Money (recovery findings, VAT and US sales tax, the customs tariff, a CBAM pack, the carrier review pack, a
  tender drafted from history), Road operations (truck trip times with no-entry hours, a spot load offered to a pool),
  Control tower (delays learned from history), Ocean and air (an exporter's documents and the HS review), Analytics
  and planning (warehouse pace from scans), Admin (connecting the simulated ERP, the security pack and AI off for a
  client). Five new practice cases (`lessons/newcases.ts`), nineteen glossary terms (`lessons/newterms.ts`).
- App tours: new steps for the customs tariff, warehouse pace, connectors, truck trip times, the carrier review pack,
  tenders and spot loads and the CBAM pack; findings, tax abroad, learned delays and the exporter pack added to the
  steps that show them. A tour step can now offer its own "Practise it" lesson.
## Sharper maps: 1:10m coast, main roads, routes along roads and place labels, with no tile server (#705)

- The lanes map, the place finder's map and a new trip map draw Natural Earth at three scales by zoom: 1:110m for
  the world view (bundled), 1:50m from zoom 2 and 1:10m from zoom 4.5 with state and province lines for India and
  the US, each fetched from the app's folder only when the view needs it (about 0.1 MB and 0.9 MB).
- Main roads of the markets in view from zoom 5 (motorway and trunk from 5, primary from 6, secondary from 7),
  coloured by class, from the road networks shipped with the app; markets whose network is not built yet are named
  as such. The map says the roads are simplified: junctions snapped about 220 m apart and drawn as straight links.
- Road lanes on the lanes map, a planned trip (Orders → Trips → Show on a map) and the place finder's leg to the
  nearest site are drawn along the roads, routed in a background worker, with km by class of road; the estimated
  ends are given apart. A leg that cannot be routed is dashed and says why.
- Labels for our sites, Natural Earth's 7,300 populated places and, close up, seaports and airports from the place
  list, as page elements that never overlap, more of them as you zoom in.

## Keep the custody privacy test stable (#693)

The backend test checks nested financial fields and the planted price without mistaking digits within timestamps or hashes for a leaked price. The privacy check still fails on a financial field or the planted amount.

## Feed keys read live documents only (2026-12-22, code)

A team feed key's `feed_key_docs` now returns only live documents, as `liveOnly()` does for the worker and the member feed (#650): the sandbox's simulator batches are no longer sent to the feed. Migration `20261222000000_feed_key_live_docs` (same function, same arguments, checks and grants).

## Keep unsupported HS codes out of duty estimates (#668)

The rule reader no longer shortens a ten-digit or longer code into an eight-digit one. An unsupported code or ambiguous continuation leaves the document's HS list unread with a review note, and landed-cost and exporter estimates wait rather than use a partial list. A person can record a reviewed replacement document on the same shipment; the original remains in the log but is excluded from landed-cost inputs, including goods value. Six- and eight-digit codes remain available. Previously recorded document events are not automatically re-read.

## Make synthetic reader failures reproducible (#708)

The synthetic injection evaluation retains up to two complete failed model-written documents in its machine-readable artifact, labelled untrusted, and counts oversized failures it leaves out. It never captures customer documents or adds model text to issue summaries.

## CBAM data pack for exporters to the EU (#513, first slice)

Analytics → CBAM pack: a goods line per export shipment (CN code, quantity, country of origin, producing
installation, source), the installation's emissions answer kept as an event with its method, period and
source, and a pack per EU importer for a calendar quarter or year, downloadable as CSV or Markdown.
Embedded emissions are production emissions only; no transport figure is included. Default values stay
marked and are subtotalled apart from actuals, nothing is shown as verified unless the answer records who
verified it and when (a default can never be verified), and a line with no covering answer is a named gap,
not a zero. Answers are typed in from what the producer sent; collecting them by link is the next slice.

## Act from an AI assistant, under the same rules (#412)

- The MCP connector gains four acting tools for contributors and admins: acknowledge, assign or comment on an
  exception, and propose an ops plan. They write the same events a click writes, as the person, with their own token.
- A proposed plan orders moves alone only within an admin's limits and earned autonomy, as the ops room does;
  everything else and every client notice waits for a person. Viewers and client users are refused.
- Every acting call is logged (`AGENT_CALL`, actor `agent:<user id>`).

## Ask the OS from an AI assistant (#23)

- The standalone app is a remote MCP server at `/api/mcp` with four read-only tools: find a shipment, list open
  exceptions, forecast a delivery, and summarise a client's week. Each answers only from what the signed-in person
  can see, read with their own token; client users get their own client's copy only. Live workspace only; no money.
- Sign-in through Supabase Auth's OAuth 2.1 server, with a consent page (`oauth-consent.html`). The owner switches
  it on in the dashboard (README).

## Compare providers side by side (#500)

Analytics → Compare providers. A team's own providers on the same lane and mode, side by side: on-time rate, delay against plan, exceptions per shipment, cost per kg (internal) and emissions intensity (an estimate), each the measure from `metrics.ts` with its range and the shipments behind it, and each with its rank among the providers on the lane (the peers percentile, with its range). A provider with fewer than 5 delivered shipments on a lane is shown, marked and left out of the ranking; a lane needs 3 ranked providers before any is ranked. Figures a provider reports itself (imported scorecards) sit in their own column and are never mixed into the measured ones. No margin or revenue. For the team only: nothing here reaches the client portal. Tests: `providercomparetest`, `providercompare.spec.ts`.

## Uptime record, status page and errors inside the page (#488, 2026-12-20, code)

Published artifact version: `1797856897-29a8` (with everything merged since `1797753392-d529`). The Monitor now checks about every 10 minutes and keeps every result on the `status-data` branch. `scripts/status-page.mjs` builds a static status page from that record and the incident issues: the current state, 90 days per part, availability by month against the 99.9% target with the method stated, and incidents. It publishes to GitHub Pages once `STATUS_PAGE` is `true`. A hand-run "force failure" checks the incident path without counting as downtime. The standalone page reports caught errors to a new `errors` Edge Function, which stores scrubbed, rate-limited rows in `page_errors`, and the Monitor counts them once `PAGE_ERRORS` is `true`. Needs the migration and `pnpm deploy:worker`.

## Click latency, slices 1+2: split kernel contexts and a coarse projection clock (#675)

Internal performance work, no behaviour change intended. The kernel is now three contexts — projected
data, commands and the 20-second clock — instead of one object rebuilt on every provider render:
`useKernel` merges them and is unchanged for existing screens, while `useKernelData`,
`useKernelActions` and `useKernelClock` let a screen subscribe only to what it reads. The commands
keep one identity for the provider's life and call through to the latest render. The heavy
projections (live shipments, orders, exceptions) re-fold on a five-minute slot instead of every
20-second tick, so a threshold crossed between slots is picked up at most five minutes later; SLA
countdowns and relative times still tick every 20 seconds. The app rail, top bar and command palette
are memoised, as are shipment and exception list rows. No new event type and no `KernelApi` member
removed or renamed.
## Click latency, slice 5: transitions, deferred filters, shorter first lists (#675)

Shipment selection is a React transition, so the list stays interactive while the detail drawer
renders (`main` dims and is `aria-busy` meanwhile); route changes stay urgent, because a transition
there keeps the old screen mounted and matching queries until the new one is ready. Typing — the
Shipments filter text and command-palette search — reads a deferred value, so keystrokes land
instantly while the fleet re-filters behind them; discrete controls (client/status/risk filters,
exception tabs/rule) apply at once, because deferring them left the previous selection's rows on
screen under the new control. The Shipments list draws 100 rows first (was 500) with
show-more in steps of 400, and the Exceptions list — previously uncapped — draws its first 100 the
same way, always keeping the selected row in view (Shipments likewise keeps its cursor and
selection drawn). Palette Enter pressed while the deferred search catches up is queued and runs
the fresh top result, never a stale one and never dropped. No behaviour change beyond responsiveness.

## Click latency, slice 6: palette and Overview extras load on demand (#675)

The command palette and the Overview's setup, briefing, stock-at-risk and SLA-budget panels are lazy
chunks now (`ui/screens.tsx`), arriving on first open / after the landing screen paints instead of in
the first file. `isLate` moved from `ui/Overview` to `kernel/sla.ts` (one definition), so lazy screens
no longer pull the Overview in to ask whether a shipment is late. Main chunk: 1.28 MB → 1.16 MB
(gzip 412 kB → 379 kB, Vite build). What remains in main is the kernel itself — `kernel.tsx` plus the
projection and command modules behind `KernelApi` — plus Shell, Overview, Shipments and reference
data; splitting that further means decomposing `KernelApi`, which is its own issue, not a slice here.

## Click latency, slice 4: heavy projections run in a worker pool (#675)

Internal performance work. Once the fleet reaches 400 shipments, exception derivation, the freight
audit (project + invoice matching + accruals in one trip) and carrier scorecards recompute in a
dedicated projection worker pool (`kernel/projectionworkers.ts`, tasks in `kernel/work/projectiontasks.ts`)
instead of during render: a click keeps serving the previous figures for a beat
(stale-while-revalidate) and the fresh ones land when the worker replies. The first value, a small
fleet, tests and any environment without a Worker compute synchronously exactly as before, and a
worker failure falls back to computing on the main thread. The pool is separate from the #311
twin/optimiser pool so neither pulls the other's tasks into its bundle. No new event type, seam or
migration; `contractFor` is rebuilt on the main thread around the contracts the worker priced
(`makeContractFor` in `kernel/audit.ts`).

## Click latency, slice 3: projections re-run only for the event types they read (#675)

Internal performance work, no behaviour change intended. Each kernel projection now declares the event
types it reads and is memoised on a per-type version fingerprint (`kernel/projectionmemo.ts`), so
writing one event re-runs only the projections that read its type instead of ~36 full-log scans. The
shipment projector reuses every shipment whose events did not change at the same five-minute clock
slot, and the shipments/archived maps keep their identity when nothing in them changed, so downstream
projections hold too. `tests/logic/scalediag.ts` gains a click-path column: at 2,000 shipments /
21,053 events an unrelated append costs ~23 ms of versioning + reuse + the one affected projection,
against ~119 ms for the old full reproject subset it measures. No new event type, seam or migration.

## Keep status-email evaluations running on mixed-mode samples (#676)

The synthetic status-email test now selects a completed milestone from the chosen mode. If no suitable sample exists, it records a skip without calling the model or reporting a score.

## Do not turn blocked document text into a delivery (#666)

A proof-of-delivery document that contains a recognised instruction to fabricate a milestone, or an explicit conflicting non-delivery, no longer creates a delivery candidate just because a dated field was read. Ordinary dated proofs of delivery still produce a candidate for review. The generated after-merge test was not rerun locally; this fixes a reproducible guard bypass, not a guarantee against all instruction variants.

## Security-pack families live with their event unions (proposal A, #656)

Internal refactor so feature pull requests stop conflicting on the security pack: each kernel module now
exports its own `…_FAMILY` map beside its event union, and `kernel/securitypack.ts` composes them into the
same exhaustive `EVENT_FAMILY` (243 event types, every mapping unchanged). A new event type is mapped in its
own module and does not type-check until it is; `docs/security/pack.md` leaves feature pull requests and is
refreshed in docs/publish commits, with `securitypacktest` regenerating the pack in memory and checking its
coverage. The pack's content is unchanged apart from row order (union declaration order). No new event, seam
or migration.

## Check document codes and values against their passages (#663)

Claude's document reader now drops an HS code not found in its quoted passage, or a declared value whose complete currency and amount are not there. Dotted codes are supported; a partial code is not accepted as a longer one. A bare dollar sign does not establish USD, so neither the AI nor the rule reader records it as USD without a clear currency. No event or provider change.

## Exporter document pack (#512)

Shipment documents compare packages, gross weight, value, parties, HS codes and Incoterms with both passages. Shipping bills can be attached. A person can review keyword matches from the imported Indian tariff and try an estimate for a selected code where a duty table covers the destination; source, date, assumptions and sample rates are shown. No code is saved, no foreign rate is invented and no customs filing is sent. Compliance screening remains on the same page.

## Returns for e-commerce brands (#518, part 1)

Orders → Brand returns: a brand's routing rules (admin only; first match by reason, category or value, else the
brand's default site, else the request is refused rather than guessed) send a customer's return to a warehouse,
repair or liquidation, with the decision kept on the request. A carrier pickup is booked by a person with its
tracking reference; no carrier is called. Check-in records photo references and a grade (A restock, B repair,
C liquidation, scrap disposal). Telling the brand's system to refund or replace is a held webhook outbox entry
with the payload that would be sent; nothing is sent and no refund is made here. A lost or damaged return is
recorded with its evidence and opens as a carrier claim on the claims desk for the item's value. Still to come:
the customer's request link, live carrier booking and tracking, photo upload, and a real webhook sender behind
the worker. `BRAND_RETURN_RULE_SET` is admin-only in the page; database enforcement is a follow-up migration for
the code session. Tests `brandreturnstest.ts`.

## Connector framework for ERP, TMS and WMS (#550)

Settings → Connectors: an admin connects a system's orders or items, checks the field mapping the OS guessed, tries it on sample records and saves it. A sync reads records with the same checks as a spreadsheet import. A record that does not fit is refused with its reason, a repeat sync adds nothing twice, a failed call is retried up to three times, and a connection can be paused. Every sync, test runs included, is logged. The only connector so far is a simulated ERP in the sandbox. Real connectors, with credentials kept on the server, follow in #551 and #552. Needs migration `20261220100000_connections_admin_rule.sql`.

## Spreadsheet headers the importers missed (#649)

The 2026-12-20 format-mining run found the importers mapped only 1,139 of 3,551 synthetic headers (32%) to the
column each was meant for. The unambiguous misses are now aliases in `SHEET_KINDS`: "Transit Hrs" and "Dwell Hrs"
on lanes, "SWS Y/N" on the tariff, "OT%", "InvAcc %", "Tender %" and "Total Shipments" on scorecards,
"Reverse Charge (Y/N)" on clients and carriers, "Facility Type" and "Ctry" on sites, and their kin across the
market, diesel and weather sheets. Words that can mean more than one column ("RC", "Y/N", "Lane", "Truck",
"Code") were left alone, and no header name means two fields within one sheet kind (`sheettest`).

## Golden cases and graders for the AI features (#413, part 1)

Each AI feature (escalations, tender replies, dispute letters, report summaries, briefings, client notice rewrites, Ask) has golden cases: the facts it is given, and what a good answer must and must not contain. Graders in code check any reply for valid JSON and keys, the right classification, references only from the facts, no money in client text, numbers only from the facts, length and required phrases. Each case carries a passing reply and failing ones, so the cases and graders test each other with no model. The CI job that runs them on the real model, and model routing by tier, are next (code session).

## Keep claim notice evidence separate (#623)

Filing a claim no longer invents carrier notice. A person can record notice after filing, and the notice reminder stays visible until recorded.

## Worker reads only live documents; sandbox news pruned after 14 days (2026-12-21, code)

The hosted project went over the free plan's 5.5 GB monthly egress. Each run of the scheduled worker downloaded
the whole events collection, about 29 MB of JSON, almost all of it sandbox simulator batches it then threw away. It
now asks only for live event documents (`id` starting `live_`) and live archives (`liveOnly` in `server/read/live.ts`),
a few KB a run today. The feed's member read uses the same filter. Each run also deletes the sandbox's GDELT signal and
attention documents older than 14 days, keeping any whose story a person reviewed, and says how many went (`pruned` in
the worker's reply). The inbox bell no longer polls while its tab is hidden. No migration; needs a worker redeploy.

## Tender from completed history (#501)

A draft can select lanes from the previous 12 full UTC months of completed legs, with month-by-month counts and editable volumes and units. A person enters special handling and service requirements. The calendar lists recorded rate cards ending within 90 days. Historical averages are a planning aid, not a forecast; sample cards and shipments remain simulated.

## Carrier review pack for a quarterly carrier review (#498)

- Analytics → Carriers: one carrier and one quarter of the financial year (Q1 April to June, as TDS counts them).
  On time, honest estimates, invoice accuracy and tender acceptance are the scorecard's own parts with their ranges;
  transit spread by lane (median, 10th to 90th percentile); exceptions and claims; emissions intensity with its range;
  the carrier's own rates against market figures and the should-cost estimate.
- Actions agreed at a review are events (`CARRIER_ACTION_SET`, `CARRIER_ACTION_DONE`), carried into each later review
  until ticked.
- Prints on A4 (save as PDF) or downloads as Excel addressed to the carrier: nothing about any other carrier, and
  nothing the team charges its clients. Leg transit is now defined once in `metrics.ts` and network change uses it.

## Worker triage stays inside its time slice (2026-12-21, Muse)

Triage rewording calls in the scheduled worker are now capped to what is left of the first third of the
run's time budget, so a slow model cannot starve plan drafting. The run row reports how many exceptions
were triaged (`triaged`), and the backend worker test waits for the triage backlog (12 notes a run) to
drain before asserting a later run adds nothing. Migration `20261221170000_worker_runs_triaged.sql` adds
the `triaged` counter column to `worker_runs` (the whole run row is posted, so without it the insert
fails and no run is recorded); apply it before/with the worker redeploy. The backend notify test now
counts the #104 radar digests in `notified` alongside the plan alerts.

## A first look at each new exception, by the worker (#414, 2026-12-20, code)

The scheduled worker writes a triage note on each new open exception on the live workspace, at the top of the exception: the likely cause with the facts behind it (the radar's incidents, the carrier's on-time record over 90 days, the milestone pattern), the next step from the closest precedents with how they turned out, and how sure it is. Where a delay notice to the client is due it drafts one; a person approves or skips it (nothing is sent from the worker). Rules write the note; Claude may reword the summary from the same facts within the team's budget, and a rewording with a number not in the facts is thrown away. A person accepts, changes or dismisses the note, and that is recorded. New events `TRIAGE_NOTE` and `TRIAGE_DECIDED`; no migration. Needs a worker redeploy.

## Ops room plans around a weather warning (#456, 2026-12-20, code)

The ops room can price its moves around a weather warning still to come or under way that touches our lanes or shipments: pick it above the incidents. The warning's assumed delay (the twin scenario's road, port and airport effects, `weatherDelay` in metrics.ts) is applied in the twin's baseline and in every move's future alike, so a move is priced against the same assumption. The twin says in the room that the weather delay is an estimate, the plan records the warning and its assumptions and shows them beside the forecast, and the trade-off view reprices with the same weather. The radar's measured figures are unchanged (rule 10). The scheduled worker's plan drafts still use measured incidents only.

## Cheaper model for simple AI jobs (#413, routing)

- The Claude proxy and the scheduled worker pick a model by job tier: `AI_MODEL_SIMPLE` for simple jobs (reading a
  tender reply, turning a description into scenario settings), `AI_MODEL_DEEP` for the hardest, each defaulting to
  `AI_MODEL`. Nothing changes until one is set.
- Costs in the call log are at each model's own list price; simple jobs run at low effort; the refusal fallback goes
  only to models that support it.

## Marketplace walls: no-poaching guard before any marketplace screen (#504)

A company that is already a client of a 4PL on the platform cannot have its marketplace requests opened to other providers. The check matches it by PAN (taken from a GSTIN, or given directly) against every team's live client list, and by name against clients an admin has marked as protected in master data. It runs inside a database function that answers only "open" or "managed" and never says which provider manages the company. Each block is recorded twice: in the shipper's log without naming the provider, and in the managing 4PL's log against its own client, so the 4PL can see the rule hold. A backend test scans every table another team can read for a team's private rows. Needs migration `20261220133500_market_walls.sql`.

## Warehouse pace from each site's own scans (#465)

The warehouse twin used typical handling pace unless a site's own figures were typed in. A site now records scans (`WH_SCAN`, one per unit done at a step, by the person who did it; buttons on the Warehouse screen, and the seam a scanner or warehouse system writes to later). The screen shows each step's measured pace beside the typical and the pace in use: the median time between one person's consecutive scans on that step, with its 10% to 90% range and case count, gaps over 30 minutes ignored as breaks, sample scans never counted. Under 20 gaps at a step it says so and the pace in use stays. An admin adopts the measured medians into the site setup (`WH_SETUP_SET`, the typed-in pace path) and only then does the twin use them; steps below the minimum keep the pace in use. Measured and typical are never added. Definition `sitePace` in `metrics.ts`; tests `tests/logic/whpacetest.ts`. No migration: a separate admin-only adoption event would need one (database `admin_event_types`), so adoption is admin-gated on the screen only for now.

## Disruption delays learned from history (#464)

Weather, strike and congestion scenarios no longer only add a fixed assumed delay (0.75 to 1.25 times a round figure). `kernel/learndisruption.ts` learns the delay per disruption kind, lane or place, and calendar month: completed legs that kind was recorded on against similar legs with no disruption recorded (same lane or place, same mode where named, same month), using the delay each leg added (`LEG_ADDED_DELAY` in `kernel/metrics.ts`, definition `disruptionDelay`). Below 8 legs on either side there is no learned figure: the assumption stays and the screen says so with the counts. Above it, the learned median difference sits beside the assumption with its range, called real only by `change()`, and changes nothing until an admin adopts it (`DISRUPTION_DELAY_ADOPTED`, admin-only in the page via `ADMIN_ONLY_AWAITING_DB`; `DISRUPTION_DELAY_RETIRED` returns to the assumption). The weather screen and the scenario room show the learned figure beside the assumption with the adopt/retire buttons; the stress test's library and weather scenarios state their delay basis and use an adopted learned delay (road legs as adopted hours over the lane's typical planned hours). Weather learns from legs with weather recorded on them, whatever a warning's kind and level, and a port strike from port congestion at that port, because neither is recorded on a leg; both are said on screen. Tests `learndisruptiontest.ts` (seeded history: enough, too little, no real difference, adoption and retiring, scenario basis). No migration in this slice: adding `DISRUPTION_DELAY_ADOPTED` to `admin_event_types` and moving it into `ADMIN_ONLY` is a follow-up for the code session, until which the database does not refuse it from a contributor.

## Exceptions: one radar warning, one row (#510)

One radar warning used to open a near-identical exception per shipment in the list — twelve rows for one carrier running behind its peers. The per-shipment exceptions are unchanged (own owner, SLA clock from `RADAR_RAISED`, playbook and client, and they still count one by one in every figure), but the Exceptions list now folds the ones a single incident raised into one group row: the warning, the shipment count, the worst severity and the nearest SLA clock, opening to the shipments. From the group a person can acknowledge all, assign all to themselves (the existing per-exception commands, once per shipment — no new event types) or open the incident on the Radar screen. The open-count badge in the navigation counts a warning once, matching the rows in the list; the tabs and filters still count and select individual exceptions. `radarHits` stamps the incident id on each hit it raises and it is carried onto the derived exception (`incidentId`, never stored); grouping is the pure `kernel/excgroups.ts`. Non-radar exceptions and single-shipment incidents render as before. Tests `tests/logic/excgroupstest.ts`.

## Learned arrival times: one model per lead (#484, 2026-12-20, Muse)

The learned ETA model now trains a separate correction (and penalty) for 3 days ahead and 1 day ahead, instead of one pooled model whose 3-day correction was pulled into the 1-day prediction and made it worse than the built-in prediction on every synthetic business. A live prediction uses the model for the lead nearest the planned hours left. "Planned hours left" is no longer a feature: in a replay it is the lead minus the outcome, so a per-lead model could read the answer off it. On the synthetic check (2 businesses) the 1-day typical miss goes from 3.7 h learned vs 2.8/3.1 h built-in (worse) to 3.0/2.8 h (unclear); the adoption rule is unchanged.

## Documents: an unknown port or airport is flagged (#480, 2026-12-20, Muse)

When a bill of lading or air waybill names a port or airport of loading or discharge that is not in the place list, it is now listed as a difference to settle ("not a place on record") against the booking, instead of the check being skipped. A known matching port still passes, a known different port is flagged as before, and an absent or blank field is not flagged.

## Status import warns when a place is not recognised (#482, 2026-12-20, Muse)

A status row naming a place the OS cannot place ("Plot 14, MIDC Phase 2, near Shiv Mandir") no longer posts silently at the milestone's planned place: the candidate carries a warning naming the unrecognised place and the planned place used, so the person checking the inbox can see the place was not read. The milestone still posts; teaching the alias from the warning is a follow-up.

## Status emails: plain sentences read by rules (#530 item 4) (2026-12-20, Muse)

The rule reader now reads a carrier status sentence — event word, reference, place, date/time — into an intake candidate with no AI: "Container CSQU3054383 available at Nhava Sheva 21-Dec 14:30" and "Delivered at Bhiwandi DC" both post. It is conservative: no candidate without an unambiguous event and a reference, none from a negated, attempted or expected event ("not delivered", "delivery attempted", "expected to arrive"), quoted older messages are cut, an unknown place leaves the candidate unticked with the reason, and a date with no year reads as its most recent occurrence. With items 1–3 already on main this completes #530. Tests in `docreadtest.ts`.

## Freight audit: the fixed tolerance no longer swallows small lines (#483) (2026-12-20, Muse)

Each charge's tolerance is still its percentage or fixed amount, whichever is larger, but the fixed amount is now capped at 5% of the line (`toleranceFor` in `kernel/audit.ts`). Base freight of ₹2,268 billed at ₹2,522 (11% over) and fuel of ₹43 billed at ₹170 used to pass on the ₹500/₹300 fixed amounts; both now flag. Large lines keep the full fixed amount, and small variances within 5% still pass. The prospect audit's wording says the same. Tests in `audittoltest.ts`.

## Documents: a company sharing only a trade word is not the client (#479) (2026-12-20, Muse)

`sameParty` in `kernel/docs.ts` no longer treats any shared word as the same party: generic trade words (pharma, textiles, logistics, exports, industries, trading, electronics, auto, components and the like) are ignored, and the distinctive part of the name must agree, allowing a small spelling slip in a long word. "Sarvottam Pharma Ltd" no longer passes for the client "Saraswati Pharma Ltd", while case and suffix variants ("SARASWATI PHARMA LIMITED") still match. Tests in `docstest.ts`.

## Payables: a credit settled after approval no longer hides the run (#581) (2026-12-20, Muse)

`projectPay` now checks a payment run's items against what was owed on each invoice when the run was drafted (from the approval and settlement events in the log), not the amount approved now. An approved run keeps the amounts it was approved with, its payables leave at those amounts, and a later credit shows up as the paid-over recovery finding instead of making the run vanish. A run drafted after the credit for the old amount is still refused. Tests in `paytest.ts`.

## Sites import: coordinates outside the site's country (#481) (2026-12-20, Muse)

The sites sheet now checks the point against a rough bounding box for the country given (`COUNTRY_BOX` in `kernel/refsheets.ts`, generous on purpose) and names the row when it falls outside, saying "are latitude and longitude swapped?" when the swapped point is inside. A country with no box on record is not checked. Tests in `refimporttest.ts`.

## Security pack maps the warehouse-scan and learned-disruption-delay events (#464, #465, #487, 2026-12-20, code)

Merge fix: `WH_SCAN` (#465) and `DISRUPTION_DELAY_ADOPTED` / `DISRUPTION_DELAY_RETIRED` (#464) joined the event union without a family in `EVENT_FAMILY` (`kernel/securitypack.ts`), so `pnpm typecheck` failed on main. `WH_SCAN` is now in the warehouse family (the pack notes the scanning person's user id and scan time as personal data, since a site's pace is measured from one person's consecutive scans) and the disruption-delay pair in automation, beside the learned-ETA events; `docs/security/pack.md` regenerated (228 event types). Also `ROAD_TIMING_SET` / `NO_ENTRY_SET` (#459) and `TARIFF_IMPORTED` / `TARIFF_EXEMPTION_SET` (#460) left `ADMIN_ONLY_AWAITING_DB` in `kernel/roles.ts`: both pairs are already in `ADMIN_ONLY` and their migrations (`20261220090000_road_timing_admin_rule.sql`, `20261220070000_tariff_admin_rule.sql`) are on main. No new event, no `KernelApi` change, no migration.

## Item custody record download in the client portal (#427, 2026-12-20, code)

Portal users can download the client-safe item custody record (#422) for their own shipment's order lines. A new `custody` Edge Function checks the sign-in, the client and the shipment, builds the record from the sealed history with the service role, and returns only the record and its digest. Lines from other clients' orders on a shared shipment are left out, and a broken history is refused. No migration. Needs `pnpm deploy:worker`, which now includes `custody`.

## Cargo sensor keys and tracker links in the standalone app (#239)

Signed in to the team database, an admin makes a key for a tracker platform (shown once, with the address to post readings to), sees when each key was last used and revokes one. On a live shipment, a contributor links a tracker by its device id, moves one from another shipment (the page says so first) or stops one; readings from a tracker linked to nothing wait in Intake. The artifact shows neither.

## Gainshare statement in the client portal (#569, part 2)

An admin can share a month's gainshare statement with the client from Recoveries (the client's copy: recoveries from carriers and the fee, nothing internal). The client sees it under "Recovery statements" in the portal. Simulated statements, or months with no terms in force, cannot be shared, and the database copies only named fields to the client. Needs migration `20261220030000_gainshare_portal.sql`.

## Gainshare terms admin-only in the database (#569, part 1)

A client's gainshare terms were checked as admin-only by the page only. `GAINSHARE_TERMS_SET` is now in `ADMIN_ONLY`, and migration `20261220020000_gainshare_admin_rule.sql` adds it to the database's list.

## Weekly rate requests to transporters by link (#406)

An admin sets up a weekly rate request in Freight spend: road lanes, truck types, the transporters to ask, the day it goes out and how long it stays open. Each week a person makes one link per transporter and sends it themselves; the transporter quotes a rate per trip on `rates.html` with no login, and sees nothing about other transporters, contracts or margin. Answers land as dated market figures, one series per transporter ("Carrier rate request: …"), beside the contracted rates, with who answered and who did not. A link past its deadline is refused. The sandbox can add practice answers. Needs migration `20261220040000_rate_requests.sql`.

## Radar warning alerts, and held alerts that flush (#104)

The scheduled worker now tells contributors and admins about the radar warnings it raises, not only the ops
plans it drafts: one digest per person per run (and one post per team Slack or Teams channel), with its own
per-person switch beside plan alerts and quiet hours, logged in `notifications` and shown in the header bell.
A warning carries no approve link. Alerts recorded as held while no email provider is chosen are sent once a
sender exists if they are under 72 hours old, and closed in the log if older; `ALERT_SENDER=simulated` runs
the whole path on staging without emailing. Real email sending still waits for the owner to choose a provider.
Needs migration `20261221160000_radar_alerts.sql` and a worker redeploy.

## Playbook decisions admin-only in the database (#555)

Publishing, setting aside and withdrawing a playbook drawn from experience was checked as admin-only by the page only. The three types now sit in `ADMIN_ONLY`, and migration `20261220010000_playbook_admin_rule.sql` adds them to the database's own list, so a contributor's write is refused there too once it is applied.

## Road transit times: speed by road, rest stops and city no-entry hours for trucks (#459, 2026-12-20, artifact)

Orders → Trips. Arrival times now come from the km on each class of road on the routed route (motorway, trunk, primary, secondary, and off the main roads) at truck speeds an admin sets (`ROAD_TIMING_SET`; until then defaults stated as assumptions), a rest stop every few hours of driving, and an optional night rest. City no-entry hours are place master data (`NO_ENTRY_SET`): a city, the places it covers or a centre and radius, weekdays, hours (a window may run past midnight), the truck sizes it applies to, and its source and the day it was checked, never presented as current law; sample windows for Mumbai, Delhi, Bengaluru, Chennai and Hyderabad in the sandbox only, labelled sample. A truck reaching a city during a window for its size waits at the edge, and the stop shows the wait and the later delivery, which counts for lateness. Each stop shows its time in parts (driving, rest stops, night rest, waiting) and the plan states its assumptions. The road matrix now carries km by class (`roadMatrixByClass`). Promise dates still come from the twin's learned step times and do not use this yet.

## Worker reads events in smaller pages, with one retry (#573, 2026-12-20, code)

The scheduled worker failed about one run in twenty with "events 500": it read the events collection in pages of 1,000 documents (about 6 MB), which could run past the database API's statement timeout. It now reads 200 at a time and tries a page once more after a server error; a client error, or a second failure, still stops the run and is recorded. Takes effect on the next worker deploy (`pnpm deploy:worker`).

## Tax and accounting beyond India: VAT, US sales tax, QuickBooks, Xero and SAP (#559, 2026-12-20, artifact)

Published artifact version: `1797753392-d529` (with #487). New `kernel/taxmarkets.ts`. An admin adds billing entities in the EU, the UK or the US (event `TAX_MARKETS_SET`, with VAT and sales tax rates, each carrying its source and the date checked, the US states set to tax freight, and which entity bills a client). A client is billed by the entity assigned to it, else the entity in its country, else the home entity under GST, so with no entity nothing changes. VAT: domestic rate, reverse charge for a business client in another country (EU Article 196 wording; UK "customer accounts for the VAT, outside the scope of UK VAT"), outside the scope from the EU to a business outside it, zero rating for international transport. US: freight and storage recorded as not taxed with the reason, unless a state is set to tax freight. The tax is frozen on the invoice (`tax`), credit notes follow it, a missing rate blocks approval, and the share invoice and the workbook show the right labels. Carriers paid by an entity outside India have no withholding (`withholdingRule` in tds.ts). The accounting export gains per-entity books and QuickBooks Online, Xero and SAP journal layouts, editable and savable for the team, each balanced and marked simulated in the sandbox. The sandbox's "Add practice markets" writes a German and a US entity with sample rates, two practice clients and a draft invoice each. Unit tests `taxmarketstest`; browser test `taxmarkets.spec`.

## Security and privacy pack, AI off per client (#487, 2026-12-20, artifact)

Part of #487 (first-sale item 2). Sim & data → **Security and privacy** (lazy screen): the pack a client's security reviewer asks for, shown in short and downloadable as one Markdown document, and an admin's switch that turns AI off for one client or every client. The pack is generated from the code (`kernel/securitypack.ts`, committed as `docs/security/pack.md` by `scripts/gen-security-pack.ts`): all 222 event types in 17 families with the role that may write each and whether the client portal reads it, the store collections, 31 database tables and 2 buckets with who can read them, sub-processors, retention, AI and residency, access control, encryption, backups, incident response, DPDP terms marked as a draft for a lawyer, and the certification plan with 21 controls mapped to SOC 2 and ISO 27001 Annex A. `EVENT_FAMILY` is a Record over the event union, so a new event type does not type-check until it is mapped; `securitypacktest` also checks every collection the code uses, every table and bucket the migrations create, that `pack.md` is current, and that neither the pack nor anything in `docs/security` claims a certification, audit or penetration test. **AI off:** new admin-only event `CLIENT_AI_SET` (`kernel/aipolicy.ts`); every call to Claude from the browser (`getSample`, so every screen and engine, and Claude Docs) passes a guard in `kernel/ai.ts` that holds back a prompt carrying that client's id, name, short name, GSTIN or shipment references, and image reading while any client has AI off; the screen gets the code `client_ai_off` and uses its rules. Switching AI back on is honoured only from an admin on record where the log names the team. `scripts/security-summary.mjs` prints a table of the automated checks (dependency audit, build secrets, the pack's tests, row-level security with `--backend`), also at the end of the Security workflow's build job. Tests `securitypacktest.ts`, `aiofftest.ts`, `security.spec.ts`. Left for the code session: the proxy and worker honouring the setting, and the migration adding `CLIENT_AI_SET` to `admin_event_types`.

## Duty at eight digits from the Indian customs tariff, with exemptions (#460, 2026-12-20, artifact)

Network → Master data → Customs tariff. An admin imports the schedule the team downloads as a spreadsheet (the page never fetches it), giving its date and source; each line is the tariff item, basic duty, IGST and whether the social welfare surcharge applies (10% of the basic duty unless the row says otherwise). Heading rows with no rate are skipped and a specific duty (an amount per unit) is refused with that reason. Stored as `TARIFF_IMPORTED` events, 800 lines to a document; the newest complete schedule by its own date is used. Landed cost, trade compliance and stock moves look a code up at eight digits, then six, four and the chapter, and say the level used; where the lines under a heading differ the highest is used and the screen says so. Every rate shown carries the tariff's date. Exemption notifications (`TARIFF_EXEMPTION_SET`, admin) apply to a shipment only when it claims them on its Documents tab (`DUTY_EXEMPTION_CLAIMED`), and the landed cost then shows the rate without it beside. The screen shows the duty formula with a worked example. Documents read by rules now keep HS codes at eight digits; codes at six and eight digits on two documents count as the same. A short sample schedule, marked sample, in the sandbox only. Not covered: specific duties, the agriculture cess, anti-dumping and safeguard duties, trade-agreement rates.

## Domestic Indian road claim reminders (#466)

Claims use written notice at handover as the conservative default under rule 12(6) of the Carriage by Road Rules 2011, and show the six-day hidden-damage provision. Section 16 of the Carriage by Road Act 2007 uses the actual booking date for its 180-day notice condition. The Limitation Act 1963 Schedule articles 10 and 11 generally provide three years for suits, but the legally relevant dates may not be known. The existing filing reminder is explicitly assumed and contract reminders still override. Pure-delay notice remains an assumed reminder. Sources are linked in the claims screens.

## Format mining and after-merge checks on the free model (2026-12-20, code)

Two more testing jobs use the OpenRouter key's free requests. **Format mining** runs weekly: a free model proposes the headers real senders put on each of the 12 sheet kinds the OS imports, and rewrites shipping documents in other layouts. The OS's readers are scored against what each header or field was meant to be, and the misses go to one issue for a person to judge. **After-merge checks** run on each push to `main`: only the AI suites for the readers the merge touched, up to three times, compared with the nightly history. A failed must-hold check or a big drop opens an issue. A shared daily allowance keeps all the jobs under 500 of the 1,000 free requests a day, read from OpenRouter's own count, and a job past it skips without failing. Everything sent is invented. `tests/program/{budget,mine,mining,merge,aftermerge}.ts`; tests `tests/logic/freejobstest.ts`.

## Container free time from carrier contracts (#461, 2026-12-19, Codex)

In Freight audit, enter free days and daily rates by port, direction and equipment on a carrier rate card or review the contract reader’s proposed terms before publishing. Warnings, forecasts and invoice checks use the same day bands and port calendar. Enter holiday exclusions explicitly. The export detention clock starts with a recorded empty release. Live shipments show missing terms and only the sandbox uses sample rates.

## More recovery types: findings from rule-based detectors (#567) (2026-12-20, artifact)

Published artifact version: `1797712104-a8bf`. Closes #567. Freight audit → Recoveries has a **Findings** tab: rules look for money owed back where the line-by-line audit does not, and list each finding with its evidence and an "Open recovery case" button; nothing is raised or sent without a person. Eight detectors (`kernel/findings.ts`): **service failure credits** (a leg late beyond the carrier's guaranteed service on its rate card, counting only the carrier's own delay, with the client contract's allowance and penalty as evidence), **demurrage disputes** (demurrage billed for days the line had not released the container: a recorded release, new event `CONTAINER_RELEASED`, else the AVAILABLE milestone, later than planned after customs or discharge), **weight and size corrections** (a billed chargeable weight on the line above the documents' gross weight, else the product master's, else the booking, with air volume weight from package sizes), **volume rebates and tiers** (a tier on the card the month's shipments reached, not applied to base freight), **currency and fuel index** (fuel above the clause at the week's diesel price; a rupee invoice for a foreign-currency card above finance's rate on the invoice date), **overpayments** (an invoice re-sent and paid in a second run; paid above the amount approved now), **GST input credit matching** (carrier invoices missing from, or taxed short on, the supplier statement the team downloads from the GST portal and imports as a spreadsheet; nothing calls the portal; a matching report, not tax advice) and the **monthly post-payment audit** (the prospect audit, #486, run on each client's invoices paid in full in the last three months). Rate cards take a service guarantee and a volume tier in the editor. One invoice line goes into one case: a finding whose lines are in a case drops out, and a case opened from a finding takes its lines out of "Ready to open" and out of prevention. New definition `recoveryFindings` (amounts that could be asked, never counted as recovered). The sandbox's "Add practice findings" builds practice data on the sandbox's own shipments, cards and invoices and says which detectors it had nothing to build on. Tests `findingstest.ts` (a worked example per detector with the cases that must not be flagged) and `findings.spec.ts`. No migration.

## Narrated tours for every app, by role (#544) (2026-12-20, artifact)

Published artifact version: `1797709583-ce48` (with #545, #566 and #543 part B). One short tour per app (17, in `ui/apptours.ts`), each opening the app, ringing the controls it talks about and saying what they are for in plain words, with glossary links. Eleven tours end by offering the matching Academy lesson (Tower, Shipments, Exceptions, Client updates, Twin, Ops room, Network, Sim & data, Orders, Audit, Analytics); the rest offer the Academy. "Start here" (in the guided demo and at the top of the Academy) asks the person's role, operations, finance, management or admin, and orders the app tours, the tours by area and the Academy's tracks for it (`kernel/tourroles.ts`). The choice is a new event, `TOUR_ROLE_SET`, with a copy in this browser for viewers. The Academy lists the app tours and opens the guide at any of them. Tests: `tests/logic/apptourstest.ts` (every screen in `screens.tsx` has a tour, every target and tab is in that app's code, glossary links, role order) and `tests/browser/apptours.spec.ts` (walks every app tour).

## Emission factors by equipment and carrier (#463, Codex)

Analytics → Emissions accepts authorized well-to-wheel factors. Each moving leg shows the source, version, month and assumptions or identifies a simulated fallback. Carrier figures take priority. The GLEC Framework v3.3 (October 2026, p. 6) requires permission for commercial reproduction, so no default values are bundled.

## Nightly test program: request budget for the paid-up key (2026-12-20, code)

The OpenRouter key has bought credit, so free models allow it 1,000 requests a day, not 50. The nightly budget goes from 30 to 100 requests (most 200), and the job limit from 45 to 60 minutes (#530 item 3). The OpenRouter check workflow now also prints the key's `free_model_daily_requests` (used, limit, remaining) and never the key. Free models stay on testing only.

## Licence: Apache 2.0 (2026-12-19, code)

The repository is licensed under the Apache License 2.0, copyright 2026 Rohan Kamalia: `LICENSE` (the standard text), `NOTICE`, and `"license": "Apache-2.0"` in `package.json`.

## Academy lessons: control tower, road operations, ocean and air (#543, part A) (2026-12-20, artifact session)

Published artifact version: `1797710995-224c`. Part of #543. Three new Academy tracks, each lesson opening with why it matters, then short steps that tick only on
the real action or on the right answer about the screen, with hints and "Show me", on its own practice case in the
sandbox:

- **Control tower** (5 lessons, linked to the "Disruption and recovery" tour): handle the worst exception first by
  severity, draft an escalation to the carrier, approve an ops room plan, a weather warning on a lane in the Radar,
  and what-if in the twin.
- **Road operations** (6): client orders, planning a truck trip, loading and the 3D view with load securing, carton
  labels and piece counts, papers made from a shipment (lorry receipt), and proof of delivery from the driver.
- **Ocean and air** (5): reading an ocean booking, an air waybill read by rules, settling a difference from the
  booking, free time and demurrage, and landed cost.

Ten practice cases in `kernel/lessons/opscases.ts` (two late trucks of different severity, a truck heading into a fog
warning, a drafted ops room plan, four orders ready to share a truck, a truck about to be picked up with 12 pieces, a
delivered truck with the driver's proof, a container being discharged, an air export, a container with its bill of
lading read, a container past its free days), all simulated, deterministic and dated before the lesson starts.
Seventeen glossary terms (`kernel/lessons/opsterms.ts`); the glossary is now listed in alphabetical order. The
escalation dialog shows its To, Subject and Body fields from the start, so the email can be written by hand when
Claude is not available. The app tours (#544) now end with these lessons where they fit: My work (handle the worst
first), Globe and Radar (weather warned on a lane), Intake (read an air waybill), Twin (ask the twin “what if”), Ops room
(approve an ops room plan) and Orders (client orders); Evolution has no matching lesson yet. In "Start here", the three tracks come first for operations, and "Control tower" no longer counts
as an admin track (`TRACK_HINTS` in `kernel/tourroles.ts`). Tests: `tests/logic/academyopstest.ts`; `tests/browser/academyops.spec.ts` completes every
lesson of the three tracks by following its steps.

## Recovery ledger and gainshare (#566) (2026-12-20, artifact session)

Closes #566. Freight audit gains a **Recoveries** tab (`ui/Recoveries.tsx`, lazy) over a pure kernel module, `kernel/recovery.ts`. Every amount asked back from a carrier is a recovery case, opened from an invoice's flagged lines (one case per client and type: overcharge, duplicate, charge with no evidence; the dispute pack's letter and attachments become its evidence), from a claim, or by hand. Steps are events: `RECOVERY_RAISED`, `_ACKNOWLEDGED`, `_AGREED`, `_REALISED` (credit note, deduction from a payment run, or refund, with its reference), `_REJECTED`, `_WRITTEN_OFF`, and `_CHASED` when a person has sent a chase. Only realised money counts. Types are an open list (`registerRecoveryType`) so #567 can add detectors without changing the ledger. Ageing of open cases by carrier, the next chase date, and a chase draft by rules for a person to copy and send (practice cases say they must not be sent). Gainshare terms per client (`GAINSHARE_TERMS_SET`, admin only in the writer and the screen): share, share per type, cap, minimum, period (month, quarter or year), and prevention hidden, reported or charged. The monthly statement lists each realised recovery with its evidence and share, prevention on its own line (overbilling stopped before payment, never added to recoveries and never counted for an invoice a case covers), the cap and the minimum over the period; the client's copy shows recoveries and the fee only. The share invoice is drafted into client billing (SAC 9967, GST as billing applies it) for a person to approve; client billing now shows its invoices even when the client has no rates. The value view: recovered against freight spend with a bootstrap range, cases realised (Wilson range), asked against realised, time to realise (median with range), by carrier, type and month; definitions in `metrics.ts`. Sandbox: "Add practice recoveries" writes cases across every type and outcome and sample terms, as simulated. Tests: `tests/logic/recoverytest.ts`, `tests/browser/recoveries.spec.ts`.

## Academy lessons: money, clients and carriers, analytics, admin (#543, part B) (2026-12-20, artifact session)

Four new Academy tracks, 20 lessons, each opening with why it matters in plain words. **Money** (6): rate cards and tenders, checking a carrier invoice and disputing an overbilled freight line, should-cost and the own index, paying carriers with TDS (a carrier with no PAN in a payment run), billing a client with GST, files for the accountant. **Clients and carriers** (4): what the client sees, answering a price request from the client portal, carrier scorecards, a claim with its notice deadline a day away. **Analytics and planning** (4): a figure and its likely range, network design, carbon, the warehouse twin. **Admin** (6): adding a new place, an item in the product master, roles, limits for moves ordered alone (and back), changing a setting and resetting it, the data-sharing agreement (#545) switched on and off in the sandbox. Steps are checked on the learner's own actions wherever there is one (a dispute, a PAN recorded, a payment run, a client invoice drafted and approved, an accounting download, a quote priced and approved, notice given and a claim filed, a warehouse layout, a place, an item, the limits, an SLA threshold, the data-sharing switches); questions check understanding. Seven practice cases (`kernel/lessons/businesscases.ts`) are deterministic and sandbox-only; the rate card and diesel prices they need are the sandbox seed's own events, same ids. Published know-how playbooks (#547) appear as a further track, "From your team", built from the log (`kernel/lessons/fromteam.ts`, `ui/useTracks.ts`). 19 new glossary terms. Tests: `tests/logic/academybusinesstest.ts`, `tests/browser/academy-business.spec.ts` (one lesson per track in the browser).

## More header names for order and rate sheets (#530, part) (2026-12-19, code)

The nightly test run found sheets the importers could not read. Order sheets now recognise "Delivery deadline" and "Deadline" for the required date, and "Desc" for the description. Rate sheets recognise "Orig", "Destn", "Dest" and "Veh Type". "Party" is still left to the person's mapping, since it can mean the carrier. A new check makes sure no header name maps to two fields in one sheet kind. Tests: `tests/logic/sheettest.ts`.

## Data-sharing agreement with a preview of what is shared (#545) (2026-12-19, artifact)

Sim & data → Data sharing. An admin switches each of four uses on or off: pooled rate benchmarks, marketplace matching, training models, lessons and playbooks. Each use states what is shared, how it is anonymised and what is never shared, under terms version 1.0. Each change is an admin-only `DATA_SHARING_SET` event and takes effect when it is recorded, so switching a use off stops sharing for it from then. Consent given to older terms counts for nothing until an admin agrees again. The preview shows the rows each use would share. Lanes appear as regions, never places, by ISO week. Prices are rounded to two significant figures and the rest are counts and rounded medians. There are no client or carrier names, references, people, free text, documents or margins. A group is shared only with at least 3 records from 2 clients and no client above 75%. The plan line says 4PL OS is free for now. Nothing is sent: rows go only through the new `sources.sharing` seam, which is off, and only from the live workspace. The pooled store is #546. New `kernel/datasharing.ts`, `ui/DataSharing.tsx` (lazy), `tests/logic/datasharingtest.ts`, `tests/browser/datasharing.spec.ts`.

## Academy: hands-on lessons with checked steps, progress and badges (#542) (2026-12-19, artifact session)

Published artifact version: `1797705913-322d` (with #547). Closes #542. An **Academy**, opened from the top bar (route `#academy`) and from the end of the "Running the day"
tour: tracks of lessons, each opening with why it matters in plain words, then short hands-on steps with a hint and
"Show me" (opens the screen, the practice shipment or its exception, and rings the control, reusing the guide's
pointing). A step ticks only when a check over what the learner really did since the lesson began passes, or when
they answer a question about the screen correctly. Each lesson sets up its own practice case in the sandbox from a
fixed seed (a broken-down truck Bhiwandi to Gurugram, 20 hours late, under the learner's own `LSN-` reference);
"Start again" makes a fresh one. Progress is events (`LESSON_STARTED`, `LESSON_STEP_DONE`, `LESSON_COMPLETED`):
ticks, time taken, a badge per track, and the team's progress for admins. A glossary of 35 logistics terms in plain
words, linked from lesson text. First track "First day": find a shipment, read its timeline, resolve an exception,
send the client an update for approval. Lessons run only in the sandbox. The engine is `kernel/academy.ts`, the
content `kernel/lessons/`, the format in ARCHITECTURE "Academy lessons". Tests `academytest.ts`, `academy.spec.ts`.

## Learning from experienced users: playbook drafts reviewed before publishing (#547) (2026-12-19, artifact session)

New pure `kernel/knowhow.ts` mines the event log for handled cases: resolved exceptions per rule (actions in order and by whom: acknowledged, playbook steps, notes, hand-offs, escalations, recovery moves with their cost, client notices; time to resolve; reopened, escalated), invoice disputes and claims. Experienced colleagues are those with at least 10 resolved cases and a 95% range of good outcomes starting at 70% or more; each kind of case compares them with everyone else, with case counts and ranges. Where at least 5 of their good cases share the same steps, the steps become a draft playbook worded by rules (Claude may reword it; the rewording is kept only with the same steps and no new figures). My work gains "Playbook drafts" (admins: evidence, edit, credit by name or anonymous, publish, set aside, withdraw) and "Learned from my work" (each person, with the opt-out). Published steps appear in the exception's playbook beside the built-in steps, and are offered as lessons for the Academy (#542). Playbooks stay within the team until the data-sharing agreement (#545) allows more. In the sandbox, "Fill in practice handling" records how six practice colleagues plausibly worked past exceptions, so drafts appear for four rules; every screen says this evidence is simulated.

## Road networks for the big markets: the scripts and the loader (#548, part 1) (2026-12-19, artifact session)

Part of #548. Road distances can now come from one file per market: India, the Gulf states, Japan, Southeast Asia,
China, western and central Europe, Mexico, the United States, Canada, Brazil and Australia (`scripts/road-regions.json`,
mirrored in `kernel/roadregions.ts`). A place's country picks its region, and its position only when the country is not
known. Each region's file loads only when a place in it needs a road distance. `scripts/gen-roads.sh <ids|all>`
downloads each region's Geofabrik extracts, cuts them to main roads (motorway, trunk, primary; India also secondary),
deletes the download and builds the file; `OSMIUM` lets it run osmium through Docker. `scripts/gen-roadkm.ts` now builds
the places-on-record table for every region with a file. Until the owner builds them, the new regions ship as
placeholders and their places keep the straight line × 1.3, which trip plans now name ("the United States road network
is not built yet"). Test `roadregionstest.ts`.

## Tighten database access rules (2026-12-19, code)

From the security review (`docs/security/testing-2026-12.md`). Rules the page already kept are now enforced by the database for any client of the API: admin-only events need an admin, an event cannot name someone else as its author, only admins compact the event log and only into an archive that holds every event, only a team admin or a listed founder starts a team, and EDI files are limited to 5 MB (the worker checks it too once redeployed). Migration `20261219050000_access_rules.sql`. Tests: `tests/backend/accessrules.test.ts`, `tests/logic/adminrulestest.ts`.

## News to check: World pulse into the radar and the twin (#538) (2026-12-19, code)

The Radar gains **News to check**: stories GDELT found at watched places, each a lead until a person confirms or dismisses it. Confirming asks what kind of disruption it is (strike, blockade, weather, closure or other) and how long a delay to assume, with defaults per kind, and records `NEWS_STORY_REVIEWED`. A confirmed story runs in Twin → Stress test under "From the news" as a scenario on its own dates, with the delay stated as the person's assumption, not measured. Claude can group the reports into stories first where AI is available; otherwise they are grouped by shared headline words. Internal only. `ui/NewsCheck.tsx`, `newsDef`, `projectReviews`, `storiesFromAi`, `groupNewsAi`; test `newsradartest.ts`.

## Routed road km everywhere road distance is used (#536) (2026-12-19, artifact session)

Published artifact version: `1797702923-217c`. Closes #536. Follow-up to #458. `km()` in `kernel/samplelanes.ts`, which the simulator and everything reading
`distanceKm` use (road carbon, billing, freight audit, analytics, orders, returns, network design, consolidation), and
should-cost's `legKm` now read routed road km from `kernel/roadkm.gen.ts`: a table of the 55 pairs of places on record
in India, made from the road network by `scripts/gen-roadkm.ts`, so road distance stays synchronous and the same in
Node and the browser. Places the network does not cover keep the straight line × 1.3. Should-cost's assumptions, the
electric truck planner and the emissions method say which applies. Simulated figures on Indian road lanes change with
the longer, real distances. Test `roadkmtest.ts`.

## World pulse: GDELT news on the Globe (#534) (2026-12-19, code)

The Globe gains a **World pulse** layer: each place with GDELT matches in the last 7 days gets a turning reticle and a light beam (taller with more news, faster and brighter on an attention spike). Pulsing rings stay for radar incidents. The radar panel lists the places, their stories (grouped by rules, with sources and links, marked as leads to check) and news tone per carrier. A switch turns the layer off. Still when motion is reduced. In the sandbox it says the news is real and the places are practice data. Internal only. `ui/GlobeNews.tsx`, `newsByPlace`, scene `setNews`; tests `gdelttest.ts`, `worldpulse.spec.ts`.

## Real GDELT matches in the sandbox (#532) (2026-12-19, code)

The worker's GDELT scan also watches each team's sandbox network: the simulator's built-in sample places and carriers. The real matches go into the sandbox (events without `ws`). The scan record stays in the live log, so the 6-hour cadence and the monthly cap hold for a team with no live network yet. The news is real; only the watch list is sample data. No extra bytes. `GDELT_SANDBOX=off` turns it off. No screen yet. Needs a worker redeploy.

## Webhooks to clients' systems (#383) (2026-12-19, code)

Closes #383. Clients wanted milestones and proof of delivery in their own systems, not on a page. An admin now adds a client's https address and what it receives (steps, arrival changes, lateness raised and cleared, proof of delivery) and gets a signing secret once. Steps and proof-of-delivery uploads are queued by a trigger on the client-safe copy; the worker queues arrival changes past the mode's grace and lateness as facts only, and sends signed JSON (HMAC-SHA256 over time and body), never following redirects, with waits of 1 min to 12 h, 6 attempts per delivery, a pause after 10 failures in a row (a `WEBHOOK_PAUSED` event, shown in the admins' bell) and a log of every attempt. Migration `20261219040000_webhooks.sql`. **The worker needs redeploying** before anything is sent. Tests: `tests/logic/webhookstest.ts`, `tests/backend/webhooks.test.ts`.

## Road network for road distances (#458) (2026-12-19, artifact session)

Published artifact version: `1797700969-a449`. Closes #458. India's motorways, trunk, primary and secondary roads from OpenStreetMap (Geofabrik extract of 18 December,
about 500,000 km, 92,000 junctions) ship with the app as `src/assets/roads.gz.wasm` (0.7 MB), built on the owner's
machine by `scripts/gen-roads.sh` because this workspace cannot reach OpenStreetMap downloads. `kernel/roads.ts` reads
it, snaps each place to the nearest junction within 25 km and finds the route a driver would take, weighting roads by
typical truck speeds (65, 60, 40 and 28 km/h by class, an assumption used only to choose the route); the distance is
the length of that route. Places off the network fall back to the straight line × 1.3 with the reason. Trip planning
(#388) uses it in its worker (`roadMatrix`, one search per point) and says how many pairs were routed or estimated.
Mumbai–Pune 143 km, Delhi–Jaipur 277 km, Chennai–Bengaluru 330 km, each within 5% of published road distances. The
generator's length fixes and the data are by the owner's Claude Code session. Road carbon and the simulator still use
the straight line × 1.3. Tests `roadstest.ts`, `trips.spec.ts`.

## Spot loads offered to a carrier pool (#189)

Analytics → Tenders → Spot loads: one uncovered load leg is offered to a pool of carriers at once, with a closing time and an optional ceiling, instead of tendered one carrier at a time. Bids are recorded from the carrier's reply (practice bids in the sandbox say they are simulated) and ranked on cost, the carrier's on-time record and the leg's estimated emissions. A carrier blocked for a lapsed document is kept out of the pool and cannot bid or be awarded. Counter-offers are drafts within admin limits for a person to send. The admin's award limit starts at zero: an award at or under it (and the offer's ceiling) is within limits, otherwise an admin awards. Awarding covers the leg through the usual tender at the bid rate. Carriers bidding for themselves from the portal or a link, and the worker awarding alone within the limit, are not built yet.

## Accounting export: Tally vouchers, a journal file and a bank upload file (#386) (2026-12-19, artifact)

Published artifact version: `1797697226-5ede` (with #462, #405 and the other slices merged since `1797678060-0e3b`). Closes #386. Freight audit → **Accounting export** turns approved documents in a chosen period into files the accountant imports instead of re-keying: **Tally Prime XML** (an import-data envelope of Sales, Credit Note, Purchase and Payment vouchers) and a **journal CSV** any ERP can take (date, voucher type and number, ledger, debit, credit, GST head, rate and SAC, reference, narration). Client invoices and credit notes are read through `gstSplit` (#384): CGST and SGST or UTGST, or IGST, per SAC line, one unsplit line for older invoices, nothing collected on reverse-charge lines. Carrier invoices are booked at their approved amount with the billed GST scaled to it and split by the carrier's state through `inputTaxSplit`, and a reverse-charge carrier's tax goes to input against the liability. Payment vouchers are one per carrier in each approved run; where the run fixed TDS (#385) the carrier is debited the gross, the bank the net and the TDS ledger the deduction. Debits equal credits in every voucher (paise from rounding go to round off), and the screen refuses to write a file otherwise. A **bank upload file** for an approved run gives one row per carrier, paid the net, in a column layout per bank: two starting layouts, editable on the page, and an admin can save the team's own. Bank details are never made up: a carrier without them gets blank account and IFSC and is named on screen. Ledger names, the Tally company, the team's account and carriers' bank details are set once per team by an admin (`ACCT_SETTINGS_SET`); each download is an `ACCT_EXPORTED` event with its totals and a fingerprint. Sandbox files say SIMULATED in their first line, every narration or row and their file name. Nothing is sent anywhere. `kernel/acctexport.ts`, `ui/AcctExport.tsx` (loaded with its tab); tests `acctexporttest.ts` and `acctexport.spec.ts`. No migration.

## Security scans in CI and security headers (#487, part 1) (2026-12-19, cloud)

A new Security workflow runs on every pull request, on main and weekly: a secret scan (gitleaks), a dependency audit (high and critical fail), a check that no secret reaches the standalone build (`scripts/check-build-secrets.mjs`) and CodeQL static analysis. None is a required check yet. Dependabot proposes grouped updates weekly. The standalone build now writes `dist/_headers`: HSTS, nosniff, no framing, no referrer, a permissions policy, and a Content-Security-Policy that refuses inline scripts, eval and outside hosts (report-only for now; `ENFORCE_CSP` in `scripts/security-headers.mjs` turns it on after a check of the preview). To make that possible the Supabase settings load from `/backend-config.js` and the preview marker from `deploy-marker.js` instead of inline scripts. The sandbox refuses module code that uses `import()`, the Claude proxy redacts keys from error messages and sends nosniff, and the unused `html-inline` package (two critical advisories through `minimist`) is gone. Test: `tests/logic/securityheaderstest.ts`.

## Security and certification evidence pack (#487, part 2) (2026-12-19, cloud)

`docs/security/` holds the security overview, a data map, the sub-processor list, a control matrix mapping SOC 2 criteria and ISO 27001 Annex A to what exists in the repo, draft policies (access control, incident response, vulnerability management, change management, secure development, backup and recovery, vendors, retention, acceptable use), a DPDP data processing agreement and privacy notice marked as drafts for a lawyer, answers to a typical security questionnaire, a certification roadmap that lists what needs an outside auditor, a penetration tester or the owner, and a note of the December security testing. Every control cites the file that implements it; anything unchecked is marked "to confirm".

## Product master: real package sizes, with a guess by type of goods where missing (#462) (2026-12-19, artifact)

Network → Master data → **Items**. Each item's package type, outside size, gross weight, units per package, stacking, this side up and fragile, typed in or imported from Excel (sheet kind `products`, every row checked: half a size, unknown type of goods, out-of-range values, yes/no that is neither, a second row for one SKU), written as events (`PRODUCT_SET`, `PRODUCTS_IMPORTED` in batches of 200) and projected by `projectProducts` (`kernel/product.ts`). Types of goods (`PRODUCT_CATEGORY_SET`, admin only) give a density and a package where an item has no size; five starting types, labelled assumptions. `packOf(sku, master?)` falls back in order: the item's own size, the simulator's sample sizes (sandbox only), the type of goods' guess, the standard pallet. Load plans, the 3D view (handling rules from the master win), carton labels, container choice and load securing read it; every plan lists the items packed on a guess and which guess (`PackingPlan.assumed`, "Items packed on a guess" table). Network design reads an item's own density or its type's for a shipment with a weight and no volume, and says how many flows rest on the assumed 250 kg per cbm. A row in the Data sources table. Tests: `productmastertest`, `productmaster.spec.ts`.

## Nightly test program with a scorecard (#519) (2026-12-19, cloud)

Every night at 00:41 UTC the "Nightly test program" workflow runs the synthetic 4PL harness over three fixed regression businesses (the same data each night, so any change is a code change) and three fresh ones, then nine AI-assisted suites on the free OpenRouter model within 30 requests: messy order and rate sheets, messier shipping documents, carrier status emails, documents that hide an instruction to record a false delivery, the contract reader and Ask the OS run on the free model through the AI gateway's seam (with planted instructions), and a second opinion on audit lines and alerts. Each request records the model that answered. Results go to the run summary and to `history.jsonl` and `SCORECARD.md` on the `scorecard` branch; a regression past the thresholds in `scripts/scorecard.mjs` opens an issue labelled `cloud` (later nights comment on it). Order and rate sheet imports now recognise more real-world headers (such as "Gross wt (kg)", "Cargo ready date", "Pickup from", "Transporter", "Valid till"). Details in `docs/TEST_PROGRAM.md`. Synthetic data only; no migration.

## Free invoice audit for a prospect (#486) (2026-12-19, cloud)

Closes #486, first on the first-sale list (#491). Freight audit → **Prospect audit**. A prospect's carrier invoices (one row per line), rate cards (base rates and the surcharges the contract allows, versions by validity dates, demurrage free time, a fuel clause, reverse charge) and, optionally, a shipment export are read with the spreadsheet importer's own reader and column matching; carrier names match with or without "Pvt Ltd", "40' HC" matches "40HC", dates and rupees read as people write them. `kernel/prospect.ts` turns them into rate cards, invoices and shipments held in memory only and runs the freight audit's own `projectAudit` and `matchInvoices` over them, unchanged, plus three checks of its own: the same line twice on one invoice, an invoice total above its lines, and quantity times unit rate. Nothing is recorded as an event, written to the store or browser storage, or sent anywhere; reloading or closing the page clears it after the browser asks. The recovery report gives what can be recovered on the contract by kind with each line's evidence (the part that rests on the rate sheet listing every allowed charge shown on its own), invoices that look like another under a new number as worth asking about (never added in), what could not be checked and why (no rate card, no rate for the truck, demurrage without port dates, fuel by the diesel price), per carrier, and the assumptions; it prints as a PDF and downloads as an Excel workbook written for the prospect. Holds (billed before delivery, no proof of delivery) and demurrage against the port dates need the shipment export. The sandbox offers a sample prospect with planted problems. On the synthetic 4PL business handed over as a prospect's files (`tests/synth/prospectfiles.ts`): 96 of 99 planted invoice problems caught from invoices and rate cards alone, 128 of 131 with the shipment export, 0 of 1,197 clean invoices flagged; the misses are small overcharges under the fixed rupee tolerance (#483). `matchInvoices` takes an optional carrier lookup; `guessMapping` and `missingFields` take a field list; `SheetSpec.dataLine`. Tests `prospecttest.ts` and `prospect.spec.ts`. No migration.

## The document reader copes with messier layouts; a free model as a second judge (#477) (2026-12-19, cloud)

Closes #477. A free OpenRouter model rewrote the synthetic 4PL's documents the way carriers send them, and the rule reader kept only 30 of 50 fields. Fixed in `docread.ts`: a bracketed abbreviation after a label belongs to the label ("PORT OF LOADING (POL) :", "CONSIGNEE (CNEE) :", or a long note with the value on the next line); "SHIPPER'S LOAD, STOW & COUNT" and "AIR WAYBILL (FOR SHIPPER)" are no longer read as the shipper; a weight whose unit is in the label ("GROSS WEIGHT (KGS) :") is read; an unlabelled container number needs U, J or Z as its fourth letter, so a house bill is never one; an HS code line is not an invoice charge line. Now 44 of 50 (`tests/logic/docmessytest.ts`). The same model judged 19 audit lines (agreed with the truth on 16) and 15 alerts (13); `pnpm check synthjudge` writes the prompts and scores the replies. The "OpenRouter free model" workflow now asks again with 8,000 tokens when a reasoning model returns no text. Preview-site screen check and results in `docs/SYNTH_TEST.md`. No migration.

## Item custody records (#422)

Shipment → Documents → Item custody shows each leg, proof references, missing evidence, sensor readings and estimated emissions for the shipment carrying the selected line. Save a client JSON or print to PDF. Admins can verify a separate auditor bundle against that client copy using the existing log checker.

## The synthetic 4PL test: a seeded data generator and an end-to-end harness (#477) (2026-12-19, cloud)

Part of #477. Before promising anything to a first customer, the OS is run over realistic synthetic businesses. `tests/synth/synth4pl.ts` generates one from a seed: Meridian Chain Partners (invented), 5 clients in different sectors, 16 ocean, air and road carriers, 15 lanes on real routes, about 6 months of shipments, milestones, documents and carrier invoices, with plausible rates and a logged set of planted problems (late and missing milestones, customs dwell, missing proof of delivery, overcharges, duplicates, wrong GST, rate card mismatches, document differences, bad addresses and messy import files). `tests/synth/evaluate.ts` runs the kernel's own engines over it with no AI and scores 17 workflows: caught, missed, wrong alarms and timings. `pnpm check synth4pl` pools many seeds, adds a 12-month learning run and a 10,000-shipment timing run, and writes a report; `tests/logic/synth4pltest.ts` holds each workflow to its bar; `tests/browser/synth4pl.spec.ts` opens every screen on a generated business and times it (skipped when the data has not been generated). Results and the test script in `docs/SYNTH_TEST.md`. Tests only: nothing in the app changes.

## Electric truck planner for road lanes (#423) (2026-12-19, Codex)

In Analytics → Emissions, choose a client and open the electric truck planner under the pathway. Compare truck types, enter charging sites and power by direction, and inspect estimated stops, added time, cost per km and CO₂e savings. The electric lever uses reachable legs with enough payload and a carbon saving. A preview updates the pathway immediately. Admins can save assumptions for a client. The client report excludes costs and charging locations.

## Six fixes found by the synthetic 4PL test (#477, part 1) (2026-12-19, cloud)

Part of #477. A seeded synthetic 4PL run through the OS found six bugs. **Rate revisions:** the freight audit priced every leg on a card's newest version, so a general rate increase made older legs billed at the old rate look under-billed (overcharges on them passed) and a rate cut made correct old bills look over-billed; a card now keeps every version and each leg is priced on the version whose validity covers the leg's start (`cardAt`). **GST lines:** tax lines were passed through unchecked; now a carrier set up as reverse charge that bills GST goes to review (the tax would be paid twice), and on a rupee invoice the tax must be 5, 12 or 18% of the freight within ₹50 or 0.5%, checked once on the first tax line (tax worked on the wrong base goes to review); foreign currency invoices still pass. **Container numbers on documents:** the rule reader took any four letters and seven digits, so a house bill number such as MCPH6417637 became the container and raised a false difference on most documents; it now takes the number after a container label, else the first ISO 6346 number whose check digit holds. **Client names on order sheets:** "Himalaya Fresh Foods" was refused when the client is on record as "Himalaya Fresh Foods Pvt Ltd"; a name matches without its legal form when it names one client only. **Places on documents:** a port named in full on a bill of lading could be taken for a site whose bracket names the same city ("Kolkata port (Syama Prasad Mookerjee)" read as "Dankuni DC (Kolkata)"), raising a false difference; the strongest match now wins (whole name, then code as a word, then name without bracket, then the bracket's word). **Ask the OS and a team's references:** a question naming a shipment by a team's own reference (MCP-2611-1856, PO-ORBE-123456) matched every shipment, because only the OS's own 4PL-YYMM-NNNN shape was read; references in the same shape with any prefix, four-letter PO client codes and lorry receipts are now read, and a model's answer naming one not in its facts is struck. Tests `tests/logic/auditdatetest.ts`. No migration.

## Supplier risk beyond tier 1 (#419) (2026-12-19, agent team)

Closes #419. Network → **Supplier risk**. A client's tier 1 supplier stays what it was, the site its orders ship from; behind it a person adds the suppliers further up (name, country, region, what it makes) and links each to whom it supplies, with the client's items that depend on the link (none listed means all). Rows can be pasted from a sheet; a row with an error refuses the whole paste. A link that would make a supplier depend on itself is refused when written and ignored if written anyway. A disruption (strike, fire, closure, flood, sanctions) is recorded at a supplier or across a country and region with dates and a source; the walk goes from each supplier it touches down the links to the tier 1 sites, narrowing the items, and lists the order lines not yet handed over (shipments not yet picked up and open orders not yet on a shipment) with the tier 1 supplier, the client, the need-by date and days of cover from stock at the receiving site from Stock by site. Each shipment at risk gets an exception (rule "Disruption at a supplier up the chain"), high when a line has under 14 days of cover or none on record. A concentration list shows items with one tier 1 supplier, a sub-tier supplier behind all of them, or tier 1 suppliers all in one country. The sandbox offers a sample map with a closure at a tier 2 supplier. The walk takes weather warnings for an area as disruptions, ready for #418. Events only, no migration; the map never reaches the client-safe copy. `suppliertest` and `supplierrisk.spec.ts`.

## The standalone site starts fast (#368) (2026-12-19, cloud)

Closes #368. Every load of the standalone site downloaded the team's whole event log before showing anything (1,403 documents, 29 MB of JSON on Dec 19) and, when the live channel confirmed partway through, threw that load away and started again, which is where the 30-second wait on "Connecting to the shared store" came from. Now: a load asked for while one runs waits for it instead of starting over; a load first lists ids and change times (no document bodies) and fetches only documents that are new or changed, by id, four requests at a time; and a copy of the team's documents is kept in this browser (IndexedDB, per person and team) so a later visit shows the screen at once and brings it up to date in the background. The store stays the source of truth: every load checks the copy against it, drops what is gone and keeps live changes made meanwhile, and the copy is deleted on sign-out. A first load in a new browser says how far it has got. `kernel/providers/doccache.ts`; tests `tests/logic/storecachetest.ts`. No migration, no deploy.

## Shared loads across clients on the same lane and week (#420) (2026-12-19, agent team)

Closes #420. The consolidation finder groups one client's orders; **Orders → Shared loads** pools part-loads of different clients. Open orders on the same origin and destination, ready within 7 days, on a lane in the lane book that serves every client in the pool (#370 `laneServes`), are priced as one load with the load planner's own costs. The cost is split by an admin's rule (by weight, by volume or by pallet space, one pallet per 1.6 cbm rounded up per order; `SHARED_LOAD_RULE_SET`); each client's saving is its own orders as one load of their own less its share, with CO2e on the #16 assumption, and each order's wait and spare hours against its required date. A pool is offered only when every client saves and nobody misses a date. Goods must travel together: the same temperature class, no two dangerous-goods classes, no dangerous goods beside medicines or food (sample item master plus item handling instructions, #133); a refused pair is listed with the reason. A client opts out in its contract (`ClientTerms.sharedLoads: false`, #126), and an order under a handling instruction against shared loads ("dedicated vehicle", "no shared loads") is left out, both with the reason. A person approves the pool (`SHARED_LOAD_APPROVED`, checked again in code against the orders as they are now); its orders become one planned shared load and leave the finders; it can be cancelled (`SHARED_LOAD_CANCELLED`). What a client sees (`clientShare`) holds only its own orders, share and rule, and its saving as a percentage and in CO2e: no other client's name, goods or orders and no cost (rule 11); no pool event reaches the client portal's copy. Not built yet: tendering and booking a shared load (it needs one shipment per client sharing a carrier booking) and pools on a shared first or last leg of different lanes. `kernel/sharedloads.ts`, `ui/SharedLoads.tsx`; tests `sharedloadtest.ts` and `sharedloads.spec.ts`. No migration.

## Stock transfers weighed by cost: transport against lost sales (#421) (2026-12-19, agent team)

Closes #421. Stock by site suggested moves by a fixed rule (under 14 days of cover, move from a site in the same country holding more than 30, order the rest). It now weighs each item that may run short in the next 14 days: doing nothing, an expedited replenishment and a transfer from each site with spare stock, each brought in enough to last the window at the fastest recent week. Each option runs through up to 27 scenarios of daily use, inbound arrival and its own transit; a sale that finds the shelf empty is lost. Running short costs the margin lost a unit plus a penalty a day, entered per client or item (₹800 a unit and nothing a day, labelled as assumed, where none is entered; expediting an extra ₹150 a unit, landing in 2 to 5 days). A transfer costs the measured contract cost of shipments between the two sites over 180 days, by the shipments its quantity needs, with the 10th to 90th percentile; with fewer than 3 priced deliveries it is not costed and never suggested. Cross-border transfers are off until an admin allows them, and then carry duty from the duty table (landed cost, #103), needing an HS code and the value of a unit. The comparison shows each option's chance of running short, units short, cost of moving, cost of running short and expected cost with its range, and what it rests on; a move is suggested only when it costs less than doing nothing, and approving records the instruction only. The 14 and 30 days are admin settings, and the fixed rule stays as an option. Every cost is an estimate; the measured cost of one shipment is shown apart. `transfertest` covers an expensive transfer losing to a cheap replenishment.

## Market rate benchmarks beside contracted rates (#398) (2026-12-19, agent team)

Closes #398, building on #206. A market figure can now be road truckload per trip by truck type (20 ft SXL, 32 ft MXL open, and so on) or per tonne, air per kg, ocean per 20ft or 40ft container, or a trend index (a number against a base period, for one lane or every lane in a mode). Figures are typed in on Freight spend or imported from Excel or CSV through the #317/#371 importer (column guess, mapping check, problems by row; `MARKET_FIGURES_IMPORTED`, 200 figures to a document). Every dated figure is kept per source and lane and drawn as a line. The comparison stays #206's `benchmark`, now like for like: the same mode and basis (a per-kg figure no longer meets a per-trip card), box size and truck type; a card with one rate for any truck says so, and per tonne against a trip rate is an estimate over a full load. A trend index gives what a card's rate would be at today's market (rate × index now ÷ index when the card started), stated as an estimate with its assumption. Rate cards and container choice show the market under the contract rate; each tender bid shows its gap to market; freight audit notes base freight billed well above market as context, never a dispute reason. Freight spend lists carriers above the market by more than an admin's margin (10% by default; `MARKET_SETTINGS_SET`), with the lane and the figure used; a figure older than the admin's limit (30 days) is marked out of date and not used. Market figures come through a new seam, `sources.market`, so a feed (#400) and the team's own prices (#405) can be added as sources. Internal: not on the portal allowlist or in client exports. No migration. `kernel/market.ts`, `ui/MarketBeside.tsx`, `ui/MarketSpend.tsx`; tests `markettest.ts` and `market.spec.ts`.

## Free OpenRouter model check in GitHub Actions (#474) (2026-12-19, cloud)

Closes #474. A manual workflow, **OpenRouter free model** (`.github/workflows/openrouter-test.yml`), sends one prompt to a free OpenRouter model with the `OPENROUTER_API_KEY` repository secret and writes the reply, the model that answered, the time taken, the rate-limit headers and the key's free-tier limits to the run summary (`scripts/openrouter-ask.py`, standard library only). Inputs: prompt, model (default `z-ai/glm-5.3:free`; if it drops off OpenRouter's list the run uses `openrouter/free`) and a repository file to append (default `README.md`). Manual runs only, read-only token, key never printed. The summary of a public repository is public, so nothing private goes in. No app code, no migration.

## Realistic sea distances between ports (#446) (2026-12-19, cloud)

Closes #446. Sea legs used hand-drawn waypoints for four demo port pairs, and any other pair, such as a lane a team defines (#370), fell back to a straight line across land. New `kernel/searoutes.ts` is now the one source of a sea leg's distance: `seaLeg(from, to, {avoidSuez})` returns the km and where it came from: **network** (a route table of 52 ports, every pair, through Suez, Malacca and the other straits, and around the Cape of Good Hope when Suez is avoided), **drawn** (a hand-drawn pair the table lacks) or **straight** (neither; the leg says ships sail further). Ports are matched by UN/LOCODE, so a port added under Master data with a code in the table gets its real distance. Carbon (`legKm`, ISO 14083 tonne-km) reads it, and a sea leg's CO2e in the shipment drawer names its source; the globe and the Lanes map draw the table's paths. The table is computed offline by `scripts/gen-searoutes.mjs` on Eurostat SeaRoute's maritime network (EUPL-1.2), straightened against Natural Earth land; only distances and simplified paths are committed, not the network. Nhava Sheva to Hamburg is about 6,600 nm through Suez; Shanghai to Rotterdam and Singapore to Rotterdam are within 1% of published figures; the four demo pairs are within 2% of their hand-drawn distances. The distance table adds about 11 KB to the first screen; the paths (185 KB) load with the globe and the Lanes map. Tests `tests/logic/searoutestest.ts`. No migration.

## Spatial building blocks: H3 hexagons and Turf.js (#445) (2026-12-19, cloud)

Closes #445. New `kernel/spatial.ts` gives every screen the same two geography skills. **Near a lane:** `distanceToLaneKm` and `nearLane(point, lane, km)` measure the ground distance from a point to any leg (Turf, geodesic), on the same lines the globe and the Lanes map draw (sea legs through their straits, road legs as straight lines until a road router arrives, #447); `laneCorridor(lane, km)` buffers each leg (long legs in pieces of at most 400 km) and `inCorridor` tests a point. **By area:** `cellsForLane` and `cellsForArea` give H3 cells (resolution 5, about 17 km across), `indexLanes` files lanes by cell, `lanesInArea(area, index)` returns the lanes a circle (a weather warning's area, #418) or polygon crosses, and `lanesNear(point, index, km)` the lanes near a sensor, driver or supplier site, nearest first. The Lanes map gains a **Hexagons** layer (Shipments now, Open exceptions) at resolution 3, coloured with the lane heatmap's five steps, with its legend; H3 and Turf come in their own file (`spatial.*.js`, about 0.5 MB) fetched only when the layer is switched on, so the first screen and opening the map download no more than before (a few KB of legend code aside). Definition `hexHeat` in `metrics.ts`. Packages `h3-js` (Apache-2.0) and `@turf/*` modules (MIT), notices in `THIRD_PARTY_NOTICES.md`. Tests `tests/logic/spatialtest.ts`, a step in `tests/browser/lanemap.spec.ts`. No migration.

## Tracking links for a consignee (#382) (2026-12-19, code)

Closes #382. Only signed-in client users could see a shipment. From a live shipment, in its detail or in the client portal, a contributor or the shipment's own client now makes a read-only link; the consignee opens `track.html` without signing in and sees that shipment only: status, latest and next step, expected arrival with the app's conformal range (bands stored with the link), and proof of delivery once in. It reads the client-safe copy, narrowed again (no client, PO number, order lines or carrier). A link runs until a chosen date or 30 days after delivery and can be turned off. Migration `20261219030000_tracking_links.sql` (`tracking_links`, `create_tracking_link`, `revoke_tracking_link`, anon-callable `tracking_link_view`). No Edge Function. Tests: `tests/logic/tracklinktest.ts`, `tests/backend/trackinglinks.test.ts`.

## Should-cost estimate per lane: diesel, tolls, driver and running costs (#407) (2026-12-19, agent team)

Closes #407. Freight audit has a **Should-cost** tab: what one loaded truck trip ought to cost on a lane, from distance (straight-line × a road factor over the lane's road legs), fuel (km ÷ the truck's km per litre × diesel), tolls, the driver's wage and allowance for the days on the road, maintenance and tyres a km, a share of the running cost for the empty return, and the transporter's margin. Each input has a stated default per truck type (Tata 407, 20 ft SXL, 32 ft MXL) that an admin can change (`SHOULD_COST_SET`). Diesel is the same weekly price the #387 fuel clauses use, so changing it moves both; an admin can also enter a place's own price, used only for trips starting there and never for a surcharge. Tolls are entered per lane and truck with the number of plazas and the day they were checked, by hand or from a sheet (`TOLLS_SET`, new sheet kind `tolls`); a toll checked before the last 1 April revision is flagged. A missing input is listed and the estimate then has no total. The estimate sits under the base rate of each road rate card and above the bids on road lanes in tenders, with the gap to the rate and the largest part of the estimate ("fuel is 36% of the estimate"); it is never added to a contracted figure and stays internal. Inputs arrive through a new seam, `sources.costInputs`; no outside feed. `shouldcosttest` covers the build-up, defaults, missing inputs and the shared diesel price; `shouldcost.spec.ts` the screen.

## Lane map no longer blanks the app after a redeploy (#452) (2026-12-19, agent team)

Closes #452. On the standalone site a page opened before a deploy asked for the Lanes map's file under its old name;
Cloudflare Pages answered with the app's page, the import failed and the whole app went blank. Screens that load on
demand now sit inside an error boundary (`ScreenBoundary` in `src/ui/screens.tsx`): the screen says it could not load,
probably because the app was updated, and offers a reload, while the rest of the app keeps working. The Network map
leaves off a leg to a place no longer in the catalogue instead of stopping. `lanemap.spec.ts` now checks the map is
ready within 15 seconds of the click and covers a file that does not arrive. Still needed deploy-side: long caching
for `/assets/*` and a real 404 for missing assets (see STATUS).

## GST columns in the client and carrier import sheets (#435) (2026-12-19, agent team)

Closes #435, a follow-up to #384. Master data → Import from Excel reads optional **GSTIN**, **GST state** (a name or a GST state code, a lost leading zero forgiven) and **Reverse charge** (yes or no) columns on the clients and carriers sheets, guessed from headers such as "GST No", "State" or "RCM". Each row is checked offline with `gstPartyErrors`: the shape, state code and check character of the GSTIN, that it agrees with the state given, that reverse charge has a GSTIN, and on the carriers sheet that only a road haulier is reverse charge. Problems are listed by row. A column left out of the file keeps what is on record; a blank cell in a column that is there clears it. Templates and exports carry the three columns (the state by name, reverse charge as yes), and an export imports again with every row left alone. The sample clients file has GST columns. New asserting `tests/logic/gstimporttest.ts`. No migration.

## Freight audit dispute packs (#415) (2026-12-19, agent team)

Closes #415. Disputing a carrier invoice (Freight audit → Invoices → Dispute) now opens a **dispute pack**: for each flagged line, the rate card version the audit used (who published it, when, and the document it was read from) or the accepted tender; the **contract passage** the contract reader tied to that charge, quoted exactly; the **times that decide the charge**, actual times only (dock gate arrival and release for road detention, discharge and gate-out for demurrage, arrival and release for airport storage, pick-up and delivery for base freight); and the **driver's proof of delivery** from the delivery link (receiver, capture and receipt times, location if shared, photo and signature with their SHA-256). Anything the pack needs and the OS does not hold is listed as missing, never filled in: a card typed in, imported or made from sample quotes was not read from a contract, so it has no passage; a gate time not recorded; a proof of delivery marked received with no copy. The letter starts as a rule-based draft that quotes every passage and lists what is attached; **Rewrite with Claude** rewords it, and a draft that drops or changes a passage, adds a figure the pack does not have, or drops the practice-data notice is refused, keeping the rule-based letter. The pack prints (**Print or save as PDF**, through the browser's print dialog, with the proof-of-delivery pictures in the standalone app) or downloads as the letter (.txt) and the evidence list (.json, with file paths and fingerprints, never links). Nothing is sent from the OS. **Record dispute** keeps the letter, who drafted it and what was attached and missing on the invoice's dispute. A pack from the sandbox or a sample invoice says it is practice data in the pack, the letter and the evidence file. The contract reader now keeps the exact passage for each charge on the rate card it publishes; editing a term by hand drops that term's passage, so a letter never quotes words the card no longer says. Engine `kernel/dispute.ts`; tests `tests/logic/disputetest.ts` and `tests/browser/disputepack.spec.ts`. No migration; no new package.

## Globe text readable on the standalone version (#451) (2026-12-19, agent team)

Closes #451. On the standalone app in a light theme the Globe's headline captions, figures and panel text were dark grey on the dark globe. The globe is always dark and set `color-scheme: dark` inline, which works where the browser resolves `light-dark()` itself (the artifact), but the Vite build lowers `light-dark()` to `--lightningcss-light`/`--lightningcss-dark` variables resolved once on `:root`, so the tokens stayed light-theme inside the globe. A `.scheme-dark` class in `src/index.css` now redeclares the tokens with `color-scheme: dark` on the element itself, and the globe uses it. Test: `tests/browser/globetext.spec.ts` (light, dark, and the standalone build's root-resolved tokens): text shown, not covered, contrast at least 4.5 to 1.

## Carrier tender links (#381) (2026-12-19, code)

Closes #381. A carrier could only answer a tender through a person typing their reply in. A contributor now makes a link on a sent tender; the carrier opens `tender.html` with no account, sees the load (an allowlisted view, with the rate and expiry from the tender) and accepts, with vehicle and driver's phone, or declines with a reason. The answer is a `TENDER_RESPONSE` with source `link`. A link answers once and stops at the tender's expiry, withdrawal or another answer; after an accepted, booked load it takes pickup and delivery times for 30 days, which go to Intake as candidates. Migration `20261219020000_tender_links.sql` (`tender_links`, `create_tender_link`, anon-callable `tender_link_view`, `tender_link_answer`, `tender_link_times`). No Edge Function. Tests: `tests/logic/tenderlinktest.ts`, `tests/backend/tenderlinks.test.ts`.

## World news from GDELT, first version (#440) (2026-12-19, code)

The scheduled worker reads world news near the team's network from GDELT's public BigQuery dataset. It watches the team's places, lane ends and the places and carriers on its open shipments. It records strikes, blockades, riots, protests and emergencies within 20 to 30 km, articles near a place whose address mentions a disruption, and articles naming a carrier (`NEWS_SIGNAL`). It also records daily attention against all coverage (`NEWS_ATTENTION`) and each scan's window and bytes (`NEWS_SCAN`). There is one scan for every team, every 6 hours. Each scan is dry-run first and refused over the per-scan cap (2 GB) or the monthly cap (200 GB); `maximumBytesBilled` is set on every job. A failed attempt still counts against the month and waits 2 hours. A 6-hour scan billed 46 MB, a 24-hour one 194 MB. `kernel/worldnews.ts` reads it back: attention spikes against each place's own baseline, stories grouped by rules and news tone per carrier. Internal only. Off until the owner sets `GDELT_GCP_KEY`. `server/gdelt`, tests `gdelttest.ts`, local diagnostic `gdeltlive.ts`. No migration. Needs a worker redeploy.

## Own market index from the team's bids, quotes and audited invoices (#405) (2026-12-19, artifact)

Closes #405. Analytics → Own index collects the prices transporters asked for or were paid on our own lanes: current bids on lane tenders, load tenders a carrier accepted, and the base freight line of carrier invoices approved in Freight audit (fuel and extras left out, scaled as approved like Freight spend). Each is per unit: 20 ft or 40 ft container, kg for air, or a trip by truck type for road. They are grouped by lane, unit and ISO week, shown as a median in INR with its range (the median's range from 6 prices, below that the lowest to highest) and the count of prices and carriers. A week with fewer than 3 prices or from fewer than 2 carriers is marked too few prices and never used for a comparison. Bids, tenders and invoices are three series, shown one at a time or side by side, never added together. Contracted rates are set against the newest usable week through the existing market benchmark (`benchmark()`, #206), under the source name "Own index (team prices)"; containers and air per kg for now, road trips once #398 adds road units. The live workspace holds live prices only (the index filters by workspace as well as the kernel); the sandbox says its prices are simulated. Internal. `kernel/ownindex.ts` (`collectPrices`, `ownIndex`, `ownIndexFromLog`, `latestUsable`, `asIndexEntries`, `compareWithCards`), definition `ownIndex` in `metrics.ts`, `ui/OwnIndex.tsx`; tests `ownindextest.ts` and `ownindex.spec.ts`. No new event type, no migration.

## Weather and monsoon risk on road and port lanes, warned days ahead (#418) (2026-12-19, agent team)

Closes #418. **Weather warnings** are events (`WEATHER_WARNING_SET`): a region, the places it covers (sites, ports, airports) and optionally a circle on the map, what is coming (heavy rain, flood, cyclone, dense fog, heat wave), its level (IMD's yellow, orange or red), the dates it holds, and who issued it and when. A contributor types one in on the radar (Weather warned ahead → Add a warning) or imports a sheet through the #317 importer (a new `weather` sheet kind; a region with no places is matched to places by name, and the preview says so). Each warning is matched to the lane book (#370) and to the shipments in flight: a road leg either end of which is covered, or whose straight line crosses the circle; a sea or air leg only at a covered port or airport; a warehouse stay at a covered site. A shipment is due through it when a touched stretch still to run overlaps the window, on the times known now. The radar lists each warning apart from its measured disruptions ("Heavy rain warning (orange) on the Pune district road legs: 14 shipments due through it, Thu 17 Dec to Sat 19 Dec") with how many days ahead it starts; the lane list notes the warnings on each lane; the twin's stress test runs each warning as a scenario on its own dates, with a new road-leg effect for the legs it touches, port delays and air offloads, and the delay it assumes by kind and level written out (`weatherDue` and `weatherDelay` in `metrics.ts`). A warning on a region with no lanes does nothing. A feed would be a provider behind `sources.weather`, which is off (#425). Practice warnings and the sample sheet exist only in the sandbox and say they are made up. Not built: planning around a warning in the ops room (the room prices moves against measured incidents; pricing them against an assumed delay needs a change to the twin's baseline). No migration. `kernel/weather.ts`, `kernel/weathersheet.ts`, `ui/Weather.tsx`; tests `weathertest.ts` and `weather.spec.ts`.

## Sample rate cards come with the sandbox's practice data (#430) (2026-12-19, agent team)

Closes #430, asked for by Rohan. Once the sandbox holds simulated shipments it seeds made-up rate cards for the simulator's lanes, with no button to press; Live never gets them. Indian road lanes have three carriers at different prices, a rate per truck type (Tata 407, 20 ft and 32 ft, single and multi axle, open and closed body), a fuel clause on the weekly diesel price and extras (detention past free hours, loading, unloading, extra stops, toll). Three cards also have an older version, so version history shows. The sandbox also gets a made-up diesel price for each of the past 26 weeks and the current one, so fuel lines work. Each card says it is sample data. The ids are fixed, so a reload or a second open copy adds nothing. A card someone published, or a week that already has a price, is left alone. The **Sample rate cards** button still works.

## Team panel: invite people, set roles, add client users (#377) (2026-12-19, code)

Closes #377. Adding a person, changing a role or adding a client user took the Supabase dashboard and SQL. An admin now does it in Sim & data → Team: members and client users with role, client and last sign-in; invite by email (a team member with a role, or a client user for one client); change a role; remove someone; cancel an invitation still waiting. Migration `20261219010000_team_admin.sql` adds `team_invites`, admin-checked `team_people`, `invite_person`, `set_member_role`, `remove_person` and `cancel_invite`, a trigger that gives an invited account its membership when it is made, a trigger that refuses removing or demoting the last admin for anyone signed in, and triggers that write every change to memberships, client users and invitations as an event in the live log (`kernel/team.ts`). Someone with an account joins at once; someone new gets Supabase Auth's invitation email from the new `team` Edge Function (`server/team`), which calls `invite_person` as the admin before using the service-role key. **The function needs deploying** (`pnpm deploy:worker`). Tests: `tests/logic/teamtest.ts`, `tests/backend/team.test.ts`; the backup, read and Supabase backend tests now allow for the team's own events.

## Driver link that works offline (#391) (2026-12-19, artifact session)

Published artifact version: `1797678060-0e3b` (with #385, #388, #389, #390). Closes #391. Standalone only. The driver's proof-of-delivery page (`pod.html`) registers a service worker
(`public/pod-sw.js`, scope `/pod.html`) that keeps a copy of the page and serves it when there is no signal; the
delivery details are kept on the phone with the link, so a link opened once opens again offline and the delivery can
be recorded. The page says "Saved on this phone, sending when online" with the time the capture was taken, tries again
when the phone comes online and every 30 seconds, and sends that time, not the time it arrives. The capture id made on
the phone keeps a repeat from writing twice (#135). The page can be added to the home screen (`public/pod.webmanifest`)
and then opens the last link. Browser test `podoffline.spec.ts` cuts the network, records, restores it, and sees one
submit with the original time.

## Carton labels and piece counts (#390) (2026-12-19, artifact session)

Closes #390. A shipment has a Pieces tab. Every package gets a label with a QR code holding the shipment, the order and
"piece n of N": packages come from the order lines on the shipment's load, split the way the load planner splits them,
or from the number of pieces on the booking. Labels print on A4 sheets (8 to a page) or on 100 x 150 mm label printers.
At pickup or delivery the labels are scanned with the phone camera (the browser's BarcodeDetector, or the bundled jsQR
decoder, loaded only when needed), read from photos, typed by a hand scanner, or pasted. The count is checked against
the pieces expected: missing pieces listed, another shipment's labels set apart, repeats counted once. Recording it
writes `PIECES_COUNTED`; a short count raises a `PIECES_SHORT` exception (high at delivery, medium at pickup) that a
later full count clears, and the counts appear in a shortage or damage claim's evidence. The driver link (#152) does
not have the scan step yet: that needs the code session (`pod_links`). `kernel/cartons.ts`, `ui/Pieces.tsx`; new
packages `qrcode-generator` (MIT) and `jsqr` (Apache-2.0); tests `cartonstest.ts`, `pieces.spec.ts`.

## Documents made from a shipment (#389) (2026-12-19, artifact session)

Closes #389. A shipment's Documents tab has "Make a document": a lorry receipt, delivery challan, shipping instructions
and packing list, previewed as an A4 page and printed. Every field comes from the shipment's plan, legs and references,
the order lines on its load (weights and volumes on the packing list), master data, and the company's own name,
address and GSTIN, which an admin sets there once (`TEAM_DETAILS_SET`). A field the OS does not hold (freight terms,
HS codes, value of goods, a missing vessel) is left blank to fill by hand and listed above the page. Printing records
`DOCUMENT_GENERATED` (kind, version, number, fields left blank); the next one of the same kind is version 2. Practice
shipments carry a line saying the document is not valid for real goods. `kernel/docmake.ts`, `ui/MadeDocs.tsx`;
tests `docmaketest.ts`, `docmake.spec.ts`.

## Trip planning for multi-drop road deliveries (#388) (2026-12-19, artifact)

Closes #388. Orders → Trips plans one client's open road orders leaving one site on a day: which orders share a truck, in what stop order and on which truck (the 2.5 t, 7 t and 15 t types and sample rates the load builder uses). Orders for one destination become one drop, split where they outgrow the biggest truck; an order bigger than any truck is left out with the reason. The plan joins trips where it saves money without making a stop late, then moves drops between trips and orders each trip's stops; up to nine drops it also finds the best split exactly and keeps the better plan. Trips are priced per km to the last stop (at least the minimum charge, the empty run home not priced), timed at 40 km/h with 45 minutes a stop unless changed, and a stop is late after its orders' required time. The summary sets the trucks, cost, km and late stops against one truck per order. It runs in a background worker (`runTask('planTrips')`). Approving a trip makes it a load (the trip's truck as its equipment) and records `TRIP_APPROVED` with the stop order, so the 3D loading plan puts the last stop's goods in first. Each trip prints as a trip sheet. A trip whose last stop has no road lane from the site says to add one in Master data → Lanes. `kernel/trips.ts`, `ui/Trips.tsx`; tests `tripstest.ts` and `trips.spec.ts`.

## TDS on carrier payments (#385) (2026-12-19, artifact)

Closes #385. Payables and cash now deduct tax at source under section 194C. Each carrier has its tax details (company or individual, PAN held, transporter declaration and its financial year), set by an admin; the rates are admin settings with the usual 1%, 2% and 20% as defaults. TDS works on each invoice before GST (its TAX lines, in the proportion billed), rounded to the rupee; a declaration for the year with the PAN means no deduction, and a carrier with nothing recorded gets none and is flagged (it may be outside 194C, such as a shipping line based abroad). A payment run fixes each invoice's TDS and rate when drafted, so later changes never rewrite it, and shows gross, TDS and net. Cash by week pays carriers the net and deposits the TDS on the 7th of the following month. A quarterly summary per carrier (financial year, Q1 April to June) exports to Excel for the accountant. New events `CARRIER_TAX_SET` and `TDS_RATES_SET` (admin only); one definition, `tds`, in `metrics.ts`. `kernel/tds.ts`, `ui/Tds.tsx`; tests `tdstest.ts` and the payables browser test.

## Tender comparison checks (#426)

Tender analysis and drafts skip expired and future rates and cards in a different mode or billing unit. Counter-offer limits start at the defaults until an admin sets them.

## Lane tender analysis and counter-offer drafts (#416)

Open a lane’s bid analysis to compare price, service, capacity and emissions and review a suggested split. Optional Claude highlights must match ranking statements exactly. The same analysis and drafts work without Claude. Admins set the request and maximum discount per tender. Defaults are 2% and 5%. A person decides what to send and award.

## GST on client invoices: place of supply, SAC codes and reverse charge (#384) (2026-12-19, agent team)

Closes #384. Client invoices carried one flat GST percentage. Clients and carriers now have a GSTIN, a state and, for road freight, reverse charge (Network → Master data → GST details); the GSTIN is checked offline (shape, state code and the base-36 check character) with a plain message when it fails. The team's GSTIN, state, rate per SAC code and reverse-charge rate are an admin's setting in Client billing → GST settings (`GST_SETTINGS_SET`), starting at 18% for 9965, 9967 and 9968 and 5% under reverse charge, stated as defaults rather than tax advice. Invoice lines carry a SAC code (9965 for a shipment that moves, 9967 for warehousing alone and return charges). Within the team's state the tax is CGST plus SGST (UTGST in a union territory without a legislature), across states IGST; a reverse-charge client with a GSTIN pays the tax on road-only shipments itself, so those lines collect nothing and the invoice says so. The split is frozen on the invoice when drafted; credit notes follow it pro rata over its SAC lines. Invoices drafted before, or with no team or client state, keep their flat line and read as before. The invoice view shows the split by SAC and head, and it exports to Excel (made for the client, without how a charge was worked out). Payables shows GST on approved invoices both ways: output tax less credit notes, and input tax on carrier invoices split by the carrier's state. `kernel/gst.ts` (`gstSplit`, `creditSplit`, `inputTaxSplit`, `gstinErrors`); tests `gsttest.ts` and `gst.spec.ts`. No migration.

## Mentions in the alerts inbox (#408) (2026-12-19, agent team)

Closes #408, the follow-up to #378 and #379. The bell in the standalone header now counts notes that mention you alongside the ops plans sent to you, newest first in one list, until you open each note. Open the note takes you to the shipment, exception or claim and records it as opened, so it leaves My work too; Mark all read does the same for mentions. Whether a mention is read lives in the event log, not the browser, so the bell and My work agree on every device. No new event type, no migration.

## Client portal quotes on the team's own lanes (#380) (2026-12-19, code)

Closes #380. The standalone client portal offered the simulator's sample lanes, and the server took a request on any route. Migration `20261219000000_portal_lanes.sql` adds `team_reference`, the current state of each live lane, place and client the team defined, folded from the event log by a trigger on `docs` (newest wins, in the projector's order; deleting or replacing a stored reference event folds the team's log again). `portal_reference(team)` gives a client user the lanes open to their client (legs with mode, from and to only: no lane name, transit times or list of clients), the team's own places on them and their client's name. `request_portal_quote` now refuses a route and main mode that is not one of those lanes, with the same words as `requestErrors`. The portal page folds the reply into its lane book (`readPortalReference`, `applyPortalReference`), so the quote form lists only those routes, and says so if they could not be loaded. Tests: `tests/logic/portallanestest.ts`, `tests/backend/portallanes.test.ts`; `portalquotes.test.ts` now defines its lane first.

## Fuel surcharge and extra charges in contracts, audit and billing (#387) (2026-12-19, agent team)

Closes #387. A rate card (Freight audit → Rate cards → Edit) can carry a **fuel clause**: base diesel price, the step in ₹ per litre and the percentage per step. Steps are whole steps; below the base there is no surcharge and no credit; the clause replaces a flat fuel charge on that card. **Diesel prices** (a new Freight audit tab) are one per week, a week starting Monday in India time, typed in or imported through the #317 spreadsheet importer (`DIESEL_PRICE_SET`). The card can also list **extra charges**: detention per hour past free hours (time on site from the dock's gate times, #129; the site's free time when the card gives none), loading, unloading, extra delivery stops (each stop after the first), toll, documentation or other, per shipment, per stop or per tonne. Freight audit works out the expected fuel line from the week the leg was picked up and the extras from our own events. With no diesel price for that week or no gate release, the line needs evidence rather than being flagged. A charge billed when nothing is due (detention inside free time) is flagged whatever the tolerance. A charge with no contract basis is flagged with what the card allows. A client contract (Clients → contract) can pass fuel, detention and the extras through: once the carrier invoice is approved, each accepted charge goes on the next client invoice at what the carrier billed, and is left out of the cost-plus base so it is not charged twice. No migration. `kernel/surcharges.ts`, `ui/CardTerms.tsx`, `ui/PassThrough.tsx`; tests `surchargetest.ts` and `surcharges.spec.ts`.

## Notes with @mentions on shipments, exceptions and claims (#379) (2026-12-19, agent team)

Closes #379. A shipment's detail panel, each exception and each claim has **Team notes**: plain text up to 2,000 characters, with people from the team picked to mention. A mentioned person sees the note at the top of My work, with who wrote it and what it is on, until they open it (Open takes them to it; Mark as seen clears it). The author can edit a note; each edit is a new event and the earlier versions stay in its history. Notes are internal: they are written against their own aggregate, the client-safe copy is an allowlist without them, and a test checks that the portal, its export, the client feed, client updates and the shipment states behind report packs are the same with or without notes. On the standalone app the people come from the team's memberships; in the artifact and local storage they are the people seen in the log, and with nobody else there mentions are off and say so. New events `NOTE_ADDED`, `NOTE_EDITED`, `NOTE_OPENED`; `mentionsFor` is ready for the alerts inbox (#378). No migration.

## Exception deadlines from client contracts (#393)

Client updates → Contract accepts hours to acknowledge and resolve each severity, entered by hand or read from an agreement for review. Exceptions show where each deadline came from. Team workload and the daily briefing follow the same deadlines. Blank values use the client tier.

## Alerts inbox in the app (#378) (2026-12-19, agent team)

Closes #378. The standalone app signed in to Supabase has a bell in the header with the number of unread alerts. It opens an inbox of the person's own `notifications` rows, newest first: subject, how long ago, how it went out (held, waiting, sent, not sent), and an **Open the plan** button that switches to Live if needed and opens that plan in the ops room. Rows are read through the existing `Backend.alerts.myAlerts`, which now also returns each row's `id`, `kind` and `ref` (the plan id), under the existing policy that people read their own rows; the worker writes rows only for contributors and admins, and the bell is hidden for viewers. Read and unread are kept in this browser, per person (`fourpl.inbox.read:<user>`), so there is no migration. The bell asks again every minute and when the tab comes back (the notifications table is not in the realtime feed). Hidden in the artifact and with local storage. Items carry a kind, so mentions in notes (#379) can join the list. `kernel/inbox.ts`, `ui/InboxBell.tsx`, `ui/Inbox.tsx` (loaded on demand); tests `inboxtest.ts`, `inbox.spec.ts` and a case in `tests/backend/alertsettings.test.ts`.

## Master data places: find the position from the name, and confirm it on a map (#375) (2026-12-19, artifact)

Published artifact version: `1797672480-22d8`. Closes #375. Typing a place's name in Network → Master data → Places offers matches from a list kept in the app (about 49,000 towns of 5,000 people and more from GeoNames, 5,800 airports with IATA codes from OpenFlights, 3,800 seaports with UN/LOCODEs from the NGA World Port Index), ranked so a port finds the seaport, an airport the airport and a site the town. Picking one fills the position, country, code and time zone. A small map under the form shows the pin: drag it or click the map to set a site the list does not hold, which borrows the time zone of the nearest listed place within 150 km. A place added this way keeps its own time zone instead of the browser's. The list is a 1 MB gzipped file (`src/assets/places.gz.wasm`, built by `scripts/gen-places.mjs`); no request leaves the page, so it works in the artifact too. `kernel/places.ts`, `ui/PlaceMap.tsx` (loaded with the Places tab); tests `placestest.ts` and `placefind.spec.ts`.

## Lanes from a spreadsheet, and a whole workbook at once (#371) (2026-12-18, agent team)

Closes #371, after part 1 (#372). Master data → Import from Excel takes a **Lanes** sheet: one row per leg (lane id, lane name, leg, mode, from, to, transit hours, dwell hours, customs, clients), grouped by lane id. Places and clients can be given by id, code or name. Each lane is checked by the lane book's own `laneErrors` (#370), and a leg's problem is shown on that leg's row. A lane with any problem is left out whole. Lanes are matched by id and counted as added, changed or left alone, and they are written as `REF_LANE_SET` through `importReference`, which checks them again in the kernel. **Whole workbook** reads a sheet each for clients, carriers, sites and lanes, recognised by name or columns. The sites and clients it adds count for its lanes, and everything is written in one go, sites before lanes. Lane template and export; the exported lane book imports again unchanged. Opened from the Lanes tab, the importer starts on the lane sheet. `refimporttest` and `refimport.spec.ts` cover lanes and the new-sites-plus-lanes workbook. No migration.

## Lanes the team defines (#370) (2026-12-18, agent team)

Closes #370. Lanes came only from the simulator's fixed list, so the live workspace could plan orders and take quote requests only on the demo's routes. An admin now defines lanes in Network → Master data → Lanes: legs with mode, from, to and planned transit hours (hours in store for a warehouse stay), customs on arrival, and optionally the one client the lane is for. Each is a `REF_LANE_SET` event, checked first: every leg's ends are known places, the legs join up, transit hours are above zero. One lookup, the lane book (`kernel/lanes.ts`, `sources.lanes`), replaces every planning read of the simulator's list: orders and load planning, consolidation, container choice, load securing, order import, quote requests and the Globe. The sandbox keeps the sample lanes as before; the live workspace starts with none, Orders and the request form say so, and the live setup list has a step for it. The client portal page on the standalone site still offers the sample routes: getting the team's lanes there needs a database change, not made here. New asserting `tests/logic/lanetest.ts` and `tests/browser/lanes.spec.ts`.

## Clients, carriers and sites from a spreadsheet (#371, part 1) (2026-12-18, agent team)

Part of #371. Master data has an **Import from Excel** button (admins) that opens the #317 importer with three new sheets: clients, carriers and warehouses, and sites. The OS guesses the columns from their names, a person checks them, and every problem is listed by row before anything is written. Rows are matched to records already there by Id, then code, then exact name; only rows that differ are written, as the existing `REF_CLIENT_SET`, `REF_PARTY_SET` and `REF_LOCATION_SET` events, batched into documents by the new `importReference`. The screen says how many were added, changed and left alone. Built-in records cannot be changed here, as on Setup. A removed record named again is restored. A site takes its country's time zone only when that is unambiguous; otherwise the row asks for a Time zone column. The OS has no supplier kind of partner (a supplier is the place orders ship from), so a supplier goes on the sites sheet as a plant, and a supplier row on the carriers sheet says so. Each sheet has a blank template and an export of what is there, which imports again unchanged. Sample files only in the sandbox. The lane sheet follows on top of #370. New asserting `tests/logic/refimporttest.ts` and `tests/browser/refimport.spec.ts`. No migration.

## Lanes map: the map box has its height again (#366) (2026-12-18, artifact)

Published artifact version: `1797609108-da53`. Closes #366. MapLibre's stylesheet sets `.maplibregl-map` to `position: relative`, which overrode the host's `absolute inset-0` and could leave the map 0 px tall: a blank pane beside the lane list. The host's position is now inline, and the browser test checks the map fills its pane.

## Loose ends from the live AI run (#364) (2026-12-18, artifact)

Published artifact version: `1797604283-03c4`. Closes #364. On the standalone site the Gmail controls (escalation, dispute, tender email, ops room notices, Intake's Gmail panel) are off and say Gmail works in the Claude version, instead of failing on click. The ops room says which net benefit to go by: the twin's forecast with the moves run together; the added-up sum is only how the moves were picked. A plan decided alone before the room recorded its spend is now listed under "Moves that acted alone" (without a cost), and a plan closed alone with nothing ordered says so. Evolution's generated world counted late with its own thresholds; it now uses the measures' on-time rule. The briefing's Claude wording already resets only when its figures change, which is right, so it is unchanged.

## Live run of every AI feature against Claude, and fixes (#6) (2026-12-18, artifact)

Published artifact version: `1797602544-2ee6`. Closes #6. The briefing, Ask, escalation, incident brief, digest, factor summary, tender reply, delay-notice rewrite, document check, email extraction (the planted instruction was flagged), scenario reading, chart writing, the ops room and Evolution were all run on the standalone site through the Claude proxy, about US$1 in all. Fixed what the run showed:
- Ask checked only four-digit references, so five-digit ones (4PL-2611-03335) passed unchecked; counts must now be of the lines listed.
- Evolution: as a contributor, every attempt after the eighth drafted a new strategy it could not adopt (one paid call each); it now drafts one for an admin and waits. Autonomous turns wait while the tab is hidden or offline (21 calls failed overnight), a winner ships alone only for a role that may promote, and code-writing calls get 32,000 tokens (one reply was cut off at 16,000).
- The proxy and the scheduled worker charged a call that stopped part way at nothing; they now log the tokens it used.
- Ops room client notices said "being expedited" before anyone approved the move, gave a start date nobody supplied, and shortened references; a desk's reason showed its name twice.
- The scenario room silently dropped a second disruption; it now says what was left out.
- Generated charts counted late their own way; the view data now carries the measures' on-time rule and each shipment's main carrier.
- Escalations now know the time, say when the SLA is already missed, and keep URGENT for the urgent tone.
- Claude's factor summary vanished as the clock ticked; it now stays while its figures do. A factor was "told apart from" itself.
- Interface text: "Editors" is now admin, and old "slice" wording is gone.
New asserting `tests/logic/liveaitest.ts`.

## The artifact is published in parts (#361) (2026-12-18, artifact)

Closes #361. One publish call takes at most 64 MiB, but a republish in patch mode keeps the files it does not name, so the folder now goes up in several calls. Tested on a throwaway artifact: 167 MB across four calls, every hash matching, and `remove` deleting a stale file. `scripts/publish-plan.mjs` splits `artifact/` into calls of at most 60 MiB and 256 files: hashed files first (the live page does not use them yet), then `index.html` with the unhashed files, so the page switches in one step, then the stale files to remove. `check:bundle` now holds the folder to a 150 MiB budget instead of 64 MiB and prints how many calls it takes. `tests/logic/bundlelimittest.ts` covers the plan.

## 3D models ship under a served extension (#359) (2026-12-18, artifact)

Published artifact version: `1797599813-4c9c`. Closes #359. The artifact service refused the publish because it does not serve `.drc` or `.ktx2`. The five Draco models and the KTX2 texture from #318 are now `*.drc.wasm` and `paint.ktx2.wasm` in `src/ui/freight/`, so the build emits `.wasm` names; the loaders read the same bytes. `pnpm check:bundle` now fails on any file whose extension is not on the served list, so CI catches this before a publish.

## check:bundle enforces the 64 MiB publish limit (#357) (2026-12-18, agent team)

Closes #357. `pnpm check:bundle` adds up every file in the artifact folder. It fails over 64 MiB, naming the largest files, and on a pass it prints how much room is left. New asserting `tests/logic/bundlelimittest.ts`.

## Only the SIMD OCR core ships (#355) (2026-12-18, agent team)

Closes #355. Tesseract's non-SIMD core (loader and WebAssembly, about 2.86 MB) is no longer copied into the artifact folder, which was over the 64 MiB per-publish limit. A browser without WebAssembly SIMD (checked with `WebAssembly.validate` on a tiny SIMD module) is told "Reading scanned documents needs a newer browser; enter the details by hand." and gets an empty reading to fill in and confirm. PDFs with a text layer and text files still read. The core path is a `.js` file, so Tesseract never picks a core of its own or fetches one from its CDN.

## SheetJS ships with the repo (#331) (2026-12-18, artifact)

Closes #331. The `xlsx` 0.20.3 package is committed as `vendor-pkgs/xlsx-0.20.3.tgz` and installed from there, so `pnpm install` no longer needs `cdn.sheetjs.com`. The tarball's integrity matches the earlier lockfile entry, so the code is unchanged.

## 0.78.0 · Network design proven exactly with HiGHS (2026-12-18)

Closes #313.

Network design can prove its answer. "Prove the cheapest layout" solves the same choice as a mixed-integer model with the HiGHS solver (MIT, WebAssembly, about 4 MB, loaded in a background worker only when asked). The model covers which facilities to open and which compliant route each flow takes, with the carbon limit, at fixed plus freight cost. The screen then says either that the search's best is proven cheapest, or how far above the true optimum it was and what that optimum is. It also re-solves with the service limit five points lower and the carbon limit 10% higher, to show which limit is holding the cost up. On 60 random networks the solver matches the brute-force optimum every time and reports the infeasible ones. The search stays the fallback when the solver cannot load. Background tasks may now be async. Node's own modules, which HiGHS names, are aliased to a stub so Parcel does not write `_empty.js`; `check:bundle` now rejects file names starting with `_` or `.`, which the artifact service cannot publish (found by checking in Claude's viewer).

## 0.77.0 · DuckDB in the workbench (2026-12-18)

Closes #312.

The workbench can run on DuckDB, loaded only when chosen (about 8 MB, once per page). It gives full SQL: joins across tables, subqueries, WITH, window functions and DuckDB's own functions. It runs over the same role-filtered tables, plus CSV files dropped in, which stay in the page. DATE, WEEK, MONTH, HOURS and DAYS keep the built-in engine's meaning, so saved queries give the same answers on both. Each time the data or files change, a fresh in-memory database is built and loaded; then file and network access and extension downloads are switched off and the configuration is locked, so a query can read only those tables. Only one SELECT or WITH statement runs. The engine file (36 MB) is over the 32 MiB per-file limit, so it ships gzipped as `duckdb-eh.gz.wasm` (the artifact service serves .wasm but not .gz) and is unpacked with DecompressionStream. Checked in Claude's viewer. The built-in engine stays the default and the fallback; Parquet and Excel files are not read yet (Excel comes with #317).

## Claude reply checks tested; an unclear classifier is an estimate (#352) (2026-12-18, agent team)

Closes #352. New asserting `tests/logic/aitest.ts` runs `kernel/ai.ts` against a stand-in for Claude. A milestone Claude reads from a document is an actual time only when its reply says ACT, in any letter case; anything else is an estimate, flagged in Intake (it was posted as an actual time). An estimated delivery is no longer proof of delivery. A confidence that is not a number counts as 0.5 instead of NaN.

## Tests for the promotion gate, step times and SLA clocks (#349) (2026-12-18, agent team)

Closes #349. New asserting `tests/logic/gatetest.ts`: `pairedConfidence`, `f1Confidence`, `requiredMargin`, `passes`, `lift` and `validateCode` in the frozen harness, `predictedAt` and the SLA due times. No behaviour changed.

## Architecture notes brought up to date (#345) (2026-12-18, agent team)

Closes #345. `docs/ARCHITECTURE.md` now lists every kernel file (sheets, lanes map, search by meaning, the learned arrival-time model and 11 older ones), the seams table names the standalone providers, and the self-evolution note covers the final set. `THIRD_PARTY_NOTICES.md` gives the OCR data's current file name.

## Ops room capacity: only a changed figure counts as entered, and a way back (#344) (2026-12-18, agent team)

Closes #344. "Convene again with this capacity" sends only the figures someone changed (and those already entered), so the rest stay "assumed"; "Back to assumed capacity" forgets the incident's entered figures and convenes again.

## Empty states: exceptions by rule, accruals and the rate card filter (#341) (2026-12-18, agent team)

Closes #341. Analytics "Exceptions by rule" says "No exceptions in range." whenever the filtered chart is empty, not only when the workspace has no exceptions; Audit → Accruals says when no leg has started or nothing is left to accrue; Audit → Rate cards says when the filter matches no card.

## Small models on the page: search by meaning and a learned arrival-time model (#315) (2026-12-18, agent team)

Closes #315.

- **Search by meaning.** The command bar offers "Search by meaning", which opens a search over shipments, exceptions and past cases (closed exceptions with what was done). Keyword search answers at once; "Search by meaning" loads all-MiniLM-L6-v2 (int8, Apache-2.0) and ONNX Runtime Web (WebAssembly, MIT) from the artifact folder and ranks items by how close their meaning is, so "crowded harbour" finds shipments waiting at a port. What is embedded is each item's situation in plain words (status, running late or not, disruptions, open exceptions, what was done), not its references, names and places, which every item has; one vector per distinct situation, worked out once a page and one batch at a time. Each result says how similar it is and whether it shares any word with the search. The tokenizer (BERT, uncased WordPiece) and mean pooling are in `kernel/meaning.ts`; the loader in `kernel/meaningload.ts` sets every runtime path to the folder and never names a model it could look up, so nothing goes to a model hub or a CDN. If the model cannot load, keyword search stays.
- **A learned arrival-time model** on Analytics → Prediction quality. A ridge regression on the features the OS already works out (delays so far, carrier estimates, lane and carrier history, what the network saw on the steps ahead) learns a correction to the built-in prediction, trained on the page from the log, replayed 3 days and 1 day before each delivery as the board replays the OS. The newest deliveries are set aside first (chosen as Evolution chooses its final set) and looked at once; the check is recorded (`LEARNED_ETA_CHECKED`) and the next one needs newer deliveries. It is shown beside the built-in prediction with its coverage (it predicts only for modes with 30 or more shipments to learn from) and each typical miss with its range. An admin may put it in use (`LEARNED_ETA_ADOPTED`) only when `change()` calls its typical miss 3 days ahead a real improvement and 1 day ahead not a real decline; it then sets the predicted delivery of shipments in transit for the modes it learned, unless a self-written Evolution module is active. Going back is one click (`LEARNED_ETA_RETIRED`). New measure `ETA_MISS` (typical arrival-time miss) in `kernel/metrics.ts`.
- **Sizes, none on the first screen:** the model 21.9 MiB, the runtime's WebAssembly 14.2 MiB, its script and loader 77 KB, the vocabulary 226 KB. The artifact folder's vendored files grow from 12.1 MB to 48.5 MB.
- The model's bytes come from the npm package `@clay-design-system/embeddings` 0.24.1 (its Node runtime is dropped by a `pnpm-workspace.yaml` override); `scripts/vendor.mjs` refuses them unless their SHA-256 matches the file Hugging Face publishes for Xenova/all-MiniLM-L6-v2 (`onnx/model_int8.onnx`).
- Tests: `tests/logic/meaningtest.ts` (runs the real model under Node: a paraphrase with no shared word is found), `tests/logic/learnedetatest.ts`, `tests/browser/smallmodels.spec.ts`.

## Artifact folder: OCR cores as binary WebAssembly (#336) (2026-12-18, agent team)

Closes #336. The two Tesseract cores (with and without SIMD) are copied as a small loader and a binary `.wasm` each instead of `.wasm.js` scripts carrying the WebAssembly as base64: about 1.8 MiB less in the folder, both cores kept.

## Lanes map: a site close up (#333) (2026-12-18, agent team)

Closes #333. Pick a port, airport, DC or customer site on Network → Lanes map (on the map or in the new list of sites in use): the map frames it with its road legs (first and last mile), dims the lanes that do not touch it, and the panel lists the shipments there now and on the way in (placed from milestone times, as on the globe) and its lanes in and out. Pure `siteCloseUp` in `kernel/netmap.ts`. No yard layout or stop routing: the app holds neither, so they are not drawn.

## Tests for money: invoice charge codes, FX, accruals (#338) (2026-12-18, agent team)

Closes #338. New asserting `tests/logic/moneytest.ts` (charge codes, finance FX rates, contract cost, accruals, the range on a median, the client's Excel download). `chargeFromText` no longer reads "airport storage" as port demurrage, or "repair", "chair", "database" and "dock" lines as base freight or documents. #338 lists the kernel engines still without asserting tests.

## First screen: shipment drawer, demo, Ask and new-shipment form on demand (#332) (2026-12-18, agent team)

Closes #332. These four now load from `src/ui/screens.tsx` the first time they open, with no placeholder. Vite build: the first file goes from 1,325 KB to 1,181 KB (422 KB to 378 KB gzipped).

## Artifact folder: only the Draco decoder files in use (#339) (2026-12-18, agent team)

Closes #339. A trimmed copy of three's DRACOLoader (`src/ui/freight/DRACOLoader.js`, MIT) names only the WebAssembly decoder and its wrapper; package.json "alias" and vite.config.ts send every import of three's loader to it, including openflow3d's optional one. The decoder for browsers without WebAssembly, the glTF variant and two rewritten wrappers leave the folder. Test: `tests/logic/dracotest.ts` decodes every shipped model with the shipped decoder.

## Dialogs and the keyboard (#347) (2026-12-18, agent team)

Closes #347. One hook, `useDialog` in `src/ui/bits.tsx`, for the shortcuts sheet, command palette, Ask the OS, search by meaning, new shipment, Open a claim, the escalation draft and the Orders dialogs. When a dialog opens, focus moves inside it and Tab stays there. Escape closes the dialog and no longer also closes the shipment drawer behind it, and focus goes back to the control that opened it. Each dialog is marked `aria-modal`. Test: `tests/browser/dialogs.spec.ts`.

## Check the load after each delivery (#327)

Orders → Loading → 3D loading plan shows the remaining weight, centre of gravity and axle or container checks for each onward leg. Select a stop to inspect what stays on board, then show the full load again. The simulation assumes no rearrangement.

## OCR model served in the published artifact (2026-12-18)

Closes #326.

The artifact service answers 415 for `.gz` files, so the OCR English model (`eng.traineddata.gz`) would not load in the published artifact; Claude's viewer showed it. It now ships as `eng.traineddata.gz.wasm` (same bytes). A small starter, `vendor/tesseract/worker-start.js`, runs Tesseract's worker and points its request for the `.gz` name there. Tesseract's own path for handing over model bytes is broken in this version: it reads the bytes as a language name. `check:bundle` now rejects `.gz`, `.br`, `.zip` and `.tgz` names.

## Excel import and export (#317) (2026-12-18, agent team)

Closes #317.

- Intake → Orders, rates and scorecards imports client order files, rate cards and carrier scorecards from Excel (.xlsx) or CSV. The OS guesses the column mapping from the header names (PO number, Customer, Ship from and so on), a person can change it, and every problem is listed with its spreadsheet row; the rows that pass are written through the existing paths: `createOrders(…, 'csv')`, `publishCards` (`RATECARD_PUBLISHED`, admins only) and a new `CARRIER_SCORECARD_IMPORTED` event. In the sandbox, sample files try each kind.
- The carrier's own figures from a scorecard are shown on Analytics → Carriers beside the computed score ("Carrier's own on time" and in each carrier's breakdown), with a range from the shipment count the carrier gave (none without one); they are never added to the score.
- The importer reads cell values, not what the number format shows (a rate of 3.215 shown as 3.22 imports as 3.215).
- Export to Excel on the orders list, rate cards, carrier scorecards and the client portal's shipments. Numbers are written as numbers with number formats, dates as dates (UTC), with column widths and a filter; four lines on top say what the table is, whether it is simulated and when it was exported. A client's workbook drops internal columns and any column about margin, revenue, profit or cost, whatever the screen passes. An exported rate card sheet imports again as the next version; rates for equipment a rate sheet leaves out are kept from the current card, and the preview says which.
- The order CSV import now shares the parser (`readOrders`) and lists every problem, not the first six.
- SheetJS moves from npm `xlsx` 0.18.5 (prototype pollution and ReDoS advisories, and the OS now reads uploaded files with it) to 0.20.3 from SheetJS's own tarball URL (`cdn.sheetjs.com`, Apache-2.0); it is loaded on demand, as its own file (about 490 kB, 160 kB compressed), the first time a spreadsheet is read or written.
- New `kernel/sheets.ts`, `ui/SheetImport.tsx`, `ui/xlsx.tsx`. Tests: `tests/logic/sheettest.ts`, `tests/browser/sheets.spec.ts`.

## Lanes map on a bundled basemap (#316) (2026-12-18, agent team)

Closes #316.

Network → Lanes map draws the network on a flat MapLibre map, beside the globe: every location in the catalogue (built-in and added under Master data) as a site, and every distinct lane the tracked shipments' legs travel, coloured by mode and sized by shipments, with sea lanes following the same straits as the globe. In the sandbox the wider network panel (`k.panel`, through `sources.network`) can be included and is labelled simulated. Hover shows a lane's or site's shipments; picking a lane in the list moves the map to it. The basemap is Natural Earth 1:110m land and borders (public domain, from `world-atlas`), turned into GeoJSON by `scripts/gen-basemap.mjs` (`src/assets/basemap.ts`, 116 KB). The map style has no glyphs, sprites or text layers (labels are page elements) and MapLibre's worker is a file in the folder, so drawing the map makes no request outside the page's origin. MapLibre GL JS 6.22.0 (BSD-3-Clause) is a new dependency; it, the basemap and its stylesheet load only when the tab is opened: about 1.2 MB of script (350 KB gzipped), a 525 KB worker and 71 KB of CSS in the Vite build. New `kernel/netmap.ts`, `ui/LaneMap.tsx`. Tests: `tests/logic/netmaptest.ts`, `tests/browser/lanemap.spec.ts` (fails on any request that leaves the origin while the map draws).

## Reading documents in the browser: PDF and OCR (2026-12-18, agent team)

Closes #314.

- Intake → Read a document now reads the file in the browser with no AI: a PDF's text layer through PDF.js, and scans and photos through Tesseract OCR (English, LSTM engine). Both load only when a document is read, from files in the artifact folder (`scripts/vendor.mjs` copies them at build time); every worker, core and language path is set explicitly, so neither falls back to its CDN. `cdnjs.cloudflare.com` is off the allowed hosts: the old PDF.js loader is gone, so Documents on the shipment and the contract reader read PDFs from the folder too.
- Rules (`kernel/docread.ts`) read bills of lading, carrier invoices, customs entries (bill of entry, shipping bill) and proofs of delivery into fields, each with how sure the reader is and the line it came from. How sure combines how the value was found, its checks (ISO 6346 container and air waybill check digits, dates, charge lines adding up to the total) and the OCR's own confidence in those words; it is stated as an estimate, not a measured accuracy.
- Claude, where available, checks the fields (`checkReadingWithClaude`); its view is shown beside each value, never in its place, and a correction that does not quote the document is shown as unsure. Claude can still read other documents (arrival notices, delivery orders) as before.
- Nothing is kept until a person confirms. The fields go to the intake inbox through `k.stage`: a POD becomes a delivered milestone, a bill of lading a loaded one, a customs entry customs cleared, each with the time read off the document only (none read, none posted). An invoice waits in Freight audit → From documents, now with the carrier and date filled in.
- Sample documents of each kind (two text PDFs, a scan and a phone photo) are made from practice shipments, in the sandbox only, and say they are samples.
- Adds about 12.1 MB to the artifact folder, none of it on the first screen: Tesseract cores 3.8 MB each (with and without SIMD), English data 2.9 MB, PDF.js worker 1.2 MB, PDF.js 0.5 MB, Tesseract and its worker 0.2 MB.
- Tests: `tests/logic/docreadtest.ts`, `tests/browser/docread.spec.ts`.

## Simulated freight models (#318)

Open a 3D example from Appointments or Yard twin. Turn the scene to inspect the dock doors, truck, racks, crane and containers. The loading plan adds illustrated pallets on demand and keeps its original boxes if decoding fails.

## 0.73.0 · Simulations in background workers (2026-12-18)

Closes #311.

Heavy simulations run in a pool of background workers (`kernel/workers.ts`, up to four), so screens stay responsive and independent runs go in parallel. They include the warehouse twin's day and what-ifs, slotting's two days side by side, the automated warehouse's seeded hours and what-ifs, and the worst-outage search, now with several machines at once. The tasks are plain functions listed in `kernel/work/tasks.ts`; with no workers (tests, a worker that fails to start) the same function runs on the main thread, so figures are identical either way. The stress test's beam search stays on the main thread for now (it walks a model that is not plain data).

## 0.72.0 · The artifact as a folder; screens load when opened (2026-12-18)

Published artifact version: `1797587276-7a23`. Closes #309.

The Claude artifact is now a folder of files, `artifact/`, published together (up to 256 files, 32 MiB each), not one inlined HTML file. Every app but Overview and Shipments loads the first time it is opened (`src/ui/screens.tsx`), so the first screen downloads about 1.3 MB of script instead of 3.7 MB. Claude serves an artifact under a sub-path, so the build uses relative paths (`--public-url ./`); the browser tests now serve the folder the same way (`scripts/serve-artifact.mjs`) and `bundle.spec` fails on any reference that is not relative. `check:bundle` checks the folder: every file referred to is in it, the publishing limits, the allowed outside hosts, and prints what the first screen downloads. html-inline is no longer used, and the stand-ins for openflow3d's optional loaders are gone (those loaders are now files of their own, fetched only if used). Tested first with a small private multi-file artifact: module scripts, stylesheets, dynamic imports, WebAssembly and module workers all load in Claude's viewer.

## 0.71.0 · Automated warehouse: what-ifs and the worst outage (2026-12-18)

Published artifact version: `1797583136-cb6e`. Closes #280.

Under the automated warehouse, a what-if changes the order rate (a peak), the pick stations, the storage levels and shuttles, or takes a machine out for part of the hour. It runs on the same five seeds as the baseline with separate random streams, so each seed's change is the effect of the change. Lines picked, cycle time, lines and orders left waiting and the busiest machine are shown as baseline, what-if and change, each with its range. A change is called clear only when every seed moves the same way; with a changed order rate, lines picked is read as following the orders, not as better. "Find the machine that hurts most" takes each station, lift and shuttle level out in turn (3 seeds each, step by step so the screen stays responsive) and ranks the outages by lines left waiting. New `kernel/flowwhatif.ts`; `ui/AutomatedWhatIf.tsx`.

## Practice and live copies of an event are stored apart (#303) (2026-12-18, channel thread)

Closes #303.

- An event written in the live workspace is now stored under its own document (`events/live_<id>`), so the same order CSV, invoice file, saved view or record written in the sandbox and then in live is kept twice, once per workspace. Before, on Supabase the live write was silently dropped, and in the Claude artifact it moved the sandbox copy into live.
- Loading de-duplicates an event within its workspace, so each workspace projects its own copy; the code the OS wrote for itself is still shared by both.
- The scheduled worker and the approval-link handler store live events under the same document id as the browser, so a live event written by both is stored once. Live documents stored before this change still load, once.
- A live import that was dropped before this change is not recovered; importing the file again in live now works.
- Test: `tests/logic/livepathtest.ts`.

## 0.70.0 · Automated warehouse: the measures (2026-12-18)

Closes #279.

The automated warehouse's seeded hours now report, each with its range over the runs and reproducible from its seeds: throughput and cycle time; the busy share of every pick station, lift and shuttle level (85% and above marked); the shifting bottleneck (openflow3d's active-period method: which part held up the flow and for what share of the hour, and which was the bottleneck longest in most runs); and the orders and order lines still waiting at the end of the hour. A side-by-side with the staffed twin's day (lines per hour, busiest resource, pickers against pick stations) is labelled simulated on both sides and never adds them. `runAutomated` returns `equipment`, `bottleneck`, `usualBottleneck`, `queues` and `seed`; `partName` names parts in plain words.

## Daily Claude budget per person raised to $5 (2026-12-18, channel thread)

- The Claude proxy's default daily budget for each person is now $5 (was $2), at the owner's request. A
  Cloudflare setting `AI_DAILY_BUDGET_USD`, if one is set, still takes precedence.

## Earned autonomy (#247) (2026-12-17)

Closes #247.

- Ops room: at “Act alone”, the room now orders a kind of move by itself only once that kind has earned it: approved unchanged by people (8 or more decisions) and on time afterwards in the incident reviews (5 or more outcomes), with the bottom of each range clear of a bar an admin sets (70% and 60% by default). A late outcome revokes it at once, and a later on-time move earns it back. Each kind shows whether it has earned autonomy and why. The per-move and per-incident money limits still apply, and nothing contacts a client.
- The limits for acting alone are now a team setting kept in the event log, not in each browser. The per-move limit starts at ₹0, so nothing is ordered alone until an admin sets one; only an admin changes the level or the limits, and each change records who made it. The check is made in code when the moves are recorded, against the limits in the log, whatever the screen shows.
- Every move ordered alone is recorded with no person approving and the limit that applied, and the ops room lists them under “Moves that acted alone”.
- On every screen, the header shows “Acting alone up to ₹… a move” while the limit is above zero, linked to that list, and a quiet “Every move waits for a person” while it is off. A banner names who turned acting alone on, changed it or turned it off.
- Rule 4 in `CLAUDE.md` now reads: a person approves anything that contacts a client, and anything that spends money unless it is an eligible move below the admin-set limit, enforced in code.

## Guided tours: everything built since the last pass (#262) (2026-12-17)

Closes #262.

- Guided tours: a tour of its own for analytics (KPI tree, digests, what changed, explaining a change and what explains a measure, data quality, forecasts, targets, peers, prediction quality with arrival ranges, the workbench, the process map and boards), with the analytics stops that had landed in the Money tour moved there. New stops for the daily briefing, team workload, handling instructions, returns, the scenario room, the worst case, network design, the trade-off, what people approve, stock and transport cost and feed keys; the loading stop now covers 3D packing, container choice and load securing. 108 stops, every one checked by the guide test.

## A used-up AI budget no longer reads as a proxy failure (2026-12-18, channel thread)

Closes #266.

- A Claude call refused because the person's (or the worker's) daily budget is used up leaves no row in the call
  log. Before, it was logged as a failed call, so the monitor opened an incident while Claude was working.

## 0.68.0 · Automated warehouse in 3D (2026-12-18)

Closes #278.

Network → Warehouse twin → Automated (3D): the site as a shuttle aisle with lifts, conveyors and pick stations, sized from its own setup (pickers on the busiest shift, bays, the day's lines), rendered live in 3D by openflow3d (Apache-2.0) with orbit, plan and walk views and 1×/10×/60× speed. "Run 5 seeded hours" gives lines per hour, orders, cycle time and station and lift utilisation as the middle run with its range. All simulated and labelled so. `src/kernel/flowsim.ts` is the seam; `src/ui/Automated.tsx` is the only importer of `openflow3d/three`. Optional loaders (Draco, KTX2, Meshopt, WebGPU, USDZ) are aliased to `src/stubs/unused.ts` so the artifact stays one file. THIRD_PARTY_NOTICES.md carries openflow3d's NOTICE.

## Warehouse twin keeps a what-if across clock ticks (2026-12-18, agent team)

Closes #299. The setup and the simulated day change only when their figures do, so a what-if result no longer disappears every 20 seconds; `warehouse.spec.ts` checks it after a tick.

## Self-service quotes in the client portal (2026-12-18, agent team)

Closes #188.

- **Clients ask for a price in the portal**: mode, from and to, ready and needed-by dates, goods, pieces, weight,
  volume, delivery terms and their own reference. A team member can record a request that came by email or phone.
- **Quotes → Requests from clients**: new requests to price. "Price it" opens a draft for that client with one lane
  for one shipment (air on the chargeable weight); margin, entered cost and surcharge work as for any quote.
- **A person approves the price before the client sees it** (rule 4). The client then sees the price and any
  delay-risk surcharge, the validity and the version, never cost, carrier, margin or the lateness estimate (rule 11).
- **The client accepts or declines** in the portal, or the team records the answer. It counts only for the latest
  approved version, before it expires, and once; an acceptance wins the quote and creates the order in Orders.
- New events `QUOTE_REQUESTED` and `QUOTE_ANSWERED`; `QUOTE_SENT` carries an `offer` for a quote priced from a
  request. New migration `…_portal_quotes` (two database functions and four quote events in the client-safe copy),
  not yet applied. Tests `portalquotetest`, `portalquotes.spec.ts`, backend `portalquotes.test.ts`.

## Cargo sensors browser test finds the shipments with readings (2026-12-18, agent team)

Closes #295. The test shows active Aurum shipments latest arrival first, opens every row, and waits for the panel to show the clicked shipment.

## Shared store loads in small pages (2026-12-18, channel thread)

Closes #274. The hosted site lost its data on Dec 18 when the 1,000-row events load ran past Postgres' 8 second limit.

- The Supabase provider loads 200 documents per request, each page starting after the last id read, and halves a page that still times out
- A load that fails because the store did not answer or was busy is tried again after 1, 2, 4 … up to 30 seconds; the note says it is trying again and clears once a load comes back
- Fix: a refusal from row-level security was mapped twice and showed as "unavailable"
- `storeloadtest`: 23 assertions

## 3D loading browser test no longer depends on the random sample (2026-12-18, agent team)

Closes #297. The test waits for all 32 sample orders, then tries the container and truck groups in turn until one has a 3D plan; a skipped group must say it is over the 2,000-package limit.

## Ranges in the client report pack (2026-12-18, agent team)

#285: every on-time rate in the client report pack (headline, weekly, carriers) shows its count and likely range through `rateText` in `kernel/metrics.ts`; `ratetexttest`.

## Matched first time, defined once (2026-12-18, agent team)

#287: Audit's "Matched first time" reads `invoicesMatched` in `kernel/metrics.ts` and shows its count and likely range; an invoice with no lines matched yet no longer counts as matched; `invmatchtest`.

## Intake samples stay in the sandbox (2026-12-18, agent team)

#289: Intake's sample carrier files and sample email are offered only when the workspace can simulate, so no made-up actual time or arrival date is put on a live shipment; `live.spec.ts` checks Live.

## CI described as it runs (2026-12-18, agent team)

#293: CLAUDE.md names the five required checks and the Backend job, which runs on every pull request but is not required.

## Claim deadlines (2026-12-18, Codex)

#282 keeps the filing warning visible even when notice is overdue. Urgent counts each claim once.

## Partial approvals (2026-12-18, Codex)

#302 applies the plan budget to all moves approved so far, including automatic approvals.

## Decision sensitivity (2026-12-18, Codex)

#273 shows where a draft plan recommendation changes across whole percentages without changing the operator’s estimate.

## Claim amounts (2026-12-18, Codex)

#271 accepts Indian and international comma grouping, rejects invalid claim and recovery amounts and keeps zero recovery valid.

## Missing replies (2026-12-18, Codex)

#269 shows the best fallback when nobody responds by the chosen stop time and how likely a reply must be to cover checking costs.

## Reply reliability (2026-12-18, Codex)

#267 lets operators test inaccurate confirmations and see the best choice after either reply in Decision Intelligence.

## Claims desk (2026-12-18, Codex)

#259 adds an Urgent filter for missed deadlines and deadlines under 72 hours away, earliest first. Switching claims clears unsaved case-specific fields.

## Decision intelligence (2026-12-18, Codex)

#264 ranks questions to check before committing to a recovery move. Draft Ops plans compare the estimated benefit of deciding now with waiting for a reliable answer, using the operator’s assumptions about costs, chance and time left.

## Shipment dependencies (2026-12-18, Codex)

#291 traces a delayed inbound shipment to order lines, stockouts and possible sources of spare units without moving stock.

## Network design: stocking flows kept apart (2026-12-18, agent team)

Closes #253.

- A flow that holds stock at a DC and a direct flow on the same pair (Bhiwandi DC → Gurugram DC) are now separate
  flows in Twin → Network design, so the stocking one keeps its routes through other DCs. Its label says "stock held".
- Tests: 4 more assertions in `designtest`.

## Worst-case search (#248) (2026-12-17)

Closes #248.

- Stress test: “Find the worst case” searches the places and carriers the shipments in flight actually use (port congestion, customs outages, air capacity crunches, carriers stopping, each sized like the library's shocks, for 5 days) for the combination of up to three that would add the most late deliveries. A beam search runs each candidate through the twin on the same seeded draws; the worst three are run in full beside the library and named with every effect written out. On the simulated network it found three road carriers stopping together (+29.7 late deliveries, 27 to 32) against +24.4 for the worst library scenario.

## Network design (2026-12-18, agent team)

Closes #181.

- **Twin → Network design** searches the layout of India's ports, airports and DCs, and the route each flow takes
  (gateway and mode for international flows, the DC that receives an import or holds stock), for the lowest yearly
  cost within a service limit (each flow on time at least 80 to 95% of the time) and a carbon limit (no more than
  today, up to 5 or 10% over, or none).
- **Today and the best few layouts side by side**: yearly cost (internal) with its range, fixed and freight parts,
  on time and CO2e as estimates, what closes or opens, and the route of each flow in the chosen layout, with the
  assumptions. Nothing changes in the live network; a person compares and decides.
- Transit comes from delivered legs, the evidence the twin learns from; a gateway a flow has never used is planned
  from distance at its mode's pace and says so. Costs come from the sample rate catalogue, fixed facility costs
  are sample figures.
- Defined as `designCost`, `designOnTime` and `designCo2` in `kernel/metrics.ts`.
- Tests: `designtest` (30 assertions: the search matches brute force on 150 random small networks and on the
  simulated one, the carbon price path on a 65,536-combination case) and `netdesign.spec.ts`.

## Yard twin checked against recorded days (2026-12-18, agent team)

Closes #252.

- **Network → Docks → Yard twin → Checked against recorded days.** The twin replays each of the last 30 days with at least 3 trucks fully recorded at the gate (arrival, start on the door, release), using that day's own appointments, and sets its waiting and detention, with ranges, beside what the gate measured.
- **Agreement**: the days on which the measured figure falls inside the twin's 10% to 90% range, as a share with its 95% range; **gap**: twin less measured, the middle daily gap with its range across days. Under 5 such days the screen says there are not enough recorded days.
- On the sandbox the recorded days are labelled practice data. Defined as `yardBacktest` in `kernel/metrics.ts`; `YardInputs` takes an optional `slots` list for a recorded day.
- Tests: `yardbttest` (11 assertions, including a worked day) and an addition to `yard.spec.ts`.

## Ops room: the trade-off frontier (#244) (2026-12-17)

Closes #244.

- Ops room: under a plan, “Show the trade-off” finds the best set of moves at a range of budgets from nothing to twice the incident's, by the same exact selection and the same rule the room uses, and runs each distinct set through the twin. The chart shows expected late deliveries against the cost of the moves, the frontier of best buys, the budget and the room's own plan. A person can pick another point within the budget, which records a revised plan approved like any other; a point over the budget is shown, not offered.

## Arrival ranges with a stated coverage (#245) (2026-12-17)

Closes #245.

- Every shipment in transit shows an 80% range around its predicted delivery, from adaptive conformal prediction over the OS's own past errors (the predicted delivery replayed from the log at four points of each delivered shipment's journey), by mode and how far ahead. Walking the deliveries in time order, each prediction's range comes only from earlier errors and the level is nudged after every outcome, so coverage holds when the network drifts. Prediction quality shows the record (on the simulated history 79%, 75% to 82%, aimed at 80%) beside a fixed range built once (66% on the latest deliveries), per mode, with ranges.

## Learning from overrides (#246) (2026-12-17)

Closes #246.

- Ops room: every move a person turned down can carry a reason, and the room counts what people approve of each kind of move in the plans they decided, with ranges and the latest reasons. Once a kind has 8 or more decisions and even the top of its range is under half, the room proposes it only where it pays back at least twice its cost, and says so in the plan. Fewer decisions change nothing; plans the room carried out alone do not count.

## True 3D loading with handling rules (2026-12-17, third builder)

Closes #178. Both forms of the product.

- **Logistics → Loading has a 3D loading plan** under the column plan, for the same goods. Every package is placed
  as a box: a this-side-up package only turns on the floor, other cartons may lie on any face, nothing goes on a
  fragile or no-stacking package, no package carries more than its stacking limit allows, and each package off the
  floor rests on at least 75% of its base. Handling rules for the demo SKUs are sample figures.
- **Multi-stop loads unload in order**: stops are taken by the earliest required date, the last stop's goods go in
  first, and nothing for a later stop stands between an earlier stop's goods and the doors.
- **Centre of gravity, axle loads and container balance** are measured the same way as the column plan, and the
  block is moved back from the front when that keeps a truck's front axle within its allowance.
- **Compared with the column plan**: units, volume used and floor used side by side, and which plan to load by.
  The 3D plan is kept only when it places everything in no more units; otherwise the column plan stands, with why.
- **A 3D view you can turn**, step through by loading order, and a loading sheet (step, order, package, turn,
  position, handling) to print. Securing still follows the column plan.
- Tests check each rule against plans and against deliberately broken plans.

## Yard and gate twin (2026-12-18, agent team)

Closes #177.

- **Network → Docks → Yard twin.** A peak day of trucks at a site's gate, yard and doors, simulated minute by minute: trucks arrive by appointment with the spread of early and late arrivals, check in at a gate lane only when a door or a yard spot is free (so a full yard backs trucks up at the gate), wait in the yard for a door, and are brought over by a yard mover.
- **Results with ranges** (the middle of 30 runs, 10% to 90%): the queue at the gate at its worst minute, waiting per truck, detention hours and trucks detained, yard at its fullest, door use in receiving hours, and how long the doors work past closing.
- **What-ifs** side by side: another door, two more receiving hours, the other slot lengths, and tighter arrival windows (half the spread).
- **Inputs**: doors, slots, hours and free time from the site's dock setup (#129); arrival spread and time on the door from the site's gate times of the last 90 days once there are 30, typical figures otherwise, said on screen. The peak day is the busiest of the last 30 days plus a quarter, or 9 in 10 slots with nothing recorded, and can be changed. Yard spots, gate lanes and yard movers are entered per site (`YARD_SETUP_SET`), typical until then.
- Simulated figures are labelled and never added to the measured waiting and detention. Defined as `yardTwin` in `kernel/metrics.ts`. A step in the Setup tour.
- Tests: `yardtest` (32 assertions, including a worked queue at one door) and `yard.spec.ts`.

## Local saves (2026-12-18, Codex)

#242 saves pending local edits and deletions when the browser fires `pagehide`, even before the usual 300 ms timer runs.

## What explains a measure (2026-12-18, agent team)

Closes #202.

- **Analytics → What explains it.** For on time, transit time or cost per shipment over the delivered shipments in
  the period: which of carrier, lane, departure and arrival port, pick-up weekday, mode, order size and booking lead
  time explain it, fitted together in the browser by least squares so each factor's effect holds the others fixed.
- **Each value's effect** is against the factor's most common value, or against the most common value it can be
  compared with (an air carrier against another air carrier), with a 95% range from robust (HC1) errors; a value
  that always comes with a value of another factor is shown as "cannot be told apart" (mode, once carrier is in).
  Values with fewer than 8 shipments are pooled as other, a factor with one value is left out, and the screen lists both.
- **Factors are ranked** by the share of the variation the fit loses without them. The summary is written by rules
  ("late more because of the arrival port than the carrier"), with Claude as an option from the same figures.
- Transit time is defined once as `transitH` in `kernel/metrics.ts`; the method as `factors`. Cost per shipment is
  internal. Effects are estimates from a model and say so.
- Tests: `factorstest` (worked examples for the fit and its ranges, a slow port found and its carrier not blamed)
  and `factors.spec.ts`.

## Cargo sensor screens (2026-12-18, fourth builder)

Closes #197. Both forms of the product; the standalone screens for linking devices and ingest keys are not built yet.

- **The shipment** has a Cargo sensors section: which device, how many readings and when, the latest reading, and
  a chart per measure (temperature, humidity, shock, light) with the allowed band shaded and each excursion marked,
  plus a strip for door openings. It says which limits apply: the shipment's own or its client's, or none, in which
  case nothing is judged (a limit is never guessed). Contributors set and clear a shipment's own limits; clearing
  falls back to the client's. The replay slider shows the readings as known then.
- **Sim & data → Cargo sensor limits by client**: admins set, change and clear a client's limits, with who set them
  and when. The kernel now refuses a client-scoped `SENSOR_LIMITS_SET` from anyone but an admin (`roleForEvent`).
- **A damage or shortage claim** shows the readings for its leg beside the evidence.
- **Sandbox only:** "Add sample readings" writes practice readings for the 12 most recently started simulated
  Aurum Pharma shipments, and Aurum's practice limits (2 to 8 °C) when it has none. Practice readings are marked
  as not real on every screen that shows them.
- New `kernel/sensorview.ts` (pure), `ui/Sensors.tsx`, `tests/logic/sensorviewtest.ts` (44 checks),
  `tests/browser/sensors.spec.ts`. New `KernelApi` members `setSensorLimits` and `simSensors`; no new event types,
  no migration.

## Write queue (2026-12-18, Codex)

#240 reports a failed save after the sixth attempt without waiting another 19–38 seconds. Queued writes can continue immediately.

## Feed keys screen (2026-12-17, third builder)

Closes #191. Standalone only, admins only.

- **Sim & data → Feed keys for Power BI.** An admin makes a key with a name, what it reads (the team without
  money, the team with money, or one client) and how long it lasts. The key is shown once with a copy button and
  the words "This key is shown once. Store it in Power BI now."; it is gone once the panel is closed.
- The screen says plainly that a team key reads the team's log as a viewer could, money in the raw events
  included, so anyone outside the team gets a client key.
- The team's keys are listed with when each was made, expires and was last used, and whether it still works;
  revoking asks once and stops the key at once. The feed address to paste into Power BI is there to copy.
- The form is checked by the same rules as the database before anything is sent. Hidden in the Claude artifact,
  which has no Supabase. Tests: `feedkeystest` (36 assertions) and `feedkeys.spec.ts`.

## Stock and transport cost per lane (2026-12-18, fourth builder)

Closes #182.

- **Orders → Stock and transport cost.** Each lane (where the stock comes from, by country, to the site that holds
  it) shows its modes side by side, from delivered shipments: the contract cost of a shipment with its range,
  door-to-door transit as a median with its 10th to 90th percentile and its standard deviation, the safety stock
  that spread needs at a chosen service level, the stock sitting in transit, the cost of holding both for a year,
  transport a year at the lane's demand, and the total a year and per unit. Every option is costed at the same
  demand, the units the lane carried a day, which can be overridden per lane.
- **Safety stock is the standard formula**, z × √(L × σd² + d² × σL²), with z from the service level; with no
  demand variability entered it is z × d × σL, the stock the transit spread alone needs. Tested against worked
  cases (`lanecosttest`, 51 checks).
- **Assumptions are entered per client or item** (value of a unit, holding rate a year, service level, demand
  variability), labelled as assumptions, with the item's own over the client's over the defaults. They are events
  (`LANE_COST_ASSUMPTIONS_SET`, `LANE_COST_ASSUMPTIONS_CLEARED`). Without a unit value the stock is counted but not
  costed; without a rate card the transport cost is unknown, not zero; under 5 deliveries no spread is claimed.
- The measured contract cost of a shipment is shown apart; the totals add estimated transport to estimated holding.
  Figure defined once as `laneTotalCost`; browser test `tests/browser/lanecost.spec.ts`.

## Event ID compatibility (2026-12-18, Codex)

#235 adds regression tests for repeated imports, source separation, Unicode and empty fields.

## Pathways to a client's carbon target (2026-12-17, fourth builder)

Closes #183. Both forms of the product.

- **Analytics → Emissions, with a client chosen: "Pathway to the target".** Four levers, applied in order so no
  tonne counts twice: moving part of each lane to another mode (the share chosen for the modal shift table), fuller
  trucks (fill from the client's planned road loads, or 65% with none), electric trucks on road lanes of 300 km or
  less, and the lower-carbon carrier that has delivered on the same lane. Each shows CO2e saved a month with its
  range, the same per tonne-km, months to full effect, transit change and cost a month, marked internal.
- Month by month from next month to the target date (12 months with no target), each chosen lever ramping in; the
  projection is drawn with its range against the straight path and the goal, with whether it meets the target.
  A lever left out stays on the list as what it would add.
- **The client report pack** carries the pathway when the client has a target, with no cost
  (`clientPathway` drops every cost field), and its definition.
- Every assumption is stated with its lever and in `PATH_ASSUMPTIONS`; the definition is `carbonPathway` in
  `metrics.ts`. New `kernel/carbonpath.ts` (pure), `tests/logic/carbonpathtest.ts` (44 checks),
  `tests/browser/carbonpath.spec.ts`. No new event types, no `KernelApi` change, no migration.

## Scenario room (2026-12-18, fourth builder)

Closes #184.

- **Digital twin → Scenario room.** Describe a disruption in your own words ("Nhava Sheva closed for 10 days from
  next Monday"). Claude, or a keyword reader when there is no AI, turns it into settings: what happens (a port,
  customs, air capacity, roads, a carrier stopping or the Red Sea closing), where or which carrier, when, for
  how long and how big. The reader never guesses a place or a carrier; what it could not read or had to assume
  is listed, and Claude's reply is checked against the places and carriers the OS knows.
- **Nothing runs until a person checks the settings** and presses Run. The settings are shown as what will be
  simulated, with their assumptions, and can be corrected first.
- **The result**, all simulated: extra late deliveries, days late and the cost of the delay, each with its 10th
  to 90th percentile across the futures, the hardest-hit clients and weakest lanes; extra freight is an
  estimate shown apart and not added. Then **what the ops room would do**: its levers priced under the scenario
  for the 16 hardest-hit shipments, kept by its rule and chosen exactly within the incident budget and capacity
  limits. When no move pays for itself, it says so.
- **Saved scenarios** are events (`SCENARIO_SAVED`, `SCENARIO_REMOVED`) and show in a table to compare.
- The twin now keeps the cost of lateness in each future, so the stress test gives a range on cost too
  (`StressResult.exposureRange`). The ops room's rule for a move worth making is shared as `worthByRule`.
  Figure defined once as `scenarioImpact`; tests in `scenariotest` and `tests/browser/scenario.spec.ts`.

## Weekly digests per role (#211) (2026-12-17)

Closes #211.

- Analytics → Digests: the weekly digest for operations, account managers and leadership, previewed in the app. It is built by rules from the KPI tree's top measures, what changed this week, targets at risk and data quality, each line with its figures and range, and opens the screen it comes from. Operations sees carriers, lanes and places; account managers see clients and the book, with nothing internal; leadership sees everything, cost included. Claude can word it as a message, and a wording that brings in a figure not in the digest is refused. Sending by email, Slack or Teams is a code-session follow-up through the alert channels.

## Lane heatmaps on the globe (#210) (2026-12-17)

Closes #210.

- Globe: colour every lane by median delay, on-time rate, exceptions, cost per kg (internal, not for viewers) or emission intensity (an estimate) over the last 30, 90 or 180 days. One hue in five even steps from the best lane to the worst, with a legend giving the values at each end; lanes with fewer than 3 shipments in grey. Hovering a lane shows its value with its range and the number of shipments; clicking opens the lane with every measure and its shipments.

## Analyst workbench (#209) (2026-12-17)

Closes #209.

- Analytics → Workbench: read-only SQL over shipments, legs, exceptions, carrier invoices and the event log (without payloads), in the browser. A small query engine written for it (`kernel/sqlmini.ts`): SELECT only, one table at a time, with WHERE, GROUP BY, HAVING, ORDER BY, LIMIT, the usual aggregates and date functions, and no eval. Full engines were measured on #209 at 0.5 to 0.9 MB on the single-file artifact. Queries are saved and shared, results show as a table or a chart, and a saved query pins to a personal board and re-runs there. A viewer's tables have no cost, revenue, margin or invoice amounts.

## KPI tree for leadership (#208) (2026-12-17)

Closes #208.

- Analytics → KPI tree: the on-time rate, exceptions, cost per kg (internal) and emission intensity (an estimate) for the period, broken down by mode and then carrier or lane, the on-time rate also by journey stage and cost also by approved spend per charge type. Each line shows the catalogue's value with its range and the change verdict against the period before, and opens the shipments behind it. A client-safe version leaves out cost and charges. The Analytics tabs now wrap onto full rows.

## Rankings among peers (#207) (2026-12-17)

Closes #207.

- Analytics → Peers: each lane, carrier and client ranked among like-for-like peers on any rate, median or ratio, as a percentile from 0 (the worst) to 100 (the best) with a range. Lanes are compared within their mode and trade, carriers within their mode, a carrier on a lane with the other carriers there (so one that leads on a lane and trails on another shows both), clients with all clients. A rate's range comes from what its shipments allow, so few shipments give a wide range rather than being hidden.

## Freight spend breakdown and market benchmark (#206) (2026-12-17)

Published artifact version: `1797540283-86f7`. Closes #206.

- Analytics → Freight spend (internal): approved carrier spend by month, carrier, lane, mode and charge type, adding up to the approved invoices; leakage, the approved charges with no contract basis and the part above the contract on lines a person accepted; and contract rates set against a market index a person types in with its source and date. Nothing is fetched until a licensed feed exists.

## Targets on any measure (#205) (2026-12-17)

Published artifact version: `1797539833-99c8`. Closes #205.

- Analytics → Targets: an admin sets a target on any measure for the book or a client, lane or carrier (at least or at most, from the measure's direction). Each target shows the last 4 weeks and the forecast for the next 4 with its range, and a standing: likely, uncertain or unlikely. Clients' on-time targets are read from the SLA budget or their defaults, so there is one target per thing. A target turning unlikely is recorded as at risk once that week for the alert channels.

## Daily briefing per role (2026-12-17, fourth builder)

Closes #185. Both forms of the product; in the Claude artifact it builds when the Tower opens.

- **A daily briefing at the top of the Tower**: what changed since you last read it (or in the last 16 hours),
  what waits on a decision today, and what the OS did on its own, each as a figure that opens the screen it comes
  from (deliveries and late shipments open the shipment list filtered to them).
- **For your role**: operations (exceptions past their clock or due within 24 hours, ops room plans, intake,
  tenders, handovers), account manager (client delay updates due, shipments running late, open claims, client
  invoices in draft) or admin (client invoices and credit notes, carrier invoices, lane tenders, plans). It opens
  on admin for admins and operations for everyone else; the choice is kept in the browser.
- **Worded by rules, or by Claude on request.** Claude gets only the figures; a wording that brings in a number
  the figures do not hold is refused and the rule-written text stays. Sandbox figures are labelled simulated.
- "Mark as read" folds it to one line until the next period; how and when you read it is kept in this browser.
- New `kernel/briefing.ts`, `ui/Briefing.tsx`, `briefingProse` in `kernel/ai.ts` and one definition
  (`briefing`) in `metrics.ts`. No new event types, no `KernelApi` change, no migration. Test: `briefingtest`.
- Left for the code session: the scheduled worker preparing the briefing in the standalone app.

## Load securing against the CTU Code (2026-12-18, agent team)

Closes #179.

- **Logistics → Loading shows what securing each container or truck needs**, under its packing plan: for each
  direction, the force the goods put on their securing at the CTU Code's accelerations (road 0.8 g forward, 0.5 g
  back and sideways; sea legs as the unrestricted area, 0.4 g lengthwise with 0.2 g down and 0.8 g sideways; the
  worst leg of the route sets each direction), what friction and the walls hold, and what is left.
- **Each line says what to do and the rule behind it**, with the Code's section: gaps to fill (no more than 15 cm
  of voids), a fence of battens at the doors, a dunnage bag in a middle gap with the force on it and what the bag
  takes, top-over straps and lashing points, and columns that would tip. Truck walls carry no rating, so they count
  for nothing. Air and LCL say why they are not covered.
- **A checklist the loader ticks** for a planned load, recorded as a new event with who ticked it. Photos come later
  with the driver link (#152).
- Assumptions are stated: sea area C, friction 0.3 with the floor not on file, sample straps, bag and battens.
  Defined as `securingForce` in `kernel/metrics.ts`.
- Tests: `securetest` (47 assertions, including the Code's worked example of six battens holding 7.5 t: 29 < 6 + 24
  = 30 kN) and `securing.spec.ts`.

## Cargo sensors (2026-12-18, code session)

Closes #186 (the screens are #197).

- **Readings from trackers travelling with the goods** (temperature, humidity, shock, light, door, position) are
  posted to a new `sensors` Edge Function with the team's ingest key and recorded on the live shipment the device
  is linked to. Readings from a device linked to nothing wait in the intake queue. The format is a documented
  generic JSON; no tracker vendor's own format is read yet.
- **Limits per client or per shipment**, and excursions against them raise exceptions: temperature outside its
  band for longer than the allowed minutes, humidity, shock, or the unit opened while a leg is under way. With no
  limits, nothing is an excursion. Readings before the first reported step or after delivery are not judged, and
  each tracker on a shipment is judged on its own readings.
- **Claims carry the readings**: a damage or shortage claim's evidence lists the leg's readings and each excursion.
- Readings never reach a client. Practice readings for the sandbox are ready (`sampleReadings`) for the screens to
  use. New migration `20261218050000_sensors.sql`; tests `sensortest` and `tests/backend/sensors.test.ts`.

## 0.54.0 – forecasts for every measure (2026-12-17)

Published artifact version: `1797539144-212d`. Closes #204.

- **Analytics → Forecasts.** The next 8 weeks of on time, median delivery against plan, exceptions per shipment, cost per kg (internal), emission intensity (an estimate) and shipments, for the whole book and each client, lane and carrier.
- **Method stated**: each past week's value from the measure's own definition (weeks under 8 shipments have none, except the count); the forecast is the average of the last 6 weeks with a value.
- **Range from past errors**: the same method run as of every past week at each horizon, the 10th to 90th percentile of its errors added to the level, or the 1-week errors widened by √h where there are too few. Shares stay between 0 and 1.
- **Coverage**: how often past weeks fell inside their range (about 80% means the range can be believed), shown beside each forecast once 5 past weeks can be checked.
- A chart of past weeks and the forecast with its band, one axis and a legend, values on hover. Under 8 weeks with a value there is no forecast, and the screen says so.
- Defined as `measureForecast` in `kernel/metrics.ts`. A step in the Analytics tour.
- Tests: `mforecasttest` (13 assertions) and `forecasts.spec.ts`.

## 0.53.0 – data quality score (2026-12-17)

Published artifact version: `1797537673-7194`. Closes #203.

- **Analytics → Data quality.** Every step and status message of the last 28 days checked, per carrier, message source and client: steps never reported though a later one was, actual times recorded over 6 hours late, times out of order, open steps 2 days past plan with no actual and no fresh estimate, and conflicting actual times. Each problem counted against the chances it had, so busy carriers are not marked down for volume.
- **Score** = 100 × (1 − problems ÷ chances), under 80 is poor, with each check as a share with its 95% range and the last four weeks.
- **Trust note**: a What changed finding whose shipments are more than 30% on carriers scoring under 80 says its figures rest mostly on poor data.
- The simulator's unreported steps show up as missing steps, as they should.
- Defined as `dataQuality` in `kernel/metrics.ts`. A step in the Analytics tour.
- Tests: `dqtest` (14 assertions) and `dataquality.spec.ts`.

## 0.52.0 – what changed this week (2026-12-17)

Published artifact version: `1797537157-ef12`. Closes #201.

- **Analytics → What changed.** Every testable measure (on time, median delivery against plan, exceptions per shipment, cost per kg, emission intensity) for the whole book and each client, lane, carrier, mode, origin, destination and carrier on a lane, over the last 7 days against the 28 before. Findings need a real change by `change()` and must also pass a false discovery control (Benjamini-Hochberg at 10%), since hundreds of slices are tested at once.
- **Ranked** by shipments in the slice times the size of the change; each finding gives both periods with ranges and counts, what it means in its own terms (late deliveries, hours, exceptions, rupees internal, CO2e as an estimate), opens Explain on its measure and lists the shipments behind it.
- **Folding**: a wider finding whose change disappears once a narrower finding's shipments are taken out is shown as explained by it, trying the narrowest first, so the whole book getting later is credited to the carrier on the lane that caused it.
- **`change()` now tests ratios** that name a per-shipment value (`testOn`): exceptions per shipment, cost per kg and emission intensity were 'moves with volume and mix' and now get real verdicts in Explore and Explain too. When fewer than 8 shipments differ from the most common value (most shipments with no exception, say), the verdict is 'too few shipments to say' rather than a test the approximation cannot support.
- Defined as `whatChanged` in `kernel/metrics.ts`. A step in the Analytics tour.
- Tests: `changestest` (15 assertions) and `changes.spec.ts`.

## Container choice (2026-12-17, third builder)

Closes #180.

- **Logistics → Loading shows the container options** for a sea group or load: 20 ft, 40 ft, 40 ft high cube and
  LCL, each with how many boxes it needs, whether the goods fit, the cost from the cheapest valid rate card on the
  ocean leg (with the carrier and card version), the cost per piece and per cbm, and the paid-for space left empty.
  The cheapest option that fits is marked; a missing rate says so rather than guessing.
- **A load's container can be set before tendering** ("Use 40 ft high cube"), recorded as a new event with who set
  it and what it was; it is refused once a tender has gone out.
- **LCL is carried through**: quotes price it per revenue tonne (the larger of cbm and tonnes, at least 1), the
  sample rate cards carry an LCL rate, freight audit bills it per revenue tonne with no per-container charges or
  demurrage, and the packing plan says there is no box to plan.
- Defined as `boxCost` and `boxLeftover` in `kernel/metrics.ts`. Simulated rate cards stay labelled as such.
- Tests: `boxtest` (45 assertions) and `boxchoice.spec.ts`.

## 0.51.0 – labour planning (2026-12-17)

Published artifact version: `1797536277-a5ee`. Closes #176.

- **Network → Warehouse twin → Labour plan.** People needed per shift and step for the next 14 days: the day's work as the twin counts it (travel included for put away and picking), scaled each week by the volume forecast (#122) for lanes ending at the site with its 10% to 90% range, and each day by that weekday's share of recent arrivals at the site, split over the shifts by their hours, at 85% of each shift on task.
- **Against the people planned**: the twin's roster, or people entered for a day and shift (`LABOUR_PLANNED`). Shifts short at the middle volume, and those short even at the low end, are marked, with the steps short.
- **Cost to close a gap** with overtime or agency staff at hourly rates for the site (typical rates until an admin enters the site's own, said on screen). Internal.
- With no forecast for the site's lanes, each day is the twin's day with no range, and the screen says so. With under 50 recent arrivals the week is even. Team workload (#132) measures exceptions handled per shift, so its pace is not used here; the site's pace from the twin is.
- Defined as `labourNeed` in `kernel/metrics.ts`. A step in the Setup tour.
- Tests: `labourtest` (21 assertions) and `labour.spec.ts`.

## 0.50.0 – slotting (2026-12-17)

Published artifact version: `1797535624-a7c5`. Closes #175.

- **Network → Warehouse twin → Slotting.** Where each item should sit: every bay of the site's layout at two levels, the floor and an upper level for items up to 20 kg a unit (an item whose weight is not known stays on the floor), one item per location.
- **The proposal** puts the busiest items nearest the dock (picks a day from the site's stock records at 12 units a line) and an item's most frequent partner, when the two share at least a fifth of its orders, in the next location. Items beyond the layout's locations are left as they are, which the screen says.
- **Walking per order** (out to the furthest item and back, over the site's orders of the last 90 days) is shown now and after, as an estimate. With no orders to judge by, items are not paired and the proposal is judged on the walk to an average pick. The twin runs the day with each slotting through a new `pickM` what-if.
- **Approval**: a person approves the re-slot (`SLOTTING_APPROVED`); nothing moves from the page, and the moves become the current slotting only when recorded as done. With no slotting recorded, items are assumed in item-code order from the nearest location, which the screen says. A sample current slotting is sandbox only.
- **Warehouse twin fixes**: a site whose stock records give under 200 lines a day uses typical volumes, keeping the site's own mix of busy and slow items, so practice stock no longer sizes a near-empty day.
- Defined as `slotting` in `kernel/metrics.ts`. A step in the Setup tour.
- Tests: `slottingtest` (25 assertions) and `slotting.spec.ts`.

## Feed keys for a scheduled refresh (2026-12-18, code session)

Closes #173. Standalone only.

- **Power BI can refresh the analytics feed on a schedule** with a feed key in place of a sign-in that lasts an
  hour. An admin makes a key for a team with a scope (the feed as a viewer gets it, as an admin gets it, or one
  client's) and an expiry; the key is shown once and only its SHA-256 is stored. Each key records when it was last used and can
  be revoked at once; a revoked, expired or unknown key gets 401.
- A client key reads only that client's client-safe feed: no money, no exceptions, no other client. A team key
  can read the team's raw log as a viewer could, so it is for people who could be viewers; anyone outside the
  team gets a client key.
- The function checks the key through database functions that return only what its scope allows, so it holds no
  key but the public one. New migration `20261218040000_feed_keys.sql`; tests in `feedtest` and
  `tests/backend/feedkeys.test.ts`. The admin screen to make and revoke keys is #191.

## 0.49.0 – warehouse twin (2026-12-17)

Published artifact version: `1797534598-5760`. Closes #174.

- **Network → Warehouse twin.** One day at a site simulated minute by minute: trucks unloaded at docks into staging, pallets put away, order lines picked, orders packed and loaded onto outbound trucks by their cut-off. People work a step only while rostered; a truck being unloaded or loaded holds a dock; staging holds received pallets and packed orders, and when full it stops unloading and packing.
- **Results with ranges** over 30 runs: orders loaded by their cut-off, the busiest step and when its queue passes an hour of work, people and dock use, staging at its fullest and minutes it blocked work, truck waits, and units done per hour by step.
- **What-ifs** run beside the plan: another shift, people added per step, fast movers near the dock (the busiest fifth of items in the nearest fifth of locations), and volume, with a peak-day button.
- **Layout and roster** per site (docks, staging, aisles and bays, minutes per unit at each step, people per step per shift), entered by a person. Typical pace figures are used until the site's own are entered, and the screen says so. Team workload (#132) measures exceptions handled, not warehouse tasks, so it does not supply these paces.
- The day's volume is sized from the site's stock records (#127) at 12 units a line and 48 a pallet, with the share of picks on the busiest items, or typical volumes where there are none. Everything on the screen is labelled simulated; sample layouts in the sandbox are marked as sample.
- Defined as `warehouseTwin` in `kernel/metrics.ts`. A step in the Setup tour.
- Tests: `whtwintest` (22 assertions) and `warehouse.spec.ts`.

## Client portal (2026-12-17, third builder)

Part of #12: the client half. Standalone only, signed in to Supabase; the Claude artifact has no client users.

- **A client user who signs in gets their own client's page** in place of the app: their shipments in transit
  and delivered, with planned and expected delivery, how far each is from plan, the latest and next step, their
  references, proof of delivery and estimated emissions, with a search and a filter.
- **Figures with their ranges**: the on-time rate and the median delivery against plan for the last 90 days, and
  the emissions of those shipments marked as an estimate, all from the app's own measures.
- **Updates from the team**: the delay notices and weekly summaries a person approved for this client.
- **A CSV download** of the shipments, with the columns the analytics feed gives a client.
- It reads only the client-safe copy of the live log for that client and updates as new steps arrive. It writes
  nothing and shows no money, carrier rates, exceptions, other clients or practice data.
- Carrier pages (milestones and tender answers) are still to come: they need a decision on carrier accounts.
- New `kernel/portal.ts` and `ui/ClientPortal.tsx`; sign-in routes client users there. Tests: `portaltest`,
  `tests/backend/portal.test.ts` and `tests/backend/portal.spec.ts` (against local Supabase in CI).

## Analytics feed for BI tools (2026-12-17, third builder)

Closes #37. Standalone only: the Claude artifact has no server to serve it.

- **A new `feed` Edge Function** gives Power BI, Excel or a warehouse a team's live figures as flat tables:
  shipments, legs, milestones, exceptions, costs, emissions, measures and definitions, as JSON or one table as a
  CSV file, for a period (90 days by default) and the app's client and mode filters.
- **Same numbers as the app.** Rows come from `buildRows` with the app's contracts, billing rates, returns,
  claims, radar and exceptions, and each figure in the measures table is that measure's own calculation, for the
  whole period and per month, with its range. Archived shipments are included.
- **Who sees what is decided by row-level security**, as the function reads with the caller's own sign-in and
  holds no secret key. Admins get money; other members get no costs, revenue or margin; a client portal user
  gets only their own client's feed, from the client-safe copy of the log, with no money and no exceptions, and a
  member can preview that client feed.
- Live data only; emissions are marked as estimates, and the notes say which figures may not be added up.
- Measures now carry `internal` (money) and `estimate` flags in `kernel/metrics.ts`, which the feed uses.
- Fixed: the invoice audit no longer fails on an invoice for an archived shipment (it now finds no contract).
- New `kernel/feed.ts`, `server/feed/edge.ts` and `supabase/functions/feed`. Tests: `feedtest` and
  `tests/backend/feed.test.ts` (against local Supabase in CI). Not deployed from here, and a scheduled Power BI
  refresh needs a longer-lived feed key (an access token lasts an hour).

## 0.48.0 – returns, handling instructions, emissions reports, delivery links, alert settings (2026-12-17)

Published artifact version: `1797512834-14b9`. Five slices by the third builder, merged after 0.47.0 and first published together in this version. Delivery links and alert settings appear only in the standalone app signed in to Supabase; the artifact shows nothing for them.

### Alert settings (2026-12-17, third builder)

Closes #160. First published in 0.48.0.

- **Sim & data → Alerts, team channel.** An admin adds, replaces or removes the team's Slack or Teams channel by pasting its incoming-webhook address. A wrong address is refused with the reason before it is sent, and the database checks it again. The address is never shown back: every member sees only which channels are set, since when, and how the last post went (sent, or failed with the reason).
- The screen says what a channel message holds: the plan, the number of moves, the late forecast and a link to the ops room, never costs and never an approve link.
- **My alerts.** Each person turns plan alerts on or off and sets quiet hours and their time zone, and sees their latest alerts. Email sending is not switched on yet, so alerts are recorded as held, and the screen says so. Viewers are told that plan alerts go to contributors and admins.
- Only in the standalone app signed in to Supabase, through a new optional `alerts` member of the storage seam (`Backend.alerts`, `k.alerts`).
- New `kernel/alertsettings.ts` and `ui/AlertSettings.tsx`. Tests: `alertsettingstest`, `tests/backend/alertsettings.test.ts` (against local Supabase in CI) and `alertsettings.spec.ts`.

### Delivery links for drivers (2026-12-17, third builder)

Closes #152 (#167). First published in 0.48.0.

- **On the shipment panel**, for a live shipment with a leg that ends in delivery, a contributor or admin makes a delivery link for the driver: pick the leg, choose how long it lasts (1 hour to 7 days, 3 days by default) and copy it. The link is shown once and nothing is sent from the OS; the person sends it.
- **What the driver sent** is shown on the shipment: who signed, when the phone took it and when it arrived, the location if the driver shared it, whether it set the delivery time or is waiting in the intake queue for a person, and the photo and signature from the team's private storage.
- Only in the standalone app signed in to Supabase: the Claude artifact and practice shipments get no link and no empty section. The link goes through a new optional `pod` member of the storage seam (`Backend.pod`, `k.pod`).
- New `kernel/podlink.ts` and `ui/DriverPod.tsx`. Tests: `podlinktest`, `tests/backend/podlink.test.ts` (against local Supabase in CI) and `podlink.spec.ts`.

### Client handling instructions (2026-12-17, third builder)

Closes #133 (#166). First published in 0.48.0.

- **Orders → Handling instructions.** An instruction is written once for a client, a site, a lane or an item, with the step it applies to (pickup, receipt at origin, loading, customs, warehouse in or out, delivery). Removing one keeps it as it was for steps that already happened.
- **At the right step**: the shipment panel lists the instructions for each leg at their step, and an exception lists those for its leg beside the playbook. A person ticks one when it was followed, with who and when; a step coming up within a day shows its instructions as due now.
- **Missed instructions counted**: a step that happened with no tick by 2 hours after is a miss. The missed share over 90 days, by instruction, client and step, each with its Wilson range, and the latest misses linked to their shipments.
- **What worked last time** shows how often past cases were delivered on time with every instruction followed and with one missed, each with its range.
- Defined as `instructionsMissed` and `instructionsAndSaved` in `kernel/metrics.ts`. New `kernel/instructions.ts`. Sample instructions and ticks are sandbox only and say so.
- Tests: `instructionstest` and `instructions.spec.ts`.

### Returns (2026-12-17, third builder)

Closes #131 (#165). First published in 0.48.0.

- **Orders → Returns.** A return is its own record linked to the delivered shipment: requested for some of its units, authorised or refused by an admin (with an RMA), then picked up, received at the return site, inspected line by line and disposed of as restock, repair or scrap. Each step is recorded by a person with when it happened; nothing is sent to the client or a carrier.
- **SLAs per step** from the step before (2 days to authorise, 3 to pick up, the trip back by road distance, 2 to inspect, 3 to dispose of). Late and overdue steps are shown, and returns on time with a range and the median days to disposal with its range.
- **Cost and charge kept apart**: the trip back and handling as an internal estimate from stated assumptions, and the charge from the client's agreed return rate (admin only), billed as a line on the next client invoice draft, once.
- **Return rates** by client, lane and item over 90 days, each with its Wilson range. Sandbox sample returns say they are practice data.
- Defined as `returnRate`, `returnSla`, `returnCost` and `returnCharge` in `kernel/metrics.ts`. New `kernel/returns.ts`.
- Tests: `returnstest` and `returns.spec.ts`.

### Emissions reporting and targets (2026-12-17, third builder)

Closes #134. First published in 0.48.0.

- **A client's emissions report** (Analytics → Emissions, with a client chosen): total and intensity with a likely range from the published spread of each mode's intensity, by mode on the ISO 14083 structure (transport and hub handling), by lane and by carrier. The sandbox says the shipments are simulated.
- **Targets per client**: an admin sets a cut in intensity by a date against the last 90 days as the baseline (`EMISSIONS_TARGET_SET`, admin only). The trend shows six months with their ranges against the straight path to the target, and whether the latest complete month is on the path.
- **Moving freight to another mode**: for each of the client's lanes, the other modes between the same regions in the network, with the CO2e saved a month at the client's volume (25, 50 or 100% moved), its range and the transit change from the network-change tool. Cost is shown as internal and never added to emissions.
- **The client report pack** adds the range, the target and how it stands, and the modal shift lines (emissions and transit only, no cost).
- Defined as `emissionsReport`, `emissionsTarget` and `modalShift` in `kernel/metrics.ts`. New `kernel/carbonreport.ts`.
- Tests: `carbonreporttest` and `emissions.spec.ts`.

## Team workload (2026-12-17, third builder)

Closes #132 (#153). My work → Team workload for admins: open and expected exceptions per person and shift (IST), time to acknowledge and resolve with ranges, people needed against the volume forecast, and a suggested rebalance that assigns only when pressed. Tests: `workloadtest` and `workload.spec.ts`.

## 0.47.0 – carrier and supplier onboarding (2026-12-17)

Published artifact version: `1797498322-753c`. Closes #130.

- **Network → Partners.** Insurance, licences and certificates per carrier or supplier, each with an expiry date. Within 30 days of expiry is a warning.
- **The block.** A carrier with an expired document cannot be sent a tender or awarded a lane: refused in code in `sendTender` and `awardRfq`, and the autopilot passes over it (`nextToTender`). An admin lifts the block with a reason, for at most 30 days (`CARRIER_BLOCK_LIFTED`); the lift ends early if a further document expires. A document never entered blocks nothing. The ranked carriers on a load say when one is blocked.
- **Onboarding checklist** per carrier (insurance and licence in date, a rate card on file, and steps a person ticks) and per supplier.
- **Supplier performance**: handed over on time and lines in full, each with a 95% range, grouped by the client and the place its orders ship from until orders carry a supplier name; a supplier can be named.
- In the sandbox, sample documents are marked as sample, and the lapsed and expiring ones are put on the made-up carriers only.
- Defined as `partnerDocs` and `supplierPerformance` in `kernel/metrics.ts`. A step in the Setup tour.
- Tests: `onboardingtest` (28 assertions) and `partners.spec.ts`.

## 0.46.0 – dock appointments (2026-12-17)

Published artifact version: `1797497602-4332`. Closes #129.

- **Network → Docks.** A site is set up with its docks, slot length, receiving hours on its own clock and free time. A day view shows docks down and slots across.
- **Appointments** hold one dock and slot per delivery. A clash, a dock the site does not have, a time off the slot grid or outside receiving hours, and a second appointment for the same shipment are refused in code.
- **When the ETA moves**: an appointment whose truck is now expected more than 30 minutes after its slot starts is marked, and the first free slot at or after the new arrival is proposed. Open deliveries with no appointment get a slot proposed too. A person books and moves; a move at a client's own site (a plant or consignee) is approved one at a time with a reason, and nothing is sent to a site or carrier.
- **Waiting and detention, measured** from gate times (arrival, start on the dock, release): the share on time for the slot with its Wilson range, the median wait with its range, detention hours beyond the site's free time, and missed slots, per site over 30 days. Gate times can be recorded on the screen.
- In the sandbox, sample dock records (setups, past appointments with gate times, appointments for part of what is on its way) are marked as sample.
- Defined as `dockWaiting`, `dockDetention` and `dockFit` in `kernel/metrics.ts`. A step in the Setup tour.
- Tests: `dockstest` (35 assertions) and `docks.spec.ts`.

## 0.45.0 – inventory across sites (2026-12-17)

Published artifact version: `1797497602-4332`. Closes #127.

- **Stock by site** (Orders → Stock by site). A position per item and site is the latest count plus receipts and less dispatches recorded after it; receipts include what sites counted in on delivered shipments. With no count the position rests on movements and says so; a negative one asks for a recount.
- **Days of cover** from the dispatches of the last whole weeks on record (up to four), with the slowest and fastest week as the range. Under a week of history gives no rate.
- **Inbound** is the order lines on shipments not yet delivered, at the middle of the twin's futures with the 10% to 90% range once the twin has run, the predicted ETA otherwise. Cover with inbound is shown as an estimate, with a second figure for arrivals at the late end. Lines delivered with no receipt recorded are listed apart and not counted.
- **Suggestions**: where cover with inbound is under 14 days, move what a site in the same country holds beyond 30 days of its own use, then order the rest, to reach 30 days or to last until what is on its way lands. A person approves each (`STOCK_ACTION_APPROVED`); nothing is ordered or moved from the page, and an approved action counts as on order until it is recorded as moved or cancelled.
- **Site capacity**: units held against the units a site can hold, with what is booked to arrive in 14 days and what would leave at the recent rate beside it, never added in.
- Counts, receipts and dispatches can be recorded by hand. In the sandbox, sample stock records (a count five weeks ago, dispatches since, capacities) are made from the shipments' order lines and marked as sample.
- Defined as `stockOnHand`, `daysOfCover` and `siteCapacity` in `kernel/metrics.ts`.
- The guide gains steps for Stock by site and for Loading (#128, built by the third builder and first published with this version's predecessor).
- Tests: `inventorytest` (44 assertions) and `inventory.spec.ts`.

## 0.44.1 – the log for an auditor, from the data screen (2026-12-17)

Published artifact version: `1797497602-4332`. Closes #150.

- **Sim & data → History integrity → Export the log for an auditor** (admins). One file with every shipment's chained history and seals, built by `logExport` in `kernel/chain.ts`, saved through the artifact's downloads or as a browser download.
- The export's digest is shown with a copy button and the instruction to send it separately from the file, and how to check the file: `node tools/verify-log.mjs`.
- In the sandbox the file name and the screen say it is practice data.
- Test: `logexport.spec.ts` downloads the export and runs the standalone verifier on it.

## 0.44.0 – client contracts and quarterly reviews (2026-12-17)

Published artifact version: `1797495114-2c3e`. Closes #126.

- **A contract per client** (Client updates → Contract): when a delivery counts as late per mode, proof-of-delivery hours, the on-time target, the late-delivery penalty (per late delivery, per day beyond the allowance, a cap per shipment), payment terms, the end date and the notice period. Saved by an admin as `CLIENT_CONTRACT_SET`.
- **Per-client SLAs.** The contract's late allowance and proof-of-delivery hours replace the lane, mode and tier values for that client's shipments everywhere (`shipSla`, the delay rule, on-time, the twin, the SLA budget). This closes the known gap that SLAs were per tier only; times to acknowledge and resolve exceptions remain per tier.
- **One place per figure.** The contract's target feeds the SLA budget, its penalty clause the cost of lateness, and its payment terms receivables. Where one of these is changed on its own screen after the contract was saved, the later change holds and the contract screen says so.
- **Penalties** are worked out from recorded deliveries with the same sum the twin charges a late future, by quarter, with what is credited, awaiting approval and not yet credited. A credit note for the remainder is drafted against the approved invoice with the most room; it is final only when an admin approves it in Client billing.
- **Renewal reminders** from 60 days before the notice deadline, on the tab and its label.
- **The agreement reader**: paste the text and Claude or rules return terms, each with the passage it came from; every passage and value is checked against the text, a penalty left open or a date readable two ways is listed as unclear, and text addressed to the reader is reported, not followed. A made-up sample agreement is offered in the sandbox only.
- **Quarterly review** (Client updates → Quarterly review): the client's own results against its own contract from the dashboard's measures, with ranges, the change on the quarter before as judged by `change()`, late deliveries, exceptions, penalties and credits, emissions as an estimate, and the contract dates. No cost, revenue or margin. Copied or created as a Claude Doc by a person; nothing is sent.
- Defined as `contractPenalty` and `contractRenewal` in `kernel/metrics.ts`. Two steps added to the Clients tour. The report preview now shows an italic note as italic.
- Tests: `clientcontracttest` (42 assertions) and `clientcontracts.spec.ts`.

## Container and truck loading (2026-12-17, third builder)

Closes #128. First published in the artifact with 0.44.0.

- **Orders → Loading**: a packing plan for each group of orders that could travel together and each load being planned or tendered, with a floor plan per unit, fill by volume, weight and floor (lowest and highest unit as the range), axle loads or container balance, and checks. The plan is a floor plan of stacked columns, not a full 3D search.
- The consolidation finder's cards say whether a group fits the units its saving was priced on.
- `kernel/loading.ts` is pure and writes no events. Package sizes and axle allowances are sample figures, and the screen says so.
- Defined as `loadFill`, `loadBalance` and `loadCostPerPiece` in `kernel/metrics.ts`. Tests: `loadingtest` and `loading.spec.ts`.

## 0.43.0 – trade compliance (2026-12-17)

Published artifact version: `1797493182-2195`. Closes #125.

- **Screening.** The client, the carriers of the legs and the shipper and consignee read from documents are compared with a denied-party list behind a new seam, `sources.denied`. A name close to an entry (three quarters of its words, ignoring company suffixes) is a possible match, not a finding: the shipment is on hold until an admin clears the match with a reason. The built-in list holds made-up names for the sandbox; live shipments are not screened against it and the screen says no list is connected.
- **Origin and duty.** Certificates of origin are a document kind, with the country of origin read from them. Where the duty table has a lower basic duty for that origin under a trade agreement (sample agreements in the sandbox), the estimated saving is shown; without a certificate the goods do not qualify and the possibility is shown instead.
- **Indian road papers.** Unfinished road legs inside India are checked for an e-way bill that is present, unexpired and valid to the expected arrival, and an attached commercial invoice for its e-invoice reference (IRN), which the document reader now takes.
- Shown on each shipment's Documents tab and, for everything in flight, in Audit → Compliance. Defined as `tradeCompliance` in `kernel/metrics.ts`; `dutyOn` in `kernel/landed.ts` is the one duty formula. Added to the map of inputs and the guide.
- `KernelApi.record` now refuses a payload field named like a base event field (`shipmentId`, `source`, `actor`…), which would be silently overwritten.
- Tests: `compliancetest` (25 assertions) and `compliance.spec.ts`.

## Production basics: backups and restore on the free plan (2026-12-17, code session)

Part of #108.

- **History of every change.** Inserts, changes and deletions to a team's documents, members and client users are kept with the row as it was, for 30 days, in a `backup` schema the API does not serve. A daily `pg_cron` job drops older history.
- **Restore to a moment.** `backup_restore(team, back_to, apply)` (service key or SQL editor only) undoes every later change, newest first; a dry run reports first. A restore can itself be undone.
- Protects against bad edits, not against losing the project; Storage files are not covered. Rehearsed by `tests/backend/backup.test.ts` (3 tests).

## Proof of delivery from the driver's phone (2026-12-17, code session)

Closes #135.

- **A link per delivery.** `create_pod_link` (contributors and admins, live shipments, delivery legs only) returns a token once; only its hash is kept. Expired links are refused.
- **The phone page** `pod.html`: photo, receiver's name, signature, location only if allowed. Kept on the phone until sent, retried when back online. Opening the page with no signal at all does not work yet (no service worker).
- **Recorded as events, never guessed.** New event `POD_CAPTURED` (files with SHA-256, capture and receipt times), `POD_UPLOADED`, and the delivery actual through the carrier tracking rule; anything that does not fit goes to the intake queue. New source `driver`.
- Evidence cannot be replaced once recorded; a retry writes nothing; the client copy leaves out the photo, name and location. Backend test `pod.test.ts` (5 tests). The button to make a link is #152.

## Alerts to Slack and Teams (2026-12-17, code session)

Part of #104.

- **One message per drafted plan to each team channel,** through its incoming webhook: the plan, how many moves, the late forecast and a link to the ops room. No costs and no approve link, because a channel can be shared.
- `set_team_channel` (admins; Slack and Teams webhook addresses only) and `team_channel_status` (members; never shows the address). Posts are logged in `notifications` and counted in `worker_runs.channel_posts`.
- Tests: `channeltest` (17 checks) and `tests/backend/channels.test.ts` (4 tests). The settings screen is #160.

## Production basics, part 1: monitoring and the auditor's log (2026-12-17, code session)

Part of #108.
- **Monitor workflow** (replaces Worker health): every 30 minutes it checks the page, the Claude proxy (on, at most 5 failed calls in the last hour through a new `GET /api/ai?health=1`), the approve/reject function and the worker. A failure is emailed by GitHub and opens or updates an `incident` issue.
- **The log for an auditor:** `logExport` puts every shipment's chained history and seals in one file with a digest; `tools/verify-log.mjs` verifies it with Node alone and none of the app's code.
- **Tests.** `auditexporttest` (8 checks) runs the standalone script: an untouched export passes; a changed event fails, naming the link; a change with recomputed links fails on the seal; a removed shipment or a careful change to an unsealed one passes alone but changes the digest sent separately; a wrong digest fails.
- **Correction (part 2):** the seals travel in the same file, so a file changed after export with its seals rewritten passes on its own; only the digest sent separately shows it. The README, the script's notes and a ninth check now say so. Seals guard against changes in the store after sealing.
- Left on #108: backups within the free plan, and single sign-on once the owner names a provider (no paid plans, owner's decision).

## Client organisations: separate data per client (2026-12-17, code session)

Closes #106.
- **Client users are not team members.** They go in a new table, `client_members` (one client per person per team, managed by admins). Every existing policy keys on `memberships`, so they start with no access to documents, runs, files, alerts or members.
- **What they read** is `client_events`: a copy of the event log made by a trigger on `docs` from an allowlist. Live events only, four types (shipment created, milestones, proof of delivery, approved client notices), each rebuilt from named fields, with open maps cut to named keys. Costs, rates, tenders, invoices, billing, margin, notes and actors never enter (rules 8 and 11).
- **Ownership** comes from each shipment's creation (`shipment_clients`), not from stamping every writer. A notice naming the wrong client for its shipment is dropped. `rebuild_client_events(team)` adds events stored before their shipment's creation (it never deletes: realtime delete notices skip row-level security and would name other clients' rows); the migration backfills existing teams.
- **The event log comes first:** a failure in the copy is logged as a warning and never blocks a write (fractional timestamps, found by the tests, are handled).
- **One client per load.** `planLoad` now refuses orders of two clients in one load (`oneClient` in `orders.ts`); the Orders screen already did, the kernel did not.
- **Tests.** `tests/backend/client.test.ts`: the Claude proxy refuses a client user (403); a client user reads nothing of nine team tables or the file folder, reads only their own client's live events with every key checked against the allowlist, cannot write, move to another client or rebuild; new events arrive as written; team members see every client.

## 0.42.0 – paying carriers and cash (2026-12-17)

Published artifact version: `1797492772-23a8`. Closes #124.

- Audit → Payables & cash: an approved carrier invoice is payable at its approved amount on its date plus the carrier's terms (30 days unless set). Disputed invoices are held in full; invoices still in review are not payable.
- Payment runs: drafted from what is due within a chosen number of days and approved or voided by an admin (rule 4). The projection refuses a run that pays more than is owed, holds a disputed or unknown invoice, lists an invoice twice, or takes an invoice already in a live run. Nothing is paid from the page: an approved run is the instruction for a finance system or a later bank connection.
- Receivables: approved client invoices less approved credit notes with their GST, due on approval plus the client's terms (45 days unless set), with receipts recorded against them.
- Ageing for both sides, and cash by week for eight weeks from approved documents only. Freight delivered but not yet invoiced is shown as one estimate beside the weeks and never added to them (rule 10). Defined as `payablesCash` in `kernel/metrics.ts`. The guide's Money tour gains a step.
- Tests: `paytest` (20 assertions) and `payables.spec.ts`.

## 0.41.0 – cost to serve (2026-12-17)

Published artifact version: `1797492447-d50a`. Closes #123.

- Analytics → Cost to serve (internal): for each delivered shipment priced on both sides, revenue from the client rates, less contract freight, less demurrage and detention accrued, plus claims recovered. That contribution is measured.
- Rolled up by client, lane, mode or carrier, worst margin first, with the middle half of the shipments' own margins as the range, the shipments at a loss, and for a group below the target margin the price rise that would reach it.
- Two estimates sit in their own columns and are never added in (rule 10): handling (exceptions × an assumed time × an assumed cost per hour, both editable) and late-delivery penalties from the client's agreed terms; nothing is counted where only the flat fallback is known. Credit notes are shown by client only.
- Shipments with no client rate or no rate card are counted as not yet priced and left out, not guessed. Defined as `costToServe` in `kernel/metrics.ts`. The guide gains a step.
- Tests: `servetest` (13 assertions) and `costserve.spec.ts`.

## 0.40.0 – volume forecast and carrier allocations (2026-12-17)

Published artifact version: `1797491984-e050`. Closes #122.

- Orders → Forecast & space: each lane week by week. What shipped or is booked (measured), a forecast for coming weeks (the mean of the last 8 complete weeks with the 10th to 90th percentile as its range, an estimate, shown beside the booked figure and never added to it), and how the forecast would have done over past weeks.
- Allocations: space a carrier holds on a lane per week, with an optional minimum and a penalty per shipment short. Recording one needs admin access. Practice allocations in the sandbox, marked as simulated.
- Finished weeks short of a minimum show the penalty incurred (measured). Coming weeks show where the forecast is above the space held, which minimums the unbooked volume cannot cover and roughly what that would cost, and a suggested split of the unbooked volume: minimums first, dearest penalty first. A person can agree the split; nothing is booked from the page.
- Defined once as `volumeForecast` in `kernel/metrics.ts`. The guide's “Winning and planning work” tour gains a step.
- Tests: `alloctest` (17 assertions) and `allocations.spec.ts`.

## 0.39.0 – quotes and the sales pipeline (2026-12-17)

Published artifact version: `1797491647-b635`. Closes #121.

- Orders → Quotes: draft a quote for a client or a prospect on any lanes, with a target margin. Each lane's freight cost is the lowest valid rate card on it (or a cost a person enters); the price is that cost divided by one minus the margin.
- The lane's expected lateness cost, from its carriers' history with a 95% range, sits on its own line and can be offered as a separate delay-risk surcharge. It is never added into the cost (rule 10). A lane with no rate card and no entered cost has no price rather than a guess.
- The client's copy shows prices and any surcharge, never cost or margin (rule 11). Nothing is sent from the page: approving a version records who checked it (rule 4). Only a sent quote can be won or lost; a decided quote is closed.
- A won quote's prices become the client's lane rates (admin access, like any rate change). The win rate is shown with its range. Defined as `quotePrice` and `quoteWinRate` in `kernel/metrics.ts`.
- KernelApi gains `record(event, area, key)`, a general writer for a module's events with a fixed id per key; new modules project their own state from `k.events`.
- The guide gains a tour, “Winning and planning work”.
- Tests: `quotetest` (18 assertions) and `quotes.spec.ts`.

## Booking messages out: IFTMIN (2026-12-16, code session)

Closes #105 (with part 1 below).
- **What it does.** Once a person books a load in the live workspace, the scheduled worker writes an EDIFACT IFTMIN booking request for each ocean leg to the team's `outbox/` folder of the `edi` bucket, and records it as a new event, `BOOKING_MESSAGE_WRITTEN`, so it is written once. Nothing is sent.
- **Only what the plan holds** (rule 7): the shipment reference, the carrier's SCAC, ports as UN/LOCODEs, planned departure and arrival in each port's time zone, equipment as ISO 6346 codes, weight, pieces, goods description and purchase orders. A leg missing one of these is skipped, with the reason in the run log.
- **None for** bookings by the system or an agent, sandbox bookings, bookings over 14 days old, or legs already under way. Road and air are not covered.
- **Off until** the owner sets `EDI_SENDER_ID`. Migration `…_outbox` adds `worker_runs.booking_messages`.
- **Tests.** `iftmintest` (28 checks), including Latin-1 or UTF-8 declared to suit the text, and a round trip through our own reader with `'`, `+`, `:` and `?` in the text; a backend test writes to real Storage and checks a second run writes nothing. `tests/backend/notify.test.ts` now runs at a fixed instant, because at some times of day its simulated fixture had only one incident worth a plan.

## 0.38.0 – a fuller guide: tours through every part of the OS (2026-12-16)

- The guided demo is now a guide with eight tours: the story in ten steps (unchanged, still loading the demo data), running the day, disruption and recovery, money, carriers and procurement, clients, analytics and AI, and setup and control. 67 steps in all.
- Each step opens its screen, clicks the tab or row it needs, draws a ring round the part it describes and follows it as the page moves, and says what it is for. Steps that need data say so when it is missing.
- Some steps ask you to try something (acknowledge an exception, attach the sample document, draft a client invoice, open a tender, approve a plan) and tick off when the event log shows it done.
- “All tours” lists the chapters with what each covers and how far you have got; progress is kept in this browser. The last step of a tour offers the next one.
- Tours are data (`src/ui/tours.ts`); targets are found by aria-label or by the text a control starts with (`src/ui/guideTarget.ts`).
- Tests: `guide.spec.ts` walks every step of every tour and fails if any step's target is not found, so a renamed control shows up in CI.

Published artifact version: `1797422550-0b57`. Closes #118.

## EDI and file drops: status and invoices (2026-12-16, code session)

Part of #105.
- **What it does.** The scheduled worker reads files dropped in each team's inbox folder of the private Storage bucket `edi`, logs each file in `edi_files` with its hash, and moves it to `processed/` or `rejected/`.
- **Status files.** IFTSTA and X12 214 statuses become live milestones only by the rule carrier tracking uses, now shared in `server/carriers/match.ts`. Everything else goes to the intake queue.
- **Invoices.** INVOIC, X12 210 and CSV invoices become `INVOICE_RECEIVED`.
- **Rejections.** A bad file is rejected with a reason that names the segment.
- **Code maps.** New `EDI_CODE` in `ref.ts`, sourced from published guides.
- **New source.** `'edi'` is added to `Source`.
- **Migration.** `20261217020000_edi.sql` adds the bucket and its policies, `edi_files`, and `worker_runs.edi_files`.
- **CI.** The local stack now starts Storage.
- **Charge reader.** "linehaul" is now read as base freight.
- **Tests.** `editest` (35) and `tests/backend/edi.test.ts` (3).
- **Not in this part.** IFTMIN (outbound bookings) follows separately.

## Alerts with approve and reject links (2026-12-16, code session)

Part of #104. When the scheduled worker drafts an ops plan, each contributor and admin gets an alert with their own single-use link, valid for 72 hours. The link opens `act.html`, which shows the plan; approving or rejecting needs a click and goes through the new `act` Edge Function. Everything is checked at the click: the link, the person's role, and that the plan is still undecided. Approval uses the same `decisionEvents` as the ops room, which now checks the move ids and the plan's budget in code for both paths. Rejection is a new optional `rejected` flag on `OPS_PLAN_DECIDED`, shown as "Rejected" in the ops room. Links are stored only as hashes, and the notification log keeps no link. No email provider is chosen yet, so alerts are recorded as held. Migration `20261217010000_notify.sql` adds `notify_prefs`, `notifications`, `action_links` and `worker_runs.notified`. Tests: `alerttest` (13) and `tests/backend/notify.test.ts` (8)

## Carrier tracking connectors (2026-12-16, code session)

Part of #95. The scheduled worker asks the ocean carriers' DCSA Track & Trace 2.2 APIs about open live ocean shipments, by container or bill of lading, and records what they report as milestones. It records an event only where it matches a planned milestone exactly, never overwrites an actual, and leaves out planned times, empty boxes and transshipment ports. It covers Maersk, CMA CGM, Hapag-Lloyd, ONE, MSC, Evergreen, HMM, Yang Ming and ZIM. Each carrier is switched on by its key as an Edge Function secret. Endpoints are unverified until the portals approve the accounts (Maersk and CMA CGM are pending). Migration `20261217000000_carrier_tracking.sql` adds tracking counts to `worker_runs`. Tests: `dcsatest` (16) and a backend test with a stub carrier

## Scheduled worker: radar and ops plans with no browser open (2026-12-16, code session)

Part of #11. A Supabase Edge Function (`supabase/functions/worker`, logic in `server/worker`) runs every 15 minutes over each team's **live** workspace: radar warnings (`RADAR_RAISED`) and ops room plans (`OPS_PLAN`) waiting for a person. It never approves or orders anything. Claude has a team budget for unattended calls (`WORKER_DAILY_BUDGET_USD`, default $5), and the room uses its rules without it. Runs are recorded in `worker_runs`, with an open health check watched by the **Worker health** workflow. Migration `20261216000000_worker.sql`: `docs.written_by` and `ai_calls.user_id` may be empty for the worker's writes, `ai_calls.unattended`, and `worker_runs`. The radar's exception list moved into `radar.ts` (`radarHits`, `radarRaisedAt`), so the browser and the worker share one definition. Tests: 8 backend tests (a port strike on a live fixture team, repeat runs, practice data untouched, Claude within and past the budget, run visibility, the HTTP secret and health)

## 0.37.0 – landed cost and duties (2026-12-16)

Published artifact version: `1797417430-0b87`. Closes #103.

- Documents read a declared value ("Total invoice value", "Declared value", "Assessable value"…) as currency and amount, by Claude or the rule reader, checked against its passage; bills of entry are a document kind of their own. A different value on the bill of entry and the invoice is a document difference to settle, like HS codes.
- Shipment → Documents → Landed cost: goods as declared, contract freight split at the border, insurance at the stated 1.125% assumption, the assessable value, and for imports into India basic customs duty, the 10% social welfare surcharge and IGST, with the duties and taxes totalled as an estimate. Declared and contract figures are not added to the assumed and estimated ones. Defined once as `landedCost` in `kernel/metrics.ts`.
- Duty rates sit behind a new seam, `sources.duty` (a `DutyTable`). The built-in table holds sample rates by HS chapter, labelled as such, and is not used for live shipments (rule 7): a live shipment gets no duty estimate until a real tariff table is connected. Added to the map of inputs.
- Landed cost is shown per shipment; an order's shipments carry its documents.
- Tests: `landedtest` (20 assertions) and an added check in `documents.spec.ts`.

## 0.36.0 – what-if network changes (2026-12-16)

Published artifact version: `1797417193-c364`. Closes #102.

- Twin → Network change: move a share of a lane's monthly volume to another option (another lane, or one carrier on a lane) and compare, from delivered history in the last 90, 180 or 365 days (`kernel/netchange.ts`, defined as `networkChange` in `kernel/metrics.ts`).
- Each option shows its delivered legs, median transit with the 10th and 90th percentile, late share with its range, days late when late, median contract cost of a leg from the rate cards (with how many were priced), and the estimated CO2e of a typical shipment.
- The month before and after: contract cost (measured), late shipments expected with a range, lateness cost at the stated cost of a day late (an estimate) and emissions (an estimate), side by side and never added together. Moving nothing or moving to the same option changes nothing; an option with no history or no rate card gives no figure and says why. Legs before and after are assumed unchanged.
- Tests: `netchangetest` (15 assertions) and `netchange.spec.ts`.

## 0.35.0 – emissions per shipment for clients and in tenders (2026-12-16)

Published artifact version: `1797416941-14e6`. Closes #101.

- Emissions per shipment were already worked out once (`kernel/carbon.ts`, the `co2` measure in `kernel/metrics.ts`: tonne-km × an indicative intensity per mode plus handling at hubs, on the structure of ISO 14083 and the GLEC Framework) and shown on the shipment, in Analytics → Emissions, on ops room moves and in the consolidation finder.
- New: the client tracking view shows each shipment's estimated CO2e (no money field is added), and the weekly summary gives the week's deliveries' total, saying it is an estimate from distance, weight and indicative factors, not carrier-reported figures.
- New: each tender bid shows the estimated CO2e of a typical shipment on the lane with that carrier's fleet index, beside the cost; it does not change the ranking. Lanes now carry their typical shipment weight.
- Tests: `emissionstest` (13 assertions: totals equal the sum of their legs and shipments, the client view and weekly use the same definition, the summary says estimate, bids differ by fleet, no guess without a weight) and an added check in `clients.spec.ts`.

## 0.34.0 – scale: 10,000 shipments, projection snapshots (2026-12-16)

Published artifact version: `1797416717-46cf`. Closes #100.

- **Projection snapshots** (`kernel/snapshot.ts`). A delivered shipment's state no longer depends on the clock, so the kernel keeps it with its event count and last event id and reuses it until an event about it arrives; everything else is folded afresh. Derived and in memory only, rebuilt when the learned configuration changes; `projectFrom(snapshot, events, now)` equals `project(events, now)`.
- **Scale test** in Sim & data (sandbox only): add 1,000, 5,000 or 10,000 simulated shipments with 180 days of history, twenty to a stored document (500 documents for 10,000, well inside the store's limits), written in groups so screens recompute a few times rather than hundreds. A line shows how long the last projection took and how many shipments the snapshot saved.
- Measured with 10,000 shipments (105,000 events), headless Chromium: adding them 2.7 s (was 5.4 minutes before grouping the writes); projection 33 ms; the slowest screen to open is the control tower at 1.5 s, every other under 1.1 s (all in STATUS). The shipments list was 5.8 s and now draws 500 rows, then more on request.
- Tests: `snapshottest` (7 assertions), `scale.spec.ts` (1,000 in CI; `SCALE_N=10000` locally), and the `scalediag` diagnostic for the kernel steps.

## 0.33.0 – known gaps closed: lane SLAs and rates, credit notes, role permissions (2026-12-16)

Published artifact version: `1797416367-3052`. Closes #99.

- **SLA values per lane.** Sim & data → Lane overrides: a lane can have its own ETA drift, milestone grace and customs time (`SLA_SET` with scope `lane`, key `mode|from|to`). Legs use `legSla(l)`, shipments the lane of their main leg via `shipSla(s)`; every screen and rule that read `MODE_SLA[...]` for a shipment or leg now reads these. The Evolution features keep the mode value so the frozen harness is unchanged.
- **Client rates per lane.** A client rate can name a lane; the lane's rate is used before the mode's, and the mode's before the general one. Invoice lines say "(lane rate)".
- **Credit notes.** Against an approved client invoice: an amount before GST and a reason, final once a person approves (`CLIENT_CREDIT_DRAFTED`, `CLIENT_CREDIT_DECIDED`). Credits may not exceed the invoice subtotal; a failing note in the log is ignored.
- **Role permissions per action** (`kernel/roles.ts`). Viewers write nothing; contributors run the day; admins also change agreed values and approve money (SLA, lateness, rates, rate cards, FX, reference data, client invoice and credit approvals, carrier invoice approvals and settlements, tender awards, promoting code, adopting a strategy). The kernel refuses what the role does not allow in `put`, whatever the screen did; screens disable it with `k.can(type)`. An admin can see the app as a contributor or viewer (Sim & data → Roles), with a reminder in the top bar.
- Fix: a tender award with shares rounded to 4 decimals could be refused as over capacity (0.31.0).
- Tests: `gaps99test` (25 assertions) and `roles.spec.ts`.

## 0.32.0 – review after each incident (2026-12-16)

Published artifact version: `1797415211-500d`. Closes #98.

- A decided ops room plan now shows a review: how many of its delivered shipments it expected to be late, given the moves actually carried out, against how many were; the median gap between its predicted and actual arrival; and a verdict per approved move (delivered on time, late anyway, approved but not carried out, still in flight).
- The review is provisional until every shipment has delivered, or 21 days after the decision, then recorded once as `OPS_REVIEWED` with a fixed id per plan, so a second viewer's write is harmless.
- Across reviewed plans the ops room shows late deliveries seen against late deliveries expected, with its 95% range, and says whether plans are over-promising. Defined once as `planAccuracy` in `kernel/metrics.ts`.
- What would have happened without a move cannot be measured, so the review never claims a saving: it checks the plan's own forecast.
- What worked last time shows the ops plan and verdict on a case's shipment.
- Tests: `reviewtest` (21 assertions) and `review.spec.ts`.

## 0.31.0 – lane tenders (2026-12-16)

Published artifact version: `1797414963-767a`. Closes #97.

- Analytics → Tenders: open a tender on lanes picked from the last 90 days' volume, with the volume on offer, the cost of a day late (the standard fallback by default, labelled as an assumption) and a cap on any one carrier's share.
- Bids entered by hand, pasted from a sheet (carrier, from, to, rate, currency, shipments a month), or, in the sandbox only, generated as practice bids marked as simulated. A revised bid replaces the carrier's earlier one on the lane.
- Each bid shows its price per shipment, the change against the carrier's current card, its late legs with the range (on the lane, or in the mode when the lane has fewer than 8), the expected lateness cost with its range, and the estimated cost per shipment. Defined once as `tenderCost` in `kernel/metrics.ts`.
- The suggested split fills each lane from the lowest estimated cost within capacity and the cap, and is compared with picking on price alone. Shares can be edited.
- Approving is checked in code (`awardErrors`): shares within the volume, each within the bid's capacity, the bid on that lane. A failing award in the log is ignored by the projection. An approved award publishes each winning bid as the next version of the carrier's rate card on the lane, keeping its other charges.
- Events `RFQ_OPENED`, `RFQ_BID`, `RFQ_BID_WITHDRAWN`, `RFQ_AWARDED`, `RFQ_CANCELLED` in `kernel/rfq.ts`.
- Tests: `tendertest` (23 assertions, including a check that no split within the limits is cheaper) and `tenders.spec.ts`.

## 0.30.0 – an untouched final test set for Evolution (2026-12-16)

Published artifact version: `1797413425-34eb`. Closes #88.

- Evolution reserves a final test set before anything is scored: the newest deliveries on the bench (a fifth, at least 30, never more than half of the fresh ones), recorded by `FINAL_SET_CHOSEN` so every session uses the same window. Training and held-out data come from what is left.
- Attempts are still ranked on the held-out set. Only the held-out winner is then checked once on the final set (`FINAL_CHECKED`), and a version goes live, by a person or autonomously, only if it passes there too.
- The strategy rewriter is told held-out results only (`rewriterAttempts` in `kernel/evolve.ts`); a test checks the prompt.
- A final set is retired once it decides a promotion, or after 5 failed checks, and the next one is taken only from newer deliveries. Checks on a retired set count for nothing.
- The Evolution screen shows the final check in its own panel, with the window, the checks used and whether the set is retired. Versions that passed held-out data before this change can be checked with “Check on the final set”.
- Tests: `finaltest` (13 assertions) and `finalset.spec.ts`, which drives a rewrite with a stand-in for Claude.

## 0.29.0 – exact choice of recovery moves (2026-12-16)

Published artifact version: `1797413052-308d`. Closes #87.

- The ops room chooses the set of moves worth the most within the budget and the capacity limits by a small branch and bound in the browser (no new dependency), instead of taking the best moves one by one. Greedy stays as the baseline: the search starts from it, so it is never worse, and the plan shows both values
- If the search stops at its time or node limit it says so and gives the most any set could be worth
- The plan says what one more unit of each fully used resource, and ₹1 lakh more budget, would be worth, by solving again
- Acting within limits uses the same search over the moves that pay for themselves
- The choice treats moves as adding up; the forecast still runs the chosen moves together through the twin, and the plan says so. A move kept to protect a premium client although it costs more than it avoids counts as worth ₹1, so it stays when it fits
- The plan's capacity list shows the resources in use first, the rest on request
- New `kernel/select.ts`
- Tests: `selecttest` (11: brute-force agreement on 60 random cases, the case where greedy loses, an early stop with its bound)

## 0.28.0 – capacity limits on recovery moves (2026-12-16)

Published artifact version: `1797412843-8d73`. Closes #86.

- Each recovery move takes up a named scarce resource: broker fast-track filings at a port, terminal priority moves, team-driver crews from a place. Defaults (4, 3 and 2 per incident) are assumptions until someone enters what is really available
- The ops room enforces capacity in code alongside the budget, whoever chose the moves; the agents see the capacities on their board. Moves worth making but left out for lack of capacity are listed
- A plan shows each resource with what was available (entered or assumed) and what it uses; capacity can be changed there and the room convened again with it
- Tests: `capacitytest` (8) and `capacity.spec.ts`

## 0.27.0 – cost of lateness per shipment (2026-12-16)

Published artifact version: `1797412578-a8c4`. Closes #85.

- Each shipment has its own cost of lateness, built from parts that name who set them: the client's late-delivery penalty (per late shipment, per day, with a cap), a stock-out cost for order lines needed within 7 days of plan, and a line-stoppage cost where lines are needed within 2 days. The flat ₹18,000 / ₹45,000 a day is used only when nothing is set, and is labelled as an assumption
- Entered in Sim & data → Cost of lateness, per client and per receiving site, each with a source note (`LATENESS_SET`)
- The twin charges the per-shipment amount once and the daily amount for each day beyond the allowance, up to the cap. The ops room, the what-if, the stress test and promise dates all price with it; each twin shipment carries its cost and expected exposure
- The ops room shows each move's cost of lateness and its parts, and whether exposure used shipments' own costs, the flat figure or a mix
- Definition in the metrics catalogue (`costOfLateness`)
- New `kernel/lateness.ts`, `ui/LatenessEditor.tsx`
- Tests: `latetest` (12) and `lateness.spec.ts`

## 0.26.3 – ops room text after the live run; customs-dwell fix (2026-12-16)

Part of #6. Published artifact version: `1797374765-0e7e`. Closes #83.

- The owner ran the ops room and Evolution with live Claude. The ops room chose sensible moves within budget; Evolution produced a predictor that passed the gate (mean error 12.1 h against 13.4 h, 99% confident), awaiting approval. Rollback and a strategy rewrite are not yet seen, so #6 stays open
- **Fix:** each chosen move's reason was the desk's whole paragraph clipped mid-sentence and named other moves by board ids (a1, a3) a person never sees. Each move now has its own one-line reason with its numbers, the prompt asks for shipment references, and any board id left in the room's text is replaced by the shipment reference and the move
- **Fix (#83):** the customs-dwell exception no longer stays open once a later step has been reported or the shipment is delivered
- Tests: `opsnametest` (6), `customstest` (4)

## 0.26.2 – asserting browser tests for older screens (2026-12-16)

Published artifact version: `1797374001-3a00`. Closes #76.

- Seven print-only walk-throughs became asserting Playwright tests: `billing.spec.ts` (client billing, and no margin, revenue or freight cost in a client's report pack), `dnd.spec.ts` (demurrage and detention), `value.spec.ts` (value delivered), `stock.spec.ts` (stock at risk and a count received), `explore.spec.ts` (explorer, drill-through, hand-off, explain), `live.spec.ts` (the two workspaces, a hand-registered shipment, the handover). `smoke16`–`smoke21` and `smoke23` are removed
- `fixtures.ts` gains `loadDemo(app)`; the new-shipment dialog labels each leg (`Leg 1`, `Leg 2`) for tests and screen readers

## 0.26.1 – simulator fix: every shipment is delivered (2026-12-16)

Published artifact version: `1797371141-18da`. Closes #74.

- **Fix:** about 7% of two-step legs (picked up, delivered) lost their delivery to the simulator's "carrier never reports this step" gap, so those shipments were never delivered and sat at Out for delivery for weeks, swelling exceptions, client delay notices and analytics. The gap now falls only on an interior step, with the same random draws, so nothing else changes. Stored practice shipments heal on the next simulator tick
- Tests: `simgaptest` (4)

## 0.26.0 – slice 35: personal boards (2026-12-16)

Published artifact version: `1797370756-ee9e`. Closes #35.

- Analytics → My board: ask for a chart in plain words and pin it. Built from the question, the matching shipments are counted by client, carrier, lane, status, mode, destination or week, with no model and no code; or Claude writes the view, whose code runs only in the sandbox (and the question is built by rule when no model is available)
- Pinned charts re-run on current data every time the board opens; pins move up and down and unpin
- A board can be shared with the team read-only; teammates' shared boards are listed to view
- Pins, order and sharing are events per person (`BOARD_PINNED`, `BOARD_UNPINNED`, `BOARD_ORDERED`, `BOARD_SHARED`). A written view's code is kept with `MODULE_PROPOSED` without pinning it for the whole team
- Ask the OS reads "deliveries" as delivered unless the question says due
- New `kernel/boards.ts`, `ui/Board.tsx`; `evolution.tsx` gains `proposeView`
- Tests: `boardtest` (8) and `board.spec.ts`

## 0.25.0 – slice 34: carrier scorecards (2026-12-16)

Published artifact version: `1797370409-65ac`. Closes #34.

- Analytics → Carriers: one score per carrier, by mode, from five parts out of 100: on time, honest ETAs (estimates a day ahead within 12 hours), invoice accuracy, tender response and emissions. Weights are on screen as sliders; a part with no records is left out and the score says what it rests on
- A carrier row opens to each part's basis and range, the shipments behind it (as a Shipments filter) and the invoices behind invoice accuracy
- A review pack per carrier, created as a Claude Doc (or copied as text where Docs is not available)
- A suggested split of each lane's volume among carriers with rate cards, leaning to higher scores, with its estimated effect on cost and on-time against the period's actual split. Advice only
- In the sandbox the screen says carrier figures, invoices and emissions are simulated
- New `kernel/carrierscore.ts`, `ui/Carriers.tsx`
- Tests: `carriertest` (10) and `carriers.spec.ts`

## 0.24.0 – slice 33: opportunity finder (2026-12-16)

Published artifact version: `1797370045-f08b`. Closes #33.

- Analytics → Opportunities: savings worth a look, ranked by INR or by CO2e, each with its service risk, the assumption it rests on and the shipments behind it. Nothing is acted on, and the savings are not added up because they overlap
- Carrier on a lane: the period's legs priced at another carrier's rate card on the same lane against their own contract; service risk from each carrier's on-time record on that lane with ranges (better or worse when the ranges part, possibly when the rates differ by 15 points, unknown under 5 legs)
- Mode: air shipments that arrived with more spare time before the order's required date than ocean's extra transit on the same client lane, priced at that lane's ocean cost per kg
- Port: the same origin and final destination discharged at different ports, compared on cost per kg and door-to-door time
- Consolidation: open orders the consolidation finder would group, with its own saving
- New `kernel/opportunity.ts`, `ui/Opportunities.tsx`
- Tests: `opptest` (11) and `opportunities.spec.ts`

## 0.23.0 – slice 32: prediction quality (2026-12-16)

Published artifact version: `1797369671-abc2`. Closes #32.

- Analytics → Prediction quality: every carrier estimate sent at least a day ahead is scored against when the step happened, and this OS's predicted delivery is replayed from the log as it stood 3 days and 1 day before each delivery. Both are judged the same way: median error, middle half, typical miss and share within 12 hours, with the number of estimates
- A source is called routinely optimistic (or pessimistic) only when the whole middle half of its errors sits on one side of zero, and nothing is claimed below 8 estimates
- A dot-and-range chart by source (carriers and this OS as two series), tables by lane for carriers and for the OS
- Do the twin's ranges hold? replays the twin 21 days back and shows how often each quoted likelihood was met, with its range
- New `kernel/quality.ts`, `ui/Quality.tsx`
- Tests: `qualitytest` (11) and `quality.spec.ts`

## 0.22.0 – slice 31: SLA budget per client (2026-12-16)

Published artifact version: `1797369313-1390`. Closes #31.

- A tower panel, SLA budget: per client, the on-time target, deliveries and late deliveries so far (measured), late deliveries the month allows, how many it can still absorb, the expected late among shipments still due (estimated), and an outlook (on track, at risk, target out of reach)
- A row opens to the shipments due this month, most likely to be late first. By default from each predicted ETA; Check against the twin gives each a chance of being late and a chance of delivering this month
- Targets are agreed per client from the panel (`CLIENT_TARGET_SET`); without one, the tier default applies (90% standard, 95% premium) and is labelled as a default to be agreed
- The client report pack gains the month's target line. **Fix:** the pack no longer shows freight cost, cost per kg, carrier overbilling or the cost definition, which are internal (rule 11)
- New `kernel/slabudget.ts`, `ui/SlaBudget.tsx`
- Tests: `budgettest` (12) and `budget.spec.ts`

## 0.21.0 – slice 30: month-end forecast (2026-12-16)

Published artifact version: `1797368640-1214`. Closes #30.

- Analytics → Month end: on-time rate, deliveries and exceptions opened, each with where the month is landing and the 10–90% range, beside what is measured so far. Freight cost is shown as measured so far and, separately, an estimate for what is still due (never added)
- Open shipments draw a delivery delay from the twin's forecast in each of 1,000 runs; deliveries already made count as they happened. Exceptions still to come assume the last 28 days' daily rate. The definition is in the metrics catalogue (`monthEnd`)
- A cumulative deliveries chart: measured to today, forecast range and middle after; hover per day
- The board states its limits: the twin is pessimistic in the middle of its range, and draws are independent between shipments
- Keep this forecast writes `MONTH_FORECAST_KEPT`; once a month is over each kept forecast is scored on whether the actual landed inside its range
- `metrics.ts` gains `contractCostInr()`, now the one definition of freight cost (used by `buildRows`)
- New `kernel/monthend.ts`, `ui/MonthEnd.tsx`
- Tests: `monthtest` (12) and `monthend.spec.ts`

## 0.20.0 – slice 29: smaller gaps (2026-12-16)

Published artifact version: `1797368219-9497`. Closes #5.

- SLA thresholds by mode and exception clocks by client tier are editable in Sim & data (Edit thresholds). Each change is an `SLA_SET` event, replayed over the defaults so every rule and screen reads the team's values; Reset returns a row to its default; each row says who changed it and when. Only positive hours up to 90 days are accepted
- Saved views on Shipments and Exceptions, per person (`VIEW_SAVED`): save the current filter under a name, pick it again, remove it. A set of ids handed over from Analytics or Ask is never saved
- A playbook beside each exception: a short checklist per rule, each tick recorded with who and when (`PLAYBOOK_STEP`). The steps are labelled as suggestions for the prototype
- Places added by the team appear on the globe straight away
- The probable-arrival range on the shipment panel was already delivered by promise dates (#19)
- New `kernel/views.ts`, `kernel/playbooks.ts`, `ui/SlaEditor.tsx`, `ui/SavedViews.tsx`, `ui/Playbook.tsx`; `sla.ts` gains `applySla`; event log lines for playbook ticks and client notices
- Tests: `gapstest` (14) and `gaps.spec.ts`

## 0.19.0 – slice 28: ask the OS (2026-12-16)

Published artifact version: `1797367572-4682`. Closes #4.

- Type a question in the command bar ("which Kestrel shipments are at risk this week, and why?") and choose Ask. The question is read for a client, mode, carrier, place, reference, state (late, at risk, in customs, delivered, with exceptions) and time window, and shown back as it was read
- Retrieval is rule-based over the current workspace's projected state, with the reason each shipment matched. Claude answers from one line of recorded facts per matching shipment (no money) and must name the shipments it relies on; a shipment it names that it was not given is flagged
- With no model the matches and their reasons are the answer. Either way the cited shipments open one by one or as a filter on Shipments
- New `kernel/ask.ts`, `ui/Ask.tsx`; `ai.ts` `askWithClaude`; `Palette` takes `onAsk`
- Tests: `asktest` (18) and `ask.spec.ts`

## 0.18.0 – slice 27: client updates (2026-12-15)

Published artifact version: `1797356439-f710`. Closes #3.

- A Client updates app (`#clients`, key U). Tracking: the read-only view one client would see, its own shipments only, with status, planned and expected delivery, how far off plan, the latest update and its own references. No prices, carriers' rates, cost or margin, and no other client
- Delay notices: offered when a shipment is past its plan by twice the internal delay threshold (ocean 48 h, air 12 h, road 8 h; stated on screen as an assumption until agreed per client), and again after each further slip of that size. Each is a rule-based draft with both dates, the latest update and a plain cause (never an internal data gap); Claude can rewrite it, and a rewrite that drops a date, reference or figure is refused. A person approves or skips; nothing is sent. Approved notices can be copied or saved as a Gmail draft
- Weekly summary from the event log: delivered (with the catalogue's on-time rate and range), new bookings, in transit, running late, notices sent. Approved the same way
- Practice-data line in every draft made in the sandbox; a sent log per client
- New `kernel/client.ts`; events `CLIENT_NOTICE_APPROVED`, `CLIENT_NOTICE_SKIPPED`; `KernelApi` `notices`, `approveNotice`, `skipNotice`; `ai.ts` `rewriteNotice`
- Tests: `clienttest` (15) and `clients.spec.ts`

## 0.17.0 – slice 26: documents on the shipment (2026-12-15)

Published artifact version: `1797355134-63ca`. Closes #2.

- A Documents tab on the shipment: attach a bill of lading, air waybill, commercial invoice or packing list (PDF with selectable text, a text file, or pasted text). Claude reads it into fields, each with the passage it came from, and every passage is checked against the text; a passage not found, or a weight or package count not in its passage, is dropped and listed. The rule-based reader does the same without AI
- Fields are compared with the booking (gross weight beyond 2% or 50 kg, packages, incoterm, the client as shipper or consignee, loading and discharge ports on a bill or waybill, bill, waybill, container and PO references) and HS codes across documents. Each difference shows both values side by side with the document's passage
- A person settles each one ("document is right" or "booking is right", with a note). When the document is right about a reference, the shipment's reference is corrected (`SHIPMENT_REF_SET`). Until then the shipment carries a `DOC_MISMATCH` exception
- The file is not stored: only the fields, a short excerpt and the file's SHA-256 (store documents are limited to 256 KB). The sample document is built from the shipment with one planted difference, sandbox only
- New `kernel/docs.ts`; events `DOC_ATTACHED`, `DOC_MISMATCH_DECIDED`; `KernelApi` `docs`, `docDecisions`, `attachDoc`, `decideMismatch`; `ai.ts` `readDocWithClaude`
- Tests: `docstest` (14) and `documents.spec.ts`

## Server read path for the live workspace (2026-12-16, code session)

Groundwork for #12, #23 and #37, with no route yet. `server/read/live.ts` loads a team's event documents with the caller's sign-in (row-level security applies, pages past the row limit), keeps live-workspace events only, and projects them without leaking one team's settings into another's. Tests: `livereadtest` (12 checks) and 3 backend tests. Measured on the hosted data: about 10–15 ms of CPU to read and project 250 shipments, borderline on Cloudflare's free plan. The hosting decision is on #11

## Claude live in the standalone build (2026-12-16, code session)

Closes #9. Ops room and Evolution run on real Claude at https://4pl-os.pages.dev, through the server proxy with a budget per person and a call log. The proxy no longer throws on a failed step (#77)

## Backend and sign-in live (2026-12-16, code session)

Closes #8. Hosted Supabase project in Mumbai: migrations applied, sign-up off, invite-only. Two real accounts sign in at https://4pl-os.pages.dev and share one team's data. Role and privacy rules checked on the hosted project

## Deployment banner tells the truth (2026-12-16, code session)

- The banner on repository builds now says where data is kept (your team's database when signed in to Supabase, otherwise this browser) and whether Claude is connected. A build of `main` is called a standalone build rather than a review preview

## Claude proxy: total image size (2026-12-15, code session)

- `/api/ai` refuses a request whose images together exceed about 15 MB, as `prompt_too_large`. Before, the request failed upstream with a vague error

## Tests are type-checked (2026-12-15, code session)

- `pnpm typecheck:tests` type-checks `tests/`, `src/` and the config files, and CI runs it under "Type check". It fixed 11 errors in test fixtures that had drifted from the types (`Row.revenueInr`, `OrderState`, a typed event spread, and a declaration for `scripts/bundle-hosts.mjs`)
- The diagnostic scripts `evotest`, `evotest2` and `radardbg` run again: `buildDataset` had become the async `buildBench`, and the radar panel no longer always has an incident at DUS

## Claude API proxy (2026-12-15, code session)

Part of #9. Off until the owner adds the key; nothing changes in the artifact.

- `/api/ai` (Cloudflare Pages Function, logic in `server/ai/handler.ts`): one Claude call per request with the official SDK, `claude-opus-5-5` with server-side fallbacks, streamed. It needs a valid Supabase sign-in and team membership, enforces a per-person daily budget (reserved before the call, settled after) and logs every call in `ai_calls` (no prompt text)
- `providers/claude-proxy.ts` and `setSampleProvider()` in `ai.ts`: the proxy stands in for the artifact's `sample` capability, so the ops room, intake, Evolution, drafts and briefs run unchanged. With the proxy off they use their rule-based fallbacks
- Tests: 20 in `pnpm test:backend` (rules; the provider through the handler to a stub Claude API, with the local Supabase: JSON, text, refusal, unreadable answer, no sign-in, no team, the log and who can read it, the budget, the proxy off). Also checked once in Cloudflare's own runtime (`wrangler pages dev`)

## Backend and sign-in, first part (2026-12-15, code session)

Part of #8. Nothing changes in the artifact, or in a build without a Supabase config.

- `supabase/migrations`: teams, memberships (viewer, contributor, admin) and the documents the app writes, per team, under row-level security. Events are append-only, an event document is deleted only after its shipment is archived, sign-up is off and admins invite members
- `kernel/providers/supabase.ts`: the Supabase provider behind the `Backend` seam, with a full first load, then live changes, then a reload once the live subscription is confirmed. Refused writes show as view-only, and network errors are retried
- Sign-in by emailed link (`ui/SignIn.tsx`), the user's identity and role passed to the kernel, and a sign-out button
- Configuration at build time from `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (the build refuses a secret key). Only `main` deploys are connected; pull request previews are not
- Tests against the local Supabase stack: 9 provider and policy tests (`pnpm test:backend`) and 2 browser tests (sign-in screen; a contributor's writes reach a viewer live, and the viewer cannot write). New CI job `Backend`; manual workflow "Supabase migrations"

## Preview deployments (2026-12-15, code session)

Closes #42.

- `.github/workflows/preview.yml`: each pull request is built with `pnpm build` and deployed to Cloudflare Pages, with its link posted on the pull request (one comment, updated on each push); `main` gets a stable link
- `scripts/mark-preview.mjs` marks a built page as a preview; the shell shows a banner on every screen saying what it is a preview of, and that it is not the published artifact. The artifact bundle is never marked
- `tests/browser/preview.spec.ts`: the banner shows on a marked copy and not on the artifact bundle

## Test suite and CI (2026-12-15, code session)

Not a published slice: no change to the app. Closes #7.

- GitHub Actions (`.github/workflows/ci.yml`) on every pull request and push to `main`: Type check, Unit tests, Build, Artifact bundle, Browser tests
- Unit tests: the eight asserting checks in `tests/logic` run under Vitest (`pnpm test`, 186 assertions) through a shared `ok`/`done` helper (`tests/logic/_ok.ts`); each file still runs as a script with `pnpm check <name>`
- `pnpm check:bundle`: `bundle.html` must not load a script, stylesheet or dynamic chunk from beside it, and code may load only from the hosts in `scripts/bundle-hosts.mjs`
- Browser tests in Playwright Test (`pnpm test:browser`, `tests/browser/*.spec.ts`): the bundle opened alone from an empty folder requests nothing beside it; every app opens without an error on an empty book and with 100 simulated shipments; the guided demo's data feeds the process map (drawing, no overlapping steps, a traced path lists its shipments and hands them to Shipments)
- `pnpm-workspace.yaml` allows the build scripts pnpm 12 needs (esbuild, swc, Parcel's watcher, lmdb, msgpackr)

## 0.16.0 – slice 25: tamper-evident event log (2026-12-15)

Published artifact version: `1797354613-cb25` (with #60, the proof export through the downloads capability, declared on the artifact). Closes #21.

- `kernel/chain.ts`: each shipment's events chained with SHA-256 (Web Crypto) in a fixed order (time recorded, then id) over canonical JSON; per shipment, because the shared store has several writers. A seal (new event `CHAIN_SEALED`) records every link and the head of the seal before it. Events recorded in the last 15 minutes are left for the next seal, so a late-delivered event is not mistaken for back-dating
- Verification recomputes the chain and names the first link that no longer matches: an event changed, missing, out of place or added with an earlier date; a seal that does not follow from the one before; events recorded since the last seal are reported as not yet covered, not as a break
- Sim & data: "History integrity" (seal every history, verify every history, alter a copy in memory to see a change caught, check a proof file). Shipment event log: verify this history, seal it, export it with its proof (events, links and seals as JSON, with how to recompute them)
- Limits, stated in the code: on the shared store, removing the newest seal cannot be detected; anchoring seals in the backend (#8) closes that
- `scripts/check.mjs` now bundles checks as ES modules, so a check may use top-level await as Vitest allows
- Exporting a proof inside the Claude artifact goes through the artifact's downloads capability (declared on the artifact); a plain download link does nothing there
- `chaintest`: 16 assertions; `integrity.spec.ts` browser test

## 0.15.0 – slice 24: claims desk (2026-12-15)

Published artifact version: `1797353774-ec0f`. Closes #20.

- `kernel/claims.ts`: damage, shortage and delay claims against carriers as events (`CLAIM_OPENED`, `CLAIM_NOTICE_SENT`, `CLAIM_FILED`, `CLAIM_SETTLED`, `CLAIM_CLOSED`) on the shipment; evidence gathered from the event log (planned and actual times, revised estimates, disruptions, proof of delivery, the count at the site, the exception's notes)
- Two clocks from delivery of the leg: notice to the carrier and the time bar, at the usual limits for the mode (Montreal Convention for air, Hague-Visby for sea, CMR for international road), stated on screen as not legal advice; domestic road and warehousing are marked as assumed, and the contract's own limits can be entered
- A claim is opened from an exception ("Open a claim against the carrier") or from a delivery whose count came up short ("Open a shortage claim" under its order lines). Claims tab in Audit: what was claimed and recovered, deadlines within three days or missed, each claim's evidence and next step
- A recovered amount reduces the shipment's net cost: gross margin and the margin rate now include settled claims (definitions updated in the catalogue; `BillRow.recoveredInr`, `Row.recoveredInr`)
- `claimstest`: 16 assertions; `claims.spec.ts` browser test

## 0.14.0 – slice 23: promise dates with confidence (2026-12-15)

Published artifact version: `1797353145-b9c0` (also carries the code session's #8 and #9 first parts). Closes #19.

- `kernel/promise.ts`: the twin's futures of a shipment turned into delivery dates at stated likelihoods (even chance, 80% range, 90%, 95%) and the chance of making the planned date; what an earlier 90% date would cost, from every combination of the levers still open on the shipment run through the twin on the same draws, keeping only combinations that buy an earlier date for more money; and a replay of the twin as of 21 days ago that scores the dates it would have quoted against what was delivered
- Shipment panel: "Delivery forecast", worded as a forecast and never as a commitment, with the 80% range drawn against the planned date, the cost of an earlier date, and how such dates have held (with ranges, and a plain warning when they have held less often than they claim)
- Client report: shipments in transit show "90% likely by" with the 80% range, and say these are likelihoods, not commitments
- The twin's model is fitted once for the screens that quote dates (`ui/twinModel.ts`)
- `promisetest`: 11 assertions; `promise.spec.ts` browser test

## 0.13.0 – slice 22: what worked last time (2026-12-15)

Published artifact version: `1797351780-c730`. Closes #18.

- `kernel/precedent.ts`: every resolved exception is a case (rule; the place, carrier and mode of its leg; the resolution recorded plus any lever pulled while it was open; time to close; whether the delivery was then on time). For an open exception, cases with the same rule on other shipments are matched on place and carrier first, then either, then the rule alone, and grouped by what was done, with the share of deliveries saved and its range
- Each suggestion cites the cases it rests on. With fewer than 4 similar cases the panel says there is too little to go on and suggests nothing. No model is used; the screen says the figures show what went with saved deliveries, not that the action caused it
- Panel beside the exception in Exceptions. In the sandbox, "Fill in practice history" records how past exceptions on delivered simulated shipments were plausibly closed, inferred from what each event log shows happened next, and the panel flags those cases as practice history
- `precedenttest`: 11 assertions; `precedent.spec.ts` browser test

## 0.12.0 – slice 21: contract reader (2026-12-15)

Published artifact version: `1797351338-72f2`. Closes #17.

- `kernel/contract.ts`: a carrier contract (PDF with text, text file or pasted text) read into terms: base rates per container type, kg or trip; surcharges with their own currency and basis; free time and daily charges for demurrage, detention and airport storage; validity; carrier; lane. Each term carries the exact passage it came from
- Two readers with the same output: Claude through `ai.ts` (`readContractWithClaude`), and a rule-based reader that needs no AI. Claude's reading is checked: a quoted passage not in the document, or an amount not in its own passage, is rejected and listed
- A clause that leaves an amount open (may apply, subject to, at discretion, GRI) or a date that could be day/month or month/day is listed as unclear and never turned into a number. Text addressed to an automated reader is shown and not followed. A scanned PDF is refused, because its terms could not be checked against text
- Review screen in Audit, Rate cards: each term beside its passage in context, include or leave out, supply what the contract does not state; "Approve and publish" writes the existing `RATECARD_PUBLISHED` events as the next version, so freight audit and the demurrage clock use the terms. `RateCard` gained optional `source` (the document's name)
- `contracttest`: 22 assertions; `contract.spec.ts` browser test

## 0.11.0 – slice 20: consolidation finder (2026-12-15)

Published artifact version: `1797350762-760b` (also carries #42, preview deployments). Closes #16.

- `kernel/consolidate.ts`: open orders for the same client, origin and destination, ready within 7 days of each other, priced as one load against separate loads at the best-ranked quotes (the load planner's own `loadCost`); offered only when one load is cheaper
- Each group shows equipment together and separately with its fill, each order's wait for the last one to be ready and its time to spare against the required date, the saving in INR and CO2e. An order the wait would make late is left out and named
- CO2e saved assumes a truck or container emits about the same full or not (intensities taken at 60% fill), so a bigger unit replacing two small ones can save money without saving CO2e, and the screen says so
- "Could travel together" panel in Orders; "Plan as one load" opens the existing load planner with the group. Nothing is merged automatically
- `consoltest`: 19 assertions; `consolidation.spec.ts` browser test

## 0.10.0 – slice 19: stress test (2026-12-15)

Published artifact version: `1797350083-e15e`. Closes #15.

- `kernel/stress.ts`: a library of eight named scenarios (Red Sea closure with Cape routing, port strikes at Nhava Sheva and Rotterdam, a monsoon week in western India, a customs outage, an air capacity crunch, a road carrier and an ocean carrier stopping), each with its parameters and assumptions written out; replays of shocks seen by the radar or, in the sandbox, in the simulated world's last 90 days, as if they started now
- Each run, against the baseline future of the same shipments on the same draws: extra late deliveries with their range across futures, extra days late and their cost at the stated rate, extra freight for rerouting or rebooking, extra CO2e for a longer route, and resilience (of the shipments on time as things stand, the share still on time) by client and by lane, with the weakest lanes named. Cost of the delay and extra freight are separate estimates and are not added together
- The twin takes a list of effects (`Effect` in `twin.ts`): port, customs, air capacity, canal, road and carrier shapes. `TwinShip` gained expected days late and the assumed cost of a day late
- Stress test tab in the Twin app, with a banner saying every figure on it is simulated
- `stresstest`: 17 assertions (Vitest); `stress.spec.ts`: browser test of the stress test and of stock at risk on the tower

## 0.9.0 – slice 18: stock at risk (2026-12-15)

Published artifact version: `1797347343-1c8b`. Closes #14.

- `kernel/stock.ts`: order lines (item, quantity, need-by date, receiving site, PO) carried on the shipment plan; each line set against when the shipment arrives, from the delivery itself, the twin's futures (with the chance of missing the date) or the predicted ETA; stock at risk by client and site; order-line OTIF, where in full is counted only on lines whose receipt was recorded
- New event `LINES_RECEIVED` (quantities counted at the site; a later count replaces an earlier one)
- Lines travel with the shipment when a load is booked from orders, can be entered on a new shipment, and are simulated in the sandbox (from a random stream of their own, so nothing else about a simulated shipment changes)
- Tower: a Stock at risk panel by client and site, with a check against the twin. Shipment: its order lines and a form to record the count received. Analytics: an order-line OTIF tile. Client report: items that will arrive after they are needed, and order-line OTIF
- A shipment more than three days past planned delivery with no word from the carrier is listed as a delivery to confirm, not counted as stock short
- The twin's per-shipment result gained `grid`: delay at delivery at every 5% of its futures
- Fix: the client report pack now says when its figures are simulated
- `stocktest`: 32 assertions; `smoke23` browser walk-through

## 0.8.0 – slice 17: process map (2026-12-15)

Published artifact version: `1797345508-5d28`. Closes #28.

- `kernel/process.ts`: each delivered shipment as a trace read from the event log (reported milestones in the order they happened, further delays as they were announced, recorded disruptions, interventions, proof of delivery arriving later); a directly-follows graph with shipments, hours and planned hours on every connection; variants with their share (and its range) and duration; each leg checked against its plan and counted against the carrier of that leg; a layout that follows the planned order
- Process map tab in Analytics: flow diagram with thickness by volume and colour by hours (between steps, or over plan); main, most or every path; a step, a connection, a path or a carrier can be selected to list its shipments and hand them to Shipments; lane and carrier filters on top of the page's client, mode and period; the same figures as a table
- Two definitions added to the catalogue: followed the plan, further delay announced
- Simulator fix found by the map: a leg could start before the leg ahead of it had finished (a truck collecting a container before it was released, in 36 of 195 simulated deliveries in the test book). A leg now starts no earlier than four hours after the previous one ends. Simulated delivery times on those shipments are later than before
- `processtest`: 31 assertions; `smoke22` browser walk-through

## 0.7.0 – slice 16: value delivered (2026-12-15)

Published artifact version: `1797343897-80ec`. Closes #27.

- `kernel/value.ts`: what the OS delivered in a period, each figure traceable to its records: overbilling caught by freight audit (measured), delay cost avoided by approved ops-room plans at the twin's estimate (estimated, with its assumption stated and the outcome so far), early warnings raised (measured count), manual work replaced (measured counts, hours estimated from editable minutes)
- Measured and estimated rupees are shown side by side and never added together
- Value delivered tab in Analytics, scoped by the period and client filters
- `valuetest`: 12 assertions; `smoke21` browser walk-through

## 0.6.0 – slice 15: demurrage and detention clock (2026-12-15)

Published artifact version: `1797343269-8230`. Closes #13.

- `kernel/dnd.ts`: a demurrage clock (discharge to gate-out) and a detention clock (gate-out to empty return) for every ocean container leg, on the free days and daily rates of the carrier's rate card
- What has been charged, what one more day costs, what seven idle days would add, and what demurrage will come to if the box leaves when expected; ranked by avoidable cost
- New exception rule, Container free time: medium in the last two free days, high once charging
- New event `CONTAINER_RETURNED`, recorded by a person; simulated shipments get a stand-in return in the sandbox only
- Freight audit now counts demurrage to the same gate-out (the pick-up of the road leg that follows), so the clock and the audited invoice agree; rate cards can carry detention terms
- Demurrage and detention tab in Audit
- `dndtest`: 20 assertions; `smoke20` browser walk-through

## 0.5.0 – slice 14: client billing and margin (2026-12-15)

Published artifact version: `1797342339-32af`. Closes #1.

- `kernel/billing.ts`: client rates as events (carrier cost plus a percentage; or per kg, TEU, km, shipment), revenue per shipment from the rates in force at delivery, margin against the contract cost freight audit uses
- Client billing tab in Audit: revenue, cost and margin by client and by shipment; rates; invoices drafted for a period and approved or voided by a person; GST passed through on its own line at a rate the user enters
- A shipment that cannot be priced says which leg and why; it is never guessed
- Revenue, gross margin and margin rate added to the metrics catalogue, so Explore and Explain cover them; the client report pack does not show margin
- Sample client rates are offered only in the sandbox
- `billingtest`: 23 assertions; `smoke19` browser walk-through

## 0.4.0 – slice 13: change explainer and where the hours go (2026-12-15)

Published artifact version: `1797340675-6e70`. Closes #24, #25.

- `kernel/explain.ts`: a change in any figure split exactly into each group's part, and for rates and ratios into its own performance and the change in mix; the clearest grouping is chosen automatically
- A plain sentence written from the numbers; a change that is within chance is not explained unless asked
- Lead time by stage from reported milestones, against plan and against the period before; an unreported step is a gap, never a zero
- Explain tab in Analytics (waterfall, driver table, stage chart); "Why did it move?" on the dashboard tiles
- `explaintest`: 14 assertions; `smoke18` browser walk-through

## 0.3.0 – slice 12: analytics core (2026-12-15)

Published artifact version: `1797340171-c117`. Closes #26, #29, #36.

- `kernel/metrics.ts`: one catalogue of measures (definition, unit, calculation, 95% range) and dimensions
- Explore tab in Analytics: any measure by any dimension, bar chart with ranges, sortable table, copy for spreadsheets
- Compare with the previous period, with a verdict per change: real improvement, real decline, no clear change, too few shipments
- Drill-through: any number lists the shipments behind it and hands them to the Shipments list
- "How is this calculated?" on dashboard tiles and explorer columns; the on-time tile shows its likely range; the client report lists its definitions
- Fix: an effect returned the promise newer browsers give from `scrollIntoView`, which crashed on unmount
- `metricstest`: 27 assertions; `smoke17` browser walk-through

## 0.2.0 – slice 11: live workspace and My work (2026-12-15)

Published artifact version: `1797331025-6b3d`.

- Live and Sandbox workspaces in one store, kept apart by a stamp on every event; switch in the top bar
- First-run setup for Live; master data (clients, carriers, places) added by the team, as events
- New shipment: register booked freight by hand with real references; add or correct references later
- My work: personal queue, team queue with Take it, decisions waiting, watched shipments, shift handover
- Exception clocks no longer start before a shipment was registered
- Simulator, sample generators and the simulated network are off in Live
- `worktest`: first asserting test (27 checks); `smoke16` browser walk-through of Live and My work

## 0.1.0 – first export to GitHub (2026-12-15)

Published artifact version at export: `1797325706-a4bc`.

- Slice 10: guided demo (ten captioned steps driving the real apps); local store now notifies once per burst
- Slice 9: carbon accounting (ISO 14083 / GLEC structure), carbon price in carrier ranking
- Slice 8: ops room – twin-priced mitigation levers, five agents, human approval, autonomy limits
- Slice 7: digital twin – learned step distributions, 400 Monte Carlo futures, calibration; data-source seams
- Slice 6: 3D globe and disruption radar over a simulated network panel
- Slice 5: Evolution engine – self-written modules, sandbox, frozen harness, rollback; simulated training worlds
- Slices 0–4: event-sourced kernel and control tower, intake (documents, email, spreadsheets), orders and
  tendering, freight audit and pay, analytics and client report packs
