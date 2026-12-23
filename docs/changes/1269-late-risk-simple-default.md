## Late shipments are ranked by the delay already showing, unless the model is clearly better (#1269)

Analytics → ML bench → late shipments now ranks open shipments by the delay already showing, as a share of what is
allowed. The trained model takes over only when it is clearly better on the held-back shipments, as watches and the other
questions already work. The result says which way is in use and why; the past check still shows both, with the one in use
marked. Risk levels, their past record and what stands out follow the way in use. On simulated books with busier recent
months the model had found 322 late shipments against 363 for the simple rule (#1174). Tests: `mlrisktest`, `mlwatchtest`, `mlbench.spec.ts`.
