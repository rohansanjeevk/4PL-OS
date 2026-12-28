---
section: must-know
---
- #1447 (Muse, page and kernel side): new events `PREDICTIONS_KEPT` (batched, entry ids `pred|<shipmentId>|<leadH>`, first writing wins in `projectKept`) and `INVOICE_JUDGED` (deterministic id per invoice, first judging wins in `projectJudged`), in `kernel/predkeep.ts`, mapped in the security-pack family map (automation / audit). The page writes them once in the sandbox and in Live; a prediction is only kept within a day after its 3-day/1-day moment and before planned delivery. `predscore.ts` reads them (kept range and flagged-line rows; the matching `NOT_SCORED` lines are gone). Left for the code session: the scheduled worker (`server/`) writing the same events, and whether the database rules must change for the two new types.
