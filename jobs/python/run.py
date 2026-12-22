"""Runs the Python jobs on the sandbox input (#448) and writes their results.

  python jobs/python/run.py jobs/out/input.json jobs/out/results.json [--statsforecast] [--pm4py]

The input comes from `node scripts/test-program.mjs pyjobs input` (simulated sandbox data, kernel/pyjobs.ts). The
results are checked with `node scripts/test-program.mjs pyjobs check`, the same checks an ingest function will run
before writing anything. This script refuses any input that is not marked as simulated sandbox data, reads no
credential and writes only the results file.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import forecast  # noqa: E402
import mining  # noqa: E402

VERSION = 1


def run(inp: dict, use_statsforecast: bool = False, use_pm4py: bool = False) -> dict:
    if inp.get('version') != VERSION or inp.get('workspace') != 'sandbox' or inp.get('simulated') is not True:
        raise ValueError('The jobs run only on simulated sandbox input of version 1.')
    t0 = time.time()
    fcs = []
    for s in inp['series']:
        fcs.extend(forecast.forecast_series(s, use_statsforecast))
    conf = mining.conformance(inp['log'], inp['planned'], use_pm4py)
    engines = ['builtin'] + (['statsforecast'] if any(f['model'] in ('AutoETS', 'AutoARIMA', 'SeasonalNaive') for f in fcs) else [])
    return {
        'version': VERSION,
        'workspace': 'sandbox',
        'simulated': True,
        'inputNow': inp['now'],
        'ranAt': int(time.time() * 1000),
        'engines': {'forecast': engines, 'mining': conf['engine']},
        'forecasts': fcs,
        'conformance': conf,
        'seconds': round(time.time() - t0, 2),
    }


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('input')
    p.add_argument('output')
    p.add_argument('--statsforecast', action='store_true', help='add StatsForecast models when installed')
    p.add_argument('--pm4py', action='store_true', help='add a PM4Py discovered model when installed')
    a = p.parse_args(argv)
    inp = json.loads(Path(a.input).read_text())
    res = run(inp, a.statsforecast, a.pm4py)
    Path(a.output).parent.mkdir(parents=True, exist_ok=True)
    Path(a.output).write_text(json.dumps(res))
    best = {}
    for f in res['forecasts']:
        if f['series'] not in best or f['backtestMae'] < best[f['series']]['backtestMae']:
            best[f['series']] = f
    wins = Counter(f['model'] for f in best.values())
    c = res['conformance']
    print(f"{len(res['forecasts'])} forecasts for {len(best)} series; lowest backtest error by model: {dict(wins)}")
    print(f"{c['cases']} shipments mined ({c['engine']}): mean fitness {c['meanFitness']:.2f}, {c['exact']} followed their plan exactly")
    print(f"done in {res['seconds']} s (simulated sandbox data; forecasts are estimates)")
    return 0


if __name__ == '__main__':
    sys.exit(main())
