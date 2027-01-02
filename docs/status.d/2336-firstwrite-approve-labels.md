---
section: session-log
---
- Urgent test fix (#2336): `tests/browser/firstwrite.spec.ts` accepts all three Approve labels (paid moves / the plan / no paid moves) at both lookups; offline-save and OPS_PLAN_DECIDED checks unchanged. It was failing every PR since about 21:10 IST on 2 Jan when the simulated plan had no paid moves.
