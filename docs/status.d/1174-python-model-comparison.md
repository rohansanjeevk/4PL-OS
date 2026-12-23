---
section: session-log
---
- 23 Dec, code session (#1174, part of #940): `node scripts/test-program.mjs pyml input|compare` and `jobs/python/automl.py`
  compare Python models with the ML bench's in-page ones on simulated books. No clear gain, so `mlengine.ts` is unchanged.
  Left on #940: the same comparison on live history (owner agreed to send it to Actions; needs the job secret and the
  ingest function from #448), and invoices.
