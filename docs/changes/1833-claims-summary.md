## Claims desk: operator summary of open, urgent and settled claims (#1833)

The Claims desk summary is now defined once in `kernel/metrics.ts`: open claims with the urgent-deadline count reused from `urgentClaims` (so the summary and the urgent list never disagree), claimed and recovered totals in INR, and over finished claims the settled share, the recovered share of what settled claims asked, and the median days from opening to settlement. No new events; claim steps, deadlines and approval rules are unchanged. Part of #564.
