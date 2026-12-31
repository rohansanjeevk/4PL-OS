## Documents: filter the differences list by queue (#1888)

The Differences list on a shipment's Documents now filters to differences still to settle, settled ones, or all differences, with an N of M shown count and an empty-queue message; the filter row wraps on a phone and its buttons are taller there. The rule is defined once in `kernel/docs.ts` (`filterMismatches`), using the same decided meaning the header count already uses. No metrics or README change; no new events; settling rules are unchanged, and nothing is settled or edited from the filter.
