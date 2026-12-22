"""Weekly volume forecasts for the Python jobs (#448).

Built-in models, standard library only, so the job runs with nothing installed:
  seasonal_naive  next weeks repeat the last 4 weeks (a 4-week season); the baseline every model is measured against
  mean6           the average of the last 6 weeks, the same method as the app's own forecasts (kernel/mforecast.ts)
  holt_damped     Holt's linear trend with a damped trend, smoothing settings picked by one-step error

Optional, when StatsForecast (Apache-2.0) is installed and asked for: AutoETS, AutoARIMA and SeasonalNaive.

Every model is fitted without the last held-out weeks and scored on them (mean absolute error), then refitted on all
weeks for the forecast. The 80% range comes from the model's own past one-step errors (10th to 90th percentile),
widened by the square root of the weeks ahead, for the built-in models; StatsForecast gives its own. A forecast is an
estimate: it is never added to measured figures.
"""
from __future__ import annotations

import math
from typing import Callable, Dict, List, Sequence, Tuple

SEASON = 4
AHEAD = 8
HOLDOUT = 8
WEEK_MS = 7 * 24 * 3600 * 1000


def _quantile(xs: Sequence[float], p: float) -> float:
    if not xs:
        return 0.0
    s = sorted(xs)
    i = (len(s) - 1) * p
    lo, hi = math.floor(i), math.ceil(i)
    return s[lo] + (s[hi] - s[lo]) * (i - lo)


def seasonal_naive(ys: Sequence[float], h: int) -> List[float]:
    if not ys:
        return [0.0] * h
    season = list(ys[-SEASON:]) if len(ys) >= SEASON else [ys[-1]]
    return [float(season[i % len(season)]) for i in range(h)]


def mean6(ys: Sequence[float], h: int) -> List[float]:
    last = list(ys[-6:])
    m = sum(last) / len(last) if last else 0.0
    return [m] * h


def _holt_fit(ys: Sequence[float], alpha: float, beta: float, phi: float) -> Tuple[float, float, List[float]]:
    level, trend = float(ys[0]), (float(ys[1]) - float(ys[0])) if len(ys) > 1 else 0.0
    one_step = []
    for y in ys[1:]:
        f = level + phi * trend
        one_step.append(y - f)
        new_level = alpha * y + (1 - alpha) * (level + phi * trend)
        trend = beta * (new_level - level) + (1 - beta) * phi * trend
        level = new_level
    return level, trend, one_step


def holt_damped(ys: Sequence[float], h: int) -> List[float]:
    if len(ys) < 3:
        return mean6(ys, h)
    best = None
    for alpha in (0.1, 0.2, 0.3, 0.5, 0.7):
        for beta in (0.05, 0.1, 0.2):
            level, trend, errs = _holt_fit(ys, alpha, beta, 0.9)
            sse = sum(e * e for e in errs)
            if best is None or sse < best[0]:
                best = (sse, level, trend)
    _, level, trend = best
    out, damp = [], 0.0
    for i in range(1, h + 1):
        damp += 0.9 ** i
        out.append(max(0.0, level + damp * trend))
    return out


BUILTIN: Dict[str, Callable[[Sequence[float], int], List[float]]] = {
    'seasonal_naive': seasonal_naive,
    'mean6': mean6,
    'holt_damped': holt_damped,
}


def _one_step_errors(model: Callable[[Sequence[float], int], List[float]], ys: Sequence[float], start: int = 6) -> List[float]:
    return [ys[t] - model(ys[:t], 1)[0] for t in range(start, len(ys))]


def builtin_forecast(name: str, ys: Sequence[float], h: int = AHEAD) -> Tuple[List[float], List[float], List[float]]:
    model = BUILTIN[name]
    point = [max(0.0, p) for p in model(ys, h)]
    errs = _one_step_errors(model, ys)
    lo_e, hi_e = _quantile(errs, 0.1), _quantile(errs, 0.9)
    lo = [max(0.0, min(p, p + lo_e * math.sqrt(i + 1))) for i, p in enumerate(point)]
    hi = [max(p, p + hi_e * math.sqrt(i + 1)) for i, p in enumerate(point)]
    return point, lo, hi


def backtest_mae(fc: Callable[[Sequence[float], int], List[float]], ys: Sequence[float], holdout: int = HOLDOUT) -> Tuple[float, int]:
    holdout = max(1, min(holdout, len(ys) - 6))
    train, test = ys[:-holdout], ys[-holdout:]
    pred = fc(train, holdout)
    return sum(abs(a - b) for a, b in zip(test, pred)) / holdout, holdout


def statsforecast_models():
    """The optional StatsForecast models, or an empty dict when the library is not installed."""
    try:
        from statsforecast.models import AutoARIMA, AutoETS, SeasonalNaive  # noqa: F401
    except Exception:  # not installed, or fails to load: the built-in models still run
        return {}
    return {
        'AutoETS': lambda: AutoETS(season_length=SEASON),
        'AutoARIMA': lambda: AutoARIMA(season_length=SEASON),
        'SeasonalNaive': lambda: SeasonalNaive(season_length=SEASON),
    }


def _sf_run(make, ys: Sequence[float], h: int):
    import numpy as np

    m = make()
    y = np.asarray(ys, dtype=float)
    res = m.forecast(y=y, h=h, level=[80])
    point = [max(0.0, float(v)) for v in res['mean']]
    lo = [max(0.0, min(p, float(v))) for p, v in zip(point, res['lo-80'])]
    hi = [max(p, float(v)) for p, v in zip(point, res['hi-80'])]
    return point, lo, hi


def forecast_series(series: dict, use_statsforecast: bool = False) -> List[dict]:
    """Every model's forecast for one input series (kernel/pyjobs.ts JobSeries), with its backtest error."""
    ys = [float(v) for v in series['values']]
    last = series['weeks'][-1]
    weeks = [last + (i + 1) * WEEK_MS for i in range(AHEAD)]
    out = []
    for name in BUILTIN:
        point, lo, hi = builtin_forecast(name, ys)
        mae, n = backtest_mae(lambda tr, h, f=BUILTIN[name]: f(tr, h), ys)
        out.append(_row(series['key'], name, weeks, point, lo, hi, mae, n))
    if use_statsforecast:
        for name, make in statsforecast_models().items():
            try:
                point, lo, hi = _sf_run(make, ys, AHEAD)
                mae, n = backtest_mae(lambda tr, h, mk=make: _sf_run(mk, tr, h)[0], ys)
            except Exception:  # a model that cannot fit this series is left out, the others stand
                continue
            out.append(_row(series['key'], name, weeks, point, lo, hi, mae, n))
    return out


def _row(key, model, weeks, point, lo, hi, mae, n) -> dict:
    r = lambda xs: [round(x, 3) for x in xs]
    return {'series': key, 'model': model, 'weeks': weeks, 'point': r(point), 'lo80': r(lo), 'hi80': r(hi), 'backtestMae': round(mae, 4), 'holdoutWeeks': n}
