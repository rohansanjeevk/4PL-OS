## Re-planning: filter the decided list by queue (#1924)

The Re-planning decided list now filters to approved, turned down, or all decided proposals, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there, and the table scrolls sideways there. The rule is defined once in `kernel/replan.ts` (`filterDecided`), using the same status each row already states, so filter and rows never disagree. No metrics or README change; no new events; proposal, threshold and decision rules are unchanged, and nothing is recorded from the filter.
