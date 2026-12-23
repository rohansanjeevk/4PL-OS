## Python models do not beat the ML bench's own on practice data (#1174, part of #940)

A comparison trains FLAML (late shipments) and StatsForecast's AutoARIMA (volume) in Python and scores them beside the
in-page models on the same held-back shipments and weeks, all simulated. Late among the riskiest fifth: 257 of 283 in
Python, 254 in the page, 257 by the simple rule. Where recent months were busier: 323, 322 and 363 of 420, so both trained
models were clearly worse than ranking by the delay already showing. Average volume miss: 1.67, 1.66 and 1.66 shipments a week.
Nothing is connected to the app. FLAML's model does run as ONNX in the app's own runtime with the same scores, so real
history can be tested the same way. Workflow `ml-compare.yml`, by hand, no secret. Tests: `pymltest`, `test_automl.py`.
