---
section: must-know
---
- #515 (cloud builder), sandbox part: new events `EARLYPAY_REQUESTED`, `EARLYPAY_OFFERED`, `EARLYPAY_REFUSED`,
  `EARLYPAY_DECIDED` and `EARLYPAY_STATEMENT` (`kernel/earlypay.ts`, family `billing`); the projection ignores any
  written in the live workspace. New seam `sources.lenders` (`live: false`, `load(ws)` gives the simulated lender in the
  sandbox only, `kernel/lenders/simulated.ts`, loaded on demand). `EARLYPAY_DECIDED` is admin only and waits in
  `ADMIN_ONLY_AWAITING_DB`: **code session**, its migration to `admin_event_types` is yours. The payout instruction pays
  the lender for an accepted invoice (`PayoutSteps.tsx`); the payment run's vouchers still debit the carrier. No
  `KernelApi` change.
