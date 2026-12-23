"""Trains FLAML (late risk) and StatsForecast's AutoARIMA (volume) on simulated sandbox data (#1174, part of #940).

  python -I jobs/python/automl.py jobs/out/ml-input.json jobs/out/ml-results.json

The input comes from `node scripts/test-program.mjs pyml input` and holds no answer for a held-back shipment; the
scoring is done by `pyml compare` with the app's own measures. FLAML tunes on the training rows alone, by the same
split in time the page uses. The number of trials is fixed, not the time, so a run can be repeated. Each model is
written as ONNX beside the results. Refuses anything not marked as simulated sandbox data and reads no credential.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import warnings
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

warnings.filterwarnings('ignore', message='.*feature names.*')
warnings.filterwarnings('ignore', category=FutureWarning)
VERSION = 1
TRIALS = 60
ESTIMATORS = ['lgbm', 'rf', 'extra_tree']
OPSET = {'': 17, 'ai.onnx.ml': 3}
VOLUME_MODEL = 'AutoARIMA'  # named before any result was seen; the page already runs AutoETS


def check(inp: dict) -> None:
    if inp.get('version') != VERSION or inp.get('workspace') != 'sandbox' or inp.get('simulated') is not True:
        raise ValueError('This job runs only on simulated sandbox input of version 1.')
    for b in inp['risk']:
        if any(b['y'][i] is not None for i in b['test']):
            raise ValueError(f"Book {b['book']} carries the answer for a held-back shipment.")
        if set(b['test']) & set(b['train']) or set(b['innerTest']) & set(b['innerTrain']):
            raise ValueError(f"Book {b['book']}: a shipment is both learned from and tested on.")
        if not set(b['innerTrain']) | set(b['innerTest']) <= set(b['train']):
            raise ValueError(f"Book {b['book']}: tuning uses a shipment outside the training rows.")


def fit_risk(b: dict, trials: int = TRIALS):
    """The best model FLAML finds on the inner split, trained again on every training row."""
    import numpy as np
    from flaml import AutoML
    from sklearn.base import clone

    x = np.asarray(b['x'], dtype=np.float32)
    pick = lambda idx: (x[idx], np.asarray([b['y'][i] for i in idx], dtype=np.int64))  # noqa: E731
    xt, yt = pick(b['innerTrain'])
    xv, yv = pick(b['innerTest'])
    search = AutoML()
    search.fit(xt, yt, X_val=xv, y_val=yv, task='classification', metric='roc_auc', eval_method='holdout', time_budget=-1,
               max_iter=trials, estimator_list=ESTIMATORS, seed=b['seed'], n_jobs=1, verbose=0, retrain_full=False)
    model = clone(search.model.estimator)
    model.fit(*pick(b['train']))
    return search.best_estimator, model, x[b['test']]


def to_onnx(name: str, model, width: int) -> bytes:
    if name == 'lgbm':
        from onnxmltools import convert_lightgbm
        from onnxmltools.convert.common.data_types import FloatTensorType
        return convert_lightgbm(model, initial_types=[('x', FloatTensorType([None, width]))], zipmap=False, target_opset=15).SerializeToString()
    from skl2onnx import convert_sklearn
    from skl2onnx.common.data_types import FloatTensorType
    return convert_sklearn(model, initial_types=[('x', FloatTensorType([None, width]))], options={id(model): {'zipmap': False}}, target_opset=OPSET).SerializeToString()


def risk_book(job):
    b, folder = job
    name, model, xs = fit_risk(b)
    file = f"risk-{int(b['book'])}.onnx"
    (Path(folder) / file).write_bytes(to_onnx(name, model, xs.shape[1]))
    return {'book': b['book'], 'estimator': name, 'onnx': file, 'scores': [float(v) for v in model.predict_proba(xs)[:, 1]]}


def volume_series(job):
    """A forecast from each past date, seeing only the weeks before it."""
    import numpy as np
    from statsforecast.models import AutoARIMA

    s, gap, ahead = job
    made = []
    for t in s['origins']:
        y = np.asarray(s['y'][:t], dtype=np.float64)
        # a series that has not moved has nothing to fit
        f = np.full(gap + ahead, y[-1]) if np.ptp(y) == 0 else AutoARIMA(season_length=1).forecast(y=y, h=gap + ahead)['mean']
        made.append([max(0.0, float(v)) for v in f[gap:]])
    return {'key': s['key'], 'made': made}


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    p.add_argument('input')
    p.add_argument('output')
    p.add_argument('--workers', type=int, default=4)
    a = p.parse_args(argv)
    inp = json.loads(Path(a.input).read_text())
    check(inp)
    out = Path(a.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    with ProcessPoolExecutor(a.workers) as pool:
        risk = pool.map(risk_book, [(b, str(out.parent)) for b in inp['risk']])
        volume = pool.map(volume_series, [(s, inp['gap'], inp['ahead']) for s in inp['volume']], chunksize=4)
        risk, volume = list(risk), list(volume)
    out.write_text(json.dumps({'version': VERSION, 'workspace': 'sandbox', 'simulated': True, 'seconds': round(time.time() - t0, 1),
                               'risk': risk, 'volumeModel': VOLUME_MODEL, 'volume': volume}))
    print(f"{len(risk)} risk models and {len(volume)} volume series in {time.time() - t0:.0f} s (simulated sandbox data)")
    return 0


if __name__ == '__main__':
    sys.exit(main())
