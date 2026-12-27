"""Tests for the Python jobs (#448). Standard library only:  python -I -m unittest discover -s jobs/python"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import forecast  # noqa: E402
import mining  # noqa: E402
import run  # noqa: E402

WEEK = forecast.WEEK_MS


def series(values, key='lane:A>B'):
    return {'key': key, 'kind': 'lane', 'label': 'A to B', 'weeks': [i * WEEK for i in range(len(values))], 'values': values}


class Forecasts(unittest.TestCase):
    def test_seasonal_naive_repeats_the_last_season(self):
        self.assertEqual(forecast.seasonal_naive([1, 2, 3, 4, 5, 6, 7, 8], 6), [5, 6, 7, 8, 5, 6])

    def test_mean6_is_the_apps_own_method(self):
        self.assertEqual(forecast.mean6([0, 0, 6, 6, 6, 6, 6, 6], 2), [6.0, 6.0])

    def test_holt_follows_a_trend_and_damps_it(self):
        ys = [10 + 2 * i for i in range(20)]
        f = forecast.holt_damped(ys, 8)
        self.assertGreater(f[0], ys[-1])
        steps = [b - a for a, b in zip(f, f[1:])]
        self.assertTrue(all(s2 <= s1 + 1e-9 for s1, s2 in zip(steps, steps[1:])), steps)

    def test_every_range_holds_its_forecast_and_nothing_is_negative(self):
        rows = forecast.forecast_series(series([0, 0, 1, 0, 5, 0, 0, 2, 0, 0, 0, 1, 0, 0, 3, 0]))
        self.assertEqual({r['model'] for r in rows}, set(forecast.BUILTIN))
        for r in rows:
            self.assertEqual(len(r['weeks']), forecast.AHEAD)
            for lo, p, hi in zip(r['lo80'], r['point'], r['hi80']):
                self.assertTrue(0 <= lo <= p <= hi, r)

    def test_weeks_ahead_start_after_the_last_input_week(self):
        s = series([3] * 26)
        r = forecast.forecast_series(s)[0]
        self.assertEqual(r['weeks'][0], s['weeks'][-1] + WEEK)
        self.assertEqual(r['weeks'][-1], s['weeks'][-1] + 8 * WEEK)

    def test_backtest_scores_on_held_out_weeks_only(self):
        ys = [5] * 18 + [50] * 8
        mae, n = forecast.backtest_mae(lambda tr, h: forecast.mean6(tr, h), ys)
        self.assertEqual(n, 8)
        self.assertAlmostEqual(mae, 45.0)

    def test_a_flat_series_has_no_error_and_a_tight_range(self):
        rows = forecast.forecast_series(series([7] * 26))
        for r in rows:
            self.assertAlmostEqual(r['backtestMae'], 0.0)
            self.assertEqual(r['lo80'], r['hi80'])

    def test_without_statsforecast_the_builtin_models_still_run(self):
        rows = forecast.forecast_series(series([4, 5, 6] * 9), use_statsforecast=True)
        self.assertTrue(set(forecast.BUILTIN) <= {r['model'] for r in rows})


class Mining(unittest.TestCase):
    def test_lcs(self):
        common = mining.lcs(list('ABCBDAB'), list('BDCABA'))
        self.assertEqual(len(common), 4)  # BCBA, BDAB and BCAB are all longest
        self.assertEqual(mining.lcs(list('ABC'), list('XAYC')), ['A', 'C'])

    def test_a_shipment_that_follows_its_plan(self):
        f = mining.case_fitness(['A', 'B', 'C'], ['A', 'B', 'C', 'D'])
        self.assertEqual(f['fitness'], 1.0)
        self.assertEqual(f['missing'], [])  # D is not due yet: nothing after it was reached

    def test_missing_out_of_order_and_unplanned(self):
        f = mining.case_fitness(['A', 'C', 'B', 'X', 'D'], ['A', 'B', 'C', 'D'])
        self.assertEqual(f['unplanned'], ['X'])
        self.assertEqual(len(f['out_of_order']), 1)
        self.assertAlmostEqual(f['fitness'], 0.75)
        g = mining.case_fitness(['A', 'C'], ['A', 'B', 'C'])
        self.assertEqual(g['missing'], ['B'])

    def test_conformance_report(self):
        log, planned = [], {}
        for i in range(8):
            planned[f's{i}'] = ['A', 'B', 'C']
            acts = ['A', 'B', 'C'] if i < 6 else ['A', 'C']
            for j, a in enumerate(acts):
                log.append({'case': f's{i}', 'activity': a, 'leg': 1, 'at': (j + 1) * (10 if a != 'C' else 30) * mining.H_MS})
        c = mining.conformance(log, planned)
        self.assertEqual(c['cases'], 8)
        self.assertEqual(c['exact'], 6)
        self.assertEqual(c['deviations'][0], {'kind': 'missing', 'activity': 'B', 'cases': 2})
        self.assertEqual(c['variants'][0], {'path': ['A', 'B', 'C'], 'cases': 6})
        self.assertEqual(c['waits'][0]['from'], 'B')
        self.assertTrue(all(w['p90H'] >= w['medianH'] for w in c['waits']))
        self.assertEqual(c['engine'], 'builtin')


class Run(unittest.TestCase):
    def test_refuses_input_that_is_not_simulated_sandbox_data(self):
        for bad in ({'version': 1, 'workspace': 'live', 'simulated': True}, {'version': 1, 'workspace': 'sandbox', 'simulated': False}, {'version': 2, 'workspace': 'sandbox', 'simulated': True}):
            with self.assertRaises(ValueError):
                run.run({**bad, 'now': 0, 'series': [], 'log': [], 'planned': {}})

    def test_results_say_they_are_simulated(self):
        r = run.run({'version': 1, 'workspace': 'sandbox', 'simulated': True, 'now': 5, 'series': [series([1, 2, 3] * 9)], 'log': [], 'planned': {}})
        self.assertEqual((r['workspace'], r['simulated'], r['inputNow']), ('sandbox', True, 5))
        self.assertEqual(r['engines']['forecast'], ['builtin'])


if __name__ == '__main__':
    unittest.main()
