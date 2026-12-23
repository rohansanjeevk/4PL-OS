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
