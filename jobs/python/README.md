# Python jobs (#448)

Batch jobs that want Python libraries the page, Cloudflare Pages and Supabase Edge Functions cannot run. For now they
run on **simulated sandbox data only**, built by the app's own simulator, and write their results to a file.

| File | What it does |
|---|---|
| `forecast.py` | Weekly shipment forecasts per lane and client for the next 8 weeks with an 80% range: seasonal naive (the baseline), the app's own 6-week mean, and damped Holt, standard library only; AutoETS, AutoARIMA and SeasonalNaive from StatsForecast when installed. Each model is scored on the last 8 held-out weeks. |
| `mining.py` | How closely each shipment followed its planned milestone order, the commonest deviations, the longest waits between milestones and the commonest paths, standard library only; a PM4Py inductive-miner model with its fitness and precision when installed. |
| `run.py` | Runs both on an input file and writes a results file. Refuses input that is not simulated sandbox data. |
| `test_jobs.py` | Tests, standard library only. |

```bash
node scripts/test-program.mjs pyjobs input jobs/out/input.json      # sandbox input (src/kernel/pyjobs.ts)
python -I jobs/python/run.py jobs/out/input.json jobs/out/results.json [--statsforecast] [--pm4py]
node scripts/test-program.mjs pyjobs check jobs/out/input.json jobs/out/results.json
python -I -m unittest discover -s jobs/python
```

The input and the checks on the results are in `src/kernel/pyjobs.ts` (tested by `tests/logic/pyjobstest.ts`). The
check is the one an ingest function must run before it writes anything. The workflow
`.github/workflows/python-jobs.yml` runs all of this nightly and on demand with the optional libraries
(`requirements.txt`), and on pull requests that touch the jobs with built-in models only. It holds no secret.

**Not here yet (code session):** the ingest function with its own job secret that writes results as events, a run
on the live event log, and showing both models with their backtest scores on the Forecasts screen. A job's model
replaces the built-in forecast only once `change()` shows the gain is real (rule 9). Forecasts are estimates (rule 10).

**Licences.** StatsForecast is Apache-2.0. PM4Py is AGPL-3.0-or-later: it runs only inside this batch job and is
never bundled into the app, the proxy or the worker, or served over the network. Keep it that way.
