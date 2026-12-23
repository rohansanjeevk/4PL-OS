# Python jobs (#448)

Batch jobs that want Python libraries the page, Cloudflare Pages and Supabase Edge Functions cannot run. For now they
run on **simulated sandbox data only**, built by the app's own simulator, and write their results to a file.

| File | What it does |
|---|---|
| `forecast.py` | Weekly shipment forecasts per lane and client for the next 8 weeks with an 80% range: seasonal naive (the baseline), the app's own 6-week mean, and damped Holt, standard library only; AutoETS, AutoARIMA and SeasonalNaive from StatsForecast when installed. Each model is scored on the last 8 held-out weeks. |
| `mining.py` | How closely each shipment followed its planned milestone order, the commonest deviations, the longest waits between milestones and the commonest paths, standard library only; a PM4Py inductive-miner model with its fitness and precision when installed. |
| `run.py` | Runs both on an input file and writes a results file. Refuses input that is not simulated sandbox data. |
| `automl.py` | Trains the ML bench's questions in Python for a comparison (#1174): see below. |
| `test_*.py` | Tests, standard library only. |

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

## Do Python models beat the in-page ones? (#1174)

`automl.py` trains FLAML for late risk and StatsForecast's AutoARIMA for volume. `tests/program/pymlbooks.ts` builds the
practice books and scores both engines on the same held-back rows with `kernel/metrics.ts`; Python never sees a held-back
answer. FLAML's model is exported to ONNX and scored in the ONNX Runtime the app ships. StatsForecast fits each series on
its own, so it has no model to export. Run it by hand with the workflow `ml-compare.yml`, or:

```bash
pip install -r jobs/python/requirements-ml.txt
node scripts/test-program.mjs pyml input
python -I jobs/python/automl.py jobs/out/ml-input.json jobs/out/ml-results.json
node scripts/test-program.mjs pyml compare
```

Result on 23 December 2026, simulated data:

| | Simple rule | In the page | Python |
|---|---|---|---|
| Late among the 283 ranked riskiest, 12 books at an even pace | 257 | 254 | 257 |
| Late among the 420 ranked riskiest, 12 books with busier recent months | 363 | 322 | 323 |
| Volume, 204 series: average miss, shipments a week | 1.66 | 1.66 | 1.67 |

Python was not clearly better than the page on any of them, so it is not connected to the app. In the busier books both
trained models were clearly worse than the simple rule, the delay already showing. The simulator decides what there is to
learn here, so this does not settle what real history would show.

**Not here yet (code session):** the ingest function with its own job secret that writes results as events, a run
on the live event log, and showing both models with their backtest scores on the Forecasts screen. A job's model
replaces the built-in forecast only once `change()` shows the gain is real (rule 9). Forecasts are estimates (rule 10).

**Licences.** StatsForecast is Apache-2.0. PM4Py is AGPL-3.0-or-later: it runs only inside this batch job and is
never bundled into the app, the proxy or the worker, or served over the network. Keep it that way.
