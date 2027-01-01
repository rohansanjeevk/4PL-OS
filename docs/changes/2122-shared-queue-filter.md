## Shared queue-filter component, shown only over 10 rows (#2122)

Slice 1 of the shared queue filter the artifact session asked for in #656: one `QueueFilter` component in `src/ui/QueueFilter.tsx` with the rule defined once — the filter row shows only when the unfiltered list has more than 10 rows, and at 10 or fewer every row shows whatever queue was picked, so a queue chosen while a list was long cannot hide rows once it shrinks. The component keeps the series' shape: options as value, visible label and distinct Queue: accessible name, an N of M shown count, and taller filter buttons on a phone. A logic test pins the boundary (10 hidden, 11 shown) and the rendered row.

No screen moves in this slice and no new queue filter is added; existing filters move onto the component a few screens per pull request, each keeping its labels, Queue: names, shown count and empty-queue message, with its filter rule staying in its kernel module. No `metrics.ts` or README change; no new events.
