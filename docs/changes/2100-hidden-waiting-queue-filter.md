## Home: filter waiting outside your menu by queue (#2100)

The Home “Waiting in apps outside your menu” list now filters by queue — several waiting (more than one in that queue), one waiting, or all queues — with an N of M shown count, an empty-queue message, and taller filter buttons on a phone. Filter buttons carry distinct Queue: accessible names (Queue: outside-menu queues with several waiting / with one waiting / every outside-menu queue) that do not substring-match the waiting-queue buttons themselves (the #1963 lesson). All queues is the default, so the existing list stays as it was.

The rule is defined once in `kernel/menuwaits.ts` (`filterHiddenWaits`), using the same count each line states, so filter and lines never disagree; several waiting and one waiting partition the list. No `metrics.ts` or README change; no new events; what counts as waiting and where each line opens unchanged — the filter changes only which queues are shown.
