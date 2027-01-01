## Peers: filter the ranking list by queue (#1954)

The Peers ranking list now filters to the bottom quarter, the middle half, the top quarter, or all rankings, with an N of M shown count and an empty-queue message; the filter row wraps on a phone with taller buttons there. The rule is defined once in `kernel/peers.ts` (`filterRankings`), using the same percentile each ranking row states, where 100 is the best of its group, so filter and rows never disagree. No metrics or README change; no new events; ranking, measure and peer-group rules are unchanged.
