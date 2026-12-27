"""Process mining on the milestone log for the Python jobs (#448).

Built-in, standard library only:
  conformance  for each shipment, the planned milestones it reached in planned order (the longest common
               subsequence of its actual and planned milestones so far) as a share of the planned milestones up to
               the last one it reached: 1 means it followed its plan. Missing, out-of-order and unplanned milestones
               are counted, the commonest first
  waits        hours between one actual milestone and the next, by pair: the median and 90th percentile, the longest
               median first, for pairs seen on at least 5 shipments
  variants     the commonest actual paths

Optional, when PM4Py (AGPL-3.0-or-later) is installed and asked for: a process model discovered with the inductive
miner, with its token-replay fitness and precision against the same log. PM4Py runs only inside this batch job; it
is never bundled into the app or served, so keep it that way.
"""
from __future__ import annotations

import math
from collections import Counter, defaultdict
from typing import Dict, List, Sequence

H_MS = 3600 * 1000


def lcs(a: Sequence[str], b: Sequence[str]) -> List[str]:
    """The longest common subsequence of two short sequences."""
    n, m = len(a), len(b)
    t = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            t[i][j] = t[i + 1][j + 1] + 1 if a[i] == b[j] else max(t[i + 1][j], t[i][j + 1])
    out, i, j = [], 0, 0
    while i < n and j < m:
        if a[i] == b[j]:
            out.append(a[i]); i += 1; j += 1
        elif t[i + 1][j] >= t[i][j + 1]:
            i += 1
        else:
            j += 1
    return out


def case_fitness(actual: Sequence[str], planned: Sequence[str]) -> dict:
    """How closely one shipment's actual milestones follow its plan, so far."""
    reached = [p for p in planned if p in set(actual)]
    if not planned:
        return {'fitness': 1.0 if not actual else 0.0, 'missing': [], 'out_of_order': [], 'unplanned': list(actual)}
    # planned milestones up to the last one reached are due; later ones are not yet
    due_until = max((planned.index(a) for a in actual if a in planned), default=-1)
    due = list(planned[: due_until + 1])
    common = lcs(actual, due)
    in_order = set(common)
    return {
        'fitness': (len(common) / len(due)) if due else (1.0 if not actual else 0.0),
        'missing': [p for p in due if p not in set(actual)],
        'out_of_order': [p for p in reached if p in set(due) and p not in in_order],
        'unplanned': [a for a in actual if a not in set(planned)],
    }


def _quantile(xs: Sequence[float], p: float) -> float:
    s = sorted(xs)
    i = (len(s) - 1) * p
    lo, hi = math.floor(i), math.ceil(i)
    return s[lo] + (s[hi] - s[lo]) * (i - lo)


def traces(log: Sequence[dict]) -> Dict[str, List[dict]]:
    by: Dict[str, List[dict]] = defaultdict(list)
    for r in log:
        by[r['case']].append(r)
    for rows in by.values():
        rows.sort(key=lambda r: (r['at'], r['activity']))
    return by


def conformance(log: Sequence[dict], planned: Dict[str, List[str]], use_pm4py: bool = False) -> dict:
    by = traces(log)
    fits, exact = [], 0
    dev: Counter = Counter()
    waits: Dict[tuple, List[float]] = defaultdict(list)
    variants: Counter = Counter()
    for case, rows in by.items():
        actual = [r['activity'] for r in rows]
        f = case_fitness(actual, planned.get(case, []))
        fits.append(f['fitness'])
        if f['fitness'] == 1.0 and not f['missing'] and not f['out_of_order'] and not f['unplanned']:
            exact += 1
        for kind in ('missing', 'out_of_order', 'unplanned'):
            for a in set(f[kind]):
                dev[(kind, a)] += 1
        for x, y in zip(rows, rows[1:]):
            waits[(x['activity'], y['activity'])].append((y['at'] - x['at']) / H_MS)
        variants[tuple(actual)] += 1
    wait_rows = [
        {'from': a, 'to': b, 'cases': len(hs), 'medianH': round(_quantile(hs, 0.5), 2), 'p90H': round(_quantile(hs, 0.9), 2)}
        for (a, b), hs in waits.items()
        if len(hs) >= 5
    ]
    wait_rows.sort(key=lambda w: (-w['medianH'], w['from'], w['to']))
    out = {
        'cases': len(by),
        'meanFitness': round(sum(fits) / len(fits), 4) if fits else 1.0,
        'exact': exact,
        'deviations': [{'kind': k, 'activity': a, 'cases': n} for (k, a), n in sorted(dev.items(), key=lambda x: (-x[1], x[0]))][:20],
        'waits': wait_rows[:15],
        'variants': [{'path': list(p), 'cases': n} for p, n in sorted(variants.items(), key=lambda x: (-x[1], x[0]))][:10],
        'engine': 'builtin',
    }
    if use_pm4py:
        found = discovered_scores(log)
        if found:
            out['engine'] = 'pm4py'
            out['discovered'] = found
    return out


def discovered_scores(log: Sequence[dict]):
    """Inductive-miner model fitness and precision from PM4Py, or None when it is not installed or fails."""
    try:
        import pandas as pd
        import pm4py
    except Exception:
        return None
    try:
        df = pd.DataFrame(
            {'case:concept:name': [r['case'] for r in log], 'concept:name': [r['activity'] for r in log], 'time:timestamp': pd.to_datetime([r['at'] for r in log], unit='ms', utc=True)}
        )
        net, im, fm = pm4py.discover_petri_net_inductive(df, noise_threshold=0.2)
        fit = pm4py.fitness_token_based_replay(df, net, im, fm)
        prec = pm4py.precision_token_based_replay(df, net, im, fm)
        f = float(fit.get('log_fitness', fit.get('average_trace_fitness', 0.0)))
        return {'fitness': round(min(1.0, max(0.0, f)), 4), 'precision': round(min(1.0, max(0.0, float(prec))), 4)}
    except Exception:
        return None
