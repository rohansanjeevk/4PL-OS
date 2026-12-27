---
section: session-log
---
- #1374 (agent team, runner): `src/kernel/company/run.ts` (`runCompany`, the quiet world, `runCompanyTask`), the worker task
  `companyRun` in `work/tasks.ts`, `tests/logic/companyruntest.ts` (unit) and `tests/logic/companyrun.ts` (90 days twice,
  timed). The base flow also bills each client monthly (`draftInvoice`, written by 'sim'). A 90-day run takes about 2 s with nobody deciding and about 10 s with the agents. With the quiet world and
  limits at zero, agents-alone does nothing alone and behaves exactly like agents-propose. Next: run it against
  people.ts (#1375) and score it (#1376).
