---
section: must-know
---
- #1219, part one (artifact session): `projectAudit` takes the archive as an optional last argument and matches invoices
  against the archived shipments they bill (`LineMatch.archived`; `withArchived` merges the two maps); the `audit`
  projection task and `judgeIntake` take it too. Only the BI feed and the Finance desk's letters pass it so far:
  `kernel.tsx` and `AgentFacts` follow in part two. Without the argument nothing changes.
