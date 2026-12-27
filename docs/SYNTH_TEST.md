# The synthetic 4PL test (#477)

Before 4PL OS is promised to a first customer, it is run over a realistic synthetic business with known
problems planted in it, and every workflow is scored: what it caught, what it missed and what it raised wrongly.
This page is the test script: what the data is, how to run it, the checklist of workflows and the latest results.

Everything in the data is invented: Meridian Chain Partners, its clients, carriers and people. Real places (ports,
airports, cities) are used as places. Nothing here is a real shipment, rate or company, and the figures below
describe the OS on synthetic data, not savings a customer would see.

## The generator

`tests/synth/synth4pl.ts` is a data generator, not a fixed file: `buildSynth4pl({ seed, now, days, scale, rates })`
makes one business. The same seed gives the same business (so a bug can be replayed), a new seed a new one.

| | One business at scale 1 |
|---|---|
| Clients | 5, in pharmaceuticals, textiles, consumer electronics, auto components and packaged food, with valid GSTINs |
| Carriers | 16: 4 ocean lines, 3 airlines, 6 Indian road carriers, 2 abroad, 1 warehouse; one reports a day late |
| Lanes | 15 on real routes: Shanghai and Yantian to India, Chennai to Hamburg and New York, Nhava Sheva to Detroit, Rotterdam to Pune, Hyderabad to Amsterdam and Chicago by air, Indian road trunk lanes, Port Klang to Kolkata |
| History | 183 days, about 2,500 shipments, 22,000 events, 2,500 carrier invoices, 400 shipments with documents |
| Rates | Plausible against public benchmarks (container spot indices, Indian truckload ₹49 to ₹55 a km, air US$2.85 to US$4.40 a kg); an ocean rate increase and a road rate cut part-way through |
| Delays | Delivered history has the full spread: vessel roll-overs, customs holds, breakdowns, about 56% on time. Shipments still moving have a clean background, so every alert on them is a planted problem or a false alarm |

`rates` sets how often problems are planted: invoice lines (6%), tracking problems (3 per 100 moving shipments),
missing proof of delivery (2.7%), document differences (11%) and duplicate invoices (0.6 per 100).

### What is planted

- **Tracking:** milestones never reported, carrier delay estimates, goods sitting in customs, trucks gone silent,
  e-way bills expiring or missing, milestones skipped in carrier data, missing proof of delivery, a carrier that
  reports a day late.
- **Freight audit:** base freight over the card, charges the contract does not allow, duplicate invoices, a line
  billed again on a later invoice, demurrage for more days than the events show, the 40HC rate for a 20 ft box,
  billing before delivery or without proof of delivery, an unreadable reference, fuel above the diesel clause, the
  old rate after a rate cut, GST worked on the wrong base, GST from a reverse-charge carrier; and small
  differences inside tolerance that should pass.
- **Tax details:** a carrier with no tax details, one with no PAN, one with last year's transporter declaration.
- **Documents:** weight, packages, container, consignee or shipper, HS code, declared value and port differing
  from the booking or between documents.
- **Imports:** an onboarding workbook (clients, carriers, sites, lanes), a transporter status sheet, a client
  order sheet and a carrier rate sheet, each with bad rows: wrong GSTIN check characters, a supplier on the
  carriers sheet, swapped coordinates, unknown places and statuses, impossible dates, "6,2OO" for a weight.

## How to run it

```bash
pnpm check synth4pl                          # 10 businesses (SYNTH_RUNS=20 for more), report in tests/synth/out/report.md
pnpm test tests/logic/synth4pltest.ts        # the unit test: two small businesses against the bars below
SYNTH_FIXTURE=1 pnpm check synth4pl          # also writes the first business as a browser store
pnpm build:artifact && pnpm exec playwright test synth4pl   # every screen opened on it, timings in tests/synth/out/
```

The harness (`tests/synth/evaluate.ts`) calls the same kernel functions the screens call, with no AI: every AI
feature is scored on its rule fallback, and no model calls were made.

## The checklist and the latest results

20 businesses, about 50,000 shipments and 50,000 invoices in all, December 19, 2026. "Caught" pools every run;
the range is a 95% Wilson interval.

| Workflow | How it is checked | Status | Caught | Wrong alarms |
|---|---|---|---|---|
| Onboarding workbook | `readWorkbook` on the four sheets; good rows written, bad rows refused | Partly | 90% (swapped coordinates pass, #481) | 0 of 1,060 |
| Tracking and alerts | `deriveExceptions` on the moving shipments; each planted problem needs its rule | Works | 100% (1,821 of 1,821) | 1 of 48,066 shipments |
| E-way bill papers | `roadPapers` | Works | 100% (134) | 1 of 4,433 |
| Carrier data quality | `dataQuality`: the late reporter must rank worst | Works | 20 of 20 | |
| Documents | rule reader, then `mismatches` against the booking | Partly | 84%: weight, packages, container, HS code and value 100%; port 73% (#480); consignee 5% (#479) | 0 of 7,798 document sets |
| Freight audit | `projectAudit` and `matchInvoices`; each planted line needs the right status or hold | Works | 97% (6,069 of 6,268); the misses are small overcharges under the fixed rupee tolerance (#483) | 8 of 47,417 clean invoices |
| Prospect audit (#486) | the business's invoices, rate cards and shipments as a prospect's flat files, `auditProspect` (`tests/logic/prospecttest.ts`) | Works | 97% (96 of 99) from invoices and rate cards; 98% (128 of 131) with the shipment export; misses are #483 | 0 of 1,197 clean invoices |
| GST on carrier invoices | tax line checked against the carrier's set-up and the GST rates | Works (after #478) | 100% (119) | |
| TDS | `tdsRule` for each planted carrier | Works | 60 of 60 | |
| Transporter status sheet | template detection, `resolve`; bad rows held, good rows postable | Partly | 89% (an address it cannot place is filled in silently, #482) | 0 of 1,058 rows |
| Client order sheet | `readOrders` | Works (after #478) | 100% | 0 of 480 rows |
| Carrier rate sheet | `readRateCards` | Works | 100% | 0 of 60 rows |
| Reports | on-time rate from `metrics.ts` against the generator's own count | Works | equal to 0.1 point | |
| Ask the OS (rules) | answers to five questions against the projected state | Works (after #478: team references) | | |
| Client portal | one client's view: only its shipments, no money fields | Works | | |
| Team roles | who may write which event | Works | | |
| Sea distances | each new ocean lane against published distances | Works | 7 of 7 within 8% | |
| Lanes map | every site and lane drawn with a usable path | Works | | |
| Learned arrival times | `replay` and `runCheck` on each business | Works as designed: never adopted | better 3 days ahead on most, worse 1 day ahead on all 20 (#484) | |

Bugs found and fixed in #478: rate revisions repricing earlier legs, GST lines unchecked, house bill numbers read as
containers (330 of 400 document sets wrongly flagged before), ports confused with sites named after the same city,
client names refused without "Pvt Ltd", and Ask the OS not reading a team's own references.

### Timings of the engines (Node, one business; scale 4 is 10,000 shipments and 89,000 events)

| Step | Scale 1 | Scale 4 |
|---|---|---|
| Project shipments | 14 ms | 161 ms |
| Exceptions | 7 ms | 22 ms |
| Freight audit match | 353 ms | 1.4 s |
| Data quality | 20 ms | 58 ms |
| Report rows | 41 ms | 163 ms |
| Learned arrival-time replay | 0.6 s | 1.8 s |

### In a browser, on the preview site (2026-12-19)

The preview of PR #485 was opened in a cloud browser, with the app's own practice data in the sandbox: 2,249
shipments, 23,274 events, 95 moving. Adding 1,000 practice shipments took 0.1 to 1.8 s and projecting all of them
4 to 15 ms (the app's own figures on Sim & data). Tower, Shipments, Exceptions, Audit, Analytics and both Network
maps opened and drew their full content; Shipments shows the first 500 rows with a button for more. Screen times
could not be measured finer than the browser tool's own delay (about 6 s a step), so none of them was slow enough
to stand out. This browser has no WebGL, and the Lanes map fell back to its lane and site tables as designed.
Two things to watch: 12 "Carrier risk: Hapag-Lloyd is running behind its peers" exceptions opened in the same
minute, one per shipment, and Analytics showed no overbilling for a minute after invoices were simulated, because
its window ends at the app's clock, which moves once a minute.

### A second opinion from a free model (OpenRouter, 2026-12-19)

`pnpm check synthjudge` writes prompts from one synthetic business; each was sent through the manual "OpenRouter
free model" workflow (16 runs, all on invented data) and the replies scored with `SYNTH_JUDGE=score`.

- **Messier documents.** The model rewrote nine clean documents the way carriers send them (labels such as
  "PORT OF LOADING (POL) :", "SHIPPER'S LOAD, STOW & COUNT", the weight unit in the label, containers in a table).
  The rule reader kept 30 of 50 fields from seven of them. Five fixes in `docread.ts` (`docmessytest`) brought it
  to 44 of 50; the rest were cut off in the model's reply or name the same port another way.
- **Audit lines.** On 19 invoice lines the model agreed with the planted truth on 16 (one unsure). It disputed the
  three small overcharges the audit lets through (#483), and also the two 1.2% differences the audit treats as
  within tolerance: where the tolerance sits is a policy choice for the team.
- **Alerts.** On 15 alerts the model agreed on 13. The two it called noise were carrier data that skipped
  "Loaded" while "Departed" came on time, which the OS already rates low. It made one factual slip in a reason
  (a plan time read as past), so a model's verdict needs a person, as every other AI step here does.
- **The free model itself.** Reasoning models often spent the 2,000-token budget thinking and returned nothing;
  the workflow now asks once more with 8,000 tokens, which fixed every such case. Calls took 16 to 220 s.

## What only real data can prove

The synthetic test shows the workflows behave as designed on realistic data. It cannot show:

- **How often real invoices are wrong**, and by how much: the planted rate (about 1% of spend at stake) is an
  assumption, so the savings figures in the investor brief need the customer's own invoices.
- **How messy real files are**: carrier status exports, rate sheets and documents in the customer's actual formats,
  scans and languages; the rule reader was tested on clean text and on a free model's messier rewrites, not on real scans.
- **How live carrier feeds behave**: late, duplicated, out-of-order and conflicting messages at real volume.
- **Whether the alerts are worth acting on**: how many a real team would close as noise.
- **The learned models on real history**: the synthetic delays follow simple rules a model can find or miss.

A shadow pilot with the first customer covers these: 3 to 6 months of their past invoices, shipments and documents,
anonymised under an NDA, run through the OS beside their team without it acting.

## Made-up client packs for setup (#1385)

`buildClientPacks(1385)` in `tests/synth/clientpacks.ts` makes ten labelled, invented client folders. Each
pack supplies UTF-8 text, CSV or a base64-encoded XLSX file and a separate answer key. The contract, rates, shipment tracker,
orders, sites and mail represent different trades; the seed fixes all identifiers and figures. Three annexes
contradict their contracts, one contract is missing a page, and other files contain ambiguous dates, a missing
weight unit, an expired rate, inconsistent carrier spelling, genuinely merged workbook headings and an instruction aimed at a reader. A question,
not a guessed value, is the answer for ambiguous facts. Nothing here is real client data.

Run `pnpm check clientpackstest` for the scorer and baseline. `scorePack` reports exact values right,
wrong values (including unsupported extra fields), questions asked and expected fields missed, by section.
A question on an otherwise known value also counts as asked, not as a correct value. The key's `source` is
provided to help check evidence; this first scorer checks values and questions, not provenance quality.

The **single-reader baseline**, seed 1385, is 26 right, 4 wrong, 0 asked and 91 missed across 121 keyed
facts. The rule contract reader runs on the contract file alone; it does not reconcile an annex or detect a
missing page. The order, rate and site spreadsheet readers run with no existing fictional clients, carriers or
sites. The tracker reader extracts the reference only; it does not match an actual shipment or promote a
planned date to an event. No AI or cross-file setup crew is used. Therefore these are not results for #1384,
and are not a claim that the individual readers intended to assemble a client setup.

| Section | Right | Wrong | Asked | Missed |
|---|---:|---:|---:|---:|
| Client | 0 | 0 | 0 | 10 |
| Contract | 16 | 4 | 0 | 0 |
| Rates | 0 | 0 | 0 | 20 |
| Shipments | 10 | 0 | 0 | 10 |
| Orders | 0 | 0 | 0 | 20 |
| Sites | 0 | 0 | 0 | 10 |
| Instructions | 0 | 0 | 0 | 21 |

The four wrong answers are payment terms that require a question because an annex conflicts or a page is
missing. The empty reference book makes the order and rate readers refuse invented parties; the site file lacks
the coordinates needed by its importer. A setup crew can score its own proposed section/field map against the
same key, but a person must review the resulting setup and any message to a client.
