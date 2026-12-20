# Uptime record, status page and the 99.9% target (#488)

The commitment for the first sale is **99.9% availability each month, for each part** of the hosted
build. In a 30-day month that allows about **43 minutes** down per part (0.1% of 43,200 minutes).
This page says what is counted, how, and what the owner still has to switch on. The public version of
the figures is the status page; this document is the method behind it.

## The parts

| Part | What the check does |
|---|---|
| The page | `GET https://4pl-os.pages.dev/` answers 200 with a page title |
| Claude proxy | `GET /api/ai?health=1` answers, the proxy is on, and at most 5 calls failed in the last hour |
| Approve / reject links | The `act` function answers an unknown link with 404, which also proves it reaches the database |
| Scheduled worker | The `worker` function says it ran in the last 45 minutes, its last run was fine, and it failed at most twice in 24 hours (checked once `WORKER_SCHEDULED` is `true`) |

Errors inside the page itself are counted separately (below). A spike — more than 5 reported in an
hour — fails the monitor run and opens an incident like any other failure, but it is not one of the
four availability figures: a page that loads and then errors for one person is not the same as the
page being down for everyone, and mixing the two would hide both.

## How it is counted

- The Monitor workflow (`.github/workflows/monitor.yml`) runs **every 15 minutes** (GitHub's schedule
  is best-effort and can start late; a late or skipped run is a gap, below). It was every 30 minutes
  before #488; GitHub allows as often as every 5 minutes, and 15 is the balance between catching a
  short outage and the record's size. Worker freshness is still judged on its own 45-minute window.
- **Every run's result is kept**: one line in `history.jsonl` on the orphan `status` branch (the same
  pattern as the nightly `scorecard` branch, except the branch is rewritten as a single commit each
  run, so 96 runs a day do not grow the repository — the record is the file, not the git history).
  Lines are kept for 400 days. Never merge `status` into `main`.
- Availability for a period is **up checks ÷ (up + down checks)** for that part. A part that was not
  checked (the worker before it is scheduled, the link function with no `SUPABASE_URL`) and a gap
  where the monitor itself did not run count neither for nor against it — so the figure is "of the
  checks that ran", and the status page shows the check count beside it.
- Estimated down time is **one 15-minute interval per failed check**. A very short outage between
  checks can be missed entirely; one that is caught counts at least 15 minutes, even if it lasted
  two. That makes the minutes an estimate with a stated method, not a measurement, and it is biased
  against us once an outage is seen, which is the right way round for a commitment.
- **Planned work counts.** There is no maintenance exclusion: if a deploy or a migration takes a part
  down and a check catches it, it spends the month's allowance.
- A **forced failure** (a manual Monitor run with `force_failure` ticked) is recorded, opens or adds
  to the incident issue, and appears on the status page as an incident, but is left out of every
  availability figure, so testing the alarm does not spend the allowance.
- What is **not** counted: how fast a part answers (a slow page that answers is up), whether a
  signed-in person's own data loads (the checks use open endpoints with no team data, on purpose),
  the Claude artifact form, and anything outside the four parts above (email delivery, for example).

## The status page

After every run the workflow rebuilds `index.html` on the `status` branch from the kept record and
the `incident` issues (`scripts/status.mjs`): current state per part, one bar a day for the last
90 days, this month's and last month's availability with estimated minutes down, incidents from the
last 90 days, the page-error count, and the counting method in plain words. It holds no team data:
part names, check results and incident titles only.

**Owner step, once:** GitHub → this repository → Settings → Pages → "Deploy from a branch" →
branch `status`, folder `/ (root)`. The page is then at
`https://rohansanjeevk.github.io/4PL-OS/`. Until that is switched on, the record is still kept and
the page is still rebuilt on the branch; only the public address is missing. The first monitor run
after this lands creates the `status` branch.

## Page errors

The hosted page sends its own errors — unhandled errors, unhandled promise rejections, and a screen
that stopped (`ScreenBoundary`) — to `POST /api/page-error`, a Cloudflare Pages Function beside the
Claude proxy (`functions/api/page-error.ts`, logic in `server/pageerror/handler.ts`). What is sent:
the kind, a cleaned message (email addresses, keys and URL query strings stripped, on the client and
again on the server; at most 300 characters) and the page path with no query or fragment. No sign-in,
no team, no user agent, no stack. The client sends at most 5 per page load and never the same one
twice; the endpoint rate-limits per caller (30 an hour) and in total (300 an hour), using the
caller's address in memory only, never stored or logged. The monitor reads
`GET /api/page-error?health=1` each run and records the count; more than 5 in an hour is an incident.
Reporting is on only on the hosted build (`*.pages.dev`): the Claude artifact makes no network calls
of its own, so it reports nothing. A custom domain needs adding to `reportingHost` in
`src/pageerrors.ts`.

**Known limit, and the remaining deployment step:** the count is kept in the function's memory
(`PageErrorStore` in `server/pageerror/handler.ts`, `durable: false` in the health answer).
Cloudflare may reset or split that across instances, so the count is a floor, not an exact figure,
and a spike split across instances could stay under the incident threshold. Making it exact needs a
durable store — a Cloudflare KV binding or a database table — which is an owner/code-session
deployment step (a binding or a migration, neither of which this change may do). The seam is ready:
implement `PageErrorStore` and pass it to `pageErrorHandler`; nothing else changes. Until then, each
accepted report is also written to the function's log, cleaned the same way.

## Proving it works

1. Actions → Monitor → Run workflow, with **force_failure** ticked. The run fails, an `incident`
   issue is opened or commented on, and the status page lists it — with the availability figures
   unchanged. Close the incident issue afterwards if it was only the test.
2. On the hosted page, an error in the browser console (for example from a screen that stops) is
   counted by the next monitor run: `pageErrorsLastHour` in the run's `record.json` and on the
   status page. `GET https://4pl-os.pages.dev/api/page-error?health=1` shows the live count.
3. The 90-day bars fill in from real runs: the first day has one bar with a handful of checks, and
   the month figure firms up as checks accumulate. Nothing is back-filled from before the record
   started, so early figures rest on few checks and say so.
