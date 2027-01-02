---
section: session-log
---
- #2332 slice 1: optional person-set `creditLimitInr` in client contract terms (cleaned in contractseam.ts, deliberately not in TERM_KEYS so the contract reader cannot set it) and `kernel/creditexposure.ts` — owed (overdue apart) + draft invoices + delivered-unbilled, each named, against the limit on record; no limit means not checked, never guessed. Figure defined in metrics.ts; README Client billing row updated. Internal only, advice only, no migration, no new events. Slice 2 is the Client billing panel; slice 3 the Academy lesson and processes-hub card.
