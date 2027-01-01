## Decision intelligence: filter the moves worth checking by queue (#2112)

The moves in “What is worth checking?” now filter by queue — priority customs, priority discharge, express final leg, or all moves — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: customs-clearance moves to check / discharge moves to check / express-leg moves to check / every move worth checking) that do not substring-match other controls on the screen (the #1963 lesson). All moves is the default, so the existing list stays as it was.

The rule is defined once in `kernel/decisioncheck.ts` (`filterCheckRows`), using the same lever kind each move row states, so filter and rows never disagree; the three kind queues partition the moves. No `metrics.ts` or README change; no new events; ranking, checking maths and the plan are unchanged.
