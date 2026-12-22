## Evolution: a test that cannot be read off its timing (#838)

Evolution's arrival test took its snapshot halfway to the actual delivery, so the planned hours left gave the answer away: one line of arithmetic scored 0.05 h of error against the built-in predictor's 15.21 h (90-day simulated world, 900 held-out deliveries). Such a version would have passed every check and been wrong on live freight.

- Snapshots are now timed from the plan: one arrival question per shipment, between 10% and 95% of the planned journey, and warning questions all before planned delivery, so a warning raised after a shipment was already late no longer counts as a catch. The same formula now scores 130 h against 17 h.
- The test has a version. Scores, final sets and final checks from the earlier test stay in the history, marked "earlier test". They cannot allow a promotion or teach the strategy rewriter, and a live self-written version has its live check taken again.
- `tests/logic/evoharnesstest.ts` fails if timing alone can explain the outcome again.
