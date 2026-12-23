## Late shipments ranked two ways, side by side, with one recommended (#1269)

Analytics → ML bench → late shipments now shows two rankings of the open shipments: by the delay already showing, as a
share of what is allowed, and by the trained model. Each has its own past check score, risk levels and reasons, and a line
says which to go by and why. The delay already showing is recommended unless the model is clearly better on the held-back
shipments; the headline and watches follow the same choice. On simulated books with busier recent months the model had
found 322 late shipments against 363 for the simple rule (#1174). Tests: `mlrisktest`, `mlwatchtest`, `mlbench.spec.ts`.
