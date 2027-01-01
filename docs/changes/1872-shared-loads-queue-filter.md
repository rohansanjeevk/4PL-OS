## Shared loads: filter approved loads by queue (#1872)

The Approved shared loads list now filters to needs action, waiting to offer, waiting on carriers, ready to book, booked or all approved, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/sharedloads.ts` (`filterSharedPools`), using the same pool status meanings the screen already acts on. No metrics or README change; no new events; approval, offer, response, booking and cancellation rules are unchanged, and nothing is sent from the filter.
