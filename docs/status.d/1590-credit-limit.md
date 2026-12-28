---
section: must-know
---
- #1590 (artifact session): `guardCredits` (`kernel/credit.ts`) runs in the kernel's `put` and refuses a `DISPUTE_SETTLED` whose credit is below zero, above its invoice, or different from one already on record. The event is unchanged.
