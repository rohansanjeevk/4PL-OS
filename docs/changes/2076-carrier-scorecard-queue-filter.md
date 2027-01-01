## Carrier scorecards: filter carriers by queue (#2076)

The Carrier scorecards list now filters to needs attention (no score, or a score resting on fewer than all five parts), no score, some parts, all five parts, scored, or all carriers, with an N of M shown count, an empty-queue message, taller filter buttons on a phone and sideways table scroll there. Filter buttons carry distinct Queue: accessible names that do not substring-match other controls on the screen (the #1963 lesson). All carriers is the default, and weights, scores, suggested splits and the review panel stay whatever queue is shown.

The rule is defined once in `kernel/carrierscore.ts` (`filterCarrierScores`), using the same score and rests-on facts each row states, so filter and rows never disagree; needs attention and all-five-parts partition the list, and scored is some-parts plus all-five. No `metrics.ts` or README change; no new events; scoring, weights and suggested splits unchanged.
