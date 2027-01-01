## Quotes: filter the quote list by queue (#1862)

The Quotes list now filters to draft quotes, quotes out with clients, won, lost, withdrawn or all, with an N of M shown count and an empty-queue message; the filter row wraps on a phone. The rule is defined once in `kernel/quote.ts` (`filterQuotes`), and the page head’s out-with-clients count uses the same sent queue. No metrics or README change; no new events; pricing, approval, sending and outcome rules are unchanged, and nothing is sent to a client from the filter.
