---
section: session-log
---
- Muse: audit-breaking slice #1311 — prospect invoice/rate amounts carrying a currency sign or code ("$1,700", "USD 1,700") with no currency column no longer default to INR; a sign that disagrees with an explicit currency column is refused with a reason. Synthetic regression in tests/logic/prospecttest.ts.
