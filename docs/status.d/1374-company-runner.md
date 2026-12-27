---
section: session-log
---
- #1374 (agent team, runner): `src/kernel/company/run.ts` (`runCompany`, the quiet world, `runCompanyTask`), the worker task
  `companyRun` in `work/tasks.ts`, `tests/logic/companyruntest.ts` (unit) and `tests/logic/companyrun.ts` (90 days twice,
  timed). The base flow also bills each client monthly (`draftInvoice`, written by 'sim'). The outside world is people.ts (#1375) unless a run names another. Against it, 16 shipments a week, a 90-day run
  takes about 2 s with nobody deciding, 11 s with rules and 72 s with the agents. At the default limits of zero,
  agents-alone does nothing alone and gives the same log as agents-propose. Next: the score (#1376).
