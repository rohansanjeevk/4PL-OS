## Master data governance: filter change proposals by queue (#1884)

The Change proposals list on Master data governance now filters to waiting for a decision, decided, approved, rejected or all proposals, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/masterdata.ts` (`filterProposals`), using the same proposed/approved/rejected status each row already shows. No metrics or README change; no new events; proposal, approval and merge rules are unchanged, and nothing is proposed, approved or rejected from the filter.
