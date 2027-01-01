## What explains it: filter the ranked factors list by queue (#2070)

The Factors ranked list on What explains it now filters to needs attention (no clear effect), clear effect, not clear, cannot be told apart, no comparison, or all factors, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. Filter buttons carry distinct Queue: accessible names that do not substring-match the outcome picker, Write with Claude, or the factor row buttons (the #1963 lesson). All factors is the default.

The rule is defined once in `kernel/factors.ts` (`filterRankedFactors`), using the same apartFrom and strongest facts each row states, in the row’s own order, so filter and rows never disagree; clear, not clear, cannot be told apart and no comparison partition the list. No `metrics.ts` or README change; no new events; the fit, shares, effects and ranges are unchanged.
