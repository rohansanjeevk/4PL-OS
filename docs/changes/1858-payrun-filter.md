## Payables: filter payment runs by queue (#1858)

The Payment runs list on Payables & cash now filters to draft runs needing approval, approved runs, void runs or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/payables.ts` (`filterPayRuns`). No metrics or README change; no new events; drafting, approval, void, TDS and payout rules are unchanged, and nothing is paid from the page.
