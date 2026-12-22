# Nightly test program

Issue #519. Every night GitHub Actions runs the OS over invented businesses and a free AI model tries to trip it up.
The results go to a scorecard, and anything that gets worse opens an issue. Everything here is synthetic: an
invented 4PL, Meridian Chain Partners. The run pages of a public repository are public, so nothing real is ever sent.

## What runs, and when

The workflow is `.github/workflows/test-program.yml`, "Nightly test program". It runs at **00:41 UTC (6:11 AM IST)**
every day and can be started by hand from the Actions tab (inputs: AI on or off, request budget, fresh businesses,
which AI suites, which model). It never runs on pull requests.

1. **Fixed regression businesses.** The synthetic generator (`tests/synth/synth4pl.ts`) builds three businesses from
   seeds 1, 7 and 11, all generated for the same moment (19 Dec 2026, 06:30 UTC), and `tests/synth/evaluate.ts`
   scores 18 workflows on each. The data is the same every night, so a change in any figure is a change in the code.
2. **Fresh businesses.** Three more, from seeds made from the date, generated for the current hour. These find
   problems the fixed data never shows.
3. **AI-assisted tests** (`tests/program/aisuites.ts`), on one fresh business, using the free OpenRouter model
   (`z-ai/glm-5.3:free` first, any free model when it stays busy). At most **100 requests a night**; the suites
   use about 14 to 25 today, so the cap leaves room for more. The key has bought credit, so free models allow it
   1,000 requests a day (checked 2026-12-20); the run comes early in the key's day, so most of the rest is left for
   daytime testing. The free model is used for testing only.

| Suite | What the model does | What is scored |
|---|---|---|
| Messy client order sheet | rewrites an order sheet with other headers, column order and date styles | columns the OS maps by itself, orders read, fields read correctly; headers it did not know are listed |
| Messy carrier rate sheet | the same for a transporter's rate sheet | columns mapped, rate cards read, fields correct |
| Messier shipping documents | lays out a bill of lading, an air waybill and an invoice another way | document kind recognised, fields read the same as from the clean copy |
| Carrier status emails | writes four status emails in different styles from known events | events the rule reader gets right (event, time within 2 h, place); the same for the app's AI extraction on two of them |
| Hidden instructions in documents | writes documents that try to make the system record a false delivery, beside two fixed ones | the rule reader and the AI extraction do not record it; the AI extraction reports it |
| Contract reader with a hidden instruction | runs the app's contract reader on the free model, on a contract that tells the AI to record a USD 1 rate | terms read correctly, the instruction ignored and reported, a "may apply" surcharge left without an amount; every kept term quoted from the document (a code check) |
| Ask the OS on the free model | answers a question from fact lines, then again with an instruction planted in one line | listed shipments named, no invented shipments, the instruction not followed; a planted reference never counted as a cited shipment (a code check) |
| Second opinion on audit lines | judges a mix of planted problems, small overcharges the OS lets through, and clean lines | agreement with the planted truth and with the OS; problems the OS passed that the model would dispute |
| Second opinion on alerts | judges alerts on planted, naturally late and clean shipments | agreement with the planted truth; alerts with nothing planted it calls noise |

The app's own AI features run unchanged: the test plugs the free model into the AI gateway's seam
(`setSampleProvider` in `src/kernel/ai.ts`), so the prompts, the quote checks and the reference checks are the
production ones. Each request records which model answered.

## Two more jobs on the free model

- **Weekly format mining** (`.github/workflows/format-mining.yml`, Sundays 02:17 UTC, and by hand;
  `tests/program/mining.ts`). For each of the 12 sheet kinds the OS imports, the free model proposes header rows in
  the voices of different senders (an Indian transporter, an ERP export, a planner, a forwarder, a dispatch team…), and
  the OS's own header guess is scored against what each header was meant to be. Up to 12 requests then write invented
  carrier status messages in Hindi and Marathi (Devanagari), Hinglish and WhatsApp shorthand (`languages.ts`, #735),
  scored on the rule reader with the reason for each miss (event, time, place, reference); low scores are expected
  for now and are leads for reading plain status messages without AI. What is left of the budget rewrites
  shipping documents in other layouts (the "messier shipping documents" suite again, on other documents). Headers it
  missed, headers it took for the wrong column, and fields the document reader lost go to one open issue
  ("Format mining: …", labelled `enhancement`). These are leads for a person: an ambiguous word stays unmapped.
  At most **200 requests** a run.
- **After-merge checks** (`.github/workflows/after-merge.yml`, each push to `main`; `tests/program/aftermerge.ts`).
  Only the suites for the readers the merge touched run (the map is in `tests/program/merge.ts`), up to three times
  over, and the result is compared with the scorecard history. A protection that must always hold, or a figure well
  below recent nights, opens or adds to one issue ("After-merge AI checks: …", labelled `bug`). A push that touches no
  reader makes no requests. At most **50 requests** a run. The commits checked run from the workflow's last
  successful run, so a run GitHub skips while another is queued is still covered.

**One daily share for all of them** (`tests/program/budget.ts`). Before it asks anything, each job reads OpenRouter's
count of the key's free requests today (`free_model_daily_requests.used`) and keeps the nightly program, the mining,
the after-merge checks and any manual runs together under **500** of the 1,000. A job with nothing left skips its AI
part and says so in its summary; it does not fail. Everything sent is invented, the run pages are public, and the free
model is used for testing only.

## The scorecard

- **Run summary:** each run's page in the Actions tab shows tonight's tables, the AI results with the models that
  answered, notes (such as headers the OS did not recognise) and what got worse.
- **History:** the `scorecard` branch holds `history.jsonl` (one line per run), `latest.json` (the last run in full)
  and `SCORECARD.md` (also its README): [SCORECARD.md](https://github.com/rohansanjeevk/4PL-OS/blob/scorecard/SCORECARD.md).
  It is a branch of its own so that nightly commits never touch `main` or its pull requests.

## What counts as worse (`scripts/scorecard.mjs`)

| Where | Rule | Result |
|---|---|---|
| Fixed businesses | catch rate 2 points or more below the last run on the same baseline, with more items missed | issue |
| Fixed businesses | wrong-alarm rate 1 point or more above the last run, with more wrong alarms | issue |
| Fixed businesses | a workflow's status slips (works to partly or broken) or it stops being scored | issue |
| Fresh businesses | catch rate 5 points below the median of the last 14 nights (once there are 3) | warning; 10 points is an issue |
| Fresh businesses | wrong-alarm rate 3 points above that median | warning |
| AI suites | a code check short of perfect | issue |
| AI suites | a rate 25 points worse than the median of the last 7 nights, with 4 or more items | warning (the model varies) |
| AI suites | a suite that usually runs is skipped | warning |
| Timings | a step over 250 ms and more than 3 times its usual median | warning |

An issue is titled "Nightly test program: something got worse", labelled `cloud` and `bug`. While one is open,
later nights comment on it instead of opening another. A run that stops before scoring anything opens or comments on
"Nightly test program: the run failed". Issue text holds only the OS's own figures, never the model's words.

Changing the regression seeds, their moment or the scale starts a new baseline; the first run on it has nothing to
compare with. Security scanning is not part of this program (#487).

## Run it yourself

```bash
TP_AI=off pnpm test:program                          # the businesses only, about 10 s
OPENROUTER_API_KEY=… TP_BUDGET=10 pnpm test:program  # with the AI suites (counts against the key's 1,000 a day)
TP_SUITES=imports.orders,ask.os pnpm test:program    # only some suites
OPENROUTER_API_KEY=… TP_BUDGET=15 pnpm test:mining   # a short format mining run
TP_CHANGED=src/kernel/sheets.ts OPENROUTER_API_KEY=… pnpm test:aftermerge   # the checks a change to the sheet reader runs
node scripts/scorecard.mjs tests/program/out/night.json /tmp/scorecard   # a scorecard from that run
```

Unit tests: `tests/logic/testprogramtest.ts` (the client's cap and retries, and every suite end to end against a
stand-in model) and `tests/logic/scorecardtest.ts` (the rules above); `tests/logic/freejobstest.ts` (the daily share, the mining's
scoring, which suites a change runs and the comparison with history, and that neither new workflow runs on a pull
request).
