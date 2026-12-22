## Python forecasts and process mining on sandbox data (#448, part one)

A batch job in `jobs/python/` forecasts weekly shipments per lane and client for the next 8 weeks with an 80% range
(seasonal naive, the app's own 6-week mean and damped Holt built in; AutoETS, AutoARIMA and SeasonalNaive from
StatsForecast when installed), each scored on 8 held-out weeks, and mines the milestone log: how closely shipments
followed their planned milestone order, the commonest deviations and the longest waits (PM4Py's discovered model
when installed). It runs on simulated sandbox data built by the simulator, nightly and on demand in
`.github/workflows/python-jobs.yml`, with no secret, and writes only its run artifact. `src/kernel/pyjobs.ts` builds
the input and holds the checks an ingest function must run before writing results. Writing results into the app, a
live run and the Forecasts screen come next, from the code session.
