---
section: session-log
---
- Tax by country rates queue filter (#2068, part of #564): `filterTaxRates` in `kernel/taxmarkets.ts` (needs attention = sample rates / VAT / US sales tax / recorded / all rates, by the same sample and country facts each row states), filter row with distinct Queue: accessible names and shown count over the Rates on record list, logic test pinning both partitions and the both-at-once case. The filter changes only which rates are shown; rates, sources and billing unchanged. No new events.
